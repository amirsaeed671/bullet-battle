import { MAX_PLAYERS, OUTLAW_SLOTS, PHYSICS, BOT_DIFFICULTIES, DEFAULT_SETTINGS } from './constants.js';
import { sound } from './audio.js';
import { DuelPhysicsWorld } from './physics.js';
import { CyberWestRenderer } from './renderer.js';
import { PeerNetworkManager, ClientStateInterpolator, iceServersReady } from './network.js';

// DOM Elements
const canvas = document.getElementById('game-canvas');
const hudLayer = document.getElementById('hud-layer');
const scoreboardStrip = document.getElementById('scoreboard-strip');
const hudRoundBadge = document.getElementById('hud-round-badge');
const hudFireHint = document.getElementById('hud-fire-hint');
const killFeed = document.getElementById('kill-feed');
const toastBanner = document.getElementById('toast-banner');

const screenMenu = document.getElementById('screen-menu');
const screenLobby = document.getElementById('screen-lobby');
const screenVictory = document.getElementById('screen-victory');

const inputCallsign = document.getElementById('input-callsign');
const inputRoomCode = document.getElementById('input-room-code');
const btnMenuMute = document.getElementById('btn-menu-mute');
const btnHudMute = document.getElementById('btn-hud-mute');
const btnHudLeave = document.getElementById('btn-hud-leave');
const btnHudFullscreen = document.getElementById('btn-hud-fullscreen');
const appRoot = document.getElementById('app');
const canvasStage = document.getElementById('canvas-stage');

const btnQuickBot = document.getElementById('btn-quick-bot');
const btnHostRoom = document.getElementById('btn-host-room');
const btnJoinRoom = document.getElementById('btn-join-room');
const joinStatus = document.getElementById('join-status');

const lobbyRoomCode = document.getElementById('lobby-room-code');
const btnCopyCode = document.getElementById('btn-copy-code');
const btnCopyLink = document.getElementById('btn-copy-link');
const lobbyStatusDot = document.getElementById('lobby-status-dot');
const lobbyStatusText = document.getElementById('lobby-status-text');
const selectBroker = document.getElementById('select-broker');
const lobbySlotsGrid = document.getElementById('lobby-slots-grid');

const setRounds = document.getElementById('set-rounds');
const setFloor = document.getElementById('set-floor');
const setShield = document.getElementById('set-shield');
const setBotDiff = document.getElementById('set-bot-diff');

const btnLobbyBack = document.getElementById('btn-lobby-back');
const lobbyFooterHint = document.getElementById('lobby-footer-hint');
const btnStartMatch = document.getElementById('btn-start-match');

const victoryTitle = document.getElementById('victory-title');
const victorySubtitle = document.getElementById('victory-subtitle');
const victoryStandings = document.getElementById('victory-standings');
const btnVictoryRematch = document.getElementById('btn-victory-rematch');
const btnVictoryLobby = document.getElementById('btn-victory-lobby');
const btnVictoryMenu = document.getElementById('btn-victory-menu');

// Core Engine Instances
const renderer = new CyberWestRenderer(canvas);
const clientInterp = new ClientStateInterpolator();

let appState = 'menu'; // 'menu' | 'lobby' | 'playing' | 'victory'
let sessionMode = 'none'; // 'none' | 'solo' | 'host' | 'client'
let localSlot = 0;
let currentSettings = { ...DEFAULT_SETTINGS };
let lastRoster = [];
let snapshotTimer = 0;
let toastTimeout = null;
let hudDirtyTimer = 0;

const IS_TOUCH = window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;

// ============================================================================
// SIGNALING BROKER DETECTION
// The embedded /peerjs broker only exists when running `node server.js`.
// Static hosts (Vercel) can't run a WebSocket server, so fall back to PeerJS Cloud.
// ============================================================================
let embeddedBrokerAvailable = false;
const brokerReady = fetch('/api/health', { cache: 'no-store' })
  .then((r) => (r.ok ? r.json() : null))
  .then((j) => {
    embeddedBrokerAvailable = !!(j && j.webrtcSignaling);
  })
  .catch(() => {
    embeddedBrokerAvailable = false;
  })
  .finally(() => {
    net.embeddedAvailable = embeddedBrokerAvailable;
    const embeddedOpt = selectBroker.querySelector('option[value="embedded"]');
    if (!embeddedBrokerAvailable) {
      if (embeddedOpt) embeddedOpt.disabled = true;
      selectBroker.value = 'cloud';
    }
  });

