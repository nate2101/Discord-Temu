'use strict';

/* ==========================================================================
   Lyra — views
   Rail, sidebar, home, members, chat header, and every management surface.
   ========================================================================== */

if (!state.ui.lastChannelByGuild) state.ui.lastChannelByGuild = {};

/* ================================ helpers ================================ */

function guildBadgeCounts(guild) {
  let unread = 0;
  let mentions = 0;
  for (const channel of guild.channels || []) {
    unread += Number(channel.unread || 0);
    mentions += Number(channel.mentionCount || 0);
  }
  return { unread, mentions };
}

function dmBadgeCounts(dm) {
  return { unread: Number(dm.unread || 0), mentions: Number(dm.mentionCount || 0) };
}

function memberDisplayName(member) {
  return member?.nickname || member?.user?.name || 'Unknown';
}

function memberTopRole(guild, member) {
  const roles = (member?.roles || []).slice().sort((a, b) => Number(b.position) - Number(a.position));
  return roles[0] || null;
}

function sortedGuildMembers(guild) {
  return [...(guild.members || [])].sort((a, b) => memberDisplayName(a).localeCompare(memberDisplayName(b)));
}

function channelIconName(channel) {
  if (channel.type === 'voice') return 'volume';
  if (channel.type === 'announcement') return 'megaphone';
  if (channel.type === 'thread') return 'thread';
  return 'hash';
}

function channelDisplayName(channel) {
  return channel.type === 'voice' ? channel.name : `#${channel.name}`;
}

function routeChannelId() {
  return state.route.kind === 'thread' ? state.route.threadId : state.route.channelId;
}

function channelUnreadMarkup(channel) {
  if (channel.mentionCount) return `<span class="badge">${channel.mentionCount > 99 ? '99+' : channel.mentionCount}</span>`;
  if (channel.unread) return '<span class="unread-dot"></span>';
  return '';
}

function guildUnreadMarkup(guild) {
  const { unread, mentions } = guildBadgeCounts(guild);
  if (mentions) return `<span class="badge rail-badge">${mentions > 99 ? '99+' : mentions}</span>`;
  if (unread) return '<span class="rail-unread-dot"></span>';
  return '';
}

function dmUnreadMarkup(dm) {
  if (dm.mentionCount) return `<span class="badge">${dm.mentionCount > 99 ? '99+' : dm.mentionCount}</span>`;
  if (dm.unread) return '<span class="badge soft">•</span>';
  return '';
}

function channelTitle(channel) {
  if (!channel) return '';
  if (channel.guildId) return `#${channel.name}`;
  return channel.name || 'Direct message';
}

/* ================================= rail ================================== */

function renderRail() {
  if (!state.ready) return;
  const home = $('.rail-home');
  if (home) home.classList.toggle('active', state.route.kind === 'home');

  const container = $('#rail-guilds');
  if (!container) return;
  container.innerHTML = state.guilds.map((guild) => {
    const active = state.route.guildId === guild.id;
    return `
      <button type="button" class="rail-btn ${active ? 'active' : ''}" data-action="select-guild" data-guild-id="${esc(guild.id)}" title="${esc(guild.name)}" aria-label="${esc(guild.name)}">
        ${guild.iconFileId
          ? `<img src="/api/files/${encodeURIComponent(guild.iconFileId)}" alt="">`
          : `<span class="rail-initial">${esc(initialsOf(guild.name))}</span>`}
        ${guildUnreadMarkup(guild)}
        <span class="rail-tip">${esc(guild.name)}</span>
      </button>
    `;
  }).join('');

  updateDocumentTitle();
  if (typeof renderVoiceDock === 'function') renderVoiceDock();
}

/* ================================ sidebar ================================ */

function renderSidebar() {
  if (!state.ready) return;
  const head = $('#sidebar-head');
  const body = $('#sidebar-body');
  if (!head || !body) return;

  if (state.route.kind === 'home') {
    const unreadDms = state.dms.filter((dm) => Number(dm.unread || 0) > 0).length;
    head.innerHTML = `
      <div class="sidebar-title">Direct Messages</div>
      <button type="button" class="icon-btn" data-action="new-dm" title="New message">${icon('plus')}</button>
      <button type="button" class="icon-btn" data-action="open-search" title="Search">${icon('search')}</button>
    `;
    body.innerHTML = `
      <div class="sidebar-home-nav">
        <button type="button" class="channel-row ${state.route.tab === 'friends' || state.route.tab === 'online' ? 'active' : ''}" data-action="home-tab" data-tab="friends">
          ${icon('users')}<span class="cr-name">Friends</span>
          ${state.friends.incoming.length ? `<span class="badge">${state.friends.incoming.length}</span>` : ''}
        </button>
        <button type="button" class="channel-row" data-action="home-tab" data-tab="add">
          ${icon('user-plus')}<span class="cr-name">Add a friend</span>
        </button>
        <button type="button" class="channel-row" data-action="open-perks">
          ${icon('sparkles')}<span class="cr-name">Your perks</span><span class="tag">FREE</span>
        </button>
      </div>
      <div class="channel-category">
        <div class="channel-category-head"><span>Direct messages</span>${unreadDms ? `<span class="badge soft">${unreadDms}</span>` : ''}</div>
        <div class="channel-list">
          ${state.dms.length ? state.dms.map((dm) => `
            <button type="button" class="channel-row dm-row" data-action="select-dm" data-dm-id="${esc(dm.id)}" title="${esc(dm.name)}">
              ${dmAvatarHtml(dm, 'xs')}
              <span class="cr-name">${esc(dm.name)}</span>
              ${dmUnreadMarkup(dm)}
            </button>
          `).join('') : '<div class="sidebar-empty">No conversations yet.</div>'}
        </div>
      </div>
    `;
    if (typeof renderVoiceDock === 'function') renderVoiceDock();
    return;
  }

  if (state.route.kind === 'dm') {
    const activeId = state.route.channelId;
    head.innerHTML = `
      <button type="button" class="server-switch" data-action="home">
        <span class="sidebar-title">Direct Messages</span>
      </button>
      <button type="button" class="icon-btn" data-action="new-dm" title="New message">${icon('plus')}</button>
    `;
    body.innerHTML = `
      <div class="channel-list">
        ${state.dms.map((dm) => `
          <button type="button" class="channel-row dm-row ${dm.id === activeId ? 'active' : ''}" data-action="select-dm" data-dm-id="${esc(dm.id)}" title="${esc(dm.name)}">
            ${dmAvatarHtml(dm, 'xs')}
            <span class="cr-name">${esc(dm.name)}</span>
            ${dmUnreadMarkup(dm)}
          </button>
        `).join('') || '<div class="sidebar-empty">No conversations yet.</div>'}
      </div>
    `;
    if (typeof renderVoiceDock === 'function') renderVoiceDock();
    return;
  }

  const guild = findGuild(state.route.guildId);
  if (!guild) {
    head.innerHTML = '<div class="sidebar-title">Lyra</div>';
    body.innerHTML = '';
    return;
  }

  const activeId = routeChannelId();
  head.innerHTML = `
    <button type="button" class="server-switch" data-action="open-guild-menu" data-guild-id="${esc(guild.id)}">
      ${guildAvatarHtml(guild, 'sm')}
      <span class="ss-name">${esc(guild.name)}</span>
      ${icon('chevron-down')}
    </button>
    <button type="button" class="icon-btn" data-action="open-invite" data-guild-id="${esc(guild.id)}" title="Invite people">${icon('user-plus')}</button>
  `;

  const categories = [...(guild.categories || [])].sort((a, b) => Number(a.position) - Number(b.position));
  const visibleChannels = (guild.channels || []).filter((channel) => channel.type !== 'thread');
  const byCategory = new Map();
  for (const channel of visibleChannels) {
    const key = channel.categoryId || '__none__';
    if (!byCategory.has(key)) byCategory.set(key, []);
    byCategory.get(key).push(channel);
  }

  const renderChannel = (channel) => {
    const active = channel.id === activeId;
    const badges = channelUnreadMarkup(channel);
    const voiceUsers = channel.type === 'voice' && channel.voice?.length
      ? `<span class="voice-users">${channel.voice.slice(0, 3).map((participant) => avatarHtml(participant.user, 'xs')).join('')}</span>`
      : '';
    return `
      <button type="button" class="channel-row ${active ? 'active' : ''} ${channel.unread ? 'unread' : ''}" data-action="select-channel" data-channel-id="${esc(channel.id)}" title="${esc(channel.topic || channel.name)}">
        ${icon(channelIconName(channel))}
        <span class="cr-name">${esc(channel.name)}</span>
        ${voiceUsers}
        ${badges}
      </button>
    `;
  };

  let bodyHtml = '';
  for (const category of categories) {
    const channels = (byCategory.get(category.id) || []).slice().sort((a, b) => Number(a.position) - Number(b.position));
    const collapsed = state.ui.sidebarCollapsed.has(category.id);
    bodyHtml += `
      <div class="channel-category ${collapsed ? 'collapsed' : ''}" data-category-id="${esc(category.id)}">
        <button type="button" class="channel-category-head" data-action="toggle-category" data-category-id="${esc(category.id)}">
          ${icon('chevron-down')}
          <span>${esc(category.name)}</span>
          ${guild.isAdmin ? `<span class="cc-actions"><span class="icon-btn" data-action="create-channel" data-category-id="${esc(category.id)}" title="Create channel">${icon('plus', 'icon-sm')}</span></span>` : ''}
        </button>
        <div class="channel-list">${channels.map(renderChannel).join('')}</div>
      </div>
    `;
    byCategory.delete(category.id);
  }
  for (const [key, channels] of byCategory) {
    if (!channels.length) continue;
    bodyHtml += `
      <div class="channel-category">
        ${key !== '__none__' ? '' : '<div class="channel-category-head"><span>Channels</span></div>'}
        <div class="channel-list">${channels.map(renderChannel).join('')}</div>
      </div>
    `;
  }
  if (!visibleChannels.length) {
    bodyHtml += `<div class="sidebar-empty">No channels yet.${guild.isAdmin ? ' Use the + button to make one.' : ''}</div>`;
  }
  if (guild.isAdmin) {
    bodyHtml += `
      <div class="sidebar-foot">
        <button type="button" class="btn btn-ghost btn-sm btn-wide" data-action="create-channel">${icon('plus', 'icon-sm')} New channel</button>
      </div>
    `;
  }
  body.innerHTML = bodyHtml;
  if (typeof renderVoiceDock === 'function') renderVoiceDock();
}

/* ================================ user bar =============================== */

function renderUserBar() {
  const bar = $('#user-bar');
  if (!bar || !state.me) return;
  const me = state.me;
  const status = STATUS_LABELS[statusClass(me)] || 'Online';
  const sub = me.customStatus
    ? `${me.customStatusEmoji ? `${me.customStatusEmoji} ` : ''}${me.customStatus}`
    : me.username;
  const voice = state.voice;
  const connection = state.connection === 'reconnecting' ? '<span class="connection-dot" title="Reconnecting"></span>' : '';
  bar.innerHTML = `
    <button type="button" class="ub-avatar" data-action="self-menu" title="Your profile">
      ${avatarHtml(me, 'sm', { status: true })}
    </button>
    <button type="button" class="ub-info" data-action="self-menu">
      <div class="ub-name">${esc(me.name)} ${connection}</div>
      <div class="ub-sub" title="${esc(sub)}">${esc(sub)}</div>
    </button>
    <div class="user-bar-actions">
      <button type="button" class="icon-btn ${voice.muted ? 'danger' : ''} ${voice.channelId ? 'active' : ''}" data-action="voice-mute" title="${voice.muted ? 'Unmute' : 'Mute'} microphone">
        ${icon(voice.muted ? 'mic-off' : 'mic')}
      </button>
      <button type="button" class="icon-btn ${voice.deafened ? 'danger' : ''} ${voice.channelId ? 'active' : ''}" data-action="voice-deafen" title="${voice.deafened ? 'Undeafen' : 'Deafen'}">
        ${icon(voice.deafened ? 'headphones-off' : 'headphones')}
      </button>
      <button type="button" class="icon-btn" data-action="open-settings" title="User settings">${icon('settings')}</button>
    </div>
  `;
  $('#voice-dock')?.classList.toggle('hidden', !voice.channelId);
  if (typeof renderVoiceDock === 'function') renderVoiceDock();
}

/* ================================= home ================================== */

function renderHome(tab = state.route.tab || 'friends') {
  const pane = $('#home-pane');
  if (!pane) return;
  const friends = state.friends;
  const onlineFriends = friends.accepted.filter((friend) => friend.online || friend.status === 'online' || friend.status === 'idle' || friend.status === 'dnd');
  const offlineFriends = friends.accepted.filter((friend) => !onlineFriends.some((online) => online.id === friend.id));
  const pendingCount = friends.incoming.length;
  const activeTab = ['friends', 'online', 'all', 'pending', 'add'].includes(tab) ? tab : 'friends';

  const friendRow = (friend) => `
    <div class="friend-row" data-user-id="${esc(friend.id)}">
      ${avatarHtml(friend, 'md', { status: true })}
      <div class="friend-info">
        <div class="friend-name">${esc(friend.name)}
          ${friend.isBot ? '<span class="tag bot">BOT</span>' : ''}
        </div>
        <div class="friend-sub">${esc(friend.customStatus || (friend.online ? `@${friend.username}` : presenceLabel(friend)))}</div>
      </div>
      <div class="friend-actions">
        <button type="button" class="icon-btn" data-action="friend-message" data-user-id="${esc(friend.id)}" title="Message">${icon('message')}</button>
        <button type="button" class="icon-btn" data-action="friend-menu" data-user-id="${esc(friend.id)}" title="More">${icon('more')}</button>
      </div>
    </div>
  `;

  let content = '';
  if (activeTab === 'add') {
    content = `
      <div class="add-friend-card">
        <h3>Add a friend</h3>
        <p>You can add friends with their Lyra username. It is not case sensitive.</p>
        <form class="add-friend-form" id="add-friend-form">
          <input name="username" placeholder="Enter a username" autocomplete="off" maxlength="24" required>
          <button type="submit" class="btn btn-primary">Send request</button>
        </form>
        ${window.LYRA_PUBLIC_MODE ? '' : `<div class="add-friend-tip">
          Demo accounts: <strong>alex</strong>, <strong>mia</strong>, <strong>sam</strong>, <strong>june</strong>, <strong>kai</strong>. Password: <strong>lyra1234</strong>.
        </div>`}
      </div>
      ${pendingCount ? `
        <div class="home-section-title" style="margin-top:26px">Pending requests — ${pendingCount}</div>
        ${friends.incoming.map((request) => `
          <div class="friend-row">
            ${avatarHtml(request.user, 'md', { status: true })}
            <div class="friend-info">
              <div class="friend-name">${esc(request.user.name)}</div>
              <div class="friend-sub">Incoming friend request · @${esc(request.user.username)}</div>
            </div>
            <div class="friend-actions">
              <button type="button" class="btn btn-primary btn-sm" data-action="friend-accept" data-user-id="${esc(request.user.id)}">Accept</button>
              <button type="button" class="btn btn-ghost btn-sm" data-action="friend-decline" data-user-id="${esc(request.user.id)}">Ignore</button>
            </div>
          </div>
        `).join('')}
      ` : ''}
    `;
  } else if (activeTab === 'pending') {
    content = `
      ${friends.incoming.length ? `<div class="home-section-title">Incoming — ${friends.incoming.length}</div>${friends.incoming.map((request) => `
        <div class="friend-row">
          ${avatarHtml(request.user, 'md', { status: true })}
          <div class="friend-info">
            <div class="friend-name">${esc(request.user.name)}</div>
            <div class="friend-sub">@${esc(request.user.username)} · ${relativeTime(request.createdAt)}</div>
          </div>
          <div class="friend-actions">
            <button type="button" class="btn btn-primary btn-sm" data-action="friend-accept" data-user-id="${esc(request.user.id)}">Accept</button>
            <button type="button" class="btn btn-ghost btn-sm" data-action="friend-decline" data-user-id="${esc(request.user.id)}">Ignore</button>
          </div>
        </div>
      `).join('')}` : ''}
      ${friends.outgoing.length ? `<div class="home-section-title" style="margin-top:22px">Outgoing — ${friends.outgoing.length}</div>${friends.outgoing.map((request) => `
        <div class="friend-row">
          ${avatarHtml(request.user, 'md', { status: true })}
          <div class="friend-info">
            <div class="friend-name">${esc(request.user.name)}</div>
            <div class="friend-sub">Waiting for @${esc(request.user.username)} · ${relativeTime(request.createdAt)}</div>
          </div>
          <div class="friend-actions">
            <button type="button" class="btn btn-ghost btn-sm" data-action="friend-cancel" data-user-id="${esc(request.user.id)}">Cancel</button>
          </div>
        </div>
      `).join('')}` : ''}
      ${!friends.incoming.length && !friends.outgoing.length ? `
        <div class="friend-empty">
          <div class="fe-icon">${icon('inbox', 'icon-lg')}</div>
          <h3>No pending requests</h3>
          <p>When someone asks to be your friend, it lands here.</p>
        </div>
      ` : ''}
    `;
  } else if (activeTab === 'all') {
    content = `
      ${friends.accepted.length ? `
        <div class="home-section-title">All friends — ${friends.accepted.length}</div>
        ${[...onlineFriends, ...offlineFriends].map(friendRow).join('')}
      ` : `
        <div class="friend-empty">
          <div class="fe-icon">${icon('users', 'icon-lg')}</div>
          <h3>Your friend list is empty</h3>
          <p>Add someone by username and start a conversation.</p>
          <button type="button" class="btn btn-primary" data-action="home-tab" data-tab="add" style="margin-top:14px">Add a friend</button>
        </div>
      `}
    `;
  } else {
    content = `
      ${onlineFriends.length ? `<div class="home-section-title">Online — ${onlineFriends.length}</div>${onlineFriends.map(friendRow).join('')}` : ''}
      ${offlineFriends.length ? `<div class="home-section-title" style="margin-top:20px">Offline — ${offlineFriends.length}</div>${offlineFriends.map(friendRow).join('')}` : ''}
      ${!friends.accepted.length ? `
        <div class="friend-empty">
          <div class="fe-icon">${icon('users', 'icon-lg')}</div>
          <h3>It’s quiet in here</h3>
          <p>Add a friend, or join a server and meet someone new.</p>
          <div style="display:flex;gap:8px;justify-content:center;margin-top:15px">
            <button type="button" class="btn btn-primary" data-action="home-tab" data-tab="add">Add a friend</button>
            <button type="button" class="btn btn-ghost" data-action="open-join-guild">Join a server</button>
          </div>
        </div>
      ` : ''}
    `;
  }

  const activeNow = onlineFriends.slice(0, 5).map((friend) => `
    <div class="active-now-card">
      <div class="an-head">
        ${avatarHtml(friend, 'sm', { status: true })}
        <div class="grow">
          <div class="an-title">${esc(friend.name)}</div>
          <div class="an-sub">${esc(friend.customStatus || 'Online')}</div>
        </div>
      </div>
    </div>
  `).join('');

  const recentDms = state.dms.slice(0, 7).map((dm) => `
    <button type="button" class="dm-side-row" data-action="select-dm" data-dm-id="${esc(dm.id)}">
      ${dmAvatarHtml(dm, 'sm', { status: false })}
      <span class="dm-name">${esc(dm.name)}</span>
      ${dm.unread ? '<span class="badge soft">•</span>' : ''}
    </button>
  `).join('');

  pane.innerHTML = `
    <div class="home-main">
      <header class="home-head">
        <div class="hh-title">${icon('users')} Friends</div>
        <div class="hh-actions">
          <button type="button" class="icon-btn" data-action="new-dm" title="New group message">${icon('message')}</button>
          <button type="button" class="icon-btn" data-action="home-tab" data-tab="add" title="Add friend">${icon('user-plus')}</button>
          <button type="button" class="icon-btn" data-action="open-search" title="Search">${icon('search')}</button>
        </div>
      </header>
      <div class="home-tabs">
        <button type="button" class="home-tab ${activeTab === 'friends' || activeTab === 'online' ? 'active' : ''}" data-action="home-tab" data-tab="friends">Online</button>
        <button type="button" class="home-tab ${activeTab === 'all' ? 'active' : ''}" data-action="home-tab" data-tab="all">All</button>
        <button type="button" class="home-tab ${activeTab === 'pending' ? 'active' : ''}" data-action="home-tab" data-tab="pending">Pending${pendingCount ? `<span class="badge">${pendingCount}</span>` : ''}</button>
        <button type="button" class="home-tab ${activeTab === 'add' ? 'active' : ''}" data-action="home-tab" data-tab="add">Add Friend</button>
      </div>
      <div class="home-content">${content}</div>
    </div>
    <aside class="home-side">
      <div class="home-section-title">Active now</div>
      ${activeNow || '<div class="settings-note">No one is around right now. Start a conversation and they will see it when they are back.</div>'}
      <div class="home-section-title" style="margin-top:22px">Direct messages</div>
      ${recentDms || '<div class="settings-note">No DMs yet. Click the message icon to start one.</div>'}
    </aside>
  `;

  const addForm = $('#add-friend-form', pane);
  addForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const input = addForm.querySelector('input[name="username"]');
    const username = input.value.trim();
    if (!username) return;
    const button = addForm.querySelector('button');
    button.disabled = true;
    try {
      const result = await api('/api/friends', { method: 'POST', body: { username } });
      if (result?.friends) state.friends = result.friends;
      rebuildIndexes();
      renderHome(activeTab);
      renderSidebar();
      toast(result?.accepted ? 'You are now friends.' : 'Friend request sent.', 'success');
    } catch (error) {
      toast(error.message, 'error');
      button.disabled = false;
    }
  });
}

