import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import webpmux from 'node-webpmux';

const video = process.argv[2];

if (!video) {
  console.error('Uso: node test-saudio-webp.mjs "/ruta/video.mp4"');
  process.exit(1);
}

const dir = path.join(process.cwd(), 'tmp', 'saudio-diagnostic');
await fs.mkdir(dir, { recursive: true });

const raw = path.join(dir, 'original.webp');
const final = path.join(dir, 'final.webp');

try {
  const result = spawnSync('ffmpeg', [
    '-y', '-i', video,
    '-t', '15', '-an',
    '-vf',
    'fps=15,scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000',
    '-c:v', 'libwebp_anim',
    '-loop', '0',
    '-q:v', '70',
    raw
  ], { encoding: 'utf8' });

  if (result.status !== 0) throw new Error(result.stderr);

  const image = new webpmux.Image();
  await image.load(raw);

  console.log('WEBP ORIGINAL:', {
    width: image.width,
    height: image.height,
    animated: image.hasAnim,
    frames: image.frames?.length,
    alpha: image.hasAlpha
  });

  if (!image.hasAnim || !image.frames?.length) {
    throw new Error('No se generó una animación válida.');
  }

  image.exif = Buffer.from('test');

  await image.save(final);

  const check = new webpmux.Image();
  await check.load(final);

  console.log('WEBP FINAL:', {
    width: check.width,
    height: check.height,
    animated: check.hasAnim,
    frames: check.frames?.length,
    alpha: check.hasAlpha
  });

  console.log('Archivos:', raw, final);
} catch (error) {
  console.error('DIAGNOSTICO:', error);
  process.exitCode = 1;
}
