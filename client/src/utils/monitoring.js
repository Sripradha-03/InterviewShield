export function mergeMonitoringEvents(current = [], incoming = []) {
  const seen = new Set();
  return [...current, ...incoming].filter(Boolean).filter(event => {
    const key = event.id || `${event.eventType}:${event.occurredAt}:${JSON.stringify(event.details || {})}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((left, right) => new Date(right.occurredAt || 0) - new Date(left.occurredAt || 0));
}
