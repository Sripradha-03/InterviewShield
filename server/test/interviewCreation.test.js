import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { pool } from '../src/config/db.js';
import interviewRoutes from '../src/routes/interviews.js';

process.env.JWT_SECRET = 'test-only-interviewshield-secret';
const originalExecute = pool.execute;
const originalGetConnection = pool.getConnection;
let order;

function invokeCreate(auth, body) {
  return new Promise((resolve, reject) => {
    const req = { method: 'POST', url: '/', originalUrl: '/', baseUrl: '', headers: { authorization: `Bearer ${auth}`, 'content-type': 'application/json' }, body };
    const response = { statusCode: 200, headers: {}, status(code) { this.statusCode = code; return this; }, setHeader(name, value) { this.headers[name] = value; }, getHeader(name) { return this.headers[name]; }, json(value) { resolve({ status: this.statusCode, body: value }); }, end() { resolve({ status: this.statusCode, body: {} }); } };
    interviewRoutes.handle(req, response, error => error ? reject(error) : resolve({ status: response.statusCode, body: {} }));
  });
}

beforeEach(async () => {
  order = [];
  pool.execute = async sql => sql.startsWith('SELECT id FROM questions') ? [[{ id: 30 }, { id: 10 }, { id: 20 }]] : (() => { throw new Error(`Unexpected pool query: ${sql}`); })();
  pool.getConnection = async () => ({
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    execute: async (sql, params = []) => {
      if (sql.startsWith('SELECT id FROM interview_sessions')) return [[]];
      if (sql.startsWith('INSERT INTO interview_sessions')) return [{ insertId: 77 }];
      if (sql.startsWith('INSERT INTO session_questions')) { order.push({ questionId: params[1], questionOrder: params[2] }); return [{}]; }
      if (sql.startsWith('SELECT question_id AS questionId')) return [[...order].map(item => ({ questionId: item.questionId, questionOrder: item.questionOrder }))];
      throw new Error(`Unexpected connection query: ${sql}`);
    },
  });
});

afterEach(async () => {
  pool.execute = originalExecute;
  pool.getConnection = originalGetConnection;
});

test('session creation preserves the recruiter-selected question ordering', async () => {
  const recruiterToken = jwt.sign({ id: 1, role: 'recruiter', name: 'Recruiter' }, process.env.JWT_SECRET);
  const response = await invokeCreate(recruiterToken, { title: 'Ordered test', durationMinutes: 30, questionIds: [30, 10, 20] });
  assert.equal(response.status, 201);
  assert.deepEqual(order, [{ questionId: 30, questionOrder: 1 }, { questionId: 10, questionOrder: 2 }, { questionId: 20, questionOrder: 3 }]);
  assert.deepEqual(response.body.interview.questionIds, [30, 10, 20]);
  assert.equal(response.body.interview.questionCount, 3);
});

test('empty selection is rejected before session creation', async () => {
  const recruiterToken = jwt.sign({ id: 1, role: 'recruiter', name: 'Recruiter' }, process.env.JWT_SECRET);
  const response = await invokeCreate(recruiterToken, { title: 'Empty test', durationMinutes: 30, questionIds: [] });
  assert.equal(response.status, 400);
  assert.match(response.body.error, /select at least one question/i);
  assert.deepEqual(order, []);
});
