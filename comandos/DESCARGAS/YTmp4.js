import { ZenCommand } from '../../lib/core/factory.js';
import { ZenConfig } from '../../zen.config.js';
import axios from 'axios';
import fs from 'fs';
import path from 'path';
import { rm } from 'fs/promises';
import { pipeline } from 'stream/promises';
import ytSearch from 'yt-search';

const FAA_API = 'https://api-faa.my.id/faa/ytmp4';

const DL_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

function extractVideoId(input) {
  if (!input) return null;

  const match = input.match(
    /(?:youtu.be\/|youtube.com\/(?:watch\?v=|embed\/|v\/|shorts\/))([a-zA-Z0-9_-]{11})/i
  );

  if (match) return match[1];

  if (/^[a-zA-Z0-9_-]{11}$/.test(input.trim())) {
    return input.trim();
  }

  return null;
}

function sanitizeFilename(name) {
  return (name || 'video')
    .replace(/[\/:*?"<>|]/g, '')
    .slice(0, 60)
    .trim();
}

async function searchViaYtSearch(query) {
  const vidId = extractVideoId(query);

  const result = vidId
    ? await ytSearch({ videoId: vidId })
    : await ytSearch(query);

  const item = vidId ? result : result?.videos?.[0];
  const id = item?.videoId || vidId;

  if (!item || !id) {
    throw new Error('sin_resultados');
  }

  return {
    id,
    title: item.title || 'YouTube Video',
    duration:
      item.duration?.timestamp ||
      item.timestamp ||
      'No disponible',
    thumbnail:
      item.thumbnail ||
      `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    channel:
      typeof item.author === 'string'
        ? item.author
        : item.author?.name || 'YouTube'
  };
}

async function searchViaSamu(query) {
  const vidId = extractVideoId(query);
  const targetUrl = vidId ? `https://youtu.be/${vidId}` : null;

  if (targetUrl) {
    try {
      const { data } = await axios.get(
        'https://api.samu330.com/yt/info',
        {
          params: { url: targetUrl },
          timeout: 15000
        }
      );

      if (data?.success && data?.metadata) {
        const metadata = data.metadata;

        return {
          id: vidId,
          title: metadata.title || 'YouTube Video',
          duration:
            metadata.duration ||
            (metadata.duration_seconds
              ? `${Math.floor(metadata.duration_seconds / 60)}:${String(
                  metadata.duration_seconds % 60
                ).padStart(2, '0')}`
              : 'No disponible'),
          thumbnail:
            metadata.thumbnail ||
            `https://i.ytimg.com/vi/${vidId}/hqdefault.jpg`,
          channel: metadata.channel || 'YouTube'
        };
      }
    } catch (error) {
      console.warn('[YTMP4] Samu info:', error.message);
    }
  }

  const { data } = await axios.get(
    'https://api.samu330.com/yt/search',
    {
      params: { q: query },
      timeout: 15000
    }
  );

  const first = data?.results?.[0];

  if (!first?.id) {
    throw new Error('sin_resultados');
  }

  return {
    id: first.id,
    title: first.title || 'YouTube Video',
    duration: first.duration || 'No disponible',
    thumbnail:
      first.thumbnail ||
      `https://i.ytimg.com/vi/${first.id}/hqdefault.jpg`,
    channel: first.uploader || 'YouTube'
  };
}

async function searchVideo(query) {
  try {
    return await searchViaYtSearch(query);
  } catch (error) {
    console.warn('[YTMP4] yt-search:', error.message);
    return searchViaSamu(query);
  }
}

// Nueva descarga mediante Faa.
async function getFaaMp4(videoId) {
  const videoUrl = `https://youtu.be/${videoId}`;

  const { data } = await axios.get(FAA_API, {
    params: {
      url: videoUrl
    },
    timeout: 60000,
    headers: {
      'User-Agent': DL_UA
    }
  });

  const result = data?.result;

  if (
    !data?.status ||
    !result?.download_url ||
    result?.format?.toLowerCase() !== 'mp4'
  ) {
    throw new Error(
      data?.message || 'Faa no devolvió un enlace MP4 válido'
    );
  }

  return {
    url: result.download_url,
    format: result.format
  };
}

async function streamToFile(url, outputPath) {
  const response = await axios({
    url,
    method: 'GET',
    responseType: 'stream',
    timeout: 180000,
    headers: {
      'User-Agent': DL_UA
    },
    maxRedirects: 5
  });

  await pipeline(
    response.data,
    fs.createWriteStream(outputPath)
  );

  if (
    !fs.existsSync(outputPath) ||
    fs.statSync(outputPath).size < 1000
  ) {
    throw new Error('El archivo MP4 está vacío o incompleto');
  }
}

async function downloadYoutube(videoId, outputPath) {
  const result = await getFaaMp4(videoId);

  await streamToFile(result.url, outputPath);

  return {
    source: 'faa',
    format: result.format
  };
}

export default new ZenCommand('ytmp4')
  .addAlias('ytv', 'ytvideo', 'ytmp4dl')
  .setCooldown(10)
  .setCategory('Descargas')
  .requireRegistration()
  .setUsage('<link|texto>')
  .onExecute(async (ctx) => {
    const command = ctx.commandName.toLowerCase();
    const prefix = ZenConfig.prefix;

    // Descarga directa: ytmp4dl norm ID o ytmp4dl doc ID.
    if (command === 'ytmp4dl') {
      let type = ctx.args[0];
      let videoId = ctx.args[1];

      if (!videoId && type) {
        videoId = type;
        type = 'norm';
      }

      if (!videoId) {
        await ctx.react('⚠️');

        return ctx.reply(
          `『 ⚠️ 』 *FORMATO INVÁLIDO*\n\n` +
          `> Usa: ${prefix}ytmp4dl norm <id>\n` +
          `> O: ${prefix}ytmp4dl doc <id>`
        );
      }

      videoId = extractVideoId(videoId);

      if (!videoId) {
        await ctx.react('⚠️');

        return ctx.reply(
          '『 ⚠️ 』 El enlace o ID de YouTube no es válido.'
        );
      }

      await ctx.react('⏳');

      const tmpDir = path.resolve('./tmp');
      fs.mkdirSync(tmpDir, { recursive: true });

      const outputPath = path.join(
        tmpDir,
        `ytmp4_${Date.now()}_${Math.random()
          .toString(36)
          .slice(2)}.mp4`
      );

      try {
        console.log(`[YTMP4] Descargando: ${videoId}`);

        await downloadYoutube(videoId, outputPath);

        let dlTitle = 'YouTube Video';

        try {
          const info = await searchVideo(videoId);
          dlTitle = info.title || dlTitle;
        } catch (error) {
          console.warn('[YTMP4] No se pudo recuperar el título:', error.message);
        }

        const safeName = `${sanitizeFilename(dlTitle)}.mp4`;

        if (type === 'doc') {
          await ctx.sock.sendMessage(
            ctx.chat,
            {
              document: { url: outputPath },
              mimetype: 'video/mp4',
              fileName: safeName,
              caption: `🎬 *${dlTitle}*`
            },
            { quoted: ctx.rawMsg }
          );
        } else {
          await ctx.sock.sendMessage(
            ctx.chat,
            {
              video: { url: outputPath },
              mimetype: 'video/mp4',
              caption: `🎬 *${dlTitle}*`
            },
            { quoted: ctx.rawMsg }
          );
        }

        await ctx.react('✅');

        console.log('[YTMP4] Descarga completada mediante Faa');

      } catch (error) {
        console.error('[YTMP4] Error:', error);

        await ctx.react('❌');

        return ctx.reply(
          `『 ❌ 』 *ERROR DE DESCARGA*\n\n` +
          `> No pude descargar el video.\n` +
          `> Inténtalo nuevamente más tarde.`
        );

      } finally {
        await rm(outputPath, { force: true }).catch(() => {});
      }

      return;
    }

    // Búsqueda normal.
    const query = ctx.args.join(' ').trim();

    if (!query) {
      await ctx.react('🎬');

      return ctx.reply(
        `『 🎬 』 *YOUTUBE MP4*\n\n` +
        `✦ *Uso:* ${prefix}ytmp4 <link|texto>\n` +
        `> Ejemplo: ${prefix}ytmp4 https://youtu.be/xxx`
      );
    }

    await ctx.react('🔍');

    let videoInfo;

    try {
      videoInfo = await searchVideo(query);

    } catch (error) {
      console.error('[YTMP4] Error de búsqueda:', error);

      await ctx.react('❌');

      return ctx.reply(
        `『 ⚠️ 』 *SIN RESULTADOS*\n\n` +
        `> No encontré resultados.\n` +
        `> Prueba con otro título.`
      );
    }

    const buttons = [{
      type: 'single_select',
      title: 'Elegir formato',
      sections: [{
        title: 'Formatos de video',
        rows: [
          {
            header: '',
            title: 'Video (MP4)',
            description: 'Reproductor de video estándar',
            id: `${prefix}ytmp4dl norm ${videoInfo.id}`
          },
          {
            header: '',
            title: 'Video (Documento)',
            description: 'Archivo MP4 descargable',
            id: `${prefix}ytmp4dl doc ${videoInfo.id}`
          }
        ]
      }]
    }];

    await ctx.sock.sendButtons(ctx.chat, {
      text:
        `╔━᳀『 🎬 *YOUTUBE MP4* 』═᳀\n\n` +
        `⌬ *Título:* ${videoInfo.title}\n` +
        `⌬ *Canal:* ${videoInfo.channel}\n` +
        `⌬ *Duración:* ${videoInfo.duration}\n\n` +
        `> Selecciona el formato para descargar.\n\n` +
        `╚═━═━═━═━═━═━═━═᳀`,
      footer: ZenConfig.botName,
      image: videoInfo.thumbnail,
      buttons
    });
  });
