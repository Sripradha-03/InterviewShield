export const RISK_POLICY = Object.freeze({
  version: 'risk-v3',
  thresholds: Object.freeze({ lowMax: 19, mediumMax: 59 }),
  correlatedContextCap: 8,
  events: Object.freeze({
    tab_hidden: Object.freeze({ weight: 3, cap: 8, severity: 'medium', class: 'weak' }),
    window_blur: Object.freeze({ weight: 2, cap: 8, severity: 'low', class: 'weak' }),
    fullscreen_exit: Object.freeze({ weight: 5, cap: 10, severity: 'medium', class: 'weak' }),
    possible_background_speech: Object.freeze({ weight: 0, cap: 0, severity: 'medium', class: 'uncertain' }),
    multiple_speakers: Object.freeze({ weight: 0, cap: 0, severity: 'medium', class: 'unimplemented-low-confidence' }),
    camera_unavailable: Object.freeze({ weight: 0, cap: 0, severity: 'low', class: 'availability-only' }),
    copy_attempt: Object.freeze({ weight: 5, cap: 10, severity: 'low', class: 'weak' }),
    paste_attempt: Object.freeze({ weight: 5, cap: 10, severity: 'low', class: 'weak' }),
    print_attempt: Object.freeze({ weight: 8, cap: 16, severity: 'low', class: 'weak' }),
    face_absent: Object.freeze({ weight: 5, cap: 15, severity: 'medium', class: 'context-dependent', confirmedAfterMs: 3000, durationStepMs: 10000 }),
    large_paste: Object.freeze({ weight: 8, cap: 16, severity: 'medium', class: 'context-dependent' }),
    multiple_faces: Object.freeze({ weight: 20, cap: 60, severity: 'high', class: 'potentially-stronger' }),
  }),
});

function parseDetails(details) {
  if (typeof details !== 'string') return details && typeof details === 'object' ? details : {};
  try { const parsed = JSON.parse(details); return parsed && typeof parsed === 'object' ? parsed : {}; }
  catch { return {}; }
}
function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}
function eventKey(event) { return event.id != null ? `id:${event.id}` : `${event.eventType}:${event.occurredAt || ''}:${stableStringify(parseDetails(event.details))}`; }
function priorityFor(score, policy) { if (score > policy.thresholds.mediumMax) return 'high'; if (score > policy.thresholds.lowMax) return 'medium'; return 'low'; }
function reason(label, count, contribution, eventIds, note) { return { text: `${label}: ${count} validated event${count === 1 ? '' : 's'} contributed ${contribution} review point${contribution === 1 ? '' : 's'}. ${note}`, eventIds, contribution }; }
function faceAbsenceEpisodes(list, config) {
  const episodes = new Map();
  for (const event of list) {
    const details = parseDetails(event.details);
    const episodeKey = details.episodeId ? `episode:${details.episodeId}` : `legacy:${eventKey(event)}`;
    const duration = Number(details.durationMs);
    const validDuration = Number.isFinite(duration) && duration >= config.confirmedAfterMs ? duration : null;
    if (details.episodeId && validDuration === null) continue;
    const current = episodes.get(episodeKey) || { events: [], maxDurationMs: 0 };
    current.events.push(event);
    current.maxDurationMs = Math.max(current.maxDurationMs, validDuration || 0);
    episodes.set(episodeKey, current);
  }
  return [...episodes.values()];
}

