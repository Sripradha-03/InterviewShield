import test from 'node:test';
import assert from 'node:assert/strict';
import { invitationError } from '../src/utils/invitationErrors.js';

test('classifies authentication failure separately from invitation expiry', () => {
  assert.match(invitationError({ status: 401, message: 'Session expired. Please sign in again.' }), /sign-in session is no longer valid/i);
  assert.match(invitationError({ status: 404, message: 'This invitation is invalid, expired, or revoked.' }), /invitation is invalid, expired, or revoked/i);
});

test('classifies assignment, server, and network failures without bypassing authorization', () => {
  assert.match(invitationError({ status: 409, message: 'This interview is assigned to another candidate.' }), /assigned to another candidate/i);
  assert.match(invitationError({ status: 503, message: 'backend unavailable' }), /server could not validate/i);
  assert.match(invitationError({ code: 'API_NETWORK_ERROR', message: 'Could not reach API at https://10.187.13.99:4000/api.' }), /https:\/\/10\.187\.13\.99:4000\/api/);
  assert.match(invitationError(new TypeError('Failed to fetch')), /network\/TLS problem or a browser CORS block/i);
});
