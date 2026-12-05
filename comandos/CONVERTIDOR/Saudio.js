import { ZenCommand } from '../../lib/core/factory.js';
import { ZenConfig } from '../../zen.config.js';
import { createSoundSticker } from '../../lib/media/sound-sticker.js';

const unwrap = (message) => {
  let current = message;

  for (let i = 0; i < 10 && current; i++) {
    const wrapper = [
      'ephemeralMessage',
      'viewOnceMessage',
      'viewOnceMessageV2',
      'viewOnceMessageV2Extension',
      'documentWithCaptionMessage'
    ].find(key => current[key]?.message);

    if (!wrapper) break;
    current = current[wrapper].message;
  }

  return current || {};
};

const findQuoted = (message) => {
  const unwrapped = unwrap(message);

  for (const value of Object.values(unwrapped)) {
    if (value?.contextInfo?.quotedMessage) {
      return value.contextInfo.quotedMessage;
    }
  }

  return null;
};

export default new ZenCommand('saudio')
  .addAlias('stikeraudio', 'soundsticker')
  .setCooldown(3)
  .setCategory('convertidores')
  .requireRegistration()
  .setUsage('(responder a un video)')
  .onExecute(async (ctx) => {
    const quoted = findQuoted(ctx.rawMsg.message);

    if (!quoted) {
      await ctx.react('⚠️');
      return ctx.reply(
        `『 ⚠️ 』 *VIDEO REQUERIDO*\n\n` +
        `> Responde directamente a un video con audio.\n` +
        `> _Ejemplo: ${ZenConfig.prefix}saudio_`
      );
    }

    const source = unwrap(quoted);
    const video = source.videoMessage;

    if (!video) {
      await ctx.react('⚠️');
      return ctx.reply(
        `『 ⚠️ 』 *FORMATO NO SOPORTADO*\n\n` +
        `> El mensaje citado debe contener un video.`
      );
    }

    if (Number(video.seconds || 0) > 9.5) {
      await ctx.react('⚠️');
      return ctx.reply(
        `『 ⚠️ 』 *VIDEO MUY LARGO*\n\n` +
        `> El video debe durar como máximo 9,5 segundos.`
      );
    }

    await ctx.react('⏳');

    let phase = 'descarga';

    try {
      // Descargar usando el mensaje completo, igual que el comando sticker.
      const buffer = Buffer.from(
        await ctx.sock.downloadMedia(source, 'video')
      );

      if (!buffer || buffer.length < 32) {
        throw new Error('La descarga del video está vacía.');
      }

      phase = 'conversión';

      const { sticker, audio } = await createSoundSticker(buffer);

      if (!sticker?.length || !audio?.length) {
        throw new Error('No se generaron ambos archivos multimedia.');
      }

      phase = 'subida';

      const [stickerUpload, audioUpload] = await Promise.all([
        ctx.sock.uploadMedia(sticker, 'sticker'),
        ctx.sock.uploadMedia(audio, 'audio')
      ]);

      const timestamp = Math.floor(Date.now() / 1000);

      phase = 'envío';

      const message = {
        audioStickerMessage: {
          message: {
            stickerMessage: {
              url: stickerUpload.url,
              directPath: stickerUpload.directPath,
              mediaKey: stickerUpload.mediaKey,
              mimetype: 'image/webp',
              fileSha256: stickerUpload.fileSha256,
              fileEncSha256: stickerUpload.fileEncSha256,
              fileLength: stickerUpload.fileLength,
              mediaKeyTimestamp: timestamp,
              width: 512,
              height: 512,
              isAnimated: true,
              emojis: '🔊',
              audioMessage: {
                url: audioUpload.url,
                directPath: audioUpload.directPath,
                mediaKey: audioUpload.mediaKey,
                mimetype: 'audio/ogg; codecs=opus',
                fileSha256: audioUpload.fileSha256,
                fileEncSha256: audioUpload.fileEncSha256,
                fileLength: audioUpload.fileLength,
                mediaKeyTimestamp: timestamp,
                seconds: Math.max(
                  1,
                  Math.ceil(Number(video.seconds || 1))
                ),
                ptt: false
              }
            }
          }
        }
      };

      await ctx.sock.deliver(ctx.chat, message, {
        mediaType: 'sticker',
        waitAck: true
      });

      await ctx.react('✅');

    } catch (error) {
      console.error(
        `[SAUDIO] Fallo en ${phase}:`,
        error?.stack || error
      );

      await ctx.react('❌');

      return ctx.reply(
        `『 ❌ 』 *ERROR AL CREAR STICKER CON AUDIO*\n\n` +
        `> Falló la etapa: ${phase}.\n` +
        `> Revisa el registro de Termux.`
      );
    }
  });