/* ============================== chat header ============================== */

function renderChatHeader() {
  const header = $('#chat-header');
  if (!header) return;
  const entry = currentChannelEntry();
  if (!entry) {
    header.innerHTML = '';
    return;
  }
  const channel = entry.channel;
  const guild = entry.guild;
  const isThread = channel.type === 'thread';
  const isDm = !channel.guildId;
  const title = isThread ? channel.name : isDm ? channel.name : channel.name;
  const topic = isThread ? 'Thread' : isDm ? '' : channel.topic;

  const presence = isDm
    ? (channel.type === 'group_dm'
      ? `${(channel.participants || []).length} members`
      : presenceLabel(channel.peer))
    : `${guild?.memberCount || 0} members`;

  header.innerHTML = `
    <button type="button" class="icon-btn back-btn" data-action="back-to-sidebar" title="Back">${icon('arrow-left')}</button>
    ${isDm
      ? dmAvatarHtml(channel, 'sm', { status: false })
      : `<span class="chat-head-icon">${icon(channelIconName(channel), 'icon-lg')}</span>`}
    <div class="chat-head-main">
      <div class="grow" style="min-width:0">
        <div class="chat-head-title">${esc(title)}</div>
        ${topic ? `<div class="chat-head-topic">${esc(topic)}</div>` : `<div class="chat-head-topic">${esc(presence)}</div>`}
      </div>
    </div>
    <div class="chat-head-actions">
      ${!isDm && channel.type === 'text' ? `<button type="button" class="icon-btn" data-action="open-threads" title="Threads">${icon('thread')}</button>` : ''}
      ${!isDm && channel.type === 'voice' ? `<button type="button" class="icon-btn" data-action="join-voice" data-channel-id="${esc(channel.id)}" title="Join voice">${icon('volume')}</button>` : ''}
      <button type="button" class="icon-btn" data-action="open-pins" title="Pinned messages">${icon('pin')}</button>
      <button type="button" class="icon-btn" data-action="open-search" title="Search">${icon('search')}</button>
      <button type="button" class="icon-btn members-btn" data-action="toggle-members" title="Member list">${icon('users')}</button>
      <button type="button" class="icon-btn" data-action="open-channel-menu" title="More">${icon('more')}</button>
    </div>
  `;
}

/* ================================ members ================================ */

function renderMembers() {
  const pane = $('#member-pane');
  if (!pane) return;
  const entry = currentChannelEntry();
  const guild = entry?.guild || null;
  const hideForRoute = !guild || state.route.kind === 'home' || !entry;
  const override = state.ui.memberPaneOpen;
  const autoVisible = window.innerWidth > 1060 && state.settings.showMembers !== false;
  const visible = !hideForRoute && (override === null || override === undefined ? autoVisible : Boolean(override));
  pane.classList.toggle('hidden', !visible);
  $('#app')?.classList.toggle('member-open', visible && window.innerWidth <= 820 && state.route.kind !== 'home');
  if (!visible || !guild) {
    pane.innerHTML = '';
    return;
  }

  const members = sortedGuildMembers(guild);
  const hoisted = (guild.roles || []).filter((role) => role.hoist).sort((a, b) => Number(b.position) - Number(a.position));
  const groups = [];
  const used = new Set();
  for (const role of hoisted) {
    const inRole = members.filter((member) => {
      if (used.has(member.user.id)) return false;
      return (member.roles || []).some((candidate) => candidate.id === role.id);
    });
    if (!inRole.length) continue;
    inRole.forEach((member) => used.add(member.user.id));
    groups.push({ name: role.name, color: role.color, members: inRole });
  }
  const rest = members.filter((member) => !used.has(member.user.id));
  const online = rest.filter((member) => member.user.online);
  const offline = rest.filter((member) => !member.user.online);
  if (online.length) groups.push({ name: 'Online', members: online });
  if (offline.length) groups.push({ name: 'Offline', members: offline });

  const memberRow = (member) => {
    const role = memberTopRole(guild, member);
    const color = role && role.color !== '#9aa7bd' ? role.color : '';
    return `
      <button type="button" class="member-row" data-action="open-member" data-user-id="${esc(member.user.id)}">
        ${avatarHtml(member.user, 'sm', { status: true })}
        <div class="member-info">
          <div class="member-name" ${color ? `style="color:${esc(color)}"` : ''}>
            ${esc(memberDisplayName(member))}
            ${member.user.isBot ? '<span class="tag bot">BOT</span>' : ''}
            ${member.user.id === guild.ownerId ? `<span class="tag owner" title="Server owner">${icon('crown', 'icon-sm')}</span>` : ''}
          </div>
          ${member.user.customStatus ? `<div class="member-sub">${esc(member.user.customStatus)}</div>` : ''}
        </div>
      </button>
    `;
  };

  pane.innerHTML = groups.map((group) => `
    <div class="member-group">
      <h4>${esc(group.name)} — ${group.members.length}</h4>
      ${group.members.map(memberRow).join('')}
    </div>
  `).join('') || '<div class="sidebar-empty">No members to show.</div>';
}

/* ================================ routing ================================ */

function showHome(tab = 'friends') {
  const app = $('#app');
  app?.classList.add('home-open');
  app?.classList.remove('chat-open', 'member-open');
  $('#chat-pane')?.classList.add('hidden');
  $('#home-pane')?.classList.remove('hidden');
  state.activeChannelId = null;
  state.activeThreadId = null;
  state.ui.replyTo = null;
  state.ui.editing = null;
  if (typeof closeThreadPanel === 'function') closeThreadPanel({ silent: true });
  renderHome(tab);
  renderSidebar();
  renderMembers();
  renderRail();
  renderUserBar();
  if (typeof renderVoiceDock === 'function') renderVoiceDock();
  updateDocumentTitle();
}

async function resolveThreadRoute(route) {
  let entry = findChannel(route.threadId);
  if (!entry) {
    try {
      const result = await api(`/api/channels/${encodeURIComponent(route.threadId)}`);
      if (result?.channel) {
        entry = registerThread(result.channel, findGuild(result.channel.guildId));
      }
    } catch {
      toast('That thread is no longer available.', 'warn');
      goHome('friends');
      return null;
    }
  }
  if (!entry) return null;
  if (!route.channelId) route.channelId = entry.channel.parentChannelId;
  return entry;
}

async function showChatRoute(route) {
  let guild = route.guildId ? findGuild(route.guildId) : null;
  let entry = route.channelId ? findChannel(route.channelId) : null;

  if (route.kind === 'thread') {
    const threadEntry = await resolveThreadRoute(route);
    if (!threadEntry) return;
    guild = threadEntry.guild || findGuild(threadEntry.channel.guildId);
    if (!route.channelId) route.channelId = threadEntry.channel.parentChannelId;
    entry = route.channelId ? findChannel(route.channelId) : null;
  }

  if (!guild && route.guildId) {
    goHome('friends');
    return;
  }
  if (guild) {
    if (!entry) {
      const first = guild.channels.find((channel) => channel.type === 'text') || guild.channels[0];
      if (!first) {
        showHome('friends');
        return;
      }
      route = { ...route, channelId: first.id, kind: route.kind === 'thread' ? 'thread' : 'guild' };
      navigate({ ...route, kind: route.threadId ? 'thread' : 'guild' }, { replace: true });
      return;
    }
    if (!route.channelId) route.channelId = entry.channel.id;
    state.ui.lastChannelByGuild[guild.id] = entry.channel.id;
  }

  if (!entry) {
    goHome('friends');
    return;
  }

  state.route = route;
  const app = $('#app');
  app?.classList.remove('home-open');
  app?.classList.add('chat-open');
  $('#home-pane')?.classList.add('hidden');
  $('#chat-pane')?.classList.remove('hidden');
  renderSidebar();
  renderRail();
  renderUserBar();
  renderChatHeader();
  renderMembers();
  if (typeof openChannel === 'function') openChannel(entry.channel);
  if (route.kind === 'thread') {
    if (typeof openThreadPanel === 'function') openThreadPanel(route.threadId, { fromRoute: true });
  } else if (typeof closeThreadPanel === 'function' && state.activeThreadId) {
    closeThreadPanel({ silent: true });
  }
}

function handleRouteChange() {
  if (!state.ready) return;
  const route = parseRoute();
  state.route = route;
  if (route.kind === 'home') {
    showHome(route.tab || 'friends');
  } else {
    showChatRoute(route).catch((error) => {
      console.error(error);
      toast('Could not open that conversation.', 'error');
      goHome('friends');
    });
  }
}

function appReady() {
  state.route = parseRoute();
  handleRouteChange();
  renderRail();
  renderUserBar();
  if (typeof connectEvents === 'function' && !eventSource) connectEvents();
}

/* ================================= forms ================================= */

function formField(label, name, options = {}) {
  const {
    value = '', type = 'text', placeholder = '', hint = '', maxLength = '', required = false,
    autocomplete = 'off', min = '', max = '', step = '',
  } = options;
  const attrs = [
    `name="${esc(name)}"`,
    `type="${esc(type)}"`,
    `value="${esc(value)}"`,
    placeholder ? `placeholder="${esc(placeholder)}"` : '',
    maxLength ? `maxlength="${Number(maxLength)}"` : '',
    required ? 'required' : '',
    autocomplete ? `autocomplete="${esc(autocomplete)}"` : '',
    min !== '' ? `min="${esc(min)}"` : '',
    max !== '' ? `max="${esc(max)}"` : '',
    step !== '' ? `step="${esc(step)}"` : '',
  ].filter(Boolean).join(' ');
  return `
    <label class="field">
      <span>${esc(label)}</span>
      <input ${attrs}>
      ${hint ? `<span class="field-hint">${esc(hint)}</span>` : ''}
    </label>
  `;
}

function textareaField(label, name, options = {}) {
  const { value = '', placeholder = '', hint = '', maxLength = 1000, rows = 3 } = options;
  return `
    <label class="field">
      <span>${esc(label)}</span>
      <textarea name="${esc(name)}" rows="${rows}" maxlength="${Number(maxLength)}" placeholder="${esc(placeholder)}">${esc(value)}</textarea>
      ${hint ? `<span class="field-hint">${esc(hint)}</span>` : ''}
    </label>
  `;
}

function selectField(label, name, choices, value, hint = '') {
  return `
    <label class="field">
      <span>${esc(label)}</span>
      <select name="${esc(name)}">
        ${choices.map((choice) => {
          const id = typeof choice === 'string' ? choice : choice.id;
          const text = typeof choice === 'string' ? choice : choice.label;
          return `<option value="${esc(id)}" ${String(id) === String(value) ? 'selected' : ''}>${esc(text)}</option>`;
        }).join('')}
      </select>
      ${hint ? `<span class="field-hint">${esc(hint)}</span>` : ''}
    </label>
  `;
}

function colorSwatches(selected, name = 'color') {
  return `
    <input type="hidden" name="${esc(name)}" value="${esc(selected || 'violet')}">
    <div class="color-grid">
      ${AVATAR_COLORS.map((color) => `
        <button type="button" class="color-swatch grad-${color} ${color === selected ? 'active' : ''}" data-color="${color}" data-color-target="${esc(name)}" title="${color}" aria-label="${color}"></button>
      `).join('')}
    </div>
  `;
}

function bindColorSwatches(root, onChange) {
  const input = root.querySelector('input[type="hidden"][name="color"], input[type="hidden"][name="iconColor"]');
  root.querySelectorAll('[data-color]').forEach((swatch) => {
    swatch.addEventListener('click', () => {
      const name = swatch.dataset.colorTarget || 'color';
      const target = root.querySelector(`input[type="hidden"][name="${name}"]`);
      if (target) target.value = swatch.dataset.color;
      root.querySelectorAll(`[data-color-target="${name}"]`).forEach((candidate) => candidate.classList.toggle('active', candidate === swatch));
      if (typeof onChange === 'function') onChange(swatch.dataset.color);
    });
    if (!input) return;
  });
}

