'use strict';

/* ==========================================================================
   Lyra — chat
   Message rendering, grouping, attachments, composer, thread panel, pins,
   reactions, emoji picker, and lightbox.
   ========================================================================== */

const MESSAGE_GROUP_WINDOW = 5 * 60 * 1000;

function activeMessageChannelId() {
  return state.route.kind === 'thread' ? state.activeThreadId : state.activeChannelId;
}

function channelMessageList(channelId) {
  if (!state.messages.has(channelId)) state.messages.set(channelId, []);
  return state.messages.get(channelId);
}

function ingestMessage(message) {
  if (!message?.channelId) return false;
  const list = channelMessageList(message.channelId);
  const index = list.findIndex((existing) => existing.id === message.id);
  if (index >= 0) {
    list[index] = message;
    return false;
  }
  list.push(message);
  list.sort((a, b) => a.id - b.id);
  return true;
}

function messageFromEventTarget(target) {
  const row = target?.closest?.('.message-row');
  if (!row) return null;
  const channelId = row.dataset.channelId;
  const messageId = Number(row.dataset.messageId);
  const list = state.messages.get(channelId) || [];
  return list.find((message) => message.id === messageId) || null;
}

function senderRole(guild, senderId) {
  if (!guild || !senderId) return null;
  const member = findGuildMember(guild, senderId);
  if (!member) return null;
  const role = memberTopRole(guild, member);
  return role && role.color && role.color !== '#9aa7bd' ? role : null;
}

function displayNameForSender(guild, message) {
  if (!message.sender) return 'System';
  const member = guild ? findGuildMember(guild, message.sender.id) : null;
  return member?.nickname || message.sender.name || 'Unknown';
}

function messageIntroHtml(channel, entry) {
  if (!channel) return '';
  if (channel.type === 'thread') return '';
  const isDm = !channel.guildId;
  const title = isDm ? channel.name : `Welcome to #${channel.name}`;
  const description = isDm
    ? (channel.type === 'group_dm'
      ? `${(channel.participants || []).length} people in this conversation. Everything here is private to them.`
      : `This is the beginning of your direct message history with ${channel.name}.`)
    : (channel.topic || `This is the start of #${channel.name}. Say something worth keeping.`);
  const iconName = isDm ? 'message' : channelIconName(channel);
  const meta = isDm
    ? (channel.type === 'group_dm' ? 'Group conversation' : 'Direct message')
    : `Created ${relativeTime(channel.createdAt)} · Every perk included`;
  return `
    <div class="messages-intro">
      <div class="mi-icon">${icon(iconName, 'icon-lg')}</div>
      <h2>${esc(title)}</h2>
      <p>${esc(description)}</p>
      <div class="mi-topic">${esc(meta)}</div>
    </div>
  `;
}

function messageReplyHtml(message) {
  if (!message.replyTo) return '';
  const reply = message.replyTo;
  return `
    <div class="msg-reply" data-action="jump-reply" data-message-id="${reply.id}">
      <span class="mr-avatar">${reply.senderId ? avatarHtml(findUser(reply.senderId), 'xs') : ''}</span>
      <span class="mr-name">${esc(reply.senderName || 'Unknown')}</span>
      <span class="mr-text">${reply.deleted ? 'Original message deleted' : esc(reply.text || 'Attachment')}</span>
    </div>
  `;
}

function attachmentHtml(file) {
  if (!file) return '';
  if (isImage(file.mime)) {
    return `
      <div class="msg-attachments">
        <button type="button" class="attachment-image" data-action="lightbox" data-url="${esc(file.url)}" data-name="${esc(file.name)}" data-kind="image">
          <img src="${esc(file.url)}" alt="${esc(file.name)}" loading="lazy"${file.width && file.height ? ` width="${file.width}" height="${file.height}"` : ''}>
        </button>
      </div>
    `;
  }
  if (isVideo(file.mime)) {
    return `
      <div class="msg-attachments">
        <div class="attachment-video">
          <video controls preload="metadata" src="${esc(file.url)}"${file.width && file.height ? ` width="${file.width}" height="${file.height}"` : ''}></video>
        </div>
      </div>
    `;
  }
  if (isAudio(file.mime)) {
    return `
      <div class="msg-attachments">
        <div class="attachment-audio">
          <span class="aa-icon">${icon('volume')}</span>
          <audio controls preload="metadata" src="${esc(file.url)}"></audio>
        </div>
      </div>
    `;
  }
  return `
    <div class="msg-attachments">
      <div class="attachment-file">
        <span class="af-icon">${icon(fileIcon(file.mime, file.name))}</span>
        <span class="af-info">
          <span class="af-name">${esc(file.name)}</span>
          <span class="af-size">${formatBytes(file.size)}${file.mime ? ` · ${esc(file.mime.split('/')[1] || file.mime)}` : ''}</span>
        </span>
        <a class="icon-btn af-dl" href="${esc(file.url)}" download="${esc(file.name)}" title="Download">${icon('download')}</a>
      </div>
    </div>
  `;
}

function reactionEmojiHtml(emoji) {
  const name = String(emoji || '');
  if (name.startsWith(':') && name.endsWith(':')) {
    const custom = findEmoji(name.slice(1, -1));
    if (custom) return `<img class="emoji-img" src="${esc(custom.url)}" alt="${esc(name)}" title="${esc(name)}">`;
  }
  return `<span class="reaction-emoji-text">${esc(name)}</span>`;
}

function reactionsHtml(message) {
  const reactions = message.reactions || [];
  const pills = reactions.map((reaction) => `
    <button type="button" class="reaction-pill ${reaction.me ? 'me' : ''}" data-action="toggle-reaction" data-emoji="${esc(reaction.emoji)}" title="${reaction.me ? 'Remove your reaction' : 'Add reaction'}">
      ${reactionEmojiHtml(reaction.emoji)}
      <span class="rp-count">${reaction.count}</span>
    </button>
  `).join('');
  return `
    <div class="msg-reactions">
      ${pills}
      <button type="button" class="reaction-pill add-reaction" data-action="pick-reaction" title="Add reaction">${icon('smile', 'icon-sm')}</button>
    </div>
  `;
}

function messageActionsHtml(message) {
  return `
    <div class="msg-actions">
      <div class="reaction-quick">
        ${QUICK_REACTIONS.slice(0, 3).map((emoji) => `<button type="button" data-action="quick-react" data-emoji="${emoji}" title="React ${emoji}">${emoji}</button>`).join('')}
      </div>
      <button type="button" class="icon-btn" data-action="reply-message" title="Reply">${icon('reply', 'icon-sm')}</button>
      <button type="button" class="icon-btn" data-action="message-menu" title="More">${icon('more', 'icon-sm')}</button>
    </div>
  `;
}

