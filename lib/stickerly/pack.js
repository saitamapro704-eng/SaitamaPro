import { zipSync } from 'fflate';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  mkdtemp,
  writeFile,
  readFile,
  rm
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { downloadStickerFile } from './api.js';

const MAX_STICKERS = 30;
const execFileAsync = promisify(execFile);

function isWebP(buffer) {
  return buffer?.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';
}

async function extractAnimatedFrame(buffer) {
  const directory = await mkdtemp(join(tmpdir(), 'saitama-sticker-'));

  try {
    const input = join(directory, 'animated.webp');
    const frame = join(directory, 'frame.webp');
    const png = join(directory, 'frame.png');

    await writeFile(input, buffer);

    await execFileAsync('webpmux', [
      '-get', 'frame', '1', input,
      '-o', frame
    ]);

    await execFileAsync('dwebp', [
      frame,
      '-o', png
    ]);

    return await readFile(png);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function makeThumbnail(buffer, isAnimated = false) {
  let inputBuffer = buffer;

  if (isAnimated) {
    console.log('[SPACKS] Extrayendo primer fotograma del sticker animado...');
    inputBuffer = await extractAnimatedFrame(buffer);
  }

  return new Promise((resolve, reject) => {
    const ffmpeg = spawn('ffmpeg', [
      '-hide_banner',
      '-loglevel', 'error',
      '-i', 'pipe:0',
      '-vf',
      'scale=96:96:force_original_aspect_ratio=decrease,pad=96:96:(ow-iw)/2:(oh-ih)/2:color=black@0,format=yuva420p',
      '-frames:v', '1',
      '-an',
      '-c:v', 'libwebp',
      '-quality', '85',
      '-f', 'webp',
      'pipe:1'
    ]);

    const output = [];
    const errors = [];

    ffmpeg.stdout.on('data', chunk => output.push(chunk));
    ffmpeg.stderr.on('data', chunk => errors.push(chunk));

    ffmpeg.on('error', reject);

    ffmpeg.on('close', code => {
      const result = Buffer.concat(output);

      if (code !== 0 || !isWebP(result)) {
        return reject(new Error(
          `No se pudo generar la portada: ${Buffer.concat(errors).toString()}`
        ));
      }

      resolve(result);
    });

    ffmpeg.stdin.on('error', () => {});
    ffmpeg.stdin.end(inputBuffer);
  });
}

export async function buildStickerPack(data) {
  const source = Array.isArray(data?.stickers)
    ? data.stickers.slice(0, MAX_STICKERS)
    : [];

  if (!source.length) {
    throw new Error('El paquete no contiene stickers.');
  }

  const files = {};
  const metadata = [];

  let firstSticker = null;
  let firstStickerAnimated = false;

  for (let i = 0; i < source.length; i++) {
    const sticker = source[i];

    if (!sticker?.imageUrl) continue;

    try {
      const buffer = Buffer.from(
        await downloadStickerFile(sticker.imageUrl)
      );

      if (!isWebP(buffer)) {
        throw new Error('El archivo descargado no es un WebP válido.');
      }

      const fileName =
        `sticker_${String(i + 1).padStart(3, '0')}.webp`;

      files[fileName] = buffer;

      metadata.push({
        fileName,
        isAnimated: Boolean(sticker.isAnimated),
        mimetype: 'image/webp',
        emojis: ['✨'],
        accessibilityLabel: `Sticker ${i + 1}`
      });

      if (!firstSticker) {
        firstSticker = buffer;
        firstStickerAnimated = Boolean(sticker.isAnimated);
      }

    } catch (error) {
      console.error(`[SPACKS] Sticker ${i + 1}:`, error.message);
    }
  }

  if (!metadata.length || !firstSticker) {
    throw new Error('No se pudo descargar ningún sticker válido.');
  }

  const thumbnail = await makeThumbnail(
    firstSticker,
    firstStickerAnimated
  );

  const trayIconFileName = 'tray.webp';

  files[trayIconFileName] = thumbnail;

  const archive = zipSync(files, { level: 0 });

  return {
    archive,
    thumbnail,
    trayIconFileName,
    stickers: metadata,
    name: String(data.name || 'Sticker Pack').slice(0, 128),
    publisher: String(
      data.author?.username ||
      data.author?.name ||
      data.author ||
      'SAITAMABOT PRO'
    ).slice(0, 128),
    description: 'Sticker Pack • SAITAMABOT PRO'
  };
}
