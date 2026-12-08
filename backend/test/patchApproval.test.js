import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPatchProposal,
  consumePatchApproval,
  clearPatchProposalsForTests
} from '../src/security/patchApproval.js';

test('patch approval requires matching proposal ID and digest', () => {
  clearPatchProposalsForTests();
  const code = 'const safe = true;';
  const proposal = createPatchProposal(code, 'socket-A', 1000);

  assert.equal(consumePatchApproval({ proposalId: 'wrong', digest: proposal.digest, ownerId: 'socket-A' }, 1001), null);
  assert.equal(consumePatchApproval({ proposalId: proposal.proposalId, digest: '0'.repeat(64), ownerId: 'socket-A' }, 1001), null);
  assert.equal(consumePatchApproval({ proposalId: proposal.proposalId, digest: proposal.digest, ownerId: 'socket-A' }, 1002), null);
});

test('a valid approval returns the exact code once and cannot be replayed', () => {
  clearPatchProposalsForTests();
  const code = 'const approved = true;';
  const proposal = createPatchProposal(code, 'socket-A', 2000);

  assert.equal(
    consumePatchApproval({ proposalId: proposal.proposalId, digest: proposal.digest, ownerId: 'socket-A' }, 2001),
    code
  );
  assert.equal(
    consumePatchApproval({ proposalId: proposal.proposalId, digest: proposal.digest, ownerId: 'socket-A' }, 2002),
    null
  );
});

test('expired proposals cannot be approved', () => {
  clearPatchProposalsForTests();
  const proposal = createPatchProposal('const expired = true;', 'socket-A', 1000);
  assert.equal(
    consumePatchApproval({ proposalId: proposal.proposalId, digest: proposal.digest, ownerId: 'socket-A' }, proposal.expiresAt),
    null
  );
});
