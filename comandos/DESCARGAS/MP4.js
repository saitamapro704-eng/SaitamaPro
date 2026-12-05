import { ZenCommand } from '../../lib/core/factory.js';
import { ZenConfig } from '../../zen.config.js';
import axios from 'axios';
import fs from 'fs';
import path from 'path';
import { rm } from 'fs/promises';
import { pipeline } from 'stream/promises';

const API_URL = 'https://api-faa.my.id/faa/ytplayvid';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

const MAX_VIDEO_SIZE = 150 * 1024 * 1024;

// ============================================
// BUSCAR VIDEO
// ============================================

async function searchVideo(query) {
  const { data } = await axios.get(API_URL, {
    params: { q: query },
    timeout: 60000,
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/json'
    }
  });

  if (!data?.status || !data?.result?.download_url) {
    throw new Error(
      data?.message || 'No se encontraron resultados de video'
    );
  }

  const result = data.result;

  return {
    title: result.searched_title || 'Video de YouTube',
    url: result.searched_url || '',
    download: result.download_url,
    thumbnail: result.thumbnail || '',
    format: result.format || 'mp4',
    channel: result.channel || result.author || 'No disponible',
    duration: result.duration || 'No disponible',
    views: result.views || 'No disponible'
  };
}

// ============================================
// OBTENER ID DE YOUTUBE
// ============================================

function getVideoId(url) {
  if (!url) return null;

  try {
    const parsed = new URL(url);

    if (parsed.hostname.includes('youtu.be')) {
      return parsed.pathname.split('/').filter(Boolean)[0] || null;
    }

    return parsed.searchParams.get('v') ||
      parsed.pathname.match(/\/(?:shorts|embed)\/([^/?]+)/)?.[1] ||
      null;
  } catch {
    return null;
  }
}

// ============================================
// OBTENER MINIATURA
// ============================================

async function getThumbnail(video) {
  const videoId = getVideoId(video.url);

  const candidates = [
    video.thumbnail,
    videoId
      ? `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`
      : null,
    videoId
      ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
      : null
  ].filter(Boolean);

  for (const url of candidates) {
    try {
      const response = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 15000,
        maxContentLength: 8 * 1024 * 1024,
        headers: {
          'User-Agent': USER_AGENT
        }
      });

      if (
        (response.headers['content-type'] || '').startsWith('image/')
      ) {
        return Buffer.from(response.data);
      }
    } catch {
      // Intentar la siguiente miniatura.
    }
  }

  return null;
}

// ============================================
// DESCARGAR VIDEO
// ============================================

async function downloadVideo(url, outputPath) {
  const parsed = new URL(url);

  if (parsed.protocol !== 'https:') {
    throw new Error('El enlace de descarga no es válido');
  }

  const response = await axios({
    url,
    method: 'GET',
    responseType: 'stream',
    timeout: 180000,
    maxRedirects: 10,
    maxContentLength: Infinity,
    headers: {
      'User-Agent': USER_AGENT
    }
  });

  const contentType = response.headers['content-type'] || '';

  if (
    contentType.includes('application/json') ||
    contentType.includes('text/html')
  ) {
    response.data.destroy();
    throw new Error('La API no entregó un archivo de video');
  }

  const contentLength = Number(
    response.headers['content-length'] || 0
  );

  if (contentLength > MAX_VIDEO_SIZE) {
    response.data.destroy();
    throw new Error('El video supera el límite de 150 MB');
  }

  let total = 0;

  const limiter = new (await import('stream')).Transform({
    transform(chunk, encoding, callback) {
      total += chunk.length;

      if (total > MAX_VIDEO_SIZE) {
        callback(new Error('El video supera el límite de 150 MB'));
        return;
      }

      callback(null, chunk);
    }
  });

  await pipeline(
    response.data,
    limiter,
    fs.createWriteStream(outputPath)
  );

  if (
    !fs.existsSync(outputPath) ||
    fs.statSync(outputPath).size < 1000
  ) {
    throw new Error('El video está vacío o incompleto');
  }
}