function resolveBroker(requested) {
  if (requested === 'embedded' && !embeddedBrokerAvailable) return 'cloud';
  return requested || (embeddedBrokerAvailable ? 'embedded' : 'cloud');
}

// ============================================================================
// RESPONSIVE STAGE: fit 16:9 arena to screen; on touch devices held upright,
// rotate the arena 90deg so it fills the phone (works even with rotation lock on).
// ============================================================================
function fitStage() {
  const cs = getComputedStyle(appRoot);
  const vw = appRoot.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const vh = appRoot.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const inGame = appState === 'playing' || appState === 'victory';
  const rotate = IS_TOUCH && inGame && vh > vw;
  const availW = rotate ? vh : vw;
  const availH = rotate ? vw : vh;
  const w = Math.floor(Math.min(availW, (availH * 16) / 9));
  const h = Math.floor((w * 9) / 16);
  canvasStage.style.width = `${w}px`;
  canvasStage.style.height = `${h}px`;
  canvasStage.style.transform = rotate ? 'rotate(90deg)' : '';
  canvasStage.classList.toggle('rotated', rotate);
  renderer.resize(w);
}

let fitQueued = false;
function queueFit() {
  if (fitQueued) return;
  fitQueued = true;
  requestAnimationFrame(() => {
    fitQueued = false;
    fitStage();
  });
}

// Fullscreen + landscape lock on phones (Android Chrome supports lock; iOS ignores it,
// in which case the rotated stage above takes over).
function enterImmersive() {
  if (!IS_TOUCH) return;
  const el = document.documentElement;
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!document.fullscreenElement && !document.webkitFullscreenElement && req) {
    try {
      const p = req.call(el, { navigationUI: 'hide' });
      if (p && p.then) {
        p.then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
      }
    } catch (_) {}
  }
}

function toggleFullscreen() {
  if (document.fullscreenElement || document.webkitFullscreenElement) {
    (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
  } else {
    enterImmersive();
  }
}

// Restore saved player callsign
const savedName = localStorage.getItem('cyberwest_callsign');
if (savedName) {
  inputCallsign.value = savedName;
} else {
  const randSuffix = Math.floor(10 + Math.random() * 89);
  inputCallsign.value = `OUTLAW-${randSuffix}`;
}

inputCallsign.addEventListener('input', () => {
  const clean = inputCallsign.value.slice(0, 16);
  localStorage.setItem('cyberwest_callsign', clean);
  if (sessionMode === 'host' || sessionMode === 'client') {
    net.updateHostName(clean);
  }
});

// Toast Helper
function showToast(msg, duration = 2600) {
  toastBanner.textContent = msg;
  toastBanner.classList.remove('hidden');
  if (toastTimeout) clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    toastBanner.classList.add('hidden');
  }, duration);
}

// Kill-feed Helper
function pushKillFeed(killerName, killerColor, victimName, victimColor) {
  const el = document.createElement('div');
  el.className = 'kill-item';
  el.innerHTML = `<span style="color:${killerColor}">${escapeHtml(killerName)}</span> <span style="color:#fff">⚡</span> <span style="color:${victimColor}">${escapeHtml(victimName)}</span>`;
  killFeed.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3600);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// Authoritative Physics World (runs on Solo & WebRTC Host)
const world = new DuelPhysicsWorld((ev) => {
  handleGameEvent(ev);
  if (sessionMode === 'host') {
    net.broadcast({ t: 'ev', e: ev });
  }
});