function formValues(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function friendStatusOf(userId) {
  if (!userId) return 'none';
  if (userId === state.me?.id) return 'self';
  if (state.friends.accepted.some((friend) => friend.id === userId)) return 'friends';
  if (state.friends.incoming.some((request) => request.user.id === userId)) return 'incoming';
  if (state.friends.outgoing.some((request) => request.user.id === userId)) return 'outgoing';
  return 'none';
}

async function createOrOpenDm(userIds) {
  const result = await api('/api/dms', { method: 'POST', body: { userIds } });
  if (result?.dm) {
    ingestChannel(result.dm);
    rebuildIndexes();
    renderRail();
    renderSidebar();
    closeModal();
    navigate({ kind: 'dm', channelId: result.dm.id });
  }
  return result?.dm;
}

/* ================================ profile ================================ */

function openProfile(userId) {
  const user = findUser(userId);
  if (!user) {
    toast('That profile is unavailable.', 'warn');
    return;
  }
  const guild = currentGuild();
  const member = guild ? findGuildMember(guild, userId) : null;
  const relationship = friendStatusOf(userId);
  const roles = member?.roles || [];
  const sharedGuilds = state.guilds.filter((candidate) => candidate.members.some((entry) => entry.user.id === userId)).length;
  const bannerColor = AVATAR_COLORS.includes(user.bannerColor) ? user.bannerColor : 'violet';
  const actionButtons = [];
  if (relationship !== 'self') {
    actionButtons.push(`<button type="button" class="btn btn-primary btn-sm" data-profile-message="${esc(user.id)}">${icon('message', 'icon-sm')} Message</button>`);
    if (relationship === 'none') actionButtons.push(`<button type="button" class="btn btn-ghost btn-sm" data-profile-friend="${esc(user.id)}">${icon('user-plus', 'icon-sm')} Add friend</button>`);
    if (relationship === 'incoming') actionButtons.push(`<button type="button" class="btn btn-soft btn-sm" data-profile-accept="${esc(user.id)}">Accept request</button>`);
    if (relationship === 'outgoing') actionButtons.push(`<button type="button" class="btn btn-ghost btn-sm" disabled>Request sent</button>`);
    if (relationship === 'friends') actionButtons.push(`<button type="button" class="btn btn-ghost btn-sm" data-profile-unfriend="${esc(user.id)}">Remove friend</button>`);
  } else {
    actionButtons.push(`<button type="button" class="btn btn-soft btn-sm" data-action="open-settings" data-tab="profile">${icon('edit', 'icon-sm')} Edit profile</button>`);
  }
  actionButtons.push(`<button type="button" class="icon-btn" data-profile-more="${esc(user.id)}" title="More">${icon('more')}</button>`);

  const body = `
    <div class="profile-banner" style="background:linear-gradient(120deg, var(--accent), var(--accent-2))">
      <div class="profile-avatar">${avatarHtml(user, 'xl')}</div>
    </div>
    <div class="profile-card">
      <div class="profile-name">${esc(user.name)} ${user.isBot ? '<span class="tag bot">BOT</span>' : ''}</div>
      <div class="profile-handle">@${esc(user.username)}${user.pronouns ? ` · ${esc(user.pronouns)}` : ''}</div>
      ${user.customStatus ? `<div class="profile-status">${esc(user.customStatusEmoji || '')} ${esc(user.customStatus)}</div>` : ''}
      ${user.bio ? `<div class="profile-bio">${esc(user.bio)}</div>` : ''}
      <div class="profile-meta">
        <div class="profile-meta-item"><span>Status</span><strong><span class="dot ${statusClass(user)}" style="display:inline-block;margin-right:5px"></span>${esc(presenceLabel(user))}</strong></div>
        <div class="profile-meta-item"><span>Member since</span><strong>${esc(new Date(user.createdAt || Date.now()).toLocaleDateString([], { month: 'short', year: 'numeric' }))}</strong></div>
        <div class="profile-meta-item"><span>Servers together</span><strong>${sharedGuilds}</strong></div>
        <div class="profile-meta-item"><span>Account</span><strong>${user.isBot ? 'Automated' : 'Local account'}</strong></div>
      </div>
      ${roles.length ? `<div class="profile-roles">${roles.map((role) => `<span class="role-pill"><span class="role-dot" style="background:${esc(role.color)}"></span>${esc(role.name)}</span>`).join('')}</div>` : ''}
      <div class="profile-actions">${actionButtons.join('')}</div>
      <div class="settings-note" style="margin-top:14px">${icon('sparkles', 'icon-sm')} All profile customization is free — banners, accent colors, status, and pronouns.</div>
    </div>
  `;

  openModal(body, {
    className: 'profile-modal',
    size: '',
    onMount: (modal) => {
      modal.querySelector('[data-profile-message]')?.addEventListener('click', async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        try { await createOrOpenDm([userId]); } catch (error) { toast(error.message, 'error'); button.disabled = false; }
      });
      modal.querySelector('[data-profile-friend]')?.addEventListener('click', async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        try {
          const result = await api('/api/friends', { method: 'POST', body: { username: user.username } });
          if (result?.friends) state.friends = result.friends;
          rebuildIndexes();
          openProfile(userId);
          renderHome(state.route.tab || 'friends');
          renderSidebar();
          toast(result?.accepted ? 'You are now friends.' : 'Friend request sent.', 'success');
        } catch (error) { toast(error.message, 'error'); button.disabled = false; }
      });
      modal.querySelector('[data-profile-accept]')?.addEventListener('click', async () => {
        try {
          const result = await api(`/api/friends/${encodeURIComponent(userId)}/accept`, { method: 'POST', body: {} });
          if (result?.friends) state.friends = result.friends;
          rebuildIndexes();
          openProfile(userId);
          renderHome(state.route.tab || 'friends');
          renderSidebar();
          toast('Friend request accepted.', 'success');
        } catch (error) { toast(error.message, 'error'); }
      });
      modal.querySelector('[data-profile-unfriend]')?.addEventListener('click', async () => {
        const ok = await confirmDialog({ title: 'Remove friend', message: `Remove <strong>${esc(user.name)}</strong> from your friends?`, confirmLabel: 'Remove', danger: true });
        if (!ok) return;
        try {
          const result = await api(`/api/friends/${encodeURIComponent(userId)}`, { method: 'DELETE' });
          if (result?.friends) state.friends = result.friends;
          rebuildIndexes();
          closeModal();
          renderHome(state.route.tab || 'friends');
          renderSidebar();
          toast('Friend removed.', 'success');
        } catch (error) { toast(error.message, 'error'); }
      });
      modal.querySelector('[data-profile-more]')?.addEventListener('click', (event) => {
        event.stopPropagation();
        const rect = event.currentTarget.getBoundingClientRect();
        openContextMenu(rect.left, rect.bottom + 6, [
          { label: 'Copy username', icon: 'copy', onClick: () => copyText(`@${user.username}`, 'Username copied.') },
          { label: 'Copy user ID', icon: 'copy', onClick: () => copyText(user.id, 'User ID copied.') },
          ...(relationship === 'friends' ? [{ label: 'Remove friend', icon: 'trash', danger: true, onClick: async () => {
            try {
              const result = await api(`/api/friends/${encodeURIComponent(userId)}`, { method: 'DELETE' });
              if (result?.friends) state.friends = result.friends;
              rebuildIndexes();
              closeModal();
              renderSidebar();
            } catch (error) { toast(error.message, 'error'); }
          } }] : []),
        ]);
      });
    },
  });
}

function openSelfMenu(anchor) {
  const rect = anchor?.getBoundingClientRect?.() || { left: 70, bottom: window.innerHeight - 70 };
  const items = [
    { label: 'Profile', icon: 'users', onClick: () => openProfile(state.me.id) },
    { separator: true },
    ...STATUS_ORDER.slice(0, 4).map((status) => ({
      label: STATUS_LABELS[status],
      icon: status === 'online' ? 'check' : 'clock',
      sub: statusClass(state.me) === status ? 'current' : '',
      onClick: () => setPresence(status, state.me.customStatus, state.me.customStatusEmoji).catch((error) => toast(error.message, 'error')),
    })),
    { label: 'Set custom status…', icon: 'smile', onClick: () => openCustomStatus() },
    { separator: true },
    { label: 'Edit profile', icon: 'edit', onClick: () => openSettings('profile') },
    { label: 'Copy username', icon: 'copy', onClick: () => copyText(`@${state.me.username}`, 'Username copied.') },
    { label: 'User settings', icon: 'settings', onClick: () => openSettings('account') },
    { separator: true },
    { label: 'Sign out', icon: 'logout', danger: true, onClick: () => logout() },
  ];
  openContextMenu(rect.left, rect.top - 8, items);
}

function openCustomStatus() {
  const me = state.me;
  openModal(modalShell({
    title: 'Set a custom status',
    subtitle: 'Tell people what you are up to. It shows next to your name.',
    body: `
      <form id="custom-status-form" class="auth-form">
        <div class="row" style="align-items:flex-end">
          <div style="width:76px">${formField('Emoji', 'emoji', { value: me.customStatusEmoji || '', placeholder: '✦', maxLength: 8 })}</div>
          <div class="grow">${formField('Status', 'status', { value: me.customStatus || '', placeholder: 'Building something good', maxLength: 128 })}</div>
        </div>
        <p class="field-hint">Try an emoji, a short sentence, or both. Clear both fields to remove your status.</p>
      </form>
    `,
    footer: `
      <button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button>
      <button type="submit" form="custom-status-form" class="btn btn-primary">Save status</button>
    `,
  }), {
    onMount: (modal) => {
      modal.querySelector('#custom-status-form')?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const values = formValues(event.currentTarget);
        try {
          await setPresence(state.me.status || 'online', values.status || '', values.emoji || '');
          closeModal();
          toast('Status updated.', 'success');
        } catch (error) { toast(error.message, 'error'); }
      });
    },
  });
}

/* ================================ new DM ================================= */

function openNewDm() {
  const friends = state.friends.accepted;
  openModal(modalShell({
    title: 'New message',
    subtitle: 'Pick one friend for a DM, or several for a group conversation.',
    body: `
      <div class="search-bar" style="margin:0 0 12px">
        ${icon('search')}
        <input type="search" id="new-dm-search" placeholder="Find a friend" autocomplete="off">
      </div>
      <div id="new-dm-list" style="max-height:340px;overflow-y:auto">
        ${friends.length ? friends.map((friend) => `
          <label class="role-check" data-name="${esc(friend.name.toLowerCase())}">
            <input type="checkbox" value="${esc(friend.id)}">
            ${avatarHtml(friend, 'sm', { status: true })}
            <span class="rc-name">${esc(friend.name)} <span class="faint" style="font-weight:400">@${esc(friend.username)}</span></span>
          </label>
        `).join('') : '<div class="friend-empty"><p>No friends yet. Add someone first.</p></div>'}
      </div>
    `,
    footer: `
      <button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button>
      <button type="button" class="btn btn-primary" id="new-dm-create" disabled>Start conversation</button>
    `,
  }), {
    onMount: (modal) => {
      const list = modal.querySelector('#new-dm-list');
      const create = modal.querySelector('#new-dm-create');
      const search = modal.querySelector('#new-dm-search');
      const refresh = () => {
        const count = [...list.querySelectorAll('input:checked')].length;
        create.disabled = count === 0;
        create.textContent = count > 1 ? `Create group (${count})` : 'Start conversation';
      };
      list.addEventListener('change', refresh);
      search.addEventListener('input', () => {
        const query = search.value.trim().toLowerCase();
        list.querySelectorAll('[data-name]').forEach((row) => {
          row.style.display = row.dataset.name.includes(query) ? '' : 'none';
        });
      });
      create.addEventListener('click', async () => {
        const ids = [...list.querySelectorAll('input:checked')].map((input) => input.value);
        if (!ids.length) return;
        create.disabled = true;
        try { await createOrOpenDm(ids); } catch (error) { toast(error.message, 'error'); create.disabled = false; }
      });
    },
  });
}

/* ============================== guild basics ============================= */

function openCreateGuild() {
  openModal(modalShell({
    title: 'Create a server',
    subtitle: 'Your server gets every boost perk from the first second. No boosts required.',
    body: `
      <form id="create-guild-form" class="auth-form">
        ${formField('Server name', 'name', { placeholder: 'Aurora Labs', maxLength: 64, required: true })}
        <div class="field"><span>Icon color</span>${colorSwatches('violet', 'iconColor')}</div>
        <div class="settings-note">${icon('sparkles', 'icon-sm')} Includes unlimited channels, roles, emoji, 1080p screen share, and 4 GB uploads.</div>
      </form>
    `,
    footer: `
      <button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button>
      <button type="submit" form="create-guild-form" class="btn btn-primary">Create server</button>
    `,
  }), {
    onMount: (modal) => {
      bindColorSwatches(modal);
      modal.querySelector('#create-guild-form')?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const values = formValues(event.currentTarget);
        const submit = modal.querySelector('.modal-foot .btn-primary');
        submit.disabled = true;
        try {
          const result = await api('/api/guilds', { method: 'POST', body: { name: values.name, iconColor: values.iconColor } });
          if (result?.guild) {
            ingestGuild(result.guild);
            closeModal();
            renderRail();
            renderSidebar();
            const first = result.guild.channels.find((channel) => channel.type === 'text') || result.guild.channels[0];
            navigate({ kind: 'guild', guildId: result.guild.id, channelId: first?.id || null });
            toast(`${result.guild.name} is ready.`, 'success');
          }
        } catch (error) { toast(error.message, 'error'); submit.disabled = false; }
      });
    },
  });
}

function openJoinGuild() {
  openModal(modalShell({
    title: 'Join a server',
    subtitle: 'Paste an invite code or a full invite link.',
    body: `
      <form id="join-guild-form" class="auth-form">
        ${formField('Invite code', 'code', { placeholder: 'AURORA or NIGHT', maxLength: 120, required: true })}
        <div class="field-hint">Demo invites: <strong>AURORA</strong> and <strong>NIGHT</strong>.</div>
        <div id="join-preview"></div>
      </form>
    `,
    footer: `
      <button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button>
      <button type="submit" form="join-guild-form" class="btn btn-primary">Look up invite</button>
    `,
  }), {
    onMount: (modal) => {
      modal.querySelector('#join-guild-form')?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const values = formValues(event.currentTarget);
        const match = String(values.code || '').match(/(?:invite\/|\?invite=|\?code=)?([A-Za-z0-9_-]{3,64})$/);
        const code = match ? match[1] : String(values.code || '').trim();
        const preview = modal.querySelector('#join-preview');
        const button = modal.querySelector('.modal-foot .btn-primary');
        button.disabled = true;
        try {
          const result = await api(`/api/invites/${encodeURIComponent(code)}`);
          const invite = result.invite;
          preview.innerHTML = `
            <div class="invite-card" style="margin-top:6px">
              <div class="row" style="gap:12px">
                ${guildAvatarHtml(invite.guild, 'lg')}
                <div class="grow">
                  <div style="font-size:15px;font-weight:800">${esc(invite.guild.name)}</div>
                  <div class="muted" style="font-size:11.5px;margin-top:2px">${invite.guild.memberCount} members · ${invite.guild.onlineCount} online</div>
                </div>
              </div>
              ${invite.guild.description ? `<p class="muted" style="font-size:11.5px;line-height:1.5;margin-top:10px">${esc(invite.guild.description)}</p>` : ''}
              <button type="button" class="btn btn-primary btn-wide" id="join-preview-button" style="margin-top:12px">Join ${esc(invite.guild.name)}</button>
            </div>
          `;
          button.textContent = 'Close';
          button.onclick = () => closeModal();
          preview.querySelector('#join-preview-button')?.addEventListener('click', async () => {
            try {
              await joinInvite(code);
              closeModal();
            } catch { /* reported */ }
          });
        } catch (error) {
          preview.innerHTML = `<p class="form-error" style="margin-top:4px">${esc(error.message)}</p>`;
          button.disabled = false;
        }
      });
    },
  });
}

async function openInviteModal(guildId) {
  const guild = findGuild(guildId) || currentGuild();
  if (!guild) return;
  const link = `${location.origin}/?invite=${encodeURIComponent(guild.inviteCode)}`;
  const vanity = guild.vanity ? `${location.origin}/?invite=${encodeURIComponent(guild.vanity)}` : '';
  openModal(modalShell({
    title: `Invite people to ${guild.name}`,
    subtitle: 'Anyone with this link can join. Every perk is already active.',
    body: `
      <div class="invite-card">
        <label>Invite link</label>
        <div class="invite-link-row">
          <input readonly value="${esc(link)}" id="invite-link-input">
          <button type="button" class="btn btn-primary btn-sm" id="copy-invite">Copy</button>
        </div>
        <div class="row" style="margin-top:10px;gap:8px;flex-wrap:wrap">
          <span class="tag">CODE ${esc(guild.inviteCode)}</span>
          ${vanity ? `<span class="tag">VANITY ${esc(guild.vanity)}</span>` : ''}
        </div>
      </div>
      <div class="settings-note" style="margin-top:12px">${icon('sparkles', 'icon-sm')} Invites never expire, and there is no member cap. A server invite should feel like a door, not a funnel.</div>
      ${guild.isAdmin ? `<div class="row" style="margin-top:14px"><button type="button" class="btn btn-ghost btn-sm" id="rotate-invite">${icon('refresh', 'icon-sm')} Reset invite code</button></div>` : ''}
    `,
    footer: `<button type="button" class="btn btn-primary" data-action="close-modal">Done</button>`,
  }), {
    size: 'wide',
    onMount: (modal) => {
      modal.querySelector('#copy-invite')?.addEventListener('click', () => copyText(link, 'Invite link copied.'));
      modal.querySelector('#invite-link-input')?.addEventListener('focus', (event) => event.currentTarget.select());
      modal.querySelector('#rotate-invite')?.addEventListener('click', async () => {
        const ok = await confirmDialog({ title: 'Reset invite code', message: 'The current code stops working immediately. The server invite link changes.', confirmLabel: 'Reset code', danger: true });
        if (!ok) return;
        try {
          const result = await api(`/api/guilds/${encodeURIComponent(guild.id)}/invites`, { method: 'POST', body: { rotate: true } });
          if (result?.guild) ingestGuild(result.guild);
          toast('Invite code reset.', 'success');
          closeModal();
          openInviteModal(guild.id);
          renderSidebar();
        } catch (error) { toast(error.message, 'error'); }
      });
    },
  });
}

