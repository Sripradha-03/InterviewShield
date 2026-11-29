import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { pool } from '../src/config/db.js';
import interviewRoutes from '../src/routes/interviews.js';

process.env.JWT_SECRET = 'test-only-interviewshield-secret';
const originalExecute = pool.execute;
const originalGetConnection = pool.getConnection;
let answers;
const socketEvents = [];

function token(user) { return jwt.sign(user, process.env.JWT_SECRET); }
function request(method, path, auth, body) {
  return new Promise((resolve, reject) => {
    const req = { method, url: path, originalUrl: path, baseUrl: '', headers: { authorization: `Bearer ${auth}`, 'content-type': 'application/json' }, body, app: { get(name) { return name === 'io' ? { to(room) { return { emit(event, payload) { socketEvents.push({ room, event, payload }); } }; } } : undefined; } } };
    const response = { statusCode: 200, headers: {}, status(code) { this.statusCode = code; return this; }, setHeader(name, value) { this.headers[name] = value; }, getHeader(name) { return this.headers[name]; }, json(value) { resolve({ status: this.statusCode, body: value }); }, end() { resolve({ status: this.statusCode, body: {} }); } };
    interviewRoutes.handle(req, response, error => error ? reject(error) : resolve({ status: response.statusCode, body: {} }));
  });
}

beforeEach(async () => {
  answers = new Map();
  socketEvents.length = 0;
  pool.execute = async (sql, params = []) => {
    if (sql.startsWith('SELECT t.id, t.session_id AS sessionId')) return [[{ id: 501, sessionId: 10, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, sessionCode: 'ABCD1234', title: 'Test', status: 'waiting', candidateId: null }]];
    if (sql.startsWith('SELECT id, candidate_id, status FROM interview_sessions')) return [[{ id: 10, candidate_id: 2, status: 'active' }]];
    if (sql.startsWith('SELECT id, candidate_id FROM interview_sessions')) return [[{ id: 10, candidate_id: 2 }]];
    if (sql.startsWith('SELECT s.id, s.session_code AS sessionCode')) return [[{ id: 10, sessionCode: 'ABCD1234', title: 'Test', status: 'active', recruiterId: 1, candidateId: 2 }]];
    if (sql.startsWith('SELECT sq.id AS sessionQuestionId')) return [[]];
    if (sql.startsWith('SELECT id, event_type AS eventType, severity, details, occurred_at AS occurredAt')) return [[{ id: 1, eventType: 'face_absent', severity: 'medium', details: { durationMs: 3000, episodeId: 'absence-a' }, occurredAt: '2026-01-01T00:00:03Z' }]];
    if (sql.startsWith('SELECT id, session_id AS sessionId, event_type AS eventType')) return [[{ id: 1, sessionId: params[0], eventType: 'face_absent', severity: 'medium', details: { durationMs: 3000, episodeId: 'absence-a' }, occurredAt: '2026-01-01T00:00:03Z' }]];
    if (sql.startsWith('SELECT id FROM session_questions')) return params[0] === 101 && params[1] === 10 ? [[{ id: 101 }]] : [[]];
    if (sql.startsWith('INSERT INTO answers')) { answers.set(`${params[0]}:${params[1]}:${params[2]}`, { id: answers.size + 1, sessionId: params[0], sessionQuestionId: params[1], candidateId: params[2], answerText: params[3], submittedAt: '2026-01-01T00:00:00Z', questionText: 'Explain the test.' }); return [{}]; }
    if (sql.includes('FROM interview_sessions') && sql.includes('recruiter_id AS recruiterId')) return (params[0] === '10' || params[0] === 10) && (params.length < 2 || params[1] === 1) ? [[{ id: 10, recruiterId: 1, candidateId: 2 }]] : [[]];
    if (sql.includes('COUNT(*) AS questionCount')) return [[{ questionCount: 1, answeredCount: answers.size ? 1 : 0 }]];
    if (sql.startsWith("UPDATE interview_sessions SET status='completed'")) return [{ affectedRows: 1 }];
    if (sql.startsWith('UPDATE interview_invitation_tokens')) return [{ affectedRows: 1 }];
    if (sql.includes('FROM answers a JOIN session_questions')) return [[...answers.values()].filter(answer => answer.sessionId === Number(params[0])).map(answer => ({ id: answer.id, sessionQuestionId: answer.sessionQuestionId, answerText: answer.answerText, submittedAt: answer.submittedAt, questionText: answer.questionText }))];
    throw new Error(`Unexpected query: ${sql}`);
  };
});

test('candidate invitation validation uses the authenticated GET route and token path parameter', async () => {
  const candidate = token({ id: 2, role: 'candidate' });
  const rawInvitationToken = 'A'.repeat(43);
  const response = await request('GET', `/invitation/${rawInvitationToken}`, candidate);
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.invitation, {
    sessionCode: 'ABCD1234', title: 'Test', status: 'waiting', expiresAt: response.body.invitation.expiresAt,
  });
  assert.ok(new Date(response.body.invitation.expiresAt).getTime() > Date.now());
  const recruiterResponse = await request('GET', `/invitation/${rawInvitationToken}`, token({ id: 1, role: 'recruiter' }));
  assert.equal(recruiterResponse.status, 403);
});

afterEach(async () => {
  pool.execute = originalExecute;
  pool.getConnection = originalGetConnection;
});