// ============================================
// INFORMACIÓN DEL VIDEO
// ============================================

function createCaption(video) {
  return (
    `╔━᳀『 🎬 *YOUTUBE MP4* 』═᳀\n\n` +
    `⌬ *Título:* ${video.title}\n` +
    `⌬ *Canal:* ${video.channel}\n` +
    `⌬ *Duración:* ${video.duration}\n` +
    `⌬ *Vistas:* ${video.views}\n` +
    `⌬ *Formato:* MP4\n\n` +
    `> 🎥 Preparando tu video...\n\n` +
    `╚═━═━═━═━═━═━═━═᳀\n\n` +
    `_${ZenConfig.botName}_`
  );
}

// ============================================
// COMANDO PRINCIPAL
// ============================================

export default new ZenCommand('mp4dl')
  .addAlias(
    'mp4',
    'video',
    'videodl',
    'descargarvideo',
    'descargarmp4'
  )
  .setCooldown(10)
  .setCategory('Descargas')
  .requireRegistration()
  .setUsage('<texto|link>')
  .onExecute(async (ctx) => {
    const user = await ctx.getUser();
    const query = ctx.args.join(' ').trim();
    const prefix = ZenConfig.prefix;

    if (!query) {
      await ctx.react('🎬');

      return ctx.reply(
        `╔━᳀『 🎬 *MP4* 』═᳀\n\n` +
        `⌬ *Uso:* ${prefix}mp4dl <texto|link>\n` +
        `> Ejemplo: ${prefix}mp4dl Ozuna\n\n` +
        `╚═━═━═━═━═━═━═━═᳀`
      );
    }

    await ctx.react('🔍');

    const tmpDir = path.resolve('./tmp');
    fs.mkdirSync(tmpDir, { recursive: true });

    const outputPath = path.join(
      tmpDir,
      `saitama_mp4_${Date.now()}_${Math.random().toString(36).slice(2)}.mp4`
    );

    try {
      console.log(`[MP4] Buscando: ${query}`);

      // 1. Buscar video.
      const video = await searchVideo(query);

      console.log(`[MP4] Resultado: ${video.title}`);

      // 2. Obtener miniatura.
      const thumbnail = await getThumbnail(video);

      // 3. Enviar información y miniatura.
      const caption = createCaption(video);

      if (thumbnail) {
        await ctx.sock.sendMessage(
          ctx.chat,
          {
            image: thumbnail,
            caption
          },
          { quoted: ctx.rawMsg }
        );
      } else {
        await ctx.reply(caption);
      }

      // 4. Descargar MP4.
      await ctx.react('⏳');

      console.log('[MP4] Descargando video...');

      await downloadVideo(video.download, outputPath);

      console.log('[MP4] Video descargado correctamente');

      // 5. Enviar video directamente.
      await ctx.sock.sendMessage(
        ctx.chat,
        {
          video: { url: outputPath },
          mimetype: 'video/mp4',
          fileName: `${video.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 100)}.mp4`,
          caption:
            `🎬 *${video.title}*\n\n` +
            `📁 Formato: MP4\n\n` +
            `_${ZenConfig.botName}_`
        },
        { quoted: ctx.rawMsg }
      );

      // 6. Guardar usuario.
      await user.save();

      await ctx.react('✅');

      console.log('[MP4] Proceso completado');

    } catch (error) {
      console.error(
        '[MP4] Error:',
        error.response?.data || error.message || error
      );

      await ctx.react('❌');

      await ctx.reply(
        `╔━᳀『 ❌ *ERROR MP4* 』═᳀\n\n` +
        `> No pude completar la descarga.\n` +
        `> ${error.message || 'Inténtalo nuevamente más tarde.'}\n\n` +
        `╚═━═━═━═━═━═━═━═᳀`
      );

    } finally {
      await rm(outputPath, { force: true }).catch(() => {});
    }
  });
