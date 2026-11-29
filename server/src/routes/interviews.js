import { Router } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from '../config/db.js';
import { authRequired, requireRole } from '../middleware/auth.js';
import { decodeCandidateFrame, decodeReferencePhoto } from '../services/referencePhoto.js';
import { identityStatus, validateReferenceImage, verifyCandidateFrame } from '../services/identityVerification.js';
import { loadRiskAssessment } from '../services/riskScoring.js';
const router = Router();
const privatePhotoDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../private/reference-photos');

function makeCode() { return crypto.randomBytes(4).toString('hex').toUpperCase(); }
function hashInvitationToken(token) { return crypto.createHash('sha256').update(token).digest('hex'); }
function getInvitation(token) {
  const raw = String(token || '');
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(raw)) return null;
  return { raw, hash: hashInvitationToken(raw) };
}

async function saveIdentityReview(sessionId, candidateId, review) {
  await pool.execute(
    `INSERT INTO identity_verification_reviews
       (session_id, candidate_id, reviewer_id, status, reason, similarity, threshold, threshold_status, model_version, checked_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE candidate_id=VALUES(candidate_id), status=VALUES(status), reason=VALUES(reason),
       reviewer_id=VALUES(reviewer_id),
       similarity=VALUES(similarity), threshold=VALUES(threshold), threshold_status=VALUES(threshold_status),
       model_version=VALUES(model_version), checked_at=VALUES(checked_at)`,
    [sessionId, candidateId, review.reviewerId ?? null, review.status, review.reason, review.similarity ?? null, review.threshold ?? null,
      review.thresholdStatus ?? null, review.modelVersion ?? null, review.checkedAt ? new Date(review.checkedAt) : null]
  );
}

async function loadInvitation(token) {
  const parsed = getInvitation(token);
  if (!parsed) return null;
  const [rows] = await pool.execute(
    `SELECT t.id, t.session_id AS sessionId, t.expires_at AS expiresAt, t.revoked_at AS revokedAt,
            s.session_code AS sessionCode, s.title, s.status, s.candidate_id AS candidateId
     FROM interview_invitation_tokens t JOIN interview_sessions s ON s.id=t.session_id
     WHERE t.token_hash=?`, [parsed.hash]
  );
  const invitation = rows[0];
  if (!invitation || invitation.revokedAt || invitation.status === 'completed' || invitation.status === 'cancelled') return null;
  if (invitation.expiresAt && new Date(invitation.expiresAt).getTime() <= Date.now()) return null;
  return invitation;
}

router.post('/', authRequired, requireRole('recruiter'), async (req, res) => {
  const connection = await pool.getConnection();
  try {
    const { title, durationMinutes = 30, questionIds = [] } = req.body || {};
    if (!title?.trim() || !Array.isArray(questionIds) || questionIds.length === 0) {
      return res.status(400).json({ error: 'Enter an interview title and select at least one question.' });
    }
    const ids = [...new Set(questionIds.map(Number).filter(Number.isInteger))];
    if (!ids.length) return res.status(400).json({ error: 'Select valid questions.' });
    const placeholders = ids.map(() => '?').join(',');
    const [approvedQuestions] = await pool.execute(`SELECT id FROM questions WHERE id IN (${placeholders}) AND is_active=1`, ids);
    const approvedIds = new Set(approvedQuestions.map(question => Number(question.id)));
    if (approvedIds.size !== ids.length) return res.status(400).json({ error: 'One or more selected questions are unavailable.' });
    await connection.beginTransaction();
    let code = makeCode();
    for (let attempt = 0; attempt < 4; attempt++) {
      const [exists] = await connection.execute('SELECT id FROM interview_sessions WHERE session_code=?', [code]);
      if (!exists.length) break;
      code = makeCode();
    }
    const [result] = await connection.execute(
      'INSERT INTO interview_sessions (session_code, title, recruiter_id, duration_minutes, status) VALUES (?, ?, ?, ?, \'waiting\')',
      [code, title.trim(), req.user.id, Math.min(180, Math.max(5, Number(durationMinutes) || 30))]
    );
    for (let i = 0; i < ids.length; i++) {
      await connection.execute('INSERT INTO session_questions (session_id, question_id, question_order) VALUES (?, ?, ?)', [result.insertId, ids[i], i + 1]);
    }
    const [persistedQuestions] = await connection.execute('SELECT question_id AS questionId, question_order AS questionOrder FROM session_questions WHERE session_id=? ORDER BY question_order', [result.insertId]);
    const persistedIds = persistedQuestions.map(question => Number(question.questionId));
    if (persistedIds.length !== ids.length || persistedIds.some((questionId, index) => questionId !== ids[index])) throw new Error('Session questions were not persisted in the requested order.');
    await connection.commit();
    res.status(201).json({ interview: { id: result.insertId, sessionCode: code, title: title.trim(), status: 'waiting', questionIds: persistedIds, questionCount: persistedIds.length } });
  } catch (error) {
    await connection.rollback();
    console.error(error);
    res.status(500).json({ error: 'Could not create interview. Check selected question IDs and database schema.' });
  } finally { connection.release(); }
});

