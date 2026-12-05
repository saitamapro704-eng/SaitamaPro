import fs from 'fs';
import { join } from 'path';

const GLOBAL_TMP = join(process.cwd(), 'tmp');
fs.mkdirSync(GLOBAL_TMP, { recursive: true });
process.env.TMPDIR = GLOBAL_TMP;
process.env.TEMP = GLOBAL_TMP;
process.env.TMP = GLOBAL_TMP;

export const ZenConfig = {
  prefix: '.',
  botName: '༺═ SAITAMABOT PRO ═༻',
  ownerName: process.env.OWNER_NAME || 'SaitamaDev',
  ownerInstagram: 'axelix09',
  ownerNumbers: [], // Configurá acá los números autorizados.
  botPhoneNumber: '51991579415', // Vacío para pedir el número al iniciar.
  publicBotMode: true,
  newsletterJid: process.env.NEWSLETTER_JID || '120363408885875268@newsletter',
  newsletterName: process.env.NEWSLETTER_NAME || 'SAITAMABOT PRO • CANAL OFICIAL',
  channelUrl: process.env.NEWSLETTER_URL || 'https://whatsapp.com/channel/0029VbCqH9V1Hspq4A7tm726',
  
  subbotLimit: 15,

  // Proveedores API configurables. No se activan sin URL/credenciales válidas.
  apis: {
    delirius: { baseURL: process.env.DELIRIUS_API_BASE || '', apiKey: process.env.DELIRIUS_API_KEY || '' },
    shilpy: { baseURL: process.env.SHILPY_API_BASE || '', apiKey: process.env.SHILPY_API_KEY || '' },
    acrcloud: { host: process.env.ACRCLOUD_HOST || '', accessKey: process.env.ACRCLOUD_ACCESS_KEY || '', accessSecret: process.env.ACRCLOUD_ACCESS_SECRET || '' }
  },
  holiday: { timezone: 'America/Lima', startMonth: 12, startDay: 11, endMonth: 1, endDay: 10 },

  economy: {
    xpMin: 15,
    xpMax: 30
  },

  nsfwEnabled: true,
  devMode: true,

  currencies: {
    zencoins: { name: 'GenosCoins', emoji: '◆' },
    kogen: { name: 'SaitamaPoints', emoji: '✦' },
    lux: { name: 'Lux', emoji: '✵' }
  },

  emojis: {
    success: '✨',
    error: '⚠️',
    loading: '⏳',
    levelUp: '👑',
    lock: '🔒',
    group: '👥',
    private: '💬',
    admin: '🛡️',
    botAdmin: '🤖',
    nsfw: '🔞',
    register: '📜',
    welcome: '✨'
  }
};
