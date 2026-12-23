'use strict';

/* ==========================================================================
   Lyra — voice
   Peer-to-peer WebRTC mesh with microphone, deafen, camera, screen share,
   speaking detection, and per-peer signaling over SSE + HTTP.
   ========================================================================== */

const voiceRuntime = {
  joining: false,
  remoteAudio: new Map(),
  remoteStreams: new Map(),
  videoElements: new Map(),
  pendingCandidates: new Map(),
  audioContext: null,
  analyser: null,
  speakingFrame: null,
  lastSpeaking: false,
  lastSpeakingSentAt: 0,
  pttHeld: false,
};

function voiceEntry(channelId = state.voice.channelId) {
  return channelId ? findChannel(channelId) : null;
}

function voiceIsSelf(participant) {
  return participant?.user?.id === state.me?.id;
}

function currentVideoTrack() {
  const screenTrack = state.voice.screenStream?.getVideoTracks?.().find((track) => track.readyState === 'live');
  if (screenTrack) return screenTrack;
  const cameraTrack = state.voice.cameraStream?.getVideoTracks?.().find((track) => track.readyState === 'live');
  return cameraTrack || null;
}

function currentLocalVideoStream() {
  if (state.voice.screenStream?.getVideoTracks?.().some((track) => track.readyState === 'live')) return state.voice.screenStream;
  if (state.voice.cameraStream?.getVideoTracks?.().some((track) => track.readyState === 'live')) return state.voice.cameraStream;
  return null;
}

function updateSelfParticipant(patch) {
  const self = (state.voice.participants || []).find(voiceIsSelf);
  if (self) Object.assign(self, patch);
}

function voiceParticipantName(participant) {
  const user = participant?.user;
  if (!user) return 'Someone';
  if (user.id === state.me?.id) return `${user.name} (you)`;
  return user.name;
}

/* ============================== rendering =============================== */

function renderVoiceDock() {
  const dock = $('#voice-dock');
  if (!dock) return;
  const channelId = state.voice.channelId;
  if (!channelId) {
    dock.classList.add('hidden');
    dock.innerHTML = '';
    return;
  }
  const entry = voiceEntry(channelId);
  const channel = entry?.channel;
  const participants = state.voice.participants || [];
  const connected = !state.voice.connecting;
  const count = participants.length;
  dock.classList.remove('hidden');
  dock.innerHTML = `
    <div class="voice-dock-head">
      ${icon(connected ? 'volume' : 'refresh', 'icon-sm')}
      <span>${connected ? 'Voice connected' : 'Connecting'}</span>
      <span class="grow"></span>
      <button type="button" class="icon-btn" data-action="voice-leave" title="Disconnect">${icon('phone-off', 'icon-sm')}</button>
    </div>
    <div class="voice-dock-name">${esc(channel ? channel.name : 'Voice')}</div>
    <div class="voice-dock-sub">${connected ? `${count} ${count === 1 ? 'person' : 'people'} in call` : 'Requesting microphone…'}${state.voice.sharing ? ' · screen live' : state.voice.video ? ' · camera on' : ''}</div>
    <div class="voice-dock-people">
      ${participants.slice(0, 8).map((participant) => `
        <span class="vd-person ${participant.speaking ? 'speaking' : ''} ${participant.muted ? 'muted' : ''}" title="${esc(voiceParticipantName(participant))}${participant.muted ? ' · muted' : ''}">
          ${avatarHtml(participant.user, 'xs')}
          ${participant.muted ? `<span class="vd-mute">${icon('mic-off', 'icon-sm')}</span>` : ''}
        </span>
      `).join('')}
      ${count > 8 ? `<span class="vd-more">+${count - 8}</span>` : ''}
    </div>
    <div class="voice-dock-actions">
      <button type="button" class="icon-btn ${state.voice.muted ? 'danger' : ''}" data-action="voice-mute" title="${state.voice.muted ? 'Unmute' : 'Mute'}">${icon(state.voice.muted ? 'mic-off' : 'mic')}</button>
      <button type="button" class="icon-btn ${state.voice.deafened ? 'danger' : ''}" data-action="voice-deafen" title="${state.voice.deafened ? 'Undeafen' : 'Deafen'}">${icon(state.voice.deafened ? 'headphones-off' : 'headphones')}</button>
      <button type="button" class="icon-btn ${state.voice.video ? 'active' : ''}" data-action="voice-camera" title="${state.voice.video ? 'Stop camera' : 'Start camera'}">${icon(state.voice.video ? 'video-off' : 'video')}</button>
      <button type="button" class="icon-btn ${state.voice.sharing ? 'active' : ''}" data-action="voice-screen" title="${state.voice.sharing ? 'Stop sharing' : 'Share screen'}">${icon('screen')}</button>
    </div>
  `;
}

