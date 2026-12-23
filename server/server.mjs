import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import {
  openDatabase, seedIfEmpty, verifyPassword, hashPassword, uid, now,
} from './db.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.LYRA_DATA_DIR ? path.resolve(process.env.LYRA_DATA_DIR) : path.join(ROOT, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const PORT = Number(process.env.PORT || 4322);
const HOST = process.env.HOST || '0.0.0.0';
const MAX_UPLOAD = 4 * 1024 * 1024 * 1024;
const MAX_JSON = 1024 * 1024;
const SESSION_DAYS = 30;
const COOKIE = 'lyra_session';
const VERSION = '1.0.0';
const PUBLIC_MODE = /^(1|true|yes|on)$/i.test(String(process.env.LYRA_PUBLIC || '').trim());
const DEMO_PASSWORD = 'lyra1234';
const DEMO_USERNAMES = new Set(['alex', 'mia', 'sam', 'june', 'kai', 'nova', 'lyra']);
const ICE_SERVERS = (() => {
  try {
    const parsed = JSON.parse(process.env.LYRA_ICE_SERVERS || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
})();

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const db = openDatabase(DATA_DIR);
const seededNow = seedIfEmpty(db, UPLOAD_DIR);

class HttpError extends Error {
  constructor(status, message, code = 'error', extra = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

const safeJson = (text, fallback = {}) => {
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' ? value : fallback;
  } catch {
    return fallback;
  }
};

function readJson(req, limit = MAX_JSON) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new HttpError(413, 'Request body is too large.', 'body_too_large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(value && typeof value === 'object' ? value : {});
      } catch {
        reject(new HttpError(400, 'Invalid JSON body.', 'invalid_json'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, value) {
  if (res.headersSent) return;
  const body = JSON.stringify(value);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function sendError(res, error) {
  const status = error.status || 500;
  if (status >= 500) console.error('[lyra]', error);
  sendJson(res, status, {
    error: error.message || 'Something went wrong.',
    code: error.code || 'error',
    ...(error.extra ? { detail: error.extra } : {}),
  });
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    try {
      out[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
    } catch { /* ignore malformed cookies */ }
  }
  return out;
}

function setSessionCookie(res, token) {
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`);
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function authUser(req) {
  const token = parseCookies(req)[COOKIE];
  if (!token) return null;
  const session = db.prepare('SELECT * FROM sessions WHERE token = ?').get(token);
  if (!session || Number(session.expires_at) < now()) {
    if (session) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(session.user_id);
  if (!user) return null;
  return { user, token };
}

function requireUser(req) {
  const auth = authUser(req);
  if (!auth) throw new HttpError(401, 'Sign in to continue.', 'unauthorized');
  touchSeen(auth.user.id);
  return auth;
}

const seenTouched = new Map();
function touchSeen(userId) {
  const last = seenTouched.get(userId) || 0;
  if (now() - last < 20_000) return;
  seenTouched.set(userId, now());
  db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now(), userId);
}

/* ---------------------------------- data ---------------------------------- */

const userRow = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
const fileRow = (id) => (id ? db.prepare('SELECT * FROM files WHERE id = ?').get(id) : null);
const guildRow = (id) => db.prepare('SELECT * FROM guilds WHERE id = ?').get(id);
const channelRow = (id) => db.prepare('SELECT * FROM channels WHERE id = ?').get(id);
const settingsOf = (row) => safeJson(row?.settings, {});
const isOnline = (userId) => (sseClients.get(userId)?.size || 0) > 0;

function publicUser(row, viewerId) {
  if (!row) return null;
  const connected = isOnline(row.id);
  const self = row.id === viewerId;
  const status = row.status || 'online';
  const online = Boolean(row.is_bot || (connected && status !== 'invisible' && status !== 'offline'));
  return {
    id: row.id,
    username: row.username,
    name: row.name,
    bio: row.bio,
    pronouns: row.pronouns,
    avatarColor: row.avatar_color,
    avatarFileId: row.avatar_file_id || null,
    bannerColor: row.banner_color,
    accentColor: row.accent_color,
    status: self || online ? status : 'offline',
    online,
    customStatus: row.custom_status,
    customStatusEmoji: row.custom_status_emoji,
    isBot: Boolean(row.is_bot),
    lastSeen: online || self ? Number(row.last_seen) : null,
    createdAt: Number(row.created_at),
  };
}

function fileView(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    mime: row.mime,
    size: Number(row.size),
    url: `/api/files/${row.id}`,
    width: row.width ? Number(row.width) : null,
    height: row.height ? Number(row.height) : null,
    duration: row.duration ? Number(row.duration) : null,
  };
}

function guildMemberRow(guildId, userId) {
  return db.prepare('SELECT * FROM guild_members WHERE guild_id = ? AND user_id = ?').get(guildId, userId);
}

function guildMemberIds(guildId) {
  return db.prepare('SELECT user_id FROM guild_members WHERE guild_id = ?').all(guildId).map((row) => row.user_id);
}

function guildRoleRows(guildId) {
  return db.prepare('SELECT * FROM roles WHERE guild_id = ? ORDER BY position DESC, name ASC').all(guildId);
}

function memberRoleRows(guildId, userId) {
  return db.prepare(`SELECT r.* FROM member_roles mr JOIN roles r ON r.id = mr.role_id
    WHERE mr.guild_id = ? AND mr.user_id = ? ORDER BY r.position DESC`).all(guildId, userId);
}

function isGuildAdmin(guild, userId) {
  if (!guild) return false;
  if (guild.owner_id === userId) return true;
  return memberRoleRows(guild.id, userId).some((role) => Boolean(role.admin));
}

function requireGuildMember(guildId, userId) {
  const guild = guildRow(guildId);
  if (!guild) throw new HttpError(404, 'Server not found.', 'guild_not_found');
  const member = guildMemberRow(guildId, userId);
  if (!member) throw new HttpError(403, 'You are not a member of this server.', 'not_a_member');
  return { guild, member };
}

function requireGuildAdmin(guildId, userId) {
  const { guild, member } = requireGuildMember(guildId, userId);
  if (!isGuildAdmin(guild, userId)) throw new HttpError(403, 'You need the Manage Server permission.', 'forbidden');
  return { guild, member };
}

function dmMemberRow(channelId, userId) {
  return db.prepare('SELECT * FROM dm_members WHERE channel_id = ? AND user_id = ?').get(channelId, userId);
}

function channelAudience(channel) {
  if (channel.guild_id) return guildMemberIds(channel.guild_id);
  return db.prepare('SELECT user_id FROM dm_members WHERE channel_id = ?').all(channel.id).map((r) => r.user_id);
}

function requireChannelAccess(channelId, userId) {
  const channel = channelRow(channelId);
  if (!channel) throw new HttpError(404, 'Channel not found.', 'channel_not_found');
  if (channel.guild_id) {
    if (!guildMemberRow(channel.guild_id, userId)) throw new HttpError(403, 'You are not a member of this server.', 'not_a_member');
  } else if (!dmMemberRow(channelId, userId)) {
    throw new HttpError(403, 'You are not part of this conversation.', 'not_a_member');
  }
  return channel;
}

function channelReadRow(userId, channelId) {
  return db.prepare('SELECT * FROM read_states WHERE user_id = ? AND channel_id = ?').get(userId, channelId);
}

function ensureReadRow(userId, channelId, lastReadId = 0) {
  const existing = channelReadRow(userId, channelId);
  if (existing) return existing;
  db.prepare('INSERT INTO read_states (user_id, channel_id, last_read_id, muted, pinned) VALUES (?, ?, ?, 0, 0)')
    .run(userId, channelId, lastReadId);
  return channelReadRow(userId, channelId);
}

function latestMessage(channelId) {
  return db.prepare('SELECT * FROM messages WHERE channel_id = ? AND deleted = 0 ORDER BY id DESC LIMIT 1').get(channelId);
}

function unreadFor(userId, channelId) {
  const read = channelReadRow(userId, channelId);
  const lastRead = Number(read?.last_read_id || 0);
  return Number(db.prepare(`SELECT COUNT(*) AS n FROM messages
    WHERE channel_id = ? AND id > ? AND sender_id IS NOT ? AND deleted = 0`)
    .get(channelId, lastRead, userId).n);
}

function mentionCountFor(user, channelId) {
  const read = channelReadRow(user.id, channelId);
  const lastRead = Number(read?.last_read_id || 0);
  const rows = db.prepare(`SELECT text FROM messages
    WHERE channel_id = ? AND id > ? AND sender_id IS NOT ? AND deleted = 0 AND text LIKE '%@%'`)
    .all(channelId, lastRead, user.id);
  const needle = `@${user.username.toLowerCase()}`;
  return rows.filter((row) => row.text.toLowerCase().includes(needle) || row.text.toLowerCase().includes('@everyone')).length;
}

function messagePreview(row) {
  if (!row) return '';
  if (row.deleted) return 'Message deleted';
  if (row.kind === 'system') return row.text;
  if (row.file_id) {
    const file = fileRow(row.file_id);
    const kind = file?.mime?.startsWith('image/') ? 'Photo' : file?.mime?.startsWith('video/') ? 'Video' : file?.name || 'File';
    return row.text ? `${row.text.slice(0, 120)} · ${kind}` : kind;
  }
  return row.text.slice(0, 160);
}

function reactionSummary(messageId, viewerId) {
  return db.prepare(`SELECT emoji, COUNT(*) AS count, MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS me
    FROM reactions WHERE message_id = ? GROUP BY emoji ORDER BY MIN(created_at) ASC`)
    .all(viewerId, messageId)
    .map((row) => ({ emoji: row.emoji, count: Number(row.count), me: Boolean(row.me) }));
}

function replyPreview(row) {
  if (!row) return null;
  const sender = userRow(row.sender_id);
  return {
    id: Number(row.id),
    text: messagePreview(row).slice(0, 180),
    senderId: row.sender_id,
    senderName: sender?.name || 'Unknown',
    kind: row.kind,
    deleted: Boolean(row.deleted),
  };
}

function messageView(row, viewerId) {
  if (!row) return null;
  const sender = row.sender_id ? userRow(row.sender_id) : null;
  const file = row.file_id && !row.deleted ? fileRow(row.file_id) : null;
  const reply = row.reply_to ? db.prepare('SELECT * FROM messages WHERE id = ?').get(row.reply_to) : null;
  return {
    id: Number(row.id),
    channelId: row.channel_id,
    guildId: row.guild_id || null,
    senderId: row.sender_id || null,
    sender: sender ? publicUser(sender, viewerId) : null,
    text: row.deleted ? '' : row.text,
    kind: row.deleted ? 'deleted' : row.kind,
    file: file ? fileView(file) : null,
    replyTo: replyPreview(reply),
    reactions: row.deleted ? [] : reactionSummary(Number(row.id), viewerId),
    sentAt: Number(row.sent_at),
    editedAt: row.edited_at ? Number(row.edited_at) : null,
    deleted: Boolean(row.deleted),
    pinned: Boolean(row.pinned),
    meta: safeJson(row.meta, {}),
  };
}

function lastMessageSummary(channelId, viewerId) {
  const row = latestMessage(channelId);
  if (!row) return null;
  return {
    id: Number(row.id),
    text: messagePreview(row).slice(0, 180),
    senderId: row.sender_id,
    senderName: row.sender_id ? userRow(row.sender_id)?.name || 'Unknown' : 'System',
    sentAt: Number(row.sent_at),
    kind: row.kind,
    hasFile: Boolean(row.file_id),
  };
}

function voiceParticipants(channelId, viewerId) {
  const map = voiceStates.get(channelId);
  if (!map) return [];
  return [...map.entries()].map(([userId, state]) => {
    const user = userRow(userId);
    return user ? {
      user: publicUser(user, viewerId),
      muted: Boolean(state.muted),
      deafened: Boolean(state.deafened),
      video: Boolean(state.video),
      sharing: Boolean(state.sharing),
      speaking: Boolean(state.speaking),
      joinedAt: Number(state.joinedAt),
    } : null;
  }).filter(Boolean);
}

function channelView(row, viewerId) {
  if (!row) return null;
  const read = ensureReadRow(viewerId, row.id, 0);
  const base = {
    id: row.id,
    guildId: row.guild_id || null,
    name: row.name,
    topic: row.topic,
    type: row.type,
    categoryId: row.category_id || null,
    position: Number(row.position),
    parentChannelId: row.parent_channel_id || null,
    parentMessageId: row.parent_message_id ? Number(row.parent_message_id) : null,
    slowmode: Number(row.slowmode || 0),
    createdBy: row.created_by || null,
    createdAt: Number(row.created_at),
    lastRead: Number(read.last_read_id),
    muted: Boolean(read.muted),
    pinned: Boolean(read.pinned),
    unread: unreadFor(viewerId, row.id),
    mentionCount: mentionCountFor(userRow(viewerId), row.id),
    lastMessage: lastMessageSummary(row.id, viewerId),
  };
  if (row.type === 'voice') base.voice = voiceParticipants(row.id, viewerId);
  return base;
}

function dmTitle(row, viewerId) {
  if (row.type === 'group_dm' && row.name) return row.name;
  const others = db.prepare(`SELECT u.* FROM dm_members dm JOIN users u ON u.id = dm.user_id
    WHERE dm.channel_id = ? AND dm.user_id <> ? ORDER BY u.name`).all(row.id, viewerId);
  if (!others.length) return 'Notes';
  return others.map((user) => user.name).join(', ');
}

function dmView(row, viewerId) {
  if (!row) return null;
  const members = db.prepare(`SELECT u.* FROM dm_members dm JOIN users u ON u.id = dm.user_id
    WHERE dm.channel_id = ? ORDER BY u.name`).all(row.id);
  const others = members.filter((user) => user.id !== viewerId);
  const read = ensureReadRow(viewerId, row.id, 0);
  const direct = row.type === 'dm' ? others[0] : null;
  return {
    id: row.id,
    type: row.type,
    name: dmTitle(row, viewerId),
    guildId: null,
    participants: members.map((user) => publicUser(user, viewerId)),
    peer: direct ? publicUser(direct, viewerId) : null,
    avatarColor: direct?.avatar_color || 'violet',
    avatarFileId: direct?.avatar_file_id || null,
    lastRead: Number(read.last_read_id),
    muted: Boolean(read.muted),
    pinned: Boolean(read.pinned),
    unread: unreadFor(viewerId, row.id),
    mentionCount: 0,
    lastMessage: lastMessageSummary(row.id, viewerId),
  };
}

function guildDetail(guildId, viewerId) {
  const guild = guildRow(guildId);
  if (!guild) return null;
  const member = guildMemberRow(guildId, viewerId);
  if (!member) return null;
  const roles = guildRoleRows(guildId);
  const roleMap = new Map(roles.map((role) => [role.id, role]));
  const members = db.prepare(`SELECT gm.*, u.* FROM guild_members gm JOIN users u ON u.id = gm.user_id
    WHERE gm.guild_id = ?`).all(guildId).map((row) => {
    const memberRoles = db.prepare(`SELECT role_id FROM member_roles WHERE guild_id = ? AND user_id = ?`).all(guildId, row.user_id)
      .map((r) => roleMap.get(r.role_id)).filter(Boolean).sort((a, b) => b.position - a.position);
    return {
      user: publicUser(row, viewerId),
      nickname: row.nickname || '',
      joinedAt: Number(row.joined_at),
      roleIds: memberRoles.map((role) => role.id),
      roles: memberRoles.map((role) => ({ id: role.id, name: role.name, color: role.color, position: Number(role.position), hoist: Boolean(role.hoist) })),
    };
  }).sort((a, b) => (a.nickname || a.user.name).localeCompare(b.nickname || b.user.name));
  const categories = db.prepare('SELECT * FROM categories WHERE guild_id = ? ORDER BY position ASC, name ASC').all(guildId)
    .map((cat) => ({ id: cat.id, name: cat.name, position: Number(cat.position) }));
  const channels = db.prepare(`SELECT * FROM channels WHERE guild_id = ? AND type <> 'thread'
    ORDER BY position ASC, name ASC`).all(guildId).map((channel) => channelView(channel, viewerId));
  const emojis = db.prepare('SELECT * FROM emojis WHERE guild_id = ? ORDER BY name ASC').all(guildId)
    .map((emoji) => ({ id: emoji.id, name: emoji.name, fileId: emoji.file_id, url: `/api/files/${emoji.file_id}` }));
  const myRoles = memberRoleRows(guildId, viewerId);
  return {
    id: guild.id,
    name: guild.name,
    description: guild.description,
    iconColor: guild.icon_color,
    iconFileId: guild.icon_file_id || null,
    bannerFileId: guild.banner_file_id || null,
    ownerId: guild.owner_id,
    inviteCode: guild.invite_code,
    vanity: guild.vanity || null,
    createdAt: Number(guild.created_at),
    roles: roles.map((role) => ({
      id: role.id, name: role.name, color: role.color, position: Number(role.position),
      hoist: Boolean(role.hoist), admin: Boolean(role.admin),
    })),
    categories,
    channels,
    members,
    emojis,
    memberCount: members.length,
    onlineCount: members.filter((m) => m.user.online).length,
    isAdmin: isGuildAdmin(guild, viewerId),
    isOwner: guild.owner_id === viewerId,
    myRoleIds: myRoles.map((role) => role.id),
    myPermissions: { manage: isGuildAdmin(guild, viewerId) },
  };
}

function allGuildsFor(userId) {
  return db.prepare('SELECT g.id FROM guilds g JOIN guild_members gm ON gm.guild_id = g.id WHERE gm.user_id = ? ORDER BY g.created_at ASC')
    .all(userId).map((row) => guildDetail(row.id, userId)).filter(Boolean);
}

function allDmsFor(userId) {
  return db.prepare(`SELECT c.* FROM channels c JOIN dm_members dm ON dm.channel_id = c.id
    WHERE dm.user_id = ? AND c.guild_id IS NULL ORDER BY c.created_at ASC`).all(userId)
    .map((row) => dmView(row, userId))
    .sort((a, b) => (b.lastMessage?.sentAt || 0) - (a.lastMessage?.sentAt || 0));
}

function friendsView(userId) {
  const rows = db.prepare(`SELECT f.friend_id, f.status AS friend_status, f.created_at AS requested_at, u.*
    FROM friendships f JOIN users u ON u.id = f.friend_id
    WHERE f.user_id = ? ORDER BY f.created_at DESC`).all(userId);
  const accepted = [];
  const incoming = [];
  const outgoing = [];
  for (const row of rows) {
    const user = publicUser(row, userId);
    if (row.friend_status === 'accepted') accepted.push(user);
    else if (row.friend_status === 'pending') outgoing.push({ user, createdAt: Number(row.requested_at) });
  }
  // Incoming requests are rows where somebody else targets me.
  const incomingRows = db.prepare(`SELECT f.user_id, f.created_at AS requested_at, u.*
    FROM friendships f JOIN users u ON u.id = f.user_id
    WHERE f.friend_id = ? AND f.status = 'pending' ORDER BY f.created_at DESC`).all(userId);
  for (const row of incomingRows) incoming.push({ user: publicUser(row, userId), createdAt: Number(row.requested_at) });
  return { accepted, incoming, outgoing };
}

function allEmojisFor(userId) {
  return db.prepare(`SELECT e.*, g.name AS guild_name FROM emojis e
    JOIN guilds g ON g.id = e.guild_id
    JOIN guild_members gm ON gm.guild_id = e.guild_id AND gm.user_id = ?
    ORDER BY e.name ASC`).all(userId)
    .map((emoji) => ({ id: emoji.id, name: emoji.name, fileId: emoji.file_id, url: `/api/files/${emoji.file_id}`, guildId: emoji.guild_id, guildName: emoji.guild_name }));
}

function serverMeta() {
  const lan = [];
  for (const rows of Object.values(os.networkInterfaces())) {
    for (const net of rows || []) {
      if (net.family === 'IPv4' && !net.internal) lan.push(`http://${net.address}:${PORT}`);
    }
  }
  return {
    name: 'Lyra',
    version: VERSION,
    port: PORT,
    lanUrls: lan,
    uploadLimit: MAX_UPLOAD,
    maxUploadGb: 4,
    perks: {
      active: true,
      label: 'All Nitro-equivalent perks — included',
      features: [
        '4 GB uploads and HD video',
        'Custom emoji everywhere',
        '1080p / 60fps screen share',
        'Custom profiles and banners',
        'Unlimited themes and accents',
        'Level 3 server perks on every server',
        'High-bitrate voice and stereo audio',
        'Unlimited pinned messages and threads',
      ],
    },
  };
}

function bootstrap(userId) {
  const row = userRow(userId);
  return {
    me: publicUser(row, userId),
    settings: settingsOf(row),
    guilds: allGuildsFor(userId),
    dms: allDmsFor(userId),
    friends: friendsView(userId),
    emojis: allEmojisFor(userId),
    server: serverMeta(),
  };
}

function guildAudience(guildId) {
  return guildMemberIds(guildId);
}

/* ------------------------------- realtime ------------------------------- */

const sseClients = new Map();
const voiceStates = new Map();

function sseAdd(userId, res) {
  if (!sseClients.has(userId)) sseClients.set(userId, new Set());
  const entry = { res, id: uid('', 4) };
  sseClients.get(userId).add(entry);
  return entry;
}

function sseRemove(userId, entry) {
  const set = sseClients.get(userId);
  if (!set) return;
  set.delete(entry);
  if (!set.size) sseClients.delete(userId);
}

function emitToUsers(userIds, payload) {
  const data = `data: ${JSON.stringify(payload)}\n\n`;
  for (const userId of new Set(userIds)) {
    const set = sseClients.get(userId);
    if (!set) continue;
    for (const entry of [...set]) {
      try {
        entry.res.write(data);
      } catch {
        sseRemove(userId, entry);
      }
    }
  }
}

function emitToAll(payload) {
  for (const userId of sseClients.keys()) emitToUsers([userId], payload);
}

function emitGuild(guildId, extra = {}) {
  const guild = guildRow(guildId);
  if (!guild) return;
  for (const userId of guildAudience(guildId)) {
    emitToUsers([userId], { type: 'guild_update', guild: guildDetail(guildId, userId), ...extra });
  }
}

function emitChannel(channelId, payloadFor) {
  const channel = channelRow(channelId);
  if (!channel) return;
  for (const userId of channelAudience(channel)) {
    emitToUsers([userId], typeof payloadFor === 'function' ? payloadFor(userId) : payloadFor);
  }
}

function broadcastPresence(userId) {
  const user = userRow(userId);
  if (!user) return;
  emitToAll({ type: 'presence', user: publicUser(user, null) });
}

function voiceView(channelId, viewerId) {
  return voiceParticipants(channelId, viewerId);
}

function emitVoice(channelId) {
  const channel = channelRow(channelId);
  if (!channel) return;
  for (const userId of channelAudience(channel)) {
    emitToUsers([userId], {
      type: 'voice_state',
      channelId,
      guildId: channel.guild_id || null,
      participants: voiceView(channelId, userId),
    });
  }
}

function leaveVoice(userId, channelId) {
  const map = voiceStates.get(channelId);
  if (!map || !map.has(userId)) return;
  map.delete(userId);
  if (!map.size) voiceStates.delete(channelId);
  emitVoice(channelId);
}

function leaveAllVoice(userId) {
  for (const [channelId, map] of [...voiceStates]) {
    if (map.has(userId)) {
      map.delete(userId);
      if (!map.size) voiceStates.delete(channelId);
      emitVoice(channelId);
    }
  }
}

function setVoiceState(userId, channelId, patch = {}) {
  if (!voiceStates.has(channelId)) voiceStates.set(channelId, new Map());
  const map = voiceStates.get(channelId);
  const current = map.get(userId) || { joinedAt: now() };
  map.set(userId, { ...current, ...patch });
  emitVoice(channelId);
}

/* -------------------------------- routes -------------------------------- */

function loginSession(userId, res) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = now() + SESSION_DAYS * 24 * 60 * 60 * 1000;
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(token, userId, now(), expires);
  setSessionCookie(res, token);
  return token;
}

const loginAttempts = new Map();
function checkLoginRate(ip) {
  const entry = loginAttempts.get(ip);
  const stamp = now();
  if (!entry || stamp > entry.reset) {
    loginAttempts.set(ip, { count: 1, reset: stamp + 10 * 60 * 1000 });
    return;
  }
  entry.count += 1;
  if (entry.count > 40) throw new HttpError(429, 'Too many attempts. Try again in a few minutes.', 'rate_limited');
}

const AVATAR_COLORS = ['aurora', 'ocean', 'rose', 'forest', 'sunset', 'mint', 'violet', 'ember'];
const DEFAULT_SETTINGS = { theme: 'midnight', accent: '#7c5cff', density: 'cozy', fontScale: 'm', showMembers: true, notifications: true };

function parseEmojiInput(value) {
  const text = String(value || '').trim();
  if (!text || text.length > 64) return null;
  if (text.startsWith(':') && text.endsWith(':')) {
    if (!/^:[a-zA-Z0-9_]{2,32}:$/.test(text)) return null;
    return text;
  }
  // Allow one emoji grapheme plus variation selectors/ZWJ sequences.
  if ([...text].length <= 12) return text;
  return null;
}

function cleanChannelName(value) {
  const name = String(value || '').trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9\-_]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return name.slice(0, 32);
}

function makeInviteCode() {
  for (let i = 0; i < 20; i += 1) {
    const code = crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 7);
    if (!db.prepare('SELECT 1 FROM guilds WHERE invite_code = ?').get(code)) return code;
  }
  return uid('', 6).toUpperCase();
}

function channelGuild(channel) {
  return channel.guild_id ? guildRow(channel.guild_id) : null;
}

function canManageChannel(channel, userId) {
  if (!channel.guild_id) return false;
  const guild = guildRow(channel.guild_id);
  if (!guild) return false;
  if (channel.type === 'thread' && channel.created_by === userId) return true;
  return isGuildAdmin(guild, userId);
}

function ensureGuildReadStates(userId, guildId, unreadWelcome = false) {
  const channels = db.prepare('SELECT id FROM channels WHERE guild_id = ?').all(guildId);
  for (const channel of channels) {
    const maxRow = db.prepare('SELECT MAX(id) AS maxId FROM messages WHERE channel_id = ?').get(channel.id);
    const maxId = Number(maxRow?.maxId || 0);
    ensureReadRow(userId, channel.id, unreadWelcome && channel.id === 'ch_welcome' ? 0 : maxId);
  }
}

function createDmChannel(userIds, creatorId) {
  const ids = [...new Set(userIds)].filter((id) => userRow(id));
  if (!ids.includes(creatorId)) ids.push(creatorId);
  if (ids.length < 2) throw new HttpError(400, 'Pick at least one person.', 'no_recipient');
  if (ids.length === 2) {
    const existing = db.prepare(`SELECT c.* FROM channels c
      JOIN dm_members a ON a.channel_id = c.id AND a.user_id = ?
      JOIN dm_members b ON b.channel_id = c.id AND b.user_id = ?
      WHERE c.type = 'dm'
      LIMIT 1`).get(ids[0], ids[1]);
    if (existing) return existing;
  }
  const id = uid('dm_');
  const type = ids.length === 2 ? 'dm' : 'group_dm';
  db.prepare(`INSERT INTO channels (id, guild_id, name, topic, type, created_at, created_by)
    VALUES (?, NULL, '', '', ?, ?, ?)`).run(id, type, now(), creatorId);
  const insMember = db.prepare('INSERT INTO dm_members (channel_id, user_id, joined_at) VALUES (?, ?, ?)');
  for (const userId of ids) insMember.run(id, userId, now());
  for (const userId of ids) ensureReadRow(userId, id, 0);
  return channelRow(id);
}

async function handleApi(req, res, url) {
  const { pathname, searchParams } = url;
  const method = req.method;
  const ip = req.socket.remoteAddress || 'local';

  if (method === 'POST' && pathname === '/api/register') {
    checkLoginRate(ip);
    const body = await readJson(req, 64 * 1024);
    const username = String(body.username || '').trim().toLowerCase();
    const name = String(body.name || '').trim();
    const password = String(body.password || '');
    if (!/^[a-z0-9_]{3,24}$/.test(username)) throw new HttpError(400, 'Username must be 3–24 characters: letters, numbers, underscore.', 'invalid_username');
    if (!name || name.length > 48) throw new HttpError(400, 'Add a display name (up to 48 characters).', 'invalid_name');
    if (password.length < 6) throw new HttpError(400, 'Password must be at least 6 characters.', 'weak_password');
    if (PUBLIC_MODE && DEMO_USERNAMES.has(username) && password === DEMO_PASSWORD) {
      throw new HttpError(400, 'That username is reserved for the demo workspace. Pick another name.', 'demo_reserved');
    }
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) throw new HttpError(409, 'That username is taken.', 'username_taken');
    const { salt, hash } = hashPassword(password);
    const id = uid('u_');
    const color = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
    db.prepare(`INSERT INTO users
      (id, username, name, bio, pronouns, password_hash, salt, avatar_color, banner_color, accent_color, status, custom_status, custom_status_emoji, is_bot, settings, last_seen, created_at)
      VALUES (?, ?, ?, '', '', ?, ?, ?, ?, '#7c5cff', 'online', '', '', 0, ?, ?, ?)`)
      .run(id, username, name, hash, salt, color, color, JSON.stringify(DEFAULT_SETTINGS), now(), now());
    // A friendly DM from Lyra so a new account isn't an empty room.
    const dm = createDmChannel(['u_lyra', id], 'u_lyra');
    const welcome = db.prepare(`INSERT INTO messages (channel_id, guild_id, sender_id, text, kind, sent_at, meta)
      VALUES (?, NULL, 'u_lyra', ?, 'text', ?, '{}')`)
      .run(dm.id, `Hey ${name.split(' ')[0]} — welcome to **Lyra** ✦\n\nThis is your own server, running locally. Join a server with an invite, or make one of your own. Every Nitro-style perk is already unlocked.`, now());
    db.prepare('UPDATE read_states SET last_read_id = 0 WHERE channel_id = ? AND user_id = ?').run(dm.id, id);
    loginSession(id, res);
    return sendJson(res, 201, bootstrap(id));
  }

  if (method === 'POST' && pathname === '/api/login') {
    checkLoginRate(ip);
    const body = await readJson(req, 64 * 1024);
    const username = String(body.username || '').trim().toLowerCase();
    const password = String(body.password || '');
    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    if (!user || user.password_hash === 'disabled' || !verifyPassword(password, user.salt, user.password_hash)) {
      throw new HttpError(401, 'Wrong username or password.', 'bad_credentials');
    }
    if (PUBLIC_MODE && DEMO_USERNAMES.has(user.username) && password === DEMO_PASSWORD) {
      throw new HttpError(403, 'Demo accounts are disabled on this public server. Sign in on the host machine and change the password first, then try again.', 'demo_disabled');
    }
    db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now(), user.id);
    loginSession(user.id, res);
    return sendJson(res, 200, bootstrap(user.id));
  }

  if (method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, {
      ok: true,
      name: 'Lyra',
      version: VERSION,
      uptime: Math.round(process.uptime()),
      public: PUBLIC_MODE,
      users: Number(db.prepare('SELECT COUNT(*) AS n FROM users').get().n),
      guilds: Number(db.prepare('SELECT COUNT(*) AS n FROM guilds').get().n),
      messages: Number(db.prepare('SELECT COUNT(*) AS n FROM messages').get().n),
    });
  }

  if (method === 'GET' && pathname.startsWith('/api/invites/')) {
    const code = decodeURIComponent(pathname.slice('/api/invites/'.length)).trim();
    const guild = db.prepare('SELECT * FROM guilds WHERE UPPER(invite_code) = ? OR vanity = ?').get(code.toUpperCase(), code.toLowerCase());
    if (!guild) throw new HttpError(404, 'This invite is invalid or has expired.', 'invite_not_found');
    const members = Number(db.prepare('SELECT COUNT(*) AS n FROM guild_members WHERE guild_id = ?').get(guild.id).n);
    return sendJson(res, 200, {
      invite: {
        code: guild.invite_code,
        guild: {
          id: guild.id,
          name: guild.name,
          description: guild.description,
          iconColor: guild.icon_color,
          iconFileId: guild.icon_file_id || null,
          bannerFileId: guild.banner_file_id || null,
          memberCount: members,
          onlineCount: guildMemberIds(guild.id).filter((id) => isOnline(id)).length,
        },
      },
    });
  }

  const auth = requireUser(req);
  const me = auth.user;

  if (method === 'POST' && pathname === '/api/logout') {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(auth.token);
    clearSessionCookie(res);
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'GET' && pathname === '/api/me') {
    return sendJson(res, 200, { me: publicUser(me, me.id), settings: settingsOf(me) });
  }

  if (method === 'GET' && pathname === '/api/bootstrap') {
    return sendJson(res, 200, bootstrap(me.id));
  }

  if (method === 'GET' && pathname === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(': connected\n\n');
    const wasOnline = isOnline(me.id);
    const entry = sseAdd(me.id, res);
    db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now(), me.id);
    if (!wasOnline) broadcastPresence(me.id);
    res.write(`data: ${JSON.stringify({ type: 'ready', online: true, serverTime: now() })}\n\n`);
    const heartbeat = setInterval(() => {
      try { res.write(': ping\n\n'); } catch { /* closed */ }
    }, 25_000);
    req.on('close', () => {
      clearInterval(heartbeat);
      sseRemove(me.id, entry);
      db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now(), me.id);
      if (!isOnline(me.id)) {
        leaveAllVoice(me.id);
        broadcastPresence(me.id);
      }
    });
    return;
  }

  if (method === 'PATCH' && pathname === '/api/me') {
    const body = await readJson(req, 64 * 1024);
    const updates = [];
    const params = [];
    const textField = (key, column, max, label, { trim = true } = {}) => {
      if (typeof body[key] !== 'string') return;
      let value = trim ? body[key].trim() : body[key];
      if (value.length > max) throw new HttpError(400, `${label} must be ${max} characters or fewer.`, 'invalid_' + key);
      updates.push(`${column} = ?`); params.push(value);
    };
    textField('name', 'name', 48, 'Display name');
    if (typeof body.name === 'string' && !body.name.trim()) throw new HttpError(400, 'Display name cannot be empty.', 'invalid_name');
    textField('bio', 'bio', 190, 'Bio');
    textField('pronouns', 'pronouns', 32, 'Pronouns');
    textField('customStatus', 'custom_status', 128, 'Status');
    textField('customStatusEmoji', 'custom_status_emoji', 16, 'Status emoji');
    if (typeof body.username === 'string') {
      const username = body.username.trim().toLowerCase();
      if (!/^[a-z0-9_]{3,24}$/.test(username)) throw new HttpError(400, 'Username must be 3–24 characters: letters, numbers, underscore.', 'invalid_username');
      if (db.prepare('SELECT 1 FROM users WHERE username = ? AND id <> ?').get(username, me.id)) throw new HttpError(409, 'That username is taken.', 'username_taken');
      updates.push('username = ?'); params.push(username);
    }
    if (typeof body.avatarColor === 'string' && AVATAR_COLORS.includes(body.avatarColor)) {
      updates.push('avatar_color = ?'); params.push(body.avatarColor);
    }
    if (typeof body.bannerColor === 'string' && AVATAR_COLORS.includes(body.bannerColor)) {
      updates.push('banner_color = ?'); params.push(body.bannerColor);
    }
    if (typeof body.accentColor === 'string' && /^#[0-9a-f]{6}$/i.test(body.accentColor)) {
      updates.push('accent_color = ?'); params.push(body.accentColor);
    }
    if (typeof body.avatarFileId === 'string') {
      if (body.avatarFileId && !fileRow(body.avatarFileId)) throw new HttpError(400, 'Avatar file not found.', 'file_not_found');
      updates.push('avatar_file_id = ?'); params.push(body.avatarFileId || null);
    }
    if (typeof body.status === 'string' && ['online', 'idle', 'dnd', 'invisible', 'offline'].includes(body.status)) {
      updates.push('status = ?'); params.push(body.status);
    }
    if (body.settings && typeof body.settings === 'object') {
      const current = settingsOf(me);
      const next = { ...current, ...body.settings };
      if (next.theme && !['midnight', 'carbon', 'daylight', 'frost', 'sakura', 'ember'].includes(next.theme)) next.theme = 'midnight';
      if (next.density && !['cozy', 'compact'].includes(next.density)) next.density = 'cozy';
      if (next.fontScale && !['s', 'm', 'l'].includes(next.fontScale)) next.fontScale = 'm';
      if (next.accent && !/^#[0-9a-f]{6}$/i.test(next.accent)) next.accent = current.accent || '#7c5cff';
      updates.push('settings = ?'); params.push(JSON.stringify(next));
    }
    if (!updates.length) throw new HttpError(400, 'Nothing to update.', 'empty_update');
    updates.push('last_seen = ?'); params.push(now()); params.push(me.id);
    db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    const updated = userRow(me.id);
    const user = publicUser(updated, me.id);
    broadcastPresence(me.id);
    return sendJson(res, 200, { me: user, settings: settingsOf(updated) });
  }

  if (method === 'POST' && pathname === '/api/me/password') {
    const body = await readJson(req, 32 * 1024);
    const current = String(body.current || '');
    const next = String(body.next || '');
    if (!verifyPassword(current, me.salt, me.password_hash)) throw new HttpError(403, 'Current password is incorrect.', 'bad_password');
    if (next.length < 6) throw new HttpError(400, 'New password must be at least 6 characters.', 'weak_password');
    const { salt, hash } = hashPassword(next);
    db.prepare('UPDATE users SET salt = ?, password_hash = ? WHERE id = ?').run(salt, hash, me.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token <> ?').run(me.id, auth.token);
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'POST' && pathname === '/api/presence') {
    const body = await readJson(req, 16 * 1024);
    const status = ['online', 'idle', 'dnd', 'invisible', 'offline'].includes(body.status) ? body.status : me.status;
    const customStatus = typeof body.customStatus === 'string' ? body.customStatus.trim().slice(0, 128) : me.custom_status;
    const emoji = typeof body.customStatusEmoji === 'string' ? body.customStatusEmoji.slice(0, 16) : me.custom_status_emoji;
    db.prepare('UPDATE users SET status = ?, custom_status = ?, custom_status_emoji = ?, last_seen = ? WHERE id = ?')
      .run(status, customStatus, emoji, now(), me.id);
    const user = publicUser(userRow(me.id), me.id);
    broadcastPresence(me.id);
    return sendJson(res, 200, { me: user });
  }

  if (method === 'GET' && pathname === '/api/guilds') {
    return sendJson(res, 200, { guilds: allGuildsFor(me.id) });
  }

  if (method === 'POST' && pathname === '/api/guilds') {
    const body = await readJson(req, 32 * 1024);
    const name = String(body.name || '').trim();
    if (!name || name.length > 64) throw new HttpError(400, 'Server name must be 1–64 characters.', 'invalid_name');
    const iconColor = AVATAR_COLORS.includes(body.iconColor) ? body.iconColor : AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
    const guildId = uid('g_');
    const code = makeInviteCode();
    const t = now();
    db.prepare(`INSERT INTO guilds (id, name, description, icon_color, owner_id, invite_code, created_at)
      VALUES (?, ?, '', ?, ?, ?, ?)`).run(guildId, name, iconColor, me.id, code, t);
    const ownerRole = uid('r_');
    const memberRole = uid('r_');
    const insRole = db.prepare('INSERT INTO roles (id, guild_id, name, color, position, hoist, admin, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    insRole.run(ownerRole, guildId, 'Owner', '#f5c451', 100, 1, 1, t);
    insRole.run(memberRole, guildId, 'Member', '#9aa7bd', 10, 0, 0, t);
    db.prepare('INSERT INTO guild_members (guild_id, user_id, nickname, joined_at) VALUES (?, ?, ?, ?)').run(guildId, me.id, '', t);
    db.prepare('INSERT INTO member_roles (guild_id, user_id, role_id) VALUES (?, ?, ?)').run(guildId, me.id, ownerRole);
    const catText = uid('cat_');
    const catVoice = uid('cat_');
    db.prepare('INSERT INTO categories (id, guild_id, name, position) VALUES (?, ?, ?, ?)').run(catText, guildId, 'Text channels', 0);
    db.prepare('INSERT INTO categories (id, guild_id, name, position) VALUES (?, ?, ?, ?)').run(catVoice, guildId, 'Voice channels', 1);
    const general = uid('ch_');
    const lounge = uid('ch_');
    const insChannel = db.prepare(`INSERT INTO channels (id, guild_id, name, topic, type, category_id, position, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    insChannel.run(general, guildId, 'general', 'The first channel. Say something.', 'text', catText, 0, me.id, t);
    insChannel.run(lounge, guildId, 'Lounge', 'Hop in and talk.', 'voice', catVoice, 0, me.id, t);
    db.prepare(`INSERT INTO messages (channel_id, guild_id, sender_id, text, kind, sent_at, pinned, meta)
      VALUES (?, ?, NULL, ?, 'system', ?, 0, '{}')`)
      .run(general, guildId, `Welcome to ${name}. This is the start of #general.`, t);
    ensureGuildReadStates(me.id, guildId, false);
    const guild = guildDetail(guildId, me.id);
    emitToUsers([me.id], { type: 'guild_joined', guild });
    return sendJson(res, 201, { guild });
  }

  let match = pathname.match(/^\/api\/guilds\/([^/]+)$/);
  if (match && method === 'GET') {
    const guildId = decodeURIComponent(match[1]);
    requireGuildMember(guildId, me.id);
    return sendJson(res, 200, { guild: guildDetail(guildId, me.id) });
  }

  if (match && method === 'PATCH') {
    const guildId = decodeURIComponent(match[1]);
    const { guild } = requireGuildAdmin(guildId, me.id);
    const body = await readJson(req, 64 * 1024);
    const updates = [];
    const params = [];
    if (typeof body.name === 'string') {
      const name = body.name.trim();
      if (!name || name.length > 64) throw new HttpError(400, 'Server name must be 1–64 characters.', 'invalid_name');
      updates.push('name = ?'); params.push(name);
    }
    if (typeof body.description === 'string') {
      if (body.description.length > 300) throw new HttpError(400, 'Description must be 300 characters or fewer.', 'invalid_description');
      updates.push('description = ?'); params.push(body.description.trim());
    }
    if (typeof body.iconColor === 'string' && AVATAR_COLORS.includes(body.iconColor)) {
      updates.push('icon_color = ?'); params.push(body.iconColor);
    }
    if (typeof body.iconFileId === 'string') {
      if (body.iconFileId && !fileRow(body.iconFileId)) throw new HttpError(400, 'Image not found.', 'file_not_found');
      updates.push('icon_file_id = ?'); params.push(body.iconFileId || null);
    }
    if (typeof body.bannerFileId === 'string') {
      if (body.bannerFileId && !fileRow(body.bannerFileId)) throw new HttpError(400, 'Image not found.', 'file_not_found');
      updates.push('banner_file_id = ?'); params.push(body.bannerFileId || null);
    }
    if (typeof body.vanity === 'string') {
      const vanity = body.vanity.trim().toLowerCase();
      if (vanity && !/^[a-z0-9-]{3,24}$/.test(vanity)) throw new HttpError(400, 'Vanity URL must be 3–24 characters: letters, numbers, hyphen.', 'invalid_vanity');
      if (vanity && db.prepare('SELECT 1 FROM guilds WHERE vanity = ? AND id <> ?').get(vanity, guildId)) throw new HttpError(409, 'That vanity URL is taken.', 'vanity_taken');
      updates.push('vanity = ?'); params.push(vanity || null);
    }
    if (!updates.length) throw new HttpError(400, 'Nothing to update.', 'empty_update');
    params.push(guildId);
    db.prepare(`UPDATE guilds SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    emitGuild(guildId);
    return sendJson(res, 200, { guild: guildDetail(guildId, me.id) });
  }

  if (match && method === 'DELETE') {
    const guildId = decodeURIComponent(match[1]);
    const guild = guildRow(guildId);
    if (!guild) throw new HttpError(404, 'Server not found.', 'guild_not_found');
    if (guild.owner_id !== me.id) throw new HttpError(403, 'Only the owner can delete this server.', 'forbidden');
    const members = guildMemberIds(guildId);
    for (const channel of db.prepare('SELECT id FROM channels WHERE guild_id = ?').all(guildId)) {
      voiceStates.delete(channel.id);
      emitVoice(channel.id);
    }
    db.prepare('DELETE FROM guilds WHERE id = ?').run(guildId);
    for (const userId of members) emitToUsers([userId], { type: 'guild_removed', guildId });
    return sendJson(res, 200, { ok: true });
  }

  match = pathname.match(/^\/api\/guilds\/([^/]+)\/invites$/);
  if (match && method === 'POST') {
    const guildId = decodeURIComponent(match[1]);
    requireGuildAdmin(guildId, me.id);
    const body = await readJson(req, 16 * 1024);
    const code = makeInviteCode();
    if (body.rotate) db.prepare('UPDATE guilds SET invite_code = ? WHERE id = ?').run(code, guildId);
    return sendJson(res, 200, { inviteCode: body.rotate ? code : guildRow(guildId).invite_code, guild: guildDetail(guildId, me.id) });
  }

  match = pathname.match(/^\/api\/invites\/([^/]+)\/join$/);
  if (match && method === 'POST') {
    const code = decodeURIComponent(match[1]).trim();
    const guild = db.prepare('SELECT * FROM guilds WHERE UPPER(invite_code) = ? OR vanity = ?').get(code.toUpperCase(), code.toLowerCase());
    if (!guild) throw new HttpError(404, 'This invite is invalid or has expired.', 'invite_not_found');
    if (guildMemberRow(guild.id, me.id)) {
      return sendJson(res, 200, { guild: guildDetail(guild.id, me.id), alreadyMember: true });
    }
    db.prepare('INSERT INTO guild_members (guild_id, user_id, nickname, joined_at) VALUES (?, ?, ?, ?)').run(guild.id, me.id, '', now());
    const memberRole = db.prepare("SELECT * FROM roles WHERE guild_id = ? AND name = 'Member' ORDER BY position ASC LIMIT 1").get(guild.id);
    if (memberRole) db.prepare('INSERT INTO member_roles (guild_id, user_id, role_id) VALUES (?, ?, ?)').run(guild.id, me.id, memberRole.id);
    ensureGuildReadStates(me.id, guild.id, true);
    const general = db.prepare("SELECT * FROM channels WHERE guild_id = ? AND type = 'text' ORDER BY position ASC LIMIT 1").get(guild.id);
    if (general) {
      const system = db.prepare(`INSERT INTO messages (channel_id, guild_id, sender_id, text, kind, sent_at, meta)
        VALUES (?, ?, NULL, ?, 'system', ?, '{}')`).run(general.id, guild.id, `${me.name} joined the server.`, now());
      emitChannel(general.id, (userId) => ({
        type: 'message',
        channelId: general.id,
        message: messageView(db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(system.lastInsertRowid)), userId),
        channel: channelView(general, userId),
      }));
    }
    const detail = guildDetail(guild.id, me.id);
    emitToUsers([me.id], { type: 'guild_joined', guild: detail });
    emitGuild(guild.id);
    return sendJson(res, 200, { guild: detail });
  }

  match = pathname.match(/^\/api\/guilds\/([^/]+)\/leave$/);
  if (match && method === 'POST') {
    const guildId = decodeURIComponent(match[1]);
    const { guild } = requireGuildMember(guildId, me.id);
    if (guild.owner_id === me.id) throw new HttpError(400, 'Transfer or delete the server before leaving.', 'owner_cannot_leave');
    db.prepare('DELETE FROM guild_members WHERE guild_id = ? AND user_id = ?').run(guildId, me.id);
    db.prepare('DELETE FROM member_roles WHERE guild_id = ? AND user_id = ?').run(guildId, me.id);
    for (const channel of db.prepare('SELECT id FROM channels WHERE guild_id = ?').all(guildId)) leaveVoice(me.id, channel.id);
    emitToUsers([me.id], { type: 'guild_removed', guildId });
    emitGuild(guildId);
    return sendJson(res, 200, { ok: true });
  }

  match = pathname.match(/^\/api\/guilds\/([^/]+)\/members\/([^/]+)$/);
  if (match && method === 'PATCH') {
    const guildId = decodeURIComponent(match[1]);
    const userId = decodeURIComponent(match[2]);
    const { guild } = requireGuildAdmin(guildId, me.id);
    requireGuildMember(guildId, userId);
    if (userId === guild.owner_id && me.id !== guild.owner_id) throw new HttpError(403, 'Only the owner can edit themselves.', 'forbidden');
    const body = await readJson(req, 64 * 1024);
    if (typeof body.nickname === 'string') {
      const nickname = body.nickname.trim().slice(0, 32);
      db.prepare('UPDATE guild_members SET nickname = ? WHERE guild_id = ? AND user_id = ?').run(nickname, guildId, userId);
    }
    if (Array.isArray(body.roleIds)) {
      const valid = new Set(guildRoleRows(guildId).map((role) => role.id));
      const roleIds = [...new Set(body.roleIds.filter((id) => valid.has(id)))];
      db.prepare('DELETE FROM member_roles WHERE guild_id = ? AND user_id = ?').run(guildId, userId);
      for (const roleId of roleIds) db.prepare('INSERT INTO member_roles (guild_id, user_id, role_id) VALUES (?, ?, ?)').run(guildId, userId, roleId);
    }
    emitGuild(guildId);
    return sendJson(res, 200, { guild: guildDetail(guildId, me.id) });
  }

  if (match && method === 'DELETE') {
    const guildId = decodeURIComponent(match[1]);
    const userId = decodeURIComponent(match[2]);
    const { guild } = requireGuildAdmin(guildId, me.id);
    requireGuildMember(guildId, userId);
    if (userId === guild.owner_id) throw new HttpError(400, 'The owner cannot be kicked.', 'cannot_kick_owner');
    if (userId === me.id) throw new HttpError(400, 'Use Leave Server instead.', 'cannot_kick_self');
    db.prepare('DELETE FROM guild_members WHERE guild_id = ? AND user_id = ?').run(guildId, userId);
    db.prepare('DELETE FROM member_roles WHERE guild_id = ? AND user_id = ?').run(guildId, userId);
    for (const channel of db.prepare('SELECT id FROM channels WHERE guild_id = ?').all(guildId)) leaveVoice(userId, channel.id);
    emitToUsers([userId], { type: 'guild_removed', guildId });
    emitGuild(guildId);
    return sendJson(res, 200, { ok: true });
  }

  match = pathname.match(/^\/api\/guilds\/([^/]+)\/roles$/);
  if (match && method === 'POST') {
    const guildId = decodeURIComponent(match[1]);
    requireGuildAdmin(guildId, me.id);
    const body = await readJson(req, 32 * 1024);
    const name = String(body.name || '').trim();
    if (!name || name.length > 32) throw new HttpError(400, 'Role name must be 1–32 characters.', 'invalid_name');
    const color = /^#[0-9a-f]{6}$/i.test(body.color) ? body.color : '#9aa7bd';
    const roleId = uid('r_');
    const max = Number(db.prepare('SELECT MAX(position) AS p FROM roles WHERE guild_id = ?').get(guildId)?.p || 0);
    db.prepare('INSERT INTO roles (id, guild_id, name, color, position, hoist, admin, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(roleId, guildId, name, color, Math.max(11, max + 1), body.hoist ? 1 : 0, body.admin ? 1 : 0, now());
    emitGuild(guildId);
    return sendJson(res, 201, { guild: guildDetail(guildId, me.id) });
  }

  match = pathname.match(/^\/api\/roles\/([^/]+)$/);
  if (match && (method === 'PATCH' || method === 'DELETE')) {
    const roleId = decodeURIComponent(match[1]);
    const role = db.prepare('SELECT * FROM roles WHERE id = ?').get(roleId);
    if (!role) throw new HttpError(404, 'Role not found.', 'role_not_found');
    const { guild } = requireGuildAdmin(role.guild_id, me.id);
    if (method === 'DELETE') {
      db.prepare('DELETE FROM roles WHERE id = ?').run(roleId);
      emitGuild(guild.id);
      return sendJson(res, 200, { guild: guildDetail(guild.id, me.id) });
    }
    const body = await readJson(req, 32 * 1024);
    const updates = [];
    const params = [];
    if (typeof body.name === 'string') {
      const name = body.name.trim();
      if (!name || name.length > 32) throw new HttpError(400, 'Role name must be 1–32 characters.', 'invalid_name');
      updates.push('name = ?'); params.push(name);
    }
    if (typeof body.color === 'string' && /^#[0-9a-f]{6}$/i.test(body.color)) { updates.push('color = ?'); params.push(body.color); }
    if (typeof body.hoist === 'boolean') { updates.push('hoist = ?'); params.push(body.hoist ? 1 : 0); }
    if (typeof body.admin === 'boolean') { updates.push('admin = ?'); params.push(body.admin ? 1 : 0); }
    if (Number.isFinite(Number(body.position))) { updates.push('position = ?'); params.push(Math.max(0, Number(body.position))); }
    if (!updates.length) throw new HttpError(400, 'Nothing to update.', 'empty_update');
    params.push(roleId);
    db.prepare(`UPDATE roles SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    emitGuild(guild.id);
    return sendJson(res, 200, { guild: guildDetail(guild.id, me.id) });
  }

  match = pathname.match(/^\/api\/guilds\/([^/]+)\/categories$/);
  if (match && method === 'POST') {
    const guildId = decodeURIComponent(match[1]);
    requireGuildAdmin(guildId, me.id);
    const body = await readJson(req, 16 * 1024);
    const name = String(body.name || '').trim();
    if (!name || name.length > 48) throw new HttpError(400, 'Category name must be 1–48 characters.', 'invalid_name');
    const max = Number(db.prepare('SELECT MAX(position) AS p FROM categories WHERE guild_id = ?').get(guildId)?.p || 0);
    db.prepare('INSERT INTO categories (id, guild_id, name, position) VALUES (?, ?, ?, ?)').run(uid('cat_'), guildId, name, max + 1);
    emitGuild(guildId);
    return sendJson(res, 201, { guild: guildDetail(guildId, me.id) });
  }

  match = pathname.match(/^\/api\/categories\/([^/]+)$/);
  if (match && (method === 'PATCH' || method === 'DELETE')) {
    const catId = decodeURIComponent(match[1]);
    const cat = db.prepare('SELECT * FROM categories WHERE id = ?').get(catId);
    if (!cat) throw new HttpError(404, 'Category not found.', 'category_not_found');
    requireGuildAdmin(cat.guild_id, me.id);
    if (method === 'DELETE') {
      db.prepare('DELETE FROM categories WHERE id = ?').run(catId);
      emitGuild(cat.guild_id);
      return sendJson(res, 200, { guild: guildDetail(cat.guild_id, me.id) });
    }
    const body = await readJson(req, 16 * 1024);
    const name = String(body.name || '').trim();
    if (!name || name.length > 48) throw new HttpError(400, 'Category name must be 1–48 characters.', 'invalid_name');
    db.prepare('UPDATE categories SET name = ? WHERE id = ?').run(name, catId);
    emitGuild(cat.guild_id);
    return sendJson(res, 200, { guild: guildDetail(cat.guild_id, me.id) });
  }

  match = pathname.match(/^\/api\/guilds\/([^/]+)\/channels$/);
  if (match && method === 'POST') {
    const guildId = decodeURIComponent(match[1]);
    requireGuildAdmin(guildId, me.id);
    const body = await readJson(req, 32 * 1024);
    const type = ['text', 'voice', 'announcement'].includes(body.type) ? body.type : 'text';
    const name = type === 'voice' ? String(body.name || '').trim().slice(0, 32) : cleanChannelName(body.name);
    if (!name) throw new HttpError(400, 'Give the channel a name.', 'invalid_name');
    const category = body.categoryId && db.prepare('SELECT * FROM categories WHERE id = ? AND guild_id = ?').get(body.categoryId, guildId);
    const max = Number(db.prepare('SELECT MAX(position) AS p FROM channels WHERE guild_id = ?').get(guildId)?.p || 0);
    const id = uid('ch_');
    db.prepare(`INSERT INTO channels (id, guild_id, name, topic, type, category_id, position, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, guildId, name, String(body.topic || '').slice(0, 200), type, category?.id || null, max + 1, me.id, now());
    ensureReadRow(me.id, id, 0);
    // Give every current member a read row so the channel starts clean for them.
    for (const userId of guildMemberIds(guildId)) ensureReadRow(userId, id, 0);
    emitGuild(guildId);
    return sendJson(res, 201, { guild: guildDetail(guildId, me.id), channel: channelView(channelRow(id), me.id) });
  }

  match = pathname.match(/^\/api\/channels\/([^/]+)$/);
  if (match && method === 'GET') {
    const channelId = decodeURIComponent(match[1]);
    requireChannelAccess(channelId, me.id);
    return sendJson(res, 200, { channel: channelView(channelRow(channelId), me.id) });
  }

  if (match && method === 'PATCH') {
    const channelId = decodeURIComponent(match[1]);
    const channel = requireChannelAccess(channelId, me.id);
    if (!canManageChannel(channel, me.id)) throw new HttpError(403, 'You cannot edit this channel.', 'forbidden');
    const body = await readJson(req, 32 * 1024);
    const updates = [];
    const params = [];
    if (typeof body.name === 'string' && channel.type !== 'thread') {
      const name = channel.type === 'voice' ? body.name.trim().slice(0, 32) : cleanChannelName(body.name);
      if (!name) throw new HttpError(400, 'Channel name cannot be empty.', 'invalid_name');
      updates.push('name = ?'); params.push(name);
    }
    if (typeof body.topic === 'string') { updates.push('topic = ?'); params.push(body.topic.trim().slice(0, 200)); }
    if (Number.isFinite(Number(body.slowmode))) { updates.push('slowmode = ?'); params.push(Math.max(0, Math.min(21600, Number(body.slowmode)))); }
    if (body.categoryId !== undefined) {
      const cat = body.categoryId && db.prepare('SELECT * FROM categories WHERE id = ? AND guild_id = ?').get(body.categoryId, channel.guild_id);
      updates.push('category_id = ?'); params.push(cat?.id || null);
    }
    if (typeof body.name === 'string' && channel.type === 'thread') {
      const name = body.name.trim().slice(0, 64);
      if (name) { updates.push('name = ?'); params.push(name); }
    }
    if (!updates.length) throw new HttpError(400, 'Nothing to update.', 'empty_update');
    params.push(channelId);
    db.prepare(`UPDATE channels SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    if (channel.guild_id) emitGuild(channel.guild_id);
    return sendJson(res, 200, { channel: channelView(channelRow(channelId), me.id) });
  }

  if (match && method === 'DELETE') {
    const channelId = decodeURIComponent(match[1]);
    const channel = requireChannelAccess(channelId, me.id);
    if (!canManageChannel(channel, me.id)) throw new HttpError(403, 'You cannot delete this channel.', 'forbidden');
    voiceStates.delete(channelId);
    if (channel.guild_id) {
      db.prepare('DELETE FROM channels WHERE id = ?').run(channelId);
      emitGuild(channel.guild_id);
      for (const userId of guildMemberIds(channel.guild_id)) {
        emitToUsers([userId], { type: 'channel_deleted', guildId: channel.guild_id, channelId, parentChannelId: channel.parent_channel_id || null });
      }
    } else {
      const audience = channelAudience(channel);
      db.prepare('DELETE FROM channels WHERE id = ?').run(channelId);
      for (const userId of audience) emitToUsers([userId], { type: 'dm_removed', channelId });
    }
    return sendJson(res, 200, { ok: true });
  }

  match = pathname.match(/^\/api\/channels\/([^/]+)\/messages$/);
  if (match && method === 'GET') {
    const channelId = decodeURIComponent(match[1]);
    requireChannelAccess(channelId, me.id);
    const limit = Math.max(1, Math.min(100, Number(searchParams.get('limit') || 50)));
    const before = Number(searchParams.get('before') || 0);
    const query = before
      ? db.prepare('SELECT * FROM messages WHERE channel_id = ? AND id < ? ORDER BY id DESC LIMIT ?').all(channelId, before, limit)
      : db.prepare('SELECT * FROM messages WHERE channel_id = ? ORDER BY id DESC LIMIT ?').all(channelId, limit);
    const messages = query.reverse().map((row) => messageView(row, me.id));
    return sendJson(res, 200, { messages, hasMore: query.length === limit });
  }

  if (match && method === 'POST') {
    const channelId = decodeURIComponent(match[1]);
    const channel = requireChannelAccess(channelId, me.id);
    const body = await readJson(req, 128 * 1024);
    const text = String(body.text || '').trim();
    const fileId = body.fileId ? String(body.fileId) : null;
    if (!text && !fileId) throw new HttpError(400, 'Write something or add a file.', 'empty_message');
    if (text.length > 4000) throw new HttpError(400, 'Messages can be 4,000 characters or fewer.', 'message_too_long');
    if (fileId && !fileRow(fileId)) throw new HttpError(400, 'File not found.', 'file_not_found');
    if (channel.guild_id && channel.type === 'announcement') {
      const guild = guildRow(channel.guild_id);
      if (!isGuildAdmin(guild, me.id)) throw new HttpError(403, 'Only server managers can post announcements.', 'forbidden');
    }
    if (channel.slowmode > 0) {
      const guild = channel.guild_id ? guildRow(channel.guild_id) : null;
      if (!guild || !isGuildAdmin(guild, me.id)) {
        const last = db.prepare('SELECT sent_at FROM messages WHERE channel_id = ? AND sender_id = ? ORDER BY id DESC LIMIT 1').get(channelId, me.id);
        const wait = last ? Number(channel.slowmode) * 1000 - (now() - Number(last.sent_at)) : 0;
        if (wait > 0) throw new HttpError(429, `Slowmode is on. Try again in ${Math.ceil(wait / 1000)}s.`, 'slowmode', { retryAfter: Math.ceil(wait / 1000) });
      }
    }
    let replyTo = null;
    if (body.replyTo) {
      const reply = db.prepare('SELECT * FROM messages WHERE id = ? AND channel_id = ?').get(Number(body.replyTo), channelId);
      if (!reply) throw new HttpError(400, 'The message you are replying to is gone.', 'invalid_reply');
      replyTo = Number(body.replyTo);
    }
    const result = db.prepare(`INSERT INTO messages (channel_id, guild_id, sender_id, text, kind, file_id, reply_to, sent_at, meta)
      VALUES (?, ?, ?, ?, 'text', ?, ?, ?, '{}')`)
      .run(channelId, channel.guild_id || null, me.id, text, fileId, replyTo, now());
    const messageId = Number(result.lastInsertRowid);
    const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
    const isDm = !channel.guild_id;
    emitChannel(channelId, (userId) => ({
      type: 'message',
      channelId,
      message: messageView(row, userId),
      channel: isDm ? dmView(channel, userId) : channelView(channel, userId),
    }));
    return sendJson(res, 201, {
      message: messageView(row, me.id),
      channel: isDm ? dmView(channel, me.id) : channelView(channel, me.id),
    });
  }

  match = pathname.match(/^\/api\/channels\/([^/]+)\/messages\/search$/);
  if (match && method === 'GET') {
    const channelId = decodeURIComponent(match[1]);
    requireChannelAccess(channelId, me.id);
    const q = String(searchParams.get('q') || '').trim();
    if (!q) return sendJson(res, 200, { messages: [] });
    const rows = db.prepare(`SELECT * FROM messages WHERE channel_id = ? AND deleted = 0 AND text LIKE ? ORDER BY id DESC LIMIT 50`)
      .all(channelId, `%${q}%`);
    return sendJson(res, 200, { messages: rows.map((row) => messageView(row, me.id)) });
  }

  match = pathname.match(/^\/api\/channels\/([^/]+)\/typing$/);
  if (match && method === 'POST') {
    const channelId = decodeURIComponent(match[1]);
    const channel = requireChannelAccess(channelId, me.id);
    for (const userId of channelAudience(channel)) {
      if (userId === me.id) continue;
      emitToUsers([userId], {
        type: 'typing',
        channelId,
        guildId: channel.guild_id || null,
        user: publicUser(me, userId),
      });
    }
    return sendJson(res, 200, { ok: true });
  }

  match = pathname.match(/^\/api\/channels\/([^/]+)\/read$/);
  if (match && method === 'POST') {
    const channelId = decodeURIComponent(match[1]);
    requireChannelAccess(channelId, me.id);
    const body = await readJson(req, 16 * 1024);
    const latest = Number(db.prepare('SELECT MAX(id) AS id FROM messages WHERE channel_id = ?').get(channelId)?.id || 0);
    const target = Math.max(0, Math.min(latest, Number(body.messageId || latest)));
    const existing = ensureReadRow(me.id, channelId, 0);
    const next = Math.max(Number(existing.last_read_id || 0), target);
    db.prepare('UPDATE read_states SET last_read_id = ? WHERE user_id = ? AND channel_id = ?').run(next, me.id, channelId);
    return sendJson(res, 200, { lastRead: next, unread: unreadFor(me.id, channelId) });
  }

  match = pathname.match(/^\/api\/channels\/([^/]+)\/pins$/);
  if (match && method === 'GET') {
    const channelId = decodeURIComponent(match[1]);
    requireChannelAccess(channelId, me.id);
    const rows = db.prepare('SELECT * FROM messages WHERE channel_id = ? AND pinned = 1 AND deleted = 0 ORDER BY id DESC').all(channelId);
    return sendJson(res, 200, { messages: rows.map((row) => messageView(row, me.id)) });
  }

  match = pathname.match(/^\/api\/channels\/([^/]+)\/threads$/);
  if (match && method === 'GET') {
    const channelId = decodeURIComponent(match[1]);
    requireChannelAccess(channelId, me.id);
    const rows = db.prepare(`SELECT * FROM channels WHERE parent_channel_id = ? ORDER BY created_at DESC`).all(channelId);
    const threads = rows.map((row) => {
      const count = Number(db.prepare('SELECT COUNT(*) AS n FROM messages WHERE channel_id = ? AND deleted = 0').get(row.id).n);
      const participants = db.prepare(`SELECT DISTINCT u.* FROM messages m JOIN users u ON u.id = m.sender_id
        WHERE m.channel_id = ? AND m.sender_id IS NOT NULL ORDER BY u.name LIMIT 5`).all(row.id);
      return {
        ...channelView(row, me.id),
        messageCount: count,
        participants: participants.map((user) => publicUser(user, me.id)),
        parentMessage: row.parent_message_id ? messageView(db.prepare('SELECT * FROM messages WHERE id = ?').get(row.parent_message_id), me.id) : null,
      };
    });
    threads.sort((a, b) => (b.lastMessage?.sentAt || 0) - (a.lastMessage?.sentAt || 0));
    return sendJson(res, 200, { threads });
  }

  if (match && method === 'POST') {
    const channelId = decodeURIComponent(match[1]);
    const channel = requireChannelAccess(channelId, me.id);
    if (!channel.guild_id || channel.type === 'thread' || channel.type === 'voice') throw new HttpError(400, 'Threads can only start in text channels.', 'invalid_thread_parent');
    const body = await readJson(req, 32 * 1024);
    let parentMessage = null;
    if (body.messageId) {
      parentMessage = db.prepare('SELECT * FROM messages WHERE id = ? AND channel_id = ?').get(Number(body.messageId), channelId);
      if (!parentMessage) throw new HttpError(400, 'That message is not in this channel.', 'invalid_thread_message');
    }
    const fallback = parentMessage ? messagePreview(parentMessage).replace(/\s+/g, ' ').slice(0, 50) : 'New thread';
    const name = String(body.name || fallback).trim().slice(0, 64) || 'New thread';
    const id = uid('th_');
    db.prepare(`INSERT INTO channels (id, guild_id, name, topic, type, category_id, position, parent_channel_id, parent_message_id, created_by, created_at)
      VALUES (?, ?, ?, '', 'thread', NULL, 0, ?, ?, ?, ?)`)
      .run(id, channel.guild_id, name, channelId, parentMessage ? Number(parentMessage.id) : null, me.id, now());
    ensureReadRow(me.id, id, 0);
    const thread = channelView(channelRow(id), me.id);
    if (channel.guild_id) emitGuild(channel.guild_id);
    return sendJson(res, 201, { thread, parentMessage: parentMessage ? messageView(parentMessage, me.id) : null });
  }

  match = pathname.match(/^\/api\/messages\/(\d+)$/);
  if (match && (method === 'PATCH' || method === 'DELETE')) {
    const messageId = Number(match[1]);
    const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
    if (!row) throw new HttpError(404, 'Message not found.', 'message_not_found');
    const channel = requireChannelAccess(row.channel_id, me.id);
    const guild = channel.guild_id ? guildRow(channel.guild_id) : null;
    const admin = guild ? isGuildAdmin(guild, me.id) : false;
    if (method === 'PATCH') {
      if (row.sender_id !== me.id) throw new HttpError(403, 'You can only edit your own messages.', 'forbidden');
      if (row.deleted) throw new HttpError(400, 'This message was deleted.', 'message_deleted');
      const body = await readJson(req, 64 * 1024);
      const text = String(body.text || '').trim();
      if (!text && !row.file_id) throw new HttpError(400, 'Message cannot be empty.', 'empty_message');
      if (text.length > 4000) throw new HttpError(400, 'Messages can be 4,000 characters or fewer.', 'message_too_long');
      db.prepare('UPDATE messages SET text = ?, edited_at = ? WHERE id = ?').run(text, now(), messageId);
      const updated = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
      emitChannel(row.channel_id, (userId) => ({ type: 'message_update', channelId: row.channel_id, message: messageView(updated, userId) }));
      return sendJson(res, 200, { message: messageView(updated, me.id) });
    }
    if (row.sender_id !== me.id && !admin) throw new HttpError(403, 'You cannot delete this message.', 'forbidden');
    db.prepare(`UPDATE messages SET deleted = 1, text = '', file_id = NULL, reply_to = NULL, pinned = 0 WHERE id = ?`).run(messageId);
    db.prepare('DELETE FROM reactions WHERE message_id = ?').run(messageId);
    const updated = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
    emitChannel(row.channel_id, (userId) => ({ type: 'message_update', channelId: row.channel_id, message: messageView(updated, userId) }));
    return sendJson(res, 200, { message: messageView(updated, me.id) });
  }

  match = pathname.match(/^\/api\/messages\/(\d+)\/reactions$/);
  if (match && (method === 'POST' || method === 'DELETE')) {
    const messageId = Number(match[1]);
    const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
    if (!row || row.deleted) throw new HttpError(404, 'Message not found.', 'message_not_found');
    requireChannelAccess(row.channel_id, me.id);
    let emoji;
    if (method === 'DELETE') {
      emoji = parseEmojiInput(searchParams.get('emoji'));
    } else {
      const body = await readJson(req, 16 * 1024);
      emoji = parseEmojiInput(body.emoji);
    }
    if (!emoji) throw new HttpError(400, 'Pick a valid reaction.', 'invalid_emoji');
    if (emoji.startsWith(':')) {
      const name = emoji.slice(1, -1);
      const owned = db.prepare(`SELECT 1 FROM emojis e JOIN guild_members gm ON gm.guild_id = e.guild_id
        WHERE e.name = ? AND gm.user_id = ?`).get(name, me.id);
      if (!owned) throw new HttpError(400, 'That custom emoji is not available here.', 'unknown_emoji');
    }
    if (method === 'POST') {
      db.prepare('INSERT OR IGNORE INTO reactions (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)').run(messageId, me.id, emoji, now());
    } else {
      db.prepare('DELETE FROM reactions WHERE message_id = ? AND user_id = ? AND emoji = ?').run(messageId, me.id, emoji);
    }
    const updated = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
    emitChannel(row.channel_id, (userId) => ({ type: 'message_update', channelId: row.channel_id, message: messageView(updated, userId) }));
    return sendJson(res, 200, { reactions: reactionSummary(messageId, me.id) });
  }

  match = pathname.match(/^\/api\/messages\/(\d+)\/pin$/);
  if (match && method === 'POST') {
    const messageId = Number(match[1]);
    const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
    if (!row || row.deleted) throw new HttpError(404, 'Message not found.', 'message_not_found');
    const channel = requireChannelAccess(row.channel_id, me.id);
    const guild = channel.guild_id ? guildRow(channel.guild_id) : null;
    if (row.sender_id !== me.id && !(guild && isGuildAdmin(guild, me.id))) {
      throw new HttpError(403, 'You cannot pin this message.', 'forbidden');
    }
    const next = row.pinned ? 0 : 1;
    db.prepare('UPDATE messages SET pinned = ? WHERE id = ?').run(next, messageId);
    const updated = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
    emitChannel(row.channel_id, (userId) => ({ type: 'message_update', channelId: row.channel_id, message: messageView(updated, userId) }));
    return sendJson(res, 200, { pinned: Boolean(next) });
  }

  if (method === 'POST' && pathname === '/api/dms') {
    const body = await readJson(req, 32 * 1024);
    const userIds = Array.isArray(body.userIds) ? body.userIds.map(String) : [];
    if (!userIds.length) throw new HttpError(400, 'Pick someone to message.', 'no_recipient');
    const channel = createDmChannel(userIds, me.id);
    const view = dmView(channel, me.id);
    for (const userId of channelAudience(channel)) {
      emitToUsers([userId], { type: 'dm_new', dm: dmView(channel, userId) });
    }
    return sendJson(res, 201, { dm: view });
  }

  if (method === 'GET' && pathname === '/api/friends') {
    return sendJson(res, 200, { friends: friendsView(me.id) });
  }

  if (method === 'POST' && pathname === '/api/friends') {
    const body = await readJson(req, 16 * 1024);
    const username = String(body.username || '').trim().toLowerCase().replace(/^@/, '');
    const target = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    if (!target) throw new HttpError(404, 'No one with that username.', 'user_not_found');
    if (target.id === me.id) throw new HttpError(400, 'You cannot add yourself.', 'self_friend');
    if (target.is_bot) throw new HttpError(400, 'Bots are not friend requests.', 'bot_friend');
    const existing = db.prepare('SELECT * FROM friendships WHERE user_id = ? AND friend_id = ?').get(me.id, target.id);
    if (existing?.status === 'accepted') throw new HttpError(409, 'You are already friends.', 'already_friends');
    if (existing?.status === 'pending') throw new HttpError(409, 'Request already sent.', 'already_pending');
    const reverse = db.prepare('SELECT * FROM friendships WHERE user_id = ? AND friend_id = ?').get(target.id, me.id);
    if (reverse?.status === 'pending') {
      db.prepare('UPDATE friendships SET status = ? WHERE user_id = ? AND friend_id = ?').run('accepted', target.id, me.id);
      db.prepare('INSERT INTO friendships (user_id, friend_id, status, created_at) VALUES (?, ?, ?, ?)').run(me.id, target.id, 'accepted', now());
      emitToUsers([me.id, target.id], { type: 'friends_update' });
      return sendJson(res, 200, { friends: friendsView(me.id), accepted: true });
    }
    db.prepare('INSERT INTO friendships (user_id, friend_id, status, created_at) VALUES (?, ?, ?, ?)').run(me.id, target.id, 'pending', now());
    emitToUsers([target.id], { type: 'friends_update' });
    emitToUsers([me.id], { type: 'friends_update' });
    return sendJson(res, 201, { friends: friendsView(me.id) });
  }

  match = pathname.match(/^\/api\/friends\/([^/]+)\/accept$/);
  if (match && method === 'POST') {
    const fromId = decodeURIComponent(match[1]);
    const request = db.prepare('SELECT * FROM friendships WHERE user_id = ? AND friend_id = ? AND status = ?').get(fromId, me.id, 'pending');
    if (!request) throw new HttpError(404, 'Friend request not found.', 'request_not_found');
    db.prepare('UPDATE friendships SET status = ? WHERE user_id = ? AND friend_id = ?').run('accepted', fromId, me.id);
    db.prepare('INSERT OR REPLACE INTO friendships (user_id, friend_id, status, created_at) VALUES (?, ?, ?, ?)').run(me.id, fromId, 'accepted', now());
    emitToUsers([me.id, fromId], { type: 'friends_update' });
    return sendJson(res, 200, { friends: friendsView(me.id) });
  }

  match = pathname.match(/^\/api\/friends\/([^/]+)$/);
  if (match && method === 'DELETE') {
    const otherId = decodeURIComponent(match[1]);
    db.prepare('DELETE FROM friendships WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)')
      .run(me.id, otherId, otherId, me.id);
    emitToUsers([me.id, otherId], { type: 'friends_update' });
    return sendJson(res, 200, { friends: friendsView(me.id) });
  }

  if (method === 'GET' && pathname === '/api/search') {
    const q = String(searchParams.get('q') || '').trim();
    const guildId = searchParams.get('guildId');
    const channelId = searchParams.get('channelId');
    const authorId = searchParams.get('authorId');
    if (!q) return sendJson(res, 200, { results: [] });
    const allowedGuilds = new Set(allGuildsFor(me.id).map((guild) => guild.id));
    const allowedDms = new Set(allDmsFor(me.id).map((dm) => dm.id));
    const params = [`%${q}%`];
    let sql = `SELECT m.*, c.name AS channel_name, c.type AS channel_type, c.guild_id AS channel_guild_id,
      g.name AS guild_name, u.name AS sender_name, u.username AS sender_username, u.avatar_color, u.avatar_file_id
      FROM messages m JOIN channels c ON c.id = m.channel_id
      LEFT JOIN guilds g ON g.id = c.guild_id
      LEFT JOIN users u ON u.id = m.sender_id
      WHERE m.deleted = 0 AND m.text LIKE ?`;
    if (channelId) { sql += ' AND m.channel_id = ?'; params.push(channelId); }
    if (guildId) { sql += ' AND c.guild_id = ?'; params.push(guildId); }
    if (authorId) { sql += ' AND m.sender_id = ?'; params.push(authorId); }
    sql += ' ORDER BY m.id DESC LIMIT 60';
    const rows = db.prepare(sql).all(...params);
    const results = rows.filter((row) => (row.channel_guild_id ? allowedGuilds.has(row.channel_guild_id) : allowedDms.has(row.channel_id)))
      .map((row) => {
        const channel = channelRow(row.channel_id);
        return {
          message: messageView(row, me.id),
          channel: row.channel_guild_id ? channelView(channel, me.id) : dmView(channel, me.id),
          guildName: row.guild_name || null,
          channelName: row.channel_guild_id ? `#${row.channel_name}` : dmTitle(channel, me.id),
        };
      });
    return sendJson(res, 200, { results });
  }

  match = pathname.match(/^\/api\/guilds\/([^/]+)\/emojis$/);
  if (match && method === 'POST') {
    const guildId = decodeURIComponent(match[1]);
    requireGuildAdmin(guildId, me.id);
    const body = await readJson(req, 16 * 1024);
    const name = String(body.name || '').trim().toLowerCase();
    if (!/^[a-z0-9_]{2,32}$/.test(name)) throw new HttpError(400, 'Emoji names use 2–32 letters, numbers, or underscores.', 'invalid_emoji_name');
    if (!body.fileId || !fileRow(body.fileId)) throw new HttpError(400, 'Upload an image first.', 'file_not_found');
    const current = Number(db.prepare('SELECT COUNT(*) AS n FROM emojis WHERE guild_id = ?').get(guildId).n);
    if (current >= 200) throw new HttpError(400, 'This server has reached 200 custom emoji.', 'emoji_limit');
    if (db.prepare('SELECT 1 FROM emojis WHERE guild_id = ? AND name = ?').get(guildId, name)) throw new HttpError(409, 'That emoji name is taken.', 'emoji_taken');
    const fileId = String(body.fileId);
    db.prepare('INSERT INTO emojis (id, guild_id, name, file_id, created_at) VALUES (?, ?, ?, ?, ?)').run(uid('e_'), guildId, name, fileId, now());
    const emojis = db.prepare('SELECT * FROM emojis WHERE guild_id = ? ORDER BY name').all(guildId)
      .map((emoji) => ({ id: emoji.id, name: emoji.name, fileId: emoji.file_id, url: `/api/files/${emoji.file_id}` }));
    for (const userId of guildMemberIds(guildId)) emitToUsers([userId], { type: 'emojis_update', guildId, emojis });
    return sendJson(res, 201, { emojis });
  }

  match = pathname.match(/^\/api\/emojis\/([^/]+)$/);
  if (match && method === 'DELETE') {
    const emoji = db.prepare('SELECT * FROM emojis WHERE id = ?').get(decodeURIComponent(match[1]));
    if (!emoji) throw new HttpError(404, 'Emoji not found.', 'emoji_not_found');
    requireGuildAdmin(emoji.guild_id, me.id);
    db.prepare('DELETE FROM emojis WHERE id = ?').run(emoji.id);
    const emojis = db.prepare('SELECT * FROM emojis WHERE guild_id = ? ORDER BY name').all(emoji.guild_id)
      .map((row) => ({ id: row.id, name: row.name, fileId: row.file_id, url: `/api/files/${row.file_id}` }));
    for (const userId of guildMemberIds(emoji.guild_id)) emitToUsers([userId], { type: 'emojis_update', guildId: emoji.guild_id, emojis });
    return sendJson(res, 200, { emojis });
  }

  if (method === 'GET' && pathname === '/api/export') {
    const guilds = allGuildsFor(me.id).map((guild) => ({
      ...guild,
      channels: guild.channels.map((channel) => ({
        ...channel,
        messages: db.prepare('SELECT * FROM messages WHERE channel_id = ? AND deleted = 0 ORDER BY id').all(channel.id).map((row) => messageView(row, me.id)),
      })),
    }));
    const dms = allDmsFor(me.id).map((dm) => ({
      ...dm,
      messages: db.prepare('SELECT * FROM messages WHERE channel_id = ? AND deleted = 0 ORDER BY id').all(dm.id).map((row) => messageView(row, me.id)),
    }));
    const payload = {
      product: 'Lyra',
      version: VERSION,
      exportedAt: new Date().toISOString(),
      me: publicUser(me, me.id),
      settings: settingsOf(me),
      guilds,
      dms,
      friends: friendsView(me.id),
    };
    const body = JSON.stringify(payload, null, 2);
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="lyra-export-${new Date().toISOString().slice(0, 10)}.json"`,
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store',
    });
    return res.end(body);
  }

  /* ---------------------------------- voice --------------------------------- */

  match = pathname.match(/^\/api\/voice\/([^/]+)$/);
  if (match && method === 'GET') {
    const channelId = decodeURIComponent(match[1]);
    const channel = requireChannelAccess(channelId, me.id);
    if (channel.type !== 'voice') throw new HttpError(400, 'Not a voice channel.', 'not_voice');
    return sendJson(res, 200, { participants: voiceView(channelId, me.id) });
  }

  match = pathname.match(/^\/api\/voice\/([^/]+)\/join$/);
  if (match && method === 'POST') {
    const channelId = decodeURIComponent(match[1]);
    const channel = requireChannelAccess(channelId, me.id);
    if (channel.type !== 'voice') throw new HttpError(400, 'Not a voice channel.', 'not_voice');
    for (const existing of [...voiceStates.keys()]) if (existing !== channelId) leaveVoice(me.id, existing);
    if (!voiceStates.has(channelId)) voiceStates.set(channelId, new Map());
    voiceStates.get(channelId).set(me.id, { muted: false, deafened: false, video: false, sharing: false, speaking: false, joinedAt: now() });
    emitVoice(channelId);
    return sendJson(res, 200, {
      participants: voiceView(channelId, me.id),
      // Host candidates cover localhost and the LAN. LYRA_ICE_SERVERS adds TURN for NAT traversal.
      iceServers: ICE_SERVERS,
    });
  }

  match = pathname.match(/^\/api\/voice\/([^/]+)\/leave$/);
  if (match && method === 'POST') {
    const channelId = decodeURIComponent(match[1]);
    requireChannelAccess(channelId, me.id);
    leaveVoice(me.id, channelId);
    return sendJson(res, 200, { ok: true });
  }

  match = pathname.match(/^\/api\/voice\/([^/]+)\/state$/);
  if (match && method === 'POST') {
    const channelId = decodeURIComponent(match[1]);
    const channel = requireChannelAccess(channelId, me.id);
    if (channel.type !== 'voice') throw new HttpError(400, 'Not a voice channel.', 'not_voice');
    const map = voiceStates.get(channelId);
    if (!map?.has(me.id)) throw new HttpError(400, 'Join the channel first.', 'not_connected');
    const body = await readJson(req, 16 * 1024);
    const patch = {};
    for (const key of ['muted', 'deafened', 'video', 'sharing', 'speaking']) {
      if (typeof body[key] === 'boolean') patch[key] = body[key];
    }
    setVoiceState(me.id, channelId, patch);
    return sendJson(res, 200, { participants: voiceView(channelId, me.id) });
  }

  match = pathname.match(/^\/api\/voice\/([^/]+)\/signal$/);
  if (match && method === 'POST') {
    const channelId = decodeURIComponent(match[1]);
    requireChannelAccess(channelId, me.id);
    const map = voiceStates.get(channelId);
    if (!map?.has(me.id)) throw new HttpError(400, 'Join the voice channel first.', 'not_connected');
    const body = await readJson(req, 64 * 1024);
    const targetId = String(body.target || '');
    if (!map.has(targetId)) throw new HttpError(400, 'That person is not in this call.', 'not_connected');
    emitToUsers([targetId], {
      type: 'voice_signal',
      channelId,
      fromUserId: me.id,
      fromName: me.name,
      data: body.data,
    });
    return sendJson(res, 200, { ok: true });
  }

  throw new HttpError(404, 'Not found.', 'not_found');
}

/* ---------------------------------- files --------------------------------- */

async function handleUpload(req, res, auth) {
  const me = auth.user;
  const rawName = req.headers['x-file-name'];
  if (!rawName) throw new HttpError(400, 'Missing file name.', 'missing_file_name');
  let name;
  try { name = decodeURIComponent(String(rawName)); } catch { name = String(rawName); }
  name = path.basename(name).slice(0, 200) || 'file';
  const mime = String(req.headers['x-file-mime'] || 'application/octet-stream').slice(0, 120);
  const sizeHeader = Number(req.headers['content-length'] || 0);
  if (sizeHeader > MAX_UPLOAD) throw new HttpError(413, 'File exceeds the 4 GB limit.', 'file_too_large');

  const id = uid('f_');
  const temp = path.join(UPLOAD_DIR, `.tmp-${id}`);
  const dest = path.join(UPLOAD_DIR, id);
  let size = 0;
  try {
    const limiter = new Transform({
      transform(chunk, _encoding, callback) {
        size += chunk.length;
        if (size > MAX_UPLOAD) return callback(new HttpError(413, 'File exceeds the 4 GB limit.', 'file_too_large'));
        callback(null, chunk);
      },
    });
    await pipeline(req, limiter, fs.createWriteStream(temp, { flags: 'wx' }));
    if (!size) throw new HttpError(400, 'File is empty.', 'empty_file');
    fs.renameSync(temp, dest);
  } catch (error) {
    try { fs.rmSync(temp, { force: true }); } catch { /* ignore */ }
    if (error.status) throw error;
    throw new HttpError(400, 'Upload failed.', 'upload_failed');
  }

  const width = Number(req.headers['x-file-width'] || 0) || null;
  const height = Number(req.headers['x-file-height'] || 0) || null;
  const duration = Number(req.headers['x-file-duration'] || 0) || null;
  db.prepare(`INSERT INTO files (id, name, mime, size, path, owner_id, created_at, width, height, duration)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, name, mime, size, dest, me.id, now(), width, height, duration);
  return sendJson(res, 201, { file: fileView(fileRow(id)) });
}

function safeInlineMime(mime) {
  return /^(image\/(png|jpe?g|gif|webp|avif|svg\+xml)|audio\/|video\/)/i.test(mime);
}

function serveFile(req, res, id) {
  const file = fileRow(id);
  if (!file) throw new HttpError(404, 'File not found.', 'file_not_found');
  const fullPath = file.path;
  if (!fs.existsSync(fullPath)) throw new HttpError(410, 'File is no longer available.', 'file_gone');
  const stat = fs.statSync(fullPath);
  const total = stat.size;
  const mime = file.mime || 'application/octet-stream';
  const inline = safeInlineMime(mime);

  const headers = {
    'Content-Type': mime,
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    'Cache-Control': 'private, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Accept-Ranges': 'bytes',
  };

  const range = req.headers.range;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match) {
      let start = match[1] ? Number(match[1]) : 0;
      let end = match[2] ? Number(match[2]) : total - 1;
      if (!match[1] && match[2]) {
        start = Math.max(0, total - Number(match[2]));
        end = total - 1;
      }
      if (start > end || start >= total) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        return res.end();
      }
      end = Math.min(end, total - 1);
      headers['Content-Range'] = `bytes ${start}-${end}/${total}`;
      headers['Content-Length'] = end - start + 1;
      res.writeHead(206, headers);
      return fs.createReadStream(fullPath, { start, end }).pipe(res);
    }
  }
  headers['Content-Length'] = total;
  res.writeHead(200, headers);
  return fs.createReadStream(fullPath).pipe(res);
}

/* --------------------------------- static --------------------------------- */

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

function serveStatic(req, res, pathname) {
  let relative = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1));
  if (relative.includes('..')) throw new HttpError(403, 'Forbidden.', 'forbidden');
  const filePath = path.join(PUBLIC_DIR, relative);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep)) throw new HttpError(403, 'Forbidden.', 'forbidden');
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) throw new HttpError(404, 'Not found.', 'not_found');
  const ext = path.extname(filePath).toLowerCase();
  const type = MIME_TYPES[ext] || 'application/octet-stream';
  let body = fs.readFileSync(filePath);
  if (PUBLIC_MODE && relative === 'index.html') {
    const html = body.toString('utf8')
      .replace('<html lang="en"', '<html lang="en" data-public="1"')
      .replace('<head>', '<head>\n<meta name="lyra-public" content="1">');
    body = Buffer.from(html, 'utf8');
  }
  res.writeHead(200, {
    'Content-Type': type,
    'Cache-Control': ext === '.html' || ext === '.js' || ext === '.css' ? 'no-cache' : 'public, max-age=3600',
    'Content-Length': body.length,
  });
  res.end(body);
}