function messageRowHtml(message, entry, previous) {
  const channel = entry.channel;
  const guild = entry.guild;
  const isDeleted = message.deleted || message.kind === 'deleted';

  if (message.kind === 'system') {
    return `
      <div class="msg-system" id="message-${message.id}" data-message-id="${message.id}" data-channel-id="${esc(channel.id)}">
        ${icon('sparkles')}
        <span>${renderMarkdown(message.text || '', { guild })}</span>
        <span class="msg-time">${formatTime(message.sentAt)}</span>
      </div>
    `;
  }

  const sameDay = previous && previous.kind !== 'system' && dayKey(previous.sentAt) === dayKey(message.sentAt);
  const grouped = Boolean(previous && !isDeleted && previous.kind !== 'system' && previous.senderId === message.senderId
    && sameDay && message.sentAt - previous.sentAt < MESSAGE_GROUP_WINDOW
    && !message.replyTo);
  const member = guild ? findGuildMember(guild, message.senderId) : null;
  const name = displayNameForSender(guild, message);
  const role = senderRole(guild, message.senderId);
  const nameColor = role ? `style="color:${esc(role.color)}"` : '';
  const sender = message.sender || findUser(message.senderId);
  const mentionMe = messageMentionsMe(message) ? ' mentioned' : '';
  const intro = !previous || dayKey(previous.sentAt) !== dayKey(message.sentAt)
    ? `<div class="day-divider">${esc(formatDay(message.sentAt))}</div>`
    : '';

  return `
    ${intro}
    <div class="message-row ${grouped ? 'grouped' : ''} ${isDeleted ? 'deleted' : ''} ${mentionMe}" id="message-${message.id}" data-message-id="${message.id}" data-channel-id="${esc(channel.id)}">
      ${messageActionsHtml(message)}
      <div class="msg-avatar-cell">
        ${grouped ? '' : `<button type="button" class="avatar-button" data-action="open-profile" data-user-id="${esc(message.senderId || '')}">${avatarHtml(sender, 'md')}</button>`}
      </div>
      <div class="msg-body">
        <span class="msg-time-inline">${formatTime(message.sentAt)}</span>
        ${grouped ? '' : `
          <div class="msg-head">
            <span class="msg-name" data-action="open-profile" data-user-id="${esc(message.senderId || '')}" ${nameColor}>${esc(name)}</span>
            <span class="msg-badges">
              ${sender?.isBot ? '<span class="tag bot">BOT</span>' : ''}
              ${member && guild?.ownerId === message.senderId ? `<span class="tag owner" title="Server owner">${icon('crown', 'icon-sm')}</span>` : ''}
            </span>
            <span class="msg-time">${formatTime(message.sentAt)}</span>
            ${message.pinned ? `<span class="msg-pin-mark" title="Pinned">${icon('pin', 'icon-sm')}</span>` : ''}
          </div>
        `}
        ${messageReplyHtml(message)}
        ${isDeleted
          ? '<div class="msg-text">This message was deleted.</div>'
          : `${message.text ? `<div class="msg-text">${renderMarkdown(message.text, { guild })}</div>` : ''}
             ${attachmentHtml(message.file)}
             ${(message.reactions && message.reactions.length) ? reactionsHtml(message) : ''}`}
        ${message.editedAt && !isDeleted ? '<span class="msg-edited">(edited)</span>' : ''}
      </div>
    </div>
  `;
}

function messagesHtml(channelId, entry, options = {}) {
  const list = state.messages.get(channelId) || [];
  if (!list.length) {
    if (options.thread) return '<div class="thread-empty">No replies yet. Start the thread.</div>';
    return messageIntroHtml(entry.channel, entry);
  }
  const readMarker = Number(entry.channel.lastRead || 0);
  let sawUnreadDivider = false;
  let html = options.thread ? '' : messageIntroHtml(entry.channel, entry);
  if (state.hasMore.get(channelId)) {
    html += `<div style="text-align:center;padding:6px 0 2px"><button type="button" class="btn btn-ghost btn-sm" data-action="load-older">Load earlier messages</button></div>`;
  }
  let previous = null;
  for (const message of list) {
    if (!sawUnreadDivider && !options.thread && readMarker > 0 && message.id > readMarker && message.senderId !== state.me?.id) {
      html += '<div class="new-divider">New messages</div>';
      sawUnreadDivider = true;
    }
    html += messageRowHtml(message, entry, previous);
    previous = message;
  }
  return html;
}

function renderMessages(options = {}) {
  const entry = currentChannelEntry();
  const container = $('#messages');
  const scroller = $('#message-scroller');
  if (!entry || !container || !scroller) return;
  const keepScroll = options.preserveScroll;
  const previousTop = scroller.scrollTop;
  const previousHeight = scroller.scrollHeight;
  const wasNearBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
  container.classList.toggle('has-more', Boolean(state.hasMore.get(entry.channel.id)));
  container.innerHTML = messagesHtml(entry.channel.id, entry);
  if (options.scrollToBottom || (wasNearBottom && !keepScroll)) {
    scroller.scrollTop = scroller.scrollHeight;
  } else if (keepScroll) {
    scroller.scrollTop = previousTop + (scroller.scrollHeight - previousHeight);
  }
  renderTyping(entry.channel.id);
}

function showChannelView() {
  const chatPane = $('#chat-pane');
  chatPane?.classList.remove('hidden');
}

async function openChannel(channel) {
  const entry = findChannel(channel.id) || { channel, guild: channel.guildId ? findGuild(channel.guildId) : null };
  state.activeChannelId = channel.id;
  state.ui.pendingFile = null;
  state.ui.pendingUpload = null;
  state.ui.replyTo = null;
  state.ui.editing = null;
  closeEmojiPicker();
  showChannelView();
  renderChatHeader();
  const stage = $('#voice-stage');
  if (stage) {
    if (channel.type === 'voice') {
      if (typeof renderVoiceStage === 'function') renderVoiceStage();
    } else {
      stage.classList.add('hidden');
      stage.innerHTML = '';
    }
  }
  if (state.messages.has(channel.id)) {
    renderMessages({ scrollToBottom: true });
    renderComposer();
    markChannelRead(channel.id);
  } else {
    const container = $('#messages');
    if (container) container.innerHTML = '<div class="messages-empty"><div class="me-orb">' + icon('hash', 'icon-lg') + '</div><p>Loading messages…</p></div>';
    renderComposer();
    try {
      const data = await api(`/api/channels/${encodeURIComponent(channel.id)}/messages?limit=50`);
      const list = data.messages || [];
      state.messages.set(channel.id, list);
      state.hasMore.set(channel.id, Boolean(data.hasMore));
      if (state.activeChannelId !== channel.id || state.route.kind === 'thread') {
        renderComposer();
        return;
      }
      const lastRead = Number(channel.lastRead || 0);
      renderMessages({ scrollToBottom: true });
      void lastRead;
      renderComposer();
      markChannelRead(channel.id);
    } catch (error) {
      if (container) container.innerHTML = `<div class="messages-empty"><h3>Could not load messages</h3><p>${esc(error.message)}</p></div>`;
    }
  }
}

async function loadOlderMessages() {
  const entry = currentChannelEntry();
  if (!entry) return;
  const channelId = entry.channel.id;
  const list = state.messages.get(channelId) || [];
  const before = list.length ? list[0].id : 0;
  if (!before || !state.hasMore.get(channelId)) return;
  const scroller = $('#message-scroller');
  const previousHeight = scroller?.scrollHeight || 0;
  try {
    const data = await api(`/api/channels/${encodeURIComponent(channelId)}/messages?limit=50&before=${before}`);
    const older = data.messages || [];
    state.messages.set(channelId, [...older, ...list]);
    state.hasMore.set(channelId, Boolean(data.hasMore));
    renderMessages({ preserveScroll: true });
    if (scroller) scroller.scrollTop = scroller.scrollHeight - previousHeight + 80;
  } catch (error) {
    toast(error.message, 'error');
  }
}

/* ================================ composer =============================== */

function ensureChatUiState() {
  if (!(state.ui.drafts instanceof Map)) state.ui.drafts = new Map();
  if (state.ui.pendingFileThread === undefined) state.ui.pendingFileThread = null;
  if (state.ui.pendingUploadThread === undefined) state.ui.pendingUploadThread = null;
  if (state.ui.pendingUpload === undefined) state.ui.pendingUpload = null;
}