// Process Gameplay Events (Audio + Visual FX + UI Banners)
function handleGameEvent(ev) {
  if (!ev) return;
  switch (ev.type) {
    case 'round_intro':
      renderer.clearEffects();
      hudRoundBadge.textContent = `ROUND ${ev.roundNumber}`;
      break;

    case 'countdown':
      sound.playCountdown(false);
      renderer.showBanner(String(ev.count), '#00f5ff', 0.58);
      break;

    case 'draw_release':
      sound.playCountdown(true);
      renderer.showBanner('DRAW!', '#ff2a85', 0.68);
      break;

    case 'shot':
      sound.playShot(ev.slot);
      renderer.spawnMuzzleFX(
        ev.muzzleX,
        ev.muzzleY,
        ev.ejectX,
        ev.ejectY,
        ev.angle,
        ev.flipY,
        ev.color
      );
      break;

    case 'dry_click':
      if (ev.slot === localSlot) {
        sound.playDryClick();
      }
      break;

    case 'overheat':
      sound.playDryClick();
      renderer.spawnBounceFX(ev.x, ev.y, 0, -1, '#ff3b30');
      if (ev.slot === localSlot) {
        renderer.showBanner('OVERHEAT!', '#ff3b30', 0.7);
      }
      break;

    case 'bounce':
      sound.playBounce(0.6);
      renderer.spawnBounceFX(ev.x, ev.y, ev.nx, ev.ny, ev.color);
      break;

    case 'portal_wrap':
      renderer.spawnBounceFX(ev.x, 42, 0, 1, ev.color);
      break;

    case 'clash':
      sound.playClash();
      renderer.spawnClashFX(ev.x, ev.y);
      break;

    case 'shield_hit':
      sound.playShieldHit();
      renderer.spawnBounceFX(ev.x, ev.y, 0, -1, '#ffffff');
      renderer.addShake(7);
      break;

    case 'eliminated':
      sound.playElimination();
      renderer.spawnEliminationFX(ev);
      pushKillFeed(ev.killerName, ev.killerColor, ev.victimName, ev.victimColor);
      break;

    case 'round_end':
      sound.playRoundWin();
      if (ev.winnerSlot === -1) {
        renderer.showBanner('DOUBLE KO!', '#ffb800', 1.9);
      } else {
        renderer.showBanner(`${ev.winnerName} SCORES!`, ev.winnerColor, 1.9);
      }
      refreshScoreboardHUD();
      break;

    case 'match_end':
      showVictoryModal(ev.winnerSlot);
      break;
  }
}

// PeerJS WebRTC Network Manager
const net = new PeerNetworkManager({
  onStatus(text, state) {
    if (joining) joinStatus.textContent = `${text} • Tap again to cancel`;
    lobbyStatusText.textContent = text;
    lobbyStatusDot.className = 'status-dot' + (state === 'connected' ? ' connected' : '');
  },
  onError(msg, duration = 4000) {
    showToast(`⚠ ${msg}`, duration);
  },
  onPeerJoined(info) {
    showToast(`⚡ ${info.name} joined via WebRTC!`);
  },
  onPeerLeft(info) {
    showToast(`${info.name} disconnected.`);
    if (sessionMode === 'host' && appState === 'playing') {
      const g = world.guns.find((item) => item.slot === info.slot);
      if (g && g.alive) {
        world.eliminateGun(g, null, g.x, g.y, 0, 0, 'DISCONNECTED');
      }
    }
  },
  onHostClosed() {
    returnToMainMenu();
  },
  onJoinedRoom({ slot, roomCode, lobby }) {
    if (sessionMode !== 'client') return;
    setJoining(false);
    localSlot = slot;
    lobbyRoomCode.textContent = roomCode;
    setScreen('lobby');
    renderLobbyUI(lobby);
    showToast(`Connected to Room ${roomCode} as Slot #${slot + 1}!`);
  },
  onLobbyUpdate(lobby) {
    currentSettings = { ...lobby.settings };
    renderLobbyUI(lobby);
  },
  onRemoteFire(slot) {
    if (sessionMode === 'host' && appState === 'playing') {
      world.tryFire(slot);
    }
  },
  onMatchStart(msg) {
    localSlot = net.localSlot;
    currentSettings = { ...msg.settings };
    lastRoster = msg.roster;
    clientInterp.setRoster(msg.roster);
    if (msg.initialState) {
      clientInterp.applySnapshot(msg.initialState);
    }
    killFeed.innerHTML = '';
    renderer.clearEffects();
    setScreen('playing');
    refreshScoreboardHUD();
  },
  onStateSnapshot(snap) {
    if (sessionMode === 'client') {
      clientInterp.applySnapshot(snap);
    }
  },
  onGameEvent(ev) {
    if (sessionMode === 'client') {
      handleGameEvent(ev);
    }
  },
  onReturnLobby(lobby) {
    setScreen('lobby');
    renderLobbyUI(lobby);
  }
});