router.get('/mine', authRequired, requireRole('recruiter'), async (req, res) => {
  try {
    const [rows] = await pool.execute(
      `SELECT s.id, s.session_code AS sessionCode, s.title, s.duration_minutes AS durationMinutes, s.status, s.created_at AS createdAt, u.name AS candidateName
       FROM interview_sessions s LEFT JOIN users u ON u.id=s.candidate_id WHERE s.recruiter_id=? ORDER BY s.created_at DESC`, [req.user.id]
    );
    res.json({ interviews: rows });
  } catch (error) { console.error(error); res.status(500).json({ error: 'Could not load interviews.' }); }
});

router.post('/:id/end', authRequired, requireRole('recruiter'), async (req, res) => {
  try {
    const sessionId = Number(req.params.id);
    if (!Number.isSafeInteger(sessionId) || sessionId <= 0) return res.status(400).json({ error: 'Invalid interview session.' });
    const [rows] = await pool.execute('SELECT id, status, ended_at AS endedAt FROM interview_sessions WHERE id=? AND recruiter_id=?', [sessionId, req.user.id]);
    const session = rows[0];
    if (!session) return res.status(404).json({ error: 'Interview not found.' });
    if (session.status === 'completed') {
      const endedAt = session.endedAt ? new Date(session.endedAt).toISOString() : null;
      req.app?.get?.('io')?.to(`session:${sessionId}`).emit('session:ended', { sessionId, status: 'completed', endedAt });
      return res.json({ ok: true, status: 'completed', endedAt, alreadyEnded: true });
    }
    if (session.status === 'cancelled') return res.status(409).json({ error: 'This interview was cancelled and cannot be ended again.', status: session.status });
    const [result] = await pool.execute(
      "UPDATE interview_sessions SET status='completed', ended_at=COALESCE(ended_at, NOW()) WHERE id=? AND recruiter_id=? AND status IN ('waiting','active')",
      [sessionId, req.user.id]
    );
    if (!result.affectedRows) return res.status(409).json({ error: 'The interview changed state before it could be ended.' });
    await pool.execute('UPDATE interview_invitation_tokens SET revoked_at=COALESCE(revoked_at, NOW()) WHERE session_id=?', [sessionId]);
    const [updatedRows] = await pool.execute('SELECT ended_at AS endedAt FROM interview_sessions WHERE id=? AND recruiter_id=?', [sessionId, req.user.id]);
    const endedAt = updatedRows[0]?.endedAt ? new Date(updatedRows[0].endedAt).toISOString() : new Date().toISOString();
    if (process.env.NODE_ENV === 'development') console.info('[InterviewShield lifecycle] session status persisted', { from: session.status, to: 'completed', endedAt });
    req.app?.get?.('io')?.to(`session:${sessionId}`).emit('session:ended', { sessionId, status: 'completed', endedAt });
    res.json({ ok: true, status: 'completed', endedAt });
  } catch (error) { console.error(error); res.status(500).json({ error: 'Could not end interview.' }); }
});