function composerPlaceholder(channel) {
  if (!channel) return 'Message';
  if (!channel.guildId) {
    return channel.type === 'group_dm' ? 'Message the group' : `Message ${channel.name}`;
  }
  if (channel.type === 'announcement') return `Announce in #${channel.name}`;
  return `Message #${channel.name}`;
}

function pendingFileFor(thread) {
  ensureChatUiState();
  return thread ? state.ui.pendingFileThread : state.ui.pendingFile;
}

function pendingUploadFor(thread) {
  ensureChatUiState();
  return thread ? state.ui.pendingUploadThread : state.ui.pendingUpload;
}

function setPendingFile(thread, file) {
  ensureChatUiState();
  if (thread) state.ui.pendingFileThread = file;
  else state.ui.pendingFile = file;
}

function setPendingUpload(thread, upload) {
  ensureChatUiState();
  if (thread) state.ui.pendingUploadThread = upload;
  else state.ui.pendingUpload = upload;
}

function uploadPreviewHtml(thread) {
  const file = pendingFileFor(thread);
  const upload = pendingUploadFor(thread);
  const active = upload || file;
  if (!active) return '';
  const thumb = file && isImage(file.mime)
    ? `<img src="${esc(file.url)}" alt="">`
    : icon(file ? fileIcon(file.mime, file.name) : 'file');
  return `
    <div class="attachment-preview">
      <div class="ap-thumb">${thumb}</div>
      <div class="ap-info">
        <div class="ap-name">${esc(active.name)}</div>
        <div class="ap-size">${upload ? `Uploading — ${Math.round((upload.progress || 0) * 100)}%` : formatBytes(active.size)}</div>
        ${upload ? `<div class="upload-bar" id="upload-bar"><span style="width:${Math.round((upload.progress || 0) * 100)}%"></span></div>` : ''}
      </div>
      ${upload ? '' : `<button type="button" class="icon-btn" data-action="${thread ? 'clear-thread-upload' : 'clear-upload'}" title="Remove attachment">${icon('x')}</button>`}
    </div>
  `;
}

function composerContextHtml(thread) {
  const channelId = thread ? state.activeThreadId : state.activeChannelId;
  const editing = state.ui.editing && state.ui.editing.channelId === channelId ? state.ui.editing : null;
  const reply = state.ui.replyTo && state.ui.replyTo.channelId === channelId ? state.ui.replyTo : null;
  if (editing) {
    return `
      <div class="composer-context">
        ${icon('edit', 'icon-sm')}
        <span class="cc-title">Editing message</span>
        <span class="cc-body">${esc(shortPreview(editing.message.text || 'Attachment', 90))}</span>
        <button type="button" class="icon-btn" data-action="${thread ? 'cancel-thread-context' : 'cancel-composer-context'}" title="Cancel">${icon('x', 'icon-sm')}</button>
      </div>
    `;
  }
  if (reply) {
    return `
      <div class="composer-context">
        ${icon('reply', 'icon-sm')}
        <span class="cc-title">Replying to ${esc(reply.message.sender?.name || 'message')}</span>
        <span class="cc-body">${esc(shortPreview(reply.message.text || (reply.message.file ? reply.message.file.name : 'Attachment'), 90))}</span>
        <button type="button" class="icon-btn" data-action="${thread ? 'cancel-thread-context' : 'cancel-composer-context'}" title="Cancel">${icon('x', 'icon-sm')}</button>
      </div>
    `;
  }
  return '';
}

function composerHtml(channel, thread = false) {
  const draft = ensureChatUiState() || state.ui.drafts.get(channel.id) || '';
  const placeholder = thread ? 'Reply in thread' : composerPlaceholder(channel);
  return `
    ${composerContextHtml(thread)}
    <div class="composer" id="${thread ? 'thread-composer-box' : 'composer-box'}" data-composer="${thread ? 'thread' : 'main'}">
      ${uploadPreviewHtml(thread)}
      <div class="composer-row">
        <div class="composer-tools">
          <button type="button" class="icon-btn" data-action="${thread ? 'thread-upload' : 'upload-file'}" title="Upload a file">${icon('plus')}</button>
          <button type="button" class="icon-btn" data-action="${thread ? 'thread-gif' : 'composer-gif'}" title="Upload an image">${icon('gif')}</button>
          <button type="button" class="icon-btn" data-action="open-perks" title="Every perk is already yours">${icon('gift')}</button>
        </div>
        <textarea id="${thread ? 'thread-input' : 'message-input'}" class="composer-input" rows="1" maxlength="4000" placeholder="${esc(placeholder)}" autocomplete="off">${esc(draft)}</textarea>
        <div class="composer-tools">
          <button type="button" class="icon-btn composer-emoji-btn" data-action="${thread ? 'thread-emoji' : 'composer-emoji'}" title="Emoji">${icon('emoji')}</button>
          <button type="button" class="composer-send ${draft ? '' : 'disabled'}" data-action="${thread ? 'send-thread-message' : 'send-message'}" title="Send">${icon('send')}</button>
        </div>
      </div>
    </div>
    <div class="composer-typing" id="${thread ? 'thread-typing' : 'composer-typing'}"></div>
    <div class="composer-hint">
      <span>${thread ? 'Threads keep side conversations out of the main channel.' : 'Enter to send · Shift+Enter for a new line'}</span>
      <span class="ch-right"><span><kbd>@</kbd> mention</span><span><kbd>:</kbd><kbd>:</kbd> emoji</span></span>
    </div>
    <input type="file" id="${thread ? 'thread-composer-file' : 'composer-file'}" class="hidden">
  `;
}

function renderComposer() {
  ensureChatUiState();
  const area = $('#composer-area');
  const entry = currentChannelEntry();
  if (!area || !entry) return;
  const channel = entry.channel;
  if (state.route.kind === 'thread') {
    area.innerHTML = '';
    return;
  }
  const input = $('#message-input');
  if (input) state.ui.drafts.set(channel.id, input.value);

  if (channel.type === 'voice') {
    const joined = state.voice.channelId === channel.id;
    area.innerHTML = `
      <div class="composer-lock">
        ${icon('volume')}
        <span>${joined ? 'You are connected to this voice channel.' : 'Join the voice channel to talk, listen, and share your screen.'}</span>
        <button type="button" class="btn ${joined ? 'btn-danger' : 'btn-primary'} btn-sm" data-action="${joined ? 'leave-voice' : 'join-voice'}" data-channel-id="${esc(channel.id)}">${joined ? 'Disconnect' : 'Join voice'}</button>
      </div>
    `;
    return;
  }
  if (channel.type === 'announcement' && !entry.guild?.isAdmin) {
    area.innerHTML = `<div class="composer-lock">${icon('megaphone')} Only server managers can post announcements. You can still read along.</div>`;
    return;
  }
  area.innerHTML = composerHtml(channel, false);
  const textarea = $('#message-input');
  const box = $('#composer-box');
  bindComposer(textarea, box, false);
  if (state.ui.replyTo?.channelId === channel.id || state.ui.editing?.channelId === channel.id) {
    setTimeout(() => textarea?.focus(), 30);
  }
}

function renderThreadComposer() {
  ensureChatUiState();
  const thread = state.activeThreadId ? findChannel(state.activeThreadId)?.channel || null : null;
  const area = $('#thread-composer-area');
  if (!area || !thread) return;
  const input = $('#thread-input');
  if (input) state.ui.drafts.set(thread.id, input.value);
  area.innerHTML = composerHtml(thread, true);
  const textarea = $('#thread-input');
  const box = $('#thread-composer-box');
  bindComposer(textarea, box, true);
}