test('answer submission persists and resubmission updates the session question', async () => {
  const candidateToken = token({ id: 2, role: 'candidate', name: 'Candidate' });
  let response = await request('POST', '/10/answers', candidateToken, { sessionQuestionId: 101, answerText: 'first answer' });
  assert.equal(response.status, 200);
  response = await request('POST', '/10/answers', candidateToken, { sessionQuestionId: 101, answerText: 'updated answer' });
  assert.equal(response.status, 200);
  assert.equal(answers.size, 1);
  assert.equal([...answers.values()][0].answerText, 'updated answer');
  const recruiter = token({ id: 1, role: 'recruiter', name: 'Recruiter' });
  response = await request('GET', '/10/answers', recruiter);
  assert.equal(response.status, 200);
  assert.equal(response.body.answers[0].answerText, 'updated answer');
});

test('answer submission rejects a question belonging to another session and recruiter ownership is enforced', async () => {
  const candidateToken = token({ id: 2, role: 'candidate', name: 'Candidate' });
  let response = await request('POST', '/10/answers', candidateToken, { sessionQuestionId: 202, answerText: 'cross-session answer' });
  assert.equal(response.status, 400);
  assert.equal(answers.size, 0);
  response = await request('GET', '/10/answers', token({ id: 999, role: 'recruiter' }));
  assert.equal(response.status, 404);
});

test('candidate authorization rejects a candidate who is not assigned to the answer session', async () => {
  const otherCandidate = token({ id: 3, role: 'candidate', name: 'Other' });
  const response = await request('POST', '/10/answers', otherCandidate, { sessionQuestionId: 101, answerText: 'not allowed' });
  assert.equal(response.status, 403);
  assert.equal(answers.size, 0);
});

test('candidate can restore saved answers and cannot read another candidate session', async () => {
  const candidate = token({ id: 2, role: 'candidate' });
  answers.set('10:101:2', { id: 1, sessionId: 10, sessionQuestionId: 101, candidateId: 2, answerText: 'saved answer', submittedAt: '2026-01-01T00:00:00Z', questionText: 'Explain the test.' });
  let response = await request('GET', '/10/answers', candidate);
  assert.equal(response.status, 200);
  assert.equal(response.body.answers[0].answerText, 'saved answer');
  response = await request('GET', '/10/answers', token({ id: 3, role: 'candidate' }));
  assert.equal(response.status, 403);
});

test('candidate cannot inspect a session before it is assigned to their account', async () => {
  const response = await request('GET', '/code/ABCD1234', token({ id: 3, role: 'candidate' }));
  assert.equal(response.status, 403);
});

test('recruiter session detail returns a persisted, session-scoped risk assessment', async () => {
  const response = await request('GET', '/code/ABCD1234', token({ id: 1, role: 'recruiter' }));
  assert.equal(response.status, 200);
  assert.equal(response.body.events[0].eventType, 'face_absent');
  assert.equal(response.body.riskAssessment.score, 5);
  assert.equal(response.body.riskAssessment.evidenceSummary.eventTypes.face_absent.contribution, 5);
  assert.equal(response.body.riskAssessment.evidenceSummary.eventTypes.face_absent.severity, 'medium');
});

test('candidate completion requires all answers and persists completed status', async () => {
  const candidate = token({ id: 2, role: 'candidate' });
  let response = await request('POST', '/10/complete', candidate, {});
  assert.equal(response.status, 409);
  answers.set('10:101:2', { id: 1, sessionId: 10, sessionQuestionId: 101, candidateId: 2, answerText: 'saved answer' });
  response = await request('POST', '/10/complete', candidate, {});
  assert.equal(response.status, 200);
  assert.equal(response.body.status, 'completed');
});

test('recruiter can end only an owned active or waiting session once', async () => {
  const recruiter = token({ id: 1, role: 'recruiter', name: 'Recruiter' });
  let status = 'active';
  let endedAt = null;
  pool.execute = async (sql, params = []) => {
    if (sql.startsWith('SELECT id, status, ended_at AS endedAt FROM interview_sessions WHERE id=? AND recruiter_id=?')) return params[1] === 1 ? [[{ id: 10, status, endedAt }]] : [[]];
    if (sql.startsWith("UPDATE interview_sessions SET status='completed'")) { status = 'completed'; endedAt = new Date('2026-01-01T00:00:00Z'); return [{ affectedRows: 1 }]; }
    if (sql.startsWith('SELECT ended_at AS endedAt FROM interview_sessions WHERE id=? AND recruiter_id=?')) return [[{ endedAt }]];
    if (sql.startsWith('UPDATE interview_invitation_tokens')) return [{ affectedRows: 1 }];
    throw new Error(`Unexpected query: ${sql}`);
  };
  let response = await request('POST', '/10/end', recruiter, {});
  assert.equal(response.status, 200);
  assert.equal(response.body.status, 'completed');
  assert.equal(socketEvents.some(event => event.room === 'session:10' && event.event === 'session:ended'), true);
  response = await request('POST', '/10/end', recruiter, {});
  assert.equal(response.status, 200);
  assert.equal(response.body.alreadyEnded, true);
  response = await request('POST', '/10/end', token({ id: 99, role: 'recruiter' }), {});
  assert.equal(response.status, 404);
});
