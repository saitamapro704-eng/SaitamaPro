import { ZenCommand } from '../../lib/core/factory.js';
import { ZenConfig } from '../../zen.config.js';
import axios from 'axios';
import { sendAlbum } from '../../lib/messaging/album.js';
import { createRuntimeFiles } from '../../lib/runtime/download-file.js';

const API_URL = 'https://api-faa.my.id/faa/tiktok-search';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

const MAX_RESULTS = 7;

function cleanText(value, fallback = 'No disponible') {
  if (value === null || value === undefined || value === '') {
    return fallback;
  }

  return String(value).trim();
}

function normalizeTikTokResult(video) {
  const stats = video?.stats || {};
  const author = video?.author || {};

  return {
    id: cleanText(video?.id, ''),
    url: cleanText(video?.url_nowm || video?.url_wm, ''),
    cover: cleanText(video?.cover, ''),
    title: cleanText(video?.title, 'TikTok Video'),
    author: cleanText(
      author?.nickname || author?.username,
      'TikTok User'
    ),
    username: cleanText(author?.username, ''),
    duration: cleanText(video?.duration, 'Desconocida'),
    views: cleanText(stats?.views, '0'),
    likes: cleanText(stats?.likes, '0'),
    comments: cleanText(stats?.comments, '0'),
    shares: cleanText(stats?.shares, '0')
  };
}

async function fetchTikTokSearch(query) {
  const { data } = await axios.get(API_URL, {
    params: {
      q: query.trim()
    },
    headers: {
      'User-Agent': UA,
      Accept: 'application/json'
    },
    timeout: 30000
  });

  if (!data || data.status !== true || !Array.isArray(data.result)) {
    throw new Error(
      data?.message || data?.error || 'Respuesta inválida de Faa API'
    );
  }

  const items = data.result
    .map(normalizeTikTokResult)
    .filter(video => video.url.startsWith('http'))
    .slice(0, MAX_RESULTS);

  if (!items.length) {
    throw new Error('No se encontraron videos');
  }

  return items;
}

function makeCaption(video, index, query) {
  return (
    `╔━᳀『 🎵 *TIKTOK SEARCH* 』═᳀\n` +
    `⌬ *Búsqueda:* ${query}\n` +
    `⌬ *Resultado:* ${index + 1}/${MAX_RESULTS}\n\n` +
    `⌬ 📝 *Título:* ${video.title.slice(0, 180)}\n` +
    `⌬ 👤 *Autor:* ${video.author}\n` +
    `⌬ ⏱️ *Duración:* ${video.duration}\n` +
    `⌬ 👁️ *Vistas:* ${video.views}\n` +
    `⌬ ❤️ *Likes:* ${video.likes}\n` +
    `╚═━═━═━═━═━═━═━═᳀`
  );
}

export default new ZenCommand('ttsearch')
  .addAlias('tiktoksearch', 'tts')
  .setCooldown(10)
  .setCategory('Búsquedas')
  .requireRegistration()
  .setUsage('<término>')
  .onExecute(async (ctx) => {
    const user = await ctx.getUser();
    const query = ctx.args.join(' ').trim();
    const prefix = ZenConfig.prefix;

    if (!query) {
      await ctx.react('🔍');

      return ctx.reply(
        `『 🔍 』 *TIKTOK SEARCH*\n\n` +
        `✦ *Uso:* ${prefix}${ctx.commandName} <término>\n` +
        `> _Ejemplo: ${prefix}${ctx.commandName} Emma Myers_`
      );
    }

    const chatId = ctx.chat;

    await ctx.react('⏳');

    let files;

    try {
      const items = await fetchTikTokSearch(query);

      files = createRuntimeFiles();

      if (items.length === 1) {
        const video = items[0];

        const file = await files.download(video.url, {
          prefix: 'tiktok-search',
          extension: 'mp4',
          headers: {
            'User-Agent': UA,
            'Referer': 'https://www.tiktok.com/'
          },
          timeout: 120000,
          minBytes: 1000
        });

        await ctx.sock.sendMessage(chatId, {
          video: { url: file },
          mimetype: 'video/mp4',
          caption: makeCaption(video, 0, query)
        }, {
          quoted: ctx.rawMsg
        });

      } else {
        await sendAlbum(
          ctx,
          items.map((video, index) => async () => {
            try {
              const file = await files.download(video.url, {
                prefix: 'tiktok-search',
                extension: 'mp4',
                headers: {
                  'User-Agent': UA,
                  'Referer': 'https://www.tiktok.com/'
                },
                timeout: 120000,
                minBytes: 1000
              });

              return {
                video: { url: file },
                mimetype: 'video/mp4',
                caption: makeCaption(video, index, query)
              };

            } catch (error) {
              console.error(
                `[TTSearch] Error descargando resultado ${index + 1}:`,
                error.message
              );

              return null;
            }
          })
        );
      }

      await user.save();
      await ctx.react('✅');

    } catch (error) {
      console.error('[TTSearch] Error:', error.message);

      await ctx.react('❌');

      return ctx.reply(
        `『 ⚠️ 』 *TIKTOK SEARCH*\n\n` +
        `> No se pudieron obtener resultados para *${query}*.\n` +
        `> Inténtalo nuevamente más tarde.`
      );

    } finally {
      if (files) {
        await files.cleanup().catch(error => {
          console.error('[TTSearch] Error limpiando archivos:', error.message);
        });
      }
    }
  });
