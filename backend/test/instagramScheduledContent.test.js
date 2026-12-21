import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  parseScheduledPublicationDate,
  resolveScheduledMedia,
  getMaxScheduleLatenessMinutes
} from '../src/services/instagramScheduledContent.js';

test('interpreta fecha y hora sin zona como hora de Argentina (UTC-3)', () => {
  const date = parseScheduledPublicationDate('2026-12-20 20:30');
  assert.equal(date.toISOString(), '2026-12-20T23:30:00.000Z');
});

test('rechaza fechas imposibles y valores vacíos', () => {
  assert.equal(parseScheduledPublicationDate('2026-02-30 20:30'), null);
  assert.equal(parseScheduledPublicationDate(''), null);
  assert.equal(parseScheduledPublicationDate('no-es-fecha'), null);
});

test('respeta zonas horarias explícitas', () => {
  const date = parseScheduledPublicationDate('2026-12-20T20:30:00Z');
  assert.equal(date.toISOString(), '2026-12-20T20:30:00.000Z');
});

test('acepta URL HTTPS y rechaza HTTP o URL inválida', () => {
  const valid = resolveScheduledMedia({ video_url: 'https://cdn.example.com/video.mp4' }, process.cwd());
  assert.equal(valid.mediaType, 'video_url');
  assert.equal(valid.mediaPath, 'https://cdn.example.com/video.mp4');
  assert.match(resolveScheduledMedia({ image_url: 'http://example.com/image.jpg' }, process.cwd()).error, /HTTPS/);
  assert.match(resolveScheduledMedia({ video_url: 'esto-no-es-url' }, process.cwd()).error, /URL válida/);
});

test('valida existencia de medios locales y bloquea traversal fuera del vault', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-scheduled-media-'));
  try {
    const mediaDir = path.join(root, 'videos');
    fs.mkdirSync(mediaDir);
    const mediaFile = path.join(mediaDir, 'clip.mp4');
    fs.writeFileSync(mediaFile, 'test');
    assert.equal(resolveScheduledMedia({ video_path: 'videos/clip.mp4' }, root).mediaPath, mediaFile);
    assert.match(resolveScheduledMedia({ video_path: 'videos/missing.mp4' }, root).error, /No existe/);
    assert.match(resolveScheduledMedia({ video_path: '../outside.mp4' }, root).error, /fuera del vault/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('usa 30 minutos por defecto y limita configuración inválida', () => {
  assert.equal(getMaxScheduleLatenessMinutes(''), 30);
  assert.equal(getMaxScheduleLatenessMinutes('45'), 45);
  assert.equal(getMaxScheduleLatenessMinutes('-1'), 30);
  assert.equal(getMaxScheduleLatenessMinutes('2000'), 30);
});