// Screen Switcher
function setScreen(next) {
  appState = next;
  if (joining) setJoining(false);
  screenMenu.classList.toggle('hidden', next !== 'menu');
  screenLobby.classList.toggle('hidden', next !== 'lobby');
  screenVictory.classList.toggle('hidden', next !== 'victory');
  hudLayer.classList.toggle('hidden', next !== 'playing' && next !== 'victory');
  queueFit();

  if (next === 'playing') {
    hudFireHint.textContent = IS_TOUCH
      ? 'TAP ANYWHERE TO FIRE & RECOIL-FLIP'
      : 'CLICK • OR PRESS [SPACE] TO FIRE & RECOIL-FLIP';
    hudFireHint.style.opacity = '1';
    setTimeout(() => {
      if (appState === 'playing') hudFireHint.style.opacity = '0.28';
    }, 5500);
  }
}

// Clear everything left over from a previous room so a new host/join session never
// flashes the old room code, players or settings while the new connection comes up.
function resetLobbyUI(mode) {
  const isHost = mode === 'host';
  lobbyRoomCode.textContent = isHost ? '-----' : (inputRoomCode.value || '-----').trim().toUpperCase();
  lobbyStatusText.textContent = isHost ? 'Creating room...' : 'Connecting...';
  lobbyStatusDot.className = 'status-dot';
  currentSettings = { ...DEFAULT_SETTINGS };
  setRounds.value = String(DEFAULT_SETTINGS.roundsToWin);
  setFloor.value = DEFAULT_SETTINGS.floorMode;
  setShield.value = String(DEFAULT_SETTINGS.shieldHits);
  setBotDiff.value = DEFAULT_SETTINGS.botDifficulty;
  for (const el of [setRounds, setFloor, setShield, setBotDiff, selectBroker]) el.disabled = true;
  btnCopyCode.disabled = true;
  btnCopyLink.disabled = true;
  btnStartMatch.classList.toggle('hidden', !isHost);
  btnStartMatch.disabled = true;
  lobbyFooterHint.textContent = isHost ? 'Setting up your room...' : 'Connecting to the host...';
  lobbySlotsGrid.innerHTML = '';
  for (let s = 0; s < MAX_PLAYERS; s++) {
    const card = document.createElement('div');
    card.className = 'slot-card empty';
    card.innerHTML = `
      <span class="slot-role">SLOT #${s + 1}</span>
      <div class="slot-gun-icon" style="opacity:0.25;">🔫</div>
      <div class="slot-name" style="color:var(--text-muted);">${s === 0 ? 'Connecting...' : '—'}</div>
    `;
    lobbySlotsGrid.appendChild(card);
  }
}