function bindComposer(textarea, box, thread) {
  if (!textarea) return;
  const autosize = () => {
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(180, textarea.scrollHeight)}px`;
    const send = box?.querySelector('.composer-send');
    if (send) send.classList.toggle('disabled', !textarea.value.trim() && !pendingFileFor(thread));
  };
  autosize();
  const channelId = thread ? state.activeThreadId : state.activeChannelId;
  textarea.addEventListener('input', () => {
    autosize();
    if (channelId) {
      state.ui.drafts.set(channelId, textarea.value);
      sendTyping(channelId);
    }
  });
  textarea.addEventListener('keydown', async (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (thread) await sendThreadMessage();
      else await sendCurrentMessage();
    } else if (event.key === 'Escape') {
      if (thread) cancelThreadContext();
      else cancelComposerContext();
      closeEmojiPicker();
    } else if (event.key === 'ArrowUp' && !textarea.value.trim() && !state.ui.editing) {
      const list = state.messages.get(channelId) || [];
      const own = [...list].reverse().find((message) => message.senderId === state.me?.id && !message.deleted && message.kind !== 'system');
      if (own) {
        event.preventDefault();
        beginEditing(own);
      }
    }
  });
  textarea.addEventListener('paste', (event) => {
    const file = event.clipboardData?.files?.[0];
    if (file) {
      event.preventDefault();
      uploadPendingFile(file, thread);
    }
  });
  const fileInput = thread ? $('#thread-composer-file') : $('#composer-file');
  fileInput?.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) uploadPendingFile(file, thread);
    fileInput.value = '';
  });
  if (box) {
    box.addEventListener('dragover', (event) => {
      event.preventDefault();
      box.classList.add('dragover');
    });
    box.addEventListener('dragleave', () => box.classList.remove('dragover'));
    box.addEventListener('drop', (event) => {
      event.preventDefault();
      box.classList.remove('dragover');
      const file = event.dataTransfer?.files?.[0];
      if (file) uploadPendingFile(file, thread);
    });
  }
}

function renderTyping(channelId = state.activeChannelId) {
  const target = $('#composer-typing');
  if (!target) return;
  const map = state.typing.get(channelId);
  if (!map || !map.size) {
    target.innerHTML = '';
    return;
  }
  const names = [...map.values()]
    .filter((entry) => entry.user?.id !== state.me?.id)
    .map((entry) => entry.user.name);
  if (!names.length) {
    target.innerHTML = '';
    return;
  }
  const label = names.length === 1
    ? `${names[0]} is typing`
    : names.length === 2
      ? `${names[0]} and ${names[1]} are typing`
      : `${names.length} people are typing`;
  target.innerHTML = `<span class="typing-dots"><i></i><i></i><i></i></span><span>${esc(label)}</span>`;
}

function renderThreadTyping() {
  const target = $('#thread-typing');
  if (!target || !state.activeThreadId) return;
  const map = state.typing.get(state.activeThreadId);
  if (!map || !map.size) {
    target.innerHTML = '';
    return;
  }
  const names = [...map.values()].filter((entry) => entry.user?.id !== state.me?.id).map((entry) => entry.user.name);
  if (!names.length) return;
  target.innerHTML = `<span class="typing-dots"><i></i><i></i><i></i></span><span>${esc(names.length === 1 ? `${names[0]} is typing` : `${names.length} people are typing`)}</span>`;
}

/* ================================= upload ================================ */

async function uploadPendingFile(file, thread = false) {
  if (!file) return;
  const limit = Number(state.server?.uploadLimit || 4 * 1024 * 1024 * 1024);
  if (file.size > limit) {
    toast(`That file is larger than the ${formatBytes(limit)} limit.`, 'error');
    return;
  }
  setPendingUpload(thread, { name: file.name || 'file', size: file.size, progress: 0 });
  if (thread) renderThreadComposer();
  else renderComposer();
  try {
    const uploaded = await uploadFileWithProgress(file, (progress) => {
      const upload = pendingUploadFor(thread);
      if (!upload) return;
      upload.progress = progress;
      const bar = $(thread ? '#thread-composer-box #upload-bar span' : '#composer-box #upload-bar span');
      if (bar) bar.style.width = `${Math.round(progress * 100)}%`;
      const label = $(thread ? '#thread-composer-box .ap-size' : '#composer-box .ap-size');
      if (label) label.textContent = `Uploading — ${Math.round(progress * 100)}%`;
    });
    setPendingFile(thread, uploaded);
    setPendingUpload(thread, null);
    if (thread) renderThreadComposer();
    else renderComposer();
  } catch (error) {
    setPendingUpload(thread, null);
    setPendingFile(thread, null);
    toast(error.message, 'error');
    if (thread) renderThreadComposer();
    else renderComposer();
  }
}

function clearPendingUpload(thread = false) {
  setPendingFile(thread, null);
  setPendingUpload(thread, null);
  if (thread) renderThreadComposer();
  else renderComposer();
}

/* ================================ sending =============================== */

async function submitMessage(channelId, text, fileId, replyTo, thread = false) {
  const body = { text };
  if (fileId) body.fileId = fileId;
  if (replyTo) body.replyTo = replyTo;
  const result = await api(`/api/channels/${encodeURIComponent(channelId)}/messages`, { method: 'POST', body });
  if (result?.message) {
    ingestMessage(result.message);
  }
  return result;
}

async function sendCurrentMessage() {
  const entry = currentChannelEntry();
  const input = $('#message-input');
  if (!entry || !input) return;
  const channelId = entry.channel.id;
  const text = input.value.trim();
  const file = pendingFileFor(false);
  const editing = state.ui.editing?.channelId === channelId ? state.ui.editing : null;
  const reply = state.ui.replyTo?.channelId === channelId ? state.ui.replyTo : null;
  if (!text && !file && !editing) return;
  if (editing && !text && !editing.message.file) {
    toast('A message cannot be empty.', 'warn');
    return;
  }
  input.disabled = true;
  try {
    if (editing) {
      const result = await api(`/api/messages/${editing.message.id}`, { method: 'PATCH', body: { text } });
      if (result?.message) ingestMessage(result.message);
      state.ui.editing = null;
      state.ui.drafts.set(channelId, '');
      input.value = '';
      renderMessages({ preserveScroll: true });
      renderComposer();
      toast('Message edited.', 'success');
    } else {
      const result = await submitMessage(channelId, text, file?.id || null, reply?.message.id || null, false);
      state.ui.drafts.set(channelId, '');
      state.ui.replyTo = null;
      setPendingFile(false, null);
      input.value = '';
      if (result?.message) {
        renderMessages({ scrollToBottom: true });
      }
      renderComposer();
      markChannelRead(channelId);
    }
  } catch (error) {
    toast(error.message, 'error');
    input.disabled = false;
    input.focus();
  }
}

async function sendThreadMessage() {
  const thread = state.activeThreadId ? findChannel(state.activeThreadId)?.channel : null;
  const input = $('#thread-input');
  if (!thread || !input) return;
  const text = input.value.trim();
  const file = pendingFileFor(true);
  const editing = state.ui.editing?.channelId === thread.id ? state.ui.editing : null;
  const reply = state.ui.replyTo?.channelId === thread.id ? state.ui.replyTo : null;
  if (!text && !file && !editing) return;
  input.disabled = true;
  try {
    if (editing) {
      const result = await api(`/api/messages/${editing.message.id}`, { method: 'PATCH', body: { text } });
      if (result?.message) ingestMessage(result.message);
      state.ui.editing = null;
      state.ui.drafts.set(thread.id, '');
      input.value = '';
      renderThreadMessages({ preserveScroll: true });
      renderThreadComposer();
    } else {
      const result = await submitMessage(thread.id, text, file?.id || null, reply?.message.id || null, true);
      state.ui.drafts.set(thread.id, '');
      state.ui.replyTo = null;
      setPendingFile(true, null);
      input.value = '';
      if (result?.message) renderThreadMessages({ scrollToBottom: true });
      renderThreadComposer();
      markChannelRead(thread.id);
    }
  } catch (error) {
    toast(error.message, 'error');
    input.disabled = false;
    input.focus();
  }
}

function cancelComposerContext() {
  const channelId = state.activeChannelId;
  if (state.ui.editing?.channelId === channelId) state.ui.editing = null;
  if (state.ui.replyTo?.channelId === channelId) state.ui.replyTo = null;
  renderComposer();
}

function cancelThreadContext() {
  const channelId = state.activeThreadId;
  if (state.ui.editing?.channelId === channelId) state.ui.editing = null;
  if (state.ui.replyTo?.channelId === channelId) state.ui.replyTo = null;
  renderThreadComposer();
}

function openComposerFilePicker(thread = false, accept = '') {
  const input = thread ? $('#thread-composer-file') : $('#composer-file');
  if (!input) return;
  input.accept = accept;
  input.click();
}

/* ================================ actions ================================ */

function refreshMessageView(channelId) {
  if (state.activeThreadId === channelId) renderThreadMessages({ preserveScroll: true });
  else if (state.activeChannelId === channelId && state.route.kind !== 'thread') renderMessages({ preserveScroll: true });
}

async function toggleReaction(message, emoji) {
  if (!message || message.deleted) return;
  const mine = (message.reactions || []).some((reaction) => reaction.emoji === emoji && reaction.me);
  try {
    let result;
    if (mine) {
      result = await api(`/api/messages/${message.id}/reactions?emoji=${encodeURIComponent(emoji)}`, { method: 'DELETE' });
    } else {
      result = await api(`/api/messages/${message.id}/reactions`, { method: 'POST', body: { emoji } });
    }
    if (Array.isArray(result?.reactions)) message.reactions = result.reactions;
    refreshMessageView(message.channelId);
  } catch (error) {
    toast(error.message, 'error');
  }
}

function beginReply(message) {
  if (!message || message.deleted) return;
  state.ui.editing = null;
  state.ui.replyTo = { message, channelId: message.channelId };
  if (message.channelId === state.activeThreadId) {
    renderThreadComposer();
    setTimeout(() => $('#thread-input')?.focus(), 30);
  } else {
    renderComposer();
    setTimeout(() => $('#message-input')?.focus(), 30);
  }
}

function beginEditing(message) {
  if (!message || message.deleted || message.senderId !== state.me?.id) return;
  state.ui.replyTo = null;
  state.ui.editing = { message, channelId: message.channelId };
  if (message.channelId === state.activeThreadId) {
    renderThreadComposer();
    setTimeout(() => {
      const input = $('#thread-input');
      input?.focus();
      input?.setSelectionRange(input.value.length, input.value.length);
    }, 30);
  } else {
    renderComposer();
    setTimeout(() => {
      const input = $('#message-input');
      input?.focus();
      input?.setSelectionRange(input.value.length, input.value.length);
    }, 30);
  }
}

async function deleteMessage(message) {
  if (!message || message.deleted) return;
  const ok = await confirmDialog({
    title: 'Delete message',
    message: 'This message will be permanently removed for everyone.',
    confirmLabel: 'Delete',
    danger: true,
  });
  if (!ok) return;
  try {
    const result = await api(`/api/messages/${message.id}`, { method: 'DELETE' });
    if (result?.message) ingestMessage(result.message);
    if (state.ui.editing?.message.id === message.id) state.ui.editing = null;
    refreshMessageView(message.channelId);
    toast('Message deleted.', 'success');
  } catch (error) {
    toast(error.message, 'error');
  }
}

async function togglePinMessage(message) {
  if (!message || message.deleted) return;
  try {
    const result = await api(`/api/messages/${message.id}/pin`, { method: 'POST', body: {} });
    message.pinned = Boolean(result?.pinned);
    refreshMessageView(message.channelId);
    toast(result?.pinned ? 'Message pinned.' : 'Message unpinned.', 'success');
  } catch (error) {
    toast(error.message, 'error');
  }
}

function messageChannelLink(message) {
  const entry = findChannel(message.channelId);
  const channel = entry?.channel;
  if (!channel?.guildId) return `${location.origin}/#/dm/${encodeURIComponent(message.channelId)}`;
  if (channel.type === 'thread') {
    return `${location.origin}/#/g/${encodeURIComponent(channel.guildId)}/th/${encodeURIComponent(channel.id)}/${encodeURIComponent(channel.parentChannelId || '')}`;
  }
  return `${location.origin}/#/g/${encodeURIComponent(channel.guildId)}/ch/${encodeURIComponent(channel.id)}`;
}