function openPerks() {
  const perks = state.server?.perks?.features || [];
  const lanUrls = state.server?.lanUrls || [];
  openModal(modalShell({
    title: 'Every perk, already yours',
    subtitle: state.server?.perks?.label || 'All Nitro-equivalent perks — included',
    body: `
      <div class="perk-list">
        ${perks.map((perk) => `<div class="perk-item">${icon('check')}<span>${esc(perk)}</span></div>`).join('')}
      </div>
      <div class="modal-divider"></div>
      <div class="profile-meta" style="margin-top:0">
        <div class="profile-meta-item"><span>Upload limit</span><strong>${formatBytes(state.server?.uploadLimit || 0)}</strong></div>
        <div class="profile-meta-item"><span>Custom emoji</span><strong>200 per server</strong></div>
        <div class="profile-meta-item"><span>Screen share</span><strong>1080p · 60fps</strong></div>
        <div class="profile-meta-item"><span>Version</span><strong>${esc(state.server?.version || '1.0.0')}</strong></div>
      </div>
      ${lanUrls.length ? `<div class="settings-note" style="margin-top:14px"><strong>On your network:</strong><br>${lanUrls.map((url) => `<span class="link-copy">${esc(url)}</span>`).join('<br>')}</div>` : ''}
      <div class="settings-note" style="margin-top:12px">${icon('sparkles', 'icon-sm')} This is a self-hosted Lyra server. Nothing here connects to Discord, and nothing is metered.</div>
    `,
    footer: `<button type="button" class="btn btn-primary" data-action="close-modal">Nice</button>`,
  }), { size: 'wide' });
}

/* ================================ settings =============================== */

const SETTINGS_TABS = [
  { section: 'Account', items: [
    { id: 'account', label: 'My account', iconName: 'shield' },
    { id: 'profile', label: 'Profile', iconName: 'users' },
  ] },
  { section: 'App settings', items: [
    { id: 'appearance', label: 'Appearance', iconName: 'palette' },
    { id: 'voice', label: 'Voice & video', iconName: 'mic' },
    { id: 'notifications', label: 'Notifications', iconName: 'bell' },
  ] },
  { section: 'Lyra', items: [
    { id: 'perks', label: 'Your perks', iconName: 'sparkles' },
    { id: 'advanced', label: 'Advanced', iconName: 'settings' },
  ] },
];

const ACCENT_PRESETS = ['#7c5cff', '#5aa2ff', '#38cfa0', '#ffb84d', '#ff6b8b', '#b07cff', '#57d1e8', '#ff8a5c'];

function settingsNavHtml(active) {
  return SETTINGS_TABS.map((group) => `
    <div class="sn-section">${esc(group.section)}</div>
    ${group.items.map((item) => `
      <button type="button" class="settings-tab ${item.id === active ? 'active' : ''}" data-settings-tab="${item.id}">
        ${icon(item.iconName)}<span>${esc(item.label)}</span>
      </button>
    `).join('')}
    ${group.section === 'Lyra' ? `<button type="button" class="settings-tab sn-danger" data-settings-action="logout">${icon('logout')}<span>Sign out</span></button>` : ''}
  `).join('');
}

function openSettings(initialTab = 'account') {
  openModal(`
    <div class="settings-wrap">
      <nav class="settings-nav" id="settings-nav">
        <div class="sn-section" style="display:flex;align-items:center;justify-content:space-between;margin-top:2px;padding-right:0">
          <span>User settings</span>
          <button type="button" class="icon-btn" data-action="close-modal" style="width:24px;height:24px" title="Close settings">${icon('close', 'icon-sm')}</button>
        </div>
        ${settingsNavHtml(initialTab)}
      </nav>
      <div class="settings-content" id="settings-content"></div>
    </div>
  `, {
    className: 'settings-modal',
    onClose: () => stopMicTest(),
    onMount: (modal) => {
      modal.querySelector('#settings-nav').addEventListener('click', (event) => {
        const tabButton = event.target.closest('[data-settings-tab]');
        if (tabButton) {
          renderSettingsTab(tabButton.dataset.settingsTab);
          return;
        }
        if (event.target.closest('[data-settings-action="logout"]')) logout();
      });
      renderSettingsTab(initialTab);
    },
  });
}

function changeSettingsTab(tab) {
  $$('#settings-nav [data-settings-tab]').forEach((button) => button.classList.toggle('active', button.dataset.settingsTab === tab));
  renderSettingsTab(tab, { keepNav: true });
}

function renderSettingsTab(tab, options = {}) {
  const content = $('#settings-content');
  if (!content) return;
  if (!options.keepNav) {
    $$('#settings-nav [data-settings-tab]').forEach((button) => button.classList.toggle('active', button.dataset.settingsTab === tab));
  }
  state.ui.settingsTab = tab;
  if (tab === 'profile') content.innerHTML = settingsProfileHtml();
  else if (tab === 'appearance') content.innerHTML = settingsAppearanceHtml();
  else if (tab === 'voice') content.innerHTML = settingsVoiceHtml();
  else if (tab === 'notifications') content.innerHTML = settingsNotificationsHtml();
  else if (tab === 'perks') content.innerHTML = settingsPerksHtml();
  else if (tab === 'advanced') content.innerHTML = settingsAdvancedHtml();
  else content.innerHTML = settingsAccountHtml();
  content.scrollTop = 0;
  wireSettingsTab(tab, content);
}

function settingsAccountHtml() {
  const me = state.me;
  return `
    <h2>My account</h2>
    <p>Your identity on this Lyra server. Nothing leaves your machine unless you invite it to.</p>
    <form id="account-form" class="auth-form">
      <div class="settings-section">
        <h3>Account information</h3>
        <div class="profile-editor" style="grid-template-columns:1fr">
          <div class="pe-fields">
            ${formField('Display name', 'name', { value: me.name, maxLength: 48, required: true, hint: 'This is how you appear in servers and DMs.' })}
            ${formField('Username', 'username', { value: me.username, maxLength: 24, required: true, hint: 'Lowercase letters, numbers, and underscores. 3–24 characters.' })}
            ${formField('Pronouns', 'pronouns', { value: me.pronouns || '', maxLength: 32, placeholder: 'they/them' })}
            ${textareaField('About me', 'bio', { value: me.bio || '', maxLength: 190, rows: 3, placeholder: 'A line or two about you.' })}
          </div>
        </div>
      </div>
      <div class="settings-section">
        <h3>Status</h3>
        <div class="row" style="gap:10px;flex-wrap:wrap">
          ${selectField('Presence', 'status', [
            { id: 'online', label: 'Online' }, { id: 'idle', label: 'Idle' },
            { id: 'dnd', label: 'Do Not Disturb' }, { id: 'invisible', label: 'Invisible' },
          ], me.status || 'online')}
          <div class="grow">${formField('Custom status', 'customStatus', { value: me.customStatus || '', maxLength: 128, placeholder: 'What are you up to?' })}</div>
          <div style="width:76px">${formField('Emoji', 'customStatusEmoji', { value: me.customStatusEmoji || '', maxLength: 8, placeholder: '✦' })}</div>
        </div>
      </div>
      <div class="settings-actions" style="margin-top:18px">
        <button type="submit" class="btn btn-primary">Save changes</button>
      </div>
    </form>
    <div class="modal-divider"></div>
    <form id="password-form" class="auth-form">
      <div class="settings-section">
        <h3>Change password</h3>
        <div class="row" style="gap:10px;flex-wrap:wrap">
          <div class="grow">${formField('Current password', 'current', { type: 'password', autocomplete: 'current-password', required: true })}</div>
          <div class="grow">${formField('New password', 'next', { type: 'password', autocomplete: 'new-password', required: true, hint: 'At least 6 characters.' })}</div>
        </div>
        <div class="settings-actions" style="margin-top:12px"><button type="submit" class="btn btn-ghost btn-sm">Update password</button></div>
      </div>
    </form>
    <div class="modal-divider"></div>
    <div class="settings-section">
      <h3>Session</h3>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Sign out of Lyra</div><div class="sr-sub">You will need your username and password to return.</div></div>
        <div class="sr-control"><button type="button" class="btn btn-ghost btn-sm" data-settings-action="logout">Sign out</button></div>
      </div>
    </div>
  `;
}

function settingsProfileHtml() {
  const me = state.me;
  const bannerStyle = me.bannerFileId
    ? `background-image:url('/api/files/${encodeURIComponent(me.bannerFileId)}');background-size:cover;background-position:center`
    : `background:linear-gradient(120deg, var(--accent), var(--accent-2))`;
  return `
    <h2>Profile</h2>
    <p>Make it yours. Every profile customization here is free, permanently.</p>
    <form id="profile-form" class="profile-editor">
      <div class="pe-fields">
        <div class="field"><span>Avatar</span>
          <div class="avatar-upload">
            ${avatarHtml(me, 'lg')}
            <div>
              <div class="settings-actions">
                <button type="button" class="btn btn-ghost btn-sm" id="upload-avatar">${icon('image', 'icon-sm')} Change avatar</button>
                ${me.avatarFileId ? '<button type="button" class="btn btn-ghost btn-sm" id="clear-avatar">Remove</button>' : ''}
              </div>
              <div class="field-hint">PNG, JPG, GIF, or SVG. Any size.</div>
            </div>
          </div>
          <input type="file" id="avatar-file" accept="image/*" class="hidden">
        </div>
        <div class="field"><span>Banner</span>
          <div class="row" style="gap:8px">
            <button type="button" class="btn btn-ghost btn-sm" id="upload-banner">${icon('image', 'icon-sm')} Change banner</button>
            ${me.bannerFileId ? '<button type="button" class="btn btn-ghost btn-sm" id="clear-banner">Remove</button>' : ''}
          </div>
          <input type="file" id="banner-file" accept="image/*" class="hidden">
        </div>
        ${formField('Display name', 'name', { value: me.name, maxLength: 48, required: true })}
        ${formField('Pronouns', 'pronouns', { value: me.pronouns || '', maxLength: 32, placeholder: 'she/her' })}
        ${textareaField('About me', 'bio', { value: me.bio || '', maxLength: 190, rows: 4 })}
        <div class="field"><span>Avatar color</span>${colorSwatches(me.avatarColor || 'violet', 'avatarColor')}</div>
        <div class="field"><span>Banner color</span>${colorSwatches(me.bannerColor || 'aurora', 'bannerColor')}</div>
        <div class="settings-actions" style="margin-top:4px"><button type="submit" class="btn btn-primary">Save profile</button></div>
      </div>
      <aside>
        <div class="profile-preview">
          <div class="pp-banner" id="profile-preview-banner" style="${bannerStyle}"></div>
          <div class="pp-avatar" id="profile-preview-avatar">${avatarHtml(me, 'lg')}</div>
          <div class="pp-body">
            <div class="pp-name" id="profile-preview-name">${esc(me.name)}</div>
            <div class="pp-handle" id="profile-preview-handle">@${esc(me.username)}${me.pronouns ? ` · ${esc(me.pronouns)}` : ''}</div>
            <div class="pp-bio" id="profile-preview-bio">${esc(me.bio || 'No bio yet.')}</div>
            <div class="profile-roles" style="margin-top:8px">
              <span class="role-pill"><span class="role-dot" style="background:var(--accent)"></span>Every perk</span>
            </div>
          </div>
        </div>
        <div class="settings-note" style="margin-top:10px">${icon('sparkles', 'icon-sm')} Animated avatars, banners, and accent colors are part of the baseline. No upgrade button anywhere.</div>
      </aside>
    </form>
  `;
}

function settingsAppearanceHtml() {
  const settings = state.settings;
  return `
    <h2>Appearance</h2>
    <p>Six themes, adjustable density, and an accent color that follows you everywhere.</p>
    <div class="settings-section">
      <h3>Theme</h3>
      <div class="theme-grid">
        ${THEMES.map((theme) => `
          <button type="button" class="theme-card ${settings.theme === theme.id ? 'active' : ''}" data-theme-choice="${theme.id}" title="${esc(theme.note)}">
            <div class="theme-preview theme-${theme.id}">
              <span class="tp-rail"></span><span class="tp-side"></span>
              <span class="tp-main"><span class="tp-line"></span><span class="tp-line short"></span><span class="tp-line short"></span></span>
            </div>
            <div class="theme-name">${esc(theme.name)}</div>
          </button>
        `).join('')}
      </div>
    </div>
    <div class="settings-section">
      <h3>Accent</h3>
      <div class="color-grid" id="accent-grid">
        ${ACCENT_PRESETS.map((color) => `<button type="button" class="color-swatch ${String(settings.accent).toLowerCase() === color ? 'active' : ''}" style="background:${color}" data-accent="${color}" aria-label="${color}"></button>`).join('')}
        <label class="color-swatch" style="background:conic-gradient(red,yellow,lime,cyan,blue,magenta,red);display:grid;place-items:center;cursor:pointer" title="Custom accent">
          <input type="color" id="accent-custom" value="${esc(settings.accent || '#7c5cff')}" style="opacity:0;position:absolute;width:1px;height:1px">
        </label>
      </div>
    </div>
    <div class="settings-section">
      <h3>Layout</h3>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Message density</div><div class="sr-sub">Compact fits more conversation on screen.</div></div>
        <div class="sr-control"><div class="segmented" data-setting-segment="density">
          <button type="button" data-value="cozy" class="${settings.density !== 'compact' ? 'active' : ''}">Cozy</button>
          <button type="button" data-value="compact" class="${settings.density === 'compact' ? 'active' : ''}">Compact</button>
        </div></div>
      </div>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Font size</div><div class="sr-sub">Scales chat text without touching the interface.</div></div>
        <div class="sr-control"><div class="segmented" data-setting-segment="fontScale">
          <button type="button" data-value="s" class="${settings.fontScale === 's' ? 'active' : ''}">Small</button>
          <button type="button" data-value="m" class="${settings.fontScale !== 's' && settings.fontScale !== 'l' ? 'active' : ''}">Default</button>
          <button type="button" data-value="l" class="${settings.fontScale === 'l' ? 'active' : ''}">Large</button>
        </div></div>
      </div>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Show member list</div><div class="sr-sub">Keep the member pane open in server channels.</div></div>
        <div class="sr-control"><label class="switch"><input type="checkbox" data-setting-toggle="showMembers" ${settings.showMembers !== false ? 'checked' : ''}></label></div>
      </div>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Reduce motion</div><div class="sr-sub">Fewer animations and transitions.</div></div>
        <div class="sr-control"><label class="switch"><input type="checkbox" data-setting-toggle="reduceMotion" ${settings.reduceMotion ? 'checked' : ''}></label></div>
      </div>
    </div>
  `;
}

function settingsVoiceHtml() {
  const settings = state.settings;
  return `
    <h2>Voice &amp; video</h2>
    <p>Lyra voice is peer-to-peer. Audio never passes through a subscription server.</p>
    <div class="settings-section">
      <h3>Devices</h3>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Microphone</div><div class="sr-sub" id="mic-device-note">Choose the input Lyra should use.</div></div>
        <div class="sr-control"><select id="input-device"><option value="">System default</option></select></div>
      </div>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Speaker</div><div class="sr-sub">Where incoming voice is played.</div></div>
        <div class="sr-control"><select id="output-device"><option value="">System default</option></select></div>
      </div>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Microphone test</div><div class="sr-sub">Speak and watch the meter. Nothing is recorded.</div><div class="mic-meter" style="margin-top:6px"><span id="mic-meter-fill"></span></div></div>
        <div class="sr-control"><button type="button" class="btn btn-ghost btn-sm" id="mic-test">Test</button></div>
      </div>
    </div>
    <div class="settings-section">
      <h3>Processing</h3>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Noise suppression</div><div class="sr-sub">Reduce keyboard, fan, and room noise.</div></div>
        <div class="sr-control"><label class="switch"><input type="checkbox" data-setting-toggle="noiseSuppression" ${settings.noiseSuppression !== false ? 'checked' : ''}></label></div>
      </div>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Echo cancellation</div><div class="sr-sub">Prevent the other side from hearing themselves.</div></div>
        <div class="sr-control"><label class="switch"><input type="checkbox" data-setting-toggle="echoCancellation" ${settings.echoCancellation !== false ? 'checked' : ''}></label></div>
      </div>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Automatic gain</div><div class="sr-sub">Keep your level steady without touching a slider.</div></div>
        <div class="sr-control"><label class="switch"><input type="checkbox" data-setting-toggle="autoGain" ${settings.autoGain !== false ? 'checked' : ''}></label></div>
      </div>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Screen share quality</div><div class="sr-sub">Up to 1080p at 60fps. No tier gate.</div></div>
        <div class="sr-control"><select id="screen-quality">
          <option value="720" ${String(settings.screenQuality) === '720' ? 'selected' : ''}>720p · 30fps</option>
          <option value="1080" ${String(settings.screenQuality) !== '720' ? 'selected' : ''}>1080p · 60fps</option>
        </select></div>
      </div>
    </div>
    <div class="settings-section">
      <h3>Voice activity</h3>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Push to talk</div><div class="sr-sub">Hold a key to speak instead of voice activation.</div></div>
        <div class="sr-control"><label class="switch"><input type="checkbox" data-setting-toggle="pushToTalk" ${settings.pushToTalk ? 'checked' : ''}></label></div>
      </div>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Input sensitivity</div><div class="sr-sub">How loud you need to be before the mic opens.</div></div>
        <div class="sr-control"><input type="range" min="0" max="100" value="${Number(settings.inputSensitivity ?? 42)}" id="input-sensitivity" style="accent-color:var(--accent)"></div>
      </div>
    </div>
  `;
}

