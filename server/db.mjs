import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const now = () => Date.now();

export function uid(prefix = '', bytes = 9) {
  return prefix + crypto.randomBytes(bytes).toString('base64url');
}

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

export function verifyPassword(password, salt, expected) {
  const actual = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expected, 'hex');
  return actual.length === expectedBuf.length && crypto.timingSafeEqual(actual, expectedBuf);
}

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA synchronous = NORMAL;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  pronouns TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  avatar_color TEXT NOT NULL DEFAULT 'aurora',
  avatar_file_id TEXT,
  banner_color TEXT NOT NULL DEFAULT 'violet',
  accent_color TEXT NOT NULL DEFAULT '#7c5cff',
  status TEXT NOT NULL DEFAULT 'online',
  custom_status TEXT NOT NULL DEFAULT '',
  custom_status_emoji TEXT NOT NULL DEFAULT '',
  is_bot INTEGER NOT NULL DEFAULT 0,
  settings TEXT NOT NULL DEFAULT '{}',
  last_seen INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  mime TEXT NOT NULL DEFAULT 'application/octet-stream',
  size INTEGER NOT NULL DEFAULT 0,
  path TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  duration REAL,
  thumb_id TEXT
);

CREATE TABLE IF NOT EXISTS guilds (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon_color TEXT NOT NULL DEFAULT 'violet',
  icon_file_id TEXT,
  banner_file_id TEXT,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invite_code TEXT NOT NULL UNIQUE,
  vanity TEXT UNIQUE,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#9aa7bd',
  position INTEGER NOT NULL DEFAULT 0,
  hoist INTEGER NOT NULL DEFAULT 0,
  admin INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS guild_members (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  nickname TEXT NOT NULL DEFAULT '',
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id, user_id)
);