function voiceStageShell(stage) {
  if (stage.dataset.voiceStageReady === '1' && stage.querySelector('#voice-stage-body')) return;
  stage.innerHTML = `
    <div class="voice-stage-head">
      <span class="chat-head-icon">${icon('volume', 'icon-lg')}</span>
      <div>
        <div class="vs-title" id="voice-stage-title"></div>
        <div class="vs-status" id="voice-stage-status"></div>
      </div>
      <div class="vs-actions" id="voice-stage-actions"></div>
    </div>
    <div id="voice-stage-body">
      <div class="voice-screen-grid hidden" id="voice-screen-grid"></div>
      <div class="voice-participants" id="voice-stage-participants"></div>
      <div class="voice-call-note">${icon('shield', 'icon-sm')} Audio and video travel directly between peers. Nothing is recorded or relayed through Discord.</div>
    </div>
  `;
  stage.dataset.voiceStageReady = '1';
  stage.dataset.videoSignature = '';
}

function renderVoiceStage() {
  const stage = $('#voice-stage');
  if (!stage) return;
  const entry = currentChannelEntry();
  const channel = entry?.channel;
  if (!channel || channel.type !== 'voice' || state.voice.channelId !== channel.id) {
    stage.classList.add('hidden');
    stage.innerHTML = '';
    delete stage.dataset.voiceStageReady;
    delete stage.dataset.videoSignature;
    for (const video of voiceRuntime.videoElements.values()) {
      try { video.pause(); } catch { /* already detached */ }
    }
    return;
  }
  stage.classList.remove('hidden');
  voiceStageShell(stage);
  const participants = state.voice.participants || [];
  const videoParticipants = participants.filter((participant) => participant.sharing || participant.video);
  const connected = !state.voice.connecting;

  const title = $('#voice-stage-title');
  if (title) title.innerHTML = `${esc(channel.name)} <span class="tag">${state.voice.sharing ? 'SCREEN' : 'VOICE'}</span>`;
  const status = $('#voice-stage-status');
  if (status) status.textContent = connected ? `${participants.length} connected · peer-to-peer · 1080p60 ready` : 'Connecting to the call…';

  const actions = $('#voice-stage-actions');
  if (actions) {
    actions.innerHTML = `
      <button type="button" class="icon-btn ${state.voice.muted ? 'danger' : ''}" data-action="voice-mute" title="${state.voice.muted ? 'Unmute' : 'Mute'}">${icon(state.voice.muted ? 'mic-off' : 'mic')}</button>
      <button type="button" class="icon-btn ${state.voice.deafened ? 'danger' : ''}" data-action="voice-deafen" title="${state.voice.deafened ? 'Undeafen' : 'Deafen'}">${icon(state.voice.deafened ? 'headphones-off' : 'headphones')}</button>
      <button type="button" class="icon-btn ${state.voice.video ? 'active' : ''}" data-action="voice-camera" title="${state.voice.video ? 'Stop camera' : 'Start camera'}">${icon(state.voice.video ? 'video-off' : 'video')}</button>
      <button type="button" class="icon-btn ${state.voice.sharing ? 'active' : ''}" data-action="voice-screen" title="${state.voice.sharing ? 'Stop sharing' : 'Share screen'}">${icon('screen')}</button>
      <button type="button" class="btn btn-danger btn-sm" data-action="voice-leave">${icon('phone-off', 'icon-sm')} Leave</button>
    `;
  }

  const signature = videoParticipants
    .map((participant) => `${participant.user.id}:${participant.sharing ? 's' : ''}${participant.video ? 'v' : ''}`)
    .sort()
    .join('|');
  if (stage.dataset.videoSignature !== signature) {
    stage.dataset.videoSignature = signature;
    const grid = $('#voice-screen-grid');
    if (grid) {
      grid.classList.toggle('hidden', !videoParticipants.length);
      grid.innerHTML = videoParticipants.map((participant) => `
        <div class="voice-screen" data-voice-shell="${esc(participant.user.id)}">
          <span class="vs-label">${esc(participant.user.name)}${participant.sharing ? ' · screen' : ''}${voiceIsSelf(participant) ? ' · you' : ''}</span>
          ${voiceIsSelf(participant) ? '<span class="tag vs-local">PREVIEW</span>' : ''}
        </div>
      `).join('');
    }
  }

  const list = $('#voice-stage-participants');
  if (list) {
    list.innerHTML = participants.map((participant) => `
      <div class="voice-participant ${participant.speaking ? 'speaking' : ''}">
        <div class="vp-icons">
          ${participant.muted ? `<span class="muted" title="Muted">${icon('mic-off', 'icon-sm')}</span>` : ''}
          ${participant.deafened ? `<span title="Deafened">${icon('headphones-off', 'icon-sm')}</span>` : ''}
          ${participant.sharing ? `<span title="Sharing screen">${icon('screen', 'icon-sm')}</span>` : participant.video ? `<span title="Camera on">${icon('video', 'icon-sm')}</span>` : ''}
        </div>
        ${avatarHtml(participant.user, 'sm')}
        <span class="vp-name">${esc(voiceParticipantName(participant))}</span>
      </div>
    `).join('');
  }
  syncVoiceVideos();
}