function openMessageMenu(message, anchor) {
  if (!message) return;
  const entry = findChannel(message.channelId);
  const guild = entry?.guild || null;
  const channel = entry?.channel;
  const isOwn = message.senderId === state.me?.id;
  const canManage = Boolean(guild?.isAdmin) || isOwn;
  const rect = anchor?.getBoundingClientRect?.() || { left: 80, bottom: 200, right: 120 };
  const items = [
    { label: 'Reply', icon: 'reply', onClick: () => beginReply(message) },
    { label: 'Add reaction', icon: 'smile', onClick: () => openEmojiPicker(anchor, (emoji) => toggleReaction(message, emoji)) },
    { label: 'Copy text', icon: 'copy', onClick: () => copyText(message.text || message.file?.name || '', 'Message copied.') },
    { label: 'Copy link', icon: 'link', onClick: () => copyText(messageChannelLink(message), 'Message link copied.') },
  ];
  if (!message.deleted) {
    items.push({ separator: true });
    if (isOwn) items.push({ label: 'Edit message', icon: 'edit', onClick: () => beginEditing(message) });
    if (channel?.type === 'text' && channel.guildId) {
      items.push({ label: 'Create thread', icon: 'thread', onClick: () => openCreateThread(message, channel.id) });
    }
    if (canManage) {
      items.push({ label: message.pinned ? 'Unpin message' : 'Pin message', icon: 'pin', onClick: () => togglePinMessage(message) });
    }
    if (canManage) {
      items.push({ separator: true });
      items.push({ label: 'Delete message', icon: 'trash', danger: true, onClick: () => deleteMessage(message) });
    }
  }
  openContextMenu(rect.left, rect.bottom + 5, items);
}

/* ================================= threads =============================== */

async function ensureThreadParent(threadEntry) {
  const thread = threadEntry.channel;
  if (!thread.parentMessageId) return null;
  if (thread.parentMessage) return thread.parentMessage;
  const parentId = thread.parentChannelId;
  if (!parentId) return null;
  const local = (state.messages.get(parentId) || []).find((message) => message.id === thread.parentMessageId);
  if (local) {
    thread.parentMessage = local;
    return local;
  }
  try {
    const data = await api(`/api/channels/${encodeURIComponent(parentId)}/messages?limit=100&before=${thread.parentMessageId + 1}`);
    const parentMessage = (data.messages || []).find((message) => message.id === thread.parentMessageId)
      || (data.messages || []).slice(-1)[0]
      || null;
    if (parentMessage) thread.parentMessage = parentMessage;
    return parentMessage;
  } catch {
    return null;
  }
}

