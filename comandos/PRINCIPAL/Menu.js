import { fileURLToPath } from 'node:url';
import { ZenCommand } from '../../lib/core/factory.js';
import { Soul } from '../../soul.js';
import { ZenConfig } from '../../zen.config.js';
import { getEngineName } from '../../lib/database/db.js';
import { getMenuQuoted } from '../../lib/messaging/fakeQuoted.js';
import { seasonalFrame } from '../../lib/seasonal.js';

const MENU_VIDEO_PATH = fileURLToPath(
  new URL('../../assets/menu.mp4', import.meta.url)
);

let menuVideoHeaderPromise = null;

async function getMenuVideoHeader(ctx) {
  if (!menuVideoHeaderPromise) {
    menuVideoHeaderPromise = (async () => {
      const uploaded = await ctx.sock.uploadMediaFile(
        MENU_VIDEO_PATH,
        'video'
      );

      if (
        !uploaded?.url ||
        !uploaded?.directPath ||
        !uploaded?.mediaKey
      ) {
        throw new Error('No se pudo preparar el video del menú');
      }

      return {
        hasMediaAttachment: true,
        videoMessage: {
          url: uploaded.url,
          directPath: uploaded.directPath,
          mediaKey: uploaded.mediaKey,
          mimetype: 'video/mp4',
          gifPlayback: true,
          fileEncSha256: uploaded.fileEncSha256,
          fileSha256: uploaded.fileSha256,
          fileLength: uploaded.fileLength,
          mediaKeyTimestamp: Math.floor(Date.now() / 1000)
        }
      };
    })().catch(error => {
      menuVideoHeaderPromise = null;
      throw error;
    });
  }

  return menuVideoHeaderPromise;
}

async function sendMenuMessage(ctx, options) {
  try {
    const header = await getMenuVideoHeader(ctx);

    return await ctx.sock.sendButtons(ctx.chat, {
      ...options,
      header
    });
  } catch (error) {
    console.error('[MENU] Error enviando menú con video:', error);

    // Si falla el video, se conserva el menú y sus botones.
    return ctx.sock.sendButtons(ctx.chat, options);
  }
}

const READ_MORE = String.fromCharCode(8206).repeat(4000);

const CATEGORIA_INFO = {
  rpg:           { nombre: '⚔️ RPG Y AVENTURA', emoji: '⚔️' },
  eco:           { nombre: '💰 ECONOMÍA', emoji: '💰' },
  granja:        { nombre: '🌾 GRANJA / CULTIVOS', emoji: '🌾' },
  juegos:        { nombre: '🎮 MINIJUEGOS', emoji: '🎮' },
  ia:            { nombre: '🤖 INTELIGENCIA ARTIFICIAL', emoji: '🤖' },
  tools:         { nombre: '🔧 HERRAMIENTAS', emoji: '🔧' },
  anime:         { nombre: '🎌 ANIME / OTAKU', emoji: '🎌' },
  imagenes:      { nombre: '🖼️ IMÁGENES', emoji: '🖼️' },
  descargas:     { nombre: '📥 DESCARGAS', emoji: '📥' },
  busquedas:     { nombre: '🔍 BÚSQUEDAS', emoji: '🔍' },
  convertidores: { nombre: '🔄 CONVERTIDORES', emoji: '🔄' },
  social:        { nombre: '❤️ SOCIAL Y CITAS', emoji: '❤️' },
  group:         { nombre: '👥 GESTIÓN DE GRUPOS', emoji: '👥' },
  registro:      { nombre: '👤 REGISTRO', emoji: '👤' },
  info:          { nombre: 'ℹ️ INFORMACIÓN', emoji: 'ℹ️' },
  owner:         { nombre: '👑 OWNER / DUEÑO', emoji: '👑' },
  nsfw:          { nombre: '🔞 CONTENIDO +18', emoji: '🔞' },
  jadibot:       { nombre: '🤖 SUB-BOTS', emoji: '🤖' },
  otros:         { nombre: '📦 OTROS COMANDOS', emoji: '📦' }
};

const getGreetingText = () => {
  const hour = new Date().getHours();

  if (hour >= 5 && hour < 12) return 'BUENOS DÍAS';
  if (hour >= 12 && hour < 20) return 'BUENAS TARDES';

  return 'BUENAS NOCHES';
};

const formatUptime = () => {
  const seconds = process.uptime();
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);

  const parts = [];

  if (d > 0) parts.push(`${d}d`);

  parts.push(`${h}h`);
  parts.push(`${m}m`);

  return parts.join(' ');
};

