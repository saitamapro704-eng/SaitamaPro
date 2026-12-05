import { ZenCommand } from '../../lib/core/factory.js';
import { ZenConfig } from '../../zen.config.js';
import axios from 'axios';
import fs from 'fs';
import path from 'path';
import { rm } from 'fs/promises';
import { pipeline } from 'stream/promises';
import ytSearch from 'yt-search';

const FAA_API = 'https://api-faa.my.id/faa/ytmp3';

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
  return (name || 'audio')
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
    title: item.title || 'YouTube Audio',
    duration: item.duration?.timestamp || item.timestamp || 'No disponible',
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
          title: metadata.title || 'YouTube Audio',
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
      console.warn('[YTMP3] Samu info:', error.message);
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
    title: first.title || 'YouTube Audio',
    duration: first.duration || 'No disponible',
    thumbnail:
      first.thumbnail ||
      `https://i.ytimg.com/vi/${first.id}/hqdefault.jpg`,
    channel: first.uploader || 'YouTube'
  };
}

async function searchAudio(query) {
  try {
    return await searchViaYtSearch(query);
  } catch (error) {
    console.warn('[YTMP3] yt-search:', error.message);
    return searchViaSamu(query);
  }
}

// Nueva descarga mediante Faa.
async function getFaaMp3(videoId) {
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

  if (!data?.status || !result?.mp3) {
    throw new Error(
      data?.message || 'Faa no devolvió un enlace MP3 válido'
    );
  }

  return {
    url: result.mp3,
    title: result.title || 'YouTube Audio',
    thumbnail: result.thumbnail || '',
    duration: result.duration || 'No disponible',
    source: 'faa'
  };
}

async function streamToFile(url, outputPath) {
  const response = await axios({
    url,
    method: 'GET',
    responseType: 'stream',
    timeout: 120000,
    headers: {
      'User-Agent': DL_UA
    }
  });

  await pipeline(
    response.data,
    fs.createWriteStream(outputPath)
  );

  if (
    !fs.existsSync(outputPath) ||
    fs.statSync(outputPath).size < 1000
  ) {
    throw new Error('El archivo MP3 está vacío o incompleto');
  }
}

async function downloadYoutube(videoId, outputPath) {
  const result = await getFaaMp3(videoId);

  await streamToFile(result.url, outputPath);

  return {
    title: result.title,
    thumbnail: result.thumbnail,
    duration: result.duration,
    source: result.source
  };
}

export default new ZenCommand('ytmp3')
  .addAlias('yta', 'ytaudio', 'ytmp3dl')
  .setCooldown(10)
  .setCategory('Descargas')
  .requireRegistration()
  .setUsage('<link|texto>')
  .onExecute(async (ctx) => {
    const command = ctx.commandName.toLowerCase();
    const prefix = ZenConfig.prefix;

    // Descarga directa: ytmp3dl norm ID o ytmp3dl doc ID.
    if (command === 'ytmp3dl') {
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
          `> Usa: ${prefix}ytmp3dl norm <id>\n` +
          `> O: ${prefix}ytmp3dl doc <id>`
        );
      }

      videoId = extractVideoId(videoId);

      if (!videoId) {
        await ctx.react('⚠️');
        return ctx.reply('『 ⚠️ 』 El enlace o ID de YouTube no es válido.');
      }

      await ctx.react('⏳');

      const tmpDir = path.resolve('./tmp');
      fs.mkdirSync(tmpDir, { recursive: true });

      const outputPath = path.join(
        tmpDir,
        `ytmp3_${Date.now()}_${Math.random()
          .toString(36)
          .slice(2)}.mp3`
      );

      try {
        console.log(`[YTMP3] Descarga directa: ${videoId}`);

        const dl = await downloadYoutube(videoId, outputPath);

        let title = dl.title;

        if (!title || title === 'YouTube Audio') {
          try {
            const info = await searchAudio(videoId);
            title = info.title;
          } catch {}
        }

        const safeName = `${sanitizeFilename(title)}.mp3`;

        if (type === 'doc') {
          await ctx.sock.sendMessage(
            ctx.chat,
            {
              document: { url: outputPath },
              mimetype: 'audio/mpeg',
              fileName: safeName,
              caption: `🎧 *${title}*`
            },
            { quoted: ctx.rawMsg }
          );
        } else {
          await ctx.sock.sendMessage(
            ctx.chat,
            {
              audio: { url: outputPath },
              mimetype: 'audio/mpeg',
              ptt: false
            },
            { quoted: ctx.rawMsg }
          );
        }

        await ctx.react('✅');

        console.log('[YTMP3] Descarga completada mediante Faa');

      } catch (error) {
        console.error('[YTMP3] Error:', error);

        await ctx.react('❌');

        return ctx.reply(
          `『 ❌ 』 *ERROR DE DESCARGA*\n\n` +
          `> No pude descargar el audio.\n` +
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
      await ctx.react('🎧');

      return ctx.reply(
        `『 🎧 』 *YOUTUBE MP3*\n\n` +
        `✦ *Uso:* ${prefix}ytmp3 <link|texto>\n` +
        `> Ejemplo: ${prefix}ytmp3 sia snowman`
      );
    }

    await ctx.react('🔍');

    let videoInfo;

    try {
      videoInfo = await searchAudio(query);

    } catch (error) {
      console.error('[YTMP3] Error de búsqueda:', error);

      await ctx.react('❌');

      return ctx.reply(
        `『 ⚠️ 』 *SIN RESULTADOS*\n\n` +
        `> No encontré resultados.\n` +
        `> Prueba con otras palabras.`
      );
    }

    const buttons = [{
      type: 'single_select',
      title: 'Elegir formato',
      sections: [{
        title: 'Formatos de audio',
        rows: [
          {
            header: '',
            title: 'Audio (MP3)',
            description: 'Reproductor de audio estándar',
            id: `${prefix}ytmp3dl norm ${videoInfo.id}`
          },
          {
            header: '',
            title: 'Audio (Documento)',
            description: 'Archivo MP3 descargable',
            id: `${prefix}ytmp3dl doc ${videoInfo.id}`
          }
        ]
      }]
    }];

    await ctx.sock.sendButtons(ctx.chat, {
      text:
        `╔━᳀『 🎧 *YOUTUBE MP3* 』═᳀\n\n` +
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
