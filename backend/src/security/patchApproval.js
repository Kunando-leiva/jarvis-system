import crypto from 'node:crypto';

const PROPOSAL_TTL_MS = 5 * 60 * 1000;
const MAX_PENDING_PROPOSALS = 20;
const proposals = new Map();

export function createPatchProposal(code, ownerId, now = Date.now()) {
  if (typeof code !== 'string' || !code.trim() || typeof ownerId !== 'string' || !ownerId) {
    throw new TypeError('Patch must be a non-empty string');
  }
  const proposalId = crypto.randomBytes(24).toString('base64url');
  const digest = crypto.createHash('sha256').update(code, 'utf8').digest('hex');
  const expiresAt = now + PROPOSAL_TTL_MS;

  for (const [id, proposal] of proposals) {
    if (proposal.expiresAt <= now) proposals.delete(id);
  }
  while (proposals.size >= MAX_PENDING_PROPOSALS) {
    const oldestId = proposals.keys().next().value;
    proposals.delete(oldestId);
  }
  proposals.set(proposalId, { digest, code, expiresAt, ownerId });
  return { proposalId, digest, expiresAt };
}

export function consumePatchApproval({ proposalId, digest, ownerId }, now = Date.now()) {
  if (typeof proposalId !== 'string' || typeof digest !== 'string') return null;
  const proposal = proposals.get(proposalId);
  if (!proposal || proposal.ownerId !== ownerId) return null;

  // Single-use even on a failed digest attempt.
  proposals.delete(proposalId);
  if (proposal.expiresAt <= now) return null;

  const supplied = Buffer.from(digest, 'hex');
  const expected = Buffer.from(proposal.digest, 'hex');
  if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
    return null;
  }
  return proposal.code;
}

export function clearPatchProposalsForTests() {
  proposals.clear();
}