function settingsNotificationsHtml() {
  const settings = state.settings;
  const permission = 'Notification' in window ? Notification.permission : 'unsupported';
  return `
    <h2>Notifications</h2>
    <p>Choose what deserves your attention when Lyra is in the background.</p>
    <div class="settings-section">
      <h3>Desktop</h3>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Desktop notifications</div><div class="sr-sub">Mentions and direct messages while the tab is hidden.</div></div>
        <div class="sr-control"><label class="switch"><input type="checkbox" data-setting-toggle="notifications" ${settings.notifications !== false ? 'checked' : ''}></label></div>
      </div>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Browser permission</div><div class="sr-sub">Current status: <strong id="notification-permission">${esc(permission)}</strong>.</div></div>
        <div class="sr-control"><button type="button" class="btn btn-ghost btn-sm" id="request-notifications">Enable</button></div>
      </div>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Test notification</div><div class="sr-sub">Send one to this browser now.</div></div>
        <div class="sr-control"><button type="button" class="btn btn-ghost btn-sm" id="test-notification">Send test</button></div>
      </div>
    </div>
    <div class="settings-section">
      <h3>Sound &amp; mentions</h3>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Notification sounds</div><div class="sr-sub">A short chime for new messages.</div></div>
        <div class="sr-control"><label class="switch"><input type="checkbox" data-setting-toggle="sounds" ${settings.sounds ? 'checked' : ''}></label></div>
      </div>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Unread badges</div><div class="sr-sub">Show dots and counts in the server rail.</div></div>
        <div class="sr-control"><label class="switch"><input type="checkbox" data-setting-toggle="unreadBadges" ${settings.unreadBadges !== false ? 'checked' : ''}></label></div>
      </div>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Mention everyone highlight</div><div class="sr-sub">Treat @everyone and @here as a mention.</div></div>
        <div class="sr-control"><label class="switch"><input type="checkbox" data-setting-toggle="mentionEveryone" ${settings.mentionEveryone !== false ? 'checked' : ''}></label></div>
      </div>
    </div>
  `;
}

function settingsPerksHtml() {
  const perks = state.server?.perks?.features || [];
  return `
    <h2>Your perks</h2>
    <p>Everything below is active on this account, on every server, at no cost.</p>
    <div class="settings-section">
      <div class="perk-list">
        ${perks.map((perk) => `<div class="perk-item">${icon('check')}<span>${esc(perk)}</span></div>`).join('')}
      </div>
    </div>
    <div class="settings-section">
      <h3>Limits</h3>
      <div class="profile-meta">
        <div class="profile-meta-item"><span>Uploads</span><strong>${formatBytes(state.server?.uploadLimit || 0)} per file</strong></div>
        <div class="profile-meta-item"><span>Servers</span><strong>Unlimited</strong></div>
        <div class="profile-meta-item"><span>Custom emoji</span><strong>200 per server</strong></div>
        <div class="profile-meta-item"><span>Voice</span><strong>Stereo · peer-to-peer</strong></div>
        <div class="profile-meta-item"><span>Screen share</span><strong>1080p60</strong></div>
        <div class="profile-meta-item"><span>Message history</span><strong>Unlimited</strong></div>
      </div>
    </div>
    <div class="settings-section">
      <div class="settings-note">${icon('info', 'icon-sm')} Lyra is self-hosted. "Premium" is not a gate here; it is just the default configuration.</div>
    </div>
  `;
}

function settingsAdvancedHtml() {
  const me = state.me;
  let android = null;
  try {
    if (window.LyraAndroid && typeof window.LyraAndroid.isAndroidClient === 'function' && window.LyraAndroid.isAndroidClient()) {
      android = window.LyraAndroid;
    }
  } catch { /* not the Android client */ }
  return `
    <h2>Advanced</h2>
    <p>Diagnostics, data export, and the keys to your own front door.</p>
    <div class="settings-section">
      <h3>Connection</h3>
      <div class="profile-meta">
        <div class="profile-meta-item"><span>Server</span><strong>${esc(location.host)}</strong></div>
        <div class="profile-meta-item"><span>Realtime</span><strong>${state.connection === 'online' ? 'Connected' : state.connection === 'reconnecting' ? 'Reconnecting' : 'Offline'}</strong></div>
        <div class="profile-meta-item"><span>Version</span><strong>${esc(state.server?.version || '1.0.0')}</strong></div>
        <div class="profile-meta-item"><span>Account ID</span><strong style="font-family:'Cascadia Code',monospace;font-size:10px">${esc(me.id)}</strong></div>
      </div>
    </div>
    ${android ? `
    <div class="settings-section">
      <h3>Android app</h3>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Server address</div><div class="sr-sub">${esc(android.getServerUrl?.() || location.origin)}</div></div>
        <div class="sr-control"><button type="button" class="btn btn-ghost btn-sm" id="android-change-server">Change</button></div>
      </div>
    </div>` : ''}
    <div class="settings-section">
      <h3>Your data</h3>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Export everything</div><div class="sr-sub">Servers, channels, messages, DMs, friends, and settings as JSON.</div></div>
        <div class="sr-control"><button type="button" class="btn btn-ghost btn-sm" id="export-data">${icon('download', 'icon-sm')} Export</button></div>
      </div>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Reset local preferences</div><div class="sr-sub">Clears theme, accent, and density from this browser only.</div></div>
        <div class="sr-control"><button type="button" class="btn btn-ghost btn-sm" id="reset-prefs">Reset</button></div>
      </div>
    </div>
    <div class="settings-section">
      <h3>Keyboard</h3>
      <div class="settings-note" style="line-height:1.9">
        <strong>Ctrl+K</strong> quick switcher · <strong>Ctrl+F</strong> search · <strong>Ctrl+Shift+M</strong> mute · <strong>Ctrl+Shift+D</strong> deafen · <strong>Esc</strong> close panels
      </div>
    </div>
    <div class="settings-section">
      <div class="settings-note">${icon('database', 'icon-sm')} Data lives in <span class="link-copy">Lyra/data/lyra.db</span>. Back it up by copying the folder.</div>
    </div>
  `;
}

function wireSettingsTab(tab, root) {
  if (tab === 'account') {
    const form = root.querySelector('#account-form');
    form?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const values = formValues(form);
      const button = form.querySelector('.btn-primary');
      button.disabled = true;
      try {
        await updateProfile({
          name: values.name,
          username: values.username,
          pronouns: values.pronouns,
          bio: values.bio,
          customStatus: values.customStatus,
          customStatusEmoji: values.customStatusEmoji,
          status: values.status,
        });
        applySettings();
        renderUserBar();
        renderRail();
        renderSidebar();
        renderMembers();
        toast('Account updated.', 'success');
      } catch (error) { toast(error.message, 'error'); }
      button.disabled = false;
    });
    const passwordForm = root.querySelector('#password-form');
    passwordForm?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const values = formValues(passwordForm);
      if (!values.current || !values.next) return;
      const button = passwordForm.querySelector('button[type="submit"]');
      button.disabled = true;
      try {
        await api('/api/me/password', { method: 'POST', body: { current: values.current, next: values.next } });
        passwordForm.reset();
        toast('Password updated.', 'success');
      } catch (error) { toast(error.message, 'error'); }
      button.disabled = false;
    });
    return;
  }

  if (tab === 'profile') {
    const form = root.querySelector('#profile-form');
    bindColorSwatches(root, () => updateProfilePreview(root));
    const syncPreview = () => updateProfilePreview(root);
    form?.querySelectorAll('input[name="name"], input[name="pronouns"], textarea[name="bio"]').forEach((input) => input.addEventListener('input', syncPreview));
    form?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const values = formValues(form);
      const button = form.querySelector('.btn-primary');
      button.disabled = true;
      try {
        await updateProfile({
          name: values.name,
          pronouns: values.pronouns,
          bio: values.bio,
          avatarColor: values.avatarColor,
          bannerColor: values.bannerColor,
        });
        renderUserBar();
        renderRail();
        renderSidebar();
        renderMembers();
        renderSettingsTab('profile');
        toast('Profile saved.', 'success');
      } catch (error) { toast(error.message, 'error'); button.disabled = false; }
    });
    const avatarFile = root.querySelector('#avatar-file');
    root.querySelector('#upload-avatar')?.addEventListener('click', () => avatarFile?.click());
    avatarFile?.addEventListener('change', async () => {
      const file = avatarFile.files?.[0];
      if (!file) return;
      const button = root.querySelector('#upload-avatar');
      button.disabled = true;
      button.textContent = 'Uploading…';
      try {
        const uploaded = await uploadFileWithProgress(file);
        await updateProfile({ avatarFileId: uploaded.id });
        renderUserBar();
        renderRail();
        renderSidebar();
        renderSettingsTab('profile');
        toast('Avatar updated.', 'success');
      } catch (error) { toast(error.message, 'error'); button.disabled = false; button.textContent = 'Change avatar'; }
    });
    root.querySelector('#clear-avatar')?.addEventListener('click', async () => {
      try {
        await updateProfile({ avatarFileId: '' });
        renderUserBar();
        renderRail();
        renderSidebar();
        renderSettingsTab('profile');
        toast('Avatar removed.', 'success');
      } catch (error) { toast(error.message, 'error'); }
    });
    const bannerFile = root.querySelector('#banner-file');
    root.querySelector('#upload-banner')?.addEventListener('click', () => bannerFile?.click());
    bannerFile?.addEventListener('change', async () => {
      const file = bannerFile.files?.[0];
      if (!file) return;
      try {
        const uploaded = await uploadFileWithProgress(file);
        await updateProfile({ bannerFileId: uploaded.id });
        renderSettingsTab('profile');
        toast('Banner updated.', 'success');
      } catch (error) { toast(error.message, 'error'); }
    });
    root.querySelector('#clear-banner')?.addEventListener('click', async () => {
      try {
        await updateProfile({ bannerFileId: '' });
        renderSettingsTab('profile');
        toast('Banner removed.', 'success');
      } catch (error) { toast(error.message, 'error'); }
    });
    return;
  }

  if (tab === 'appearance') {
    root.querySelectorAll('[data-theme-choice]').forEach((button) => {
      button.addEventListener('click', () => {
        state.settings.theme = button.dataset.themeChoice;
        applySettings();
        root.querySelectorAll('[data-theme-choice]').forEach((candidate) => candidate.classList.toggle('active', candidate === button));
        saveSettings({ theme: button.dataset.themeChoice }).catch(() => {});
      });
    });
    root.querySelectorAll('[data-accent]').forEach((button) => {
      button.addEventListener('click', () => {
        state.settings.accent = button.dataset.accent;
        applySettings();
        root.querySelectorAll('[data-accent]').forEach((candidate) => candidate.classList.toggle('active', candidate === button));
        saveSettings({ accent: button.dataset.accent }).catch(() => {});
      });
    });
    root.querySelector('#accent-custom')?.addEventListener('input', (event) => {
      state.settings.accent = event.target.value;
      applySettings();
      saveSettings({ accent: event.target.value }).catch(() => {});
    });
    root.querySelectorAll('[data-setting-segment]').forEach((segment) => {
      segment.querySelectorAll('button').forEach((button) => {
        button.addEventListener('click', () => {
          const key = segment.dataset.settingSegment;
          segment.querySelectorAll('button').forEach((candidate) => candidate.classList.toggle('active', candidate === button));
          state.settings[key] = button.dataset.value;
          applySettings();
          if (key === 'density' && typeof renderSidebar === 'function') renderSidebar();
          saveSettings({ [key]: button.dataset.value }).catch(() => {});
        });
      });
    });
    bindSettingsToggles(root);
    return;
  }

  if (tab === 'voice') {
    bindSettingsToggles(root);
    const inputSelect = root.querySelector('#input-device');
    const outputSelect = root.querySelector('#output-device');
    const enumerate = async () => {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const inputs = devices.filter((device) => device.kind === 'audioinput');
        const outputs = devices.filter((device) => device.kind === 'audiooutput');
        if (inputSelect) inputSelect.innerHTML = '<option value="">System default</option>' + inputs.map((device, index) => `<option value="${esc(device.deviceId)}">${esc(device.label || `Microphone ${index + 1}`)}</option>`).join('');
        if (outputSelect) outputSelect.innerHTML = '<option value="">System default</option>' + outputs.map((device, index) => `<option value="${esc(device.deviceId)}">${esc(device.label || `Speaker ${index + 1}`)}</option>`).join('');
        if (inputSelect && state.settings.inputDeviceId) inputSelect.value = state.settings.inputDeviceId;
        if (outputSelect && state.settings.outputDeviceId) outputSelect.value = state.settings.outputDeviceId;
      } catch { /* devices unavailable */ }
    };
    enumerate();
    inputSelect?.addEventListener('change', () => saveSettings({ inputDeviceId: inputSelect.value }).catch(() => {}));
    outputSelect?.addEventListener('change', () => saveSettings({ outputDeviceId: outputSelect.value }).catch(() => {}));
    root.querySelector('#screen-quality')?.addEventListener('change', (event) => saveSettings({ screenQuality: Number(event.target.value) }).catch(() => {}));
    root.querySelector('#input-sensitivity')?.addEventListener('change', (event) => saveSettings({ inputSensitivity: Number(event.target.value) }).catch(() => {}));
    root.querySelector('#mic-test')?.addEventListener('click', async (event) => {
      const button = event.currentTarget;
      if (state.ui.micTestStream) {
        stopMicTest();
        button.textContent = 'Test';
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: await micConstraints() });
        state.ui.micTestStream = stream;
        button.textContent = 'Stop';
        const audioContext = new (window.AudioContext || window.webkitAudioContext)();
        state.ui.micTestContext = audioContext;
        const source = audioContext.createMediaStreamSource(stream);
        const analyser = audioContext.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const meter = root.querySelector('#mic-meter-fill');
        const tick = () => {
          if (!state.ui.micTestStream) return;
          analyser.getByteFrequencyData(data);
          const average = data.reduce((sum, value) => sum + value, 0) / data.length;
          if (meter) meter.style.width = `${clamp(average * 2.2, 0, 100)}%`;
          state.ui.micTestFrame = requestAnimationFrame(tick);
        };
        tick();
        enumerate();
      } catch (error) {
        toast('Microphone access was blocked.', 'error');
      }
    });
    return;
  }

  if (tab === 'notifications') {
    bindSettingsToggles(root);
    root.querySelector('#request-notifications')?.addEventListener('click', async () => {
      const result = await requestNotificationPermission();
      const label = root.querySelector('#notification-permission');
      if (label) label.textContent = result;
    });
    root.querySelector('#test-notification')?.addEventListener('click', async () => {
      const permission = await requestNotificationPermission();
      if (permission !== 'granted') return;
      new Notification('Lyra', { body: 'This is what a mention looks like.', icon: '/logo.svg', tag: 'lyra-test' });
    });
    return;
  }

  if (tab === 'advanced') {
    root.querySelector('#android-change-server')?.addEventListener('click', () => {
      try {
        window.LyraAndroid.changeServer();
      } catch {
        toast('Could not open the Android server settings.', 'error');
      }
    });
    root.querySelector('#export-data')?.addEventListener('click', () => {
      downloadUrl('/api/export', `lyra-export-${new Date().toISOString().slice(0, 10)}.json`);
      toast('Export started.', 'success');
    });
    root.querySelector('#reset-prefs')?.addEventListener('click', () => {
      try { localStorage.removeItem('lyra.prefs'); } catch { /* ignore */ }
      state.settings = { ...DEFAULT_SETTINGS, ...(state.settings.theme ? {} : {}) };
      state.settings.theme = 'midnight';
      state.settings.accent = '#7c5cff';
      state.settings.density = 'cozy';
      state.settings.fontScale = 'm';
      applySettings();
      saveSettings({ theme: 'midnight', accent: '#7c5cff', density: 'cozy', fontScale: 'm' }).catch(() => {});
      toast('Local preferences reset.', 'success');
      renderSettingsTab('advanced');
    });
  }
}

function bindSettingsToggles(root) {
  root.querySelectorAll('[data-setting-toggle]').forEach((input) => {
    input.addEventListener('change', () => {
      const key = input.dataset.settingToggle;
      state.settings[key] = input.checked;
      applySettings();
      if (key === 'showMembers') renderMembers();
      if (key === 'reduceMotion') document.documentElement.classList.toggle('reduce-motion', input.checked);
      saveSettings({ [key]: input.checked }).catch(() => {});
    });
  });
}

function updateProfilePreview(root) {
  const name = root.querySelector('input[name="name"]')?.value || state.me.name;
  const pronouns = root.querySelector('input[name="pronouns"]')?.value || '';
  const bio = root.querySelector('textarea[name="bio"]')?.value || 'No bio yet.';
  const nameElement = root.querySelector('#profile-preview-name');
  const handleElement = root.querySelector('#profile-preview-handle');
  const bioElement = root.querySelector('#profile-preview-bio');
  if (nameElement) nameElement.textContent = name;
  if (handleElement) handleElement.textContent = `@${state.me.username}${pronouns ? ` · ${pronouns}` : ''}`;
  if (bioElement) bioElement.textContent = bio || 'No bio yet.';
}

function stopMicTest() {
  if (state.ui.micTestFrame) cancelAnimationFrame(state.ui.micTestFrame);
  state.ui.micTestFrame = null;
  if (state.ui.micTestStream) {
    state.ui.micTestStream.getTracks().forEach((track) => track.stop());
    state.ui.micTestStream = null;
  }
  if (state.ui.micTestContext) {
    state.ui.micTestContext.close().catch(() => {});
    state.ui.micTestContext = null;
  }
  const meter = $('#mic-meter-fill');
  if (meter) meter.style.width = '0%';
}

