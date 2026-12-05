import { ZenCommand } from '../../lib/core/factory.js';
import axios from 'axios';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import FormData from 'form-data';

// ============================================
// CONFIGURACIÓN ACRCLOUD
// ============================================

const ACRCLOUD_HOST = 'identify-us-west-2.acrcloud.com';
const ACRCLOUD_URL = `https://${ACRCLOUD_HOST}/v1/identify`;

const ACCESS_KEY = process.env.ACRCLOUD_ACCESS_KEY || '2bf581174cca8a830386ec07700cc692';
const ACCESS_SECRET = process.env.ACRCLOUD_ACCESS_SECRET || 'RI408rkpVpYYjqD7uDVtZPetnhRPy1j1j2d1vsWJ';

const MAX_MEDIA_SIZE = 50 * 1024 * 1024;
const MAX_AUDIO_SIZE = 5 * 1024 * 1024;
const MAX_AUDIO_SECONDS = 60;

// ============================================
// BUSCAR AUDIO O VIDEO
// Incluye mensajes citados y mensajes envueltos
// ============================================

function findMedia(root) {
  const visited = new WeakSet();

  function scan(value, depth = 0) {
    if (!value || typeof value !== 'object' || depth > 20) {
      return null;
    }

    if (visited.has(value)) return null;
    visited.add(value);

    if (value.audioMessage) {
      return {
        type: 'audio',
        media: value.audioMessage
      };
    }

    if (value.videoMessage) {
      return {
        type: 'video',
        media: value.videoMessage
      };
    }

    for (const child of Object.values(value)) {
      const result = scan(child, depth + 1);
      if (result) return result;
    }

    return null;
  }

  return scan(root);
}

// ============================================
// FFmpeg: CONVERTIR AUDIO O VIDEO A MP3
// ============================================

function convertToMp3(inputPath, outputPath) {
  return new Promise((resolve, reject) => {
    const args = [
      '-hide_banner',
      '-loglevel', 'error',
      '-y',
      '-i', inputPath,
      '-vn',
      '-t', String(MAX_AUDIO_SECONDS),
      '-ac', '1',
      '-ar', '44100',
      '-b:a', '96k',
      '-f', 'mp3',
      outputPath
    ];

    const process = spawn('ffmpeg', args, {
      stdio: ['ignore', 'ignore', 'pipe']
    });

    let errorOutput = '';

    process.stderr.on('data', chunk => {
      errorOutput += chunk.toString();
    });

    process.on('error', error => {
      reject(new Error(`No se pudo iniciar FFmpeg: ${error.message}`));
    });

    process.on('close', code => {
      if (code !== 0) {
        reject(new Error(
          `FFmpeg no pudo convertir el archivo: ${errorOutput.slice(-700)}`
        ));
        return;
      }

      resolve();
    });
  });
}

// ============================================
// IDENTIFICAR CANCIÓN CON ACRCLOUD
// ============================================

async function identifySong(audioBuffer) {
  if (!ACCESS_KEY || !ACCESS_SECRET) {
    throw new Error(
      'Faltan ACRCLOUD_ACCESS_KEY y ACRCLOUD_ACCESS_SECRET.'
    );
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const stringToSign = [
    'POST',
    '/v1/identify',
    ACCESS_KEY,
    'audio',
    '1',
    timestamp
  ].join('\n');

  const signature = crypto
    .createHmac('sha1', ACCESS_SECRET)
    .update(stringToSign)
    .digest('base64');

  const form = new FormData();

  form.append('sample', audioBuffer, {
    filename: 'saitama-audio.mp3',
    contentType: 'audio/mpeg'
  });

  form.append('sample_bytes', String(audioBuffer.length));
  form.append('access_key', ACCESS_KEY);
  form.append('data_type', 'audio');
  form.append('signature_version', '1');
  form.append('signature', signature);
  form.append('timestamp', String(timestamp));

  const response = await axios.post(ACRCLOUD_URL, form, {
    headers: form.getHeaders(),
    timeout: 30000,
    maxBodyLength: Infinity,
    maxContentLength: Infinity
  });

  const result = response.data;

  if (result?.status?.code !== 0) {
    throw new Error(
      result?.status?.msg || 'No se pudo reconocer la canción.'
    );
  }

  const song = result?.metadata?.music?.[0];

  if (!song) {
    throw new Error('No se encontró información de la canción.');
  }

  return {
    song,
    metadata: result.metadata
  };
}

// ============================================
// FORMATEAR INFORMACIÓN
// ============================================

function formatSong(song) {
  const artists = Array.isArray(song.artists)
    ? song.artists.map(item => item.name).filter(Boolean).join(', ')
    : song.artists || 'Desconocido';

  const album = typeof song.album === 'object'
    ? song.album?.name
    : song.album;

  const duration = Number(song.duration || 0);
  const minutes = Math.floor(duration / 60);
  const seconds = String(duration % 60).padStart(2, '0');

  return {
    title: song.title || 'Desconocido',
    artists,
    album: album || 'No disponible',
    release: song.release_date || 'No disponible',
    duration: duration ? `${minutes}:${seconds}` : 'No disponible',
    youtubeUrl: `https://www.youtube.com/results?search_query=${
      encodeURIComponent(`${artists} ${song.title}`)
    }`
  };
}

// ============================================
// OBTENER PORTADA DE DEEZER O YOUTUBE
// ============================================

async function getCoverBuffer(acrResult, song) {
  const candidates = [];

  const deezerId =
    acrResult?.song?.external_metadata?.deezer?.track?.id;

  if (deezerId) {
    try {
      const response = await axios.get(
        `https://api.deezer.com/track/${deezerId}`,
        { timeout: 10000 }
      );

      const cover = response.data?.album?.cover_xl ||
        response.data?.album?.cover_big ||
        response.data?.album?.cover_medium;

      if (cover) candidates.push(cover);
    } catch {
      // Continúa con la búsqueda alternativa.
    }
  }

  if (song.title && song.artists) {
    try {
      const query = `artist:"${song.artists}" track:"${song.title}"`;

      const response = await axios.get(
        'https://api.deezer.com/search',
        {
          params: {
            q: query,
            limit: 1
          },
          timeout: 10000
        }
      );

      const cover =
        response.data?.data?.[0]?.album?.cover_xl ||
        response.data?.data?.[0]?.album?.cover_big ||
        response.data?.data?.[0]?.album?.cover_medium;

      if (cover) candidates.push(cover);
    } catch {
      // Continúa con YouTube.
    }
  }

  const youtubeId =
    acrResult?.metadata?.external_metadata?.youtube?.vid;

  if (youtubeId) {
    candidates.push(
      `https://i.ytimg.com/vi/${encodeURIComponent(youtubeId)}/hqdefault.jpg`
    );
  }

  for (const url of candidates) {
    try {
      const response = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 12000,
        maxContentLength: 8 * 1024 * 1024
      });

      const contentType = response.headers['content-type'] || '';

      if (!contentType.startsWith('image/')) continue;

      return Buffer.from(response.data);
    } catch {
      // Prueba la siguiente portada.
    }
  }

  return null;
}

