import test from 'node:test';
import assert from 'node:assert/strict';
import { assessAnswerAssistance, ANSWER_ASSISTANCE_POLICY } from '../../shared/answerAssistanceReview.js';

const answer = { sessionId: 10, sessionQuestionId: 101, submittedAt: '2026-01-01T00:00:15.000Z', answerText: 'A correct answer.' };
const event = (eventType, id, secondsBefore = 5, sessionQuestionId = 101, sessionId = 10) => ({ id, eventType, occurredAt: `2026-01-01T00:00:${String(15 - secondsBefore).padStart(2, '0')}.000Z`, details: { sessionId, sessionQuestionId } });

test('answer correctness and writing quality alone do not create an indicator', () => {
  const result = assessAnswerAssistance({ answer, events: [] });
  assert.equal(result.flagged, false);
  assert.equal(result.additionalRiskPoints, 0);
  assert.match(result.label, /Insufficient evidence/);
});

test('a question-matched paste event close to submission creates only a low-confidence review indicator', () => {
  const result = assessAnswerAssistance({ answer, events: [event('paste_attempt', 1)] });
  assert.equal(result.flagged, true);
  assert.equal(result.additionalRiskPoints, 0);
  assert.match(result.label, /Possible external assistance/);
  assert.match(result.explanation, /paste event/);
  assert.match(result.limitation, /do not prove AI use/);
});

test('a pasted URL on Q1 is matched to the submitted Q1 answer', () => {
  const result = assessAnswerAssistance({ answer: { ...answer, answerText: 'https://example.com/cloud-monitoring' }, events: [event('paste_attempt', 11)] });
  assert.equal(result.flagged, true);
  assert.equal(result.evidence[0].eventType, 'paste_attempt');
});

test('large paste and paste shortcut from one incident are not counted twice', () => {
  const result = assessAnswerAssistance({ answer, events: [event('paste_attempt', 1, 5), event('large_paste', 2, 4)] });
  assert.equal(result.incidentCount, 1);
  assert.equal(result.evidence.length, 2);
  assert.equal(result.additionalRiskPoints, 0);
});

test('old, future, other-question, and other-session evidence does not influence the answer', () => {
  const result = assessAnswerAssistance({ answer, events: [event('paste_attempt', 1, 16), event('paste_attempt', 2, -1), event('paste_attempt', 3, 5, 202), event('paste_attempt', 4, 5, 101, 20), { id: 5, eventType: 'paste_attempt', occurredAt: '2026-01-01T00:00:10.000Z', details: {} }] });
  assert.equal(result.flagged, false);
  assert.equal(result.evidence.length, 0);
});

test('a Q2 paste cannot flag Q1, even in the same session', () => {
  const result = assessAnswerAssistance({ answer, events: [event('large_paste', 6, 3, 202)] });
  assert.equal(result.flagged, false);
});

test('duplicate delivery, malformed timestamps, and unknown events are safe', () => {
  const result = assessAnswerAssistance({ answer, events: [event('copy_attempt', 1), event('copy_attempt', 1), { eventType: 'paste_attempt', details: { sessionId: 10, sessionQuestionId: 101 } }, { eventType: 'unknown', occurredAt: answer.submittedAt, details: { sessionId: 10, sessionQuestionId: 101 } }] });
  assert.equal(result.flagged, true);
  assert.equal(result.evidence.length, 1);
  assert.equal(result.policyVersion, ANSWER_ASSISTANCE_POLICY.version);
});

test('missing answer identity or timestamp returns insufficient evidence safely', () => {
  const result = assessAnswerAssistance({ answer: { answerText: 'complete' }, events: [event('paste_attempt', 1)] });
  assert.equal(result.flagged, false);
  assert.match(result.explanation, /timestamp, session identity, and question identity/);
});