async function micConstraints() {
  const constraints = {
    echoCancellation: state.settings.echoCancellation !== false,
    noiseSuppression: state.settings.noiseSuppression !== false,
    autoGainControl: state.settings.autoGain !== false,
  };
  if (state.settings.inputDeviceId) constraints.deviceId = { exact: state.settings.inputDeviceId };
  return constraints;
}

/* ============================ server settings ============================ */

const SERVER_SETTINGS_TABS = [
  { id: 'overview', label: 'Overview', iconName: 'settings' },
  { id: 'roles', label: 'Roles', iconName: 'shield' },
  { id: 'emoji', label: 'Emoji', iconName: 'smile' },
  { id: 'invites', label: 'Invites', iconName: 'link' },
  { id: 'members', label: 'Members', iconName: 'users' },
  { id: 'danger', label: 'Danger zone', iconName: 'trash' },
];

function openServerSettings(guildId = state.route.guildId, initialTab = 'overview') {
  const guild = findGuild(guildId);
  if (!guild) return;
  if (!guild.isAdmin) {
    toast('You do not have permission to manage this server.', 'warn');
    return;
  }
  const tab = SERVER_SETTINGS_TABS.some((entry) => entry.id === initialTab) ? initialTab : 'overview';
  openModal(`
    <div class="settings-wrap server-settings">
      <nav class="settings-nav" id="server-settings-nav">
        <div class="sn-section" style="display:flex;align-items:center;gap:7px;margin-top:2px">
          ${guildAvatarHtml(guild, 'xs')}
          <span style="flex:1;color:var(--text);font-size:11px;letter-spacing:0;text-transform:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(guild.name)}</span>
          <button type="button" class="icon-btn" data-action="close-modal" style="width:24px;height:24px" title="Close settings">${icon('close', 'icon-sm')}</button>
        </div>
        <div class="sn-section" style="margin-top:12px">Server settings</div>
        ${SERVER_SETTINGS_TABS.map((entry) => `
          <button type="button" class="settings-tab ${entry.id === tab ? 'active' : ''}" data-server-settings-tab="${entry.id}">
            ${icon(entry.iconName)}<span>${esc(entry.label)}</span>
          </button>
        `).join('')}
      </nav>
      <div class="settings-content" id="server-settings-content"></div>
    </div>
  `, {
    className: 'settings-modal',
    onMount: (modal) => {
      modal.querySelector('#server-settings-nav').addEventListener('click', (event) => {
        const button = event.target.closest('[data-server-settings-tab]');
        if (button) renderServerSettingsTab(guild.id, button.dataset.serverSettingsTab);
      });
      renderServerSettingsTab(guild.id, tab);
    },
  });
}

function renderServerSettingsTab(guildId, tab) {
  const guild = findGuild(guildId);
  const content = $('#server-settings-content');
  if (!guild || !content) return;
  $$('#server-settings-nav [data-server-settings-tab]').forEach((button) => button.classList.toggle('active', button.dataset.serverSettingsTab === tab));
  if (tab === 'roles') content.innerHTML = serverRolesHtml(guild);
  else if (tab === 'emoji') content.innerHTML = serverEmojiHtml(guild);
  else if (tab === 'invites') content.innerHTML = serverInvitesHtml(guild);
  else if (tab === 'members') content.innerHTML = serverMembersHtml(guild);
  else if (tab === 'danger') content.innerHTML = serverDangerHtml(guild);
  else content.innerHTML = serverOverviewHtml(guild);
  content.scrollTop = 0;
  wireServerSettingsTab(guild, tab, content);
}

function serverOverviewHtml(guild) {
  const banner = guild.bannerFileId
    ? `<img src="/api/files/${encodeURIComponent(guild.bannerFileId)}" alt="">`
    : '';
  return `
    <h2>Overview</h2>
    <p>How ${esc(guild.name)} looks and what it says about itself.</p>
    <form id="server-overview-form" class="auth-form">
      <div class="server-banner-editor">
        ${banner}
        <div class="sbe-actions">
          <button type="button" class="btn btn-ghost btn-sm" id="upload-server-banner">${icon('image', 'icon-sm')} Banner</button>
          ${guild.bannerFileId ? '<button type="button" class="btn btn-ghost btn-sm" id="clear-server-banner">Remove</button>' : ''}
          <input type="file" id="server-banner-file" accept="image/*" class="hidden">
        </div>
      </div>
      <div class="guild-icon-editor">
        ${guildAvatarHtml(guild, 'lg')}
        <div>
          <div class="settings-actions">
            <button type="button" class="btn btn-ghost btn-sm" id="upload-server-icon">${icon('image', 'icon-sm')} Change icon</button>
            ${guild.iconFileId ? '<button type="button" class="btn btn-ghost btn-sm" id="clear-server-icon">Remove</button>' : ''}
          </div>
          <input type="file" id="server-icon-file" accept="image/*" class="hidden">
          <div class="field-hint">Square images work best. Any size, no boost required.</div>
        </div>
      </div>
      ${formField('Server name', 'name', { value: guild.name, maxLength: 64, required: true })}
      ${textareaField('Description', 'description', { value: guild.description || '', maxLength: 300, rows: 3, placeholder: 'What is this place for?' })}
      <div class="field"><span>Icon color</span>${colorSwatches(guild.iconColor || 'violet', 'iconColor')}</div>
      ${formField('Vanity URL', 'vanity', { value: guild.vanity || '', maxLength: 24, placeholder: 'aurora', hint: 'Optional. 3–24 lowercase letters, numbers, or hyphens. Unlocks lyra.local/?invite=your-vanity.' })}
      <div class="settings-actions" style="margin-top:16px">
        <button type="submit" class="btn btn-primary">Save changes</button>
      </div>
    </form>
    <div class="modal-divider"></div>
    <div class="profile-meta" style="margin-top:0">
      <div class="profile-meta-item"><span>Members</span><strong>${guild.memberCount}</strong></div>
      <div class="profile-meta-item"><span>Online</span><strong>${guild.onlineCount}</strong></div>
      <div class="profile-meta-item"><span>Created</span><strong>${new Date(guild.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}</strong></div>
      <div class="profile-meta-item"><span>Server ID</span><strong style="font-family:'Cascadia Code',monospace;font-size:10px">${esc(guild.id)}</strong></div>
    </div>
  `;
}

function serverRolesHtml(guild) {
  const roles = [...guild.roles].sort((a, b) => Number(b.position) - Number(a.position));
  return `
    <h2>Roles</h2>
    <p>Colors, hoisting, and admin access. Create as many as you like.</p>
    <div class="settings-actions" style="margin-bottom:12px">
      <button type="button" class="btn btn-primary btn-sm" id="create-role">${icon('plus', 'icon-sm')} Create role</button>
    </div>
    <div class="role-list">
      ${roles.map((role) => `
        <div class="role-row">
          <span class="role-color" style="background:${esc(role.color)}"></span>
          <span class="rr-name" style="color:${esc(role.color === '#9aa7bd' ? '' : role.color)}">${esc(role.name)}</span>
          <span class="rr-tags">
            ${role.hoist ? '<span class="tag">HOISTED</span>' : ''}
            ${role.admin ? '<span class="tag owner">ADMIN</span>' : ''}
          </span>
          <button type="button" class="icon-btn" data-edit-role="${esc(role.id)}" title="Edit role">${icon('edit')}</button>
        </div>
      `).join('')}
    </div>
    <div class="settings-note" style="margin-top:12px">${icon('info', 'icon-sm')} Roles with admin can manage channels, roles, emoji, invites, and members. The owner always has every permission.</div>
  `;
}

function serverEmojiHtml(guild) {
  const emojis = guild.emojis || [];
  return `
    <h2>Emoji</h2>
    <p>Up to 200 custom emoji per server. Every member can use them in chat and reactions.</p>
    <div class="emoji-grid" style="margin-bottom:16px">
      ${emojis.map((emoji) => `
        <div class="emoji-card">
          <img src="${esc(emoji.url)}" alt=":${esc(emoji.name)}:">
          <div class="ec-name">:${esc(emoji.name)}:</div>
          <button type="button" class="ec-del" data-delete-emoji="${esc(emoji.id)}" title="Delete emoji">${icon('trash', 'icon-sm')}</button>
        </div>
      `).join('')}
      ${emojis.length ? '' : '<div class="settings-note" style="grid-column:1/-1">No custom emoji yet. Add the first one below.</div>'}
    </div>
    <form id="emoji-form" class="invite-card">
      <label>Add an emoji</label>
      <div class="row" style="gap:8px;margin-top:7px;flex-wrap:wrap">
        <div style="width:170px">${formField('Name', 'name', { placeholder: 'aurora_glow', maxLength: 32, required: true })}</div>
        <div class="grow" style="min-width:180px">
          <label class="field"><span>Image</span><input type="file" name="file" accept="image/*" required></label>
        </div>
        <button type="submit" class="btn btn-primary" style="align-self:flex-start;margin-top:22px">Upload emoji</button>
      </div>
      <div class="field-hint" style="margin-top:4px">2–32 lowercase letters, numbers, or underscores. PNG, JPG, GIF, or SVG.</div>
    </form>
  `;
}

function serverInvitesHtml(guild) {
  const link = `${location.origin}/?invite=${encodeURIComponent(guild.inviteCode)}`;
  const vanityLink = guild.vanity ? `${location.origin}/?invite=${encodeURIComponent(guild.vanity)}` : '';
  return `
    <h2>Invites</h2>
    <p>One permanent invite per server. No expiry, no member cap, no boosts.</p>
    <div class="invite-card">
      <label>Permanent invite link</label>
      <div class="invite-link-row">
        <input readonly value="${esc(link)}" id="server-invite-link">
        <button type="button" class="btn btn-primary btn-sm" id="copy-server-invite">Copy</button>
      </div>
      <div class="row" style="gap:6px;margin-top:10px;flex-wrap:wrap">
        <span class="tag">CODE ${esc(guild.inviteCode)}</span>
        ${guild.vanity ? `<span class="tag">VANITY ${esc(guild.vanity)}</span>` : ''}
      </div>
      ${vanityLink ? `<div class="field-hint" style="margin-top:7px">Vanity link: ${esc(vanityLink)}</div>` : ''}
    </div>
    <div class="settings-section">
      <h3>Manage</h3>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Reset invite code</div><div class="sr-sub">Invalidates the current link immediately.</div></div>
        <div class="sr-control"><button type="button" class="btn btn-ghost btn-sm" id="reset-server-invite">${icon('refresh', 'icon-sm')} Reset</button></div>
      </div>
      <div class="setting-row">
        <div class="sr-body"><div class="sr-title">Vanity URL</div><div class="sr-sub">Set one in Overview. It works alongside the code.</div></div>
        <div class="sr-control"><button type="button" class="btn btn-ghost btn-sm" data-go-server-tab="overview">Edit</button></div>
      </div>
    </div>
    <div class="settings-section">
      <h3>Invite preview</h3>
      <div class="invite-card">
        <div class="row" style="gap:12px">
          ${guildAvatarHtml(guild, 'lg')}
          <div class="grow">
            <div style="font-size:15px;font-weight:800">${esc(guild.name)}</div>
            <div class="muted" style="font-size:11.5px;margin-top:2px">${guild.memberCount} members · ${guild.onlineCount} online</div>
          </div>
        </div>
        ${guild.description ? `<p class="muted" style="font-size:11.5px;line-height:1.5;margin-top:10px">${esc(guild.description)}</p>` : ''}
      </div>
    </div>
  `;
}

function serverMembersHtml(guild) {
  const members = [...guild.members].sort((a, b) => (b.user.online ? 1 : 0) - (a.user.online ? 1 : 0) || a.user.name.localeCompare(b.user.name));
  return `
    <h2>Members</h2>
    <p>${guild.memberCount} people call this server home. ${guild.onlineCount} are online right now.</p>
    <div class="role-list">
      ${members.map((member) => `
        <div class="role-row">
          ${avatarHtml(member.user, 'sm', { status: true })}
          <div style="flex:1;min-width:0">
            <div class="rr-name" style="display:flex;align-items:center;gap:5px">${esc(member.user.name)} ${member.user.id === guild.ownerId ? `<span class="tag owner">${icon('crown', 'icon-sm')}</span>` : ''} ${member.user.isBot ? '<span class="tag bot">BOT</span>' : ''}</div>
            <div class="muted" style="font-size:10.5px;margin-top:1px">${member.roles.length ? member.roles.map((role) => `<span style="color:${esc(role.color)}">${esc(role.name)}</span>`).join(' · ') : 'No roles'}</div>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-manage-member="${esc(member.user.id)}">Manage</button>
        </div>
      `).join('')}
    </div>
  `;
}

function serverDangerHtml(guild) {
  return `
    <h2>Danger zone</h2>
    <p>These actions are immediate and cannot be undone. There is no undo button hiding in a menu.</p>
    ${guild.isOwner ? `
      <div class="server-delete-zone">
        <h3>Delete this server</h3>
        <p>Every channel, message, role, emoji, and invite disappears for every member. This cannot be reversed.</p>
        <div class="settings-actions" style="margin-top:10px">
          <button type="button" class="btn btn-danger btn-sm" id="delete-server">Delete ${esc(guild.name)}</button>
        </div>
      </div>
    ` : `
      <div class="server-delete-zone">
        <h3>Leave this server</h3>
        <p>You will lose access until someone invites you back.</p>
        <div class="settings-actions" style="margin-top:10px">
          <button type="button" class="btn btn-danger btn-sm" id="leave-server">Leave ${esc(guild.name)}</button>
        </div>
      </div>
    `}
    <div class="settings-section">
      <h3>Transfer ownership</h3>
      <p class="muted" style="font-size:11.5px;line-height:1.5">Lyra keeps ownership simple: the person who created the server owns it. To transfer a server, create a new one and invite the right people.</p>
    </div>
  `;
}

function wireServerSettingsTab(guild, tab, root) {
  if (tab === 'overview') {
    const form = root.querySelector('#server-overview-form');
    bindColorSwatches(root);
    form?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const values = formValues(form);
      const button = form.querySelector('.btn-primary');
      button.disabled = true;
      try {
        const result = await api(`/api/guilds/${encodeURIComponent(guild.id)}`, { method: 'PATCH', body: {
          name: values.name,
          description: values.description,
          iconColor: values.iconColor,
          vanity: values.vanity,
        } });
        if (result?.guild) ingestGuild(result.guild);
        renderRail();
        renderSidebar();
        renderChatHeader();
        toast('Server updated.', 'success');
      } catch (error) { toast(error.message, 'error'); }
      button.disabled = false;
    });
    wireGuildImageUploads(guild, root);
    return;
  }

  if (tab === 'roles') {
    root.querySelector('#create-role')?.addEventListener('click', () => openRoleEditor(guild.id, null));
    root.querySelectorAll('[data-edit-role]').forEach((button) => button.addEventListener('click', () => openRoleEditor(guild.id, button.dataset.editRole)));
    return;
  }

  if (tab === 'emoji') {
    root.querySelectorAll('[data-delete-emoji]').forEach((button) => {
      button.addEventListener('click', async () => {
        const emoji = (findGuild(guild.id)?.emojis || []).find((entry) => entry.id === button.dataset.deleteEmoji);
        const ok = await confirmDialog({ title: 'Delete emoji', message: `Delete <strong>:${esc(emoji?.name || 'emoji')}:</strong>? Existing messages will lose the image.`, confirmLabel: 'Delete', danger: true });
        if (!ok) return;
        try {
          const result = await api(`/api/emojis/${encodeURIComponent(button.dataset.deleteEmoji)}`, { method: 'DELETE' });
          const target = findGuild(guild.id);
          if (target) target.emojis = result.emojis || [];
          rebuildIndexes();
          renderServerSettingsTab(guild.id, 'emoji');
          toast('Emoji deleted.', 'success');
        } catch (error) { toast(error.message, 'error'); }
      });
    });
    const form = root.querySelector('#emoji-form');
    form?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const file = form.querySelector('input[name="file"]')?.files?.[0];
      const name = form.querySelector('input[name="name"]')?.value.trim().toLowerCase();
      if (!file || !name) return;
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      button.textContent = 'Uploading…';
      try {
        const uploaded = await uploadFileWithProgress(file);
        const result = await api(`/api/guilds/${encodeURIComponent(guild.id)}/emojis`, { method: 'POST', body: { name, fileId: uploaded.id } });
        const target = findGuild(guild.id);
        if (target) target.emojis = result.emojis || [];
        rebuildIndexes();
        renderServerSettingsTab(guild.id, 'emoji');
        toast(`:${name}: added.`, 'success');
      } catch (error) { toast(error.message, 'error'); button.disabled = false; button.textContent = 'Upload emoji'; }
    });
    return;
  }

  if (tab === 'invites') {
    const link = `${location.origin}/?invite=${encodeURIComponent(guild.inviteCode)}`;
    root.querySelector('#copy-server-invite')?.addEventListener('click', () => copyText(link, 'Invite link copied.'));
    root.querySelector('#server-invite-link')?.addEventListener('focus', (event) => event.currentTarget.select());
    root.querySelector('#reset-server-invite')?.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Reset invite code', message: 'The current link will stop working immediately. Anyone with it will need the new one.', confirmLabel: 'Reset code', danger: true });
      if (!ok) return;
      try {
        const result = await api(`/api/guilds/${encodeURIComponent(guild.id)}/invites`, { method: 'POST', body: { rotate: true } });
        if (result?.guild) ingestGuild(result.guild);
        renderServerSettingsTab(guild.id, 'invites');
        toast('Invite code reset.', 'success');
      } catch (error) { toast(error.message, 'error'); }
    });
    root.querySelectorAll('[data-go-server-tab]').forEach((button) => {
      button.addEventListener('click', () => renderServerSettingsTab(guild.id, button.dataset.goServerTab));
    });
    return;
  }

  if (tab === 'members') {
    root.querySelectorAll('[data-manage-member]').forEach((button) => {
      button.addEventListener('click', () => openMemberEditor(guild.id, button.dataset.manageMember));
    });
    return;
  }

  if (tab === 'danger') {
    root.querySelector('#delete-server')?.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: `Delete ${guild.name}?`, message: 'This permanently deletes every channel, message, role, emoji, and invite. There is no recovery.', confirmLabel: 'Delete server', danger: true });
      if (!ok) return;
      try {
        await api(`/api/guilds/${encodeURIComponent(guild.id)}`, { method: 'DELETE' });
        closeModal();
        state.guilds = state.guilds.filter((candidate) => candidate.id !== guild.id);
        rebuildIndexes();
        goHome('friends');
        toast('Server deleted.', 'success');
      } catch (error) { toast(error.message, 'error'); }
    });
    root.querySelector('#leave-server')?.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: `Leave ${guild.name}?`, message: 'You will lose access until someone invites you back.', confirmLabel: 'Leave server', danger: true });
      if (!ok) return;
      try {
        await api(`/api/guilds/${encodeURIComponent(guild.id)}/leave`, { method: 'POST', body: {} });
        closeModal();
        state.guilds = state.guilds.filter((candidate) => candidate.id !== guild.id);
        rebuildIndexes();
        goHome('friends');
        toast('You left the server.', 'success');
      } catch (error) { toast(error.message, 'error'); }
    });
  }
}

