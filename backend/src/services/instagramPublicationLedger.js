import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Registro persistente e idempotente de publicaciones de Instagram.
 * Un directorio de bloqueo por clave evita carreras entre procesos Node.
 * Los estados processing/unknown nunca se reintentan automáticamente:
 * ante un resultado ambiguo se prioriza no duplicar una publicación.
 */
export default class InstagramPublicationLedger {
  constructor(vaultPath) {
    this.directory = path.join(vaultPath, 'Instagram_Content', '.publication-state');
  }

  getPaths(key) {
    const id = crypto.createHash('sha256').update(String(key)).digest('hex');
    return {
      id,
      statePath: path.join(this.directory, `${id}.json`),
      lockPath: path.join(this.directory, `${id}.lock`)
    };
  }

  readState(statePath) {
    try {
      return JSON.parse(fs.readFileSync(statePath, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw new Error(`No se pudo leer el registro de publicación: ${error.message}`);
    }
  }

  writeState(statePath, state) {
    const tempPath = `${statePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(state, null, 2), { encoding: 'utf8', flag: 'wx' });
    fs.renameSync(tempPath, statePath);
  }

  async execute(key, publish) {
    fs.mkdirSync(this.directory, { recursive: true });
    const { statePath, lockPath, id } = this.getPaths(key);

    try {
      fs.mkdirSync(lockPath);
    } catch (error) {
      if (error.code === 'EEXIST') {
        const busy = new Error('Esta publicación ya está siendo procesada. No se inició otra publicación.');
        busy.code = 'INSTAGRAM_PUBLICATION_IN_PROGRESS';
        throw busy;
      }
      throw error;
    }

    try {
      const current = this.readState(statePath);
      if (current?.status === 'published' && current.result?.postId) {
        console.log(`[Instagram Idempotency] Contenido ya publicado; se reutiliza postId ${current.result.postId}.`);
        return { ...current.result, alreadyPublished: true };
      }

      if (current && ['processing', 'unknown'].includes(current.status)) {
        const blocked = new Error(
          `La publicación ${id.slice(0, 12)} tiene estado "${current.status}". Verifica Instagram antes de autorizar un nuevo intento.`
        );
        blocked.code = 'INSTAGRAM_PUBLICATION_REQUIRES_REVIEW';
        throw blocked;
      }

      this.writeState(statePath, {
        status: 'processing',
        keyHash: id,
        startedAt: new Date().toISOString()
      });

      try {
        const result = await publish();
        if (!result?.postId) {
          throw new Error('Instagram no devolvió un postId; el resultado no puede confirmarse.');
        }

        const published = {
          status: 'published',
          keyHash: id,
          postId: String(result.postId),
          mediaId: result.mediaId == null ? null : String(result.mediaId),
          publishedAt: new Date().toISOString(),
          result
        };
        this.writeState(statePath, published);
        return result;
      } catch (error) {
        // Un timeout o error posterior al envío puede ocultar una publicación aceptada.
        // No reintentar automáticamente: se requiere reconciliación con Instagram.
        try {
          this.writeState(statePath, {
            status: 'unknown',
            keyHash: id,
            updatedAt: new Date().toISOString(),
            error: String(error?.message || error).slice(0, 1000)
          });
        } catch (stateError) {
          error.ledgerError = stateError.message;
        }
        throw error;
      }
    } finally {
      fs.rmSync(lockPath, { recursive: true, force: true });
    }
  }
}