function playVoiceVideo(video) {
  if (!video) return;
  video.muted = true;
  const attempt = () => { video.play().catch(() => {}); };
  if (video.dataset.voicePlayBound !== '1') {
    video.dataset.voicePlayBound = '1';
    video.addEventListener('canplay', attempt);
    video.addEventListener('loadeddata', attempt);
    video.addEventListener('click', attempt);
  }
  attempt();
  setTimeout(attempt, 350);
}

function syncVoiceVideos() {
  const stage = $('#voice-stage');
  if (!stage || stage.classList.contains('hidden')) return;
  const local = currentLocalVideoStream();
  const active = new Set();
  stage.querySelectorAll('[data-voice-shell]').forEach((shell) => {
    const userId = shell.dataset.voiceShell;
    const stream = userId === state.me?.id
      ? local
      : voiceRuntime.remoteStreams.get(userId) || null;
    if (!stream) return;
    active.add(userId);
    let video = voiceRuntime.videoElements.get(userId);
    if (!video) {
      video = document.createElement('video');
      video.autoplay = true;
      video.playsInline = true;
      video.muted = true;
      video.dataset.voiceVideo = userId;
      voiceRuntime.videoElements.set(userId, video);
    }
    if (video.parentElement !== shell) shell.prepend(video);
    if (video.srcObject !== stream) video.srcObject = stream;
    playVoiceVideo(video);
  });
  for (const [userId, video] of voiceRuntime.videoElements) {
    if (!active.has(userId) && !video.paused) {
      try { video.pause(); } catch { /* already detached */ }
      video.srcObject = null;
    }
  }
}

/* ============================== audio sink =============================== */

function attachRemoteAudio(userId, stream) {
  if (!userId || !stream) return;
  let audio = voiceRuntime.remoteAudio.get(userId);
  if (!audio) {
    audio = document.createElement('audio');
    audio.autoplay = true;
    audio.dataset.voiceUser = userId;
    $('#audio-root')?.appendChild(audio);
    voiceRuntime.remoteAudio.set(userId, audio);
  }
  if (audio.srcObject !== stream) audio.srcObject = stream;
  audio.muted = Boolean(state.voice.deafened);
  audio.play().catch(() => {});
}

function removeRemoteAudio(userId) {
  const audio = voiceRuntime.remoteAudio.get(userId);
  if (audio) {
    audio.pause();
    audio.srcObject = null;
    audio.remove();
    voiceRuntime.remoteAudio.delete(userId);
  }
  const video = voiceRuntime.videoElements.get(userId);
  if (video) {
    video.pause();
    video.srcObject = null;
    video.remove();
    voiceRuntime.videoElements.delete(userId);
  }
  voiceRuntime.remoteStreams.delete(userId);
}

function removeAllRemoteAudio() {
  for (const userId of [...voiceRuntime.remoteAudio.keys()]) removeRemoteAudio(userId);
  voiceRuntime.remoteStreams.clear();
}