router.post('/:id/reference-photo', authRequired, requireRole('recruiter'), async (req, res) => {
  let storedPath;
  try {
    const sessionId = Number(req.params.id);
    const [sessions] = await pool.execute('SELECT id FROM interview_sessions WHERE id=? AND recruiter_id=?', [sessionId, req.user.id]);
    if (!sessions.length) return res.status(404).json({ error: 'Interview not found.' });
    const photo = decodeReferencePhoto(req.body?.imageData, req.body?.mimeType);
    await validateReferenceImage(photo.bytes);
    await fs.mkdir(privatePhotoDirectory, { recursive: true });
    storedPath = path.join(privatePhotoDirectory, photo.storageRef);
    await fs.writeFile(storedPath, photo.bytes, { flag: 'wx' });
    const [oldRows] = await pool.execute('SELECT storage_ref AS storageRef FROM identity_reference_photos WHERE session_id=?', [sessionId]);
    await pool.execute(
      `INSERT INTO identity_reference_photos (session_id, created_by, storage_ref, mime_type, byte_size) VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE created_by=VALUES(created_by), storage_ref=VALUES(storage_ref), mime_type=VALUES(mime_type), byte_size=VALUES(byte_size), created_at=CURRENT_TIMESTAMP`,
      [sessionId, req.user.id, photo.storageRef, photo.mimeType, photo.bytes.length]
    );
    if (oldRows[0]?.storageRef && oldRows[0].storageRef !== photo.storageRef) {
      await fs.rm(path.join(privatePhotoDirectory, path.basename(oldRows[0].storageRef)), { force: true });
    }
    res.status(201).json({ ok: true, referencePhotoRegistered: true, registrationStatus: 'Reference photo registered' });
  } catch (error) {
    if (storedPath) await fs.rm(storedPath, { force: true }).catch(() => {});
    if (error.message?.startsWith('Reference photo') || error.message?.startsWith('Use a valid') || error.message?.startsWith('Could not decode')) return res.status(400).json({ error: error.message });
    console.error(error);
    res.status(500).json({ error: 'Could not register reference photo.' });
  }
});

router.get('/:id/reference-photo', authRequired, requireRole('recruiter'), async (req, res) => {
  try {
    const sessionId = Number(req.params.id);
    const [rows] = await pool.execute(
      `SELECT p.storage_ref AS storageRef, p.mime_type AS mimeType
       FROM interview_sessions s JOIN identity_reference_photos p ON p.session_id=s.id
       WHERE s.id=? AND s.recruiter_id=?`, [sessionId, req.user.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Reference photo is not available for this interview.' });
    const photoPath = path.join(privatePhotoDirectory, path.basename(rows[0].storageRef));
    const bytes = await fs.readFile(photoPath);
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ imageData: `data:${rows[0].mimeType};base64,${bytes.toString('base64')}` });
  } catch (error) {
    if (error.code === 'ENOENT') return res.status(404).json({ error: 'Reference photo is not available for this interview.' });
    console.error(error);
    res.status(500).json({ error: 'Could not load the reference photo.' });
  }
});

