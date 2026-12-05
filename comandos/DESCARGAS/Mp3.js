import { ZenCommand } from '../../lib/core/factory.js';
import { ZenConfig } from '../../zen.config.js';
import axios from 'axios';
import fs from 'fs';
import path from 'path';
import { rm } from 'fs/promises';
import { pipeline } from 'stream/promises';

const API_URL = 'https://api.azbry.com/api/download/ytplay';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

async function searchAudio(query) {
  const { data } = await axios.get(API_URL, {
    params: { q: query },
    timeout: 60000,
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/json'
    }
  });

  if (!data?.status || !data?.result?.download) {
    throw new Error(
      data?.message || 'No se encontraron resultados de audio'
    );
  }

  const result = data.result;

  return {
    title: result.title || 'Audio de YouTube',
    channel: result.channel || 'Desconocido',
    thumbnail: result.thumbnail || '',
    duration: result.duration || 'No disponible',
    download: result.download
  };
}

async function downloadAudio(url, outputPath) {
  const response = await axios({
    url,
    method: 'GET',
    responseType: 'stream',
    timeout: 120000,
    maxRedirects: 10,
    headers: {
      'User-Agent': USER_AGENT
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
    throw new Error('El archivo de audio está vacío o incompleto');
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

      // 1. Buscar canción en la API ytplay.
      const song = await searchAudio(query);

      console.log(`[MP3] Resultado: ${song.title}`);

      // 2. Enviar tarjeta con miniatura.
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

      // 3. Descargar audio MP3.
      await ctx.react('⏳');

      console.log('[MP3] Descargando audio...');

      await downloadAudio(song.download, outputPath);

      console.log('[MP3] Audio descargado correctamente');

      // 4. Enviar audio.
      await ctx.sock.sendMessage(
        ctx.chat,
        {
          audio: { url: outputPath },
          mimetype: 'audio/mpeg',
          ptt: false
        },
        { quoted: ctx.rawMsg }
      );

      // 5. Guardar usuario después del envío.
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
