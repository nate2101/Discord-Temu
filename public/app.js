'use strict';

/* ==========================================================================
   Lyra — app
   Event wiring, delegated actions, keyboard shortcuts, and boot.
   ========================================================================== */

function actionTarget(event) {
  return event.target.closest?.('[data-action]') || null;
}

function isTypingTarget(target) {
  if (!target) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function mobileClosePanes() {
  const app = $('#app');
  app?.classList.remove('chat-open', 'home-open');
  state.ui.memberPaneOpen = false;
  if (typeof renderMembers === 'function') renderMembers();
}

function toggleMemberPane() {
  if (state.route.kind === 'home' || !currentChannelEntry()?.guild) return;
  const currentVisible = state.ui.memberPaneOpen === null || state.ui.memberPaneOpen === undefined
    ? window.innerWidth > 1060 && state.settings.showMembers !== false
    : Boolean(state.ui.memberPaneOpen);
  state.ui.memberPaneOpen = !currentVisible;
  if (state.ui.memberPaneOpen && state.settings.showMembers === false) {
    state.settings.showMembers = true;
    if (typeof saveSettings === 'function') saveSettings({ showMembers: true }).catch(() => {});
  }
  renderMembers();
}

function openFriendMenu(userId, anchor) {
  const user = findUser(userId);
  if (!user) return;
  const rect = anchor?.getBoundingClientRect?.() || { left: 80, bottom: 200 };
  const relationship = friendStatusOf(userId);
  const items = [
    { header: user.name },
    { label: 'Open profile', icon: 'users', onClick: () => openProfile(userId) },
    { label: 'Message', icon: 'message', onClick: async () => {
      try { await createOrOpenDm([userId]); } catch (error) { toast(error.message, 'error'); }
    } },
    { label: 'Copy username', icon: 'copy', onClick: () => copyText(`@${user.username}`, 'Username copied.') },
    { separator: true },
  ];
  if (relationship === 'incoming') {
    items.push({ label: 'Accept friend request', icon: 'check', onClick: () => acceptFriend(userId) });
  }
  if (relationship === 'outgoing') {
    items.push({ label: 'Cancel request', icon: 'x', onClick: () => removeFriend(userId, 'Friend request cancelled.') });
  }
  if (relationship === 'friends') {
    items.push({ label: 'Remove friend', icon: 'trash', danger: true, onClick: () => removeFriend(userId, 'Friend removed.') });
  }
  openContextMenu(rect.left, rect.bottom + 6, items);
}

async function acceptFriend(userId) {
  try {
    const result = await api(`/api/friends/${encodeURIComponent(userId)}/accept`, { method: 'POST', body: {} });
    if (result?.friends) state.friends = result.friends;
    rebuildIndexes();
    renderHome(state.route.kind === 'home' ? (state.route.tab || 'friends') : 'friends');
    renderSidebar();
    toast('Friend request accepted.', 'success');
  } catch (error) {
    toast(error.message, 'error');
  }
}

async function removeFriend(userId, message = 'Friend removed.') {
  const user = findUser(userId);
  const ok = await confirmDialog({
    title: 'Remove friend',
    message: `Remove <strong>${esc(user?.name || 'this person')}</strong> from your friends?`,
    confirmLabel: 'Remove',
    danger: true,
  });
  if (!ok) return;
  try {
    const result = await api(`/api/friends/${encodeURIComponent(userId)}`, { method: 'DELETE' });
    if (result?.friends) state.friends = result.friends;
    rebuildIndexes();
    if (state.route.kind === 'home') renderHome(state.route.tab || 'friends');
    renderSidebar();
    toast(message, 'success');
  } catch (error) {
    toast(error.message, 'error');
  }
}

function handleVoiceAction(action, target) {
  if (action === 'join-voice') {
    joinVoice(target?.dataset?.channelId || routeChannelId()).catch(() => {});
    return true;
  }
  if (action === 'leave-voice' || action === 'voice-leave') {
    leaveVoice().catch(() => {});
    return true;
  }
  if (action === 'voice-mute') {
    toggleVoiceMute();
    return true;
  }
  if (action === 'voice-deafen') {
    toggleVoiceDeafen();
    return true;
  }
  if (action === 'voice-camera') {
    toggleVoiceCamera();
    return true;
  }
  if (action === 'voice-screen') {
    toggleVoiceScreen();
    return true;
  }
  return false;
}

async function handleAction(event, target) {
  const action = target.dataset.action;
  const channelId = target.dataset.channelId || routeChannelId();

  if (handleVoiceAction(action, target)) return;

  switch (action) {
    case 'home':
      goHome('friends');
      return;
    case 'select-guild':
      goToGuild(target.dataset.guildId);
      return;
    case 'select-channel': {
      const entry = findChannel(target.dataset.channelId);
      if (!entry) return;
      if (entry.channel.type === 'voice') joinVoice(entry.channel.id).catch(() => {});
      else goToChannel(entry.channel.id);
      return;
    }
    case 'select-dm':
      goToChannel(target.dataset.dmId);
      return;
    case 'home-tab':
      goHome(target.dataset.tab || 'friends');
      return;
    case 'toggle-category': {
      const id = target.dataset.categoryId;
      if (!id) return;
      if (state.ui.sidebarCollapsed.has(id)) state.ui.sidebarCollapsed.delete(id);
      else state.ui.sidebarCollapsed.add(id);
      renderSidebar();
      return;
    }
    case 'back-to-sidebar':
      mobileClosePanes();
      return;
    case 'toggle-members':
      toggleMemberPane();
      return;
    case 'self-menu':
      openSelfMenu(target);
      return;
    case 'open-profile':
    case 'open-member':
      if (target.dataset.userId) openProfile(target.dataset.userId);
      return;
    case 'open-guild-menu':
      openGuildMenu(target.dataset.guildId || state.route.guildId, target);
      return;
    case 'open-channel-menu':
      openChannelMenu(channelId, target);
      return;
    case 'open-invite':
      openInviteModal(target.dataset.guildId || state.route.guildId);
      return;
    case 'create-channel':
      openCreateChannel(target.dataset.categoryId || '');
      return;
    case 'new-dm':
      openNewDm();
      return;
    case 'open-search':
      openSearch();
      return;
    case 'open-settings':
    case 'settings':
      openSettings(target.dataset.tab || 'account');
      return;
    case 'open-perks':
    case 'perks':
      openPerks();
      return;
    case 'open-threads':
      openThreads(channelId);
      return;
    case 'open-pins':
      openPins(channelId);
      return;
    case 'close-thread':
      closeThreadPanel();
      return;
    case 'join-guild':
    case 'open-join-guild':
      openJoinGuild();
      return;
    case 'create-guild':
    case 'open-create-guild':
      openCreateGuild();
      return;
    case 'friend-message': {
      try { await createOrOpenDm([target.dataset.userId]); } catch (error) { toast(error.message, 'error'); }
      return;
    }
    case 'friend-menu':
      openFriendMenu(target.dataset.userId, target);
      return;
    case 'friend-accept':
      acceptFriend(target.dataset.userId);
      return;
    case 'friend-decline':
    case 'friend-cancel':
      removeFriend(target.dataset.userId, action === 'friend-cancel' ? 'Friend request cancelled.' : 'Friend request ignored.');
      return;
    case 'load-older':
      loadOlderMessages();
      return;
    case 'send-message':
      if (!target.classList.contains('disabled')) sendCurrentMessage();
      return;
    case 'send-thread-message':
      if (!target.classList.contains('disabled')) sendThreadMessage();
      return;
    case 'upload-file':
      openComposerFilePicker(false);
      return;
    case 'thread-upload':
      openComposerFilePicker(true);
      return;
    case 'composer-gif':
      openComposerFilePicker(false, 'image/*');
      return;
    case 'thread-gif':
      openComposerFilePicker(true, 'image/*');
      return;
    case 'composer-emoji':
      openComposerEmoji(false);
      return;
    case 'thread-emoji':
      openComposerEmoji(true);
      return;
    case 'clear-upload':
      clearPendingUpload(false);
      return;
    case 'clear-thread-upload':
      clearPendingUpload(true);
      return;
    case 'cancel-composer-context':
      cancelComposerContext();
      return;
    case 'cancel-thread-context':
      cancelThreadContext();
      return;
    case 'quick-react': {
      const message = messageFromEventTarget(target);
      if (message) toggleReaction(message, target.dataset.emoji);
      return;
    }
    case 'toggle-reaction': {
      const message = messageFromEventTarget(target);
      if (message) toggleReaction(message, target.dataset.emoji);
      return;
    }
    case 'pick-reaction': {
      const message = messageFromEventTarget(target);
      if (message) openEmojiPicker(target, (emoji) => toggleReaction(message, emoji));
      return;
    }
    case 'reply-message': {
      const message = messageFromEventTarget(target);
      if (message) beginReply(message);
      return;
    }
    case 'message-menu': {
      const message = messageFromEventTarget(target);
      if (message) openMessageMenu(message, target);
      return;
    }
    case 'jump-reply': {
      const container = target.closest('[data-channel-id]');
      const current = activeMessageChannelId();
      const id = Number(target.dataset.messageId);
      const replyChannelId = container?.dataset?.channelId || current;
      if (replyChannelId && id) jumpToMessage(replyChannelId, id);
      return;
    }
    case 'lightbox':
      openLightbox(target.dataset.url, target.dataset.name, target.dataset.kind || 'image');
      return;
    case 'open-profile':
      if (target.dataset.userId) openProfile(target.dataset.userId);
      return;
    case 'mention':
      if (target.dataset.userId) openProfile(target.dataset.userId);
      return;
    case 'mention-everyone':
      toast('This mention goes to everyone in the channel.', 'info', { icon: 'at' });
      return;
    case 'channel-ref':
      if (target.dataset.channelId) goToChannel(target.dataset.channelId);
      return;
    case 'spoiler':
      target.classList.add('revealed');
      return;
    case 'close-modal':
      closeModal();
      return;
    case 'close-lightbox':
      closeLightbox();
      return;
    case 'open-threads':
      openThreads(channelId);
      return;
    default:
      break;
  }
}

function bindDelegatedActions() {
  document.addEventListener('click', (event) => {
    const target = actionTarget(event);
    if (!target) return;
    event.preventDefault();
    handleAction(event, target).catch((error) => {
      console.error(error);
      toast(error.message || 'That action could not be completed.', 'error');
    });
  });

  document.addEventListener('pointerdown', (event) => {
    if (!event.target.closest('.context-menu') && !event.target.closest('[data-action="message-menu"], [data-action="open-guild-menu"], [data-action="open-channel-menu"], [data-action="friend-menu"], [data-action="self-menu"]')) {
      closeContextMenu();
    }
    const app = $('#app');
    if (app?.classList.contains('member-open')) {
      if (!event.target.closest('#member-pane') && !event.target.closest('[data-action="toggle-members"]')) {
        state.ui.memberPaneOpen = false;
        renderMembers();
      }
    }
  }, true);

  document.addEventListener('click', (event) => {
    if (event.target.id === 'modal-root') closeModal();
    if (event.target.id === 'lightbox') closeLightbox();
    const quick = $('#quick-switch');
    if (quick && !quick.classList.contains('hidden') && !event.target.closest('.quick-box')) closeQuickSwitcher();
  });

  document.addEventListener('wheel', () => closeContextMenu(), { passive: true });
  window.addEventListener('resize', () => {
    if (!state.ready) return;
    renderMembers();
    renderVoiceStage();
  });
}

function bindKeyboard() {
  document.addEventListener('keydown', (event) => {
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();

    if (mod && !event.shiftKey && key === 'k') {
      event.preventDefault();
      if (!state.ready) return;
      const quick = $('#quick-switch');
      if (quick && !quick.classList.contains('hidden')) closeQuickSwitcher();
      else openQuickSwitcher();
      return;
    }

    if (mod && !event.shiftKey && key === 'f') {
      event.preventDefault();
      if (!state.ready) return;
      const existing = $('#global-search-input');
      if (existing) {
        existing.focus();
        existing.select();
      } else {
        openSearch();
      }
      return;
    }

    if (mod && event.shiftKey && key === 'm') {
      event.preventDefault();
      if (state.voice.channelId) toggleVoiceMute();
      return;
    }

    if (mod && event.shiftKey && key === 'd') {
      event.preventDefault();
      if (state.voice.channelId) toggleVoiceDeafen();
      return;
    }

    if (event.code === 'Space' && state.settings.pushToTalk && state.voice.channelId && !isTypingTarget(event.target) && !event.repeat) {
      event.preventDefault();
      voicePushToTalk(true);
      return;
    }

    if (event.key === 'Escape') {
      if (state.ui.picker) { closeEmojiPicker(); return; }
      const quick = $('#quick-switch');
      if (quick && !quick.classList.contains('hidden')) { closeQuickSwitcher(); return; }
      const lightbox = $('#lightbox');
      if (lightbox && !lightbox.classList.contains('hidden')) { closeLightbox(); return; }
      if ($('#context-root')?.children.length) { closeContextMenu(); return; }
      if (state.ui.modalOpen) { closeModal(); return; }
      if (state.activeThreadId) { closeThreadPanel(); return; }
      if (state.ui.replyTo || state.ui.editing) {
        if (state.route.kind === 'thread') cancelThreadContext();
        else cancelComposerContext();
        return;
      }
      if (window.innerWidth <= 820 && ($('#app')?.classList.contains('chat-open') || $('#app')?.classList.contains('home-open'))) {
        mobileClosePanes();
      }
    }
  });

  document.addEventListener('keyup', (event) => {
    if (event.code === 'Space') voicePushToTalk(false);
  });
}

function bindSessionLifecycle() {
  window.addEventListener('online', () => {
    if (state.ready) connectEvents();
  });
  window.addEventListener('offline', () => {
    state.connection = 'offline';
    if (typeof renderUserBar === 'function') renderUserBar();
  });
  window.addEventListener('beforeunload', () => {
    if (state.voice.channelId) {
      try {
        navigator.sendBeacon(
          `/api/voice/${encodeURIComponent(state.voice.channelId)}/leave`,
          new Blob(['{}'], { type: 'application/json' }),
        );
      } catch { /* best effort */ }
    }
  });
}

function bootLyra() {
  state.ui.lastChannelByGuild = state.ui.lastChannelByGuild || {};
  if (!(state.ui.drafts instanceof Map)) state.ui.drafts = new Map();
  bindDelegatedActions();
  bindKeyboard();
  bindSessionLifecycle();
  initCore().catch((error) => {
    console.error(error);
    showAuth();
    const subtitle = $('#auth-subtitle');
    if (subtitle) subtitle.textContent = error.message || 'The server is not reachable.';
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootLyra, { once: true });
} else {
  bootLyra();
}
