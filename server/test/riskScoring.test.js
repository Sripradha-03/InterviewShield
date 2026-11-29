import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateRiskScore, RISK_POLICY } from '../src/services/riskScoring.js';

const event = (eventType, id, occurredAt = `2026-01-01T00:00:${String(id).padStart(2, '0')}Z`, details = {}) => ({ id, eventType, occurredAt, details });

test('no events starts at low priority with zero score', () => {
  const result = calculateRiskScore([]);
  assert.deepEqual({ score: result.score, priority: result.priority }, { score: 0, priority: 'low' });
  assert.equal(result.reasons.length, 0);
});

test('configured event weights retain weak single-event review points', () => {
  assert.equal(calculateRiskScore([event('tab_hidden', 1)]).score, 3);
  assert.equal(calculateRiskScore([event('window_blur', 2)]).score, 2);
  assert.equal(calculateRiskScore([event('fullscreen_exit', 3)]).score, 5);
  assert.equal(calculateRiskScore([event('face_absent', 4)]).score, 5);
  assert.equal(calculateRiskScore([event('large_paste', 5)]).score, 8);
  assert.equal(calculateRiskScore([event('copy_attempt', 6)]).score, 5);
  assert.equal(calculateRiskScore([event('paste_attempt', 7)]).score, 5);
  assert.equal(calculateRiskScore([event('print_attempt', 8)]).score, 8);
  assert.equal(calculateRiskScore([event('print_attempt', 8)]).priority, 'low');
});

test('tab hidden and window blur are correlated and capped together', () => {
  const events = [...Array.from({ length: 10 }, (_, i) => event('tab_hidden', i + 1)), ...Array.from({ length: 10 }, (_, i) => event('window_blur', i + 20))];
  const result = calculateRiskScore(events);
  assert.equal(result.score, RISK_POLICY.correlatedContextCap);
  assert.equal(result.evidenceSummary.eventTypes.tab_hidden.contribution, 0);
  assert.equal(result.evidenceSummary.eventTypes.window_blur.contribution, 0);
  assert.equal(result.evidenceSummary.correlatedContext.contribution, 8);
  assert.ok(result.reasons.every(reason => !reason.text.includes('tab_hidden: 10 validated events contributed 8')));
  assert.equal(result.reasons.some(reason => reason.text.startsWith('Tab/focus context cluster')), true);
});

test('face absence and paste contributions are capped', () => {
  assert.equal(calculateRiskScore(Array.from({ length: 10 }, (_, i) => event('face_absent', i + 1))).score, 15);
  assert.equal(calculateRiskScore(Array.from({ length: 10 }, (_, i) => event('large_paste', i + 1))).score, 16);
  assert.equal(calculateRiskScore(Array.from({ length: 10 }, (_, i) => event('copy_attempt', i + 30))).score, 10);
  assert.equal(calculateRiskScore(Array.from({ length: 10 }, (_, i) => event('paste_attempt', i + 50))).score, 10);
  assert.equal(calculateRiskScore(Array.from({ length: 10 }, (_, i) => event('print_attempt', i + 70))).score, 16);
});

test('sustained face absence scores once per episode and increases with duration', () => {
  const events = [
    event('face_absent', 1, '2026-01-01T00:00:03Z', { episodeId: 'absence-1', durationMs: 3000 }),
    event('face_absent', 2, '2026-01-01T00:00:13Z', { episodeId: 'absence-1', durationMs: 13000 }),
  ];
  const result = calculateRiskScore(events);
  assert.equal(result.score, 10);
  assert.equal(result.evidenceSummary.eventTypes.face_absent.count, 2);
  assert.equal(result.evidenceSummary.eventTypes.face_absent.episodes, 1);
  assert.equal(result.evidenceSummary.eventTypes.face_absent.contribution, 10);
});

test('brief face detector failures and unavailable cameras do not receive absence points', () => {
  const result = calculateRiskScore([
    event('face_absent', 1, '2026-01-01T00:00:02Z', { episodeId: 'brief', durationMs: 2000 }),
    event('camera_unavailable', 2, '2026-01-01T00:00:03Z', { cameraStatus: 'permission-denied' }),
  ]);
  assert.equal(result.score, 0);
  assert.equal(result.evidenceSummary.eventTypes.face_absent.contribution, 0);
  assert.equal(result.evidenceSummary.eventTypes.camera_unavailable.contribution, 0);
});

test('multiple speakers is explicit, unscored low-confidence context until a detector exists', () => {
  const result = calculateRiskScore([event('multiple_speakers', 1)]);
  assert.equal(result.score, 0);
  assert.equal(result.evidenceSummary.eventTypes.multiple_speakers.contribution, 0);
});

test('one multiple-face event is not high priority and persistent detections increase review priority', () => {
  assert.equal(calculateRiskScore([event('multiple_faces', 1, undefined, { faceCount: 2 })]).priority, 'medium');
  const persistent = calculateRiskScore([1, 2, 3].map(id => event('multiple_faces', id, undefined, { faceCount: 2 })));
  assert.equal(persistent.score, 60);
  assert.equal(persistent.priority, 'high');
  assert.equal(persistent.reviewRecommended, true);
});

