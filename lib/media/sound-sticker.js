import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import webpmux from 'node-webpmux';

function runFFmpeg(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', [
      '-hide_banner',
      '-loglevel', 'error',
      ...args
    ]);

    let stderr = '';

    proc.stderr.on('data', data => {
      stderr += data.toString();
    });

    proc.on('error', reject);

    proc.on('close', code => {
      if (code === 0) return resolve();
      reject(new Error(stderr || `FFmpeg terminó con código ${code}`));
    });
  });
}

function createSoundExif(audioBuffer) {
  const metadata = {
    'sticker-pack-id': 'saitamabot-sound-stickers',
    'sticker-pack-name': 'SaitamaBot',
    'sticker-pack-publisher': 'SaitamaBot PRO',
    emojis: ['🔊'],
    'sound-sha256': createHash('sha256')
      .update(audioBuffer)
      .digest('base64')
  };

  const json = Buffer.from(JSON.stringify(metadata), 'utf8');

  // TIFF Big Endian con el tag privado de WhatsApp 0x5741.
  const exif = Buffer.alloc(26 + json.length);

  exif.write('MM', 0, 'ascii');
  exif.writeUInt16BE(42, 2);
  exif.writeUInt32BE(8, 4);

  exif.writeUInt16BE(1, 8);
  exif.writeUInt16BE(0x5741, 10);
  exif.writeUInt16BE(7, 12);
  exif.writeUInt32BE(json.length, 14);
  exif.writeUInt32BE(26, 18);
  exif.writeUInt32BE(0, 22);

  json.copy(exif, 26);

  return exif;
}

async function addSoundMetadata(stickerBuffer, audioBuffer) {
  const image = new webpmux.Image();

  await image.load(stickerBuffer);

  image.exif = createSoundExif(audioBuffer);

  const result = await image.save(null);

  if (!Buffer.isBuffer(result) || !result.length) {
    throw new Error('No se pudo guardar el WebP con los metadatos de sonido.');
  }

  return result;
}

export async function createSoundSticker(videoBuffer) {
  if (!Buffer.isBuffer(videoBuffer) || !videoBuffer.length) {
    throw new Error('El video está vacío.');
  }

  const dir = path.join(os.tmpdir(), `saudio-${randomUUID()}`);
  const input = path.join(dir, 'input.mp4');
  const stickerPath = path.join(dir, 'sticker.webp');
  const audioPath = path.join(dir, 'audio.ogg');

  await fs.mkdir(dir, { recursive: true });

  try {
    await fs.writeFile(input, videoBuffer);

    // Crear WebP animado.
    await runFFmpeg([
      '-y', '-i', input,
      '-t', '9.5',
      '-an',
      '-vf',
      'fps=15,scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000',
      '-c:v', 'libwebp_anim',
      '-loop', '0',
      '-q:v', '70',
      stickerPath
    ]);

    // Extraer audio Opus en OGG.
    await runFFmpeg([
      '-y', '-i', input,
      '-t', '9.5',
      '-vn',
      '-map', '0:a:0',
      '-ac', '1',
      '-ar', '48000',
      '-c:a', 'libopus',
      '-b:a', '32k',
      '-application', 'voip',
      '-f', 'ogg',
      audioPath
    ]);

    const rawSticker = await fs.readFile(stickerPath);
    const audio = await fs.readFile(audioPath);

    if (!rawSticker.length || !audio.length) {
      throw new Error('No se pudieron generar los archivos multimedia.');
    }

    // Vincular el WebP con el hash del audio.
    const sticker = await addSoundMetadata(rawSticker, audio);

    console.log('[SAUDIO] WebP:', sticker.length, 'bytes');
    console.log('[SAUDIO] OGG:', audio.length, 'bytes');
    console.log('[SAUDIO] EXIF de sonido agregado correctamente.');

    return { sticker, audio };
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
