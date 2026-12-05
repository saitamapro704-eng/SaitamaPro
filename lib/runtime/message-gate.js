import { trackActivity, flushActivity } from '../database/db.js';
import { Soul } from '../../soul.js';
import { ZenConfig } from '../../zen.config.js';
import { shouldSubBotIgnoreGroupMessage } from './subbot-policy.js';
import { getButtonReply } from '../messaging/interactions.js';

const MAX_MESSAGE_AGE_SECONDS = 120;
const PROCESSED_MESSAGE_TTL_MS = 10 * 60 * 1000;
const processedMessages = new Map();

const getMessageKey = (msg) => [
  msg.key.remoteJid || '',
  msg.key.participant || msg.key.participantAlt || '',
  msg.key.id || ''
].join(':');

const alreadyProcessed = (msg) => {
  const key = getMessageKey(msg);
  if (!key || key.endsWith('::')) return false;
  if (processedMessages.has(key)) return true;

  processedMessages.set(key, Date.now());
  const timer = setTimeout(
    () => processedMessages.delete(key),
    PROCESSED_MESSAGE_TTL_MS
  );
  timer.unref?.();
  return false;
};

const toNumber = (timestamp) => (
  typeof timestamp === 'object' && timestamp !== null
    ? Number(timestamp.toString())
    : Number(timestamp)
);

const isStale = (msg) => {
  if (!msg.messageTimestamp) return false;
  return Math.floor(Date.now() / 1000) - toNumber(msg.messageTimestamp) > MAX_MESSAGE_AGE_SECONDS;
};

const getCommandBody = (sock, msg) => {
  let parsed = null;

  try {
    parsed = sock.parseMessage(msg);
  } catch (error) {
    if (process.env.DEBUG) {
      console.debug('[message-gate] Error parseMessage:', error);
    }
  }

  let button = null;

  try {
    button = getButtonReply(msg);
  } catch (error) {
    if (process.env.DEBUG) {
      console.debug('[message-gate] Error getButtonReply:', error);
    }
  }

  const candidates = [
    button?.id,
    button?.selectedRowId,
    button?.selectedId,
    parsed?.buttonId,
    parsed?.text
  ];

  return candidates.find(
    (value) => typeof value === 'string' &&
      value.trim().startsWith(ZenConfig.prefix)
  )?.trim() || '';
};

const isPrimaryControlMessage = (sock, msg) => {
  const body = getCommandBody(sock, msg);
  if (!body) return false;

  const command = body
    .slice(ZenConfig.prefix.length)
    .split(/\s+/)[0]
    .toLowerCase();

  return ['setprimary', 'primary', 'primario'].includes(command);
};

const isCommandMessage = (sock, msg) => {
  return Boolean(getCommandBody(sock, msg));
};

export const createMessageGate = (
  sock,
  { allowFromMe = false } = {}
) => async (event) => {
  const msg = event;

  if (!msg?.key || !msg.message) return;

  if (msg.key.fromMe) {
    if (!allowFromMe && !ZenConfig.publicBotMode) return;
    if (sock.sentCache?.get(msg.key.id)) return;
  }

  const commandMessage = isCommandMessage(sock, msg);

  if (alreadyProcessed(msg)) return;

  if (!commandMessage) {
    void trackActivity(sock, msg).catch((error) => {
      console.error('[trackActivity] Error:', error);
    });
    return;
  }

  if (isStale(msg)) {
    if (process.env.DEBUG) {
      console.log('[soul] Mensaje ignorado por antigüedad');
    }
    return;
  }

  if (
    !isPrimaryControlMessage(sock, msg) &&
    await shouldSubBotIgnoreGroupMessage(sock, msg.key.remoteJid)
  ) {
    if (process.env.DEBUG) {
      console.log('[subbot-policy] Mensaje ignorado: el bot principal está en el grupo');
    }
    return;
  }

  try {
    await sock.readMessages([msg.key]);
  } catch (error) {
    if (process.env.DEBUG) {
      console.debug('[readMessages] Error:', error);
    }
  }

  try {
    await trackActivity(sock, msg);
    await flushActivity();
  } catch (error) {
    console.error('[trackActivity] Error:', error);
  }

  try {
    await Soul.handleMessage(sock, msg);
  } catch (error) {
    console.error('[handleMessage] Error:', error);
  }
};
