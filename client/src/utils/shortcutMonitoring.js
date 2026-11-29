const shortcutTypes = { c: 'copy_attempt', v: 'paste_attempt', p: 'print_attempt' };

export function getShortcutEvent(event) {
  if (!event || event.repeat || (!event.ctrlKey && !event.metaKey)) return null;
  const key = String(event.key || '').toLowerCase();
  const eventType = shortcutTypes[key];
  if (!eventType) return null;
  return { eventType, modifier: event.metaKey ? 'Meta' : 'Control', key };
}

export function isRecentShortcut(recentAt, now = Date.now(), windowMs = 1000) {
  return Number.isFinite(recentAt) && now - recentAt >= 0 && now - recentAt <= windowMs;
}
