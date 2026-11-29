export { RISK_POLICY, calculateRiskScore } from '../../../shared/riskScoring.js';
import { pool } from '../config/db.js';
import { RISK_POLICY, calculateRiskScore } from '../../../shared/riskScoring.js';

export async function loadRiskAssessment(sessionId) {
  const [events] = await pool.execute(
    `SELECT id, session_id AS sessionId, event_type AS eventType, severity, details, occurred_at AS occurredAt
     FROM monitoring_events WHERE session_id=? ORDER BY occurred_at ASC, id ASC`,
    [sessionId],
  );
  return calculateRiskScore(events, RISK_POLICY, sessionId);
}
