import fs from 'node:fs';
import path from 'node:path';

const ARGENTINA_OFFSET = '-03:00';

export function parseScheduledPublicationDate(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const input = value.trim();
  let normalized = input;

  // Los horarios sin zona se interpretan explícitamente como hora argentina.
  const localMatch = input.match(/^(\\d{4})-(\\d{2})-(\\d{2})[ T](\\d{2}):(\\d{2})(?::(\\d{2}))?$/);
  if (localMatch) {
    const [, year, month, day, hour, minute, second = '00'] = localMatch;
    normalized = `${year}-${month}-${day}T${hour}:${minute}:${second}${ARGENTINA_OFFSET}`;
  }

  const date = new Date(normalized);
  if (!Number.isFinite(date.getTime())) return null;

  if (localMatch) {
    const [, year, month, day, hour, minute, second = '00'] = localMatch;
    const parts = [year, month, day, hour, minute, second].map(Number);
    const [y, m, d, h, min, s] = parts;
    const check = new Date(Date.UTC(y, m - 1, d, h, min, s));
    if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 ||
        check.getUTCDate() !== d || check.getUTCHours() !== h ||
        check.getUTCMinutes() !== min || check.getUTCSeconds() !== s) return null;
  }
  return date;
}

export function resolveScheduledMedia(metadata, vaultPath) {
  for (const [field, type] of [['video_url', 'video_url'], ['image_url', 'image_url']]) {
    if (!metadata[field]) continue;
    try {
      const url = new URL(String(metadata[field]));
      if (url.protocol !== 'https:') return { error: `${field} debe usar HTTPS.` };
      return { mediaPath: url.toString(), mediaType: type };
    } catch {
      return { error: `${field} no contiene una URL válida.` };
    }
  }

  for (const [field, type] of [['video_path', 'video'], ['image_path', 'image']]) {
    if (!metadata[field]) continue;
    const mediaPath = path.resolve(vaultPath, String(metadata[field]));
    const relative = path.relative(path.resolve(vaultPath), mediaPath);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
      return { error: `${field} apunta fuera del vault.` };
    }
    try {
      if (!fs.statSync(mediaPath).isFile()) return { error: `El medio local no es un archivo: ${field}.` };
    } catch {
      return { error: `No existe el archivo local indicado en ${field}: ${mediaPath}` };
    }
    return { mediaPath, mediaType: type };
  }

  return { mediaPath: '', mediaType: 'text' };
}

export function getMaxScheduleLatenessMinutes(value = process.env.INSTAGRAM_MAX_LATE_MINUTES) {
  if (value == null || value === '') return 30;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 1440) return 30;
  return parsed;
}
