'use strict';

window.LYRA_PUBLIC_MODE = document.documentElement.dataset.public === '1';

/* ==========================================================================
   Lyra — core
   Shared state, API transport, formatting, auth, routing, and realtime.
   ========================================================================== */

const THEMES = [
  { id: 'midnight', name: 'Midnight', note: 'Deep navy, violet glow' },
  { id: 'carbon', name: 'Carbon', note: 'True black, high contrast' },
  { id: 'daylight', name: 'Daylight', note: 'Clean light workspace' },
  { id: 'frost', name: 'Frost', note: 'Cool light, arctic blue' },
  { id: 'sakura', name: 'Sakura', note: 'Plum and blossom' },
  { id: 'ember', name: 'Ember', note: 'Warm charcoal and fire' },
];

const DEFAULT_SETTINGS = {
  theme: 'midnight',
  accent: '#7c5cff',
  density: 'cozy',
  fontScale: 'm',
  showMembers: true,
  notifications: true,
  sounds: false,
};

const STATUS_LABELS = {
  online: 'Online',
  idle: 'Idle',
  dnd: 'Do Not Disturb',
  invisible: 'Invisible',
  offline: 'Offline',
};

const STATUS_ORDER = ['online', 'idle', 'dnd', 'invisible', 'offline'];
const AVATAR_COLORS = ['aurora', 'ocean', 'rose', 'forest', 'sunset', 'mint', 'violet', 'ember'];
const FONT_SCALES = { s: 0.94, m: 1, l: 1.08 };

const state = {
  ready: false,
  connection: 'offline',
  me: null,
  settings: { ...DEFAULT_SETTINGS },
  server: { perks: { features: [] }, uploadLimit: 4 * 1024 * 1024 * 1024 },
  guilds: [],
  dms: [],
  friends: { accepted: [], incoming: [], outgoing: [] },
  emojis: [],
  route: { kind: 'home', tab: 'friends' },
  activeChannelId: null,
  activeThreadId: null,
  messages: new Map(),
  hasMore: new Map(),
  threads: new Map(),
  channelIndex: new Map(),
  guildIndex: new Map(),
  userIndex: new Map(),
  typing: new Map(),
  voice: {
    channelId: null,
    guildId: null,
    participants: [],
    muted: false,
    deafened: false,
    video: false,
    sharing: false,
    connecting: false,
    localStream: null,
    cameraStream: null,
    screenStream: null,
    iceServers: [],
    peers: new Map(),
    speaking: false,
  },
  ui: {
    replyTo: null,
    editing: null,
    pendingFile: null,
    pendingUpload: null,
    threadListOpen: false,
    memberPaneOpen: null,
    modalOpen: false,
    sidebarCollapsed: new Set(),
    lastRoute: null,
    typingTimers: new Map(),
    uploadXhr: null,
  },
};

/* ================================= utils ================================= */

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[ch]));

const icon = (name, cls = '') => `<svg class="icon ${cls}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const escapeRegExp = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function initialsOf(name) {
  const words = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

function statusClass(user) {
  if (!user) return 'offline';
  if (user.id === state.me?.id) {
    return STATUS_LABELS[user.status] ? user.status : 'online';
  }
  if (user.online === false) return 'offline';
  return STATUS_LABELS[user.status] && user.status !== 'offline' ? user.status : 'online';
}

function presenceLabel(user) {
  if (!user) return 'Offline';
  const status = statusClass(user);
  if (status === 'offline' && user.lastSeen) return `Last seen ${relativeTime(user.lastSeen)}`;
  return STATUS_LABELS[status] || 'Offline';
}

function avatarHtml(user, size = 'md', options = {}) {
  if (!user) {
    return `<span class="avatar grad-violet ${size}">?</span>`;
  }
  const color = AVATAR_COLORS.includes(user.avatarColor) ? user.avatarColor : 'violet';
  const inner = user.avatarFileId
    ? `<img src="/api/files/${encodeURIComponent(user.avatarFileId)}" alt="" loading="lazy">`
    : esc(initialsOf(user.name));
  const dot = options.status ? `<span class="status-dot ${statusClass(user)}"></span>` : '';
  return `<span class="avatar grad-${color} ${size} ${options.className || ''}" title="${esc(user.name || '')}">${inner}${dot}</span>`;
}

function guildAvatarHtml(guild, size = 'md', options = {}) {
  if (!guild) return `<span class="avatar grad-violet guild-icon ${size}">?</span>`;
  const color = AVATAR_COLORS.includes(guild.iconColor) ? guild.iconColor : 'violet';
  const inner = guild.iconFileId
    ? `<img src="/api/files/${encodeURIComponent(guild.iconFileId)}" alt="" loading="lazy">`
    : esc(initialsOf(guild.name));
  return `<span class="avatar guild-icon grad-${color} ${size} ${options.className || ''}" title="${esc(guild.name || '')}">${inner}</span>`;
}

function dmAvatarHtml(dm, size = 'md', options = {}) {
  if (dm?.peer) return avatarHtml(dm.peer, size, { ...options, status: options.status !== false });
  const color = AVATAR_COLORS.includes(dm?.avatarColor) ? dm.avatarColor : 'violet';
  return `<span class="avatar grad-${color} ${size} ${options.className || ''}">${esc(initialsOf(dm?.name || 'Group'))}</span>`;
}

function formatTime(timestamp) {
  if (!timestamp) return '';
  return new Date(timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatFullTime(timestamp) {
  if (!timestamp) return '';
  return new Date(timestamp).toLocaleString([], {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}

function startOfDay(timestamp) {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function dayKey(timestamp) {
  return startOfDay(timestamp);
}

function formatDay(timestamp) {
  const day = startOfDay(timestamp);
  const today = startOfDay(Date.now());
  const diff = Math.round((today - day) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  const date = new Date(timestamp);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString([], { month: 'long', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}

function relativeTime(timestamp) {
  if (!timestamp) return 'a while ago';
  const diff = Date.now() - Number(timestamp);
  if (diff < 45_000) return 'just now';
  if (diff < 3_600_000) return `${Math.max(1, Math.round(diff / 60_000))}m ago`;
  if (diff < 86_400_000) return `${Math.max(1, Math.round(diff / 3_600_000))}h ago`;
  if (diff < 7 * 86_400_000) return `${Math.max(1, Math.round(diff / 86_400_000))}d ago`;
  return formatFullTime(timestamp).replace(/,?\s\d{1,2}:\d{2}\s[AP]M$/i, '');
}

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let size = value / 1024;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }
  return `${size >= 10 ? Math.round(size) : size.toFixed(1)} ${units[index]}`;
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours) return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

function plural(count, one, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`;
}

const isImage = (mime) => /^image\//i.test(mime || '');
const isVideo = (mime) => /^video\//i.test(mime || '');
const isAudio = (mime) => /^audio\//i.test(mime || '');

function fileIcon(mime, name = '') {
  if (isImage(mime)) return 'image';
  if (isVideo(mime)) return 'video';
  if (isAudio(mime)) return 'volume';
  if (/\.(zip|rar|7z|tar|gz)$/i.test(name || '')) return 'database';
  return 'file';
}

