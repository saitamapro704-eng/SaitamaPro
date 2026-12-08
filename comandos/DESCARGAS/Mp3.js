import { ZenCommand } from '../../lib/core/factory.js';
import { ZenConfig } from '../../zen.config.js';
import axios from 'axios';
import fs from 'fs';
import path from 'path';
import { rm } from 'fs/promises';
import { pipeline } from 'stream/promises';

const API_URL = 'https://api-faa.my.id/faa/ytplay';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

async function searchAudio(query) {
  const { data } = await axios.get(API_URL, {
    params: { query },
    timeout: 60000,
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/json'
    }
  });

  if (!data?.status || !data?.result?.mp3) {
    throw new Error(
      data?.message || 'La API no encontró un audio disponible.'
    );
  }

  const result = data.result;

  return {
    title: result.title || 'Audio de YouTube',
    channel: result.author || 'Desconocido',
    thumbnail: result.thumbnail || '',
    duration: result.duration_timestamp ||
      (result.duration ? `${result.duration} segundos` : 'No disponible'),
    download: result.mp3
  };
}

async function downloadAudio(url, outputPath) {
  if (!url || !/^https?:\/\//i.test(url)) {
    throw new Error('La API devolvió un enlace MP3 inválido.');
  }

  const response = await axios({
    url,
    method: 'GET',
    responseType: 'stream',
    timeout: 120000,
    maxRedirects: 10,
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'audio/mpeg,audio/*,*/*'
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
    throw new Error('El archivo de audio está vacío o incompleto.');
  }
}

function createCaption(song) {
  return (
    `╔━᳀『 🎵 *YOUTUBE MP3* 』═᳀\n\n` +
    `⌬ *Título:* ${song.title}\n` +
    `⌬ *Artista:* ${song.channel}\n` +
    `⌬ *Duración:* ${song.duration}\n\n` +
    `> 🎧 Preparando tu audio...\n\n` +
    `╚═━═━═━═━═━═━═━═᳀\n\n` +
    `_${ZenConfig.botName}_`
  );
}

export default new ZenCommand('mp3')
  .addAlias('audio', 'musica', 'music')
  .setCooldown(10)
  .setCategory('Descargas')
  .requireRegistration()
  .setUsage('<texto|link>')
  .onExecute(async (ctx) => {
    const user = await ctx.getUser();
    const query = ctx.args.join(' ').trim();
    const prefix = ZenConfig.prefix;

    if (!query) {
      await ctx.react('🎵');

      return ctx.reply(
        `╔━᳀『 🎵 *MP3* 』═᳀\n\n` +
        `⌬ *Uso:* ${prefix}mp3 <texto|link>\n` +
        `> Ejemplo: ${prefix}mp3 Ozuna Se Preparó\n\n` +
        `╚═━═━═━═━═━═━═━═᳀`
      );
    }

    await ctx.react('🔍');

    const tmpDir = path.resolve('./tmp');
    fs.mkdirSync(tmpDir, { recursive: true });

    const outputPath = path.join(
      tmpDir,
      `saitama_mp3_${Date.now()}_${Math.random().toString(36).slice(2)}.mp3`
    );

    try {
      console.log(`[MP3] Buscando: ${query}`);

      const song = await searchAudio(query);

      console.log(`[MP3] Resultado: ${song.title}`);

      const caption = createCaption(song);

      if (song.thumbnail) {
        await ctx.sock.sendMessage(
          ctx.chat,
          {
            image: { url: song.thumbnail },
            caption
          },
          { quoted: ctx.rawMsg }
        );
      } else {
        await ctx.reply(caption);
      }

      await ctx.react('⏳');

      console.log('[MP3] Descargando audio...');

      await downloadAudio(song.download, outputPath);

      console.log(
        `[MP3] Audio descargado: ${fs.statSync(outputPath).size} bytes`
      );

      await ctx.sock.sendMessage(
        ctx.chat,
        {
          audio: { url: outputPath },
          mimetype: 'audio/mpeg',
          ptt: false
        },
        { quoted: ctx.rawMsg }
      );

      await user.save();

      await ctx.react('✅');

      console.log('[MP3] Proceso completado');

    } catch (error) {
      console.error(
        '[MP3] Error:',
        error.response?.data || error.message || error
      );

      await ctx.react('❌');

      await ctx.reply(
        `╔━᳀『 ❌ *ERROR MP3* 』═᳀\n\n` +
        `> No pude completar la descarga.\n` +
        `> ${error.message || 'Inténtalo nuevamente más tarde.'}\n\n` +
        `╚═━═━═━═━═━═━═━═᳀`
      );

    } finally {
      await rm(outputPath, { force: true }).catch(() => {});
    }
  });
