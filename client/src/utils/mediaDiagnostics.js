export function mediaDebug(event, details = {}) {
  if (import.meta.env.DEV) console.info(`[InterviewShield media] ${event}`, details);
}

export function mediaDebugError(event, error) {
  if (!import.meta.env.DEV) return;
  console.warn(`[InterviewShield media] ${event}`, {
    name: error?.name || 'Error',
    message: error?.message || String(error || 'Unknown error'),
  });
}