function wireGuildImageUploads(guild, root) {
  const iconInput = root.querySelector('#server-icon-file');
  root.querySelector('#upload-server-icon')?.addEventListener('click', () => iconInput?.click());
  iconInput?.addEventListener('change', async () => {
    const file = iconInput.files?.[0];
    if (!file) return;
    try {
      const uploaded = await uploadFileWithProgress(file);
      const result = await api(`/api/guilds/${encodeURIComponent(guild.id)}`, { method: 'PATCH', body: { iconFileId: uploaded.id } });
      if (result?.guild) ingestGuild(result.guild);
      renderRail();
      renderSidebar();
      renderServerSettingsTab(guild.id, 'overview');
      toast('Server icon updated.', 'success');
    } catch (error) { toast(error.message, 'error'); }
  });
  root.querySelector('#clear-server-icon')?.addEventListener('click', async () => {
    try {
      const result = await api(`/api/guilds/${encodeURIComponent(guild.id)}`, { method: 'PATCH', body: { iconFileId: '' } });
      if (result?.guild) ingestGuild(result.guild);
      renderRail();
      renderSidebar();
      renderServerSettingsTab(guild.id, 'overview');
      toast('Server icon removed.', 'success');
    } catch (error) { toast(error.message, 'error'); }
  });
  const bannerInput = root.querySelector('#server-banner-file');
  root.querySelector('#upload-server-banner')?.addEventListener('click', () => bannerInput?.click());
  bannerInput?.addEventListener('change', async () => {
    const file = bannerInput.files?.[0];
    if (!file) return;
    try {
      const uploaded = await uploadFileWithProgress(file);
      const result = await api(`/api/guilds/${encodeURIComponent(guild.id)}`, { method: 'PATCH', body: { bannerFileId: uploaded.id } });
      if (result?.guild) ingestGuild(result.guild);
      renderServerSettingsTab(guild.id, 'overview');
      toast('Server banner updated.', 'success');
    } catch (error) { toast(error.message, 'error'); }
  });
  root.querySelector('#clear-server-banner')?.addEventListener('click', async () => {
    try {
      const result = await api(`/api/guilds/${encodeURIComponent(guild.id)}`, { method: 'PATCH', body: { bannerFileId: '' } });
      if (result?.guild) ingestGuild(result.guild);
      renderServerSettingsTab(guild.id, 'overview');
      toast('Server banner removed.', 'success');
    } catch (error) { toast(error.message, 'error'); }
  });
}

/* ============================== roles editor ============================= */

function openRoleEditor(guildId, roleId = null) {
  const guild = findGuild(guildId);
  if (!guild) return;
  const role = roleId ? guild.roles.find((candidate) => candidate.id === roleId) : null;
  const isOwnerRole = role && role.name === 'Owner';
  openModal(modalShell({
    title: role ? `Edit role — ${role.name}` : 'Create a role',
    subtitle: 'Roles control color, hoisting, and who can manage the server.',
    body: `
      <form id="role-form" class="auth-form">
        ${formField('Role name', 'name', { value: role?.name || '', maxLength: 32, required: true, placeholder: 'Moderator' })}
        <div class="field"><span>Role color</span>
          <div class="row" style="gap:9px">
            <input type="color" name="color" value="${esc(role?.color || '#7c5cff')}" style="width:48px;height:36px;padding:2px;border-radius:8px;background:var(--input);border:1px solid var(--line)">
            <span class="field-hint grow" style="margin:0">Pick any color. It appears on names and role pills.</span>
          </div>
        </div>
        <label class="switch"><input type="checkbox" name="hoist" ${role?.hoist ? 'checked' : ''}> Display role members separately in the member list</label>
        <label class="switch"><input type="checkbox" name="admin" ${role?.admin ? 'checked' : ''}> Allow this role to manage the server</label>
        ${role ? `<label class="field"><span>Position</span><input type="number" name="position" min="0" max="100" value="${Number(role.position)}"><span class="field-hint">Higher positions sort above lower ones.</span></label>` : ''}
        ${isOwnerRole ? '<div class="settings-note">The Owner role is tied to server ownership. Its name and permissions cannot be stripped.</div>' : ''}
      </form>
    `,
    footer: `
      ${role && !isOwnerRole ? '<button type="button" class="btn btn-danger btn-sm left" id="delete-role">Delete role</button>' : ''}
      <button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button>
      <button type="submit" form="role-form" class="btn btn-primary">${role ? 'Save role' : 'Create role'}</button>
    `,
  }), {
    onMount: (modal) => {
      modal.querySelector('#role-form')?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const values = formValues(event.currentTarget);
        const payload = { name: values.name, color: values.color, hoist: values.hoist === 'on', admin: role?.name === 'Owner' ? true : values.admin === 'on' };
        if (values.position !== undefined) payload.position = Number(values.position);
        const button = modal.querySelector('.modal-foot .btn-primary');
        button.disabled = true;
        try {
          const result = role
            ? await api(`/api/roles/${encodeURIComponent(role.id)}`, { method: 'PATCH', body: payload })
            : await api(`/api/guilds/${encodeURIComponent(guild.id)}/roles`, { method: 'POST', body: payload });
          if (result?.guild) ingestGuild(result.guild);
          renderSidebar();
          renderMembers();
          renderChatHeader();
          openServerSettings(guild.id, 'roles');
          toast(role ? 'Role updated.' : 'Role created.', 'success');
        } catch (error) { toast(error.message, 'error'); button.disabled = false; }
      });
      modal.querySelector('#delete-role')?.addEventListener('click', async () => {
        const ok = await confirmDialog({ title: `Delete ${role.name}?`, message: 'Members keep their other roles. Anyone with only this role falls back to no role.', confirmLabel: 'Delete role', danger: true });
        if (!ok) return;
        try {
          const result = await api(`/api/roles/${encodeURIComponent(role.id)}`, { method: 'DELETE' });
          if (result?.guild) ingestGuild(result.guild);
          renderMembers();
          openServerSettings(guild.id, 'roles');
          toast('Role deleted.', 'success');
        } catch (error) { toast(error.message, 'error'); }
      });
    },
  });
}

function openMemberEditor(guildId, userId) {
  const guild = findGuild(guildId);
  const member = guild ? findGuildMember(guild, userId) : null;
  if (!guild || !member) return;
  const isOwner = member.user.id === guild.ownerId;
  const roleIds = new Set(member.roles.map((role) => role.id));
  const assignable = [...guild.roles].sort((a, b) => Number(b.position) - Number(a.position));
  openModal(modalShell({
    title: `Manage ${member.user.name}`,
    subtitle: `@${member.user.username} · joined ${relativeTime(member.joinedAt)}`,
    body: `
      <form id="member-form" class="auth-form">
        <div class="row" style="gap:12px;margin-bottom:4px">
          ${avatarHtml(member.user, 'lg', { status: true })}
          <div class="grow">
            <div style="font-size:15px;font-weight:750">${esc(member.user.name)}</div>
            <div class="muted" style="font-size:11.5px">@${esc(member.user.username)}${isOwner ? ' · Server owner' : ''}</div>
          </div>
        </div>
        ${formField('Nickname', 'nickname', { value: member.nickname || '', maxLength: 32, placeholder: 'Optional server nickname' })}
        <div class="field">
          <span>Roles</span>
          <div class="member-editor">
            ${assignable.map((role) => `
              <label class="role-check">
                <input type="checkbox" name="roleIds" value="${esc(role.id)}" ${roleIds.has(role.id) ? 'checked' : ''} ${isOwner ? 'disabled' : ''}>
                <span class="rc-dot" style="background:${esc(role.color)}"></span>
                <span class="rc-name">${esc(role.name)}</span>
                ${role.admin ? '<span class="rc-admin">Admin</span>' : ''}
              </label>
            `).join('')}
          </div>
          ${isOwner ? '<span class="field-hint">The owner role cannot be changed here.</span>' : ''}
        </div>
      </form>
    `,
    footer: `
      ${!isOwner ? '<button type="button" class="btn btn-danger btn-sm left" id="kick-member">Kick from server</button>' : ''}
      <button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button>
      <button type="submit" form="member-form" class="btn btn-primary">Save changes</button>
    `,
  }), {
    onClose: () => {
      const settingsContent = $('#server-settings-content');
      if (settingsContent && state.ui.modalOpen === false) { /* closed to app */ }
    },
    onMount: (modal) => {
      modal.querySelector('#member-form')?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const nickname = form.querySelector('input[name="nickname"]')?.value || '';
        const ids = isOwner ? null : [...form.querySelectorAll('input[name="roleIds"]:checked')].map((input) => input.value);
        const button = modal.querySelector('.modal-foot .btn-primary');
        button.disabled = true;
        try {
          const body = { nickname };
          if (ids) body.roleIds = ids;
          const result = await api(`/api/guilds/${encodeURIComponent(guild.id)}/members/${encodeURIComponent(userId)}`, { method: 'PATCH', body });
          if (result?.guild) ingestGuild(result.guild);
          renderMembers();
          renderSidebar();
          openServerSettings(guild.id, 'members');
          toast('Member updated.', 'success');
        } catch (error) { toast(error.message, 'error'); button.disabled = false; }
      });
      modal.querySelector('#kick-member')?.addEventListener('click', async () => {
        const ok = await confirmDialog({ title: `Kick ${member.user.name}?`, message: 'They can rejoin with a valid invite. Their messages stay.', confirmLabel: 'Kick', danger: true });
        if (!ok) return;
        try {
          await api(`/api/guilds/${encodeURIComponent(guild.id)}/members/${encodeURIComponent(userId)}`, { method: 'DELETE' });
          const target = findGuild(guild.id);
          if (target) target.members = target.members.filter((candidate) => candidate.user.id !== userId);
          renderMembers();
          openServerSettings(guild.id, 'members');
          toast('Member kicked.', 'success');
        } catch (error) { toast(error.message, 'error'); }
      });
    },
  });
}

/* ============================= channel setup ============================= */

function openCreateChannel(categoryId = '', guildId = state.route.guildId) {
  const guild = findGuild(guildId);
  if (!guild || !guild.isAdmin) {
    toast('You cannot create channels here.', 'warn');
    return;
  }
  openModal(modalShell({
    title: 'Create a channel',
    subtitle: 'Text, voice, or announcements. Unlimited channels, no boost tiers.',
    body: `
      <form id="create-channel-form" class="auth-form">
        ${formField('Channel name', 'name', { placeholder: 'ideas', maxLength: 32, required: true, hint: 'Text channels become lowercase with hyphens. Voice channels keep spaces.' })}
        <div class="field">
          <span>Type</span>
          <div class="segmented" id="channel-type-picker">
            <button type="button" data-channel-type="text" class="active">${icon('hash', 'icon-sm')} Text</button>
            <button type="button" data-channel-type="voice">${icon('volume', 'icon-sm')} Voice</button>
            <button type="button" data-channel-type="announcement">${icon('megaphone', 'icon-sm')} Announcement</button>
          </div>
          <input type="hidden" name="type" value="text">
        </div>
        ${selectField('Category', 'categoryId', [{ id: '', label: 'No category' }, ...guild.categories.map((cat) => ({ id: cat.id, label: cat.name }))], categoryId || '')}
        ${formField('Topic', 'topic', { placeholder: 'What is this channel for?', maxLength: 200 })}
        <label class="switch"><input type="checkbox" name="private" disabled> Private channel <span class="tag">always free</span></label>
      </form>
    `,
    footer: `
      <button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button>
      <button type="submit" form="create-channel-form" class="btn btn-primary">Create channel</button>
    `,
  }), {
    onMount: (modal) => {
      const form = modal.querySelector('#create-channel-form');
      const typeInput = form.querySelector('input[name="type"]');
      modal.querySelectorAll('[data-channel-type]').forEach((button) => {
        button.addEventListener('click', () => {
          modal.querySelectorAll('[data-channel-type]').forEach((candidate) => candidate.classList.toggle('active', candidate === button));
          typeInput.value = button.dataset.channelType;
          const nameInput = form.querySelector('input[name="name"]');
          nameInput.placeholder = button.dataset.channelType === 'voice' ? 'Lounge' : 'ideas';
        });
      });
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const values = formValues(form);
        const button = modal.querySelector('.modal-foot .btn-primary');
        button.disabled = true;
        try {
          const result = await api(`/api/guilds/${encodeURIComponent(guild.id)}/channels`, { method: 'POST', body: {
            name: values.name,
            type: values.type,
            categoryId: values.categoryId || null,
            topic: values.topic,
          } });
          if (result?.guild) ingestGuild(result.guild);
          closeModal();
          renderSidebar();
          renderChatHeader();
          if (result?.channel) {
            if (result.channel.type === 'voice') {
              toast(`#${result.channel.name} created.`, 'success');
              joinVoice(result.channel.id).catch(() => {});
            } else {
              navigate({ kind: 'guild', guildId: guild.id, channelId: result.channel.id });
              toast(`#${result.channel.name} created.`, 'success');
            }
          }
        } catch (error) { toast(error.message, 'error'); button.disabled = false; }
      });
    },
  });
}

function openChannelSettings(channelId = routeChannelId()) {
  const entry = findChannel(channelId);
  if (!entry) return;
  const channel = entry.channel;
  const guild = entry.guild || findGuild(channel.guildId);
  if (!guild || !guild.isAdmin) {
    toast('You cannot edit this channel.', 'warn');
    return;
  }
  const isThread = channel.type === 'thread';
  const isVoice = channel.type === 'voice';
  openModal(modalShell({
    title: `Edit ${isThread ? channel.name : `#${channel.name}`}`,
    subtitle: isThread ? 'Thread settings' : `${isVoice ? 'Voice' : channel.type === 'announcement' ? 'Announcement' : 'Text'} channel in ${guild.name}`,
    body: `
      <form id="channel-settings-form" class="auth-form">
        ${formField('Channel name', 'name', { value: channel.name, maxLength: 64, required: true, hint: isVoice ? 'Spaces are allowed in voice channel names.' : 'Lowercase letters, numbers, and hyphens.' })}
        ${!isThread ? textareaField('Topic', 'topic', { value: channel.topic || '', maxLength: 200, rows: 3, placeholder: 'What belongs here?' }) : ''}
        ${!isThread ? selectField('Category', 'categoryId', [{ id: '', label: 'No category' }, ...guild.categories.map((cat) => ({ id: cat.id, label: cat.name }))], channel.categoryId || '') : ''}
        ${!isThread && !isVoice ? formField('Slowmode (seconds)', 'slowmode', { type: 'number', value: channel.slowmode || 0, min: 0, max: 21600, hint: '0 disables slowmode. Managers are never slowed.' }) : ''}
        ${isThread ? `<div class="settings-note">${icon('thread', 'icon-sm')} This thread lives under #${esc(findChannel(channel.parentChannelId)?.channel?.name || 'a channel')}. Deleting it removes its replies.</div>` : ''}
        ${channel.type === 'announcement' ? `<div class="settings-note">${icon('megaphone', 'icon-sm')} Only server managers can post in announcement channels.</div>` : ''}
      </form>
    `,
    footer: `
      <button type="button" class="btn btn-danger btn-sm left" id="delete-channel">Delete channel</button>
      <button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button>
      <button type="submit" form="channel-settings-form" class="btn btn-primary">Save changes</button>
    `,
  }), {
    onMount: (modal) => {
      modal.querySelector('#channel-settings-form')?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const values = formValues(event.currentTarget);
        const body = { name: values.name };
        if (!isThread) { body.topic = values.topic; body.categoryId = values.categoryId || null; }
        if (!isThread && !isVoice) body.slowmode = Number(values.slowmode || 0);
        const button = modal.querySelector('.modal-foot .btn-primary');
        button.disabled = true;
        try {
          const result = await api(`/api/channels/${encodeURIComponent(channel.id)}`, { method: 'PATCH', body });
          if (result?.channel) {
            Object.assign(channel, result.channel);
            ingestChannel(result.channel);
          }
          closeModal();
          renderSidebar();
          renderChatHeader();
          toast('Channel updated.', 'success');
        } catch (error) { toast(error.message, 'error'); button.disabled = false; }
      });
      modal.querySelector('#delete-channel')?.addEventListener('click', async () => {
        const ok = await confirmDialog({ title: `Delete #${channel.name}?`, message: 'Every message in this channel is permanently deleted. This cannot be undone.', confirmLabel: 'Delete channel', danger: true });
        if (!ok) return;
        try {
          await api(`/api/channels/${encodeURIComponent(channel.id)}`, { method: 'DELETE' });
          closeModal();
          toast('Channel deleted.', 'success');
        } catch (error) { toast(error.message, 'error'); }
      });
    },
  });
}

