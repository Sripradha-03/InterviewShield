import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import jwt from 'jsonwebtoken';
import { pool } from '../src/config/db.js';
import interviewRoutes from '../src/routes/interviews.js';

process.env.JWT_SECRET = 'test-only-interviewshield-secret';
const originalExecute = pool.execute;
const referenceDirectory = path.resolve('private/reference-photos');
const requireClient = createRequire(path.resolve('../client/package.json'));
const sharp = requireClient('sharp');
const png = `data:image/png;base64,${(await sharp({ create: { width: 1, height: 1, channels: 3, background: { r: 0, g: 0, b: 0 } } }).png().toBuffer()).toString('base64')}`;

function recruiterToken() { return jwt.sign({ id: 1, role: 'recruiter', name: 'Recruiter' }, process.env.JWT_SECRET); }
function candidateToken(id = 1) { return jwt.sign({ id, role: 'candidate', name: 'Candidate' }, process.env.JWT_SECRET); }
function invoke(method, url, token, body = {}) {
  return new Promise((resolve, reject) => {
    const req = { method, url, originalUrl: url, baseUrl: '', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body };
    const response = { statusCode: 200, headers: {}, status(code) { this.statusCode = code; return this; }, setHeader(name, value) { this.headers[name] = value; }, getHeader(name) { return this.headers[name]; }, json(value) { resolve({ status: this.statusCode, body: value, headers: this.headers }); }, end() { resolve({ status: this.statusCode, body: {} }); } };
    interviewRoutes.handle(req, response, error => error ? reject(error) : resolve({ status: response.statusCode, body: {} }));
  });
}

afterEach(async () => {
  pool.execute = originalExecute;
  await fs.rm(referenceDirectory, { recursive: true, force: true });
});

test('authorized registration writes private storage and returns registered status', async () => {
  const statements = [];
  pool.execute = async (sql) => {
    statements.push(sql);
    if (sql.startsWith('SELECT id FROM interview_sessions')) return [[{ id: 77 }]];
    if (sql.startsWith('SELECT storage_ref')) return [[]];
    if (sql.startsWith('INSERT INTO identity_reference_photos')) return [{}];
    throw new Error(`Unexpected query: ${sql}`);
  };
  const response = await invoke('POST', '/77/reference-photo', recruiterToken(), { imageData: png, mimeType: 'image/png' });
  assert.equal(response.status, 201);
  assert.equal(response.body.referencePhotoRegistered, true);
  assert.equal(response.body.registrationStatus, 'Reference photo registered');
  const files = await fs.readdir(referenceDirectory);
  assert.ok(files.length >= 1);
  assert.ok(statements.some(sql => sql.startsWith('INSERT INTO identity_reference_photos')));
});

test('persisted registration status reloads separately from verification availability', async () => {
  pool.execute = async (sql) => {
    if (sql.includes('LEFT JOIN identity_reference_photos')) return [[{ id: 77, photoId: 9 }]];
    throw new Error(`Unexpected query: ${sql}`);
  };
  const response = await invoke('GET', '/77/identity-status', recruiterToken());
  assert.equal(response.status, 200);
  assert.equal(response.body.referencePhotoRegistered, true);
  assert.equal(response.body.verificationStatus, 'Pending');
  assert.match(response.body.reason, /one-time candidate identity review/i);
});

test('missing, invalid, and unauthorized registrations fail without exposing storage details', async () => {
  pool.execute = async (sql) => sql.startsWith('SELECT id FROM interview_sessions') ? [[{ id: 77 }]] : (() => { throw new Error(`Unexpected query: ${sql}`); })();
  let response = await invoke('POST', '/77/reference-photo', recruiterToken(), {});
  assert.equal(response.status, 400);
  assert.match(response.body.error, /reference photo data is required/i);
  response = await invoke('POST', '/77/reference-photo', recruiterToken(), { imageData: 'data:image/png;base64,ZmFrZQ==', mimeType: 'image/png' });
  assert.equal(response.status, 400);
  assert.doesNotMatch(JSON.stringify(response.body), /reference-photos|C:\\|token/i);
  pool.execute = async (sql) => sql.startsWith('SELECT id FROM interview_sessions') ? [[]] : (() => { throw new Error(`Unexpected query: ${sql}`); })();
  response = await invoke('POST', '/88/reference-photo', recruiterToken(), { imageData: png, mimeType: 'image/png' });
  assert.equal(response.status, 404);
});