function shortPreview(text, max = 120) {
  const clean = String(text || '')
    .replace(/<@[^>]+>/g, '@user')
    .replace(/<#[^>]+>/g, '#channel')
    .replace(/:[a-z0-9_]{2,32}:/gi, ':emoji:')
    .replace(/```[\s\S]*?```/g, '[code]')
    .replace(/[`*_~|>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

function debounce(fn, wait = 180) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

function throttle(fn, wait = 500) {
  let last = 0;
  let timer = null;
  let pending = null;
  const run = () => {
    last = Date.now();
    timer = null;
    if (pending) {
      const args = pending;
      pending = null;
      fn(...args);
    }
  };
  return (...args) => {
    pending = args;
    const remaining = wait - (Date.now() - last);
    if (remaining <= 0) run();
    else if (!timer) timer = setTimeout(run, remaining);
  };
}

function scrollIntoViewIfNeeded(element) {
  if (!element) return;
  const rect = element.getBoundingClientRect();
  if (rect.top < 0 || rect.bottom > window.innerHeight) element.scrollIntoView({ block: 'nearest' });
}

function sortedBy(items, selector) {
  return [...items].sort(selector);
}

/* ================================ markdown =============================== */

let cachedEmojiMap = new Map();
let cachedGuildChannelNames = { guildId: null, map: new Map() };

function emojiMap() {
  return cachedEmojiMap;
}

function refreshEmojiMap() {
  cachedEmojiMap = new Map(state.emojis.map((emoji) => [emoji.name, emoji]));
}

function guildChannelNameMap(guild) {
  if (!guild) return new Map();
  if (cachedGuildChannelNames.guildId === guild.id) return cachedGuildChannelNames.map;
  const map = new Map(guild.channels.filter((channel) => channel.type !== 'voice').map((channel) => [channel.name, channel]));
  cachedGuildChannelNames = { guildId: guild.id, map };
  return map;
}

function inlineMarkdown(value, context = {}) {
  let text = String(value ?? '');
  const stash = [];
  const put = (html) => {
    stash.push(html);
    return `\u0000${stash.length - 1}\u0000`;
  };

  // Links first, so their URLs are not treated as mentions or emoji.
  text = text.replace(/(https?:\/\/[^\s<]+)/g, (match) => {
    let url = match;
    let tail = '';
    const trailing = url.match(/[.,!?;:)\]]+$/);
    if (trailing) {
      tail = trailing[0];
      url = url.slice(0, -tail.length);
    }
    return put(`<a href="${url}" target="_blank" rel="noopener noreferrer nofollow">${url}</a>`) + tail;
  });

  // Custom emoji.
  text = text.replace(/:([a-z0-9_]{2,32}):/gi, (match, name) => {
    const emoji = emojiMap().get(name.toLowerCase());
    if (!emoji) return match;
    return `<img class="emoji-img" src="/api/files/${encodeURIComponent(emoji.fileId)}" alt=":${esc(emoji.name)}:" title=":${esc(emoji.name)}:">`;
  });

  // <@user> mentions.
  text = text.replace(/&lt;@([a-zA-Z0-9_]+)&gt;/g, (match, userId) => {
    const user = state.userIndex.get(userId);
    if (!user) return match;
    const me = user.id === state.me?.id ? ' me' : '';
    return `<span class="mention${me}" data-action="mention" data-user-id="${esc(user.id)}">@${esc(user.username)}</span>`;
  });

  // @username mentions.
  text = text.replace(/(^|[\s(])@([a-zA-Z0-9_.-]{2,32})/g, (match, prefix, username) => {
    if (username === 'everyone' || username === 'here') {
      return `${prefix}<span class="mention me" data-action="mention-everyone">@${username}</span>`;
    }
    const user = [...state.userIndex.values()].find((candidate) => candidate.username?.toLowerCase() === username.toLowerCase());
    if (!user) return match;
    const me = user.id === state.me?.id ? ' me' : '';
    return `${prefix}<span class="mention${me}" data-action="mention" data-user-id="${esc(user.id)}">@${esc(user.username)}</span>`;
  });

  // #channel links.
  if (context.guild) {
    const names = guildChannelNameMap(context.guild);
    text = text.replace(/(^|[\s(])#([a-z0-9][a-z0-9-]{0,31})/g, (match, prefix, name) => {
      const channel = names.get(name);
      if (!channel) return match;
      return `${prefix}<span class="channel-ref" data-action="channel-ref" data-channel-id="${esc(channel.id)}">#${esc(channel.name)}</span>`;
    });
  }

  // Spoilers.
  text = text.replace(/\|\|([\s\S]+?)\|\|/g, (match, inner) => `<span class="spoiler" data-action="spoiler">${inner}</span>`);

  // Bold, underline, strikethrough.
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/__([^_]+)__/g, '<u>$1</u>');
  text = text.replace(/~~([^~]+)~~/g, '<s>$1</s>');

  // Italic (avoid bold leftovers).
  text = text.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');

  // Restore placeholders.
  let guard = 0;
  while (text.includes('\u0000') && guard < 12) {
    text = text.replace(/\u0000(\d+)\u0000/g, (match, index) => stash[Number(index)] ?? match);
    guard += 1;
  }
  return text;
}

