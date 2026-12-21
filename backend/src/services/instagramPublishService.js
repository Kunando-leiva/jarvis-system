import axios from 'axios';
import fs from 'fs';
import path from 'path';
import { resolvePublicationIdentity } from './instagramPublicationIdentity.js';
import { execFileSync } from 'child_process';
import { createMediaSignature } from '../middleware/mediaSignature.js';
import InstagramPublicationLedger from './instagramPublicationLedger.js';
import { parseScheduledPublicationDate, resolveScheduledMedia, getMaxScheduleLatenessMinutes } from './instagramScheduledContent.js';

function escapeDrawtext(value) {
  return String(value)
    .replace(/([\\':,%\[\]])/g, '\\$1')
    .replace(/[\r\n]+/g, ' ');
}

class InstagramPublishService {
  constructor() {
    // Las credenciales deben configurarse en el entorno, nunca en el repositorio.
    this.accessToken = process.env.INSTAGRAM_ACCESS_TOKEN || '';
    this.igUserId = process.env.INSTAGRAM_BUSINESS_ID || '';
    this.baseUrl = `https://graph.facebook.com/${process.env.META_GRAPH_API_VERSION || 'v18.0'}`;
    this.vaultPath = process.env.VAULT_PATH || process.cwd();
    this.publicUrl = (process.env.MEDIA_BASE_URL || '').replace(/\/$/, '');
    this.publicationLedger = new InstagramPublicationLedger(this.vaultPath);
  }

  assertConfigured() {
    if (!this.accessToken || !this.igUserId) {
      throw new Error('Instagram no está configurado. Define INSTAGRAM_ACCESS_TOKEN e INSTAGRAM_BUSINESS_ID en el entorno.');
    }
  }

  getSignedMediaUrl(fileName) {
    if (!this.publicUrl) throw new Error('MEDIA_BASE_URL no está configurada.');
    const expiresAt = Math.floor(Date.now() / 1000) + 60 * 60;
    const signature = createMediaSignature(fileName, expiresAt);
    return `${this.publicUrl}/api/media/${encodeURIComponent(fileName)}?expires=${expiresAt}&signature=${signature}`;
  }

  /**
   * ESCANEAR CONTENIDO PROGRAMADO
   * Soporta: image_path, video_path, image_url, video_url
   */
  /**
   * Inspecciona TODO Programados sin publicar ni descartar silenciosamente
   * contenido antiguo. El monitor usa este método cada cinco minutos.
   */
  async inspectScheduledContent() {
    const programadosPath = path.join(this.vaultPath, 'Instagram_Content', 'Programados');
    if (!fs.existsSync(programadosPath)) {
      fs.mkdirSync(programadosPath, { recursive: true });
      return { scannedAt: new Date().toISOString(), total: 0, eligible: [], future: [], overdue: [], invalid: [] };
    }

    const ahora = new Date();
    const maxLateMinutes = getMaxScheduleLatenessMinutes();
    const maxLateMs = maxLateMinutes * 60 * 1000;
    const result = { scannedAt: ahora.toISOString(), total: 0, eligible: [], future: [], overdue: [], invalid: [] };

    for (const file of fs.readdirSync(programadosPath).sort((a, b) => a.localeCompare(b))) {
      if (!file.toLowerCase().endsWith('.md')) continue;
      result.total += 1;
      const filePath = path.join(programadosPath, file);

      try {
        const content = fs.readFileSync(filePath, 'utf-8');
        const metadata = this.extractMetadata(content);
        if (!metadata) {
          result.invalid.push({ file, filePath, reason: 'Frontmatter ausente o inválido.' });
          continue;
        }

        const published = metadata.publicado === true ||
          String(metadata.publicado).trim().toLowerCase() === 'true' ||
          Boolean(metadata.instagram_post_id);
        if (published) continue;

        const scheduledAt = parseScheduledPublicationDate(metadata.fecha_publicacion);
        if (!scheduledAt) {
          result.invalid.push({ file, filePath, titulo: metadata.titulo, reason: 'Fecha de publicación inválida o ausente.' });
          continue;
        }

        const media = resolveScheduledMedia(metadata, this.vaultPath);
        if (media.error) {
          result.invalid.push({ file, filePath, titulo: metadata.titulo, reason: media.error });
          continue;
        }

        const item = { file, filePath, metadata, scheduledAt, ...media };
        if (scheduledAt > ahora) {
          result.future.push(item);
          continue;
        }

        const latenessMs = ahora.getTime() - scheduledAt.getTime();
        if (latenessMs > maxLateMs) {
          result.overdue.push({ ...item, latenessMinutes: Math.floor(latenessMs / 60000) });
          continue;
        }
        result.eligible.push(item);
      } catch (error) {
        result.invalid.push({ file, filePath, reason: error.message });
      }
    }

    const chronological = (a, b) =>
      a.scheduledAt.getTime() - b.scheduledAt.getTime() || a.file.localeCompare(b.file);
    result.eligible.sort(chronological);
    result.future.sort(chronological);
    result.overdue.sort(chronological);
    return result;
  }

  /**
   * Contrato compatible para consumidores existentes: solo devuelve
   * publicaciones vencidas dentro de la ventana automática segura.
   * Las antiguas quedan visibles en inspectScheduledContent() para revisión.
   */
  async scanScheduledContent() {
    const inspection = await this.inspectScheduledContent();
    return inspection.eligible.map(({ scheduledAt, ...item }) => item);
  }

  /**
   * DETECTAR TIPO DE MEDIO (para archivos locales)
   */
  detectMediaType(mediaPath) {
    if (!mediaPath || mediaPath.trim() === '') {
      return 'text';
    }
    
    const ext = path.extname(mediaPath).toLowerCase();
    const imageExtensions = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.jfif', '.bmp', '.tiff'];
    const videoExtensions = ['.mp4', '.mov', '.avi', '.mkv', '.wmv', '.flv', '.webm'];
    
    if (imageExtensions.includes(ext)) return 'image';
    if (videoExtensions.includes(ext)) return 'video';
    return 'text';
  }

  /**
   * EXTRAER METADATA del frontmatter
   */
  extractMetadata(content) {
    const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---/);
    if (!frontmatterMatch) return null;

    const metadata = {};
    const lines = frontmatterMatch[1].split('\n');

    for (const line of lines) {
      const [key, ...values] = line.split(':');
      if (key && values.length) {
        let value = values.join(':').trim();
        value = value.replace(/^["']|["']$/g, '');
        
        if (value.startsWith('[') && value.endsWith(']')) {
          try {
            metadata[key.trim()] = JSON.parse(value);
          } catch {
            metadata[key.trim()] = value.split(',').map(v => v.trim());
          }
        } else {
          metadata[key.trim()] = value;
        }
      }
    }

    return metadata;
  }

  /**
   * PUBLICAR MEDIO (punto de entrada principal)
   */
  async publishMedia(metadata, mediaPath, mediaType, options = {}) {
    this.assertConfigured();
    console.log(`[Instagram Publish] Tipo: ${mediaType}`);

    const identity = resolvePublicationIdentity(metadata, mediaPath, mediaType, options, process.platform);

    return this.publicationLedger.execute(identity, async () => {
      // URL externa de video
      if (mediaType === 'video_url') {
        return this.publishVideoFromUrl(metadata, mediaPath);
      }

      // URL externa de imagen
      if (mediaType === 'image_url') {
        return this.publishImageFromUrl(metadata, mediaPath);
      }

      // Archivo local de video
      if (mediaType === 'video') {
        return this.publishVideo(metadata, mediaPath);
      }

      // Archivo local de imagen
      if (mediaType === 'image') {
        return this.publishImage(metadata, mediaPath);
      }

      // Solo texto (genera imagen automáticamente)
      return this.publishText(metadata);
    });
  }

  /**
   * 🎬 PUBLICAR VIDEO DESDE URL EXTERNA
   */
  async publishVideoFromUrl(metadata, videoUrl) {
    try {
      console.log(`[Instagram Publish] Publicando video desde URL: ${metadata.titulo}`);
      console.log(`[Instagram Publish] URL: ${videoUrl}`);

      const containerUrl = `${this.baseUrl}/${this.igUserId}/media`;
      
      const params = new URLSearchParams();
      params.append('media_type', 'REELS');
      params.append('video_url', videoUrl);
      params.append('caption', this.buildCaption(metadata));
      params.append('share_to_feed', 'true');
      params.append('access_token', this.accessToken);

      console.log('[Instagram Publish] Subiendo video desde URL...');
      const containerResponse = await axios.post(containerUrl, params.toString(), {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        timeout: 120000,
      });

      const creationId = containerResponse.data.id;
      console.log(`[Instagram Publish] Video subido, ID: ${creationId}`);

      await this.waitForProcessing(creationId);

      const publishUrl = `${this.baseUrl}/${this.igUserId}/media_publish`;
      const publishResponse = await axios.post(publishUrl, {
        creation_id: creationId,
        access_token: this.accessToken,
      });

      console.log(`[Instagram Publish] ✅ Video publicado! ID: ${publishResponse.data.id}`);
      return {
        success: true,
        postId: publishResponse.data.id,
        mediaId: creationId,
        metadata,
      };

    } catch (error) {
      console.error('[Instagram Publish Error]', error.response?.data || error.message);
      throw new Error(`Error publicando video desde URL: ${error.response?.data?.error?.message || error.message}`);
    }
  }

  /**
   * 📸 PUBLICAR IMAGEN DESDE URL EXTERNA
   */
  async publishImageFromUrl(metadata, imageUrl) {
    try {
      console.log(`[Instagram Publish] Publicando imagen desde URL: ${metadata.titulo}`);
      console.log(`[Instagram Publish] URL: ${imageUrl}`);

      const containerUrl = `${this.baseUrl}/${this.igUserId}/media`;
      
      const params = new URLSearchParams();
      params.append('image_url', imageUrl);
      params.append('caption', this.buildCaption(metadata));
      params.append('access_token', this.accessToken);

      console.log('[Instagram Publish] Subiendo imagen desde URL...');
      const containerResponse = await axios.post(containerUrl, params.toString(), {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        timeout: 60000,
      });

      const creationId = containerResponse.data.id;
      console.log(`[Instagram Publish] Imagen subida, ID: ${creationId}`);

      const publishUrl = `${this.baseUrl}/${this.igUserId}/media_publish`;
      const publishResponse = await axios.post(publishUrl, {
        creation_id: creationId,
        access_token: this.accessToken,
      });

      console.log(`[Instagram Publish] ✅ Imagen publicada! ID: ${publishResponse.data.id}`);
      return {
        success: true,
        postId: publishResponse.data.id,
        mediaId: creationId,
        metadata,
      };

    } catch (error) {
      console.error('[Instagram Publish Error]', error.response?.data || error.message);
      throw new Error(`Error publicando imagen desde URL: ${error.response?.data?.error?.message || error.message}`);
    }
  }

  /**
   * 📸 PUBLICAR IMAGEN LOCAL
   */
  async publishImage(metadata, imagePath) {
    try {
      if (!fs.existsSync(imagePath)) {
        throw new Error(`Imagen no encontrada: ${imagePath}`);
      }

      console.log(`[Instagram Publish] Publicando imagen local: ${metadata.titulo}`);
      
      const fileName = path.basename(imagePath);
      const publicImageUrl = this.getSignedMediaUrl(fileName);
      
      console.log(`[Instagram Publish] URL pública: ${publicImageUrl}`);

      const containerUrl = `${this.baseUrl}/${this.igUserId}/media`;
      
      const params = new URLSearchParams();
      params.append('image_url', publicImageUrl);
      params.append('caption', this.buildCaption(metadata));
      params.append('access_token', this.accessToken);

      console.log('[Instagram Publish] Subiendo imagen...');
      const containerResponse = await axios.post(containerUrl, params.toString(), {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        timeout: 60000,
      });

      const creationId = containerResponse.data.id;
      console.log(`[Instagram Publish] Imagen subida, ID: ${creationId}`);

      const publishUrl = `${this.baseUrl}/${this.igUserId}/media_publish`;
      const publishResponse = await axios.post(publishUrl, {
        creation_id: creationId,
        access_token: this.accessToken,
      });

      console.log(`[Instagram Publish] ✅ Imagen publicada! ID: ${publishResponse.data.id}`);
      return {
        success: true,
        postId: publishResponse.data.id,
        mediaId: creationId,
        metadata,
      };

    } catch (error) {
      console.error('[Instagram Publish Error]', error.response?.data || error.message);
      throw new Error(`Error publicando imagen: ${error.response?.data?.error?.message || error.message}`);
    }
  }

  /**
   * 🎬 PUBLICAR VIDEO LOCAL
   */
  async publishVideo(metadata, videoPath) {
    try {
      if (!fs.existsSync(videoPath)) {
        throw new Error(`Video no encontrado: ${videoPath}`);
      }

      console.log(`[Instagram Publish] Publicando video local: ${metadata.titulo}`);

      const containerUrl = `${this.baseUrl}/${this.igUserId}/media`;
      
      const params = new URLSearchParams();
      params.append('media_type', 'REELS');
      const fileName = path.basename(videoPath);
      const publicVideoUrl = this.getSignedMediaUrl(fileName);
      params.append('video_url', publicVideoUrl);
      params.append('caption', this.buildCaption(metadata));
      params.append('share_to_feed', 'true');
      params.append('access_token', this.accessToken);

      // Los parámetros opcionales se agregan al mismo formulario URL-encoded.
      if (metadata.cover_url) {
        params.append('cover_url', metadata.cover_url);
      } else if (metadata.thumb_offset !== undefined && metadata.thumb_offset !== null && metadata.thumb_offset !== '') {
        params.append('thumb_offset', String(metadata.thumb_offset));
      }

      console.log('[Instagram Publish] Subiendo Reel...');
      const containerResponse = await axios.post(containerUrl, params.toString(), {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        timeout: 120000,
      });

      const creationId = containerResponse.data.id;
      console.log(`[Instagram Publish] Reel subido, ID: ${creationId}`);

      await this.waitForProcessing(creationId);

      const publishUrl = `${this.baseUrl}/${this.igUserId}/media_publish`;
      const publishResponse = await axios.post(publishUrl, {
        creation_id: creationId,
        access_token: this.accessToken,
      });

      console.log(`[Instagram Publish] ✅ Reel publicado! ID: ${publishResponse.data.id}`);
      return {
        success: true,
        postId: publishResponse.data.id,
        mediaId: creationId,
        metadata,
      };

    } catch (error) {
      console.error('[Instagram Publish Error]', error.response?.data || error.message);
      throw new Error(`Error publicando video: ${error.response?.data?.error?.message || error.message}`);
    }
  }

  /**
   * 📝 PUBLICAR TEXTO (genera imagen automáticamente)
   */
  async publishText(metadata) {
    try {
      console.log(`[Instagram Publish] Generando imagen para texto: ${metadata.titulo}`);
      
      const tempImagePath = path.join(this.vaultPath, 'videos', `temp_${Date.now()}.jpg`);
      
      const text = metadata.descripcion || metadata.titulo || 'Publicación';
      const drawtext = `drawtext=text='${escapeDrawtext(text)}':fontcolor=white:fontsize=60:x=(w-text_w)/2:y=(h-text_h)/2`;
      const baseArgs = ['-f', 'lavfi', '-i', 'color=c=navy:size=1080x1080:duration=1'];

      try {
        // execFileSync no invoca un shell: el texto del usuario no puede inyectar comandos.
        execFileSync('ffmpeg', [...baseArgs, '-vf', drawtext, '-frames:v', '1', '-c:v', 'mjpeg', '-q:v', '2', tempImagePath], { stdio: 'ignore' });
      } catch (renderError) {
        // Fallback seguro: generar un fondo sin texto si FFmpeg no acepta el filtro.
        execFileSync('ffmpeg', [...baseArgs, '-frames:v', '1', '-c:v', 'mjpeg', '-q:v', '2', tempImagePath], { stdio: 'ignore' });
      }
      
      const result = await this.publishImage(metadata, tempImagePath);
      
      try {
        fs.unlinkSync(tempImagePath);
      } catch (e) {}
      
      return result;

    } catch (error) {
      console.error('[Instagram Publish Error]', error.message);
      throw new Error(`Error publicando texto: ${error.message}`);
    }
  }

  /**
   * ESPERAR PROCESAMIENTO
   */
  async waitForProcessing(mediaId, maxAttempts = 30) {
    const statusUrl = `${this.baseUrl}/${mediaId}`;
    
    for (let i = 0; i < maxAttempts; i++) {
      try {
        const response = await axios.get(statusUrl, {
          params: {
            fields: 'status_code,status',
            access_token: this.accessToken,
          },
        });

        const status = response.data.status_code;
        console.log(`[Instagram Publish] Estado: ${status}`);

        if (status === 'FINISHED') {
          return true;
        } else if (status === 'ERROR') {
          const errorMsg = response.data.status || 'Error procesando el medio';
          throw new Error(`Error procesando: ${errorMsg}`);
        }

        await new Promise(resolve => setTimeout(resolve, 5000));
      } catch (error) {
        console.error('[Instagram Publish] Error verificando estado:', error.message);
        throw error;
      }
    }

    throw new Error('Timeout esperando procesamiento');
  }

  /**
   * CONSTRUIR CAPTION
   */
  buildCaption(metadata) {
    let caption = metadata.descripcion || metadata.titulo || '';
    
    if (metadata.hashtags && metadata.hashtags.length > 0) {
      const hashtags = Array.isArray(metadata.hashtags) 
        ? metadata.hashtags 
        : metadata.hashtags.split(',').map(h => h.trim());
      caption += '\n\n' + hashtags.join(' ');
    }

    if (metadata.llamada_accion) {
      caption += `\n\n${metadata.llamada_accion}`;
    }

    return caption.slice(0, 2200);
  }

  /**
   * MARCAR COMO PUBLICADO
   */
  async markAsPublished(filePath, postId, mediaId) {
    const fileName = path.basename(filePath);
    const publicadosPath = path.join(path.dirname(filePath), '..', 'Publicados');
    const newPath = path.join(publicadosPath, fileName);
    fs.mkdirSync(publicadosPath, { recursive: true });

    let sourcePath = filePath;
    if (!fs.existsSync(sourcePath)) {
      if (!fs.existsSync(newPath)) {
        throw new Error(`No se encontró el archivo para registrar la publicación: ${filePath}`);
      }
      sourcePath = newPath;
    }

    const content = fs.readFileSync(sourcePath, 'utf-8');
    const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---/);
    if (!frontmatterMatch) {
      throw new Error('No se pudo registrar la publicación: el archivo no contiene frontmatter válido.');
    }

    const values = {
      publicado: 'true',
      instagram_post_id: JSON.stringify(String(postId)),
      instagram_media_id: JSON.stringify(String(mediaId)),
      fecha_publicacion_real: JSON.stringify(new Date().toISOString())
    };
    let frontmatter = frontmatterMatch[1];

    for (const [key, value] of Object.entries(values)) {
      const expression = new RegExp(`^${key}\\s*:.*$`, 'm');
      if (expression.test(frontmatter)) {
        frontmatter = frontmatter.replace(expression, `${key}: ${value}`);
      } else {
        frontmatter += `\n${key}: ${value}`;
      }
    }

    const updated = content.replace(
      /^---\n[\s\S]*?\n---/,
      `---\n${frontmatter}\n---`
    );

    if (sourcePath === newPath) {
      const existingMetadata = this.extractMetadata(content);
      if (existingMetadata?.instagram_post_id &&
          String(existingMetadata.instagram_post_id) !== String(postId)) {
        throw new Error(`El archivo ya está asociado a otra publicación de Instagram: ${newPath}`);
      }
    } else if (fs.existsSync(newPath)) {
      const existingContent = fs.readFileSync(newPath, 'utf-8');
      const existingMetadata = this.extractMetadata(existingContent);
      if (String(existingMetadata?.instagram_post_id || '') !== String(postId)) {
        throw new Error(`Ya existe otro archivo con el mismo nombre en Publicados: ${newPath}`);
      }
    }

    const tempPath = `${sourcePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
    fs.writeFileSync(tempPath, updated, 'utf-8');
    fs.renameSync(tempPath, sourcePath);

    if (sourcePath === filePath) {
      if (fs.existsSync(newPath)) {
        const existing = fs.readFileSync(newPath, 'utf-8');
        const existingMetadata = this.extractMetadata(existing);
        if (String(existingMetadata?.instagram_post_id || '') !== String(postId)) {
          throw new Error(`Ya existe otro archivo con el mismo nombre en Publicados: ${newPath}`);
        }
        fs.unlinkSync(filePath);
      } else {
        fs.renameSync(filePath, newPath);
      }
    }

    console.log(`[Instagram Publish] Archivo registrado en: ${newPath}`);

    try {
      await this.actualizarVideoIdEnRespuestas(this.extractTitleFromContent(updated), postId);
    } catch (error) {
      console.warn('[Instagram Publish] No se pudieron actualizar las respuestas personalizadas:', error.message);
    }

    return newPath;
  }

  /**
 * EXTRAER TÍTULO DEL CONTENIDO (función auxiliar)
 */
extractTitleFromContent(content) {
  const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---/);
  if (frontmatterMatch) {
    const frontmatter = frontmatterMatch[1];
    const tituloMatch = frontmatter.match(/titulo:\s*["']?(.*?)["']?\n/);
    if (tituloMatch) {
      return tituloMatch[1].trim();
    }
  }
  return null;
}

  /**
 * ACTUALIZAR VIDEO_ID EN EL ARCHIVO DE RESPUESTAS
 */
async actualizarVideoIdEnRespuestas(titulo, postId) {
  try {
    const respuestasPath = path.join(this.vaultPath, 'Instagram_Content', 'Respuestas_Personalizadas');
    
    if (!fs.existsSync(respuestasPath)) {
      console.log('[Respuestas] ⚠️ Carpeta de respuestas no encontrada');
      return;
    }

    const files = fs.readdirSync(respuestasPath);
    console.log(`[Respuestas] 🔍 Buscando archivo de respuestas para: "${titulo}"`);
    
    for (const file of files) {
      if (!file.endsWith('.md')) continue;
      
      const filePath = path.join(respuestasPath, file);
      const content = fs.readFileSync(filePath, 'utf-8');
      
      // Buscar video_titulo en el frontmatter
      const tituloMatch = content.match(/video_titulo:\s*["']?(.*?)["']?\n/);
      if (!tituloMatch) continue;
      
      const tituloArchivo = tituloMatch[1].trim();
      
      // Si el título coincide (aproximadamente)
      if (tituloArchivo.toLowerCase().includes(titulo.toLowerCase()) || 
          titulo.toLowerCase().includes(tituloArchivo.toLowerCase())) {
        
        console.log(`[Respuestas] ✅ Encontrado archivo de respuestas: ${file}`);
        
        // Actualizar el video_id en el frontmatter
        let newContent = content;
        
        // Reemplazar video_id existente o agregarlo
        if (content.includes('video_id:')) {
          newContent = newContent.replace(
            /video_id:\s*["']?.*["']?\n/,
            `video_id: "${postId}"\n`
          );
        } else {
          // Si no tiene video_id, agregarlo después del título
          newContent = newContent.replace(
            /(video_titulo:.*?\n)/,
            `$1video_id: "${postId}"\n`
          );
        }
        
        fs.writeFileSync(filePath, newContent, 'utf-8');
        console.log(`[Respuestas] ✅ video_id actualizado a "${postId}" en ${file}`);
        return;
      }
    }
    
    console.log('[Respuestas] ⚠️ No se encontró archivo de respuestas para este video');
  } catch (error) {
    console.error('[Respuestas] ❌ Error:', error.message);
  }
}
}

export default InstagramPublishService;