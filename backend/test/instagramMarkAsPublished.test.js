import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import InstagramPublishService from '../src/services/instagramPublishService.js';

function createPublisher() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-mark-published-'));
  const scheduled = path.join(root, 'Instagram_Content', 'Programados');
  fs.mkdirSync(scheduled, { recursive: true });
  const publisher = new InstagramPublishService();
  publisher.vaultPath = root;
  return { root, scheduled, publisher, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

function createPost(filePath) {
  fs.writeFileSync(filePath, [
    '---',
    'titulo: "Publicación de prueba"',
    'publication_id: "test-publication-001"',
    'publicado: false',
    '---',
    '',
    'Contenido temporal de prueba'
  ].join('\n'), 'utf8');
}

test('marca el archivo y lo mueve a Publicados de forma idempotente', async () => {
  const { root, scheduled, publisher, cleanup } = createPublisher();
  try {
    const source = path.join(scheduled, 'post.md');
    const destination = path.join(root, 'Instagram_Content', 'Publicados', 'post.md');
    createPost(source);

    const firstPath = await publisher.markAsPublished(source, 'ig-post-001', 'ig-media-001');
    assert.equal(firstPath, destination);
    assert.equal(fs.existsSync(source), false);
    assert.equal(fs.existsSync(destination), true);

    const firstContent = fs.readFileSync(destination, 'utf8');
    assert.match(firstContent, /publicado: true/);
    assert.match(firstContent, /instagram_post_id: "ig-post-001"/);
    assert.match(firstContent, /instagram_media_id: "ig-media-001"/);

    const secondPath = await publisher.markAsPublished(source, 'ig-post-001', 'ig-media-001');
    assert.equal(secondPath, destination);
    assert.equal(fs.existsSync(destination), true);
    assert.equal(fs.existsSync(source), false);
  } finally {
    cleanup();
  }
});

test('no sobrescribe un archivo Publicados asociado a otro post de Instagram', async () => {
  const { root, scheduled, publisher, cleanup } = createPublisher();
  try {
    const source = path.join(scheduled, 'collision.md');
    const destination = path.join(root, 'Instagram_Content', 'Publicados', 'collision.md');
    createPost(source);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, [
      '---',
      'titulo: "Otro post"',
      'publicado: true',
      'instagram_post_id: "ig-post-different"',
      '---',
      'Contenido existente'
    ].join('\n'), 'utf8');

    await assert.rejects(
      publisher.markAsPublished(source, 'ig-post-new', 'ig-media-new'),
      /Ya existe otro archivo con el mismo nombre/
    );
    assert.equal(fs.existsSync(source), true);
    assert.match(fs.readFileSync(source, 'utf8'), /publicado: false/);
    assert.match(fs.readFileSync(destination, 'utf8'), /ig-post-different/);
  } finally {
    cleanup();
  }
});
