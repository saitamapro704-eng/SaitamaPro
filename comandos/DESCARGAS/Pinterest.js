import { ZenCommand } from '../../lib/core/factory.js';
import { ZenConfig } from '../../zen.config.js';
import axios from 'axios';
import fs from 'fs';
import path from 'path';
import { rm } from 'fs/promises';
import { pipeline } from 'stream/promises';
import { randomUUID } from 'crypto';
import { samuPinterest } from '../../lib/scraping/samu.js';

const UA = 'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 Chrome/124.0.0.0 Mobile Safari/537.36';

function isPinterestUrl(value) {
  try {
    const parsed = new URL(value);
    const host = parsed.hostname.toLowerCase();

    return (
      parsed.protocol === 'https:' || parsed.protocol === 'http:'
    ) && (
      host === 'pin.it' ||
      host.endsWith('.pin.it') ||
      host === 'pinterest.com' ||
      host.endsWith('.pinterest.com')
    );
  } catch {
    return false;
  }
}

export default new ZenCommand('pinvid')
  .addAlias('pin2')
  .setCooldown(10)
  .setCategory('Descargas')
  .requireRegistration()
  .setUsage('<link>')
  .onExecute(async (ctx) => {
    const user = await ctx.getUser();
    const url = ctx.args[0]?.trim();
    const prefix = ZenConfig.prefix;

    if (!url) {
      await ctx.react('📌');
      return ctx.reply(
        `『 📌 』 *PINTEREST DOWNLOAD*\n\n` +
        `✦ *Uso:* ${prefix}pinvid <link>\n` +
        `> _Ejemplo: ${prefix}pinvid https://pinterest.com/..._`
      );
    }

    if (!isPinterestUrl(url)) {
      await ctx.react('⚠️');
      return ctx.reply(
        `『 ⚠️ 』 *ENLACE INVÁLIDO*\n\n` +
        `> Asegúrate de enviar un enlace válido de Pinterest.`
      );
    }

    const chatId = ctx.chat;
    const tmpDir = path.resolve('./tmp');
    const localFilePath = path.join(tmpDir, `pin_${randomUUID()}.mp4`);

    await ctx.react('⏳');

    try {
      await fs.promises.mkdir(tmpDir, { recursive: true });

      // Obtener el contenido del pin mediante la API de Samu.
      const result = await samuPinterest(url);

      if (!result || result.type !== 'video' || !result.video) {
        await ctx.react('⚠️');
        return ctx.reply(
          `『 ⚠️ 』 *SIN VIDEO*\n\n` +
          `> El pin no contiene un vídeo descargable.`
        );
      }

      const videoUrl = result.video;

      if (!/^https?:\/\//i.test(videoUrl)) {
        throw new Error('La API devolvió una URL de vídeo inválida.');
      }

      // Descargar el vídeo.
      const response = await axios.get(videoUrl, {
        responseType: 'stream',
        timeout: 120000,
        headers: {
          'User-Agent': UA,
          'Referer': 'https://www.pinterest.com/',
          'Accept': '*/*'
        },
        maxRedirects: 5
      });

      if (response.status !== 200) {
        throw new Error(`Respuesta HTTP inesperada: ${response.status}`);
      }

      await pipeline(
        response.data,
        fs.createWriteStream(localFilePath)
      );

      const stat = await fs.promises.stat(localFilePath);

      if (stat.size < 1000) {
        throw new Error('El archivo descargado está vacío o incompleto.');
      }

      // Enviar el vídeo.
      await ctx.sock.sendMessage(
        chatId,
        {
          video: { url: localFilePath },
          mimetype: 'video/mp4',
          caption: '📌 *PINTEREST VIDEO*'
        },
        { quoted: ctx.rawMsg }
      );

      await user.save();
      await ctx.react('✅');

    } catch (error) {
      console.error('[PINTEREST DOWNLOAD]', error?.response?.data || error);

      await ctx.react('❌');

      return ctx.reply(
        `『 ❌ 』 *ERROR DE DESCARGA*\n\n` +
        `> No pude descargar este pin. Comprueba que el enlace sea público e inténtalo nuevamente.`
      );

    } finally {
      await rm(localFilePath, { force: true }).catch(() => {});
    }
  });