// Render 5-Slot WebRTC Lobby UI
function renderLobbyUI(lobby) {
  if (!lobby) return;
  const isHost = net.role === 'host';
  btnCopyCode.disabled = false;
  btnCopyLink.disabled = false;
  lobbyRoomCode.textContent = lobby.roomCode || '-----';
  selectBroker.value = lobby.brokerMode || resolveBroker();
  selectBroker.disabled = !isHost;

  // Sync settings dropdowns
  setRounds.value = String(lobby.settings.roundsToWin || 5);
  setFloor.value = lobby.settings.floorMode || 'repulsor';
  setShield.value = String(lobby.settings.shieldHits || 1);
  setBotDiff.value = lobby.settings.botDifficulty || 'outlaw';

  setRounds.disabled = !isHost;
  setFloor.disabled = !isHost;
  setShield.disabled = !isHost;
  setBotDiff.disabled = !isHost;

  // Render 5 Gunslinger Cards
  lobbySlotsGrid.innerHTML = '';
  for (let s = 0; s < MAX_PLAYERS; s++) {
    const entry = lobby.slots.find((item) => item.slot === s);
    const theme = OUTLAW_SLOTS[s % OUTLAW_SLOTS.length];
    const card = document.createElement('div');

    if (entry) {
      const isMe = (isHost && s === 0) || (!isHost && s === net.localSlot);
      card.className = 'slot-card';
      card.style.borderColor = theme.color;
      card.style.boxShadow = isMe ? `0 0 18px ${theme.glow.replace('0.75', '0.28')}` : 'none';

      let roleText = 'PEER';
      if (s === 0) roleText = 'HOST';
      else if (entry.type === 'bot') roleText = `AI • ${(BOT_DIFFICULTIES[entry.botDifficulty]?.label || 'Outlaw').toUpperCase()}`;
      else roleText = `WEBRTC • ${entry.ping || 12}ms`;

      card.innerHTML = `
        <span class="slot-role" style="color:${theme.color}">${roleText}</span>
        <div class="slot-gun-icon" style="color:${theme.color}; text-shadow: 0 0 12px ${theme.color};">🔫</div>
        <div class="slot-name" style="color:${isMe ? '#ffffff' : theme.color}">
          ${escapeHtml(entry.name)}${isMe ? ' (YOU)' : ''}
        </div>
        <span style="font-size:10.5px; color:var(--text-muted);">SLOT #${s + 1}</span>
      `;

      if (isHost && s !== 0) {
        const remBtn = document.createElement('button');
        remBtn.className = 'slot-remove-btn';
        remBtn.title = entry.type === 'bot' ? 'Remove Bot' : 'Kick Peer';
        remBtn.textContent = '✕';
        remBtn.addEventListener('click', () => net.removeSlot(s));
        card.appendChild(remBtn);
      }
    } else {
      card.className = 'slot-card empty';
      card.innerHTML = `
        <span class="slot-role">OPEN WEBRTC SLOT</span>
        <div class="slot-gun-icon" style="opacity:0.25;">🔫</div>
        <div class="slot-name" style="color:var(--text-muted);">Waiting for Peer...</div>
      `;
      if (isHost) {
        const addBotBtn = document.createElement('button');
        addBotBtn.className = 'btn btn-ghost';
        addBotBtn.style.padding = '5px 10px';
        addBotBtn.style.fontSize = '10.5px';
        addBotBtn.textContent = '+ ADD AI BOT';
        addBotBtn.addEventListener('click', () => net.addBot());
        card.appendChild(addBotBtn);
      } else {
        const sub = document.createElement('span');
        sub.style.fontSize = '10.5px';
        sub.style.color = 'var(--text-muted)';
        sub.textContent = `SLOT #${s + 1}`;
        card.appendChild(sub);
      }
    }

    lobbySlotsGrid.appendChild(card);
  }

  // Start button state
  if (isHost) {
    btnStartMatch.classList.remove('hidden');
    btnStartMatch.disabled = lobby.slots.length < 2;
    lobbyFooterHint.textContent =
      lobby.slots.length < 2
        ? 'Invite at least 1 friend via Room Code/Link or click [+ ADD AI BOT] to duel!'
        : `${lobby.slots.length}/5 Gunslingers Ready • Share Invite Link for more WebRTC players!`;
  } else {
    btnStartMatch.classList.add('hidden');
    lobbyFooterHint.textContent = `Connected via PeerJS WebRTC • Waiting for Host to launch the duel...`;
  }
}

// ============================================================================
// GAME MODES LAUNCHERS
// ============================================================================

// 1. Quick 1v1 Duel (Player vs AI Bot — Immediate Play!)
btnQuickBot.addEventListener('click', () => {
  sound.init();
  enterImmersive();
  net.disconnect();
  sessionMode = 'solo';
  localSlot = 0;

  const myName = (inputCallsign.value || 'CYAN SUNDANCE').trim().slice(0, 16) || 'CYAN SUNDANCE';
  currentSettings = { ...DEFAULT_SETTINGS };
  lastRoster = [
    { slot: 0, name: myName, isBot: false },
    { slot: 1, name: 'BOTHEX-7', isBot: true, botDifficulty: 'outlaw' }
  ];

  killFeed.innerHTML = '';
  renderer.clearEffects();
  world.startMatch(lastRoster, currentSettings);
  setScreen('playing');
  refreshScoreboardHUD();
});

// 2. Host Up-to-5-Player PeerJS WebRTC Room
btnHostRoom.addEventListener('click', async () => {
  sound.init();
  sessionMode = 'host';
  localSlot = 0;
  const myName = (inputCallsign.value || 'CYAN SUNDANCE').trim() || 'CYAN SUNDANCE';
  net.disconnect();
  net.settings = { ...DEFAULT_SETTINGS };
  resetLobbyUI('host');
  setScreen('lobby');
  await Promise.all([brokerReady, iceServersReady]);
  if (sessionMode !== 'host' || appState !== 'lobby') return; // user backed out meanwhile
  net.hostRoom(myName, resolveBroker());
});

