import { ZenCommand } from '../../lib/core/factory.js';
import { ZenConfig } from '../../zen.config.js';
import axios from 'axios';
import ytSearch from 'yt-search';

const SAMU_API = 'https://api.samu330.com';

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

async function searchViaYtSearch(query) {
  const videoId = extractVideoId(query);

  const result = videoId
    ? await ytSearch({ videoId })
    : await ytSearch(query);

  const item = videoId ? result : result?.videos?.[0];
  const id = item?.videoId || videoId;

  if (!item || !id) {
    throw new Error('sin_resultados');
  }

  return {
    id,
    title: item.title || 'YouTube Media',
    duration: item.duration?.timestamp || item.timestamp || '-',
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
  const videoId = extractVideoId(query);
  const targetUrl = videoId
    ? `https://youtu.be/${videoId}`
    : null;

  if (targetUrl) {
    try {
      const { data } = await axios.get(
        `${SAMU_API}/yt/info`,
        {
          params: { url: targetUrl },
          timeout: 15000
        }
      );

      if (data?.success && data?.metadata) {
        const metadata = data.metadata;

        return {
          id: videoId,
          title: metadata.title || 'YouTube Media',
          duration:
            metadata.duration ||
            (metadata.duration_seconds
              ? `${Math.floor(metadata.duration_seconds / 60)}:${String(
                  metadata.duration_seconds % 60
                ).padStart(2, '0')}`
              : '-'),
          thumbnail:
            metadata.thumbnail ||
            `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          channel: metadata.channel || 'YouTube'
        };
      }
    } catch (error) {
      console.warn('[PLAY] Samu info:', error.message);
    }
  }

  const { data } = await axios.get(
    `${SAMU_API}/yt/search`,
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
    title: first.title || 'YouTube Media',
    duration: first.duration || '-',
    thumbnail:
      first.thumbnail ||
      `https://i.ytimg.com/vi/${first.id}/hqdefault.jpg`,
    channel: first.uploader || 'YouTube'
  };
}

async function searchMedia(query) {
  try {
    return await searchViaYtSearch(query);
  } catch (error) {
    console.warn('[PLAY] yt-search:', error.message);
    return searchViaSamu(query);
  }
}

export default new ZenCommand('play')
  .addAlias('playvid', 'play2')
  .setCooldown(10)
  .setCategory('Descargas')
  .requireRegistration()
  .setUsage('<texto|link>')
  .onExecute(async (ctx) => {
    const query = ctx.args.join(' ').trim();
    const prefix = ZenConfig.prefix;

    if (!query) {
      await ctx.react('▶️');

      return ctx.reply(
        `『 ▶️ 』 *YOUTUBE PLAY*\n\n` +
        `✦ *Uso:* ${prefix}${ctx.commandName} <texto|link>\n` +
        `> _Ejemplo: ${prefix}${ctx.commandName} sia snowman_`
      );
    }

    await ctx.react('🔍');

    let videoInfo;

    try {
      videoInfo = await searchMedia(query);
    } catch (error) {
      console.error('[PLAY] Error de búsqueda:', error);

      await ctx.react('❌');

      return ctx.reply(
        `『 ⚠️ 』 *SIN RESULTADOS*\n\n` +
        `> No encontré nada en YouTube.\n` +
        `> Prueba con otro título.`
      );
    }

    const videoId = videoInfo.id;

    // Los botones llaman directamente a los comandos
    // de descarga que ya existen en YTmp3.js y YTmp4.js.
    const buttons = [
      {
        type: 'quick_reply',
        text: '🎵 AUDIO',
        id: `${prefix}ytmp3dl norm ${videoId}`
      },
      {
        type: 'quick_reply',
        text: '🎬 VIDEO',
        id: `${prefix}ytmp4dl norm ${videoId}`
      }
    ];

    await ctx.sock.sendButtons(ctx.chat, {
      text:
        `╔━᳀『 ▶️ *YOUTUBE PLAY* 』═᳀\n\n` +
        `⌬ *Título:* ${videoInfo.title}\n` +
        `⌬ *Canal:* ${videoInfo.channel}\n` +
        `⌬ *Duración:* ${videoInfo.duration}\n\n` +
        `> Selecciona el formato que deseas descargar.\n\n` +
        `╚═━═━═━═━═━═━═━═᳀`,
      footer: ZenConfig.botName,
      image: videoInfo.thumbnail,
      buttons
    });
  });
