import { ZenCommand } from '../../lib/core/factory.js';
import { ZenConfig } from '../../zen.config.js';
import { searchStickerly } from '../../lib/stickerly/api.js';

export default new ZenCommand('spacks')
  .addAlias('stickerpacks', 'stickerly')
  .setCooldown(5)
  .setCategory('Búsquedas')
  .requireRegistration()
  .setUsage('<búsqueda>')
  .onExecute(async (ctx) => {
    const query = ctx.args.join(' ').trim();
    const prefix = ZenConfig.prefix;

    if (!query) {
      return ctx.reply(
        `✦ Escribe el nombre del paquete que deseas buscar.\n\nEjemplo: ${prefix}spacks Emma Myers`
      );
    }

    await ctx.react('🔎');

    try {
      const results = (await searchStickerly(query)).slice(0, 6);

      if (!results.length) {
        return ctx.reply('No encontré paquetes de stickers para esa búsqueda.');
      }

      const rows = results.map((item, index) => {
        const url = item.url || '';
        const name = String(item.name || `Paquete ${index + 1}`);
        const author = String(item.author || 'Desconocido');
        const count = Number(item.stickerCount || 0);

        return {
          id: `${prefix}spacksdl ${url}`,
          title: `${index + 1}. ${name}`.slice(0, 60),
          description: `Autor: ${author} • Stickers: ${count}`.slice(0, 72)
        };
      }).filter((row) => row.id.trim().split(/\s+/).length > 1);

      if (!rows.length) {
        return ctx.reply('Los resultados no contienen enlaces válidos.');
      }

      const first = results[0];

      await ctx.sock.sendButtons(ctx.chat, {
        text:
          `༺═────── ✰ ──────═༻\n` +
          `          STICKERLY SEARCH\n` +
          `༺═────── ✰ ──────═༻\n\n` +
          `⌕ Búsqueda: ${query}\n` +
          `▢ Resultados: ${rows.length}\n\n` +
          `Selecciona un paquete para descargarlo.`,
        footer: ZenConfig.botName || 'SaitamaBot PRO',
        image: first?.thumbnailUrl || undefined,
        buttons: [{
          type: 'single_select',
          title: 'Ver paquetes',
          sections: [{
            title: 'Resultados de Sticker.ly',
            rows
          }]
        }],
        messageParamsJson: '',
        quoted: ctx.rawMsg
      });

      await ctx.react('✅');
    } catch (error) {
      console.error('[SPACKS]', error?.response?.data || error);
      await ctx.react('❌');
      return ctx.reply(
        `No se pudo buscar en Sticker.ly.\n${error.message || 'Error desconocido'}`
      );
    }
  });