export function calculateRiskScore(inputEvents = [], policy = RISK_POLICY, sessionId = null) {
  const configuredTypes = new Set(Object.keys(policy.events));
  const unique = new Map();
  let ignoredEvents = 0;
  for (const event of Array.isArray(inputEvents) ? inputEvents : []) {
    if (!event || typeof event.eventType !== 'string' || !configuredTypes.has(event.eventType)
      || (sessionId != null && event.sessionId != null && String(event.sessionId) !== String(sessionId))) {
      ignoredEvents += 1;
      continue;
    }
    const key = eventKey(event);
    if (!unique.has(key)) unique.set(key, { ...event, details: parseDetails(event.details) });
  }
  const events = [...unique.values()];
  const grouped = Object.fromEntries([...configuredTypes].map(type => [type, events.filter(event => event.eventType === type)]));
  const contributions = {};
  const reasons = [];
  let score = 0;
  const contextRaw = Math.min(policy.events.tab_hidden?.cap || 0, (grouped.tab_hidden?.length || 0) * (policy.events.tab_hidden?.weight || 0))
    + Math.min(policy.events.window_blur?.cap || 0, (grouped.window_blur?.length || 0) * (policy.events.window_blur?.weight || 0));
  const contextWillCap = contextRaw > policy.correlatedContextCap;
  for (const [type, config] of Object.entries(policy.events)) {
    const list = grouped[type] || [];
    if (!list.length) continue;
    let count = list.length;
    let contribution = config.weight === 0 ? 0 : Math.min(config.cap, count * config.weight);
    let episodes;
    if (type === 'face_absent') {
      episodes = faceAbsenceEpisodes(list, config);
      count = episodes.reduce((total, episode) => total + episode.events.length, 0);
      contribution = Math.min(config.cap, episodes.reduce((total, episode) => {
        const durationUnits = episode.maxDurationMs > 0
          ? Math.max(1, Math.ceil(episode.maxDurationMs / config.durationStepMs))
          : 1; // Legacy rows were emitted only after the detector's confirmation window.
        return total + config.weight * durationUnits;
      }, 0));
    }
    const rawContribution = contribution;
    contributions[type] = {
      count,
      ...(episodes ? { episodes: episodes.length } : {}),
      contribution,
      rawContribution,
      cap: config.cap,
      severity: config.severity,
      eventIds: list.map(event => event.id).filter(id => id != null),
      latestAt: list.map(event => event.occurredAt).filter(Boolean).sort().at(-1) || null,
    };
    score += contribution;
    if (type === 'face_absent' && count === 0) continue;
    if (config.weight === 0) {
      const note = type === 'possible_background_speech'
        ? 'The local microphone-energy heuristic is low confidence and cannot identify the speaker.'
        : type === 'multiple_speakers'
          ? 'No verified speaker-identification implementation is configured; no score is assigned.'
          : 'Monitoring availability is recorded for context and does not imply candidate behavior.';
      reasons.push(reason(type, count, 0, contributions[type].eventIds, note));
      continue;
    }
    if (contextWillCap && (type === 'tab_hidden' || type === 'window_blur')) continue;
    const note = type === 'multiple_faces' ? 'Repeated detections are capped and remain indicators, not identity proof.'
      : type === 'face_absent' ? 'Sustained absence is grouped by detector episode; camera or detection unavailability is not scored as absence.'
        : type === 'large_paste' ? 'A paste event does not establish where content came from.'
          : 'This is a weak or context-dependent signal and is not proof of misconduct.';
    reasons.push(reason(type, count, contribution, contributions[type].eventIds, note));
  }
  const contextEvents = [...(grouped.tab_hidden || []), ...(grouped.window_blur || [])];
  let correlatedContext;
  if (contextWillCap) {
    score -= contextRaw - policy.correlatedContextCap;
    if (contributions.tab_hidden) contributions.tab_hidden.contribution = 0;
    if (contributions.window_blur) contributions.window_blur.contribution = 0;
    correlatedContext = { eventTypes: ['tab_hidden', 'window_blur'], rawContribution: contextRaw, contribution: policy.correlatedContextCap, cap: policy.correlatedContextCap, eventIds: contextEvents.map(event => event.id).filter(id => id != null) };
    reasons.push(reason('Tab/focus context cluster', contextEvents.length, policy.correlatedContextCap, correlatedContext.eventIds, 'Tab hidden and window blur may describe the same user action, so their combined contribution is capped.'));
  }
  score = Math.max(0, Math.min(100, Math.round(score)));
  const latestEvent = events.reduce((latest, event) => !latest || new Date(event.occurredAt || 0) > new Date(latest.occurredAt || 0) ? event : latest, null);
  const ids = events.map(event => Number(event.id)).filter(Number.isSafeInteger);
  const priority = priorityFor(score, policy);
  return {
    score, priority, reviewRecommended: priority === 'high', reasons,
    updatedAt: latestEvent?.occurredAt || null,
    lastEventId: ids.length ? Math.max(...ids) : 0,
    evidenceSummary: {
      uniqueEventCount: events.length, ignoredEventCount: ignoredEvents,
      eventTypes: Object.fromEntries(Object.entries(grouped).filter(([, list]) => list.length).map(([type, list]) => [type, {
        count: contributions[type]?.count ?? list.length,
        ...(contributions[type]?.episodes != null ? { episodes: contributions[type].episodes } : {}),
        contribution: contributions[type]?.contribution || 0,
        rawContribution: contributions[type]?.rawContribution || 0,
        cap: contributions[type]?.cap || 0,
        severity: contributions[type]?.severity || policy.events[type]?.severity || null,
        eventIds: contributions[type]?.eventIds || [],
        latestAt: contributions[type]?.latestAt || null,
      }])),
      correlatedContext,
    },
    limitations: 'This deterministic score represents review priority, not the probability that a candidate cheated. Automated signals can have benign explanations and are not proof of misconduct.',
    policyVersion: policy.version,
  };
}
