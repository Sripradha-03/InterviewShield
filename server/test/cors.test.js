import test from 'node:test';
import assert from 'node:assert/strict';
import { createCorsOptions } from '../src/config/cors.js';

test('CORS permits the configured HTTPS LAN origin and required API preflight headers', () => {
  const options = createCorsOptions(['https://10.187.13.99:5173', 'http://localhost:5173']);
  let result;
  options.origin('https://10.187.13.99:5173', (error, allowed) => { result = { error, allowed }; });
  assert.deepEqual(result, { error: null, allowed: true });
  assert.ok(options.methods.includes('POST'));
  assert.ok(options.methods.includes('OPTIONS'));
  assert.ok(options.allowedHeaders.includes('Content-Type'));
  assert.ok(options.allowedHeaders.includes('Authorization'));
});

test('CORS rejects unconfigured origins and HTTP/HTTPS mismatches', () => {
  const options = createCorsOptions(['https://10.187.13.99:5173']);
  for (const origin of ['http://10.187.13.99:5173', 'https://10.187.13.99:5174', 'https://untrusted.example']) {
    options.origin(origin, error => assert.match(error.message, /Origin is not allowed/));
  }
});
