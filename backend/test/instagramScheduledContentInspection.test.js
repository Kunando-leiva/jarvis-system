import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import InstagramPublishService from '../src/services/instagramPublishService.js';

test('la inspección detecta publicaciones listas, futuras, antiguas e inválidas sin publicar', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-scheduled-inspection-'));
  const previousLateness = process.env.INSTAGRAM_MAX_LATE_MINUTES;
  process.env.INSTAGRAM_MAX_LATE_MINUTES = '30';

  try {
    const folder = path.join(root, 'Instagram_Content', 'Programados');
    fs.mkdirSync(folder, { recursive: true });
    const now = Date.now();

    const writePost = (file, date, extra = '') => {
      const content = [
        '---',
        'titulo: "Prueba"',
        `fecha_publicacion: "${date}"`,
        'video_url: "https://example.com/video.mp4"',
        'publicado: false',
        extra,
        '---',
        'Contenido de prueba'
      ].filter(Boolean).join('\\n');
      fs.writeFileSync(path.join(folder, file), content, 'utf8');
    };

    writePost('lista.md', new Date(now - 2 * 60 * 1000).toISOString());
    writePost('futura.md', new Date(now + 60 * 60 * 1000).toISOString());
    writePost('antigua.md', new Date(now - 90 * 60 * 1000).toISOString());
    writePost('fecha-invalida.md', '2026-99-99 99:99');
    writePost('publicada.md', new Date(now - 2 * 60 * 1000).toISOString(), 'instagram_post_id: "ig-already-published"');

    const publisher = new InstagramPublishService();
    publisher.vaultPath = root;
    const inspection = await publisher.inspectScheduledContent();

    assert.equal(inspection.total, 5);
    assert.deepEqual(inspection.eligible.map(item => item.file), ['lista.md']);
    assert.deepEqual(inspection.future.map(item => item.file), ['futura.md']);
    assert.deepEqual(inspection.overdue.map(item => item.file), ['antigua.md']);
    assert.deepEqual(inspection.invalid.map(item => item.file), ['fecha-invalida.md']);
    assert.equal(inspection.overdue[0].latenessMinutes >= 90, true);
  } finally {
    if (previousLateness === undefined) delete process.env.INSTAGRAM_MAX_LATE_MINUTES;
    else process.env.INSTAGRAM_MAX_LATE_MINUTES = previousLateness;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
