import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { authRequired } from '../src/middleware/auth.js';

process.env.JWT_SECRET = 'test-only-interviewshield-secret';

function response() {
  return { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; } };
}

test('missing bearer token is authentication failure, not invitation expiry', () => {
  const res = response(); let called = false;
  authRequired({ headers: {} }, res, () => { called = true; });
  assert.equal(called, false);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.error, 'Sign in required.');
});

test('invalid bearer token is reported as an expired authentication session', () => {
  const res = response(); let called = false;
  authRequired({ headers: { authorization: 'Bearer invalid-token' } }, res, () => { called = true; });
  assert.equal(called, false);
  assert.equal(res.statusCode, 401);
  assert.match(res.body.error, /Session expired/i);
});

test('valid candidate bearer token is accepted for invitation authorization', () => {
  const token = jwt.sign({ id: 7, role: 'candidate' }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const req = { headers: { authorization: `Bearer ${token}` } }; const res = response(); let called = false;
  authRequired(req, res, () => { called = true; });
  assert.equal(called, true);
  assert.equal(req.user.id, 7);
  assert.equal(req.user.role, 'candidate');
});
