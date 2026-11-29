import { pool } from '../config/db.js';
import { RISK_POLICY } from '../../../shared/riskScoring.js';

export const severityByType = Object.freeze(Object.fromEntries(
  Object.entries(RISK_POLICY.events).map(([eventType, config]) => [eventType, config.severity]),
));

const allowedTypes = new Set(Object.keys(RISK_POLICY.events));
export const allowedEventTypes = allowedTypes;
const sessionWriteQueues = new Map();

async function withSessionWriteLock(sessionId, operation) {
  const key = String(sessionId);
  const previous = sessionWriteQueues.get(key) || Promise.resolve();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const queued = previous.then(() => gate);
  sessionWriteQueues.set(key, queued);
  await previous;
  try { return await operation(); }
  finally {
    release();
    if (sessionWriteQueues.get(key) === queued) sessionWriteQueues.delete(key);
  }
}

export async function recordEvent({ sessionId, userId, eventType, eventId, details = {} }) {
  if (!allowedTypes.has(eventType)) throw new Error('Unsupported event type.');
  return withSessionWriteLock(sessionId, async () => {
    const [sessions] = await pool.execute('SELECT id, candidate_id, status FROM interview_sessions WHERE id=?', [sessionId]);
    if (!sessions[0] || Number(sessions[0].candidate_id) !== Number(userId)) throw new Error('Invalid interview session.');
    if (sessions[0].status !== 'active') throw new Error('This interview is no longer active.');

    const safeEventId = typeof eventId === 'string' && /^[A-Za-z0-9._:-]{8,100}$/.test(eventId) ? eventId : null;
    if (safeEventId) {
      const [duplicates] = await pool.execute(
        "SELECT id FROM monitoring_events WHERE session_id=? AND JSON_UNQUOTE(JSON_EXTRACT(details, '$.eventId'))=? LIMIT 1",
        [sessionId, safeEventId],
      );
      if (duplicates.length) return null;
    }
    // Serialize same-process writes for a session, then enforce event-ID idempotency
    // and the persisted 3-second same-type cooldown.
    const [recent] = await pool.execute(
      'SELECT id FROM monitoring_events WHERE session_id=? AND event_type=? AND occurred_at >= DATE_SUB(NOW(), INTERVAL 3 SECOND) LIMIT 1',
      [sessionId, eventType]
    );
    if (recent.length) return null;
    const severity = severityByType[eventType];
    const detailsObject = details && typeof details === 'object' && !Array.isArray(details) ? details : {};
    const serializedDetails = JSON.stringify(safeEventId ? { ...detailsObject, eventId: safeEventId } : detailsObject);
    const safeDetails = serializedDetails.length <= 4000 ? serializedDetails : JSON.stringify({ truncated: true, eventId: safeEventId });
    const [result] = await pool.execute(
      'INSERT INTO monitoring_events (session_id, user_id, event_type, severity, details, occurred_at) VALUES (?, ?, ?, ?, ?, NOW())',
      [sessionId, userId, eventType, severity, safeDetails]
    );
    const [rows] = await pool.execute('SELECT id, event_type AS eventType, severity, details, occurred_at AS occurredAt FROM monitoring_events WHERE id=?', [result.insertId]);
    return rows[0];
  });
}
