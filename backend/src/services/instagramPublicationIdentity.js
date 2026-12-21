/**
 * Resolves a stable identity for one intended Instagram publication.
 * Explicit publication IDs take precedence over media paths so the same asset
 * can be intentionally published more than once with distinct publication IDs.
 */
import path from 'node:path';

export function resolvePublicationIdentity(metadata, mediaPath, mediaType, options = {}, platform = process.platform) {
  const publicationId = options.publicationId ?? metadata?.publication_id;
  if (typeof publicationId === 'string' && publicationId.trim()) {
    return `publication:${publicationId.trim()}`;
  }

  const isRemoteUrl = mediaType === 'video_url' || mediaType === 'image_url';
  const rawIdentity = options.idempotencyKey || (
    mediaPath
      ? `${mediaType}:${isRemoteUrl ? String(mediaPath).trim() : path.resolve(mediaPath)}`
      : `${mediaType}:${JSON.stringify(metadata || {})}`
  );

  return platform === 'win32' && !isRemoteUrl && (options.idempotencyKey || mediaPath)
    ? rawIdentity.toLowerCase()
    : rawIdentity;
}

/**
 * Construye las mismas opciones de idempotencia para cualquier entrada
 * que publique un archivo programado (cron o API).
 */
export function getScheduledPublicationOptions(metadata, filePath) {
  return {
    publicationId: metadata?.publication_id,
    idempotencyKey: filePath
  };
}
