import test from 'node:test';
import assert from 'node:assert/strict';
import { getShortcutEvent, isRecentShortcut } from '../src/utils/shortcutMonitoring.js';

test('shortcut detection supports Control and Command without preventing the browser action', () => {
  assert.deepEqual(getShortcutEvent({ key: 'c', ctrlKey: true, metaKey: false, repeat: false }), { eventType: 'copy_attempt', modifier: 'Control', key: 'c' });
  assert.deepEqual(getShortcutEvent({ key: 'v', ctrlKey: false, metaKey: true, repeat: false }), { eventType: 'paste_attempt', modifier: 'Meta', key: 'v' });
  assert.deepEqual(getShortcutEvent({ key: 'P', ctrlKey: true, metaKey: false, repeat: false }), { eventType: 'print_attempt', modifier: 'Control', key: 'p' });
});

test('shortcut detection ignores unrelated, repeated, and unmodified keys', () => {
  assert.equal(getShortcutEvent({ key: 'c', ctrlKey: false, metaKey: false, repeat: false }), null);
  assert.equal(getShortcutEvent({ key: 'c', ctrlKey: true, metaKey: false, repeat: true }), null);
  assert.equal(getShortcutEvent({ key: 'x', ctrlKey: true, metaKey: false, repeat: false }), null);
});

test('browser copy/paste/print events are suppressed briefly after the matching shortcut', () => {
  assert.equal(isRecentShortcut(1000, 1500), true);
  assert.equal(isRecentShortcut(1000, 2001), false);
  assert.equal(isRecentShortcut(undefined, 1000), false);
  assert.equal(isRecentShortcut(1100, 1000), false);
});