function syncRemoteAudioMuted() {
  for (const audio of voiceRuntime.remoteAudio.values()) audio.muted = Boolean(state.voice.deafened);
}

function applyLocalAudioEnabled() {
  const enabled = !state.voice.muted && !state.voice.deafened;
  for (const track of state.voice.localStream?.getAudioTracks?.() || []) track.enabled = enabled;
}

/* ============================== signaling ================================ */

function makeVoicePeer(userId) {
  if (!userId || userId === state.me?.id || !state.voice.channelId) return null;
  const existing = state.voice.peers.get(userId);
  if (existing) return existing;
  if (typeof RTCPeerConnection !== 'function') {
    toast('This browser does not support WebRTC voice.', 'error');
    return null;
  }
  const pc = new RTCPeerConnection({ iceServers: state.voice.iceServers || [] });
  const peer = {
    userId,
    pc,
    videoSender: null,
    remoteStream: null,
    pendingCandidates: [],
    offerStarted: false,
  };
  state.voice.peers.set(userId, peer);

  for (const track of state.voice.localStream?.getAudioTracks?.() || []) {
    try { pc.addTrack(track, state.voice.localStream); } catch { /* track already added */ }
  }

  try {
    peer.videoSender = pc.addTransceiver('video', { direction: 'sendrecv' }).sender;
    const initialVideo = currentVideoTrack();
    if (initialVideo) peer.videoSender.replaceTrack(initialVideo).catch(() => {});
  } catch {
    peer.videoSender = null;
  }

  pc.onicecandidate = (event) => {
    if (!event.candidate) return;
    sendVoiceSignal(userId, { candidate: event.candidate.toJSON ? event.candidate.toJSON() : event.candidate });
  };

  pc.ontrack = (event) => {
    const stream = event.streams?.[0] || peer.remoteStream || new MediaStream();
    if (!event.streams?.[0] && !stream.getTracks().some((track) => track.id === event.track.id)) {
      stream.addTrack(event.track);
    }
    peer.remoteStream = stream;
    voiceRuntime.remoteStreams.set(userId, stream);
    attachRemoteAudio(userId, stream);
    syncVoiceVideos();
  };

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed') {
      try { pc.restartIce(); } catch { /* older browser */ }
      if (String(state.me?.id) < String(userId)) makeVoiceOffer(peer, true).catch(() => {});
    } else if (pc.connectionState === 'connected') {
      syncVoiceVideos();
    }
  };

  if (String(state.me?.id) < String(userId)) {
    makeVoiceOffer(peer).catch(() => {});
  }
  return peer;
}

async function makeVoiceOffer(peer, force = false) {
  if (!peer || !peer.pc || peer.pc.signalingState === 'closed') return;
  if (peer.offerStarted && !force) return;
  if (peer.pc.signalingState !== 'stable') return;
  peer.offerStarted = true;
  try {
    const offer = await peer.pc.createOffer();
    await peer.pc.setLocalDescription(offer);
    await sendVoiceSignal(peer.userId, { description: peer.pc.localDescription });
  } catch (error) {
    if (force) peer.offerStarted = false;
  }
}

async function sendVoiceSignal(target, data) {
  const channelId = state.voice.channelId;
  if (!channelId || !target) return;
  try {
    await api(`/api/voice/${encodeURIComponent(channelId)}/signal`, {
      method: 'POST',
      body: { target, data },
    });
  } catch { /* peer may have left */ }
}

async function flushVoiceCandidates(peer) {
  if (!peer?.pc?.remoteDescription) return;
  const queued = peer.pendingCandidates.splice(0);
  for (const candidate of queued) {
    try { await peer.pc.addIceCandidate(candidate); } catch { /* stale candidate */ }
  }
}

async function handleVoiceSignal(event) {
  if (!event?.fromUserId || event.channelId !== state.voice.channelId) return;
  const peer = makeVoicePeer(event.fromUserId);
  if (!peer) return;
  const data = event.data || {};
  try {
    if (data.description) {
      const description = data.description;
      if (description.type === 'offer') {
        await peer.pc.setRemoteDescription(description);
        await flushVoiceCandidates(peer);
        const answer = await peer.pc.createAnswer();
        await peer.pc.setLocalDescription(answer);
        await sendVoiceSignal(event.fromUserId, { description: peer.pc.localDescription });
      } else if (description.type === 'answer' && peer.pc.signalingState === 'have-local-offer') {
        await peer.pc.setRemoteDescription(description);
        await flushVoiceCandidates(peer);
      }
    }
    if (data.candidate) {
      if (peer.pc.remoteDescription) {
        await peer.pc.addIceCandidate(data.candidate).catch(() => {});
      } else {
        peer.pendingCandidates.push(data.candidate);
      }
    }
  } catch {
    // A glare or a peer leaving mid-negotiation should not break the call.
  }
}

