import { ZenCommand } from '../../lib/core/factory.js';
import { downloadStickerly } from '../../lib/stickerly/api.js';
import { buildStickerPack } from '../../lib/stickerly/pack.js';

export default new ZenCommand('spacksdl')
  .addAlias('stickerpackdl')
  .setCooldown(10)
  .setCategory('Descargas')
  .requireRegistration()
  .setUsage('<URL de Sticker.ly>')
  .onExecute(async (ctx) => {
    const url = ctx.args.join(' ').trim();

    if (!url || !/^https?:\/\/.+/i.test(url)) {
      return ctx.reply('Envía un enlace válido de un paquete de Sticker.ly.');
    }

    await ctx.react('⏳');

    try {
      const data = await downloadStickerly(url);
      const pack = await buildStickerPack(data);

      if (typeof ctx.sock.sendStickerPack !== 'function') {
        throw new Error(
          'Esta versión de Zyrix no tiene disponible sendStickerPack().'
        );
      }

      await ctx.sock.sendStickerPack(ctx.chat, {
        pack: pack.archive,
        packName: pack.name,
        packPublisher: pack.publisher,
        packDescription: pack.description,
        stickers: pack.stickers
      });

      await ctx.react('✅');
    } catch (error) {
      console.error('[SPACKSDL]', error?.response?.data || error);
      await ctx.react('❌');

      return ctx.reply(
        `No se pudo crear el paquete de stickers.\n\n` +
        `Motivo: ${error.message || 'Error desconocido'}`
      );
    }
  });
