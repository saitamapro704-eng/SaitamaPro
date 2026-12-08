import { ZenCommand } from '../../lib/core/factory.js';
import { ZenConfig } from '../../zen.config.js';
import { searchStickerly } from '../../lib/stickerly/api.js';

const MAX_RESULTS = 7;

function cleanText(value, fallback = '') {
  return String(value ?? fallback)
    .replace(/\s+/g, ' ')
    .trim();
}

function validStickerlyUrl(value) {
  try {
    const parsed = new URL(String(value || ''));

    return (
      parsed.protocol === 'https:' &&
      ['sticker.ly', 'www.sticker.ly'].includes(parsed.hostname)
    );
  } catch {
    return false;
  }
}

export default new ZenCommand('spacks')
  .addAlias('stickerpacks', 'stickerly')
  .setCooldown(5)
  .setCategory('Búsquedas')
  .requireRegistration()
  .setUsage('<búsqueda>')
  .onExecute(async (ctx) => {
    const query = ctx.args.join(' ').trim();
    const prefix = ZenConfig.prefix || '.';

    if (!query) {
      return ctx.reply(
        `✦ Escribe el nombre del paquete que deseas buscar.\n\n` +
        `Ejemplo: ${prefix}spacks Emma Myers`
      );
    }

    await ctx.react('🔎');

    try {
      const response = await searchStickerly(query);

      if (!Array.isArray(response)) {
        throw new Error('La API devolvió una respuesta no válida.');
      }

      const results = response
        .filter(item => item && validStickerlyUrl(item.url))
        .slice(0, MAX_RESULTS);

      if (!results.length) {
        await ctx.react('❌');
        return ctx.reply(
          'No encontré paquetes de stickers para esa búsqueda.'
        );
      }

      const rows = results.map((item, index) => {
        const name = cleanText(
          item.name,
          `Paquete ${index + 1}`
        );

        const author = cleanText(
          item.author,
          'Desconocido'
        );

        const count = Number(item.stickerCount) || 0;
        const views = Number(item.viewCount) || 0;

        return {
          id: `${prefix}spacksdl ${item.url}`,
          title: `${index + 1}. ${name}`.slice(0, 60),
          description:
            `Autor: ${author} • Stickers: ${count} • Vistas: ${views}`
              .slice(0, 72)
        };
      });

      const first = results[0];

      await ctx.sock.sendButtons(ctx.chat, {
        text:
          `༺═────── ✰ ──────═༻\n` +
          `          STICKERLY SEARCH\n` +
          `༺═────── ✰ ──────═༻\n\n` +
          `⌕ Búsqueda: ${query}\n` +
          `▢ Resultados: ${rows.length}\n\n` +
          `Selecciona un paquete para descargarlo.`,
        footer: ZenConfig.botName || 'SAITAMABOT PRO',
        image: first.thumbnailUrl || undefined,
        buttons: [
          {
            type: 'single_select',
            title: 'Ver paquetes',
            sections: [
              {
                title: 'Resultados de Sticker.ly',
                rows
              }
            ]
          }
        ],
        messageParamsJson: '',
        quoted: ctx.rawMsg
      });

      await ctx.react('✅');

    } catch (error) {
      console.error(
        '[SPACKS]',
        error?.response?.data || error
      );

      await ctx.react('❌');

      return ctx.reply(
        `No se pudo buscar en Sticker.ly.\n\n` +
        `Motivo: ${error.message || 'Error desconocido'}`
      );
    }
  });
