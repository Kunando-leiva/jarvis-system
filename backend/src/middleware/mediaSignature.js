import crypto from 'node:crypto';

export function createMediaSignature(filename, expiresAt, secret = process.env.MEDIA_SIGNING_SECRET) {
  if (!secret) throw new Error('MEDIA_SIGNING_SECRET no está configurada.');
  return crypto.createHmac('sha256', secret).update(`${filename}:${expiresAt}`).digest('hex');
}

export function verifyMediaSignature(filename, expiresAt, signature, secret = process.env.MEDIA_SIGNING_SECRET) {
  if (!secret || !filename || !Number.isSafeInteger(expiresAt) || expiresAt <= Math.floor(Date.now() / 1000) || expiresAt > Math.floor(Date.now() / 1000) + 2 * 60 * 60 || typeof signature !== 'string') {
    return false;
  }

  const expected = Buffer.from(createMediaSignature(filename, expiresAt, secret), 'hex');
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && crypto.timingSafeEqual(received, expected);
}