const normalizeCategory = (catName) => {
  const normalized = (catName || '')
    .toLowerCase()
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (CATEGORIA_INFO[normalized]) return normalized;

  const manualMap = {
    general: 'info',
    informacion: 'info',
    economia: 'eco',
    perfil: 'registro',
    citas: 'social',
    dev: 'owner',
    grupos: 'group',
    games: 'juegos',
    aventura: 'rpg',
    caza: 'rpg',
    mineria: 'rpg',
    pesca: 'rpg',
    download: 'descargas',
    herramientas: 'tools',
    ai: 'ia'
  };

  return manualMap[normalized] || 'otros';
};

const formatCommandLine = (prefix, cmd) => {
  const usage = cmd.usage ? ` ${cmd.usage}` : '';
  return `${prefix}${cmd.name}${usage}`;
};

function getCategoriesMap(groupDb) {
  const categories = {};

  Soul.commands.forEach((cmd) => {
    if (cmd.hidden) return;

    const key = normalizeCategory(cmd.categoryName);

    if (groupDb?.disabledCategories?.includes(key)) return;
    if (groupDb?.disabledCmds?.includes(cmd.name)) return;

    if (!categories[key]) categories[key] = [];

    if (cmd.name === 'reaccion' && cmd.aliases?.length) {
      cmd.aliases.forEach(alias => {
        if (groupDb?.disabledCmds?.includes(alias)) return;

        categories[key].push({
          name: alias,
          usage: cmd.usage
        });
      });
    } else {
      categories[key].push(cmd);
    }
  });

  return categories;
}

async function getFullMenuText(ctx) {
  const user = await ctx.getUser();
  const groupDb = await ctx.getGroup();
  const dbEngine = getEngineName();
  const categories = getCategoriesMap(groupDb);

  const totalCmds = Object.values(categories)
    .reduce((acc, cmds) => acc + cmds.length, 0);

  const uptime = formatUptime();
  const senderNum = ctx.sender.split('@')[0].replace(/\D/g, '');
  const greetingText = getGreetingText();

  const nextLevelXP = (user.level || 1) * 150;
  const streak = user.streak || 0;

  const lines = [
    `${seasonalFrame()}\n@${senderNum} • ${greetingText}`,
    `ᓚ₍⑅^..^₎ ${greetingText} ♡`,
    '',
    '╭─〔 PERFIL 〕',
    `☾₊ ⊹ Nivel ${user.level || 1}`,
    `☾₊ ⊹ ${user.role || 'Iniciado V'}`,
    `☾₊ ⊹ ${user.xp || 0}/${nextLevelXP} XP`,
    `☾₊ ⊹ ${streak} días`,
    '╰──────────────────',
    '╭─〔 SISTEMA 〕',
    `☾₊ ⊹ ${totalCmds} Comandos`,
    `☾₊ ⊹ ${dbEngine}`,
    `☾₊ ⊹ ${uptime}`,
    '╰──────────────────'
  ];

  return lines.join('\n');
}

async function getCompleteCommandsText(ctx) {
  await ctx.getUser();

  const groupDb = await ctx.getGroup();
  const categories = getCategoriesMap(groupDb);
  const prefix = ZenConfig.prefix;

  const lines = [
    '·͙*̩̩͙˚̩̥̩̥*̩̩̥͙ 𝐒𝐀𝐈𝐓𝐀𝐌𝐀𝐁𝐎𝐓 𝐏𝐑𝐎 • 𝐌𝐄𝐍Ú 𝐂𝐎𝐌𝐏𝐋𝐄𝐓𝐎 *̩̩̥͙˚̩̥̩̥*̩̩͙',
    '> Lista general de comandos activos',
    READ_MORE,
    ''
  ];

  const catKeys = Object.keys(categories).sort();

  catKeys.forEach((key) => {
    const info = CATEGORIA_INFO[key] || {
      nombre: key.toUpperCase(),
      emoji: '📦'
    };

    const cmdCount = categories[key].length;

    lines.push(`༺━━ 『 ${info.nombre} 』 ━━༻ [${cmdCount}]`);

    categories[key].forEach((cmd) => {
      lines.push(`  ⋆｡˚ \`${formatCommandLine(prefix, cmd)}\``);
    });

    lines.push('');
  });

  lines.push('༺══════════════════༻');

  return lines.join('\n');
}

