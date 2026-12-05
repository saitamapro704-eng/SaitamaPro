import { ZenCommand } from '../../lib/core/factory.js';
import { ZenConfig } from '../../zen.config.js';
import { sendAlbum } from '../../lib/messaging/album.js';
import { pinFetchBuffer } from '../../lib/scraping/pinterest.js';
import { samuPinterestSearch } from '../../lib/scraping/samu.js';

const pinCache = new Map();
const pinEnviados = new Map();

async function getPinsSinRepetir(text, sender) {
  const query = text.trim();
  const cacheKey = `pinv3:${query.toLowerCase()}`;
  const sentKey = `sent:${sender}:${query.toLowerCase()}`;

  let lista = pinCache.get(cacheKey);

  if (!lista) {
    const rawResults = await samuPinterestSearch(query, 30);

    lista = rawResults
      .map((item) => ({
        ...item,
        image: item?.image || item?.url,
        pinId: String(item?.id || item?.pinId || item?.url || '')
      }))
      .filter((item) =>
        item.image &&
        /^https?:\/\//i.test(item.image) &&
        item.pinId
      );

    if (!lista.length) {
      throw new Error('No se encontraron imágenes válidas.');
    }

    pinCache.set(cacheKey, lista);

    setTimeout(() => {
      pinCache.delete(cacheKey);
    }, 60 * 60 * 1000);
  }

  let enviados = pinEnviados.get(sentKey);

  if (!enviados) {
    enviados = new Set();
    pinEnviados.set(sentKey, enviados);
  }

  let disponibles = lista.filter(
    (item) => !enviados.has(item.pinId)
  );

  if (disponibles.length < 6) {
    enviados.clear();
    disponibles = [...lista].sort(() => Math.random() - 0.5);
  }

  const elegidos = disponibles
    .sort(() => Math.random() - 0.5)
    .slice(0, 6);

  elegidos.forEach((item) => enviados.add(item.pinId));

  return elegidos;
}

export default new ZenCommand('pinterest')
  .addAlias('pin', 'pinimg', 'pinterestimg', 'pinterestbuscar', 'pinsearch')
  .setCooldown(5)
  .setCategory('Busquedas')
  .requireRegistration()
  .setUsage('<búsqueda>')
  .onExecute(async (ctx) => {
    const text = ctx.args.join(' ').trim();

    if (!text) {
      await ctx.react('📌');

      return ctx.reply(
        `『 📌 』 *PINTEREST*\n\n` +
        `✦ *Uso:* ${ZenConfig.prefix}pinterest [búsqueda]\n` +
        `✦ *Ejemplo:* ${ZenConfig.prefix}pinterest naturaleza\n\n` +
        `> _Busca imágenes en Pinterest 😄_`
      );
    }

    await ctx.react('⏳');
    await ctx.reply(
      `『 ⏳ 』 *BUSCANDO...*\n\n` +
      `> Buscando imágenes de *${text}* 📌`
    );

    try {
      const items = await getPinsSinRepetir(text, ctx.sender);

      const sent = await sendAlbum(
        ctx,
        items.map((item, index) => async () => {
          const buffer = await pinFetchBuffer(item.image);

          if (!buffer || buffer.length < 1000) {
            throw new Error('Imagen vacía o inválida.');
          }

          return {
            image: buffer,
            caption: index === 0
              ? `『 📌 』 *PINTEREST*\n🔎 *${text}*`
              : ''
          };
        }),
        {
          onError: (error, index) => {
            console.error(
              `[PINTEREST SEARCH] Imagen ${index + 1}:`,
              error?.message || error
            );
          }
        }
      );

      if (!sent) {
        throw new Error('No se pudo enviar ninguna imagen.');
      }

      await ctx.react('✅');

    } catch (error) {
      console.error(
        '[PINTEREST SEARCH]',
        error?.response?.data || error?.message || error
      );

      await ctx.react('❌');

      return ctx.reply(
        `『 ❌ 』 *ERROR DE BÚSQUEDA*\n\n` +
        `> No pude encontrar o enviar imágenes. Intenta con otra búsqueda.`
      );
    }
  });