function reconcileVoicePeers() {
  const expected = new Set((state.voice.participants || [])
    .map((participant) => participant.user?.id)
    .filter((userId) => userId && userId !== state.me?.id));
  for (const [userId, peer] of [...state.voice.peers]) {
    if (!expected.has(userId)) {
      try { peer.pc.close(); } catch { /* already closed */ }
      state.voice.peers.delete(userId);
      removeRemoteAudio(userId);
    }
  }
  for (const userId of expected) makeVoicePeer(userId);
  syncVoiceVideos();
}

/* ============================== speaking ================================= */

function startSpeakingDetection() {
  stopSpeakingDetection();
  const stream = state.voice.localStream;
  if (!stream) return;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  try {
    const context = new AudioContextClass();
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.65;
    source.connect(analyser);
    voiceRuntime.audioContext = context;
    voiceRuntime.analyser = analyser;
    const data = new Uint8Array(analyser.fftSize);
    const tick = () => {
      if (!voiceRuntime.analyser) return;
      voiceRuntime.analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (const sample of data) {
        const value = (sample - 128) / 128;
        sum += value * value;
      }
      const rms = Math.sqrt(sum / data.length);
      const sensitivity = Number(state.settings.inputSensitivity ?? 42);
      const threshold = 0.058 - (clamp(sensitivity, 0, 100) / 100) * 0.052;
      const wantsToTalk = state.settings.pushToTalk
        ? voiceRuntime.pttHeld
        : rms > threshold;
      const speaking = wantsToTalk && !state.voice.muted && !state.voice.deafened;
      if (speaking !== voiceRuntime.lastSpeaking) {
        voiceRuntime.lastSpeaking = speaking;
        state.voice.speaking = speaking;
        updateSelfParticipant({ speaking });
        if (Date.now() - voiceRuntime.lastSpeakingSentAt > 220) {
          voiceRuntime.lastSpeakingSentAt = Date.now();
          postVoiceState({ speaking }).catch(() => {});
        }
        renderVoiceDock();
        renderVoiceStage();
      }
      voiceRuntime.speakingFrame = requestAnimationFrame(tick);
    };
    tick();
  } catch {
    // Speaking detection is decorative; voice still works without it.
  }
}

function stopSpeakingDetection() {
  if (voiceRuntime.speakingFrame) cancelAnimationFrame(voiceRuntime.speakingFrame);
  voiceRuntime.speakingFrame = null;
  voiceRuntime.analyser = null;
  if (voiceRuntime.audioContext) {
    voiceRuntime.audioContext.close().catch(() => {});
    voiceRuntime.audioContext = null;
  }
  voiceRuntime.lastSpeaking = false;
}

function voicePushToTalk(held) {
  voiceRuntime.pttHeld = Boolean(held);
  if (!state.settings.pushToTalk || !state.voice.channelId) return;
  if (!held && state.voice.speaking) {
    state.voice.speaking = false;
    updateSelfParticipant({ speaking: false });
    postVoiceState({ speaking: false }).catch(() => {});
    renderVoiceDock();
    renderVoiceStage();
  }
}

/* ============================== operations =============================== */

async function postVoiceState(patch) {
  if (!state.voice.channelId) return null;
  return api(`/api/voice/${encodeURIComponent(state.voice.channelId)}/state`, {
    method: 'POST',
    body: patch,
  });
}