// Switch Signaling Broker while Hosting
selectBroker.addEventListener('change', () => {
  if (sessionMode === 'host' && net.role === 'host') {
    const myName = (inputCallsign.value || 'CYAN SUNDANCE').trim() || 'CYAN SUNDANCE';
    net.hostRoom(myName, selectBroker.value, net.roomCode);
  }
});

// 3. Join PeerJS WebRTC Room
// Joining stays on the menu with a spinner on the JOIN button until the host has
// actually accepted us (welcome message); only then do we switch to the lobby.
let joining = false;

function setJoining(on, statusText = '') {
  joining = on;
  btnJoinRoom.classList.toggle('is-loading', on);
  btnJoinRoom.innerHTML = on ? '<span class="btn-spinner" aria-hidden="true"></span>JOINING' : 'JOIN';
  btnJoinRoom.setAttribute('aria-busy', on ? 'true' : 'false');
  btnJoinRoom.title = on ? 'Tap to cancel' : '';
  inputRoomCode.disabled = on;
  btnHostRoom.disabled = on;
  btnQuickBot.disabled = on;
  joinStatus.textContent = statusText;
  joinStatus.classList.toggle('hidden', !on || !statusText);
}

function cancelJoin() {
  net.disconnect();
  sessionMode = 'none';
  setJoining(false);
  showToast('Join cancelled.');
}

async function triggerJoinRoom(codeOverride = null, brokerOverride = null) {
  if (joining) {
    cancelJoin();
    return;
  }
  sound.init();
  const code = (codeOverride || inputRoomCode.value || '').trim().toUpperCase();
  if (!code) {
    showToast('Enter a 5-character Room Code first!');
    inputRoomCode.focus();
    return;
  }
  sessionMode = 'client';
  const myName = (inputCallsign.value || 'OUTLAW').trim() || 'OUTLAW';
  net.disconnect();
  inputRoomCode.value = code;
  resetLobbyUI('client');
  setJoining(true, `Connecting to Room ${code}... • Tap again to cancel`);
  await Promise.all([brokerReady, iceServersReady]);
  if (!joining || sessionMode !== 'client') return; // cancelled meanwhile
  net.joinRoom(code, myName, resolveBroker(brokerOverride));
}

btnJoinRoom.addEventListener('click', () => triggerJoinRoom());
inputRoomCode.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') triggerJoinRoom();
});

// Copy Code & Copy Invite Link
btnCopyCode.addEventListener('click', async () => {
  if (!net.roomCode) return;
  try {
    await navigator.clipboard.writeText(net.roomCode);
    showToast(`Copied Room Code: ${net.roomCode}`);
  } catch (_) {
    showToast(`Room Code: ${net.roomCode}`);
  }
});

btnCopyLink.addEventListener('click', async () => {
  if (!net.roomCode) return;
  const url = new URL(window.location.href);
  url.searchParams.set('room', net.roomCode);
  url.searchParams.set('b', net.brokerMode);
  try {
    await navigator.clipboard.writeText(url.toString());
    showToast('Copied WebRTC Invite Link! Open in another tab or send to up to 4 friends!');
  } catch (_) {
    showToast(`Invite URL: ${url.toString()}`);
  }
});

// Lobby Settings Listeners (Host)
function onHostSettingChange() {
  if (net.role !== 'host') return;
  net.updateSettings({
    roundsToWin: Number(setRounds.value),
    floorMode: setFloor.value,
    shieldHits: Number(setShield.value),
    botDifficulty: setBotDiff.value
  });
}
setRounds.addEventListener('change', onHostSettingChange);
setFloor.addEventListener('change', onHostSettingChange);
setShield.addEventListener('change', onHostSettingChange);
setBotDiff.addEventListener('change', onHostSettingChange);

// Host Starts WebRTC Match
function launchHostMatch() {
  if (net.role !== 'host') return;
  const lobby = net.getLobbyPayload();
  if (lobby.slots.length < 2) {
    showToast('Need at least 2 Gunslingers (Players or Bots) to start!');
    return;
  }

  sound.init();
  enterImmersive();
  net.matchActive = true;
  currentSettings = { ...lobby.settings };
  lastRoster = lobby.slots.map((s) => ({
    slot: s.slot,
    peerId: s.peerId,
    name: s.name,
    isBot: s.type === 'bot',
    botDifficulty: s.botDifficulty || currentSettings.botDifficulty
  }));

  killFeed.innerHTML = '';
  renderer.clearEffects();
  world.startMatch(lastRoster, currentSettings);

  net.broadcast({
    t: 'match_start',
    roster: lastRoster,
    settings: currentSettings,
    initialState: world.serializeState()
  });

  setScreen('playing');
  refreshScoreboardHUD();
}