function threadParentHtml(message) {
  if (!message) return '';
  return `
    <div class="thread-parent">
      <div class="row" style="gap:9px;align-items:flex-start">
        ${avatarHtml(message.sender, 'sm')}
        <div class="grow" style="min-width:0">
          <div class="row" style="gap:6px;align-items:baseline">
            <span style="font-size:12.5px;font-weight:750">${esc(message.sender?.name || 'Unknown')}</span>
            <span class="msg-time">${formatFullTime(message.sentAt)}</span>
          </div>
          <div class="msg-text" style="font-size:12.5px">${renderMarkdown(message.text || '', { guild: findGuild(message.guildId) })}</div>
          ${message.file ? attachmentHtml(message.file) : ''}
        </div>
      </div>
    </div>
  `;
}

function threadPanelHtml(entry, parentMessage) {
  const thread = entry.channel;
  const guild = entry.guild;
  return `
    <div class="thread-head">
      <button type="button" class="icon-btn thread-back" data-action="close-thread" title="Back">${icon('arrow-left')}</button>
      <span class="chat-head-icon">${icon('thread', 'icon-lg')}</span>
      <div class="grow" style="min-width:0">
        <div class="th-title">${esc(thread.name)}</div>
        <div class="th-sub">Thread in #${esc(findChannel(thread.parentChannelId)?.channel?.name || 'channel')}${guild ? ` · ${esc(guild.name)}` : ''}</div>
      </div>
      <button type="button" class="icon-btn" data-action="open-threads" title="All threads">${icon('grid')}</button>
      <button type="button" class="icon-btn" data-action="close-thread" title="Close thread">${icon('close')}</button>
    </div>
    <div class="thread-body" id="thread-message-body">
      ${threadParentHtml(parentMessage)}
      <div id="thread-message-list"></div>
    </div>
    <div class="thread-composer" id="thread-composer-area"></div>
  `;
}

function renderThreadMessages(options = {}) {
  const threadId = state.activeThreadId;
  if (!threadId) return;
  const entry = findChannel(threadId);
  const container = $('#thread-message-list');
  if (!entry || !container) return;
  const body = $('#thread-message-body');
  const previousHeight = body?.scrollHeight || 0;
  const previousTop = body?.scrollTop || 0;
  const wasNearBottom = body ? body.scrollHeight - body.scrollTop - body.clientHeight < 100 : true;
  container.innerHTML = messagesHtml(threadId, entry, { thread: true });
  if (options.scrollToBottom || (wasNearBottom && !options.preserveScroll)) {
    if (body) body.scrollTop = body.scrollHeight;
  } else if (options.preserveScroll && body) {
    body.scrollTop = previousTop + (body.scrollHeight - previousHeight);
  }
  renderThreadTyping();
}

async function openThreadPanel(threadId, options = {}) {
  let entry = findChannel(threadId);
  if (!entry) {
    try {
      const data = await api(`/api/channels/${encodeURIComponent(threadId)}`);
      if (!data?.channel) throw new Error('Thread not found.');
      entry = registerThread(data.channel, findGuild(data.channel.guildId));
    } catch (error) {
      toast(error.message, 'error');
      if (state.route.kind === 'thread') goToChannel(state.route.channelId || '');
      return;
    }
  }
  state.activeThreadId = threadId;
  state.ui.replyTo = null;
  state.ui.editing = null;
  setPendingFile(true, null);
  setPendingUpload(true, null);
  const panel = $('#thread-panel');
  if (!panel) return;
  panel.classList.remove('hidden');
  if (options.load !== false) {
    panel.innerHTML = threadPanelHtml(entry, entry.channel.parentMessage || null);
  }
  const parentMessage = await ensureThreadParent(entry);
  panel.innerHTML = threadPanelHtml(entry, parentMessage);
  renderThreadComposer();
  if (!state.messages.has(threadId)) {
    const list = $('#thread-message-list');
    if (list) list.innerHTML = '<div class="thread-empty">Loading replies…</div>';
    try {
      const data = await api(`/api/channels/${encodeURIComponent(threadId)}/messages?limit=50`);
      state.messages.set(threadId, data.messages || []);
      state.hasMore.set(threadId, Boolean(data.hasMore));
    } catch (error) {
      if (list) list.innerHTML = `<div class="thread-empty">${esc(error.message)}</div>`;
      return;
    }
  }
  renderThreadMessages({ scrollToBottom: true });
  renderThreadComposer();
  markChannelRead(threadId);
}

function closeThreadPanel(options = {}) {
  const panel = $('#thread-panel');
  const threadId = state.activeThreadId;
  const entry = threadId ? findChannel(threadId) : null;
  const parentChannelId = entry?.channel?.parentChannelId || state.route.channelId;
  const guildId = entry?.channel?.guildId || state.route.guildId;
  state.activeThreadId = null;
  panel?.classList.add('hidden');
  if (panel) panel.innerHTML = '';
  if (state.ui.replyTo?.channelId === threadId) state.ui.replyTo = null;
  if (state.ui.editing?.channelId === threadId) state.ui.editing = null;
  setPendingFile(true, null);
  setPendingUpload(true, null);
  if (!options.silent && state.route.kind === 'thread') {
    navigate({ kind: 'guild', guildId, channelId: parentChannelId });
  }
  renderComposer();
}

function openCreateThread(message = null, parentChannelId = null) {
  let channelId = parentChannelId || (message ? message.channelId : state.activeChannelId);
  let parentEntry = channelId ? findChannel(channelId) : null;
  if (parentEntry?.channel?.type === 'thread') {
    channelId = parentEntry.channel.parentChannelId;
    parentEntry = findChannel(channelId);
  }
  if (!parentEntry || parentEntry.channel.type === 'voice') {
    toast('Threads need a text channel.', 'warn');
    return;
  }
  const fallback = message ? shortPreview(message.text || (message.file ? message.file.name : 'New thread'), 50) : '';
  openModal(modalShell({
    title: 'Create a thread',
    subtitle: 'A focused side conversation, attached to this channel.',
    body: `
      <form id="create-thread-form" class="auth-form">
        ${formField('Thread name', 'name', { value: fallback, maxLength: 64, placeholder: 'What is this about?', required: true })}
        ${message ? `<div class="settings-note">${icon('reply', 'icon-sm')} Starting from ${esc(message.sender?.name || 'a message')}: “${esc(shortPreview(message.text || (message.file ? message.file.name : ''), 120))}”</div>` : ''}
      </form>
    `,
    footer: `
      <button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button>
      <button type="submit" form="create-thread-form" class="btn btn-primary">Create thread</button>
    `,
  }), {
    onMount: (modal) => {
      modal.querySelector('#create-thread-form')?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const values = formValues(event.currentTarget);
        const button = modal.querySelector('.modal-foot .btn-primary');
        button.disabled = true;
        try {
          const result = await api(`/api/channels/${encodeURIComponent(channelId)}/threads`, { method: 'POST', body: {
            name: values.name,
            messageId: message?.id || null,
          } });
          if (result?.thread) {
            registerThread(result.thread, parentEntry.guild);
            if (result.parentMessage) result.thread.parentMessage = result.parentMessage;
          }
          closeModal();
          if (result?.thread) navigate({
            kind: 'thread',
            guildId: parentEntry.guild?.id || parentEntry.channel.guildId,
            channelId,
            threadId: result.thread.id,
          });
          toast('Thread created.', 'success');
        } catch (error) { toast(error.message, 'error'); button.disabled = false; }
      });
    },
  });
}

