// Self-healing con propuesta, revisión y aprobación explícita de un solo uso.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { createPatchProposal, consumePatchApproval } from '../security/patchApproval.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SAFE_PATH = path.resolve(__dirname, '..', 'services', 'skills.js');
const BACKUP_PATH = `${SAFE_PATH}.bak`;
const MAX_CODE_BYTES = 256 * 1024;

function assertSafePath(targetPath) {
  if (path.resolve(targetPath) !== SAFE_PATH) {
    throw new Error('[CORTAFUEGO] Ruta fuera del archivo permitido.');
  }
}

function assertValidPatch(code) {
  if (typeof code !== 'string' || !code.trim()) {
    throw new Error('El parche está vacío o no es texto.');
  }
  if (Buffer.byteLength(code, 'utf8') > MAX_CODE_BYTES) {
    throw new Error('El parche supera el límite de 256 KB.');
  }

  // skills.js es un script local, no un módulo. Se rechazan imports/exports
  // para que la validación sintáctica no dependa de transformaciones externas.
  if (/^\s*(?:import\s|export\s)/m.test(code)) {
    throw new Error('skills.js no admite import/export; parche rechazado.');
  }

  const forbiddenPatterns = [
    /process\s*\.\s*env/i,
    /\b(?:API_KEY|ACCESS_TOKEN|CLIENT_SECRET|PRIVATE_KEY)\b/i,
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    /\.env(?:\b|['"])/i
  ];
  if (forbiddenPatterns.some(pattern => pattern.test(code))) {
    throw new Error('El parche contiene una referencia sensible prohibida.');
  }

  try {
    new vm.Script(code, { filename: 'skills.js' });
  } catch (error) {
    throw new Error(`Código rechazado por error de sintaxis: ${error.message}`);
  }
}

async function atomicWrite(targetPath, content) {
  const tempPath = `${targetPath}.${crypto.randomUUID()}.tmp`;
  try {
    await fs.writeFile(tempPath, content, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    await fs.rename(tempPath, targetPath);
  } catch (error) {
    await fs.rm(tempPath, { force: true }).catch(() => {});
    throw error;
  }
}

export async function readSkills() {
  assertSafePath(SAFE_PATH);
  return fs.readFile(SAFE_PATH, 'utf8');
}

export function proposePatch(newCode, ownerId) {
  assertSafePath(SAFE_PATH);
  assertValidPatch(newCode);
  const proposal = createPatchProposal(newCode, ownerId);
  return {
    proposalId: proposal.proposalId,
    digest: proposal.digest,
    expiresAt: proposal.expiresAt,
    bytes: Buffer.byteLength(newCode, 'utf8'),
    // El límite total es 256 KB; mostrar el parche completo antes de habilitar aprobación.
    preview: newCode,
    previewTruncated: false
  };
}

export async function approvePatch({ proposalId, digest, ownerId }) {
  assertSafePath(SAFE_PATH);
  const approvedCode = consumePatchApproval({ proposalId, digest, ownerId });
  if (!approvedCode) {
    throw new Error('Propuesta inexistente, vencida, alterada o ya utilizada. Generá una nueva propuesta.');
  }
  assertValidPatch(approvedCode);

  const currentStat = await fs.lstat(SAFE_PATH);
  if (!currentStat.isFile() || currentStat.isSymbolicLink()) {
    throw new Error('El archivo objetivo no es un archivo regular. Parche bloqueado.');
  }
  const current = await fs.readFile(SAFE_PATH, 'utf8');
  // El backup es obligatorio y se reemplaza atómicamente; si falla, no se toca el original.
  await atomicWrite(BACKUP_PATH, current);
  await atomicWrite(SAFE_PATH, approvedCode);

  return {
    success: true,
    backupCreated: true,
    digest: crypto.createHash('sha256').update(approvedCode).digest('hex'),
    message: 'Parche aprobado y aplicado. Backup previo verificado.'
  };
}

export async function rollbackSkills(confirmation) {
  assertSafePath(SAFE_PATH);
  if (confirmation !== 'CONFIRM_ROLLBACK_SKILLS') {
    throw new Error('Rollback bloqueado. Se requiere confirmación explícita.');
  }

  const backupStat = await fs.lstat(BACKUP_PATH);
  if (!backupStat.isFile() || backupStat.isSymbolicLink()) {
    throw new Error('El backup no es un archivo regular. Rollback bloqueado.');
  }
  const targetStat = await fs.lstat(SAFE_PATH);
  if (!targetStat.isFile() || targetStat.isSymbolicLink()) {
    throw new Error('El archivo objetivo no es un archivo regular. Rollback bloqueado.');
  }
  const backup = await fs.readFile(BACKUP_PATH, 'utf8');
  assertValidPatch(backup);
  await atomicWrite(SAFE_PATH, backup);
  return { success: true, message: 'Rollback aplicado desde el backup validado.' };
}
