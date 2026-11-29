import crypto from 'node:crypto';

export const REFERENCE_PHOTO_MAX_BYTES = Number(process.env.REFERENCE_PHOTO_MAX_BYTES || 600 * 1024);
export const CANDIDATE_FRAME_MAX_BYTES = Number(process.env.CANDIDATE_FRAME_MAX_BYTES || 600 * 1024);

const signatures = [
  { mimeType: 'image/jpeg', extension: 'jpg', startsWith: [0xff, 0xd8, 0xff] },
  { mimeType: 'image/png', extension: 'png', startsWith: [0x89, 0x50, 0x4e, 0x47] },
  { mimeType: 'image/webp', extension: 'webp', startsWith: [0x52, 0x49, 0x46, 0x46], webp: true },
];

function matches(bytes, signature) {
  return signature.startsWith.every((value, index) => bytes[index] === value);
}

export function decodeImageData(imageData, declaredMimeType = '', { maxBytes = REFERENCE_PHOTO_MAX_BYTES, label = 'Image' } = {}) {
  if (typeof imageData !== 'string' || !imageData) throw new Error(`${label} data is required.`);
  const match = imageData.match(/^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) throw new Error(`${label} must be a base64 image data URL.`);
  const mimeType = match[1].toLowerCase();
  const encoded = match[2].replace(/\s/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded) || encoded.length % 4 !== 0) throw new Error(`${label} encoding is invalid.`);
  const bytes = Buffer.from(encoded, 'base64');
  if (!bytes.length || bytes.length > maxBytes) throw new Error(`${label} must be smaller than ${Math.floor(maxBytes / 1024)} KB.`);
  const signature = signatures.find(item => item.mimeType === mimeType && matches(bytes, item));
  if (!signature) throw new Error(`Use a valid JPEG, PNG, or WebP ${label.toLowerCase()}.`);
  if (signature.webp && bytes.subarray(8, 12).toString('ascii') !== 'WEBP') throw new Error(`${label} content does not match WebP.`);
  if (declaredMimeType && declaredMimeType.toLowerCase() !== mimeType) throw new Error(`${label} type does not match its content.`);
  return { bytes, mimeType: signature.mimeType, extension: signature.extension, storageRef: `${crypto.randomUUID()}.${signature.extension}` };
}

export function decodeReferencePhoto(imageData, declaredMimeType = '') {
  return decodeImageData(imageData, declaredMimeType, { maxBytes: REFERENCE_PHOTO_MAX_BYTES, label: 'Reference photo' });
}

export function decodeCandidateFrame(imageData, declaredMimeType = '') {
  return decodeImageData(imageData, declaredMimeType, { maxBytes: CANDIDATE_FRAME_MAX_BYTES, label: 'Candidate frame' });
}
