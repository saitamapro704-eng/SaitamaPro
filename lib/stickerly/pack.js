import { zipSync } from 'fflate';
import { downloadStickerFile } from './api.js';

const MAX_STICKERS = 30;

function safeFileName(value, index) {
  let name = String(value || `sticker_${index + 1}.webp`);
  name = name.split('/').pop().split('\\').pop();
  name = name.replace(/[^a-zA-Z0-9._-]/g, '_');

  if (!/\.(webp|png)$/i.test(name)) {
    name = `sticker_${index + 1}.webp`;
  }

  return name;
}

export async function buildStickerPack(data) {
  const source = Array.isArray(data?.stickers) ? data.stickers : [];
  const selected = source.slice(0, MAX_STICKERS);

  if (!selected.length) {
    throw new Error('El paquete no contiene stickers.');
  }

  const files = {};
  const metadata = [];

  for (let i = 0; i < selected.length; i++) {
    const sticker = selected[i];
    const url = sticker.imageUrl;

    if (!url) continue;

    const fileName = safeFileName(sticker.fileName, i);

    try {
      const buffer = await downloadStickerFile(url);

      if (!buffer?.length) continue;

      files[fileName] = buffer;
      metadata.push({
        fileName,
        isAnimated: Boolean(sticker.isAnimated),
        mimetype: fileName.toLowerCase().endsWith('.png')
          ? 'image/png'
          : 'image/webp',
        emojis: ['✨']
      });
    } catch (error) {
      console.error(`[SPACKS] Sticker ${i + 1}:`, error.message);
    }
  }

  if (!metadata.length) {
    throw new Error('No se pudo descargar ningún sticker del paquete.');
  }

  const archive = zipSync(files, { level: 6 });

  return {
    archive,
    stickers: metadata,
    name: String(data.name || 'Sticker Pack').slice(0, 128),
    publisher: String(
      data.author?.username || data.author || 'SaitamaBot PRO'
    ).slice(0, 128),
    description: 'Sticker Pack • SaitamaBot PRO'
  };
}