btnStartMatch.addEventListener('click', launchHostMatch);

// Leave / Return Navigation
function returnToMainMenu() {
  net.disconnect();
  sessionMode = 'none';
  world.phase = 'idle';
  renderer.clearEffects();
  killFeed.innerHTML = '';
  // Clear URL ?room= param cleanly so user stays on menu
  if (window.location.search.includes('room=')) {
    const cleanUrl = window.location.pathname;
    window.history.replaceState({}, '', cleanUrl);
  }
  setScreen('menu');
}

btnLobbyBack.addEventListener('click', returnToMainMenu);
btnHudLeave.addEventListener('click', (e) => {
  e.stopPropagation();
  if (sessionMode === 'host') {
    net.matchActive = false;
    world.phase = 'idle';
    net.broadcast({ t: 'return_lobby', lobby: net.getLobbyPayload() });
    setScreen('lobby');
    renderLobbyUI(net.getLobbyPayload());
  } else {
    returnToMainMenu();
  }
});

// Audio Mute Toggles
function syncAudioButtons() {
  const muted = sound.muted;
  btnMenuMute.textContent = muted ? '🔇 SYNTH AUDIO: OFF' : '🔊 SYNTH AUDIO: ON';
  btnHudMute.textContent = muted ? '🔇 MUTE' : '🔊 AUDIO';
}
btnHudFullscreen.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleFullscreen();
});
btnMenuMute.addEventListener('click', () => {
  sound.toggleMute();
  syncAudioButtons();
});
btnHudMute.addEventListener('click', (e) => {
  e.stopPropagation();
  sound.toggleMute();
  syncAudioButtons();
});

// ============================================================================
// VICTORY MODAL & REMATCH FLOW
// ============================================================================
function showVictoryModal(winnerSlot) {
  const activeGuns = sessionMode === 'client' ? clientInterp.guns : world.guns;
  const sorted = [...activeGuns].sort((a, b) => (b.score - a.score) || (b.kills - a.kills));
  const champ = activeGuns.find((g) => g.slot === winnerSlot) || sorted[0];

  if (champ) {
    victoryTitle.textContent = `🏆 ${champ.name} WINS!`;
    victorySubtitle.textContent = `Reached ${champ.score} Round Wins • ${champ.kills} Eliminations`;
  }

  victoryStandings.innerHTML = sorted
    .map((g, idx) => {
      const isMe = g.slot === localSlot;
      return `
        <div class="standing-row" style="border-left: 4px solid ${g.color};">
          <span>#${idx + 1} <strong style="color:${isMe ? '#fff' : g.color}">${escapeHtml(g.name)}${isMe ? ' (YOU)' : ''}</strong></span>
          <span><strong style="color:var(--gold)">★ ${g.score} Wins</strong> &nbsp;•&nbsp; ${g.kills} KOs</span>
        </div>
      `;
    })
    .join('');

  const isClient = sessionMode === 'client';
  btnVictoryRematch.classList.toggle('hidden', isClient);
  btnVictoryLobby.classList.toggle('hidden', sessionMode === 'solo' || isClient);

  setScreen('victory');
}

btnVictoryRematch.addEventListener('click', () => {
  if (sessionMode === 'solo') {
    killFeed.innerHTML = '';
    renderer.clearEffects();
    world.startMatch(lastRoster, currentSettings);
    setScreen('playing');
    refreshScoreboardHUD();
  } else if (sessionMode === 'host') {
    launchHostMatch();
  }
});

btnVictoryLobby.addEventListener('click', () => {
  if (sessionMode === 'host') {
    net.matchActive = false;
    world.phase = 'idle';
    net.broadcast({ t: 'return_lobby', lobby: net.getLobbyPayload() });
    setScreen('lobby');
    renderLobbyUI(net.getLobbyPayload());
  }
});

btnVictoryMenu.addEventListener('click', returnToMainMenu);