function renderMarkdown(raw, context = {}) {
  let text = esc(String(raw ?? ''));
  const stash = [];
  const put = (html) => {
    stash.push(html);
    return `\u0000${stash.length - 1}\u0000`;
  };

  // Fenced code.
  text = text.replace(/```([a-zA-Z0-9+#._-]*)\n?([\s\S]*?)```/g, (match, lang, code) => put(`<pre><code data-lang="${esc(lang)}">${code.replace(/\n$/, '')}</code></pre>`));
  // Inline code.
  text = text.replace(/`([^`\n]+)`/g, (match, code) => put(`<code>${code}</code>`));

  const lines = text.split('\n');
  const pieces = [];
  let quote = [];
  const flushQuote = () => {
    if (!quote.length) return;
    pieces.push({ block: true, html: `<blockquote>${quote.join('<br>')}</blockquote>` });
    quote = [];
  };

  for (const line of lines) {
    if (/^&gt;\s?/.test(line)) {
      quote.push(inlineMarkdown(line.replace(/^&gt;\s?/, ''), context));
      continue;
    }
    flushQuote();
    const heading = line.match(/^(#{1,3})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      pieces.push({ block: true, html: `<div class="md-h${level}">${inlineMarkdown(heading[2], context)}</div>` });
    } else {
      pieces.push({ block: false, html: inlineMarkdown(line, context) });
    }
  }
  flushQuote();

  let html = '';
  for (let index = 0; index < pieces.length; index += 1) {
    if (index > 0 && !pieces[index].block && !pieces[index - 1].block) html += '<br>';
    html += pieces[index].html;
  }

  let guard = 0;
  while (html.includes('\u0000') && guard < 12) {
    html = html.replace(/\u0000(\d+)\u0000/g, (match, index) => stash[Number(index)] ?? match);
    guard += 1;
  }
  return html;
}

function messageMentionsMe(message) {
  if (!message || !state.me) return false;
  const text = String(message.text || '');
  return text.includes(`<@${state.me.id}>`)
    || new RegExp(`(^|[\\s(])@${escapeRegExp(state.me.username)}(?![\\w.-])`, 'i').test(text)
    || /(^|[\s(])@(everyone|here)\b/i.test(text);
}

/* ============================== emoji catalog ============================= */

const EMOJI_CATEGORIES = [
  { id: 'smileys', name: 'Smileys', icon: '😀', emojis: '😀 😃 😄 😁 😆 😅 😂 🤣 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😙 🥲 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 🤥 😌 😔 😪 🤤 😴 😷 🤒 🤕 🤢 🤮 🤧 🥵 🥶 🥴 😵 🤯 🤠 🥳 🥸 😎 🤓 🧐 😕 😟 🙁 😮 😯 😲 😳 🥺 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 👿 💀 ☠️ 💩 🤡 👹 👺 👻 👽 👾 🤖 😺 😸 😹 😻 😼 😽 🙀 😿 😾'.split(' ') },
  { id: 'people', name: 'People', icon: '👋', emojis: '👋 🤚 🖐 ✋ 🖖 👌 🤌 🤏 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 👐 🤲 🤝 🙏 ✍️ 💅 🤳 💪 🦾 🦵 🦶 👂 🦻 👃 🧠 🫀 🫁 🦷 🦴 👀 👁 👅 👄 💋 🫶 🧑 👶 🧒 👦 👧 🧓 👴 👵 🙈 🙉 🙊 💃 🕺 👯 🧘 🛌 🛀 🚶 🏃 💇 💆'.split(' ') },
  { id: 'nature', name: 'Nature', icon: '🌿', emojis: '🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🐔 🐧 🐦 🐤 🦆 🦅 🦉 🦇 🐺 🐗 🐴 🦄 🐝 🐛 🦋 🐌 🐞 🐜 🐢 🐍 🦎 🦖 🦕 🐙 🦑 🦐 🦞 🦀 🐡 🐠 🐟 🐬 🐳 🐋 🦈 🐊 🐅 🐆 🦓 🦍 🐘 🦛 🦏 🐪 🐫 🦒 🦘 🐃 🐂 🐄 🐎 🐖 🐏 🐑 🦙 🐐 🦌 🐕 🐩 🐈 🐓 🦃 🦚 🦜 🦢 🕊 🐇 🦝 🦨 🦡 🦦 🦥 🐿 🦔 🌵 🎄 🌲 🌳 🌴 🌱 🌿 ☘️ 🍀 🍃 🍂 🍁 🍄 🌾 💐 🌷 🌹 🥀 🌺 🌸 🌼 🌻 🌞 🌝 🌚 🌕 🌖 🌗 🌘 🌑 🌒 🌓 🌔 🌙 🌎 🌍 🌏 🪐 💫 ⭐ 🌟 ✨ ⚡ ☄️ 💥 🔥 🌪 🌈 ☀️ 🌤 ⛅ 🌥 ☁️ 🌦 🌧 ⛈ 🌩 🌨 ❄️ ☃️ ⛄ 🌬 💨 💧 💦 🌊'.split(' ') },
  { id: 'food', name: 'Food', icon: '🍔', emojis: '🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🫐 🍈 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🍆 🥑 🥦 🥬 🥒 🌶 🫑 🌽 🥕 🫒 🧄 🧅 🥔 🍠 🥐 🥯 🍞 🥖 🥨 🧀 🥚 🍳 🧈 🥞 🧇 🥓 🥩 🍗 🍖 🌭 🍔 🍟 🍕 🫓 🥪 🥙 🧆 🌮 🌯 🫔 🥗 🥘 🫕 🥫 🍝 🍜 🍲 🍛 🍣 🍱 🥟 🦪 🍤 🍙 🍚 🍘 🍥 🥠 🥮 🍢 🍡 🍧 🍨 🍦 🥧 🧁 🍰 🎂 🍮 🍭 🍬 🍫 🍿 🍩 🍪 🌰 🥜 🍯 🥛 🍼 🫖 ☕ 🍵 🧃 🥤 🧋 🍶 🍺 🍻 🥂 🍷 🥃 🍸 🍹 🧉 🍾 🧊'.split(' ') },
  { id: 'activity', name: 'Activity', icon: '🎮', emojis: '⚽ 🏀 🏈 ⚾ 🥎 🎾 🏐 🏉 🥏 🎱 🪀 🏓 🏸 🏒 🏑 🥍 🏏 🪃 🥅 ⛳ 🪁 🏹 🎣 🤿 🥊 🥋 🎽 🛹 🛼 🛷 ⛸ 🥌 🎿 ⛷ 🏂 🪂 🏋️ 🤼 🤸 ⛹️ 🤺 🤾 🏌️ 🏇 🧘 🏄 🏊 🤽 🚣 🧗 🚵 🚴 🏆 🥇 🥈 🥉 🏅 🎖 🏵 🎗 🎫 🎟 🎪 🤹 🎭 🩰 🎨 🎬 🎤 🎧 🎼 🎹 🥁 🪘 🎷 🎺 🪗 🎸 🪕 🎻 🎲 ♟ 🎯 🎳 🎮 🎰 🧩'.split(' ') },
  { id: 'travel', name: 'Travel', icon: '🚀', emojis: '🚗 🚕 🚙 🚌 🚎 🏎 🚓 🚑 🚒 🚐 🛻 🚚 🚛 🚜 🦯 🦽 🦼 🛴 🚲 🛵 🏍 🛺 🚨 🚔 🚍 🚘 🚖 🚡 🚠 🚟 🚃 🚋 🚞 🚝 🚄 🚅 🚈 🚂 🚆 🚇 🚊 🚉 ✈️ 🛫 🛬 🛩 💺 🛰 🚀 🛸 🚁 🛶 ⛵ 🚤 🛥 🛳 ⛴ 🚢 ⚓ 🪝 ⛽ 🚧 🚦 🚥 🚏 🗺 🗿 🗽 🗼 🏰 🏯 🏟 🎡 🎢 🎠 ⛲ ⛱ 🏖 🏝 🏜 🌋 ⛰ 🏔 🗻 🏕 ⛺ 🛖 🏠 🏡 🏘 🏚 🏗 🏭 🏢 🏬 🏣 🏤 🏥 🏦 🏨 🏪 🏫 🏩 💒 🏛 ⛪ 🕌 🕍 🛕 🕋 ⛩ 🛤 🛣 🗾 🎑 🏞 🌅 🌄 🌠 🎇 🎆 🌇 🌆 🏙 🌃 🌌 🌉 🌁'.split(' ') },
  { id: 'objects', name: 'Objects', icon: '💡', emojis: '⌚ 📱 📲 💻 ⌨️ 🖥 🖨 🖱 🖲 🕹 🗜 💽 💾 💿 📀 📼 📷 📸 📹 🎥 📽 🎞 📞 ☎️ 📟 📠 📺 📻 🎙 🎚 🎛 🧭 ⏱ ⏲ ⏰ 🕰 ⌛ ⏳ 📡 🔋 🔌 💡 🔦 🕯 🪔 🧯 🛢 💸 💵 💴 💶 💷 🪙 💰 💳 💎 ⚖️ 🪜 🧰 🪛 🔧 🔨 ⚒ 🛠 ⛏ 🪚 🔩 ⚙️ 🪤 🧱 ⛓ 🧲 🔫 💣 🧨 🪓 🔪 🗡 ⚔️ 🛡 🚬 ⚰️ 🪦 ⚱️ 🏺 🔮 📿 🧿 💈 ⚗️ 🔭 🔬 🕳 🩹 🩺 🩻 🩼 💊 💉 🩸 🧬 🦠 🧫 🧪 🌡 🧹 🪠 🧺 🧻 🚽 🚰 🚿 🛁 🛀 🧼 🪥 🪒 🧽 🪣 🧴 🛎 🔑 🗝 🚪 🪑 🛋 🛏 🛌 🧸 🪆 🖼 🪞 🪟 🛍 🛒 🎁 🎈 🎏 🎀 🪄 📦 📫 📪 📬 📭 📮 📯 📜 📃 📄 📑 🧾 📊 📈 📉 🗒 🗓 📆 📅 📇 🗃 🗳 🗄 📋 📁 📂 🗂 🗞 📰 📓 📔 📒 📕 📗 📘 📙 📚 📖 🔖 🧷 🔗 📎 🖇 📐 📏 🧮 📌 📍 ✂️ 🖊 🖋 ✒️ 🖌 🖍 📝 ✏️ 🔍 🔎 🔏 🔐 🔒 🔓'.split(' ') },
  { id: 'symbols', name: 'Symbols', icon: '❤️', emojis: '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💟 ☮️ ✝️ ☪️ 🕉 ☸️ ✡️ 🔯 🕎 ☯️ ☦️ 🛐 ⛎ ♈ ♉ ♊ ♋ ♌ ♍ ♎ ♏ ♐ ♑ ♒ ♓ 🆔 ⚛️ 🉑 ☢️ ☣️ 📴 📳 🈶 🈚 🈸 🈺 🈷️ ✴️ 🆚 💮 🉐 ㊙️ ㊗️ 🈴 🈵 🈹 🈲 🅰️ 🅱️ 🆎 🆑 🅾️ 🆘 ❌ ⭕ 🛑 ⛔ 📛 🚫 💯 💢 ♨️ 🚷 🚯 🚳 🚱 🔞 📵 🚭 ❗ ❕ ❓ ❔ ‼️ ⁉️ 🔅 🔆 〽️ ⚠️ 🚸 🔱 ⚜️ 🔰 ♻️ ✅ 🈯 💹 ❇️ ✳️ ❎ 🌐 💠 Ⓜ️ 🌀 💤 🏧 🚾 ♿ 🅿️ 🛗 🈳 🈂️ 🛂 🛃 🛄 🛅 🚹 🚺 🚼 ⚧ 🚻 🚮 🎦 📶 🈁 🔣 ℹ️ 🔤 🔡 🔠 🆖 🆗 🆙 🆒 🆕 🆓 0️⃣ 1️⃣ 2️⃣ 3️⃣ 4️⃣ 5️⃣ 6️⃣ 7️⃣ 8️⃣ 9️⃣ 🔟 #️⃣ *️⃣ ⏏️ ▶️ ⏸ ⏯ ⏹ ⏺ ⏭ ⏮ ⏩ ⏪ ⏫ ⏬ ◀️ 🔼 🔽 ➡️ ⬅️ ⬆️ ⬇️ ↗️ ↘️ ↙️ ↖️ ↕️ ↔️ ↩️ ↪️ ⤴️ ⤵️ 🔀 🔁 🔂 🔄 🔃 🎵 🎶 ➕ ➖ ➗ ✖️ 🟰 ♾️ 💲 💱 ™️ ©️ ®️ 🔚 🔙 🔛 🔝 🔜 〰️ ➰ ➿ ✔️ ☑️ 🔘 🔴 🟠 🟡 🟢 🔵 🟣 ⚫ ⚪ 🟤 🔺 🔻 🔸 🔹 🔶 🔷 🔳 🔲 ▪️ ▫️ ◾ ◽ ◼️ ◻️ 🟥 🟧 🟨 🟩 🟦 🟪 ⬛ ⬜ 🟫 🔈 🔇 🔉 🔊 🔔 🔕 📣 📢 💬 💭 🗯 ♠️ ♣️ ♥️ ♦️ 🃏 🎴 🀄'.split(' ') },
];

const QUICK_REACTIONS = ['👍', '❤️', '😂', '🔥', '👀', '🎉', '💜', '🚀'];

function findEmoji(name) {
  return emojiMap().get(String(name || '').toLowerCase()) || null;
}

/* ================================== API ================================== */

class ApiError extends Error {
  constructor(message, status = 0, code = 'error', detail = null) {
    super(message || 'Something went wrong.');
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

async function api(path, options = {}) {
  const { method = 'GET', body, headers = {}, signal } = options;
  const request = {
    method,
    credentials: 'same-origin',
    headers: { ...headers },
    signal,
  };
  if (body !== undefined) {
    request.headers['Content-Type'] = 'application/json';
    request.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(path, request);
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new ApiError('Cannot reach the Lyra server.', 0, 'network_error');
  }
  const type = response.headers.get('content-type') || '';
  let data = null;
  if (type.includes('application/json')) data = await response.json().catch(() => null);
  else data = await response.text().catch(() => '');
  if (!response.ok) {
    if (response.status === 401 && state.ready) handleSessionExpired();
    throw new ApiError(
      data?.error || `Request failed (${response.status}).`,
      response.status,
      data?.code || 'error',
      data?.detail || null,
    );
  }
  return data;
}

let sessionExpiredHandled = false;
function handleSessionExpired() {
  if (sessionExpiredHandled) return;
  sessionExpiredHandled = true;
  toast('Your session expired. Sign in again.', 'warn');
  setTimeout(() => {
    showAuth();
    sessionExpiredHandled = false;
  }, 600);
}

function uploadFileWithProgress(file, onProgress) {
  return new Promise((resolve, reject) => {
    const limit = Number(state.server?.uploadLimit || 4 * 1024 * 1024 * 1024);
    if (file.size > limit) {
      reject(new ApiError(`File exceeds the ${formatBytes(limit)} limit.`, 413, 'file_too_large'));
      return;
    }
    if (!file.size) {
      reject(new ApiError('That file is empty.', 400, 'empty_file'));
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload');
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name || 'file'));
    xhr.setRequestHeader('X-File-Mime', file.type || 'application/octet-stream');
    const meta = file.__lyraMeta || {};
    if (meta.width) xhr.setRequestHeader('X-File-Width', String(meta.width));
    if (meta.height) xhr.setRequestHeader('X-File-Height', String(meta.height));
    if (meta.duration) xhr.setRequestHeader('X-File-Duration', String(meta.duration));
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && typeof onProgress === 'function') onProgress(event.loaded / event.total);
    };
    xhr.onload = () => {
      let data = null;
      try { data = JSON.parse(xhr.responseText); } catch { /* non-json */ }
      if (xhr.status >= 200 && xhr.status < 300 && data?.file) resolve(data.file);
      else reject(new ApiError(data?.error || 'Upload failed.', xhr.status, data?.code || 'upload_failed'));
    };
    xhr.onerror = () => reject(new ApiError('Upload failed. Check your connection.', 0, 'upload_failed'));
    xhr.onabort = () => reject(new ApiError('Upload cancelled.', 0, 'upload_aborted'));
    state.ui.uploadXhr = xhr;
    xhr.send(file);
  });
}

async function readFileMeta(file) {
  const meta = {};
  if (isImage(file.type)) {
    await new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const image = new Image();
      image.onload = () => {
        meta.width = image.naturalWidth;
        meta.height = image.naturalHeight;
        URL.revokeObjectURL(url);
        resolve();
      };
      image.onerror = () => { URL.revokeObjectURL(url); resolve(); };
      image.src = url;
    });
  } else if (isVideo(file.type)) {
    await new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.onloadedmetadata = () => {
        meta.width = video.videoWidth;
        meta.height = video.videoHeight;
        meta.duration = Number.isFinite(video.duration) ? video.duration : null;
        URL.revokeObjectURL(url);
        resolve();
      };
      video.onerror = () => { URL.revokeObjectURL(url); resolve(); };
      video.src = url;
    });
  } else if (isAudio(file.type)) {
    await new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const audio = document.createElement('audio');
      audio.preload = 'metadata';
      audio.onloadedmetadata = () => {
        meta.duration = Number.isFinite(audio.duration) ? audio.duration : null;
        URL.revokeObjectURL(url);
        resolve();
      };
      audio.onerror = () => { URL.revokeObjectURL(url); resolve(); };
      audio.src = url;
    });
  }
  file.__lyraMeta = meta;
  return meta;
}

/* ================================ indexes ================================ */

function findGuild(guildId) {
  return state.guildIndex.get(guildId) || state.guilds.find((guild) => guild.id === guildId) || null;
}

function findDm(channelId) {
  return state.dms.find((dm) => dm.id === channelId) || null;
}

function findChannel(channelId) {
  if (!channelId) return null;
  const entry = state.channelIndex.get(channelId);
  if (entry) return entry;
  const thread = state.threads.get(channelId);
  if (thread) return thread;
  return null;
}

function findUser(userId) {
  return state.userIndex.get(userId) || null;
}

function findGuildMember(guild, userId) {
  return guild?.members?.find((member) => member.user.id === userId) || null;
}

function currentGuild() {
  return state.route.guildId ? findGuild(state.route.guildId) : null;
}

function currentChannelEntry() {
  if (state.route.kind === 'thread') {
    return state.route.channelId ? findChannel(state.route.channelId) : null;
  }
  const id = state.route.channelId;
  return id ? findChannel(id) : null;
}

function activeChannel() {
  return currentChannelEntry()?.channel || null;
}

function isActiveChannel(channelId) {
  return state.route.channelId === channelId || state.route.threadId === channelId;
}

function rebuildIndexes() {
  const users = new Map();
  const addUser = (user) => {
    if (!user?.id) return;
    users.set(user.id, { ...(users.get(user.id) || {}), ...user });
  };
  addUser(state.me);
  for (const guild of state.guilds) {
    for (const member of guild.members || []) addUser(member.user);
  }
  for (const dm of state.dms) {
    for (const participant of dm.participants || []) addUser(participant);
  }
  for (const friend of state.friends.accepted || []) addUser(friend);
  for (const request of state.friends.incoming || []) addUser(request.user);
  for (const request of state.friends.outgoing || []) addUser(request.user);
  state.userIndex = users;

  const guilds = new Map();
  const channels = new Map();
  for (const guild of state.guilds) {
    guilds.set(guild.id, guild);
    for (const channel of guild.channels || []) channels.set(channel.id, { channel, guild });
  }
  for (const dm of state.dms) channels.set(dm.id, { channel: dm, guild: null, dm: true });
  for (const [threadId, entry] of state.threads) channels.set(threadId, entry);
  state.guildIndex = guilds;
  state.channelIndex = channels;
  refreshEmojiMap();
}

function registerThread(thread, guild) {
  const entry = { channel: thread, guild: guild || findGuild(thread.guildId), thread: true };
  state.threads.set(thread.id, entry);
  state.channelIndex.set(thread.id, entry);
  return entry;
}

function unregisterThread(threadId) {
  state.threads.delete(threadId);
  state.channelIndex.delete(threadId);
}

function updateUserEverywhere(user) {
  if (!user?.id) return;
  const existing = state.userIndex.get(user.id);
  state.userIndex.set(user.id, { ...(existing || {}), ...user });
  if (state.me?.id === user.id) state.me = { ...state.me, ...user };
  for (const guild of state.guilds) {
    for (const member of guild.members || []) {
      if (member.user.id === user.id) member.user = { ...member.user, ...user };
    }
  }
  for (const dm of state.dms) {
    if (dm.peer?.id === user.id) dm.peer = { ...dm.peer, ...user };
    for (const participant of dm.participants || []) {
      if (participant.id === user.id) Object.assign(participant, user);
    }
  }
  for (const key of ['accepted']) {
    const index = (state.friends[key] || []).findIndex((friend) => friend.id === user.id);
    if (index >= 0) state.friends[key][index] = { ...state.friends[key][index], ...user };
  }
  for (const key of ['incoming', 'outgoing']) {
    for (const request of state.friends[key] || []) {
      if (request.user?.id === user.id) request.user = { ...request.user, ...user };
    }
  }
}

function ingestChannel(channel) {
  if (!channel?.id) return;
  if (channel.guildId) {
    const guild = findGuild(channel.guildId);
    if (!guild) return;
    if (channel.type === 'thread') {
      state.threads.set(channel.id, { channel, guild, thread: true });
      state.channelIndex.set(channel.id, state.threads.get(channel.id));
      return;
    }
    const index = guild.channels.findIndex((candidate) => candidate.id === channel.id);
    if (index >= 0) guild.channels[index] = { ...guild.channels[index], ...channel };
    else guild.channels.push(channel);
    state.channelIndex.set(channel.id, { channel: guild.channels[index >= 0 ? index : guild.channels.length - 1], guild });
  } else {
    const index = state.dms.findIndex((candidate) => candidate.id === channel.id);
    if (index >= 0) state.dms[index] = { ...state.dms[index], ...channel };
    else state.dms.push(channel);
    const dm = index >= 0 ? state.dms[index] : state.dms[state.dms.length - 1];
    state.channelIndex.set(channel.id, { channel: dm, guild: null, dm: true });
  }
}

function ingestGuild(guild) {
  if (!guild?.id) return;
  const index = state.guilds.findIndex((candidate) => candidate.id === guild.id);
  if (index >= 0) state.guilds[index] = guild;
  else state.guilds.push(guild);
  rebuildIndexes();
}

/* ================================ settings =============================== */

function mixHex(hex, target = '#ffffff', amount = 0.3) {
  const parse = (value) => {
    const clean = String(value).replace('#', '');
    return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)];
  };
  try {
    const a = parse(hex);
    const b = parse(target);
    const mixed = a.map((channel, index) => Math.round(channel + (b[index] - channel) * amount));
    return `#${mixed.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
  } catch {
    return hex;
  }
}

