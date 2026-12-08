import test from 'node:test';
import assert from 'node:assert/strict';
import { createMediaSignature, verifyMediaSignature } from '../src/middleware/mediaSignature.js';

test('signed media links accept valid short-lived signatures only', () => {
  const secret = 'test-media-secret';
  const expiresAt = Math.floor(Date.now() / 1000) + 300;
  const filename = 'video prueba.mp4';
  const signature = createMediaSignature(filename, expiresAt, secret);

  assert.equal(verifyMediaSignature(filename, expiresAt, signature, secret), true);
  assert.equal(verifyMediaSignature('otro-video.mp4', expiresAt, signature, secret), false);
  assert.equal(verifyMediaSignature(filename, expiresAt - 400, signature, secret), false);
  assert.equal(verifyMediaSignature(filename, expiresAt, 'invalid', secret), false);
});