async function joinVoice(channelId = routeChannelId()) {
  const entry = voiceEntry(channelId);
  const channel = entry?.channel;
  if (!channel || channel.type !== 'voice') {
    toast('Pick a voice channel first.', 'warn');
    return;
  }
  if (state.voice.channelId === channelId) {
    if (state.route.kind !== 'guild' || state.route.channelId !== channelId) goToChannel(channelId);
    return;
  }
  if (voiceRuntime.joining) return;
  if (!navigator.mediaDevices?.getUserMedia) {
    toast('This browser cannot access a microphone.', 'error');
    return;
  }
  voiceRuntime.joining = true;
  if (state.voice.channelId) await leaveVoice(true);
  state.voice.connecting = true;
  state.voice.channelId = channelId;
  state.voice.guildId = channel.guildId || null;
  state.voice.participants = (channel.voice || []).slice();
  state.voice.muted = false;
  state.voice.deafened = false;
  state.voice.video = false;
  state.voice.sharing = false;
  state.voice.speaking = false;
  renderUserBar();
  renderVoiceDock();
  renderVoiceStage();
  if (state.route.channelId === channelId && typeof renderComposer === 'function') renderComposer();
  if (state.route.channelId !== channelId) goToChannel(channelId);
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: typeof micConstraints === 'function' ? await micConstraints() : true,
      video: false,
    });
    state.voice.localStream = stream;
    applyLocalAudioEnabled();
    const result = await api(`/api/voice/${encodeURIComponent(channelId)}/join`, { method: 'POST', body: {} });
    state.voice.participants = result?.participants || state.voice.participants;
    state.voice.iceServers = result?.iceServers || [];
    state.voice.connecting = false;
    if (state.route.channelId !== channelId) goToChannel(channelId);
    startSpeakingDetection();
    reconcileVoicePeers();
    renderUserBar();
    renderVoiceDock();
    renderVoiceStage();
    renderSidebar();
    toast(`Connected to ${channel.name}.`, 'success');
  } catch (error) {
    await cleanupVoice();
    toast(error.name === 'NotAllowedError'
      ? 'Microphone access was blocked. Allow it in your browser and try again.'
      : error.message || 'Could not join voice.', 'error');
  } finally {
    voiceRuntime.joining = false;
    state.voice.connecting = false;
    renderUserBar();
    renderVoiceDock();
    renderVoiceStage();
  }
}

async function leaveVoice(silent = false) {
  const channelId = state.voice.channelId;
  if (channelId) {
    try {
      await api(`/api/voice/${encodeURIComponent(channelId)}/leave`, { method: 'POST', body: {} });
    } catch { /* already disconnected */ }
  }
  await cleanupVoice();
  if (!silent && channelId) toast('Left the voice channel.', 'success');
}

async function cleanupVoice() {
  stopSpeakingDetection();
  for (const peer of state.voice.peers.values()) {
    try { peer.pc.close(); } catch { /* already closed */ }
  }
  state.voice.peers.clear();
  removeAllRemoteAudio();
  for (const video of voiceRuntime.videoElements.values()) {
    video.pause();
    video.srcObject = null;
    video.remove();
  }
  voiceRuntime.videoElements.clear();
  state.voice.sharing = false;
  state.voice.video = false;
  state.voice.connecting = false;
  state.voice.speaking = false;
  for (const stream of [state.voice.cameraStream, state.voice.screenStream, state.voice.localStream]) {
    for (const track of stream?.getTracks?.() || []) {
      try { track.stop(); } catch { /* stopped */ }
    }
  }
  state.voice.cameraStream = null;
  state.voice.screenStream = null;
  state.voice.localStream = null;
  state.voice.channelId = null;
  state.voice.guildId = null;
  state.voice.participants = [];
  state.voice.muted = false;
  state.voice.deafened = false;
  voiceRuntime.pttHeld = false;
  if (typeof renderUserBar === 'function') renderUserBar();
  renderVoiceDock();
  renderVoiceStage();
  if (typeof renderComposer === 'function') renderComposer();
  if (typeof renderSidebar === 'function') renderSidebar();
}

async function toggleVoiceMute(force) {
  if (!state.voice.channelId) {
    toast('Join a voice channel to use the microphone.', 'warn');
    return;
  }
  const muted = typeof force === 'boolean' ? force : !state.voice.muted;
  state.voice.muted = muted;
  if (!muted) state.voice.deafened = false;
  applyLocalAudioEnabled();
  syncRemoteAudioMuted();
  updateSelfParticipant({ muted, deafened: state.voice.deafened, speaking: false });
  state.voice.speaking = false;
  renderUserBar();
  renderVoiceDock();
  renderVoiceStage();
  try {
    await postVoiceState({ muted, deafened: state.voice.deafened, speaking: false });
  } catch { /* the next event will reconcile */ }
}

