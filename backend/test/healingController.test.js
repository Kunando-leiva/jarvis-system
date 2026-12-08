import test from 'node:test';
import assert from 'node:assert/strict';
import { proposePatch } from '../src/controllers/healingController.js';

test('self-healing proposal returns the complete exact code and digest', () => {
  const code = 'function safeSkill() { return true; }';
  const proposal = proposePatch(code, 'socket-test');
  assert.equal(proposal.preview, code);
  assert.equal(proposal.previewTruncated, false);
  assert.equal(proposal.bytes, Buffer.byteLength(code, 'utf8'));
  assert.match(proposal.digest, /^[a-f0-9]{64}$/);
  assert.ok(proposal.expiresAt > Date.now());
});

test('self-healing rejects invalid syntax and module imports', () => {
  assert.throws(() => proposePatch('function broken( {', 'socket-test'), /sintaxis/i);
  assert.throws(() => proposePatch('import fs from "node:fs";', 'socket-test'), /import\/export/i);
});

test('self-healing rejects sensitive references and oversized patches', () => {
  assert.throws(() => proposePatch('const token = process.env.SECRET;', 'socket-test'), /sensible/i);
  assert.throws(() => proposePatch('const key = "PRIVATE_KEY";', 'socket-test'), /sensible/i);
  assert.throws(() => proposePatch('a'.repeat(256 * 1024 + 1), 'socket-test'), /256 KB/i);
});
