// backend/src/routes/publishRoutes.js
// 🎯 Rutas de publicación de contenido

import express from 'express';
import fs from 'fs';
import path from 'path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'url';
import InstagramPublishService from '../services/instagramPublishService.js';
import { getScheduledPublicationOptions } from '../services/instagramPublicationIdentity.js';
import { resolveScheduledMedia } from '../services/instagramScheduledContent.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();
const publisher = new InstagramPublishService();

function resolveScheduledFile(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) {
    throw new Error('Ruta de archivo inválida.');
  }

  const scheduledDirectory = path.resolve(publisher.vaultPath, 'Instagram_Content', 'Programados');
  const resolvedPath = path.resolve(filePath);
  const relativePath = path.relative(scheduledDirectory, resolvedPath);

  if (!relativePath || relativePath.startsWith('..') || path.isAbsolute(relativePath) || path.extname(resolvedPath).toLowerCase() !== '.md') {
    throw new Error('El archivo debe estar dentro de Instagram_Content/Programados y ser Markdown.');
  }

  return resolvedPath;
}

// ─── VER CONTENIDO PROGRAMADO ────────────────────────────────
router.get('/scheduled-content', async (req, res) => {
  try {
    const inspection = await publisher.inspectScheduledContent();
    const serialize = item => ({
      ...item,
      scheduledAt: item.scheduledAt?.toISOString?.() || null
    });
    const contenido = inspection.eligible.map(serialize);
    const futuras = inspection.future.map(serialize);
    const vencidas = inspection.overdue.map(serialize);

    res.json({
      success: true,
      total: contenido.length,
      totalProgramados: inspection.total,
      scannedAt: inspection.scannedAt,
      resumen: {
        listasParaPublicar: contenido.length,
        futuras: futuras.length,
        vencidasParaRevision: vencidas.length,
        invalidas: inspection.invalid.length
      },
      contenido,
      futuras,
      vencidas,
      invalidas: inspection.invalid
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// ─── PUBLICAR UN VIDEO ESPECÍFICO ────────────────────────────
router.post('/publish-video', async (req, res) => {
  const { filePath } = req.body;
  
  if (!filePath) {
    return res.status(400).json({
      success: false,
      error: 'Se requiere filePath'
    });
  }

  try {
    const safeFilePath = resolveScheduledFile(filePath);
    const content = fs.readFileSync(safeFilePath, 'utf-8');
    const metadata = publisher.extractMetadata(content);
    
    if (!metadata) {
      throw new Error('No se pudo extraer metadata del archivo');
    }

    const media = resolveScheduledMedia(metadata, publisher.vaultPath);
    if (media.error) {
      throw new Error(media.error);
    }

    const result = await publisher.publishMedia(
      metadata,
      media.mediaPath,
      media.mediaType,
      getScheduledPublicationOptions(metadata, safeFilePath)
    );

    await publisher.markAsPublished(safeFilePath, result.postId, result.mediaId);

    res.json({
      success: true,
      message: 'Publicado exitosamente',
      data: result
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// ─── PUBLICAR TODO EL CONTENIDO PENDIENTE ────────────────────
router.post('/publish-all-pending', async (req, res) => {
  try {
    const { filePath, publicationId } = req.body || {};
    if (!filePath && !publicationId) {
      return res.status(400).json({
        success: false,
        error: 'Se requiere filePath o publicationId. La publicación masiva está deshabilitada.'
      });
    }

    // Resolver un único archivo dentro de Programados. La acción manual
    // "publicar ahora" no debe depender de que su fecha programada ya haya llegado.
    let selectedPath;
    if (filePath) {
      selectedPath = resolveScheduledFile(filePath);
    } else {
      const pendientes = await publisher.scanScheduledContent();
      const match = pendientes.find((item) => item.metadata?.publication_id === publicationId);
      if (!match) {
        return res.status(404).json({
          success: false,
          error: 'No se encontró una publicación pendiente con ese identificador.'
        });
      }
      selectedPath = resolveScheduledFile(match.filePath);
    }

    if (!fs.existsSync(selectedPath) || !fs.statSync(selectedPath).isFile()) {
      return res.status(404).json({ success: false, error: 'El archivo seleccionado ya no existe en Programados.' });
    }

    const content = fs.readFileSync(selectedPath, 'utf-8');
    const metadata = publisher.extractMetadata(content);
    if (!metadata) throw new Error('No se pudo leer la metadata de la publicación seleccionada.');
    if (metadata.publicado === true || metadata.publicado === 'true' || metadata.instagram_post_id) {
      return res.status(409).json({ success: false, error: 'Esta publicación ya figura como publicada.' });
    }
    if (publicationId && metadata.publication_id !== publicationId) {
      return res.status(409).json({ success: false, error: 'El identificador no coincide con el archivo seleccionado.' });
    }

    const media = resolveScheduledMedia(metadata, publisher.vaultPath);
    if (media.error) throw new Error(media.error);

    const result = await publisher.publishMedia(
      metadata,
      media.mediaPath,
      media.mediaType,
      getScheduledPublicationOptions(metadata, selectedPath)
    );
    await publisher.markAsPublished(selectedPath, result.postId, result.mediaId);

    return res.json({
      success: true,
      total: 1,
      procesados: 1,
      resultados: [{
        success: true,
        titulo: metadata.titulo,
        postId: result.postId,
        mensaje: 'Publicado exitosamente'
      }]
    });
  } catch (error) {
    console.error('[API] Error publicando contenido seleccionado:', error.message);
    return res.status(500).json({ success: false, error: error.message });
  }
});

// ─── CREAR PUBLICACIÓN DESDE FRONTEND ────────────────────────
router.post('/create-post', async (req, res) => {
  try {
    const { titulo, fecha_publicacion, video_url, image_url, image_path, video_path, hashtags, descripcion, llamada_accion, cover_url, thumb_offset, palabras_clave, respuestas, publication_id } = req.body;
    
    console.log('[Create Post] 📝 Datos recibidos:', JSON.stringify(req.body, null, 2));
    
    if (!titulo || !fecha_publicacion) {
      return res.status(400).json({ success: false, error: 'Faltan campos requeridos (titulo, fecha)' });
    }
    
    const nombreArchivo = titulo
      .toLowerCase()
      .replace(/ /g, '_')
      .replace(/[^a-z0-9_]/g, '')
      .slice(0, 50) + '_' + Date.now() + '.md';
    
    const programadosPath = path.join(publisher.vaultPath, 'Instagram_Content', 'Programados');
    fs.mkdirSync(programadosPath, { recursive: true });
    const rutaArchivo = path.join(programadosPath, nombreArchivo);
    
    const publicationId = typeof publication_id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(publication_id)
      ? publication_id
      : randomUUID();

    let contenido = '---\n';
    contenido += `titulo: "${titulo}"\n`;
    contenido += `fecha_publicacion: "${fecha_publicacion}"\n`;
    contenido += `publication_id: "${publicationId}"\n`;
    
    if (video_url) contenido += `video_url: "${video_url}"\n`;
    if (image_url) contenido += `image_url: "${image_url}"\n`;
    if (image_path) contenido += `image_path: "${image_path}"\n`;
    if (video_path) contenido += `video_path: "${video_path}"\n`;
    
    if (cover_url && cover_url.trim() !== '') {
      contenido += `cover_url: "${cover_url.trim()}"\n`;
    }
    if (thumb_offset) contenido += `thumb_offset: "${thumb_offset}"\n`;
    
    if (hashtags && hashtags.length > 0) {
      const hashtagsStr = hashtags.map(h => `"${h}"`).join(', ');
      contenido += `hashtags: [${hashtagsStr}]\n`;
    }
    
    if (descripcion) contenido += `descripcion: "${descripcion}"\n`;
    if (llamada_accion) contenido += `llamada_accion: "${llamada_accion}"\n`;
    contenido += 'publicado: false\n';
    contenido += '---\n\n';
    contenido += `# ${titulo}\n\n`;
    if (descripcion) contenido += `${descripcion}\n`;
    
    fs.writeFileSync(rutaArchivo, contenido, 'utf-8');
    
    // 🔥 CREAR ARCHIVO DE RESPUESTAS PERSONALIZADAS
    if (palabras_clave && palabras_clave.length > 0 && respuestas) {
      const respuestasPath = path.join(publisher.vaultPath, 'Instagram_Content', 'Respuestas_Personalizadas');
      
      if (!fs.existsSync(respuestasPath)) {
        fs.mkdirSync(respuestasPath, { recursive: true });
      }
      
      const nombreRespuestas = titulo
        .toLowerCase()
        .replace(/ /g, '_')
        .replace(/[^a-z0-9_]/g, '')
        .slice(0, 50) + '_respuestas.md';
      
      const rutaRespuestas = path.join(respuestasPath, nombreRespuestas);
      
      let contenidoRespuestas = `---\n`;
      contenidoRespuestas += `video_titulo: "${titulo}"\n`;
      contenidoRespuestas += `video_id: "pendiente"\n`;
      contenidoRespuestas += `fecha_publicacion: "${fecha_publicacion}"\n`;
      contenidoRespuestas += `---\n\n`;
      contenidoRespuestas += `## 🗣️ RESPUESTAS PERSONALIZADAS\n\n`;
      
      for (const clave of palabras_clave) {
        if (clave === 'default') continue;
        contenidoRespuestas += `### Palabra clave: ${clave.toUpperCase()}\n`;
        contenidoRespuestas += `**Respuesta:**\n${respuestas[clave] || 'Respuesta no definida'}\n\n`;
      }
      
      if (respuestas['default']) {
        contenidoRespuestas += `### Palabra clave: default\n`;
        contenidoRespuestas += `**Respuesta:**\n${respuestas['default']}\n\n`;
      }
      
      fs.writeFileSync(rutaRespuestas, contenidoRespuestas, 'utf-8');
      console.log(`[Create Post] ✅ Respuestas personalizadas guardadas en: ${nombreRespuestas}`);
    }
    
    res.json({
      success: true,
      message: 'Publicación creada exitosamente',
      file: nombreArchivo,
      path: rutaArchivo,
      publicationId
    });
    
  } catch (error) {
    console.error('[Create Post Error] ❌', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

export default router;