CREATE TABLE IF NOT EXISTS member_roles (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (guild_id, user_id, role_id)
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS channels (
  id TEXT PRIMARY KEY,
  guild_id TEXT REFERENCES guilds(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '',
  topic TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT 'text',
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  position INTEGER NOT NULL DEFAULT 0,
  parent_channel_id TEXT REFERENCES channels(id) ON DELETE CASCADE,
  parent_message_id INTEGER,
  slowmode INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS dm_members (
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (channel_id, user_id)
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  guild_id TEXT,
  sender_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  text TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'text',
  file_id TEXT,
  reply_to INTEGER,
  sent_at INTEGER NOT NULL,
  edited_at INTEGER,
  deleted INTEGER NOT NULL DEFAULT 0,
  pinned INTEGER NOT NULL DEFAULT 0,
  meta TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS reactions (
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, user_id, emoji)
);

CREATE TABLE IF NOT EXISTS read_states (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  last_read_id INTEGER NOT NULL DEFAULT 0,
  muted INTEGER NOT NULL DEFAULT 0,
  pinned INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, channel_id)
);

CREATE TABLE IF NOT EXISTS friendships (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, friend_id)
);

CREATE TABLE IF NOT EXISTS emojis (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  file_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_channel ON messages(channel_id, id);
CREATE INDEX IF NOT EXISTS idx_messages_guild ON messages(guild_id, id);
CREATE INDEX IF NOT EXISTS idx_reactions_message ON reactions(message_id);
CREATE INDEX IF NOT EXISTS idx_read_user ON read_states(user_id);
CREATE INDEX IF NOT EXISTS idx_guild_members_user ON guild_members(user_id);
CREATE INDEX IF NOT EXISTS idx_channels_guild ON channels(guild_id, position);
CREATE INDEX IF NOT EXISTS idx_friendships_pair ON friendships(user_id, friend_id);
`;

export function openDatabase(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'lyra.db'));
  db.exec(SCHEMA);
  return db;
}

/* ---------------------------------- seed ---------------------------------- */

function writeSeedFile(uploadDir, id, name, mime, content) {
  const buffer = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
  fs.writeFileSync(path.join(uploadDir, id), buffer);
  return { id, name, mime, size: buffer.length };
}

function svgEmoji(body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8b6cff"/><stop offset="1" stop-color="#48d6ff"/></linearGradient></defs>
  ${body}
</svg>`;
}

function seedArtwork(kind, a, b) {
  const shapes = {
    aurora: `<rect width="960" height="600" fill="#0b0b16"/>
      <defs><linearGradient id="a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
      <filter id="blur"><feGaussianBlur stdDeviation="46"/></filter></defs>
      <ellipse cx="310" cy="250" rx="330" ry="160" fill="url(#a)" opacity=".9" filter="url(#blur)" transform="rotate(-18 310 250)"/>
      <ellipse cx="660" cy="360" rx="300" ry="150" fill="${b}" opacity=".55" filter="url(#blur)" transform="rotate(24 660 360)"/>
      <path d="M0 430 C220 330 360 500 560 410 S840 330 960 420 L960 600 L0 600 Z" fill="#07070f" opacity=".82"/>
      <g fill="#fff">${Array.from({ length: 60 }, (_, i) => `<circle cx="${(i * 137) % 960}" cy="${(i * 79) % 330}" r="${i % 5 === 0 ? 1.8 : 0.9}" opacity="${0.3 + (i % 7) / 12}"/>`).join('')}</g>
      <text x="64" y="544" fill="#ffffff" opacity=".82" font-family="Segoe UI, sans-serif" font-size="26" letter-spacing="8">LYRA / AURORA STUDY</text>`,
    neon: `<rect width="960" height="600" fill="#080711"/>
      <defs><linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
      <filter id="glow"><feGaussianBlur stdDeviation="18"/></filter></defs>
      <circle cx="480" cy="300" r="170" fill="none" stroke="url(#b)" stroke-width="3" opacity=".9"/>
      <circle cx="480" cy="300" r="238" fill="none" stroke="${b}" stroke-width="1" opacity=".35" stroke-dasharray="3 12"/>
      <circle cx="480" cy="300" r="92" fill="url(#b)" opacity=".22" filter="url(#glow)"/>
      <path d="M480 126 L523 262 L660 300 L523 338 L480 474 L437 338 L300 300 L437 262 Z" fill="url(#b)" opacity=".9"/>
      <text x="480" y="552" fill="#dbe3ff" opacity=".7" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="22" letter-spacing="10">NIGHT SHIFT</text>`,
    grid: `<rect width="960" height="600" fill="#0a0d14"/>
      <defs><linearGradient id="c" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
      <g stroke="#ffffff" opacity=".06">${Array.from({ length: 18 }, (_, i) => `<line x1="${i * 56}" y1="0" x2="${i * 56}" y2="600"/>`).join('')}${Array.from({ length: 11 }, (_, i) => `<line x1="0" y1="${i * 56}" x2="960" y2="${i * 56}"/>`).join('')}</g>
      <rect x="180" y="130" width="600" height="340" rx="30" fill="url(#c)" opacity=".86"/>
      <rect x="216" y="166" width="528" height="268" rx="18" fill="#0b0d13" opacity=".72"/>
      <circle cx="268" cy="208" r="14" fill="${a}"/><circle cx="310" cy="208" r="14" fill="${b}" opacity=".7"/>
      <text x="480" y="332" fill="#ffffff" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="42" font-weight="700">Build together.</text>
      <text x="480" y="376" fill="#c7d1e6" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="18" letter-spacing="4">AURORA LABS / DESIGN SYSTEM</text>`,
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 600" width="960" height="600">${shapes[kind]}</svg>`;
}

export function seedIfEmpty(db, uploadDir) {
  const count = Number(db.prepare('SELECT COUNT(*) AS n FROM users').get().n);
  if (count > 0) return false;

  fs.mkdirSync(uploadDir, { recursive: true });
  const t = now();
  const min = 60 * 1000;
  const hour = 60 * min;
  const day = 24 * hour;

  const users = [
    ['u_nova', 'nova', 'Nova Vale', 'Designing in the dark, shipping at dawn.', 'she/her', 'aurora', 'violet', 'online', 'building something good', '✦'],
    ['u_alex', 'alex', 'Alex Ryder', 'Backend gremlin. Keeps the lights on.', 'he/him', 'ocean', 'ocean', 'online', 'in the zone', '🛠'],
    ['u_mia', 'mia', 'Mia Chen', 'Type nerd. Pixel pusher. Coffee dependent.', 'she/her', 'rose', 'rose', 'idle', 'refining the details', '☕'],
    ['u_sam', 'sam', 'Sam Okafor', 'Sound, synths, and suspicious amounts of reverb.', 'they/them', 'forest', 'forest', 'online', 'mixing', '🎧'],
    ['u_june', 'june', 'June Park', 'Community, events, and extremely good playlists.', 'she/her', 'sunset', 'ember', 'dnd', 'heads down', '🌙'],
    ['u_kai', 'kai', 'Kai Santos', 'QA by day, speedrunner by night.', 'he/him', 'mint', 'mint', 'offline', '', ''],
    ['u_lyra', 'lyra', 'Lyra', 'Server assistant. Here to help.', '', 'violet', 'violet', 'online', 'at your service', '✧'],
  ];
  const colors = ['aurora', 'ocean', 'rose', 'forest', 'sunset', 'mint', 'violet', 'ember'];
  const insUser = db.prepare(`INSERT INTO users
    (id, username, name, bio, pronouns, password_hash, salt, avatar_color, banner_color, status, custom_status, custom_status_emoji, is_bot, settings, last_seen, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const [id, username, name, bio, pronouns, avatarColor, bannerColor, status, custom, emoji] of users) {
    const isBot = username === 'lyra';
    const { salt, hash } = isBot ? { salt: 'disabled', hash: 'disabled' } : hashPassword('lyra1234');
    insUser.run(id, username, name, bio, pronouns, hash, salt, avatarColor, bannerColor, isBot ? 'online' : status, custom, emoji, isBot ? 1 : 0,
      JSON.stringify({ theme: 'midnight', accent: '#7c5cff', density: 'cozy', fontScale: 'm', showMembers: true, notifications: true }),
      t - (isBot ? 0 : 3 * min), t - 90 * day);
  }

  // Seed artwork and custom emoji.
  const insFile = db.prepare(`INSERT INTO files (id, name, mime, size, path, owner_id, created_at, width, height)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const artwork = {};
  for (const [key, a, b] of [['aurora', '#7c5cff', '#37e6c9'], ['neon', '#ff5fa2', '#7c5cff'], ['grid', '#4ed6ff', '#7c5cff']]) {
    const id = `f_seed_${key}`;
    const file = writeSeedFile(uploadDir, id, `${key}-study.svg`, 'image/svg+xml', seedArtwork(key, a, b));
    insFile.run(id, file.name, file.mime, file.size, id, 'u_nova', t - 5 * day, 960, 600);
    artwork[key] = id;
  }
  const bannerIds = {};
  for (const [key, a, b] of [['aurora', '#7c5cff', '#37e6c9'], ['neon', '#ff5fa2', '#7c5cff']]) {
    const id = `f_banner_${key}`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 300" width="1200" height="300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="1200" height="300" fill="#0a0c14"/><ellipse cx="280" cy="120" rx="360" ry="180" fill="url(#g)" opacity=".55" filter="blur(40px)"/><ellipse cx="920" cy="240" rx="380" ry="160" fill="${b}" opacity=".28" filter="blur(50px)"/><g fill="none" stroke="#fff" opacity=".22"><circle cx="950" cy="80" r="44"/><circle cx="950" cy="80" r="78"/><circle cx="950" cy="80" r="112"/></g></svg>`;
    const file = writeSeedFile(uploadDir, id, `${key}-banner.svg`, 'image/svg+xml', svg);
    insFile.run(id, file.name, file.mime, file.size, id, 'u_nova', t - 10 * day, 1200, 300);
    bannerIds[key] = id;
  }

  const insGuild = db.prepare(`INSERT INTO guilds (id, name, description, icon_color, banner_file_id, owner_id, invite_code, vanity, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  insGuild.run('g_aurora', 'Aurora Labs', 'A small studio making luminous software. Design, engineering, and very good playlists.', 'violet', bannerIds.aurora, 'u_nova', 'AURORA', 'aurora', t - 80 * day);
  insGuild.run('g_night', 'Night Shift', 'Late-night games, clips, and questionable decisions. Mic on, lights off.', 'rose', bannerIds.neon, 'u_alex', 'NIGHT', 'nightshift', t - 55 * day);

  const insRole = db.prepare(`INSERT INTO roles (id, guild_id, name, color, position, hoist, admin, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const roles = [
    ['r_aurora_founder', 'g_aurora', 'Founder', '#f5c451', 90, 1, 1],
    ['r_aurora_core', 'g_aurora', 'Core Team', '#a78bfa', 70, 1, 1],
    ['r_aurora_design', 'g_aurora', 'Design', '#f472b6', 50, 1, 0],
    ['r_aurora_eng', 'g_aurora', 'Engineering', '#38d9ff', 40, 1, 0],
    ['r_aurora_member', 'g_aurora', 'Member', '#9aa7bd', 10, 0, 0],
    ['r_night_captain', 'g_night', 'Captain', '#ff7aa8', 80, 1, 1],
    ['r_night_crew', 'g_night', 'Crew', '#7dd3fc', 30, 1, 0],
    ['r_night_member', 'g_night', 'Member', '#9aa7bd', 10, 0, 0],
  ];
  for (const [id, guild, name, color, position, hoist, admin] of roles) insRole.run(id, guild, name, color, position, hoist, admin, t - 80 * day);

  const insMember = db.prepare('INSERT INTO guild_members (guild_id, user_id, nickname, joined_at) VALUES (?, ?, ?, ?)');
  const insMemberRole = db.prepare('INSERT INTO member_roles (guild_id, user_id, role_id) VALUES (?, ?, ?)');
  const auroraMembers = [
    ['u_nova', 'r_aurora_founder'], ['u_alex', 'r_aurora_core'], ['u_mia', 'r_aurora_design'],
    ['u_sam', 'r_aurora_eng'], ['u_june', 'r_aurora_member'], ['u_kai', 'r_aurora_member'], ['u_lyra', 'r_aurora_member'],
  ];
  const nightMembers = [['u_alex', 'r_night_captain'], ['u_nova', 'r_night_member'], ['u_sam', 'r_night_crew'], ['u_kai', 'r_night_member']];
  for (const [userId, role] of auroraMembers) {
    insMember.run('g_aurora', userId, '', t - 70 * day);
    insMemberRole.run('g_aurora', userId, role);
  }
  for (const [userId, role] of nightMembers) {
    insMember.run('g_night', userId, '', t - 40 * day);
    insMemberRole.run('g_night', userId, role);
  }

  const insCategory = db.prepare('INSERT INTO categories (id, guild_id, name, position) VALUES (?, ?, ?, ?)');
  const insChannel = db.prepare(`INSERT INTO channels (id, guild_id, name, topic, type, category_id, position, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  insCategory.run('cat_aurora_start', 'g_aurora', 'Start here', 0);
  insCategory.run('cat_aurora_work', 'g_aurora', 'The workshop', 1);
  insCategory.run('cat_aurora_hang', 'g_aurora', 'Hangout', 2);
  insCategory.run('cat_aurora_voice', 'g_aurora', 'Voice', 3);
  insCategory.run('cat_night_main', 'g_night', 'The lobby', 0);
  insCategory.run('cat_night_voice', 'g_night', 'Voice', 1);

  const channels = [
    ['ch_welcome', 'g_aurora', 'welcome', 'Start here. Grab a role, say hello, and read the room.', 'text', 'cat_aurora_start', 0],
    ['ch_announcements', 'g_aurora', 'announcements', 'Ship notes and studio news. Announcements only.', 'announcement', 'cat_aurora_start', 1],
    ['ch_general', 'g_aurora', 'general', 'The main room. Anything and everything.', 'text', 'cat_aurora_work', 0],
    ['ch_design', 'g_aurora', 'design', 'Pixels, type, motion, and ruthless critique.', 'text', 'cat_aurora_work', 1],
    ['ch_engineering', 'g_aurora', 'engineering', 'Builds, bugs, and beautifully overengineered solutions.', 'text', 'cat_aurora_work', 2],
    ['ch_shipping', 'g_aurora', 'shipping', 'What are we putting in front of people this week?', 'text', 'cat_aurora_work', 3],
    ['ch_memes', 'g_aurora', 'memes', 'Post responsibly. Or don’t.', 'text', 'cat_aurora_hang', 0],
    ['ch_offtopic', 'g_aurora', 'off-topic', 'Side quests, food takes, and hot gossip.', 'text', 'cat_aurora_hang', 1],
    ['ch_lounge', 'g_aurora', 'Lounge', 'Hang out and talk shop.', 'voice', 'cat_aurora_voice', 0],
    ['ch_focus', 'g_aurora', 'Focus Room', 'Silent co-working. Cameras off, mics muted.', 'voice', 'cat_aurora_voice', 1],
    ['ch_lobby', 'g_night', 'lobby', 'Queue up. Be normal. Mostly.', 'text', 'cat_night_main', 0],
    ['ch_clips', 'g_night', 'clips', 'Your finest and least explainable moments.', 'text', 'cat_night_main', 1],
    ['ch_schedule', 'g_night', 'schedule', 'Game nights, streams, and terrible plans.', 'text', 'cat_night_main', 2],
    ['ch_game', 'g_night', 'Game Night', 'Squad up.', 'voice', 'cat_night_voice', 0],
  ];
  for (const [id, guild, name, topic, type, cat, pos] of channels) insChannel.run(id, guild, name, topic, type, cat, pos, t - 70 * day);

  // Custom emoji.
  const insEmoji = db.prepare('INSERT INTO emojis (id, guild_id, name, file_id, created_at) VALUES (?, ?, ?, ?, ?)');
  const emojiSpecs = [
    ['lyra', svgEmoji(`<circle cx="32" cy="32" r="24" fill="none" stroke="url(#g)" stroke-width="4"/><path d="M32 14 L38 27 L52 32 L38 37 L32 50 L26 37 L12 32 L26 27 Z" fill="#fff"/>`)],
    ['blob', svgEmoji(`<path d="M10 37 C10 20 21 11 33 11 C47 11 55 21 55 36 C55 49 45 55 32 55 C19 55 10 49 10 37Z" fill="url(#g)"/><circle cx="25" cy="33" r="3.4" fill="#0b0d13"/><circle cx="40" cy="33" r="3.4" fill="#0b0d13"/><path d="M25 42 Q32 48 40 42" stroke="#0b0d13" stroke-width="3" fill="none" stroke-linecap="round"/>`)],
    ['shipit', svgEmoji(`<path d="M32 6 C41 14 46 25 46 37 L32 46 L18 37 C18 25 23 14 32 6Z" fill="url(#g)"/><circle cx="32" cy="26" r="6" fill="#0b0d13"/><path d="M18 38 L10 52 L24 47 Z" fill="#ff8ab5"/><path d="M46 38 L54 52 L40 47 Z" fill="#ff8ab5"/><path d="M28 47 L32 58 L36 47Z" fill="#ffd166"/>`)],
    ['sparkle', svgEmoji(`<path d="M32 4 L38 26 L60 32 L38 38 L32 60 L26 38 L4 32 L26 26 Z" fill="url(#g)"/><circle cx="32" cy="32" r="5" fill="#fff"/>`)],
    ['gg', svgEmoji(`<rect x="6" y="14" width="52" height="36" rx="12" fill="url(#g)"/><text x="32" y="41" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="24" font-weight="800" fill="#0b0d13">GG</text>`)],
  ];
  for (const [name, svg] of emojiSpecs) {
    const id = `f_emoji_${name}`;
    const file = writeSeedFile(uploadDir, id, `${name}.svg`, 'image/svg+xml', svg);
    insFile.run(id, file.name, file.mime, file.size, id, 'u_nova', t - 20 * day, 64, 64);
    insEmoji.run(`e_${name}`, 'g_aurora', name, id, t - 20 * day);
  }

  const insMessage = db.prepare(`INSERT INTO messages (channel_id, guild_id, sender_id, text, kind, file_id, reply_to, sent_at, pinned, meta)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const addMessage = (channelId, guildId, senderId, text, minutesAgo, extra = {}) => {
    const result = insMessage.run(channelId, guildId, senderId, text, extra.kind || 'text', extra.fileId || null,
      extra.replyTo || null, t - minutesAgo * min, extra.pinned ? 1 : 0, JSON.stringify(extra.meta || {}));
    return Number(result.lastInsertRowid);
  };
  const react = db.prepare('INSERT INTO reactions (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)');
  const addReaction = (messageId, userId, emoji) => react.run(messageId, userId, emoji, t - 2 * min);

  // #welcome
  const welcome = addMessage('ch_welcome', 'g_aurora', 'u_lyra', `Welcome to **Aurora Labs** ✦

A small studio making luminous software. This server is the hallway between our desks — design critiques, build logs, and the occasional 2am synth demo.

**Start here**
• Grab a role in \`#welcome\`
• Say hi in \`#general\`
• Post what you’re working on in \`#shipping\`

Everything is unlocked: HD uploads, custom emoji, themes, high-bitrate voice. No boosts, no paywalls. Just the good stuff.`, 3 * 24 * 60, { pinned: true });
  addMessage('ch_welcome', 'g_aurora', 'u_nova', 'The only rule: be the kind of person you’d want in your voice channel. Welcome in. 💜', 2 * 24 * 60);
  addMessage('ch_welcome', 'g_aurora', 'u_june', 'I made a playlist for the studio. It starts moody and ends at 140 BPM. No notes.', 26 * 60);

  // #announcements
  const announce = addMessage('ch_announcements', 'g_aurora', 'u_nova', `**Lyra 1.0 is live** 🚀

Self-hosted. Zero dependencies. Every Nitro-style perk is already on:
• 4 GB uploads and HD video
• Custom emoji everywhere
• 1080p screen share at 60fps
• Unlimited themes and profile flair
• Level 3 server perks for every server

No subscription. No boost count. No “upgrade” button.`, 6 * 60, { pinned: true });
  addReaction(announce, 'u_alex', '🚀');
  addReaction(announce, 'u_mia', '🚀');
  addReaction(announce, 'u_mia', '💜');
  addReaction(announce, 'u_sam', '💜');
  addReaction(announce, 'u_june', '🎉');

  // #general
  const gm1 = addMessage('ch_general', 'g_aurora', 'u_alex', 'Morning. The deploy is green and I only had to sacrifice one YAML file.', 240);
  addReaction(gm1, 'u_nova', '🫡'); addReaction(gm1, 'u_sam', '😂');
  const gm2 = addMessage('ch_general', 'g_aurora', 'u_mia', 'A YAML file is just a JSON file with trust issues.', 236);
  addReaction(gm2, 'u_alex', '💀'); addReaction(gm2, 'u_sam', '💀'); addReaction(gm2, 'u_nova', '😂');
  addMessage('ch_general', 'g_aurora', 'u_nova', 'Okay that’s going in the onboarding doc.', 232, { replyTo: gm2 });
  addMessage('ch_general', 'g_aurora', 'u_sam', 'Speaking of onboarding — I added a tiny sound design pass to the join flow. Headphones recommended, volume not too high.', 180);
  addMessage('ch_general', 'g_aurora', 'u_june', 'It sounds like a spaceship politely clearing its throat. I love it.', 176);
  const gm3 = addMessage('ch_general', 'g_aurora', 'u_nova', 'New rule: every feature gets a sound. Even settings. *Especially* settings.', 172);
  addReaction(gm3, 'u_sam', '🎛'); addReaction(gm3, 'u_mia', '✨'); addReaction(gm3, 'u_alex', '😬');
  addMessage('ch_general', 'g_aurora', 'u_alex', 'Absolutely not. I’m not shipping a 404 sound.', 166);
  const gm4 = addMessage('ch_general', 'g_aurora', 'u_nova', 'The 404 sound is a single sad kazoo. Final offer.', 160);
  addReaction(gm4, 'u_mia', '😂');

  // #design with artwork
  const d1 = addMessage('ch_design', 'g_aurora', 'u_mia', 'Three directions for the new observatory landing page. Leaning toward the first one — it feels like looking up at 2am.', 42, { fileId: artwork.aurora });
  addReaction(d1, 'u_nova', '😍'); addReaction(d1, 'u_alex', '🔥'); addReaction(d1, 'u_sam', '🌌');
  addMessage('ch_design', 'g_aurora', 'u_nova', 'Direction one is the one. Can we push the horizon down another 40px and let the glow bleed behind the nav?', 38, { replyTo: d1 });
  addMessage('ch_design', 'g_aurora', 'u_mia', 'Yes. I’ll also try a version with the type set in a lighter weight — the current one is shouting a little.', 34);
  const d2 = addMessage('ch_design', 'g_aurora', 'u_mia', 'The neon study. Feels more “arcade at midnight” than “studio”. Still love it for the Night Shift banner.', 30, { fileId: artwork.neon });
  addReaction(d2, 'u_nova', '💜'); addReaction(d2, 'u_june', '🎮');
  addMessage('ch_design', 'g_aurora', 'u_sam', 'That should absolutely be the Night Shift banner. I can hear the synth just looking at it.', 26);
  const emojiMsg = addMessage('ch_design', 'g_aurora', 'u_mia', 'Custom emoji drop: :blob: :sparkle: :shipit: — use them irresponsibly.', 20);
  addReaction(emojiMsg, 'u_nova', '✨');

  // #engineering
  addMessage('ch_engineering', 'g_aurora', 'u_sam', 'Voice quality test: 96kbps Opus, 48kHz, stereo. It sounds ridiculous. In a good way.', 120);
  const e2 = addMessage('ch_engineering', 'g_aurora', 'u_alex', 'Reminder that the ICE config falls back to host candidates on LAN. For internet calls you’ll want a TURN server. Docs are in the README.', 110);
  addReaction(e2, 'u_sam', '📝');
  addMessage('ch_engineering', 'g_aurora', 'u_sam', 'Also added a speaking detector for the voice UI. It’s a WebAudio analyser, not a black box. Feels good.', 85);
  addMessage('ch_engineering', 'g_aurora', 'u_alex', 'Next up: thread unread state. I have a plan and it involves exactly one extra column.', 70);
  const em3 = addMessage('ch_engineering', 'g_aurora', 'u_nova', 'Famous last words.', 68);
  addReaction(em3, 'u_sam', '💀');

  // #shipping
  const s1 = addMessage('ch_shipping', 'g_aurora', 'u_nova', 'This week: message grouping polish, thread panel, invite links, and the new voice stage. What’s everyone shipping?', 300);
  addMessage('ch_shipping', 'g_aurora', 'u_mia', 'Design tokens + the spring theme. It’s called Sakura and it’s going to make everyone emotional.', 296);
  addMessage('ch_shipping', 'g_aurora', 'u_alex', 'Threads backend. If it works first try I’ll buy everyone lunch.', 290);
  addMessage('ch_shipping', 'g_aurora', 'u_sam', 'Voice stage + screen share. Testing on two laptops and a very patient cat.', 286);
  addMessage('ch_shipping', 'g_aurora', 'u_june', 'Community AMA draft. Also, someone remind me to book the room.', 280);

  // #memes
  const meme1 = addMessage('ch_memes', 'g_aurora', 'u_sam', 'me: I’ll just add one more track\nalso me: *opens a second synthesizer*', 200);
  addReaction(meme1, 'u_mia', '😂'); addReaction(meme1, 'u_alex', '😂');
  addMessage('ch_memes', 'g_aurora', 'u_alex', 'status: 200 OK\nbody: {"emotion":"fine"}', 190);
  const meme2 = addMessage('ch_memes', 'g_aurora', 'u_mia', 'graphic design is my passion (the kerning is a crime)', 188, { fileId: artwork.grid });
  addReaction(meme2, 'u_nova', '😂'); addReaction(meme2, 'u_sam', '🔥'); addReaction(meme2, 'u_alex', '👀');

  // #off-topic
  addMessage('ch_offtopic', 'g_aurora', 'u_june', 'Important poll: best late-night food. I will not be taking questions.', 260);
  addMessage('ch_offtopic', 'g_aurora', 'u_sam', 'Ramen. Next.', 256);
  addMessage('ch_offtopic', 'g_aurora', 'u_mia', 'Fries with an unreasonable amount of aioli.', 252);
  addMessage('ch_offtopic', 'g_aurora', 'u_alex', 'Cereal. It’s efficient.', 248);
  const cereal = addMessage('ch_offtopic', 'g_aurora', 'u_june', 'I’m going to pretend I didn’t read that.', 247);
  addReaction(cereal, 'u_nova', '😐'); addReaction(cereal, 'u_june', '💀');

  // Threads — side conversations attached to real parent messages.
  const insThread = db.prepare(`INSERT INTO channels
    (id, guild_id, name, topic, type, category_id, position, parent_channel_id, parent_message_id, created_by, created_at)
    VALUES (?, ?, ?, '', 'thread', NULL, 0, ?, ?, ?, ?)`);
  insThread.run('th_yaml', 'g_aurora', 'YAML trust issues', 'ch_general', gm2, 'u_alex', t - 234 * min);
  addMessage('th_yaml', 'g_aurora', 'u_nova', 'Putting this quote in the deck with zero context.', 231);
  addMessage('th_yaml', 'g_aurora', 'u_mia', 'The deck is just a YAML file with better fonts.', 229);
  addMessage('th_yaml', 'g_aurora', 'u_alex', 'Both of you are a menace. I’m adding a lint rule.', 226);

  insThread.run('th_turn', 'g_aurora', 'TURN server notes', 'ch_engineering', e2, 'u_sam', t - 105 * min);
  addMessage('th_turn', 'g_aurora', 'u_alex', 'For anyone testing across networks: coturn with TLS on 5349, then add it to the ICE server list. Host candidates alone will not cross NAT.', 102);
  addMessage('th_turn', 'g_aurora', 'u_sam', 'Tested it from the coffee shop. Audio connected in under a second once TURN was in the list.', 96);
  addMessage('th_turn', 'g_aurora', 'u_nova', 'Add that to the self-hosting notes and call it done.', 92);

  // Night Shift
  addMessage('ch_lobby', 'g_night', 'u_alex', 'Game night at 9. Bring your worst loadout and your best attitude.', 180);
  addMessage('ch_lobby', 'g_night', 'u_sam', 'I’ll be there. Fair warning: I have been practicing.', 165);
  addMessage('ch_lobby', 'g_night', 'u_nova', 'That’s the scariest sentence I’ve read all week.', 160);
  addMessage('ch_clips', 'g_night', 'u_kai', 'One-tap. No scope. I have peaked as a human being.', 140);
  addMessage('ch_clips', 'g_night', 'u_alex', 'The clip is 47 seconds of walking and 2 seconds of glory.', 136);
  addMessage('ch_schedule', 'g_night', 'u_alex', 'Friday: co-op chaos\nSaturday: racing night\nSunday: recovery + bad movies', 300);

  // DMs
  const insDm = db.prepare(`INSERT INTO channels (id, guild_id, name, topic, type, created_at) VALUES (?, NULL, ?, '', ?, ?)`);
  const insDmMember = db.prepare('INSERT INTO dm_members (channel_id, user_id, joined_at) VALUES (?, ?, ?)');
  const dmDefinitions = [
    ['dm_nova_alex', 'direct', ['u_nova', 'u_alex']],
    ['dm_nova_mia', 'direct', ['u_nova', 'u_mia']],
    ['dm_crew', 'group', ['u_nova', 'u_alex', 'u_mia', 'u_sam']],
  ];
  for (const [id, type, members] of dmDefinitions) insDm.run(id, type === 'group' ? 'Friday Crew' : '', type === 'group' ? 'group_dm' : 'dm', t - 30 * day);
  for (const [id, , members] of dmDefinitions) for (const userId of members) insDmMember.run(id, userId, t - 30 * day);

  addMessage('dm_nova_alex', null, 'u_alex', 'The deploy is green. I’m going to stare at the ceiling for twenty minutes.', 95 * 60);
  addMessage('dm_nova_alex', null, 'u_nova', 'You earned it. The new voice stage looks incredible.', 94 * 60);
  addMessage('dm_nova_alex', null, 'u_alex', 'Sam did the heavy lifting. I just made the buttons not overlap.', 93 * 60);
  addMessage('dm_nova_alex', null, 'u_nova', 'That’s 80% of product design.', 92 * 60);
  addMessage('dm_nova_mia', null, 'u_mia', 'Sakura theme preview is in the appearance menu. Tell me it doesn’t feel like spring.', 200);
  addMessage('dm_nova_mia', null, 'u_nova', 'It feels like spring. The good kind. Not the pollen kind.', 195);
  addMessage('dm_crew', null, 'u_alex', 'Crew check: who’s around Friday?', 150);
  addMessage('dm_crew', null, 'u_sam', 'I’m in. I’ll bring the good mic.', 148);
  addMessage('dm_crew', null, 'u_mia', 'In. I’ll bring the bad opinions.', 146);
  const crewLast = addMessage('dm_crew', null, 'u_nova', 'Perfect. It’s a date. A very normal, entirely platonic group call date.', 144);

  // Friendships
  const insFriend = db.prepare('INSERT INTO friendships (user_id, friend_id, status, created_at) VALUES (?, ?, ?, ?)');
  for (const friend of ['u_alex', 'u_mia', 'u_sam', 'u_june']) {
    insFriend.run('u_nova', friend, 'accepted', t - 20 * day);
    insFriend.run(friend, 'u_nova', 'accepted', t - 20 * day);
  }
  insFriend.run('u_kai', 'u_nova', 'pending', t - 2 * hour);
  insFriend.run('u_alex', 'u_june', 'accepted', t - 12 * day);
  insFriend.run('u_june', 'u_alex', 'accepted', t - 12 * day);

  // Read states. Nova has a few unread channels on purpose.
  const insRead = db.prepare('INSERT INTO read_states (user_id, channel_id, last_read_id, muted, pinned) VALUES (?, ?, ?, ?, ?)');
  const allChannels = db.prepare('SELECT id, guild_id FROM channels').all();
  for (const channel of allChannels) {
    const maxRow = db.prepare('SELECT MAX(id) AS maxId FROM messages WHERE channel_id = ?').get(channel.id);
    const maxId = Number(maxRow?.maxId || 0);
    let readTo = maxId;
    if (channel.id === 'ch_general') readTo = Math.max(0, maxId - 4);
    if (channel.id === 'ch_design') readTo = Math.max(0, maxId - 2);
    if (channel.id === 'ch_lobby') readTo = 0;
    if (channel.id === 'dm_crew') readTo = maxId;
    insRead.run('u_nova', channel.id, readTo, channel.id === 'ch_memes' ? 1 : 0, 0);
  }
  for (const user of ['u_alex', 'u_mia', 'u_sam', 'u_june', 'u_kai']) {
    for (const channel of allChannels) {
      const maxRow = db.prepare('SELECT MAX(id) AS maxId FROM messages WHERE channel_id = ?').get(channel.id);
      insRead.run(user, channel.id, Number(maxRow?.maxId || 0), 0, 0);
    }
  }

  // Pin the welcome + announcement in cache.
  db.prepare('UPDATE messages SET pinned = 1 WHERE id IN (?, ?)').run(welcome, announce);
  return true;
}