// ============================================
// CREAR MENSAJE DE RESULTADO
// ============================================

function createCaption(song) {
  return [
    '༺═────── ✰ ──────═༻',
    '       🎵 *SAITAMABOT SHAZAM*',
    '༺═────── ✰ ──────═༻',
    '',
    `🎶 *Canción:* ${song.title}`,
    `🎤 *Artista:* ${song.artists}`,
    `💿 *Álbum:* ${song.album}`,
    `📅 *Lanzamiento:* ${song.release}`,
    `⏱️ *Duración:* ${song.duration}`,
    '',
    '🔎 *Escuchar o buscar:*',
    song.youtubeUrl,
    '',
    '༺═────── ✰ ──────═༻'
  ].join('\n');
}

// ============================================
// COMANDO PRINCIPAL
// ============================================

export default new ZenCommand('shazam')
  .addAlias('whatmusic', 'identify', 'cancion', 'reconocer')
  .setCooldown(10)
  .setCategory('Descargas')
  .requireRegistration()
  .setUsage('<responde a un audio, nota de voz o video>')
  .onExecute(async (ctx) => {
    let tempDir;

    try {
      const media = findMedia(ctx.rawMsg?.message);

      if (!media) {
        await ctx.reply(
          '🎵 Responde a un audio, nota de voz o video para reconocer su música.'
        );
        return;
      }

      if (!ACCESS_KEY || !ACCESS_SECRET) {
        await ctx.reply(
          '❌ ACRCloud no está configurado. Revisa las variables de entorno.'
        );
        return;
      }

      await ctx.reply('🎧 Analizando el audio, espera un momento...');

      // Descargar usando el sistema de medios de Zyrix.
      const messageWrapper = {
        message: {
          [`${media.type}Message`]: media.media
        }
      };

      const downloaded = await ctx.sock.downloadMedia(
        messageWrapper,
        media.type
      );

      const inputBuffer = Buffer.from(downloaded);

      if (!inputBuffer.length) {
        throw new Error('El archivo multimedia está vacío.');
      }

      if (inputBuffer.length > MAX_MEDIA_SIZE) {
        throw new Error('El archivo supera el límite de 50 MB.');
      }

      // Crear carpeta temporal.
      tempDir = await fs.mkdtemp(
        path.join(os.tmpdir(), 'saitama-shazam-')
      );

      const inputPath = path.join(tempDir, 'input.media');
      const outputPath = path.join(tempDir, 'audio.mp3');

      await fs.writeFile(inputPath, inputBuffer);

      // Convertir audio o extraer audio del video.
      await convertToMp3(inputPath, outputPath);

      const audioBuffer = await fs.readFile(outputPath);

      if (!audioBuffer.length) {
        throw new Error('No se pudo extraer el audio.');
      }

      if (audioBuffer.length > MAX_AUDIO_SIZE) {
        throw new Error('El audio convertido supera el límite permitido.');
      }

      // Reconocer canción.
      const acrResult = await identifySong(audioBuffer);
      const song = formatSong(acrResult.song);

      // Buscar portada.
      const coverBuffer = await getCoverBuffer(acrResult, song);
      const caption = createCaption(song);

      // Enviar portada junto con los datos.
      if (coverBuffer) {
        await ctx.sock.sendMessage(
          ctx.chat,
          {
            image: coverBuffer,
            caption
          },
          {
            quoted: ctx.rawMsg
          }
        );
      } else {
        await ctx.reply(caption);
      }

      console.log(
        `[SHAZAM] Canción reconocida: ${song.title} - ${song.artists}`
      );

    } catch (error) {
      console.error('[SHAZAM] Error:', error);

      const message = error?.message || 'Error desconocido';

      await ctx.reply(
        `❌ *No se pudo reconocer la canción.*\n\n${message}`
      );

    } finally {
      if (tempDir) {
        await fs.rm(tempDir, {
          recursive: true,
          force: true
        }).catch(() => {});
      }
    }
  });