// ============================================================================
// PLAYER INPUT: TOUCH SCREEN / POINTER CLICK / SPACEBAR TO FIRE & RECOIL-FLIP
// ============================================================================
function triggerPlayerFire() {
  if (appState !== 'playing') return;
  sound.init();
  if (sessionMode === 'solo' || sessionMode === 'host') {
    world.tryFire(localSlot);
  } else if (sessionMode === 'client') {
    net.sendFireInput();
  }
}

canvas.addEventListener('pointerdown', (e) => {
  if (appState !== 'playing') return;
  e.preventDefault();
  triggerPlayerFire();
});

window.addEventListener('keydown', (e) => {
  if (appState !== 'playing') return;
  if (e.repeat) return;
  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
    e.preventDefault();
    triggerPlayerFire();
  }
});

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('resize', queueFit);
// Phones suspend the signaling socket in the background; reconnect as soon as we're visible again
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') net.resumeSignaling();
});
window.addEventListener('online', () => net.resumeSignaling());
window.addEventListener('orientationchange', () => setTimeout(fitStage, 120));
document.addEventListener('fullscreenchange', queueFit);
if (window.visualViewport) window.visualViewport.addEventListener('resize', queueFit);
fitStage();

// ============================================================================
// LIVE SCOREBOARD HUD RENDERER
// ============================================================================
function refreshScoreboardHUD() {
  const guns = sessionMode === 'client' ? clientInterp.guns : world.guns;
  const targetWins = currentSettings.roundsToWin || 5;

  scoreboardStrip.innerHTML = guns
    .map((g) => {
      const isMe = g.slot === localSlot;
      let pipsHtml = '';
      for (let i = 0; i < PHYSICS.MAX_AMMO; i++) {
        const filled = i < g.ammo;
        const pipColor = g.overheat > 0 ? '#ff3b30' : filled ? g.color : 'rgba(255,255,255,0.14)';
        pipsHtml += `<span class="score-pip" style="background:${pipColor}"></span>`;
      }
      return `
        <div class="score-chip ${g.alive ? '' : 'eliminated'}" style="border-color:${isMe ? g.color : 'rgba(255,255,255,0.18)'}">
          <div class="score-chip-top">
            <span style="color:${isMe ? '#ffffff' : g.color}">${escapeHtml(g.name)}${isMe ? ' ★' : ''}</span>
            <span class="score-stars">${g.score}/${targetWins}</span>
          </div>
          <div class="score-pips">${pipsHtml}</div>
        </div>
      `;
    })
    .join('');
}

// ============================================================================
// MAIN 60–144 FPS GAME LOOP
// ============================================================================
let prevTime = performance.now();

function gameLoop(now) {
  const dt = Math.min((now - prevTime) / 1000, 0.05);
  prevTime = now;

  renderer.updateFX(dt);

  if (appState === 'playing' || appState === 'victory') {
    if (sessionMode === 'solo' || sessionMode === 'host') {
      world.update(dt);

      // Broadcast authoritative 30Hz WebRTC state snapshot to connected peers
      if (sessionMode === 'host') {
        snapshotTimer += dt;
        if (snapshotTimer >= 0.032) {
          snapshotTimer = 0;
          net.broadcast({ t: 'state', s: world.serializeState() });
        }
      }

      renderer.render(world, localSlot, currentSettings.floorMode);
    } else if (sessionMode === 'client') {
      clientInterp.stepVisual(dt);
      hudRoundBadge.textContent = `ROUND ${clientInterp.roundNumber}`;
      renderer.render(clientInterp, localSlot, currentSettings.floorMode);
    }

    // Refresh ammo/alive HUD ~12 times/sec
    hudDirtyTimer += dt;
    if (hudDirtyTimer >= 0.085) {
      hudDirtyTimer = 0;
      refreshScoreboardHUD();
    }
  } else {
    // Menu / Lobby animated cyber-desert background
    renderer.render(null, -1, currentSettings.floorMode);
  }

  requestAnimationFrame(gameLoop);
}

requestAnimationFrame(gameLoop);

// ============================================================================
// AUTO-JOIN VIA INVITE LINK (?room=XXXXX&b=embedded|cloud)
// ============================================================================
(function checkUrlInvite() {
  const params = new URLSearchParams(window.location.search);
  const roomParam = params.get('room');
  const brokerParam = params.get('b') || null;
  if (roomParam) {
    inputRoomCode.value = roomParam.toUpperCase();
    setTimeout(() => {
      triggerJoinRoom(roomParam, brokerParam);
    }, 250);
  }
})();