async function toggleVoiceDeafen(force) {
  if (!state.voice.channelId) {
    toast('Join a voice channel to deafen.', 'warn');
    return;
  }
  const deafened = typeof force === 'boolean' ? force : !state.voice.deafened;
  state.voice.deafened = deafened;
  state.voice.muted = deafened ? true : false;
  applyLocalAudioEnabled();
  syncRemoteAudioMuted();
  updateSelfParticipant({ muted: state.voice.muted, deafened, speaking: false });
  state.voice.speaking = false;
  renderUserBar();
  renderVoiceDock();
  renderVoiceStage();
  try {
    await postVoiceState({ muted: state.voice.muted, deafened, speaking: false });
  } catch { /* the next event will reconcile */ }
}

function applyVideoTrackToPeers() {
  const track = currentVideoTrack();
  for (const peer of state.voice.peers.values()) {
    if (!peer.videoSender) continue;
    peer.videoSender.replaceTrack(track).catch(() => {});
  }
}

async function toggleVoiceCamera() {
  if (!state.voice.channelId) {
    toast('Join a voice channel to use your camera.', 'warn');
    return;
  }
  if (state.voice.cameraStream) {
    for (const track of state.voice.cameraStream.getTracks()) track.stop();
    state.voice.cameraStream = null;
    state.voice.video = false;
    applyVideoTrackToPeers();
    renderVoiceDock();
    renderVoiceStage();
    postVoiceState({ video: false }).catch(() => {});
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
      audio: false,
    });
    state.voice.cameraStream = stream;
    state.voice.video = true;
    for (const track of stream.getVideoTracks()) {
      track.addEventListener('ended', () => {
        if (state.voice.cameraStream === stream) toggleVoiceCamera();
      }, { once: true });
    }
    applyVideoTrackToPeers();
    renderVoiceDock();
    renderVoiceStage();
    postVoiceState({ video: true }).catch(() => {});
  } catch (error) {
    toast(error.name === 'NotAllowedError' ? 'Camera access was blocked.' : 'Could not start the camera.', 'error');
  }
}

async function toggleVoiceScreen() {
  if (!state.voice.channelId) {
    toast('Join a voice channel to share your screen.', 'warn');
    return;
  }
  if (state.voice.screenStream) {
    for (const track of state.voice.screenStream.getTracks()) track.stop();
    state.voice.screenStream = null;
    state.voice.sharing = false;
    applyVideoTrackToPeers();
    renderVoiceDock();
    renderVoiceStage();
    postVoiceState({ sharing: false }).catch(() => {});
    return;
  }
  if (!navigator.mediaDevices?.getDisplayMedia) {
    toast('Screen sharing is not available in this browser.', 'warn');
    return;
  }
  const quality = String(state.settings.screenQuality) === '720'
    ? { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }
    : { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 60 } };
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: quality, audio: false });
    state.voice.screenStream = stream;
    state.voice.sharing = true;
    for (const track of stream.getVideoTracks()) {
      track.addEventListener('ended', () => {
        if (state.voice.screenStream === stream) toggleVoiceScreen();
      }, { once: true });
    }
    applyVideoTrackToPeers();
    renderVoiceDock();
    renderVoiceStage();
    postVoiceState({ sharing: true }).catch(() => {});
  } catch (error) {
    if (error.name !== 'NotAllowedError') toast('Could not share that screen.', 'error');
  }
}

/* =============================== realtime =============================== */

function onSocketVoiceState(event) {
  if (!event?.channelId) return;
  if (event.channelId === state.voice.channelId) {
    state.voice.participants = event.participants || [];
    const self = state.voice.participants.find(voiceIsSelf);
    if (self && !state.voice.connecting) {
      state.voice.muted = Boolean(self.muted);
      state.voice.deafened = Boolean(self.deafened);
      applyLocalAudioEnabled();
      syncRemoteAudioMuted();
    }
    if (!state.voice.connecting) reconcileVoicePeers();
  }
  if (typeof renderSidebar === 'function') renderSidebar();
  if (typeof renderRail === 'function') renderRail();
  if (typeof renderUserBar === 'function') renderUserBar();
  renderVoiceDock();
  renderVoiceStage();
}

function onSocketVoiceSignal(event) {
  handleVoiceSignal(event).catch(() => {});
}