function applySettings() {
  const root = document.documentElement;
  const settings = state.settings || {};
  const theme = THEMES.some((entry) => entry.id === settings.theme) ? settings.theme : 'midnight';
  root.dataset.theme = theme;
  root.dataset.density = settings.density === 'compact' ? 'compact' : 'cozy';
  root.dataset.reduceMotion = settings.reduceMotion ? 'true' : 'false';
  const accent = /^#[0-9a-f]{6}$/i.test(settings.accent || '') ? settings.accent : '#7c5cff';
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--accent-strong', mixHex(accent, '#ffffff', 0.34));
  root.style.setProperty('--font-scale', String(FONT_SCALES[settings.fontScale] || 1));
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg').trim() || '#0b0d13');
  try {
    localStorage.setItem('lyra.prefs', JSON.stringify({
      theme, accent, density: root.dataset.density, fontScale: settings.fontScale, showMembers: settings.showMembers,
    }));
  } catch { /* storage disabled */ }
}

function readLocalPrefs() {
  try {
    const prefs = JSON.parse(localStorage.getItem('lyra.prefs') || '{}');
    if (prefs && typeof prefs === 'object') {
      state.settings = { ...state.settings, ...prefs };
      applySettings();
    }
  } catch { /* ignore */ }
}

async function saveSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  applySettings();
  try {
    const result = await api('/api/me', { method: 'PATCH', body: { settings: patch } });
    if (result?.settings) {
      state.settings = { ...state.settings, ...result.settings };
      applySettings();
    }
    return result;
  } catch (error) {
    toast(error.message, 'error');
    throw error;
  }
}