router.get('/:id/identity-status', authRequired, requireRole('recruiter'), async (req, res) => {
  try {
    const [rows] = await pool.execute(
      `SELECT s.id, s.candidate_id AS candidateId, p.id AS photoId,
              r.status AS reviewStatus, r.reason AS reviewReason, r.similarity, r.threshold,
              r.threshold_status AS thresholdStatus, r.model_version AS modelVersion, r.checked_at AS checkedAt
       FROM interview_sessions s LEFT JOIN identity_reference_photos p ON p.session_id=s.id
       LEFT JOIN identity_verification_reviews r ON r.session_id=s.id AND r.candidate_id=s.candidate_id
       WHERE s.id=? AND s.recruiter_id=?`, [req.params.id, req.user.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Interview not found.' });
    const row = rows[0];
    const persistedReview = row.reviewStatus ? {
      status: row.reviewStatus, reason: row.reviewReason,
      ...(row.similarity === null ? {} : { similarity: Number(row.similarity) }),
      ...(row.threshold === null ? {} : { threshold: Number(row.threshold) }),
      thresholdStatus: row.thresholdStatus, modelVersion: row.modelVersion, checkedAt: row.checkedAt,
    } : null;
    res.json({ referencePhotoRegistered: Boolean(row.photoId), ...identityStatus(Boolean(row.photoId), persistedReview) });
  } catch (error) { console.error(error); res.status(500).json({ error: 'Could not load identity verification status.' }); }
});

router.post('/:id/identity-verify/unavailable', authRequired, requireRole('candidate'), async (req, res) => {
  try {
    const sessionId = Number(req.params.id);
    if (!Number.isSafeInteger(sessionId) || sessionId <= 0) return res.status(400).json({ error: 'Invalid interview session.' });
    const [rows] = await pool.execute('SELECT id, candidate_id AS candidateId, status FROM interview_sessions WHERE id=?', [sessionId]);
    const session = rows[0];
    if (!session || Number(session.candidateId) !== Number(req.user.id)) return res.status(403).json({ error: 'You cannot verify identity for this interview.' });
    if (session.status !== 'active') return res.status(409).json({ error: 'Identity review is available only while the interview is active.' });
    const reasons = {
      camera_permission_denied: 'The candidate denied camera permission; no identity comparison was performed.',
      camera_unavailable: 'The candidate camera is unavailable; no identity comparison was performed.',
      camera_not_ready: 'The candidate camera was not ready when review was requested; no identity comparison was performed.',
    };
    const reason = reasons[req.body?.reasonCode] || reasons.camera_not_ready;
    const result = { status: 'Unavailable', reason, checkedAt: new Date().toISOString() };
    await saveIdentityReview(sessionId, req.user.id, result);
    res.json({ ok: true, verificationStatus: result.status, reason, checkedAt: result.checkedAt });
  } catch (error) { console.error(error); res.status(500).json({ error: 'Could not record the unavailable identity review.' }); }
});

router.post('/:id/identity-manual-review', authRequired, requireRole('recruiter'), async (req, res) => {
  try {
    const sessionId = Number(req.params.id);
    if (!Number.isSafeInteger(sessionId) || sessionId <= 0) return res.status(400).json({ error: 'Invalid interview session.' });
    const decisions = {
      consistent: { status: 'Manual Review Complete', reason: 'The recruiter visually reviewed the live candidate and enrolled reference photo and recorded them as visually consistent. This is not proof of legal identity.' },
      inconclusive: { status: 'Manual Review Required', reason: 'The recruiter could not make a conclusive visual comparison. Follow-up is required; no identity conclusion was made.' },
      inconsistent: { status: 'Manual Review Complete', reason: 'The recruiter recorded that the live face did not appear consistent with the enrolled reference photo. This is not proof of misrepresentation; follow-up is required.' },
    };
    const decision = decisions[req.body?.decision];
    if (!decision) return res.status(400).json({ error: 'Choose a valid manual review outcome.' });
    const [rows] = await pool.execute(
      `SELECT s.candidate_id AS candidateId, p.id AS photoId
       FROM interview_sessions s LEFT JOIN identity_reference_photos p ON p.session_id=s.id
       WHERE s.id=? AND s.recruiter_id=?`, [sessionId, req.user.id]
    );
    const session = rows[0];
    if (!session) return res.status(404).json({ error: 'Interview not found.' });
    if (!session.candidateId || !session.photoId) return res.status(409).json({ error: 'An assigned candidate and enrolled reference photo are required for manual review.' });
    const result = { ...decision, reviewerId: req.user.id, checkedAt: new Date().toISOString() };
    await saveIdentityReview(sessionId, session.candidateId, result);
    req.app?.get?.('io')?.to(`session:${sessionId}`).emit('identity:updated');
    res.json({ ok: true, verificationStatus: result.status, reason: result.reason, checkedAt: result.checkedAt });
  } catch (error) { console.error(error); res.status(500).json({ error: 'Could not record the manual identity review.' }); }
});

router.post('/:id/identity-verify', authRequired, requireRole('candidate'), async (req, res) => {
  try {
    const sessionId = Number(req.params.id);
    if (!Number.isSafeInteger(sessionId) || sessionId <= 0) return res.status(400).json({ error: 'Invalid interview session.' });
    const [rows] = await pool.execute(
      `SELECT s.id, s.candidate_id AS candidateId, s.status, p.storage_ref AS storageRef
       FROM interview_sessions s LEFT JOIN identity_reference_photos p ON p.session_id=s.id
       WHERE s.id=?`, [sessionId]
    );
    const session = rows[0];
    if (!session || Number(session.candidateId) !== Number(req.user.id)) return res.status(403).json({ error: 'You cannot verify identity for this interview.' });
    if (session.status !== 'active') return res.status(409).json({ error: 'Identity review is available only while the interview is active.' });
    if (!session.storageRef) {
      const missing = { status: 'Reference photo missing', reason: 'The recruiter has not registered a reference photo for this interview.' };
      await saveIdentityReview(sessionId, req.user.id, missing);
      return res.status(409).json({ verificationStatus: missing.status, error: missing.reason });
    }
    const frame = decodeCandidateFrame(req.body?.imageData, req.body?.mimeType);
    const referencePath = path.join(privatePhotoDirectory, path.basename(session.storageRef));
    await saveIdentityReview(sessionId, req.user.id, { status: 'In Progress', reason: 'The local face comparison is processing one permitted camera frame.' });
    let referenceBytes;
    try { referenceBytes = await fs.readFile(referencePath); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const unavailable = { status: 'Verification unavailable', reason: 'The enrolled reference photo is unavailable for local review.', checkedAt: new Date().toISOString() };
      await saveIdentityReview(sessionId, req.user.id, unavailable);
      return res.status(503).json({ verificationStatus: unavailable.status, error: unavailable.reason });
    }
    const result = await verifyCandidateFrame({ sessionId, referenceBytes, candidateBytes: frame.bytes });
    await saveIdentityReview(sessionId, req.user.id, result);
    // The candidate receives no raw similarity or threshold. The recruiter-only status endpoint is authoritative for review.
    res.json({ ok: true, verificationStatus: result.status, reason: result.reason, modelVersion: result.modelVersion, checkedAt: result.checkedAt });
  } catch (error) {
    if (error.message?.startsWith('Candidate frame') || error.message?.startsWith('Use a valid')) return res.status(400).json({ error: error.message });
    console.error(error);
    res.status(500).json({ error: 'Could not complete local identity review.' });
  }
});

router.post('/:id/invitation', authRequired, requireRole('recruiter'), async (req, res) => {
  try {
    const [owned] = await pool.execute('SELECT id FROM interview_sessions WHERE id=? AND recruiter_id=?', [req.params.id, req.user.id]);
    if (!owned.length) return res.status(404).json({ error: 'Interview not found.' });
    const raw = crypto.randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await pool.execute('UPDATE interview_invitation_tokens SET revoked_at=NOW() WHERE session_id=? AND revoked_at IS NULL', [req.params.id]);
    await pool.execute(
      'INSERT INTO interview_invitation_tokens (session_id, token_hash, created_by, expires_at) VALUES (?, ?, ?, ?)',
      [req.params.id, hashInvitationToken(raw), req.user.id, expiresAt]
    );
    res.status(201).json({ token: raw, expiresAt: expiresAt.toISOString() });
  } catch (error) { console.error(error); res.status(500).json({ error: 'Could not create candidate invitation.' }); }
});

router.get('/invitation/:token', authRequired, requireRole('candidate'), async (req, res) => {
  try {
    const invitation = await loadInvitation(req.params.token);
    if (!invitation) return res.status(404).json({ error: 'This invitation is invalid, expired, or revoked.' });
    if (invitation.candidateId && Number(invitation.candidateId) !== Number(req.user.id)) return res.status(409).json({ error: 'This interview is assigned to another candidate.' });
    res.json({ invitation: { sessionCode: invitation.sessionCode, title: invitation.title, status: invitation.status, expiresAt: invitation.expiresAt } });
  } catch (error) { console.error(error); res.status(500).json({ error: 'Could not validate invitation.' }); }
});

router.post('/invitation/:token/join', authRequired, requireRole('candidate'), async (req, res) => {
  try {
    const invitation = await loadInvitation(req.params.token);
    if (!invitation) return res.status(404).json({ error: 'This invitation is invalid, expired, or revoked.' });
    if (invitation.candidateId && Number(invitation.candidateId) !== Number(req.user.id)) return res.status(409).json({ error: 'This interview is assigned to another candidate.' });
    if (Number(invitation.candidateId) === Number(req.user.id) && invitation.status === 'active') return res.json({ ok: true, sessionCode: invitation.sessionCode });
    const [result] = await pool.execute("UPDATE interview_sessions SET candidate_id=?, status='active', started_at=COALESCE(started_at, NOW()) WHERE id=? AND (candidate_id IS NULL OR candidate_id=?)", [req.user.id, invitation.sessionId, req.user.id]);
    if (!result.affectedRows) {
      const [current] = await pool.execute('SELECT candidate_id AS candidateId, status FROM interview_sessions WHERE id=?', [invitation.sessionId]);
      if (Number(current[0]?.candidateId) !== Number(req.user.id) || current[0]?.status !== 'active') return res.status(409).json({ error: 'This interview was assigned to another candidate.' });
    }
    res.json({ ok: true, sessionCode: invitation.sessionCode });
  } catch (error) { console.error(error); res.status(500).json({ error: 'Could not join interview.' }); }
});

router.get('/code/:code', authRequired, async (req, res) => {
  try {
    const [sessions] = await pool.execute(
      `SELECT s.id, s.session_code AS sessionCode, s.title, s.duration_minutes AS durationMinutes, s.status, s.recruiter_id AS recruiterId, s.candidate_id AS candidateId
       FROM interview_sessions s WHERE s.session_code=?`, [req.params.code.toUpperCase()]
    );
    const session = sessions[0];
    if (!session) return res.status(404).json({ error: 'Session ID not found.' });
    const allowedRecruiter = req.user.role === 'recruiter' && Number(req.user.id) === Number(session.recruiterId);
    const allowedCandidate = req.user.role === 'candidate' && Number(req.user.id) === Number(session.candidateId);
    if (!allowedRecruiter && !allowedCandidate) return res.status(403).json({ error: 'You cannot access this interview.' });
    const [questions] = await pool.execute(
      `SELECT sq.id AS sessionQuestionId, sq.question_order AS questionOrder, q.id AS questionId, q.question_text AS questionText, q.question_type AS questionType, q.difficulty, q.marks, c.name AS category
       FROM session_questions sq JOIN questions q ON q.id=sq.question_id JOIN question_categories c ON c.id=q.category_id WHERE sq.session_id=? ORDER BY sq.question_order`, [session.id]
    );
    const [events] = await pool.execute('SELECT id, session_id AS sessionId, event_type AS eventType, severity, details, occurred_at AS occurredAt FROM monitoring_events WHERE session_id=? ORDER BY occurred_at DESC, id DESC', [session.id]);
    const riskAssessment = allowedRecruiter ? await loadRiskAssessment(session.id) : null;
    res.json({ interview: session, questions, events: allowedRecruiter ? events : [], riskAssessment });
  } catch (error) { console.error(error); res.status(500).json({ error: 'Could not load interview.' }); }
});

router.post('/code/:code/join', authRequired, requireRole('candidate'), async (req, res) => {
  try {
    const [rows] = await pool.execute('SELECT id, candidate_id AS candidateId, status FROM interview_sessions WHERE session_code=?', [req.params.code.toUpperCase()]);
    const session = rows[0];
    if (!session) return res.status(404).json({ error: 'Session ID not found.' });
    if (session.candidateId && Number(session.candidateId) !== Number(req.user.id)) return res.status(409).json({ error: 'This interview is assigned to another candidate.' });
    if (session.status === 'completed' || session.status === 'cancelled') return res.status(409).json({ error: 'This interview is no longer accepting candidates.' });
    if (Number(session.candidateId) === Number(req.user.id) && session.status === 'active') return res.json({ ok: true });
    const [result] = await pool.execute(
      "UPDATE interview_sessions SET candidate_id=?, status='active', started_at=COALESCE(started_at, NOW()) WHERE id=? AND (candidate_id IS NULL OR candidate_id=?) AND status IN ('waiting','active')",
      [req.user.id, session.id, req.user.id]
    );
    if (!result.affectedRows) {
      const [current] = await pool.execute('SELECT candidate_id AS candidateId, status FROM interview_sessions WHERE id=?', [session.id]);
      if (Number(current[0]?.candidateId) !== Number(req.user.id) || current[0]?.status !== 'active') return res.status(409).json({ error: 'This interview was assigned to another candidate or is no longer available.' });
    }
    res.json({ ok: true });
  } catch (error) { console.error(error); res.status(500).json({ error: 'Could not join interview.' }); }
});

router.post('/:id/answers', authRequired, requireRole('candidate'), async (req, res) => {
  try {
    const sessionId = Number(req.params.id);
    const sessionQuestionId = Number(req.body?.sessionQuestionId);
    const answerText = typeof req.body?.answerText === 'string' ? req.body.answerText : '';
    if (!Number.isSafeInteger(sessionId) || sessionId <= 0) return res.status(400).json({ error: 'Invalid interview session.' });
    if (!Number.isSafeInteger(sessionQuestionId) || sessionQuestionId <= 0) return res.status(400).json({ error: 'Invalid interview question.' });
    if (!answerText.trim()) return res.status(400).json({ error: 'Answer text is required.' });
    if (answerText.length > 20000) return res.status(400).json({ error: 'Answer text is too long.' });
    const [sessions] = await pool.execute('SELECT id, candidate_id, status FROM interview_sessions WHERE id=?', [sessionId]);
    if (!sessions[0] || Number(sessions[0].candidate_id) !== Number(req.user.id)) return res.status(403).json({ error: 'You cannot submit answers to this interview.' });
    if (sessions[0].status === 'completed' || sessions[0].status === 'cancelled') return res.status(409).json({ error: 'This interview is no longer accepting answers.' });
    const [questions] = await pool.execute('SELECT id FROM session_questions WHERE id=? AND session_id=?', [sessionQuestionId, sessionId]);
    if (!questions.length) return res.status(400).json({ error: 'Invalid question for this session.' });
    await pool.execute(
      `INSERT INTO answers (session_id, session_question_id, candidate_id, answer_text, submitted_at) VALUES (?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE answer_text=VALUES(answer_text), submitted_at=NOW()`,
      [sessionId, sessionQuestionId, req.user.id, answerText]
    );
    res.json({ ok: true });
  } catch (error) { console.error(error); res.status(500).json({ error: 'Could not save answer.' }); }
});

router.post('/:id/complete', authRequired, requireRole('candidate'), async (req, res) => {
  try {
    const sessionId = Number(req.params.id);
    if (!Number.isSafeInteger(sessionId) || sessionId <= 0) return res.status(400).json({ error: 'Invalid interview session.' });
    const [sessions] = await pool.execute('SELECT id, candidate_id, status FROM interview_sessions WHERE id=?', [sessionId]);
    const session = sessions[0];
    if (!session || Number(session.candidate_id) !== Number(req.user.id)) return res.status(403).json({ error: 'You cannot complete this interview.' });
    if (session.status === 'completed') return res.json({ ok: true, status: 'completed' });
    if (session.status === 'cancelled') return res.status(409).json({ error: 'This interview has been cancelled.' });
    const [counts] = await pool.execute(
      `SELECT COUNT(*) AS questionCount,
              SUM(CASE WHEN a.id IS NOT NULL THEN 1 ELSE 0 END) AS answeredCount
       FROM session_questions sq LEFT JOIN answers a ON a.session_question_id=sq.id AND a.candidate_id=?
       WHERE sq.session_id=?`, [req.user.id, sessionId]
    );
    if (!Number(counts[0]?.questionCount) || Number(counts[0].answeredCount) !== Number(counts[0].questionCount)) {
      return res.status(409).json({ error: 'Save an answer for every question before completing the interview.' });
    }
    const [result] = await pool.execute(
      "UPDATE interview_sessions SET status='completed', ended_at=NOW() WHERE id=? AND candidate_id=? AND status='active'",
      [sessionId, req.user.id]
    );
    if (!result.affectedRows) return res.status(409).json({ error: 'This interview is no longer active.' });
    await pool.execute('UPDATE interview_invitation_tokens SET revoked_at=COALESCE(revoked_at, NOW()) WHERE session_id=?', [sessionId]);
    const endedAt = new Date().toISOString();
    req.app?.get?.('io')?.to(`session:${sessionId}`).emit('session:ended', { sessionId, status: 'completed', endedAt });
    res.json({ ok: true, status: 'completed', endedAt });
  } catch (error) { console.error(error); res.status(500).json({ error: 'Could not complete interview.' }); }
});

router.get('/:id/answers', authRequired, async (req, res) => {
  try {
    const [owner] = await pool.execute('SELECT id, recruiter_id AS recruiterId, candidate_id AS candidateId FROM interview_sessions WHERE id=?', [req.params.id]);
    if (!owner.length) return res.status(404).json({ error: 'Interview not found.' });
    const recruiter = req.user.role === 'recruiter' && Number(owner[0].recruiterId) === Number(req.user.id);
    const candidate = req.user.role === 'candidate' && Number(owner[0].candidateId) === Number(req.user.id);
    if (req.user.role === 'recruiter' && !recruiter) return res.status(404).json({ error: 'Interview not found.' });
    if (!recruiter && !candidate) return res.status(403).json({ error: 'You cannot view answers for this interview.' });
    const [answers] = await pool.execute(
      `SELECT a.id, a.session_question_id AS sessionQuestionId, a.answer_text AS answerText, a.submitted_at AS submittedAt, q.question_text AS questionText
       FROM answers a JOIN session_questions sq ON sq.id=a.session_question_id JOIN questions q ON q.id=sq.question_id WHERE a.session_id=? ORDER BY sq.question_order`, [req.params.id]
    );
    res.json({ answers });
  } catch (error) { console.error(error); res.status(500).json({ error: 'Could not load answers.' }); }
});

export default router;
