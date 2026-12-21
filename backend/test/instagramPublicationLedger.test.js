import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import InstagramPublicationLedger from '../src/services/instagramPublicationLedger.js';

function createLedger() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-instagram-ledger-'));
  return {
    root,
    ledger: new InstagramPublicationLedger(root),
    cleanup: () => fs.rmSync(root, { recursive: true, force: true })
  };
}

test('una publicación confirmada devuelve el resultado previo sin volver a publicar', async () => {
  const { ledger, cleanup } = createLedger();
  try {
    let calls = 0;
    const first = await ledger.execute('scheduled:post-1', async () => {
      calls += 1;
      return { success: true, postId: 'ig-123', mediaId: 'container-123' };
    });
    const second = await ledger.execute('scheduled:post-1', async () => {
      calls += 1;
      return { success: true, postId: 'ig-456' };
    });

    assert.equal(calls, 1);
    assert.equal(first.postId, 'ig-123');
    assert.equal(second.postId, 'ig-123');
    assert.equal(second.alreadyPublished, true);
  } finally {
    cleanup();
  }
});

test('dos solicitudes simultáneas para la misma clave no publican dos veces', async () => {
  const { ledger, cleanup } = createLedger();
  try {
    let calls = 0;
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const first = ledger.execute('same-content', async () => {
      calls += 1;
      await gate;
      return { postId: 'ig-concurrent' };
    });

    await new Promise(resolve => setTimeout(resolve, 30));
    await assert.rejects(
      ledger.execute('same-content', async () => {
        calls += 1;
        return { postId: 'ig-duplicate' };
      }),
      error => error.code === 'INSTAGRAM_PUBLICATION_IN_PROGRESS'
    );

    release();
    await first;
    assert.equal(calls, 1);
  } finally {
    cleanup();
  }
});

test('un resultado ambiguo queda bloqueado y no se reintenta a ciegas', async () => {
  const { ledger, cleanup } = createLedger();
  try {
    await assert.rejects(
      ledger.execute('uncertain-post', async () => {
        throw new Error('timeout esperando respuesta de Meta');
      }),
      /timeout/
    );

    await assert.rejects(
      ledger.execute('uncertain-post', async () => ({ postId: 'should-not-publish' })),
      error => error.code === 'INSTAGRAM_PUBLICATION_REQUIRES_REVIEW'
    );
  } finally {
    cleanup();
  }
});

test('claves distintas se procesan independientemente', async () => {
  const { ledger, cleanup } = createLedger();
  try {
    const a = await ledger.execute('post-a', async () => ({ postId: 'ig-a' }));
    const b = await ledger.execute('post-b', async () => ({ postId: 'ig-b' }));
    assert.equal(a.postId, 'ig-a');
    assert.equal(b.postId, 'ig-b');
  } finally {
    cleanup();
  }
});

test('el estado publicado persiste al crear otra instancia del servicio', async () => {
  const { ledger, root, cleanup } = createLedger();
  try {
    await ledger.execute('persisted-post', async () => ({ postId: 'ig-persisted', mediaId: 'container-persisted' }));
    const restartedLedger = new InstagramPublicationLedger(root);
    const replay = await restartedLedger.execute('persisted-post', async () => {
      throw new Error('No debe invocarse el publicador después de reiniciar');
    });
    assert.equal(replay.postId, 'ig-persisted');
    assert.equal(replay.alreadyPublished, true);
  } finally {
    cleanup();
  }
});
