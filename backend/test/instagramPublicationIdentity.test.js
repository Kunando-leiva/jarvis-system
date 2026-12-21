import test from 'node:test';
import assert from 'node:assert/strict';
import { resolvePublicationIdentity } from '../src/services/instagramPublicationIdentity.js';

test('el ID explícito prevalece sobre la ruta del medio', () => {
  const identity = resolvePublicationIdentity(
    { publication_id: 'post-123' },
    'C:/media/video.mp4',
    'video',
    { idempotencyKey: 'scheduled-file.md' },
    'win32'
  );
  assert.equal(identity, 'publication:post-123');
});

test('dos publicaciones intencionales del mismo archivo tienen identidades distintas', () => {
  const first = resolvePublicationIdentity({}, '/media/shared.mp4', 'video', { publicationId: 'pub-a' });
  const second = resolvePublicationIdentity({}, '/media/shared.mp4', 'video', { publicationId: 'pub-b' });
  assert.notEqual(first, second);
});

test('las rutas antiguas conservan el fallback compatible en Windows', () => {
  const identity = resolvePublicationIdentity(
    {},
    'C:/Vault/Video.MP4',
    'video',
    { idempotencyKey: 'C:/Vault/Programados/Post.MD' },
    'win32'
  );
  assert.equal(identity, 'c:/vault/programados/post.md');
});

test('las URL remotas mantienen su identidad sensible a mayúsculas', () => {
  const identity = resolvePublicationIdentity(
    {},
    'https://cdn.example.com/Video.mp4',
    'video_url',
    { idempotencyKey: 'https://cdn.example.com/Video.mp4' },
    'win32'
  );
  assert.equal(identity, 'https://cdn.example.com/Video.mp4');
});
