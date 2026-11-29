export const ANSWER_ASSISTANCE_POLICY = Object.freeze({
  version: 'answer-assistance-v1',
  windowMs: 15_000,
  incidentMergeMs: 1_500,
  additionalRiskPoints: 0,
});

const relevantTypes = new Set(['copy_attempt', 'paste_attempt', 'large_paste']);

function parseDetails(details) {
  if (!details) return {};
  if (typeof details === 'object') return details;
  try { return JSON.parse(details); } catch { return {}; }
}

function fingerprint(event) { return event.id ?? `${event.eventType}:${event.occurredAt}:${JSON.stringify(parseDetails(event.details))}`; }
function sameQuestionAndSession(event, answer, sessionId) {
  const details = parseDetails(event.details);
  const questionMatches = details.sessionQuestionId !== undefined && details.sessionQuestionId !== null && String(details.sessionQuestionId) === String(answer.sessionQuestionId);
  if (!questionMatches) return false;
  const expectedSessionId = sessionId ?? answer.sessionId;
  if (expectedSessionId === undefined || expectedSessionId === null) return false;
  return details.sessionId !== undefined && details.sessionId !== null && String(details.sessionId) === String(expectedSessionId);
}
function labelFor(type) { return type === 'large_paste' ? 'large paste event' : type === 'paste_attempt' ? 'paste event' : 'copy event'; }

export function assessAnswerAssistance({ answer, events = [], policy = ANSWER_ASSISTANCE_POLICY, sessionId } = {}) {
  const submittedAt = Date.parse(answer?.submittedAt || '');
  const expectedSessionId = sessionId ?? answer?.sessionId;
  if (!answer?.sessionQuestionId || expectedSessionId === undefined || expectedSessionId === null || !Number.isFinite(submittedAt)) return { flagged: false, status: 'insufficient', label: 'Insufficient evidence to assess AI assistance.', explanation: 'The answer does not have the timestamp, session identity, and question identity required for a session-scoped comparison.', evidence: [], additionalRiskPoints: 0, policyVersion: policy.version, limitation: 'This indicator cannot establish AI authorship or estimate a calibrated probability of AI use.' };
  const seen = new Set();
  const candidates = (Array.isArray(events) ? events : []).filter(event => {
    if (!event || !relevantTypes.has(event.eventType) || !sameQuestionAndSession(event, answer, expectedSessionId)) return false;
    const occurredAt = Date.parse(event.occurredAt || '');
    if (!Number.isFinite(occurredAt) || occurredAt > submittedAt || submittedAt - occurredAt > policy.windowMs) return false;
    const key = fingerprint(event); if (seen.has(key)) return false; seen.add(key); return true;
  }).sort((left, right) => Date.parse(left.occurredAt) - Date.parse(right.occurredAt));
  if (!candidates.length) return { flagged: false, status: 'insufficient', label: 'Insufficient evidence to assess AI assistance.', explanation: 'No question-matched copy, paste, or large-paste event was recorded in the documented pre-submission window.', evidence: [], additionalRiskPoints: 0, policyVersion: policy.version, limitation: 'A missing indicator does not prove that external assistance did not occur.' };
  const incidents = [];
  for (const event of candidates) { const occurredAt = Date.parse(event.occurredAt); const previous = incidents.at(-1); if (previous && occurredAt - previous.lastAt <= policy.incidentMergeMs) { previous.events.push(event); previous.lastAt = occurredAt; } else incidents.push({ firstAt: occurredAt, lastAt: occurredAt, events: [event] }); }
  const evidence = candidates.map(event => ({ id: event.id, eventType: event.eventType, occurredAt: event.occurredAt, label: labelFor(event.eventType) }));
  const labels = [...new Set(incidents.flatMap(incident => incident.events.map(event => labelFor(event.eventType))))];
  return { flagged: true, status: 'review', label: 'Possible external assistance — review recommended', explanation: `${labels.join(' and ')} recorded within ${Math.round(policy.windowMs / 1000)} seconds before this answer was submitted. This is a low-confidence behavioral indicator, not evidence of AI authorship.`, evidence, incidentCount: incidents.length, additionalRiskPoints: policy.additionalRiskPoints, policyVersion: policy.version, limitation: 'Copy, paste, and large-paste events do not prove AI use, external assistance, or cheating. Review the answer and surrounding context manually.' };
}
