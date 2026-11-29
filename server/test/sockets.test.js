import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { pool } from '../src/config/db.js';
import { attachSockets } from '../src/sockets/index.js';

process.env.JWT_SECRET = 'test-only-interviewshield-secret';
const originalExecute = pool.execute;

afterEach(() => { pool.execute = originalExecute; });

test('authorized session joins report peers and signaling is scoped to active assignments', async () => {
  let sessionStatus = 'active';
  pool.execute = async sql => sql.includes('FROM interview_sessions')
    ? [[{ id: 10, recruiter_id: 1, candidate_id: 2, status: sessionStatus }]]
    : (() => { throw new Error(`Unexpected query: ${sql}`); })();

  const handlers = {};
  const relayed = [];
  const rooms = new Map([['session:10', new Set(['recruiter-socket'])]]);
  let connectHandler;
  const io = {
    sockets: { adapter: { rooms }, sockets: new Map() },
    use(handler) { this.middleware = handler; },
    on(event, handler) { if (event === 'connection') connectHandler = handler; },
    to(room) { return { emit(event, payload) { relayed.push({ room, event, payload }); } }; },
  };
  attachSockets(io);

  const recruiter = {
    id: 'recruiter-socket', data: { sessionId: 10, sessionRole: 'recruiter' },
    emit(event, payload) { relayed.push({ room: this.id, event, payload }); },
  };
  io.sockets.sockets.set(recruiter.id, recruiter);

  const socket = {
    id: 'candidate-socket',
    handshake: { auth: { token: jwt.sign({ id: 2, role: 'candidate' }, process.env.JWT_SECRET) } },
    data: {},
    on(event, handler) { handlers[event] = handler; },
    emit() {},
    join(room) { if (!rooms.has(room)) rooms.set(room, new Set()); rooms.get(room).add(this.id); },
    to(room) { return { emit(event, payload) { relayed.push({ room, event, payload }); } }; },
  };
  io.sockets.sockets.set(socket.id, socket);
  await new Promise((resolve, reject) => io.middleware(socket, error => error ? reject(error) : resolve()));
  connectHandler(socket);

  const result = await new Promise(resolve => handlers['session:join']({ sessionCode: 'ABCD1234' }, resolve));
  assert.equal(result.ok, true);
  assert.equal(result.role, 'candidate');
  assert.equal(result.peerReady, true);
  assert.equal(rooms.get('session:10').has('candidate-socket'), true);
  assert.deepEqual(await new Promise(resolve => handlers['session:media-status']({ camera: 'ready', microphone: 'ready' }, resolve)), { ok: true });
  assert.deepEqual(socket.data.mediaStatus, { camera: 'ready', microphone: 'ready' });
  handlers['webrtc:offer']({ description: { type: 'offer', sdp: 'v=0\r\n' } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(relayed.some(item => item.event === 'webrtc:offer' && item.room === 'recruiter-socket'), true);
  // Either assigned peer may offer after tracks are added; the opposite peer answers.
  handlers['webrtc:answer']({ description: { type: 'answer', sdp: 'v=0\r\n' } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(relayed.some(item => item.event === 'webrtc:answer' && item.room === 'recruiter-socket'), true);
  const relayedBeforeEnd = relayed.length;
  sessionStatus = 'completed';
  handlers['webrtc:offer']({ description: { type: 'offer', sdp: 'v=0\r\n' } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(relayed.length, relayedBeforeEnd);
});