/* ============================== guild menus ============================== */

function openGuildMenu(guildId = state.route.guildId, anchor = null) {
  const guild = findGuild(guildId);
  if (!guild) return;
  const target = anchor || $('.server-switch');
  const rect = target?.getBoundingClientRect?.() || { left: 80, top: 120, bottom: 150 };
  const items = [
    { header: guild.name },
    { label: 'Invite people', icon: 'user-plus', onClick: () => openInviteModal(guild.id) },
    { label: 'Mark as read', icon: 'check', onClick: async () => {
      for (const channel of guild.channels) {
        if (channel.unread || channel.mentionCount) {
          channel.unread = 0;
          channel.mentionCount = 0;
          api(`/api/channels/${encodeURIComponent(channel.id)}/read`, { method: 'POST', body: {} }).catch(() => {});
        }
      }
      renderRail();
      renderSidebar();
      updateDocumentTitle();
    } },
    { separator: true },
    ...(guild.isAdmin ? [
      { label: 'Server settings', icon: 'settings', onClick: () => openServerSettings(guild.id) },
      { label: 'Create channel', icon: 'plus', onClick: () => openCreateChannel('', guild.id) },
      { label: 'Create category', icon: 'grid', onClick: () => openCreateCategory(guild.id) },
      { separator: true },
    ] : []),
    { label: 'Copy server link', icon: 'link', onClick: () => copyText(`${location.origin}/?invite=${encodeURIComponent(guild.inviteCode)}`, 'Invite link copied.') },
    { label: 'Copy server ID', icon: 'copy', onClick: () => copyText(guild.id, 'Server ID copied.') },
    { separator: true },
    guild.isOwner
      ? { label: 'Delete server', icon: 'trash', danger: true, onClick: () => {
        openServerSettings(guild.id, 'danger');
      } }
      : { label: 'Leave server', icon: 'logout', danger: true, onClick: async () => {
        const ok = await confirmDialog({ title: `Leave ${guild.name}?`, message: 'You can rejoin later with an invite.', confirmLabel: 'Leave', danger: true });
        if (!ok) return;
        try {
          await api(`/api/guilds/${encodeURIComponent(guild.id)}/leave`, { method: 'POST', body: {} });
          state.guilds = state.guilds.filter((candidate) => candidate.id !== guild.id);
          rebuildIndexes();
          goHome('friends');
          toast('You left the server.', 'success');
        } catch (error) { toast(error.message, 'error'); }
      } },
  ];
  openContextMenu(rect.left, rect.bottom + 6, items);
}

function openCreateCategory(guildId = state.route.guildId) {
  const guild = findGuild(guildId);
  if (!guild || !guild.isAdmin) return;
  openModal(modalShell({
    title: 'Create a category',
    subtitle: 'Group channels together in the sidebar.',
    body: `
      <form id="create-category-form" class="auth-form">
        ${formField('Category name', 'name', { placeholder: 'Projects', maxLength: 48, required: true })}
      </form>
    `,
    footer: `
      <button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button>
      <button type="submit" form="create-category-form" class="btn btn-primary">Create category</button>
    `,
  }), {
    onMount: (modal) => {
      modal.querySelector('#create-category-form')?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const values = formValues(event.currentTarget);
        const button = modal.querySelector('.modal-foot .btn-primary');
        button.disabled = true;
        try {
          const result = await api(`/api/guilds/${encodeURIComponent(guild.id)}/categories`, { method: 'POST', body: { name: values.name } });
          if (result?.guild) ingestGuild(result.guild);
          closeModal();
          renderSidebar();
          toast('Category created.', 'success');
        } catch (error) { toast(error.message, 'error'); button.disabled = false; }
      });
    },
  });
}

function openChannelMenu(channelId = routeChannelId(), anchor = null) {
  const entry = findChannel(channelId);
  if (!entry) return;
  const channel = entry.channel;
  const guild = entry.guild || findGuild(channel.guildId);
  const target = anchor || $('.chat-head-actions [data-action="open-channel-menu"]');
  const rect = target?.getBoundingClientRect?.() || { right: window.innerWidth - 20, bottom: 90 };
  const isThread = channel.type === 'thread';
  const canManage = Boolean(guild?.isAdmin) && !(!isThread && channel.type === 'voice' && false);
  const items = [
    { header: channel.guildId ? `#${channel.name}` : channel.name },
  ];
  if (!channel.guildId) {
    items.push(
      { label: 'View profile', icon: 'users', onClick: () => channel.peer && openProfile(channel.peer.id) },
      { label: 'Copy conversation link', icon: 'link', onClick: () => copyText(`${location.origin}/#/dm/${encodeURIComponent(channel.id)}`, 'Link copied.') },
      { label: 'Close conversation', icon: 'x', danger: true, onClick: async () => {
        const ok = await confirmDialog({ title: 'Close conversation', message: 'This hides the conversation from your sidebar. It does not delete it for anyone else.', confirmLabel: 'Close', danger: true });
        if (!ok) return;
        try {
          await api(`/api/channels/${encodeURIComponent(channel.id)}`, { method: 'DELETE' });
          state.dms = state.dms.filter((dm) => dm.id !== channel.id);
          state.channelIndex.delete(channel.id);
          if (isActiveChannel(channel.id)) goHome('friends');
          renderSidebar();
          renderRail();
          toast('Conversation closed.', 'success');
        } catch (error) { toast(error.message, 'error'); }
      } },
    );
  } else {
    items.push(
      { label: 'Mark as read', icon: 'check', onClick: () => markChannelRead(channel.id) },
      { label: 'Copy channel link', icon: 'link', onClick: () => copyText(`${location.origin}/#/g/${encodeURIComponent(channel.guildId)}/ch/${encodeURIComponent(channel.id)}`, 'Channel link copied.') },
    );
    if (channel.type === 'text' || channel.type === 'announcement') {
      items.push({ label: 'Pinned messages', icon: 'pin', onClick: () => openPins(channel.id) });
      items.push({ label: 'Threads', icon: 'thread', onClick: () => openThreads(channel.id) });
    }
    if (channel.type === 'voice') {
      const joined = state.voice.channelId === channel.id;
      items.push({ label: joined ? 'Leave voice' : 'Join voice', icon: joined ? 'phone-off' : 'volume', onClick: () => (joined ? leaveVoice() : joinVoice(channel.id)) });
    }
    items.push({ separator: true });
    if (canManage) {
      if (!isThread) items.push({ label: 'Edit channel', icon: 'edit', onClick: () => openChannelSettings(channel.id) });
      items.push({ label: 'Delete channel', icon: 'trash', danger: true, onClick: () => openChannelSettings(channel.id) });
    }
  }
  openContextMenu(rect.right ? rect.right - 6 : rect.left, rect.bottom + 6, items);
}

/* ================================= search ================================ */

function highlightText(text, query) {
  const safe = esc(text);
  const clean = String(query || '').trim();
  if (!clean) return safe;
  try {
    const pattern = new RegExp(`(${escapeRegExp(clean)})`, 'gi');
    return safe.replace(pattern, '<mark>$1</mark>');
  } catch {
    return safe;
  }
}

function openSearch(options = {}) {
  const current = currentChannelEntry();
  const guild = current?.guild || currentGuild();
  const fixedChannelId = options.channelId || (options.channelOnly ? current?.channel?.id : null) || null;
  let scope = options.scope || (fixedChannelId ? 'channel' : guild ? 'guild' : 'all');
  let results = [];
  let query = '';
  let sequence = 0;

  openModal(`
    <div class="modal-head">
      <div class="grow">
        <h3>Search Lyra</h3>
        <p>Messages from every server and DM you can see.</p>
      </div>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${icon('close')}</button>
    </div>
    <div class="search-bar" style="margin-top:0">
      ${icon('search')}
      <input type="search" id="global-search-input" placeholder="Search messages, people, and places" autocomplete="off" spellcheck="false">
      <kbd>ESC</kbd>
    </div>
    <div class="search-filters" id="search-filters">
      <button type="button" class="filter-chip ${scope === 'all' ? 'active' : ''}" data-search-scope="all">All messages</button>
      <button type="button" class="filter-chip ${scope === 'guild' ? 'active' : ''}" data-search-scope="guild" ${guild ? '' : 'disabled'}>${guild ? esc(guild.name) : 'This server'}</button>
      <button type="button" class="filter-chip ${scope === 'channel' ? 'active' : ''}" data-search-scope="channel" ${current?.channel ? '' : 'disabled'}>${current?.channel ? `#${esc(current.channel.name)}` : 'This channel'}</button>
      <button type="button" class="filter-chip ${scope === 'dms' ? 'active' : ''}" data-search-scope="dms">Direct messages</button>
    </div>
    <div class="search-scroll" id="search-results">
      <div class="search-empty">Type at least two characters. Results appear here.</div>
    </div>
  `, {
    className: 'search-modal',
    onMount: (modal) => {
      const input = modal.querySelector('#global-search-input');
      const resultsRoot = modal.querySelector('#search-results');
      const run = debounce(async () => {
        query = input.value.trim();
        if (query.length < 2) {
          results = [];
          resultsRoot.innerHTML = '<div class="search-empty">Type at least two characters. Results appear here.</div>';
          return;
        }
        const currentSequence = ++sequence;
        resultsRoot.innerHTML = '<div class="search-empty">Searching…</div>';
        const params = new URLSearchParams({ q: query });
        if (scope === 'channel' && current?.channel) params.set('channelId', current.channel.id);
        if (scope === 'guild' && guild) params.set('guildId', guild.id);
        try {
          const data = await api(`/api/search?${params.toString()}`);
          if (currentSequence !== sequence) return;
          results = (data.results || []).filter((result) => {
            if (scope === 'dms') return !result.channel?.guildId;
            return true;
          });
          renderSearchResults(resultsRoot, results, query);
        } catch (error) {
          if (currentSequence !== sequence) return;
          resultsRoot.innerHTML = `<div class="search-empty">${esc(error.message)}</div>`;
        }
      }, 220);
      input.addEventListener('input', run);
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          run();
          const first = resultsRoot.querySelector('[data-result-index]');
          first?.click();
        }
      });
      modal.querySelector('#search-filters').addEventListener('click', (event) => {
        const chip = event.target.closest('[data-search-scope]');
        if (!chip) return;
        scope = chip.dataset.searchScope;
        modal.querySelectorAll('[data-search-scope]').forEach((candidate) => candidate.classList.toggle('active', candidate === chip));
        sequence += 1;
        run();
      });
      resultsRoot.addEventListener('click', (event) => {
        const button = event.target.closest('[data-result-index]');
        if (!button) return;
        const result = results[Number(button.dataset.resultIndex)];
        if (!result) return;
        closeModal();
        goToChannel(result.channel.id);
        setTimeout(() => {
          if (typeof jumpToMessage === 'function') jumpToMessage(result.channel.id, result.message.id);
        }, 380);
      });
      setTimeout(() => input.focus(), 40);
    },
  });
}

function renderSearchResults(root, results, query) {
  if (!results.length) {
    root.innerHTML = `<div class="search-empty">No messages match <strong>${esc(query)}</strong>${scopeLabel()}. Try a shorter search.</div>`;
    return;
  }
  root.innerHTML = results.map((result, index) => {
    const sender = result.message.sender;
    const where = result.guildName ? `${result.guildName} · ${result.channelName}` : result.channelName;
    return `
      <button type="button" class="search-result" data-result-index="${index}">
        ${sender ? avatarHtml(sender, 'sm') : '<span class="avatar grad-violet sm">?</span>'}
        <div class="sr-body">
          <div class="sr-head"><strong>${esc(sender?.name || 'System')}</strong><span>${esc(where)}</span><span>·</span><span>${formatFullTime(result.message.sentAt)}</span></div>
          <div class="sr-text">${highlightText(shortPreview(result.message.text || (result.message.file ? result.message.file.name : ''), 220), query)}</div>
        </div>
      </button>
    `;
  }).join('');

  function scopeLabel() {
    return '';
  }
}

/* ============================= quick switcher ============================ */

function buildQuickItems() {
  const items = [];
  for (const guild of state.guilds) {
    for (const channel of guild.channels) {
      if (channel.type === 'thread') continue;
      items.push({
        id: channel.id,
        label: `#${channel.name}`,
        sub: guild.name,
        kind: 'channel',
        search: `${channel.name} ${guild.name}`.toLowerCase(),
        icon: icon(channelIconName(channel), 'icon-sm'),
        run: () => navigate({ kind: 'guild', guildId: guild.id, channelId: channel.id }),
      });
    }
  }
  for (const dm of state.dms) {
    items.push({
      id: dm.id,
      label: dm.name,
      sub: dm.type === 'group_dm' ? 'Group message' : `Direct message${dm.peer ? ` · @${dm.peer.username}` : ''}`,
      kind: 'dm',
      search: `${dm.name} ${dm.peer?.username || ''}`.toLowerCase(),
      icon: `<span class="avatar grad-${esc(dm.avatarColor || 'violet')}" style="width:28px;height:28px;font-size:9px;border-radius:7px">${esc(initialsOf(dm.name))}</span>`,
      run: () => navigate({ kind: 'dm', channelId: dm.id }),
    });
  }
  for (const friend of state.friends.accepted) {
    items.push({
      id: friend.id,
      label: friend.name,
      sub: `@${friend.username} · ${presenceLabel(friend)}`,
      kind: 'friend',
      search: `${friend.name} ${friend.username}`.toLowerCase(),
      icon: avatarHtml(friend, 'sm', { status: true }),
      run: async () => {
        try { await createOrOpenDm([friend.id]); } catch (error) { toast(error.message, 'error'); }
      },
    });
  }
  return items;
}

function openQuickSwitcher() {
  const root = $('#quick-switch');
  if (!root) return;
  if (!state.ready) return;
  const all = buildQuickItems();
  state.ui.quickItems = all;
  state.ui.quickActive = 0;
  root.classList.remove('hidden');
  root.innerHTML = `
    <div class="quick-box">
      <input type="text" id="quick-input" placeholder="Jump to a channel or person…" autocomplete="off" spellcheck="false">
      <div class="quick-list" id="quick-list"></div>
      <div class="quick-foot"><span><kbd>↑</kbd><kbd>↓</kbd> navigate</span><span><kbd>↵</kbd> open</span><span><kbd>esc</kbd> close</span></div>
    </div>
  `;
  const input = root.querySelector('#quick-input');
  const list = root.querySelector('#quick-list');
  let filtered = all;

  const render = () => {
    const query = input.value.trim().toLowerCase();
    filtered = query
      ? all.filter((item) => item.search.includes(query) || item.sub.toLowerCase().includes(query))
      : all;
    state.ui.quickFiltered = filtered;
    state.ui.quickActive = clamp(state.ui.quickActive, 0, Math.max(0, filtered.length - 1));
    list.innerHTML = filtered.length ? filtered.map((item, index) => `
      <button type="button" class="quick-item ${index === state.ui.quickActive ? 'active' : ''}" data-quick-index="${index}">
        <span class="qi-icon">${item.kind === 'friend' || item.kind === 'dm' ? item.icon : item.icon}</span>
        <span class="qi-body"><span class="qi-name">${esc(item.label)}</span><span class="qi-sub">${esc(item.sub)}</span></span>
        ${item.kind === 'channel' ? '<span class="tag">CHANNEL</span>' : item.kind === 'dm' ? '<span class="tag">DM</span>' : '<span class="tag">FRIEND</span>'}
      </button>
    `).join('') : '<div class="quick-empty">Nothing matches that.</div>';
    const active = list.querySelector('.quick-item.active');
    active?.scrollIntoView({ block: 'nearest' });
  };

  const choose = (index) => {
    const item = filtered[index];
    if (!item) return;
    closeQuickSwitcher();
    setTimeout(() => { item.run(); }, 20);
  };

  input.addEventListener('input', () => {
    state.ui.quickActive = 0;
    render();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      state.ui.quickActive = Math.min(filtered.length - 1, state.ui.quickActive + 1);
      render();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      state.ui.quickActive = Math.max(0, state.ui.quickActive - 1);
      render();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(state.ui.quickActive);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeQuickSwitcher();
    }
  });
  list.addEventListener('click', (event) => {
    const button = event.target.closest('[data-quick-index]');
    if (button) choose(Number(button.dataset.quickIndex));
  });
  root.addEventListener('click', (event) => {
    if (event.target === root) closeQuickSwitcher();
  }, { once: true });
  render();
  setTimeout(() => input.focus(), 30);
}

function closeQuickSwitcher() {
  const root = $('#quick-switch');
  if (!root) return;
  root.classList.add('hidden');
  root.innerHTML = '';
}

/* === APPEND === */
