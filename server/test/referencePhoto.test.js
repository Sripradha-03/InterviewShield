import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeReferencePhoto } from '../src/services/referencePhoto.js';

const png = 'data:image/png;base64,iVBORw0KGgo=';

test('reference photo validation accepts supported content signatures without exposing paths', () => {
  const result = decodeReferencePhoto(png, 'image/png');
  assert.equal(result.mimeType, 'image/png');
  assert.match(result.storageRef, /^[0-9a-f-]+\.png$/);
  assert.equal('path' in result, false);
});

test('reference photo validation rejects mismatched or malformed uploads', () => {
  assert.throws(() => decodeReferencePhoto('data:image/png;base64,ZmFrZQ==', 'image/png'), /valid JPEG, PNG, or WebP/);
  assert.throws(() => decodeReferencePhoto('not-an-image', 'image/png'), /base64 image data URL/);
});
