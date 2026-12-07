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
  const proposal = createPatchProposal(code, 1000);

  assert.equal(consumePatchApproval({ proposalId: 'wrong', digest: proposal.digest }, 1001), null);
  assert.equal(consumePatchApproval({ proposalId: proposal.proposalId, digest: '0'.repeat(64) }, 1001), null);
  assert.equal(consumePatchApproval({ proposalId: proposal.proposalId, digest: proposal.digest }, 1002), null);
});

test('a valid approval returns the exact code once and cannot be replayed', () => {
  clearPatchProposalsForTests();
  const code = 'const approved = true;';
  const proposal = createPatchProposal(code, 2000);

  assert.equal(
    consumePatchApproval({ proposalId: proposal.proposalId, digest: proposal.digest }, 2001),
    code
  );
  assert.equal(
    consumePatchApproval({ proposalId: proposal.proposalId, digest: proposal.digest }, 2002),
    null
  );
});

test('expired proposals cannot be approved', () => {
  clearPatchProposalsForTests();
  const proposal = createPatchProposal('const expired = true;', 1000);
  assert.equal(
    consumePatchApproval({ proposalId: proposal.proposalId, digest: proposal.digest }, proposal.expiresAt),
    null
  );
});