async function updateProfile(patch) {
  const result = await api('/api/me', { method: 'PATCH', body: patch });
  if (result?.me) {
    updateUserEverywhere(result.me);
    state.me = result.me;
  }
  if (result?.settings) state.settings = { ...state.settings, ...result.settings };
  return result;
}

async function setPresence(status, customStatus, customStatusEmoji) {
  const body = { status };
  if (typeof customStatus === 'string') body.customStatus = customStatus;
  if (typeof customStatusEmoji === 'string') body.customStatusEmoji = customStatusEmoji;
  const result = await api('/api/presence', { method: 'POST', body });
  if (result?.me) {
    updateUserEverywhere(result.me);
    state.me = result.me;
  }
  if (typeof renderUserBar === 'function') renderUserBar();
  if (typeof renderMembers === 'function') renderMembers();
  return result;
}

/* ================================= routing =============================== */

function parseRoute(hash = location.hash) {
  const cleaned = String(hash || '').replace(/^#\/?/, '');
  const parts = cleaned.split('/').filter(Boolean);
  if (!parts.length) return { kind: 'home', tab: 'friends' };
  if (parts[0] === 'home') return { kind: 'home', tab: parts[1] || 'friends' };
  if (parts[0] === 'dm' && parts[1]) return { kind: 'dm', guildId: null, channelId: decodeURIComponent(parts[1]) };
  if (parts[0] === 'g' && parts[1]) {
    const guildId = decodeURIComponent(parts[1]);
    if (parts[2] === 'ch' && parts[3]) return { kind: 'guild', guildId, channelId: decodeURIComponent(parts[3]) };
    if (parts[2] === 'th' && parts[3]) {
      return {
        kind: 'thread',
        guildId,
        channelId: parts[4] ? decodeURIComponent(parts[4]) : null,
        threadId: decodeURIComponent(parts[3]),
      };
    }
    return { kind: 'guild', guildId, channelId: null };
  }
  return { kind: 'home', tab: 'friends' };
}

function routeHash(route) {
  if (!route || route.kind === 'home') return `#/home/${route?.tab || 'friends'}`;
  if (route.kind === 'dm') return `#/dm/${encodeURIComponent(route.channelId)}`;
  if (route.kind === 'thread') {
    return `#/g/${encodeURIComponent(route.guildId)}/th/${encodeURIComponent(route.threadId)}${route.channelId ? `/${encodeURIComponent(route.channelId)}` : ''}`;
  }
  if (route.kind === 'guild') {
    return `#/g/${encodeURIComponent(route.guildId)}${route.channelId ? `/ch/${encodeURIComponent(route.channelId)}` : ''}`;
  }
  return '#/home/friends';
}

function navigate(route, options = {}) {
  const hash = typeof route === 'string' ? route : routeHash(route);
  if (location.hash === hash) {
    if (state.ready && typeof handleRouteChange === 'function') handleRouteChange();
    return;
  }
  if (options.replace) {
    history.replaceState(null, '', hash);
    if (state.ready && typeof handleRouteChange === 'function') handleRouteChange();
  } else {
    location.hash = hash;
  }
}

function goHome(tab = 'friends') {
  navigate({ kind: 'home', tab });
}

function goToChannel(channelId, options = {}) {
  const entry = findChannel(channelId);
  if (!entry) return;
  const channel = entry.channel;
  if (channel.type === 'thread') {
    navigate({
      kind: 'thread',
      guildId: channel.guildId,
      channelId: channel.parentChannelId,
      threadId: channel.id,
    });
    return;
  }
  if (channel.guildId) {
    navigate({ kind: 'guild', guildId: channel.guildId, channelId: channel.id });
  } else {
    navigate({ kind: 'dm', channelId: channel.id });
  }
}

function goToGuild(guildId) {
  const guild = findGuild(guildId);
  if (!guild) return;
  const last = state.ui.lastChannelByGuild?.[guildId];
  const candidate = guild.channels.find((channel) => channel.id === last)
    || guild.channels.find((channel) => channel.type === 'text')
    || guild.channels[0];
  navigate({ kind: 'guild', guildId, channelId: candidate?.id || null });
}

/* ============================== overlays ================================= */

function modalShell({ title, subtitle = '', body = '', footer = '', close = true, iconName = '' }) {
  return `
    <div class="modal-head">
      <div class="grow">
        <h3>${iconName ? icon(iconName, 'icon-sm') + ' ' : ''}${esc(title)}</h3>
        ${subtitle ? `<p>${esc(subtitle)}</p>` : ''}
      </div>
      ${close ? `<button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${icon('close')}</button>` : ''}
    </div>
    <div class="modal-body">${body}</div>
    ${footer ? `<div class="modal-foot">${footer}</div>` : ''}
  `;
}

function openModal(html, options = {}) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="modal ${options.size || ''} ${options.className || ''}" role="dialog" aria-modal="true">${html}</div>`;
  root.classList.remove('hidden');
  state.ui.modalOpen = true;
  state.ui.modalClose = typeof options.onClose === 'function' ? options.onClose : null;
  if (typeof options.onMount === 'function') options.onMount(root.querySelector('.modal'));
  const focusable = root.querySelector('input:not([type="hidden"]), textarea, select, button');
  if (focusable && options.autofocus !== false) setTimeout(() => focusable.focus(), 40);
}

function closeModal() {
  const root = $('#modal-root');
  if (!root || root.classList.contains('hidden')) return;
  root.classList.add('hidden');
  root.innerHTML = '';
  state.ui.modalOpen = false;
  const callback = state.ui.modalClose;
  state.ui.modalClose = null;
  if (callback) callback();
}

function confirmDialog({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    openModal(modalShell({
      title,
      body: `<p class="confirm-text">${message}</p>`,
      footer: `
        <button type="button" class="btn btn-ghost" data-confirm="cancel">${esc(cancelLabel)}</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm="ok">${esc(confirmLabel)}</button>
      `,
    }), { size: '', onClose: () => finish(false) });
    const modal = $('#modal-root .modal');
    modal.querySelector('[data-confirm="cancel"]')?.addEventListener('click', () => {
      finish(false);
      closeModal();
    });
    modal.querySelector('[data-confirm="ok"]')?.addEventListener('click', () => {
      finish(true);
      closeModal();
    });
    setTimeout(() => modal.querySelector('[data-confirm="ok"]')?.focus(), 50);
  });
}

function toast(message, type = 'info', options = {}) {
  const root = $('#toast-root');
  if (!root) return;
  const icons = { success: 'check', error: 'x', warn: 'info', info: options.icon || 'sparkles' };
  const element = document.createElement('div');
  element.className = `toast ${type}`;
  element.innerHTML = `${icon(icons[type] || 'sparkles')}<span>${esc(message)}</span>`;
  root.appendChild(element);
  setTimeout(() => {
    element.style.transition = 'opacity .22s, transform .22s';
    element.style.opacity = '0';
    element.style.transform = 'translateY(6px)';
    setTimeout(() => element.remove(), 240);
  }, options.duration || 3200);
}

function copyText(text, successMessage = 'Copied to clipboard.') {
  const value = String(text ?? '');
  const done = () => toast(successMessage, 'success');
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(value).then(done).catch(() => fallbackCopy(value, done));
  } else {
    fallbackCopy(value, done);
  }
}

function fallbackCopy(value, done) {
  const area = document.createElement('textarea');
  area.value = value;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  try { document.execCommand('copy'); done(); } catch { toast('Could not copy.', 'error'); }
  area.remove();
}

function downloadUrl(url, name) {
  const anchor = document.createElement('a');
  anchor.href = url;
  if (name) anchor.download = name;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

function closeContextMenu() {
  const root = $('#context-root');
  if (!root) return;
  root.innerHTML = '';
}

function openContextMenu(x, y, items) {
  const root = $('#context-root');
  if (!root) return;
  const rows = items.map((item, index) => {
    if (item.separator) return '<div class="context-sep"></div>';
    if (item.header) return `<div class="context-label">${esc(item.header)}</div>`;
    return `
      <button type="button" class="context-item ${item.danger ? 'danger' : ''}" data-ctx-index="${index}" ${item.disabled ? 'disabled' : ''}>
        ${item.icon ? icon(item.icon) : ''}
        <span>${esc(item.label)}</span>
        ${item.sub ? `<span class="ci-sub">${esc(item.sub)}</span>` : ''}
      </button>
    `;
  }).join('');
  root.innerHTML = `<div class="context-menu" role="menu">${rows}</div>`;
  const menu = root.querySelector('.context-menu');
  const rect = menu.getBoundingClientRect();
  const left = clamp(x, 8, window.innerWidth - rect.width - 8);
  const top = clamp(y, 8, window.innerHeight - rect.height - 8);
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  menu.addEventListener('click', (event) => {
    const button = event.target.closest('[data-ctx-index]');
    if (!button) return;
    const item = items[Number(button.dataset.ctxIndex)];
    closeContextMenu();
    if (item && typeof item.onClick === 'function') item.onClick();
  });
}

function positionNear(anchor, element, options = {}) {
  const rect = anchor?.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
  const width = element.offsetWidth || options.width || 340;
  const height = element.offsetHeight || options.height || 410;
  let left = options.alignRight ? rect.right - width : rect.left;
  let top = options.above ? rect.top - height - 8 : rect.bottom + 8;
  if (top + height > window.innerHeight - 10) top = Math.max(10, rect.top - height - 8);
  if (left + width > window.innerWidth - 10) left = window.innerWidth - width - 10;
  if (left < 10) left = 10;
  if (top < 10) top = 10;
  element.style.left = `${left}px`;
  element.style.top = `${top}px`;
}

/* ============================ notifications ============================= */

function totalUnread() {
  let unread = 0;
  for (const guild of state.guilds) {
    for (const channel of guild.channels) unread += Number(channel.unread || 0);
  }
  for (const dm of state.dms) unread += Number(dm.unread || 0);
  return unread;
}

function totalMentions() {
  let mentions = 0;
  for (const guild of state.guilds) {
    for (const channel of guild.channels) mentions += Number(channel.mentionCount || 0);
  }
  return mentions;
}

function updateDocumentTitle() {
  const mentions = totalMentions();
  const unread = totalUnread();
  document.title = mentions ? `(${mentions}) Lyra` : unread ? '• Lyra' : 'Lyra — Your server. Your rules.';
  const badge = $('#home-badge');
  if (badge) {
    badge.textContent = mentions > 99 ? '99+' : String(mentions);
    badge.classList.toggle('hidden', mentions === 0);
  }
}

async function requestNotificationPermission() {
  if (!('Notification' in window)) {
    toast('This browser does not support desktop notifications.', 'warn');
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') {
    toast('Notifications are blocked in your browser settings.', 'warn');
    return 'denied';
  }
  const result = await Notification.requestPermission();
  if (result === 'granted') toast('Desktop notifications enabled.', 'success');
  return result;
}

function maybeNotify(message, channel) {
  if (!state.settings.notifications) return;
  if (!document.hidden) return;
  if (message.senderId === state.me?.id) return;
  if (!messageMentionsMe(message) && channel?.type !== 'dm' && channel?.type !== 'group_dm') return;
  if ('Notification' in window && Notification.permission === 'granted') {
    const title = channel?.guildId
      ? `${message.sender?.name || 'Someone'} in #${channel.name}`
      : `${message.sender?.name || 'Someone'}`;
    const notification = new Notification(title, {
      body: shortPreview(message.text || (message.file ? message.file.name : 'New message'), 140),
      icon: '/logo.svg',
      tag: `lyra-${message.channelId}`,
      silent: !state.settings.sounds,
    });
    notification.onclick = () => {
      window.focus();
      goToChannel(message.channelId);
      notification.close();
    };
  }
  if (messageMentionsMe(message)) toast(`${message.sender?.name || 'Someone'} mentioned you in ${channel?.guildId ? `#${channel.name}` : 'a direct message'}.`, 'info', { icon: 'at' });
}