async function drawCategoryMenu(ctx, key) {
  const groupDb = await ctx.getGroup();

  if (groupDb?.disabledCategories?.includes(key)) return;

  const info = CATEGORIA_INFO[key] || {
    nombre: key.toUpperCase(),
    emoji: '📦'
  };

  await ctx.react(info.emoji);

  const categories = getCategoriesMap(groupDb);
  const cmds = categories[key];

  if (!cmds || !cmds.length) {
    return ctx.reply(
      `⚠️ Uy, no hay comandos registrados en *${info.nombre}* 🥲`
    );
  }

  const prefix = ZenConfig.prefix;
  const user = await ctx.getUser();
  const pushName = ctx.rawMsg.pushName || user.name || 'Usuario';
  const menuQuoted = getMenuQuoted(ctx.sender, pushName);

  const lines = [
    `༺══〔 ${info.nombre} 〕══༻`,
    '',
    `₍ᐢ..ᐢ₎ Comandos en sección: *${cmds.length}*`,
    `˗ˏˋ ✦ ˎˊ˗ Prefijo asignado: \`[ ${prefix} ]\``,
    '',
    '╰────── ✦ ──────╯',
    '',
    '◆ *COMANDOS DISPONIBLES*',
    ''
  ];

  cmds.forEach((cmd) => {
    lines.push(`  ⋆｡˚ ☁︎ \`${formatCommandLine(prefix, cmd)}\``);
  });

  lines.push('');
  lines.push('╰────── ✦ ──────╯');
  lines.push('_SAITAMABOT PRO • Menú principal_');

  return sendMenuMessage(ctx, {
    text: lines.join('\n'),
    footer: ZenConfig.botName,
    quoted: menuQuoted,
    buttons: [
      {
        type: 'quick_reply',
        text: 'Regresar al menú',
        id: `${prefix}menu`
      },
      {
        type: 'cta_url',
        text: 'Canal oficial',
        url: ZenConfig.channelUrl
      }
    ]
  });
}

async function sendMenuWithPicker(ctx) {
  const prefix = ZenConfig.prefix;
  const groupDb = await ctx.getGroup();
  const categories = getCategoriesMap(groupDb);
  const user = await ctx.getUser();
  const pushName = ctx.rawMsg.pushName || user.name || 'Usuario';
  const menuQuoted = getMenuQuoted(ctx.sender, pushName);
  const fullMenuText = await getFullMenuText(ctx);

  const categoryRows = Object.keys(categories)
    .filter((key) =>
      categories[key].length > 0 &&
      !groupDb?.disabledCategories?.includes(key)
    )
    .map((key) => {
      const info = CATEGORIA_INFO[key] || {
        nombre: key.toUpperCase(),
        emoji: '📦'
      };

      return {
        id: `${prefix}menu ${key}`,
        title: info.nombre,
        description: `${categories[key].length} comandos disponibles`
      };
    });

  const buttons = [
    {
      type: 'single_select',
      title: 'Menú categorías',
      sections: [
        {
          title: 'Seleccionar categoría',
          rows: categoryRows
        }
      ]
    },
    {
      type: 'quick_reply',
      text: 'Abrir menú completo',
      id: `${prefix}menu all`
    },
    {
      type: 'cta_url',
      text: 'Canal oficial',
      url: ZenConfig.channelUrl
    }
  ];

  const messageParamsJson = JSON.stringify({
    bottom_sheet: {
      in_thread_buttons_limit: 0,
      list_title: 'Categorías',
      button_title: 'Abrir menú'
    }
  });

  return sendMenuMessage(ctx, {
    text: fullMenuText,
    footer: ZenConfig.botName,
    quoted: menuQuoted,
    buttons,
    messageParamsJson
  });
}

export default new ZenCommand('menu')
  .addAlias('help', 'comandos')
  .setCooldown(5)
  .setCategory('General')
  .onExecute(async (ctx) => {
    await ctx.react('✨');

    const [sub] = ctx.args;
    const key = sub?.toLowerCase();

    if (!key) {
      return sendMenuWithPicker(ctx);
    }

    if (key === 'all' || key === 'completo' || key === 'full') {
      const user = await ctx.getUser();
      const pushName = ctx.rawMsg.pushName || user.name || 'Usuario';
      const menuQuoted = getMenuQuoted(ctx.sender, pushName);
      const completeText = await getCompleteCommandsText(ctx);

      return sendMenuMessage(ctx, {
        text: completeText,
        footer: ZenConfig.botName,
        quoted: menuQuoted,
        buttons: [
          {
            type: 'quick_reply',
            text: 'Regresar al menú',
            id: `${ZenConfig.prefix}menu`
          },
          {
            type: 'cta_url',
            text: 'Canal oficial',
            url: ZenConfig.channelUrl
          }
        ]
      });
    }

    const normalized = normalizeCategory(key);

    if (CATEGORIA_INFO[normalized]) {
      return drawCategoryMenu(ctx, normalized);
    }

    return sendMenuWithPicker(ctx);
  });
