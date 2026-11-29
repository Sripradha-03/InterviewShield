import test from 'node:test';
import assert from 'node:assert/strict';
import { api } from '../src/api/http.js';

test('API transport failures are reported as network/configuration errors, not media permission errors', async () => {
  const previousFetch = globalThis.fetch;
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => null };
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  try {
    await assert.rejects(api('/auth/login', { method: 'POST', body: '{}' }), error => {
      assert.equal(error.code, 'API_NETWORK_ERROR');
      assert.match(error.message, /Could not reach the InterviewShield API/);
      assert.match(error.message, /Browser detail: Failed to fetch/);
      return true;
    });
  } finally {
    globalThis.fetch = previousFetch;
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
  }
});
