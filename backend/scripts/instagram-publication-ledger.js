import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';

const vaultPath = process.env.VAULT_PATH || process.cwd();
const stateDirectory = path.join(vaultPath, 'Instagram_Content', '.publication-state');
const [command, keyHash, postId, mediaId] = process.argv.slice(2);

function usage() {
  console.log(`
Uso:
  node scripts/instagram-publication-ledger.js list
  node scripts/instagram-publication-ledger.js confirm-published <keyHash> <postId> [mediaId]
  node scripts/instagram-publication-ledger.js confirm-not-published <keyHash>

IMPORTANTE: detener JARVIS antes de resolver un registro bloqueado.
`);
}

if (!command || command === 'help') {
  usage();
  process.exit(command ? 0 : 1);
}

fs.mkdirSync(stateDirectory, { recursive: true });

if (command === 'list') {
  const files = fs.readdirSync(stateDirectory).filter(file => /^[a-f0-9]{64}\.json$/.test(file));
  if (files.length === 0) {
    console.log('No hay registros de publicaciones.');
  }
  for (const file of files) {
    try {
      const record = JSON.parse(fs.readFileSync(path.join(stateDirectory, file), 'utf8'));
      console.log(JSON.stringify({ keyHash: record.keyHash, status: record.status, postId: record.postId || null, mediaId: record.mediaId || null, startedAt: record.startedAt || null, updatedAt: record.updatedAt || null, error: record.error || null }, null, 2));
    } catch (error) {
      console.error(`Registro ilegible ${file}: ${error.message}`);
    }
  }
  process.exit(0);
}

if (!['confirm-published', 'confirm-not-published'].includes(command) || !/^[a-f0-9]{64}$/.test(keyHash || '')) {
  usage();
  process.exit(1);
}

const statePath = path.join(stateDirectory, `${keyHash}.json`);
const lockPath = path.join(stateDirectory, `${keyHash}.lock`);
if (!fs.existsSync(statePath)) {
  console.error('No existe ese registro. Verifica el keyHash.');
  process.exit(1);
}
if (command === 'confirm-published' && !postId) {
  console.error('Falta postId. Copia el identificador real de la publicación en Instagram.');
  process.exit(1);
}

const now = new Date().toISOString();
const record = command === 'confirm-published'
  ? { status: 'published', keyHash, postId: String(postId), mediaId: mediaId ? String(mediaId) : null, publishedAt: now, result: { success: true, postId: String(postId), mediaId: mediaId ? String(mediaId) : null, recoveredManually: true } }
  : { status: 'failed', keyHash, updatedAt: now, manuallyConfirmedNotPublished: true };

const tempPath = `${statePath}.${process.pid}.tmp`;
fs.writeFileSync(tempPath, JSON.stringify(record, null, 2), 'utf8');
fs.renameSync(tempPath, statePath);
fs.rmSync(lockPath, { recursive: true, force: true });
console.log(command === 'confirm-published'
  ? 'Registro confirmado como publicado. No se volverá a enviar a Instagram.'
  : 'Registro liberado para reintento. Solo hacerlo tras verificar que Instagram NO publicó el contenido.');
