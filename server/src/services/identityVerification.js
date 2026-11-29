import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cosine,
  createSessions,
  embedding,
  inspectBuffer,
  loadRgbBuffer,
} from '../../../tools/validate-auraface.mjs';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const modelDirectory = path.resolve(process.env.AURAFACE_MODEL_DIR || path.join(projectRoot, 'local-models', 'auraface-v1'));
const recognizerModel = path.join(modelDirectory, 'glintr100.onnx');
const detectorModel = path.join(modelDirectory, 'scrfd_10g_bnkps.onnx');
const MODEL_VERSION = 'AuraFace-v1@af6d057c9b0ec4071d4c49c80e3539258798b609';
let sessionsPromise;

function thresholdPolicy() {
  const value = Number(process.env.IDENTITY_VERIFICATION_THRESHOLD);
  const approved = process.env.IDENTITY_VERIFICATION_THRESHOLD_APPROVED === 'true';
  return Number.isFinite(value) && value >= -1 && value <= 1 && approved
    ? { approved: true, value }
    : { approved: false, value: null };
}

export function modelAvailability() {
  if (!fs.existsSync(recognizerModel) || !fs.existsSync(detectorModel)) {
    return { available: false, reason: 'The local AuraFace recognition or SCRFD detector model is unavailable.' };
  }
  return { available: true, reason: '' };
}

async function sessions() {
  if (!sessionsPromise) {
    sessionsPromise = createSessions({ detector: detectorModel, recognizer: recognizerModel }).catch(error => {
      sessionsPromise = undefined;
      throw error;
    });
  }
  return sessionsPromise;
}

function reviewFailure(status, reason) {
  return { status, reason, modelVersion: MODEL_VERSION, checkedAt: new Date().toISOString() };
}

export async function validateReferenceImage(buffer) {
  const image = await loadRgbBuffer(buffer, 'reference photo');
  if (image.width > 8192 || image.height > 8192) throw new Error('Reference photo dimensions must be 8192 pixels or smaller.');
  return { width: image.width, height: image.height };
}

export async function verifyCandidateFrame({ sessionId, referenceBytes, candidateBytes }) {
  const availability = modelAvailability();
  if (!availability.available) {
    return reviewFailure('Verification unavailable', availability.reason);
  }
  try {
    const { detector, recognizer } = await sessions();
    const reference = await inspectBuffer(detector, referenceBytes, 'registered reference photo');
    const candidate = await inspectBuffer(detector, candidateBytes, 'candidate camera frame');
    const referenceEmbedding = await embedding(recognizer, reference.image, reference.face);
    const candidateEmbedding = await embedding(recognizer, candidate.image, candidate.face);
    const similarity = cosine(referenceEmbedding.vector, candidateEmbedding.vector);
    if (!Number.isFinite(similarity)) return reviewFailure('Unable to verify', 'The local comparison returned an invalid similarity result.');
    const policy = thresholdPolicy();
    const matched = policy.approved && similarity >= policy.value;
    return {
      status: !policy.approved ? 'Manual Review Required' : matched ? 'Verified' : 'Verification Failed',
      reason: !policy.approved
        ? `A local face comparison ran (cosine similarity ${similarity.toFixed(4)}), but no validated threshold is approved. Manual review is required; similarity is not a probability or proof of identity.`
        : matched
          ? 'The local comparison met the configured, explicitly approved face-similarity threshold. This indicates a face match only and is not proof of legal identity.'
          : 'The local comparison did not meet the configured review threshold. This is not proof of misrepresentation; recruiter review is required.',
      similarity,
      threshold: policy.approved ? policy.value : null,
      thresholdStatus: policy.approved ? 'approved-configured' : 'unresolved',
      modelVersion: MODEL_VERSION,
      checkedAt: new Date().toISOString(),
    };
  } catch (error) {
    const message = String(error?.message || '');
    const status = message.includes('expected exactly one face') ? 'Unable to verify' : 'Unable to verify';
    const reason = message.includes('expected exactly one face')
      ? 'Exactly one clear face is required in both images.'
      : 'The local face comparison could not complete. Retry with a clear, well-lit camera frame.';
    return reviewFailure(status, reason);
  }
}

export function identityStatus(referencePhotoRegistered, review = null) {
  if (!referencePhotoRegistered) {
    return { verificationStatus: 'Reference photo missing', reason: 'Register a recruiter-approved reference photo before identity review.' };
  }
  if (review) return { ...review, verificationStatus: review.status };
  const availability = modelAvailability();
  return availability.available
    ? { verificationStatus: 'Pending', reason: 'Reference photo is registered. Request a one-time candidate identity review.' }
    : { verificationStatus: 'Verification unavailable', reason: availability.reason };
}
