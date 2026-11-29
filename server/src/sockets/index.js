import jwt from 'jsonwebtoken';
import { recordEvent } from '../services/eventService.js';
import { pool } from '../config/db.js';
import { loadRiskAssessment } from '../services/riskScoring.js';

function socketDebug(event, details = {}) {
  if (process.env.NODE_ENV === 'development') console.info(`[InterviewShield socket] ${event}`, details);
}
function socketDebugError(event, error) {
  if (process.env.NODE_ENV === 'development') console.warn(`[InterviewShield socket] ${event}`, { name: error?.name || 'Error', message: error?.message || String(error) });
}

export function attachSockets(io) {
  io.use((socket, next) => {
    try {
      socket.user = jwt.verify(socket.handshake.auth?.token || '', process.env.JWT_SECRET);
      next();
    } catch { next(new Error('Authentication required')); }
  });

  io.on('connection', (socket) => {
    socket.on('session:join', async ({ sessionCode } = {}, callback = () => {}) => {
      try {
        const [rows] = await pool.execute('SELECT id, recruiter_id, candidate_id, status FROM interview_sessions WHERE session_code=?', [String(sessionCode || '').toUpperCase()]);
        const session = rows[0];
        if (!session) return callback({ error: 'Session not found.' });
        const isRecruiter = socket.user.role === 'recruiter' && Number(socket.user.id) === Number(session.recruiter_id);
        const isCandidate = socket.user.role === 'candidate' && Number(socket.user.id) === Number(session.candidate_id);
        if (!isRecruiter && !isCandidate) return callback({ error: 'Not authorized for this session.' });
        if (session.status === 'completed' || session.status === 'cancelled') return callback({ error: 'This interview has ended.', ended: true, status: session.status });
        if (socket.data.sessionId && Number(socket.data.sessionId) !== Number(session.id)) await socket.leave(`session:${socket.data.sessionId}`);
        socket.data.sessionId = session.id;
        socket.data.sessionCode = String(sessionCode).toUpperCase();
        socket.data.sessionRole = isRecruiter ? 'recruiter' : 'candidate';
        const room = `session:${session.id}`;
        const peerRole = isRecruiter ? 'candidate' : 'recruiter';
        const peerIds = [...(io.sockets.adapter.rooms.get(room) || [])].filter(id => id !== socket.id);
        const oppositePeer = peerIds.map(id => io.sockets.sockets?.get(id))
          .find(peer => peer?.data.sessionRole === peerRole && (!peer.data.peerSocketId || peer.data.peerSocketId === socket.id));
        const peerAlreadyPresent = Boolean(oppositePeer);
        socket.join(room);
        if (oppositePeer) {
          socket.data.peerSocketId = oppositePeer.id;
          oppositePeer.data.peerSocketId = socket.id;
        }
        callback({ ok: true, sessionId: session.id, role: socket.data.sessionRole, peerReady: peerAlreadyPresent, peerMediaStatus: oppositePeer?.data.mediaStatus || oppositePeer?.data.recruiterMediaStatus || null });
        socketDebug('authorized session room joined', { role: socket.data.sessionRole, peerPresent: peerAlreadyPresent, status: session.status });
        // Pair exactly one authorized candidate and recruiter. Do not broadcast signaling
        // to every tab in a room: duplicate tabs must not answer the same offer.
        if (oppositePeer) {
          socket.emit('session:peer-ready', { role: peerRole });
          io.to(oppositePeer.id).emit('session:peer-ready', { role: socket.data.sessionRole });
        }
      } catch (error) { console.error(error); callback({ error: 'Could not join live session.' }); }
    });

    // WebRTC signaling only: video travels over WebRTC, not through Socket.IO.
    for (const signal of ['webrtc:offer', 'webrtc:answer', 'webrtc:ice']) {
      socket.on(signal, async payload => {
        if (!socket.data.sessionId) return;
        if (!['candidate', 'recruiter'].includes(socket.data.sessionRole)) return;
        if (signal !== 'webrtc:ice' && (payload?.description?.type !== (signal === 'webrtc:offer' ? 'offer' : 'answer') || typeof payload.description.sdp !== 'string' || payload.description.sdp.length > 256_000)) return;
        if (signal === 'webrtc:ice' && (!payload?.candidate || typeof payload.candidate.candidate !== 'string' || payload.candidate.candidate.length > 4096)) return;
        try {
          const [sessions] = await pool.execute('SELECT recruiter_id, candidate_id, status FROM interview_sessions WHERE id=?', [socket.data.sessionId]);
          const session = sessions[0];
          const assigned = session && session.status === 'active' && (socket.data.sessionRole === 'candidate'
            ? Number(session.candidate_id) === Number(socket.user.id)
            : Number(session.recruiter_id) === Number(socket.user.id));
          if (!assigned) return;
          socketDebug('relaying WebRTC signaling', { signal, role: socket.data.sessionRole });
          const peerSocket = socket.data.peerSocketId && io.sockets.sockets?.get(socket.data.peerSocketId);
          if (!peerSocket || peerSocket.data.sessionId !== socket.data.sessionId || peerSocket.data.peerSocketId !== socket.id) return;
          io.to(peerSocket.id).emit(signal, payload);
        } catch (error) { socketDebugError('WebRTC signaling relay failed', error); }
      });
    }

    socket.on('session:recruiter-media-status', async (payload = {}) => {
      if (socket.data.sessionRole !== 'recruiter' || !socket.data.sessionId) return;
      if (typeof payload.camera !== 'boolean' || typeof payload.microphone !== 'boolean') return;
      try {
        const [sessions] = await pool.execute('SELECT recruiter_id, status FROM interview_sessions WHERE id=?', [socket.data.sessionId]);
        if (!sessions[0] || Number(sessions[0].recruiter_id) !== Number(socket.user.id) || sessions[0].status !== 'active') return;
        socket.data.recruiterMediaStatus = payload;
        const peerSocket = socket.data.peerSocketId && io.sockets.sockets?.get(socket.data.peerSocketId);
        if (!peerSocket || peerSocket.data.sessionId !== socket.data.sessionId || peerSocket.data.sessionRole !== 'candidate' || peerSocket.data.peerSocketId !== socket.id) return;
        peerSocket.emit('session:recruiter-media-status', payload);
      } catch (error) { socketDebugError('recruiter media status relay failed', error); }
    });

    socket.on('session:media-status', async (payload = {}, callback = () => {}) => {
      if (socket.data.sessionRole !== 'candidate' || !socket.data.sessionId) return callback({ error: 'Candidate session required.' });
      const validMicrophone = new Set(['not-requested', 'requesting', 'ready', 'unavailable']);
      const validCamera = new Set(['idle', 'requesting-camera', 'ready', 'muted', 'permission-denied', 'unsupported', 'ended', 'error']);
      if (!validMicrophone.has(payload.microphone) || !validCamera.has(payload.camera)) return callback({ error: 'Invalid media status.' });
      try {
        const [sessions] = await pool.execute('SELECT candidate_id, status FROM interview_sessions WHERE id=?', [socket.data.sessionId]);
        if (!sessions[0] || Number(sessions[0].candidate_id) !== Number(socket.user.id) || sessions[0].status !== 'active') return callback({ error: 'This candidate session is no longer active.' });
        socket.data.mediaStatus = { microphone: payload.microphone, camera: payload.camera };
        socket.to(`session:${socket.data.sessionId}`).emit('session:media-status', socket.data.mediaStatus);
        callback({ ok: true });
      } catch (error) { socketDebugError('candidate media status update failed', error); callback({ error: 'Could not update media status.' }); }
    });

    socket.on('disconnect', () => {
      const peerSocket = socket.data.peerSocketId && io.sockets.sockets?.get(socket.data.peerSocketId);
      if (peerSocket?.data.peerSocketId === socket.id) {
        delete peerSocket.data.peerSocketId;
        peerSocket.emit('session:peer-left', { role: socket.data.sessionRole });
      }
    });

    socket.on('identity:request', async (_payload = {}, callback = () => {}) => {
      if (socket.data.sessionRole !== 'recruiter' || !socket.data.sessionId) return callback({ error: 'Recruiter session required.' });
      try {
        const [sessions] = await pool.execute('SELECT status FROM interview_sessions WHERE id=? AND recruiter_id=?', [socket.data.sessionId, socket.user.id]);
        if (!sessions[0] || sessions[0].status !== 'active') return callback({ error: 'Identity review is available only during an active interview.' });
        const room = `session:${socket.data.sessionId}`;
        const candidatePresent = [...(io.sockets.adapter.rooms.get(room) || [])]
          .some(id => io.sockets.sockets.get(id)?.data.sessionRole === 'candidate');
        if (!candidatePresent) return callback({ error: 'The assigned candidate must be connected before requesting identity review.' });
        socket.to(room).emit('identity:request');
        callback({ ok: true, delivered: true });
      } catch (error) { socketDebugError('identity review request failed', error); callback({ error: 'Could not request identity review.' }); }
    });

    socket.on('identity:result-ready', async (_payload = {}, callback = () => {}) => {
      if (socket.data.sessionRole !== 'candidate' || !socket.data.sessionId) return callback({ error: 'Candidate session required.' });
      try {
        const [reviews] = await pool.execute('SELECT id FROM identity_verification_reviews WHERE session_id=? AND candidate_id=?', [socket.data.sessionId, socket.user.id]);
        if (!reviews.length) return callback({ error: 'No persisted identity review result is available.' });
        socket.to(`session:${socket.data.sessionId}`).emit('identity:updated');
        callback({ ok: true });
      } catch (error) { socketDebugError('identity review notification failed', error); callback({ error: 'Could not notify the recruiter of the identity review.' }); }
    });

    socket.on('monitor:event', async (payload = {}, callback = () => {}) => {
      try {
        if (socket.data.sessionRole !== 'candidate' || !socket.data.sessionId) return callback({ error: 'Candidate session required.' });
        const event = await recordEvent({ sessionId: socket.data.sessionId, userId: socket.user.id, eventType: payload.eventType, eventId: payload.eventId, details: payload.details || {} });
        if (event) {
          const assessment = await loadRiskAssessment(socket.data.sessionId);
          const room = `session:${socket.data.sessionId}`;
          io.to(room).emit('monitor:event:new', event);
          for (const socketId of io.sockets.adapter.rooms.get(room) || []) {
            const peer = io.sockets.sockets.get(socketId);
            if (peer?.data.sessionRole === 'recruiter' && Number(peer.data.sessionId) === Number(socket.data.sessionId)) {
              io.to(peer.id).emit('risk:updated', assessment);
            }
          }
        }
        callback({ ok: true, stored: Boolean(event) });
      } catch (error) { callback({ error: error.message || 'Could not store event.' }); }
    });
  });
}