async function openThreads(channelId = routeChannelId()) {
  const entry = findChannel(channelId);
  const channel = entry?.channel;
  if (!channel || channel.type === 'thread') return;
  let threads = [];
  try {
    const data = await api(`/api/channels/${encodeURIComponent(channel.id)}/threads`);
    threads = data.threads || [];
  } catch (error) {
    toast(error.message, 'error');
    return;
  }
  openModal(`
    <div class="modal-head">
      <div class="grow"><h3>Threads in #${esc(channel.name)}</h3><p>Side conversations, kept close to the source.</p></div>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${icon('close')}</button>
    </div>
    <div class="modal-body" style="padding-top:6px">
      <button type="button" class="btn btn-primary btn-sm" id="new-thread-button" style="margin-bottom:12px">${icon('plus', 'icon-sm')} New thread</button>
      ${threads.length ? threads.map((thread, index) => `
        <button type="button" class="thread-list-item" data-thread-index="${index}">
          ${thread.participants?.[0] ? avatarHtml(thread.participants[0], 'sm') : `<span class="thread-li-icon">${icon('thread')}</span>`}
          <span class="thread-li-body">
            <span class="thread-li-title">${esc(thread.name)}</span>
            <span class="thread-li-sub">${thread.messageCount} ${thread.messageCount === 1 ? 'reply' : 'replies'}${thread.lastMessage ? ` · ${esc(shortPreview(thread.lastMessage.text || 'Attachment', 80))}` : ''}</span>
            <span class="thread-li-meta">${thread.lastMessage?.sentAt ? `Active ${relativeTime(thread.lastMessage.sentAt)}` : `Started ${relativeTime(thread.createdAt)}`} · #${esc(channel.name)}</span>
          </span>
        </button>
      `).join('') : '<div class="thread-empty">No threads yet. Start one from any message, or with the button above.</div>'}
    </div>
  `, {
    className: 'wide',
    onMount: (modal) => {
      modal.querySelector('#new-thread-button')?.addEventListener('click', () => {
        closeModal();
        openCreateThread(null, channel.id);
      });
      modal.querySelectorAll('[data-thread-index]').forEach((button) => {
        button.addEventListener('click', () => {
          const thread = threads[Number(button.dataset.threadIndex)];
          if (!thread) return;
          registerThread(thread, entry.guild);
          closeModal();
          navigate({
            kind: 'thread',
            guildId: entry.guild?.id || channel.guildId,
            channelId: channel.id,
            threadId: thread.id,
          });
        });
      });
    },
  });
}

async function jumpToMessage(channelId, messageId) {
  const isThreadTarget = findChannel(channelId)?.channel?.type === 'thread';
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const ready = isThreadTarget
      ? state.activeThreadId === channelId
      : state.activeChannelId === channelId && state.route.kind !== 'thread';
    if (ready) break;
    await sleep(120);
  }
  let list = state.messages.get(channelId) || [];
  if (!list.some((message) => message.id === messageId)) {
    try {
      const data = await api(`/api/channels/${encodeURIComponent(channelId)}/messages?limit=100&before=${messageId + 1}`);
      const older = data.messages || [];
      if (older.length) {
        const existing = new Map([...older, ...list].map((message) => [message.id, message]));
        state.messages.set(channelId, [...existing.values()].sort((a, b) => a.id - b.id));
      }
    } catch { /* fall through to scroll attempt */ }
    if (isThreadTarget) renderThreadMessages({ preserveScroll: true });
    else if (state.activeChannelId === channelId) renderMessages({ preserveScroll: true });
  }
  await sleep(70);
  const row = document.getElementById(`message-${messageId}`);
  if (!row) return;
  row.scrollIntoView({ block: 'center', behavior: 'smooth' });
  row.classList.add('highlight');
  setTimeout(() => row.classList.remove('highlight'), 2200);
}

/* ================================== pins ================================= */

