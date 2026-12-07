import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  isValidMetaWebhookSignature,
  requireMetaWebhookSignature
} from '../src/middleware/metaWebhookSignature.js';

const secret = 'test-meta-app-secret';
const body = Buffer.from(JSON.stringify({ object: 'instagram', entry: [{ id: '123' }] }));
const signature = `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;

test('accepts a valid Meta SHA-256 signature for the original request body', () => {
  assert.equal(isValidMetaWebhookSignature(body, signature, secret), true);
});

test('rejects modified bodies, malformed headers and missing secrets', () => {
  assert.equal(isValidMetaWebhookSignature(Buffer.from('{"changed":true}'), signature, secret), false);
  assert.equal(isValidMetaWebhookSignature(body, 'sha256=invalid', secret), false);
  assert.equal(isValidMetaWebhookSignature(body, signature, ''), false);
  assert.equal(isValidMetaWebhookSignature(body, signature.toUpperCase(), secret), false);
});

test('middleware fails closed when META_APP_SECRET is not configured', () => {
  const previous = process.env.META_APP_SECRET;
  delete process.env.META_APP_SECRET;
  let statusCode;
  let responseBody;
  const res = {
    status(code) { statusCode = code; return this; },
    json(value) { responseBody = value; return this; }
  };
  let nextCalled = false;

  requireMetaWebhookSignature({ rawBody: body, headers: { 'x-hub-signature-256': signature } }, res, () => {
    nextCalled = true;
  });

  assert.equal(statusCode, 503);
  assert.equal(responseBody.success, false);
  assert.equal(nextCalled, false);

  if (previous !== undefined) process.env.META_APP_SECRET = previous;
});

test('middleware allows a correctly signed request', () => {
  const previous = process.env.META_APP_SECRET;
  process.env.META_APP_SECRET = secret;
  let nextCalled = false;
  const req = {
    rawBody: body,
    headers: { 'x-hub-signature-256': signature }
  };
  const res = {
    status() { throw new Error('Unexpected rejection'); },
    json() { throw new Error('Unexpected rejection'); }
  };

  requireMetaWebhookSignature(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, true);

  if (previous !== undefined) process.env.META_APP_SECRET = previous;
  else delete process.env.META_APP_SECRET;
});