test('possible background speech alone never raises the score', () => {
  const result = calculateRiskScore([event('possible_background_speech', 1, undefined, { confidence: 'low' })]);
  assert.equal(result.score, 0);
  assert.equal(result.priority, 'low');
  assert.match(result.reasons[0].text, /low confidence/);
});

test('duplicate IDs and identical fingerprints cannot inflate the score', () => {
  const duplicateId = calculateRiskScore([event('multiple_faces', 1), event('multiple_faces', 1)]);
  assert.equal(duplicateId.score, 20);
  const sameFingerprint = calculateRiskScore([event('face_absent', undefined, '2026-01-01T00:00:01Z'), event('face_absent', undefined, '2026-01-01T00:00:01Z')]);
  assert.equal(sameFingerprint.score, 5);
});

test('unknown and malformed events are ignored safely', () => {
  const result = calculateRiskScore([null, {}, { eventType: 'not_supported' }, { eventType: 'multiple_faces', id: 1 }]);
  assert.equal(result.score, 20);
  assert.equal(result.evidenceSummary.ignoredEventCount, 3);
});

test('unknown event types and client-supplied risk values cannot add points', () => {
  const result = calculateRiskScore([
    { ...event('face_absent', 1, undefined, { durationMs: 3000 }), riskPoints: 1000, riskScore: 100 },
    { eventType: 'client_claimed_high_risk', riskPoints: 5000, severity: 'high' },
  ]);
  assert.equal(result.score, 5);
  assert.equal(result.evidenceSummary.ignoredEventCount, 1);
});

test('session-scoped recomputation ignores events from other sessions', () => {
  const result = calculateRiskScore([
    { ...event('multiple_faces', 1), sessionId: 10 },
    { ...event('multiple_faces', 2), sessionId: 11 },
  ], RISK_POLICY, 10);
  assert.equal(result.score, 20);
  assert.equal(result.evidenceSummary.ignoredEventCount, 1);
});

test('identity and head-gaze statuses cannot affect risk scoring', () => {
  const baseline = calculateRiskScore([event('face_absent', 1)]);
  const withInformationalStatuses = calculateRiskScore([{ eventType: 'identity_status', details: { status: 'Review required' } }, { eventType: 'head_pose', details: { value: 'Head turned' } }, { eventType: 'gaze_status', details: { value: 'Gaze away' } }, event('face_absent', 1)]);
  assert.equal(withInformationalStatuses.score, baseline.score);
  assert.equal(withInformationalStatuses.priority, baseline.priority);
  assert.deepEqual(withInformationalStatuses.reasons, baseline.reasons);
});

test('event order does not change score or explanations', () => {
  const first = [event('face_absent', 1), event('multiple_faces', 2), event('tab_hidden', 3)];
  const second = [...first].reverse();
  assert.deepEqual(calculateRiskScore(first), calculateRiskScore(second));
});

test('scores are bounded and results are deterministic', () => {
  const events = [...Array.from({ length: 30 }, (_, i) => event('multiple_faces', i + 1)), ...Array.from({ length: 30 }, (_, i) => event('face_absent', i + 100))];
  const first = calculateRiskScore(events);
  const second = calculateRiskScore(events);
  assert.equal(first.score, 75);
  assert.ok(first.score >= 0 && first.score <= 100);
  assert.deepEqual(first, second);
  assert.equal(calculateRiskScore([]).score, 0);
});

test('severity boundaries are stable immediately below, at, and above each threshold', () => {
  const policy = { ...RISK_POLICY, events: { test: { weight: 1, cap: 100 } } };
  const score = value => calculateRiskScore(Array.from({ length: value }, (_, i) => event('test', i + 1)), policy);
  assert.equal(score(19).priority, 'low');
  assert.equal(score(20).priority, 'medium');
  assert.equal(score(59).priority, 'medium');
  assert.equal(score(60).priority, 'high');
});

test('concurrent persisted event sets aggregate consistently after recomputation', () => {
  const persisted = [event('tab_hidden', 1), event('multiple_faces', 2), event('face_absent', 3, undefined, { episodeId: 'sustained', durationMs: 23000 })];
  assert.deepEqual(calculateRiskScore(persisted), calculateRiskScore([...persisted].reverse()));
  assert.equal(calculateRiskScore(persisted).score, 3 + 20 + 15);
});

test('scores are isolated because the engine has no cross-session state', () => {
  const sessionA = calculateRiskScore([event('multiple_faces', 1)]);
  const sessionB = calculateRiskScore([]);
  assert.equal(sessionA.score, 20);
  assert.equal(sessionB.score, 0);
});

test('custom policy thresholds and configured event types are honored', () => {
  const policy = { ...RISK_POLICY, version: 'test-policy', thresholds: { lowMax: 1, mediumMax: 2 }, events: { tab_hidden: { weight: 4, cap: 4 } }, correlatedContextCap: 4 };
  const result = calculateRiskScore([event('tab_hidden', 1), event('multiple_faces', 2)], policy);
  assert.equal(result.policyVersion, 'test-policy');
  assert.equal(result.score, 4);
  assert.equal(result.priority, 'high');
  assert.equal(result.evidenceSummary.ignoredEventCount, 1);
});