async function openPins(channelId = routeChannelId()) {
  const entry = findChannel(channelId);
  const channel = entry?.channel;
  if (!channel) return;
  let messages = [];
  try {
    const data = await api(`/api/channels/${encodeURIComponent(channel.id)}/pins`);
    messages = data.messages || [];
  } catch (error) {
    toast(error.message, 'error');
    return;
  }
  openModal(`
    <div class="modal-head">
      <div class="grow"><h3>Pinned messages</h3><p>${messages.length} pinned in ${channel.guildId ? `#${esc(channel.name)}` : esc(channel.name)}.</p></div>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${icon('close')}</button>
    </div>
    <div class="modal-body" style="padding-top:6px">
      ${messages.length ? messages.map((message, index) => `
        <div class="pin-item" data-pin-index="${index}">
          ${avatarHtml(message.sender, 'sm')}
          <div class="grow" style="min-width:0">
            <div class="row" style="gap:6px;align-items:baseline">
              <strong style="font-size:12px">${esc(message.sender?.name || 'System')}</strong>
              <span class="msg-time">${formatFullTime(message.sentAt)}</span>
            </div>
            <div class="pin-text">${renderMarkdown(shortPreview(message.text || (message.file ? message.file.name : ''), 240), { guild: entry?.guild })}</div>
            <div class="settings-actions" style="margin-top:6px">
              <button type="button" class="btn btn-ghost btn-sm" data-jump-pin="${message.id}">${icon('arrow-left', 'icon-sm')} Jump</button>
              ${(message.senderId === state.me?.id || entry?.guild?.isAdmin) ? `<button type="button" class="btn btn-ghost btn-sm" data-unpin="${message.id}">Unpin</button>` : ''}
            </div>
          </div>
        </div>
      `).join('') : '<div class="thread-empty">Nothing pinned yet. Pin a message from its More menu.</div>'}
    </div>
  `, {
    className: 'wide',
    onMount: (modal) => {
      modal.querySelectorAll('[data-jump-pin]').forEach((button) => {
        button.addEventListener('click', () => {
          const id = Number(button.dataset.jumpPin);
          closeModal();
          jumpToMessage(channel.id, id);
        });
      });
      modal.querySelectorAll('[data-unpin]').forEach((button) => {
        button.addEventListener('click', async () => {
          const id = Number(button.dataset.unpin);
          const message = messages.find((candidate) => candidate.id === id);
          if (!message) return;
          try {
            await api(`/api/messages/${id}/pin`, { method: 'POST', body: {} });
            message.pinned = false;
            button.closest('.pin-item')?.remove();
            refreshMessageView(channel.id);
            if (!modal.querySelector('.pin-item')) {
              modal.querySelector('.modal-body').innerHTML = '<div class="thread-empty">No pinned messages remain.</div>';
            }
            toast('Message unpinned.', 'success');
          } catch (error) { toast(error.message, 'error'); }
        });
      });
    },
  });
}

/* =============================== emoji picker ============================ */

let emojiPickerOutside = null;

function openEmojiPicker(anchor, onPick, options = {}) {
  ensureChatUiState();
  const root = $('#emoji-root');
  if (!root) return;
  closeEmojiPicker();
  const picker = {
    onPick,
    tab: state.emojis.length ? 'custom' : 'smileys',
    query: '',
    anchor,
  };
  state.ui.picker = picker;
  root.innerHTML = `
    <div class="emoji-pop" id="emoji-pop" role="dialog" aria-label="Emoji picker">
      <input type="search" class="emoji-search" id="emoji-search" placeholder="Filter custom emoji" autocomplete="off">
      <div class="emoji-tabs" id="emoji-tabs">
        ${state.emojis.length ? `<button type="button" class="emoji-tab active" data-emoji-tab="custom" title="Custom">${icon('sparkles', 'icon-sm')}</button>` : ''}
        ${EMOJI_CATEGORIES.map((category) => `<button type="button" class="emoji-tab ${picker.tab === category.id ? 'active' : ''}" data-emoji-tab="${category.id}" title="${esc(category.name)}">${category.icon}</button>`).join('')}
      </div>
      <div class="emoji-scroll" id="emoji-scroll"></div>
      <div class="emoji-foot">${icon('sparkles', 'icon-sm')} All emoji unlocked · custom emoji are free</div>
    </div>
  `;
  const pop = root.querySelector('#emoji-pop');
  renderEmojiPickerBody();
  positionNear(anchor, pop, { above: true, alignRight: true, width: 340, height: 410 });
  root.querySelector('#emoji-search').addEventListener('input', (event) => {
    picker.query = event.target.value.trim().toLowerCase();
    renderEmojiPickerBody();
  });
  root.querySelector('#emoji-tabs').addEventListener('click', (event) => {
    const button = event.target.closest('[data-emoji-tab]');
    if (!button) return;
    picker.tab = button.dataset.emojiTab;
    picker.query = '';
    const search = root.querySelector('#emoji-search');
    if (search) search.value = '';
    root.querySelectorAll('[data-emoji-tab]').forEach((candidate) => candidate.classList.toggle('active', candidate === button));
    renderEmojiPickerBody();
  });
  root.querySelector('#emoji-scroll').addEventListener('click', (event) => {
    const button = event.target.closest('[data-emoji-value]');
    if (!button) return;
    event.preventDefault();
    const value = button.dataset.emojiValue;
    closeEmojiPicker();
    if (typeof picker.onPick === 'function') picker.onPick(value);
  });
  emojiPickerOutside = (event) => {
    if (!pop.contains(event.target) && !event.target.closest('[data-action$="emoji"]')) closeEmojiPicker();
  };
  setTimeout(() => document.addEventListener('pointerdown', emojiPickerOutside), 20);
}

function renderEmojiPickerBody() {
  const root = $('#emoji-scroll');
  const picker = state.ui.picker;
  if (!root || !picker) return;
  if (picker.query) {
    const matches = state.emojis.filter((emoji) => emoji.name.includes(picker.query));
    root.innerHTML = `
      <div class="emoji-group-title">Custom emoji matching “${esc(picker.query)}”</div>
      ${matches.length ? `<div class="emoji-grid">${matches.map((emoji) => `
        <button type="button" class="emoji-btn" data-emoji-value=":${esc(emoji.name)}:" title=":${esc(emoji.name)}:">
          <img src="${esc(emoji.url)}" alt=":${esc(emoji.name)}:">
        </button>
      `).join('')}</div>` : '<div class="quick-empty">No custom emoji match that. Unicode search is not indexed — clear the field to browse.</div>'}
    `;
    return;
  }
  if (picker.tab === 'custom') {
    root.innerHTML = state.emojis.length ? `
      <div class="emoji-group-title">This server's emoji</div>
      <div class="emoji-grid">
        ${state.emojis.map((emoji) => `
          <button type="button" class="emoji-btn" data-emoji-value=":${esc(emoji.name)}:" title=":${esc(emoji.name)}:">
            <img src="${esc(emoji.url)}" alt=":${esc(emoji.name)}:">
          </button>
        `).join('')}
      </div>
    ` : '<div class="quick-empty">No custom emoji yet. Add some in Server Settings → Emoji.</div>';
    return;
  }
  const category = EMOJI_CATEGORIES.find((entry) => entry.id === picker.tab) || EMOJI_CATEGORIES[0];
  root.innerHTML = `
    <div class="emoji-group-title">${esc(category.name)}</div>
    <div class="emoji-grid">
      ${category.emojis.map((emoji) => `<button type="button" class="emoji-btn" data-emoji-value="${emoji}" title="${emoji}">${emoji}</button>`).join('')}
    </div>
  `;
}

function closeEmojiPicker() {
  const root = $('#emoji-root');
  if (root) root.innerHTML = '';
  state.ui.picker = null;
  if (emojiPickerOutside) {
    document.removeEventListener('pointerdown', emojiPickerOutside);
    emojiPickerOutside = null;
  }
  $$('.composer-emoji-btn.open').forEach((button) => button.classList.remove('open'));
}

function openComposerEmoji(thread = false) {
  const anchor = thread
    ? $('#thread-composer-box [data-action="thread-emoji"]')
    : $('#composer-box [data-action="composer-emoji"]');
  openEmojiPicker(anchor || (thread ? $('#thread-composer-area') : $('#composer-area')), (emoji) => {
    insertIntoComposer(emoji, thread);
  });
}

function insertIntoComposer(text, thread = false) {
  const input = thread ? $('#thread-input') : $('#message-input');
  if (!input) return;
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;
  input.value = `${input.value.slice(0, start)}${text}${input.value.slice(end)}`;
  const position = start + text.length;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.focus();
  input.setSelectionRange(position, position);
}

/* ================================ lightbox =============================== */

function openLightbox(url, name, kind = 'image') {
  const root = $('#lightbox');
  if (!root) return;
  const content = kind === 'video'
    ? `<video src="${esc(url)}" controls autoplay></video>`
    : `<img src="${esc(url)}" alt="${esc(name || '')}">`;
  root.innerHTML = `
    <button type="button" class="icon-btn lb-close" data-action="close-lightbox" title="Close">${icon('close')}</button>
    <a class="icon-btn lb-open" href="${esc(url)}" target="_blank" rel="noopener" title="Open original">${icon('download')}</a>
    ${content}
    <div class="lb-name">${esc(name || '')}</div>
  `;
  root.classList.remove('hidden');
  root.addEventListener('click', (event) => {
    if (event.target === root) closeLightbox();
  }, { once: true });
}

function closeLightbox() {
  const root = $('#lightbox');
  if (!root) return;
  root.classList.add('hidden');
  root.innerHTML = '';
}

/* =============================== realtime =============================== */

function onSocketMessage(event) {
  if (!event?.message) return;
  const channelId = event.channelId || event.message.channelId;
  const map = state.typing.get(channelId);
  if (map && event.message.senderId) map.delete(event.message.senderId);
  if (channelId === state.activeThreadId) {
    const body = $('#thread-message-body');
    const nearBottom = body ? body.scrollHeight - body.scrollTop - body.clientHeight < 160 : true;
    renderThreadMessages({ scrollToBottom: nearBottom });
  } else if (channelId === state.activeChannelId && state.route.kind !== 'thread') {
    const scroller = $('#message-scroller');
    const nearBottom = scroller ? scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 160 : true;
    renderMessages({ scrollToBottom: nearBottom, preserveScroll: !nearBottom });
  }
}

function onSocketMessageUpdate(event) {
  if (!event?.message) return;
  const channelId = event.channelId || event.message.channelId;
  if (channelId === state.activeThreadId) renderThreadMessages({ preserveScroll: true });
  else if (channelId === state.activeChannelId && state.route.kind !== 'thread') renderMessages({ preserveScroll: true });
}

function onSocketTyping(event) {
  if (!event?.channelId) return;
  if (event.channelId === state.activeThreadId) renderThreadTyping();
  else if (event.channelId === state.activeChannelId) renderTyping(event.channelId);
}

/* === APPEND === */