async function markChannelRead(channelId) {
  const entry = findChannel(channelId);
  const channel = entry?.channel;
  if (!channel) return;
  const wasUnread = Number(channel.unread || 0) > 0 || Number(channel.mentionCount || 0) > 0;
  channel.unread = 0;
  channel.mentionCount = 0;
  channel.lastRead = Number(channel.lastMessage?.id || channel.lastRead || 0);
  if (wasUnread) {
    updateDocumentTitle();
    if (typeof renderRail === 'function') renderRail();
    if (typeof renderSidebar === 'function') renderSidebar();
  }
  try {
    await api(`/api/channels/${encodeURIComponent(channelId)}/read`, { method: 'POST', body: {} });
  } catch { /* read state will catch up later */ }
}

function ingestPresence(user) {
  if (!user?.id) return;
  updateUserEverywhere(user);
  if (typeof onSocketPresence === 'function') onSocketPresence(user);
}

/* ================================= session =============================== */

function hydrate(data) {
  if (!data) return;
  state.me = data.me || state.me;
  state.settings = { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
  state.guilds = data.guilds || [];
  state.dms = data.dms || [];
  state.friends = data.friends || { accepted: [], incoming: [], outgoing: [] };
  state.emojis = data.emojis || [];
  state.server = data.server || state.server;
  state.messages.clear();
  state.hasMore.clear();
  state.typing.clear();
  rebuildIndexes();
  applySettings();
  updateDocumentTitle();
}

function resetSessionState() {
  state.ready = false;
  state.me = null;
  state.guilds = [];
  state.dms = [];
  state.friends = { accepted: [], incoming: [], outgoing: [] };
  state.emojis = [];
  state.messages.clear();
  state.hasMore.clear();
  state.threads.clear();
  state.typing.clear();
  state.channelIndex.clear();
  state.guildIndex.clear();
  state.userIndex.clear();
  state.ui.replyTo = null;
  state.ui.editing = null;
  state.ui.pendingFile = null;
  state.ui.pendingUpload = null;
  cachedGuildChannelNames = { guildId: null, map: new Map() };
  document.title = 'Lyra — Your server. Your rules.';
}

function showAuth() {
  disconnectEvents();
  if (typeof leaveVoice === 'function' && state.voice.channelId) leaveVoice(true);
  closeModal();
  closeContextMenu();
  state.ready = false;
  state.ui.modalOpen = false;
  $('#app')?.classList.add('hidden');
  $('#auth-screen')?.classList.remove('hidden');
  $('#login-error').textContent = '';
  $('#register-error').textContent = '';
  const inviteNote = $('#invite-note');
  if (inviteNote && state.ui.pendingInvite) {
    inviteNote.classList.remove('hidden');
    inviteNote.innerHTML = `Invite <strong>${esc(state.ui.pendingInvite)}</strong> will be applied after you sign in.`;
  }
  setTimeout(() => $('#login-form input[name="username"]')?.focus(), 80);
}

function showApp() {
  $('#auth-screen')?.classList.add('hidden');
  $('#app')?.classList.remove('hidden');
  state.ready = true;
  connectEvents();
  if (typeof appReady === 'function') appReady();
  updateDocumentTitle();
}

async function finishAuth(data) {
  hydrate(data);
  showApp();
  if (state.ui.pendingInvite) {
    const code = state.ui.pendingInvite;
    state.ui.pendingInvite = null;
    const url = new URL(location.href);
    url.searchParams.delete('invite');
    url.searchParams.delete('code');
    history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    try {
      await joinInvite(code);
    } catch { /* joinInvite reports */ }
  }
}

async function loginUser(username, password) {
  const data = await api('/api/login', { method: 'POST', body: { username, password } });
  await finishAuth(data);
}

async function registerUser(name, username, password) {
  const data = await api('/api/register', { method: 'POST', body: { name, username, password } });
  await finishAuth(data);
}

async function logout() {
  try { await api('/api/logout', { method: 'POST', body: {} }); } catch { /* already gone */ }
  if (typeof leaveVoice === 'function') leaveVoice(true);
  disconnectEvents();
  resetSessionState();
  showAuth();
  toast('Signed out.', 'success');
}

async function joinInvite(code) {
  const clean = String(code || '').trim().replace(/^#?\/?(?:invite\/)?/i, '');
  if (!clean) return null;
  try {
    const result = await api(`/api/invites/${encodeURIComponent(clean)}/join`, { method: 'POST', body: {} });
    if (result?.guild) {
      ingestGuild(result.guild);
      if (typeof renderRail === 'function') renderRail();
      if (typeof renderSidebar === 'function') renderSidebar();
      if (!result.alreadyMember) toast(`Joined ${result.guild.name}.`, 'success');
      const first = result.guild.channels.find((channel) => channel.type === 'text') || result.guild.channels[0];
      if (first) navigate({ kind: 'guild', guildId: result.guild.id, channelId: first.id });
      else navigate({ kind: 'guild', guildId: result.guild.id, channelId: null });
    }
    return result;
  } catch (error) {
    toast(error.message, 'error');
    throw error;
  }
}

function readInviteFromLocation() {
  try {
    const params = new URLSearchParams(location.search);
    let code = params.get('invite') || params.get('code');
    if (!code) {
      const match = location.hash.match(/^#\/?invite\/([^/?#]+)/i);
      if (match) code = decodeURIComponent(match[1]);
    }
    return code ? code.trim() : null;
  } catch {
    return null;
  }
}

function updateAuthTab(tab) {
  $$('[data-auth-tab]').forEach((button) => button.classList.toggle('active', button.dataset.authTab === tab));
  $('#login-form')?.classList.toggle('hidden', tab !== 'login');
  $('#register-form')?.classList.toggle('hidden', tab !== 'register');
  const title = $('#auth-title');
  const subtitle = $('#auth-subtitle');
  if (tab === 'register') {
    if (title) title.textContent = 'Make yourself at home';
    if (subtitle) subtitle.textContent = 'One account. Every perk. No card required.';
  } else {
    if (title) title.textContent = 'Welcome back';
    if (subtitle) subtitle.textContent = 'Your corner of the internet is still here.';
  }
}

/* ================================ realtime =============================== */

let eventSource = null;
let sseOpenedBefore = false;

function disconnectEvents() {
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
  state.connection = 'offline';
}

function connectEvents() {
  disconnectEvents();
  if (!state.ready) return;
  eventSource = new EventSource('/api/events');
  eventSource.onopen = () => {
    const reconnected = sseOpenedBefore;
    sseOpenedBefore = true;
    state.connection = 'online';
    if (reconnected) refreshBootstrap().catch(() => {});
  };
  eventSource.onerror = () => {
    state.connection = 'reconnecting';
    if (typeof renderUserBar === 'function') renderUserBar();
  };
  eventSource.onmessage = (event) => {
    let payload;
    try { payload = JSON.parse(event.data); } catch { return; }
    handleSocketEvent(payload);
  };
}

async function refreshBootstrap() {
  const data = await api('/api/bootstrap');
  const route = state.route;
  hydrate(data);
  if (typeof renderShell === 'function') renderShell();
  if (state.ready && typeof handleRouteChange === 'function') {
    state.route = route;
    handleRouteChange();
  }
}

function ingestVoiceChannel(channelId, participants) {
  const entry = findChannel(channelId);
  if (!entry?.channel) return;
  entry.channel.voice = participants;
}

function applyIncomingMessage(message, channel) {
  if (!message || !channel) return;
  channel.lastMessage = {
    id: message.id,
    text: shortPreview(message.text || (message.file ? message.file.name : 'Message'), 180),
    senderId: message.senderId,
    senderName: message.sender?.name || 'Unknown',
    sentAt: message.sentAt,
    kind: message.kind,
    hasFile: Boolean(message.file),
  };
  if (channel.guildId) {
    const guild = findGuild(channel.guildId);
    if (guild && !guild.channels.some((candidate) => candidate.id === channel.id)) guild.channels.push(channel);
  } else if (!state.dms.some((candidate) => candidate.id === channel.id)) {
    state.dms.unshift(channel);
  }
  if (!isActiveChannel(channel.id) && message.senderId && message.senderId !== state.me?.id) {
    channel.unread = Number(channel.unread || 0) + 1;
    if (messageMentionsMe(message)) channel.mentionCount = Number(channel.mentionCount || 0) + 1;
  }
  if (isActiveChannel(channel.id)) {
    channel.unread = 0;
    channel.mentionCount = 0;
  }
  if (channel.id === state.activeThreadId) {
    channel.unread = 0;
    channel.mentionCount = 0;
  }
  updateDocumentTitle();
  if (typeof renderRail === 'function') renderRail();
  if (typeof renderSidebar === 'function') renderSidebar();
}

function appendToLoadedMessages(channelId, message) {
  const list = state.messages.get(channelId);
  if (!list) return;
  if (list.some((existing) => existing.id === message.id)) return;
  list.push(message);
  list.sort((a, b) => a.id - b.id);
}

function replaceLoadedMessage(channelId, message) {
  for (const key of [channelId, state.activeThreadId]) {
    const list = key ? state.messages.get(key) : null;
    if (!list) continue;
    const index = list.findIndex((existing) => existing.id === message.id);
    if (index >= 0) list[index] = message;
  }
}

function handleSocketEvent(event) {
  if (!event || !event.type) return;
  switch (event.type) {
    case 'ready':
      state.connection = 'online';
      if (typeof renderUserBar === 'function') renderUserBar();
      break;
    case 'message': {
      const entry = findChannel(event.message?.channelId || event.channelId);
      if (entry?.channel) {
        if (event.channel && event.channel.id === entry.channel.id) {
          Object.assign(entry.channel, event.channel);
          ingestChannel(entry.channel);
        }
        applyIncomingMessage(event.message, entry.channel);
      }
      appendToLoadedMessages(event.channelId, event.message);
      maybeNotify(event.message, entry?.channel);
      if (typeof onSocketMessage === 'function') onSocketMessage(event);
      break;
    }
    case 'message_update': {
      replaceLoadedMessage(event.channelId, event.message);
      if (typeof onSocketMessageUpdate === 'function') onSocketMessageUpdate(event);
      break;
    }
    case 'typing': {
      if (!event.channelId || !event.user) break;
      let map = state.typing.get(event.channelId);
      if (!map) {
        map = new Map();
        state.typing.set(event.channelId, map);
      }
      map.set(event.user.id, { user: event.user, at: Date.now() });
      const key = `${event.channelId}:${event.user.id}`;
      clearTimeout(state.ui.typingTimers.get(key));
      state.ui.typingTimers.set(key, setTimeout(() => {
        map.delete(event.user.id);
        state.ui.typingTimers.delete(key);
        if (typeof onSocketTyping === 'function') onSocketTyping({ channelId: event.channelId });
      }, 6500));
      if (typeof onSocketTyping === 'function') onSocketTyping(event);
      break;
    }
    case 'presence':
      if (event.user) ingestPresence(event.user);
      break;
    case 'guild_update':
      if (event.guild) {
        ingestGuild(event.guild);
        if (typeof onSocketGuild === 'function') onSocketGuild(event.guild);
      }
      break;
    case 'guild_joined':
      if (event.guild) {
        ingestGuild(event.guild);
        if (typeof renderShell === 'function') renderShell();
        if (typeof onSocketGuild === 'function') onSocketGuild(event.guild);
      }
      break;
    case 'guild_removed': {
      const guild = findGuild(event.guildId);
      state.guilds = state.guilds.filter((candidate) => candidate.id !== event.guildId);
      for (const [threadId, entry] of [...state.threads]) {
        if (entry.channel.guildId === event.guildId) unregisterThread(threadId);
      }
      rebuildIndexes();
      if (state.route.guildId === event.guildId) goHome('friends');
      if (typeof renderShell === 'function') renderShell();
      if (guild) toast(`You are no longer a member of ${guild.name}.`, 'warn');
      break;
    }
    case 'channel_deleted': {
      const entry = findChannel(event.channelId);
      if (entry?.guild) entry.guild.channels = entry.guild.channels.filter((channel) => channel.id !== event.channelId);
      state.dms = state.dms.filter((dm) => dm.id !== event.channelId);
      unregisterThread(event.channelId);
      state.channelIndex.delete(event.channelId);
      if (isActiveChannel(event.channelId)) {
        if (event.guildId) {
          const guild = findGuild(event.guildId);
          const fallback = guild?.channels.find((channel) => channel.type === 'text') || guild?.channels[0];
          if (fallback) navigate({ kind: 'guild', guildId: event.guildId, channelId: fallback.id });
          else goHome('friends');
        } else {
          goHome('friends');
        }
      }
      if (typeof renderShell === 'function') renderShell();
      break;
    }
    case 'dm_new':
      if (event.dm) {
        ingestChannel(event.dm);
        rebuildIndexes();
        if (typeof onSocketDm === 'function') onSocketDm(event.dm);
      }
      break;
    case 'dm_removed':
      state.dms = state.dms.filter((dm) => dm.id !== event.channelId);
      state.channelIndex.delete(event.channelId);
      if (isActiveChannel(event.channelId)) goHome('friends');
      if (typeof renderShell === 'function') renderShell();
      break;
    case 'friends_update':
      refreshFriends().catch(() => {});
      break;
    case 'emojis_update': {
      const guild = findGuild(event.guildId);
      if (guild) guild.emojis = event.emojis || [];
      rebuildIndexes();
      if (typeof onSocketEmojis === 'function') onSocketEmojis(event.guildId);
      break;
    }
    case 'voice_state': {
      ingestVoiceChannel(event.channelId, event.participants || []);
      if (state.voice.channelId === event.channelId) state.voice.participants = event.participants || [];
      if (typeof onSocketVoiceState === 'function') onSocketVoiceState(event);
      else {
        if (typeof renderSidebar === 'function') renderSidebar();
        if (typeof renderVoiceStage === 'function') renderVoiceStage();
      }
      break;
    }
    case 'voice_signal':
      if (typeof onSocketVoiceSignal === 'function') onSocketVoiceSignal(event);
      break;
    default:
      break;
  }
}

async function refreshFriends() {
  const data = await api('/api/friends');
  state.friends = data.friends || { accepted: [], incoming: [], outgoing: [] };
  rebuildIndexes();
  if (typeof onSocketFriends === 'function') onSocketFriends();
  updateDocumentTitle();
}

const typingSentAt = new Map();
function sendTyping(channelId) {
  if (!channelId) return;
  const last = typingSentAt.get(channelId) || 0;
  if (Date.now() - last < 4000) return;
  typingSentAt.set(channelId, Date.now());
  api(`/api/channels/${encodeURIComponent(channelId)}/typing`, { method: 'POST', body: {} }).catch(() => {});
}

/* ================================== boot ================================= */

let coreInitialized = false;

function bindAuthForms() {
  $$('[data-auth-tab]').forEach((button) => {
    button.addEventListener('click', () => updateAuthTab(button.dataset.authTab));
  });

  const loginForm = $('#login-form');
  loginForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('#login-submit');
    const error = $('#login-error');
    const data = new FormData(loginForm);
    error.textContent = '';
    button.disabled = true;
    button.textContent = 'Signing in…';
    try {
      await loginUser(String(data.get('username') || '').trim(), String(data.get('password') || ''));
    } catch (err) {
      error.textContent = err.message;
      button.disabled = false;
      button.textContent = 'Sign in';
    }
  });

  const registerForm = $('#register-form');
  registerForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('#register-submit');
    const error = $('#register-error');
    const data = new FormData(registerForm);
    error.textContent = '';
    button.disabled = true;
    button.textContent = 'Creating account…';
    try {
      await registerUser(
        String(data.get('name') || '').trim(),
        String(data.get('username') || '').trim().toLowerCase(),
        String(data.get('password') || ''),
      );
    } catch (err) {
      error.textContent = err.message;
      button.disabled = false;
      button.textContent = 'Create my account';
    }
  });

  $('#demo-login')?.addEventListener('click', async (event) => {
    if (window.LYRA_PUBLIC_MODE) return;
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const form = $('#login-form');
      form.querySelector('[name="username"]').value = 'nova';
      form.querySelector('[name="password"]').value = 'lyra1234';
      await loginUser('nova', 'lyra1234');
    } catch (err) {
      $('#login-error').textContent = err.message;
      button.disabled = false;
    }
  });
}

