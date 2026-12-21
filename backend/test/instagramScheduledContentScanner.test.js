import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import InstagramPublishService from '../src/services/instagramPublishService.js';

test('el scanner devuelve las publicaciones elegibles en orden cronológico', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-scanner-order-'));
  const previousLateness = process.env.INSTAGRAM_MAX_LATE_MINUTES;
  process.env.INSTAGRAM_MAX_LATE_MINUTES = '30';
  try {
    const folder = path.join(root, 'Instagram_Content', 'Programados');
    fs.mkdirSync(folder, { recursive: true });
    const now = Date.now();
    const toArgentinaDate = timestamp => new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'America/Argentina/Buenos_Aires',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hourCycle: 'h23'
    }).format(new Date(timestamp));

    const posts = [
      ['mas-reciente.md', now - 2 * 60 * 1000],
      ['mas-antigua.md', now - 10 * 60 * 1000],
      ['intermedia.md', now - 6 * 60 * 1000]
    ];

    for (const [file, timestamp] of posts) {
      fs.writeFileSync(path.join(folder, file), [
        '---',
        'titulo: "Prueba"',
        'fecha_publicacion: "' + toArgentinaDate(timestamp) + '"',
        'video_url: "https://example.com/video.mp4"',
        'publicado: false',
        '---',
        'Contenido de prueba'
      ].join('\n'), 'utf8');
    }

    const publisher = new InstagramPublishService();
    publisher.vaultPath = root;
    const pending = await publisher.scanScheduledContent();

    assert.deepEqual(
      pending.map(item => item.file),
      ['mas-antigua.md', 'intermedia.md', 'mas-reciente.md']
    );
  } finally {
    if (previousLateness === undefined) delete process.env.INSTAGRAM_MAX_LATE_MINUTES;
    else process.env.INSTAGRAM_MAX_LATE_MINUTES = previousLateness;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