test('identity review requires the assigned candidate and a validated frame', async () => {
  pool.execute = async (sql) => {
    if (sql.includes('candidate_id AS candidateId')) return [[{ id: 77, candidateId: 9, status: 'active', storageRef: 'private.jpg' }]];
    throw new Error(`Unexpected query: ${sql}`);
  };
  let response = await invoke('POST', '/77/identity-verify', candidateToken(1), {});
  assert.equal(response.status, 403);

  pool.execute = async (sql) => {
    if (sql.includes('candidate_id AS candidateId')) return [[{ id: 77, candidateId: 1, status: 'active', storageRef: 'private.jpg' }]];
    throw new Error(`Unexpected query: ${sql}`);
  };
  response = await invoke('POST', '/77/identity-verify', candidateToken(1), {});
  assert.equal(response.status, 400);
  assert.match(response.body.error, /candidate frame data is required/i);
});

test('reference photo retrieval is recruiter-authorized and private', async () => {
  await fs.mkdir(referenceDirectory, { recursive: true });
  await fs.writeFile(path.join(referenceDirectory, 'registered.png'), Buffer.from([1, 2, 3]));
  pool.execute = async (sql, params) => sql.includes('JOIN identity_reference_photos') && params[1] === 1 ? [[{ storageRef: 'registered.png', mimeType: 'image/png' }]] : [[]];
  const authorized = await invoke('GET', '/77/reference-photo', recruiterToken());
  assert.equal(authorized.status, 200);
  assert.equal(authorized.body.imageData, 'data:image/png;base64,AQID');
  assert.equal(authorized.headers['Cache-Control'], 'private, no-store');
  const unauthorized = await invoke('GET', '/77/reference-photo', candidateToken(1));
  assert.equal(unauthorized.status, 403);
});

test('an assigned candidate camera denial is persisted as unavailable, not verified', async () => {
  let stored;
  pool.execute = async (sql, params = []) => {
    if (sql.startsWith('SELECT id, candidate_id AS candidateId, status')) return [[{ id: 77, candidateId: 1, status: 'active' }]];
    if (sql.startsWith('INSERT INTO identity_verification_reviews')) { stored = params; return [{}]; }
    throw new Error(`Unexpected query: ${sql}`);
  };
  const response = await invoke('POST', '/77/identity-verify/unavailable', candidateToken(1), { reasonCode: 'camera_permission_denied' });
  assert.equal(response.status, 200);
  assert.equal(response.body.verificationStatus, 'Unavailable');
  assert.match(response.body.reason, /denied camera permission/i);
  assert.equal(stored[3], 'Unavailable');
});

test('only the owning recruiter can persist an authorized manual review decision', async () => {
  let stored;
  pool.execute = async (sql, params = []) => {
    if (sql.includes('LEFT JOIN identity_reference_photos')) return params[1] === 1 ? [[{ candidateId: 2, photoId: 5 }]] : [[]];
    if (sql.startsWith('INSERT INTO identity_verification_reviews')) { stored = params; return [{}]; }
    throw new Error(`Unexpected query: ${sql}`);
  };
  const response = await invoke('POST', '/77/identity-manual-review', recruiterToken(), { decision: 'consistent' });
  assert.equal(response.status, 200);
  assert.equal(response.body.verificationStatus, 'Manual Review Complete');
  assert.equal(stored[1], 2);
  assert.equal(stored[2], 1);
  assert.match(response.body.reason, /not proof of legal identity/i);
  const otherRecruiter = await invoke('POST', '/77/identity-manual-review', jwt.sign({ id: 999, role: 'recruiter' }, process.env.JWT_SECRET), { decision: 'consistent' });
  assert.equal(otherRecruiter.status, 404);
});