function applyPublicMode() {
  if (!window.LYRA_PUBLIC_MODE) return;
  $$('#demo-login, #auth-screen .auth-divider, #auth-screen .auth-hint').forEach((node) => node.remove());
  const subtitle = $('#auth-subtitle');
  if (subtitle) subtitle.textContent = 'This server is on the public internet. Sign in, or create an account to join.';
}

async function initCore() {
  if (coreInitialized) return;
  coreInitialized = true;
  readLocalPrefs();
  applyPublicMode();
  bindAuthForms();

  const invite = readInviteFromLocation();
  if (invite) {
    state.ui.pendingInvite = invite;
    const note = $('#invite-note');
    if (note) {
      note.classList.remove('hidden');
      note.innerHTML = `You were invited with code <strong>${esc(invite)}</strong>. Sign in or create an account to join.`;
    }
  }

  window.addEventListener('hashchange', () => {
    if (state.ready && typeof handleRouteChange === 'function') handleRouteChange();
  });
  window.addEventListener('focus', () => {
    if (state.ready && state.route.channelId) markChannelRead(state.route.channelId);
  });

  try {
    const data = await api('/api/bootstrap');
    await finishAuth(data);
  } catch (error) {
    if (error.status !== 401) {
      const authTitle = $('#auth-subtitle');
      if (authTitle) authTitle.textContent = error.message || 'The server is not reachable.';
    }
    showAuth();
  }
}

/* === APPEND === */
