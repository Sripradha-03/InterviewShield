import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/config/db.js';
import { allowedEventTypes, recordEvent, severityByType } from '../src/services/eventService.js';

const originalExecute = pool.execute;
afterEach(() => { pool.execute = originalExecute; });

test('event policy covers supported event types and exact severities', () => {
  assert.deepEqual([...allowedEventTypes].sort(), ['camera_unavailable', 'copy_attempt', 'face_absent', 'fullscreen_exit', 'large_paste', 'multiple_faces', 'multiple_speakers', 'paste_attempt', 'possible_background_speech', 'print_attempt', 'tab_hidden', 'window_blur'].sort());
  assert.equal(severityByType.face_absent, 'medium');
  assert.equal(severityByType.multiple_faces, 'high');
  assert.equal(severityByType.window_blur, 'low');
  assert.equal(severityByType.copy_attempt, 'low');
  assert.equal(severityByType.paste_attempt, 'low');
  assert.equal(severityByType.print_attempt, 'low');
  assert.equal(severityByType.camera_unavailable, 'low');
});

test('concurrent duplicate event deliveries serialize and persist only one same-type event', async () => {
  let inserted = false;
  let insertCount = 0;
  pool.execute = async (sql, params = []) => {
    if (sql.startsWith('SELECT id, candidate_id')) return [[{ id: 10, candidate_id: 2, status: 'active' }]];
    if (sql.startsWith('SELECT id FROM monitoring_events')) return [inserted ? [{ id: 1 }] : []];
    if (sql.startsWith('INSERT INTO monitoring_events')) { inserted = true; insertCount += 1; return [{ insertId: 1 }]; }
    if (sql.startsWith('SELECT id, event_type AS eventType')) return [[{ id: 1, eventType: params[0] || 'tab_hidden', severity: 'medium', details: '{}', occurredAt: '2026-01-01T00:00:00Z' }]];
    throw new Error(`Unexpected query: ${sql}`);
  };
  const results = await Promise.all([
    recordEvent({ sessionId: 10, userId: 2, eventType: 'tab_hidden' }),
    recordEvent({ sessionId: 10, userId: 2, eventType: 'tab_hidden' }),
  ]);
  assert.equal(insertCount, 1);
  assert.equal(results.filter(Boolean).length, 1);
});

test('event IDs make delayed Socket.IO redelivery idempotent after the cooldown', async () => {
  let inserted = false;
  let insertCount = 0;
  pool.execute = async (sql, params = []) => {
    if (sql.startsWith('SELECT id, candidate_id')) return [[{ id: 10, candidate_id: 2, status: 'active' }]];
    if (sql.includes('JSON_EXTRACT')) return [inserted ? [{ id: 1 }] : []];
    if (sql.startsWith('SELECT id FROM monitoring_events')) return [[]];
    if (sql.startsWith('INSERT INTO monitoring_events')) { inserted = true; insertCount += 1; assert.match(params[4], /event-unique-123/); return [{ insertId: 1 }]; }
    if (sql.startsWith('SELECT id, event_type AS eventType')) return [[{ id: 1, eventType: 'face_absent', severity: 'medium', details: '{}', occurredAt: '2026-01-01T00:00:00Z' }]];
    throw new Error(`Unexpected query: ${sql}`);
  };
  const input = { sessionId: 10, userId: 2, eventType: 'face_absent', eventId: 'event-unique-123', details: { episodeId: 'episode-a', durationMs: 3000 } };
  assert.ok(await recordEvent(input));
  assert.equal(await recordEvent(input), null);
  assert.equal(insertCount, 1);
});

test('recordEvent rejects an event from a candidate who is not assigned to the session', async () => {
  pool.execute = async sql => {
    if (sql.startsWith('SELECT id, candidate_id')) return [[{ id: 10, candidate_id: 99 }]];
    throw new Error(`Unexpected query: ${sql}`);
  };
  await assert.rejects(recordEvent({ sessionId: 10, userId: 2, eventType: 'face_absent' }), /Invalid interview session/);
});

test('recordEvent applies the three-second same-type cooldown and stores severity', async () => {
  let recent = false;
  let inserted = false;
  pool.execute = async (sql, params) => {
    if (sql.startsWith('SELECT id, candidate_id')) return [[{ id: 10, candidate_id: 2, status: 'active' }]];
    if (sql.startsWith('SELECT id FROM monitoring_events')) return [recent ? [{ id: 7 }] : []];
    if (sql.startsWith('INSERT INTO monitoring_events')) { inserted = true; assert.equal(params[3], 'high'); return [{ insertId: 8 }]; }
    if (sql.startsWith('SELECT id, event_type AS eventType')) return [[{ id: 8, eventType: 'multiple_faces', severity: 'high', details: '{}', occurredAt: '2026-01-01T00:00:00Z' }]];
    throw new Error(`Unexpected query: ${sql}`);
  };
  const stored = await recordEvent({ sessionId: 10, userId: 2, eventType: 'multiple_faces', details: { faceCount: 2 } });
  assert.equal(stored.severity, 'high');
  assert.equal(inserted, true);
  recent = true;
  inserted = false;
  assert.equal(await recordEvent({ sessionId: 10, userId: 2, eventType: 'multiple_faces' }), null);
  assert.equal(inserted, false);
});

test('recordEvent accepts and persists shortcut event types through the existing pipeline', async () => {
  const storedTypes = [];
  pool.execute = async (sql, params = []) => {
    if (sql.startsWith('SELECT id, candidate_id')) return [[{ id: 10, candidate_id: 2, status: 'active' }]];
    if (sql.startsWith('SELECT id FROM monitoring_events')) return [[]];
    if (sql.startsWith('INSERT INTO monitoring_events')) { storedTypes.push(params[2]); return [{ insertId: storedTypes.length }]; }
    if (sql.startsWith('SELECT id, event_type AS eventType')) return [[{ id: storedTypes.length, eventType: storedTypes.at(-1), severity: 'low', details: '{}', occurredAt: '2026-01-01T00:00:00Z' }]];
    throw new Error(`Unexpected query: ${sql}`);
  };
  for (const eventType of ['copy_attempt', 'paste_attempt', 'print_attempt']) {
    const result = await recordEvent({ sessionId: 10, userId: 2, eventType, details: { detection: 'keyboard_shortcut' } });
    assert.equal(result.eventType, eventType);
  }
  assert.deepEqual(storedTypes, ['copy_attempt', 'paste_attempt', 'print_attempt']);
});

test('recordEvent rejects events after the interview ends', async () => {
  pool.execute = async sql => sql.startsWith('SELECT id, candidate_id') ? [[{ id: 10, candidate_id: 2, status: 'completed' }]] : (() => { throw new Error(`Unexpected query: ${sql}`); })();
  await assert.rejects(recordEvent({ sessionId: 10, userId: 2, eventType: 'face_absent' }), /no longer active/);
});