/* --------------------------------- server --------------------------------- */

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), display-capture=(self), geolocation=()');
  if (!req.url?.startsWith('/api/files/')) {
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  }

  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch {
    return sendJson(res, 400, { error: 'Bad request.' });
  }

  try {
    if (url.pathname === '/api/upload' && req.method === 'POST') {
      const auth = requireUser(req);
      return await handleUpload(req, res, auth);
    }

    if (url.pathname.startsWith('/api/files/') && req.method === 'GET') {
      requireUser(req);
      const id = decodeURIComponent(url.pathname.slice('/api/files/'.length));
      return serveFile(req, res, id);
    }

    if (url.pathname.startsWith('/api/')) {
      const auth = authUser(req);
      const publicRoutes = ['/api/login', '/api/register', '/api/health'];
      const invitePreview = req.method === 'GET' && url.pathname.startsWith('/api/invites/');
      if (!auth && !publicRoutes.includes(url.pathname) && !invitePreview) {
        throw new HttpError(401, 'Sign in to continue.', 'unauthorized');
      }
      return await handleApi(req, res, url);
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed.', 'method_not_allowed');
    return serveStatic(req, res, url.pathname);
  } catch (error) {
    return sendError(res, error);
  }
});

setInterval(() => {
  try {
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now() - 7 * 24 * 60 * 60 * 1000);
    const stale = now() - 10 * 24 * 60 * 60 * 1000;
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now());
    const oldFiles = db.prepare('SELECT * FROM files WHERE created_at < ?').all(stale);
    for (const file of oldFiles) {
      // Unreferenced media older than ten days is pruned; referenced files are kept forever.
      const used = db.prepare(`SELECT 1 FROM messages WHERE file_id = ? LIMIT 1`).get(file.id)
        || db.prepare(`SELECT 1 FROM users WHERE avatar_file_id = ? LIMIT 1`).get(file.id)
        || db.prepare(`SELECT 1 FROM guilds WHERE icon_file_id = ? OR banner_file_id = ? LIMIT 1`).get(file.id, file.id)
        || db.prepare('SELECT 1 FROM emojis WHERE file_id = ? LIMIT 1').get(file.id);
      if (!used) {
        try { fs.rmSync(file.path, { force: true }); } catch { /* ignore */ }
        db.prepare('DELETE FROM files WHERE id = ?').run(file.id);
      }
    }
  } catch (error) {
    console.error('[lyra] maintenance', error);
  }
}, 60 * 60 * 1000).unref();

const shutdown = () => {
  try {
    for (const entries of sseClients.values()) for (const entry of entries) entry.res.end();
    server.close();
    db.close();
  } finally {
    process.exit(0);
  }
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, HOST, () => {
  const lan = [];
  for (const rows of Object.values(os.networkInterfaces())) {
    for (const net of rows || []) {
      if (net.family === 'IPv4' && !net.internal) lan.push(`http://${net.address}:${PORT}`);
    }
  }
  console.log('');
  console.log('  LYRA - every perk unlocked');
  console.log(`  local:   http://localhost:${PORT}`);
  for (const url of lan) console.log(`  network: ${url}`);
  console.log(`  data:    ${DATA_DIR}`);
  console.log(`  seed:    ${seededNow ? 'demo workspace created' : 'existing workspace'}`);
  console.log('');
});
