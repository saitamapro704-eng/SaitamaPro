import { ZenCommand } from '../../lib/core/factory.js';
import { zipSync } from 'fflate';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const testDir = fileURLToPath(
  new URL('../../assets/spacks-static-test/three/', import.meta.url)
);

const thumbnailPath = fileURLToPath(
  new URL('../../assets/spacks-static-test/tray.webp', import.meta.url)
);

export default new ZenCommand('spacksdl')
  .addAlias('stickerpackdl')
  .setCooldown(10)
  .setCategory('Descargas')
  .requireRegistration()
  .setUsage('<URL de Sticker.ly>')
  .onExecute(async (ctx) => {
    const url = ctx.args.join(' ').trim();

    if (!/^https?:\/\/(?:www\.)?sticker\.ly\/s\/[a-zA-Z0-9_-]+/i.test(url)) {
      return ctx.reply('Envía un enlace válido de un paquete de Sticker.ly.');
    }

    await ctx.react('⏳');

    try {
      console.log('[SPACKSDL] Preparando prueba de tres stickers.');

      const thumbnail = await readFile(thumbnailPath);
      const files = {};
      const stickers = [];

      for (let i = 1; i <= 3; i++) {
        const fileName = `sticker_00${i}.webp`;
        const sticker = await readFile(`${testDir}${fileName}`);

        if (
          sticker.toString('ascii', 0, 4) !== 'RIFF' ||
          sticker.toString('ascii', 8, 12) !== 'WEBP'
        ) {
          throw new Error(`WebP inválido: ${fileName}`);
        }

        files[fileName] = sticker;

        stickers.push({
          fileName,
          isAnimated: false,
          mimetype: 'image/webp',
          emojis: ['✨'],
          accessibilityLabel: `Sticker de prueba ${i}`,
          isLottie: false
        });
      }

      if (
        thumbnail.toString('ascii', 0, 4) !== 'RIFF' ||
        thumbnail.toString('ascii', 8, 12) !== 'WEBP'
      ) {
        throw new Error('La portada no es un WebP válido.');
      }

      files['tray.webp'] = thumbnail;

      const archive = zipSync(files, { level: 0 });

      if (typeof ctx.sock.sendStickerPack !== 'function') {
        throw new Error('Zyrix no tiene disponible sendStickerPack().');
      }

      console.log('[SPACKSDL] ZIP:', archive.length, 'bytes');
      console.log('[SPACKSDL] Stickers: 3 | Animados: 0');

      await ctx.sock.sendStickerPack(ctx.chat, {
        stickerPackId: `saitama-test-${Date.now()}`,
        pack: archive,
        thumbnail,
        thumbnailWidth: 96,
        thumbnailHeight: 96,
        trayIconFileName: 'tray.webp',
        name: 'SAITAMABOT STATIC TEST',
        publisher: 'SAITAMABOT PRO',
        packDescription: 'Prueba de tres stickers estáticos',
        stickerPackOrigin: 2,
        stickers
      });

      console.log('[SPACKSDL] Envío completado.');
      await ctx.react('✅');

    } catch (error) {
      console.error('[SPACKSDL] ERROR:', error?.message);
      console.dir(error?.node || error?.details || error, { depth: 8 });

      await ctx.react('❌');

      return ctx.reply(
        `No se pudo enviar la prueba estática.\n\nMotivo: ${error.message || 'Error desconocido'}`
      );
    }
  });
