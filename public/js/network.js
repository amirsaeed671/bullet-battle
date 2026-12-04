import { MAX_PLAYERS, OUTLAW_SLOTS, DEFAULT_SETTINGS } from './constants.js';
import { shortestAngleDiff, normalizeAngle } from './physics.js';

const STUN_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:global.stun.twilio.com:3478' }
];

// STUN alone can't connect two phones behind carrier-grade / symmetric NAT (typical on
// mobile data). If the deployment exposes /api/ice-servers with TURN relay credentials,
// they're added here so those players can still connect through a relay.
let ICE_SERVERS = STUN_SERVERS;
export const iceServersReady = fetch('/api/ice-servers', { cache: 'no-store' })
  .then((r) => (r.ok ? r.json() : null))
  .then((j) => {
    if (j && Array.isArray(j.iceServers) && j.iceServers.length) {
      ICE_SERVERS = [...STUN_SERVERS, ...j.iceServers];
    }
  })
  .catch(() => {});

const JOIN_RETRIES = 3;        // retries while the host's room isn't registered yet / is reconnecting
const JOIN_RETRY_DELAY = 2000;

const ROOM_PREFIX = 'cyberwest-duel-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(len = 5) {
  let out = '';
  for (let i = 0; i < len; i++) {
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return out;
}

export class PeerNetworkManager {
  constructor(callbacks = {}) {
    this.cb = callbacks;
    this.peer = null;
    this.role = 'offline'; // 'offline' | 'host' | 'client'
    this.brokerMode = 'embedded'; // 'embedded' | 'cloud'
    this.embeddedAvailable = false; // set by main.js after probing /api/health
    this.retryTimer = null;
    this.reconnectTimer = null;
    this.roomCode = '';
    this.localPeerId = '';
    this.localSlot = 0;
    this.localName = 'OUTLAW';

    // Host-only structures
    this.connections = new Map(); // peerId -> DataConnection
    this.pings = new Map();       // peerId -> ms
    this.slots = [];              // length <= 5: { slot, type: 'human'|'bot', peerId, name, botDifficulty, ping }
    this.settings = { ...DEFAULT_SETTINGS };
    this.matchActive = false;
    this.pingInterval = null;

    // Client-only structures
    this.hostConn = null;
  }

  buildPeerOptions(mode) {
    if (mode === 'embedded' && window.location.protocol.startsWith('http')) {
      const isSecure = window.location.protocol === 'https:';
      const port = window.location.port
        ? Number(window.location.port)
        : isSecure
        ? 443
        : 80;
      return {
        host: window.location.hostname,
        port,
        path: '/peerjs',
        secure: isSecure,
        debug: 1,
        config: { iceServers: ICE_SERVERS }
      };
    }
    // Public PeerJS Cloud (0.peerjs.com)
    return {
      debug: 1,
      config: { iceServers: ICE_SERVERS }
    };
  }

  disconnect() {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
    for (const conn of this.connections.values()) {
      try { conn.close(); } catch (_) {}
    }
    this.connections.clear();
    this.pings.clear();
    if (this.hostConn) {
      try { this.hostConn.close(); } catch (_) {}
      this.hostConn = null;
    }
    if (this.peer) {
      // Clear the reference first: destroy() emits 'disconnected' synchronously and
      // the reconnect handler must see this peer as stale.
      const old = this.peer;
      this.peer = null;
      try { old.destroy(); } catch (_) {}
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.role = 'offline';
    this.roomCode = '';
    this.matchActive = false;
    this.slots = [];
  }

  altBroker(mode) {
    if (mode === 'embedded') return 'cloud';
    return this.embeddedAvailable ? 'embedded' : null;
  }

  // Mobile browsers drop the signaling WebSocket when the page is backgrounded
  // (e.g. switching apps to share the room code). Without reconnecting, the host's
  // room code vanishes from the broker and nobody can join.
  watchSignaling(peer) {
    peer.on('disconnected', () => {
      if (this.peer !== peer || peer.destroyed) return;
      this.cb.onStatus?.('Signaling lost • Reconnecting...', 'connecting');
      this.scheduleReconnect(peer, 800);
    });
  }

  scheduleReconnect(peer, delay) {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.peer !== peer || peer.destroyed || !peer.disconnected) return;
      try {
        peer.reconnect();
      } catch (_) {}
      // Keep trying while the page is visible until the socket is back
      this.scheduleReconnect(peer, 3000);
    }, delay);
  }

  // Called by main.js when the page becomes visible again
  resumeSignaling() {
    const peer = this.peer;
    if (peer && !peer.destroyed && peer.disconnected) {
      this.scheduleReconnect(peer, 0);
    }
  }

  // =========================================================================
  // HOST ROOM (Up to 5 Players via WebRTC + Optional AI Bots)
  // =========================================================================
  hostRoom(playerName, preferredBroker = 'embedded', customCode = null) {
    this.disconnect();
    this.role = 'host';
    this.localName = (playerName || 'OUTLAW').trim().slice(0, 16) || 'OUTLAW';
    this.brokerMode = preferredBroker;
    this.roomCode = (customCode || generateRoomCode()).toUpperCase();
    this.localSlot = 0;
    this.matchActive = false;

    // Initialize Slot 0 (Host) + Slot 1 (Default 1 AI Bot so Host can start immediately or wait for friends!)
    this.slots = [
      {
        slot: 0,
        type: 'human',
        peerId: 'HOST',
        name: this.localName,
        ping: 0
      },
      {
        slot: 1,
        type: 'bot',
        peerId: null,
        name: OUTLAW_SLOTS[1].botName,
        botDifficulty: this.settings.botDifficulty || 'outlaw',
        ping: 0
      }
    ];

    const targetPeerId = `${ROOM_PREFIX}${this.roomCode}`;
    this.cb.onStatus?.(`Initializing PeerJS WebRTC (${this.brokerMode === 'embedded' ? 'Arena Broker' : 'PeerJS Cloud'})...`, 'connecting');

    if (!window.Peer) {
      this.cb.onError?.('PeerJS library failed to load.');
      return;
    }

    let opened = false;
    const fallbackTimer = setTimeout(() => {
      if (!opened && this.role === 'host' && this.peer === peer && this.brokerMode === 'embedded') {
        // Automatic fallback to Public PeerJS Cloud if embedded broker isn't reachable
        this.hostRoom(this.localName, 'cloud', this.roomCode);
      }
    }, 4500);

    const peer = new window.Peer(targetPeerId, this.buildPeerOptions(this.brokerMode));
    this.peer = peer;
    this.watchSignaling(peer);

    peer.on('open', (id) => {
      opened = true;
      clearTimeout(fallbackTimer);
      this.localPeerId = id;
      this.cb.onStatus?.(`WebRTC Room Ready • Up to 5 Gunslingers`, 'connected');
      this.cb.onLobbyUpdate?.(this.getLobbyPayload());
      this.startPingLoop();
    });

    peer.on('connection', (conn) => {
      this.handleIncomingPeerConnection(conn);
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return; // stale peer from a previous session
      clearTimeout(fallbackTimer);
      if (opened && (err?.type === 'network' || err?.type === 'socket-error' || err?.type === 'socket-closed' || err?.type === 'server-error')) {
        // Transient signaling loss after the room was up: the 'disconnected' handler reconnects.
        return;
      }
      if (err?.type === 'unavailable-id') {
        // Room code collision: generate fresh code
        this.hostRoom(this.localName, this.brokerMode, generateRoomCode());
        return;
      }
      if (!opened && this.brokerMode === 'embedded') {
        this.hostRoom(this.localName, 'cloud', this.roomCode);
        return;
      }
      this.cb.onError?.(`PeerJS Error: ${err?.message || err?.type || 'Connection error'}`);
    });
  }

  handleIncomingPeerConnection(conn) {
    conn.on('open', () => {
      // Wait for 'hello' handshake from client with their chosen outlaw name
    });

    conn.on('data', (msg) => {
      if (!msg || typeof msg !== 'object') return;

      if (msg.t === 'hello') {
        this.registerClientPeer(conn, msg.name);
      } else if (msg.t === 'pong') {
        const rtt = Math.max(1, Date.now() - (msg.ts || Date.now()));
        this.pings.set(conn.peer, rtt);
        const slotEntry = this.slots.find((s) => s.peerId === conn.peer);
        if (slotEntry) slotEntry.ping = rtt;
        this.broadcastLobby();
      } else if (msg.t === 'fire') {
        const slotEntry = this.slots.find((s) => s.peerId === conn.peer);
        if (slotEntry) {
          this.cb.onRemoteFire?.(slotEntry.slot);
        }
      } else if (msg.t === 'name_change') {
        const slotEntry = this.slots.find((s) => s.peerId === conn.peer);
        if (slotEntry && msg.name) {
          slotEntry.name = String(msg.name).trim().slice(0, 16) || slotEntry.name;
          this.broadcastLobby();
        }
      }
    });

    const handleDisconnect = () => {
      if (this.connections.has(conn.peer)) {
        this.connections.delete(conn.peer);
        this.pings.delete(conn.peer);
        const idx = this.slots.findIndex((s) => s.peerId === conn.peer);
        if (idx !== -1) {
          const removed = this.slots[idx];
          this.slots.splice(idx, 1);
          this.cb.onPeerLeft?.(removed);
          this.broadcastLobby();
        }
      }
    };

    conn.on('close', handleDisconnect);
    conn.on('error', handleDisconnect);
  }

  registerClientPeer(conn, rawName) {
    if (this.matchActive) {
      conn.send({ t: 'rejected', reason: 'A duel is currently in progress. Try joining right after the match!' });
      setTimeout(() => conn.close(), 350);
      return;
    }

    const humanCount = this.slots.filter((s) => s.type === 'human').length;
    if (humanCount >= MAX_PLAYERS) {
      conn.send({ t: 'rejected', reason: 'Room is full (5/5 Gunslingers connected).' });
      setTimeout(() => conn.close(), 350);
      return;
    }

    // Find smallest unused slot index [0..4]
    const usedNumbers = new Set(this.slots.map((s) => s.slot));
    let assignedSlot = -1;
    for (let s = 0; s < MAX_PLAYERS; s++) {
      if (!usedNumbers.has(s)) {
        assignedSlot = s;
        break;
      }
    }

    // If all 5 slots are occupied because of AI Bots, replace the last Bot slot automatically!
    if (assignedSlot === -1) {
      for (let i = this.slots.length - 1; i >= 0; i--) {
        if (this.slots[i].type === 'bot') {
          assignedSlot = this.slots[i].slot;
          this.slots.splice(i, 1);
          break;
        }
      }
    }

    if (assignedSlot === -1) {
      conn.send({ t: 'rejected', reason: 'Room is full (5/5).' });
      return;
    }

    const theme = OUTLAW_SLOTS[assignedSlot % OUTLAW_SLOTS.length];
    const cleanName = (rawName || '').trim().slice(0, 16) || theme.defaultName;

    this.connections.set(conn.peer, conn);
    this.pings.set(conn.peer, 12);

    this.slots.push({
      slot: assignedSlot,
      type: 'human',
      peerId: conn.peer,
      name: cleanName,
      ping: 12
    });
    this.slots.sort((a, b) => a.slot - b.slot);

    conn.send({
      t: 'welcome',
      slot: assignedSlot,
      roomCode: this.roomCode,
      brokerMode: this.brokerMode,
      lobby: this.getLobbyPayload()
    });

    this.broadcastLobby();
    this.cb.onPeerJoined?.({ slot: assignedSlot, name: cleanName });
  }

  addBot(difficulty = null) {
    if (this.role !== 'host' || this.slots.length >= MAX_PLAYERS) return false;
    const used = new Set(this.slots.map((s) => s.slot));
    let freeSlot = -1;
    for (let s = 0; s < MAX_PLAYERS; s++) {
      if (!used.has(s)) {
        freeSlot = s;
        break;
      }
    }
    if (freeSlot === -1) return false;

    const theme = OUTLAW_SLOTS[freeSlot % OUTLAW_SLOTS.length];
    this.slots.push({
      slot: freeSlot,
      type: 'bot',
      peerId: null,
      name: theme.botName,
      botDifficulty: difficulty || this.settings.botDifficulty || 'outlaw',
      ping: 0
    });
    this.slots.sort((a, b) => a.slot - b.slot);
    this.broadcastLobby();
    return true;
  }

  removeSlot(slotNum) {
    if (this.role !== 'host' || slotNum === 0) return;
    const idx = this.slots.findIndex((s) => s.slot === slotNum);
    if (idx === -1) return;
    const entry = this.slots[idx];
    if (entry.type === 'human' && entry.peerId) {
      const conn = this.connections.get(entry.peerId);
      if (conn) {
        try {
          conn.send({ t: 'kicked', reason: 'Removed from lobby by Host.' });
          setTimeout(() => conn.close(), 150);
        } catch (_) {}
      }
      this.connections.delete(entry.peerId);
    }
    this.slots.splice(idx, 1);
    this.broadcastLobby();
  }

  updateHostName(newName) {
    this.localName = (newName || '').trim().slice(0, 16) || 'OUTLAW';
    if (this.role === 'host') {
      const hostSlot = this.slots.find((s) => s.slot === 0);
      if (hostSlot) hostSlot.name = this.localName;
      this.broadcastLobby();
    } else if (this.role === 'client' && this.hostConn?.open) {
      this.hostConn.send({ t: 'name_change', name: this.localName });
    }
  }

  updateSettings(partial) {
    if (this.role !== 'host') return;
    this.settings = { ...this.settings, ...partial };
    if (partial.botDifficulty) {
      for (const s of this.slots) {
        if (s.type === 'bot') s.botDifficulty = partial.botDifficulty;
      }
    }
    this.broadcastLobby();
  }

  getLobbyPayload() {
    return {
      roomCode: this.roomCode,
      brokerMode: this.brokerMode,
      slots: this.slots,
      settings: this.settings,
      matchActive: this.matchActive
    };
  }

  broadcastLobby() {
    const payload = this.getLobbyPayload();
    this.cb.onLobbyUpdate?.(payload);
    this.broadcast({ t: 'lobby', lobby: payload });
  }

  broadcast(packet) {
    if (this.role !== 'host') return;
    for (const conn of this.connections.values()) {
      if (conn.open) {
        try { conn.send(packet); } catch (_) {}
      }
    }
  }

  startPingLoop() {
    if (this.pingInterval) clearInterval(this.pingInterval);
    this.pingInterval = setInterval(() => {
      if (this.role !== 'host') return;
      const ts = Date.now();
      for (const conn of this.connections.values()) {
        if (conn.open) {
          try { conn.send({ t: 'ping', ts }); } catch (_) {}
        }
      }
    }, 1800);
  }

  // =========================================================================
  // JOIN ROOM AS CLIENT PEER (WebRTC DataConnection to Host)
  // =========================================================================
  joinRoom(roomCode, playerName, preferredBroker = 'cloud', triedFallback = false, attempt = 0) {
    this.disconnect();
    const cleanCode = (roomCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!cleanCode) {
      this.cb.onError?.('Please enter a valid Room Code.');
      return;
    }

    this.role = 'client';
    this.roomCode = cleanCode;
    this.localName = (playerName || 'OUTLAW').trim().slice(0, 16) || 'OUTLAW';
    this.brokerMode = preferredBroker;

    this.cb.onStatus?.(
      `Connecting via WebRTC to Room ${cleanCode} (${this.brokerMode === 'embedded' ? 'Arena Broker' : 'PeerJS Cloud'})...`,
      'connecting'
    );

    const peer = new window.Peer(undefined, this.buildPeerOptions(this.brokerMode));
    this.peer = peer;
    this.watchSignaling(peer);

    let connectedToHost = false;
    // ICE through a TURN relay on mobile networks can take a while, so be patient
    const connectTimeout = setTimeout(() => {
      if (!connectedToHost && this.role === 'client' && this.peer === peer) {
        const alt = triedFallback ? null : this.altBroker(this.brokerMode);
        if (alt) {
          this.joinRoom(cleanCode, this.localName, alt, true);
        } else {
          this.disconnect();
          this.cb.onError?.(
            `Timed out connecting to Room "${cleanCode}". The networks may block direct peer-to-peer links — try the same Wi-Fi.`
          );
          this.cb.onHostClosed?.();
        }
      }
    }, 15000);

    peer.on('open', (myId) => {
      this.localPeerId = myId;
      const hostPeerId = `${ROOM_PREFIX}${cleanCode}`;
      const conn = peer.connect(hostPeerId, {
        reliable: true,
        serialization: 'json'
      });
      this.hostConn = conn;

      conn.on('open', () => {
        connectedToHost = true;
        clearTimeout(connectTimeout);
        this.cb.onStatus?.(`WebRTC DataChannel Linked • Room ${cleanCode}`, 'connected');
        conn.send({
          t: 'hello',
          name: this.localName
        });
      });

      conn.on('data', (msg) => {
        this.handleHostMessage(msg, conn);
      });

      conn.on('close', () => {
        clearTimeout(connectTimeout);
        if (this.role === 'client' && this.peer === peer) {
          this.disconnect();
          this.cb.onError?.('Disconnected from Host room.');
          this.cb.onHostClosed?.();
        }
      });

      conn.on('error', (err) => {
        clearTimeout(connectTimeout);
        if (this.peer !== peer) return;
        if (!connectedToHost && /negotiation/i.test(err?.message || err?.type || '')) {
          this.cb.onError?.(
            'Found the room, but the two networks blocked a direct connection (common on mobile data). Try both devices on the same Wi-Fi.',
            6000
          );
        } else {
          this.cb.onError?.(`WebRTC Connection Error: ${err?.message || 'Failed'}`);
        }
      });
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return; // stale peer from a previous attempt
      if (connectedToHost && (err?.type === 'network' || err?.type === 'socket-error' || err?.type === 'socket-closed' || err?.type === 'server-error')) {
        return; // signaling blip after the DataChannel is up: gameplay doesn't need it
      }
      clearTimeout(connectTimeout);

      // Host's room id isn't on the broker (host still starting, or reconnecting after
      // their phone was backgrounded). Wait and retry on the same broker.
      if (err?.type === 'peer-unavailable' && !connectedToHost) {
        if (attempt < JOIN_RETRIES) {
          this.cb.onStatus?.(`Waiting for Room ${cleanCode}... (retry ${attempt + 1}/${JOIN_RETRIES})`, 'connecting');
          const name = this.localName;
          const broker = this.brokerMode;
          this.disconnect();
          this.retryTimer = setTimeout(() => {
            this.retryTimer = null;
            this.joinRoom(cleanCode, name, broker, triedFallback, attempt + 1);
          }, JOIN_RETRY_DELAY);
          return;
        }
        this.disconnect();
        this.cb.onError?.(
          `Room "${cleanCode}" not found. Check the code, and make sure the host keeps the game open on screen.`,
          6000
        );
        this.cb.onHostClosed?.();
        return;
      }

      const alt = !connectedToHost && !triedFallback ? this.altBroker(this.brokerMode) : null;
      if (alt) {
        this.joinRoom(cleanCode, this.localName, alt, true);
        return;
      }
      this.disconnect();
      this.cb.onError?.(`Couldn't reach the matchmaking server (${err?.type || 'network error'}). Check your connection and retry.`);
      this.cb.onHostClosed?.();
    });
  }

  handleHostMessage(msg, conn) {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.t) {
      case 'welcome':
        this.localSlot = msg.slot;
        this.cb.onJoinedRoom?.({
          slot: msg.slot,
          roomCode: msg.roomCode,
          lobby: msg.lobby
        });
        break;
      case 'rejected':
      case 'kicked':
        this.disconnect();
        this.cb.onError?.(msg.reason || 'Unable to join room.');
        this.cb.onHostClosed?.();
        break;
      case 'ping':
        if (conn.open) conn.send({ t: 'pong', ts: msg.ts });
        break;
      case 'lobby':
        this.settings = msg.lobby.settings;
        this.cb.onLobbyUpdate?.(msg.lobby);
        break;
      case 'match_start':
        this.matchActive = true;
        this.cb.onMatchStart?.(msg);
        break;
      case 'state':
        this.cb.onStateSnapshot?.(msg.s);
        break;
      case 'ev':
        this.cb.onGameEvent?.(msg.e);
        break;
      case 'return_lobby':
        this.matchActive = false;
        this.cb.onReturnLobby?.(msg.lobby);
        break;
    }
  }

  sendFireInput() {
    if (this.role === 'client' && this.hostConn?.open) {
      this.hostConn.send({ t: 'fire' });
    }
  }
}

// Smooth 60-144Hz Client-Side Entity Interpolator for WebRTC Snapshots
export class ClientStateInterpolator {
  constructor() {
    this.phase = 'countdown';
    this.roundNumber = 1;
    this.timeScale = 1.0;
    this.guns = [];
    this.bullets = [];
    this.rosterMeta = new Map(); // slot -> { name, color, isBot }
  }

  setRoster(roster) {
    this.rosterMeta.clear();
    for (const p of roster) {
      const theme = OUTLAW_SLOTS[p.slot % OUTLAW_SLOTS.length];
      this.rosterMeta.set(p.slot, {
        name: p.name || theme.defaultName,
        color: theme.color,
        isBot: Boolean(p.isBot)
      });
    }
    this.guns = [];
    this.bullets = [];
  }

  applySnapshot(snap) {
    if (!snap) return;
    this.phase = snap.p;
    this.roundNumber = snap.r;
    this.timeScale = snap.ts || 1.0;

    // Reconcile guns
    const seenSlots = new Set();
    for (const arr of snap.g) {
      const [
        slot, x, y, vx, vy, angle, omega, flipY,
        aliveInt, hp, ammo, recoilAnim, score, kills, overheat = 0
      ] = arr;
      seenSlots.add(slot);
      const meta = this.rosterMeta.get(slot) || {
        name: OUTLAW_SLOTS[slot % OUTLAW_SLOTS.length].defaultName,
        color: OUTLAW_SLOTS[slot % OUTLAW_SLOTS.length].color
      };

      let g = this.guns.find((item) => item.slot === slot);
      if (!g) {
        g = {
          slot,
          name: meta.name,
          color: meta.color,
          x,
          y,
          targetX: x,
          targetY: y,
          vx,
          vy,
          angle,
          targetAngle: angle,
          omega,
          flipY,
          alive: Boolean(aliveInt),
          hp,
          ammo,
          recoilAnim,
          score,
          kills,
          overheat
        };
        this.guns.push(g);
      } else {
        // Snap immediately if teleported (portal wrap or new round spawn)
        const jumpDist = Math.hypot(x - g.x, y - g.y);
        if (jumpDist > 180 || (!g.alive && Boolean(aliveInt))) {
          g.x = x;
          g.y = y;
          g.angle = angle;
        }
        g.targetX = x;
        g.targetY = y;
        g.vx = vx;
        g.vy = vy;
        g.targetAngle = angle;
        g.omega = omega;
        g.flipY = flipY;
        g.alive = Boolean(aliveInt);
        g.hp = hp;
        g.ammo = ammo;
        g.recoilAnim = Math.max(g.recoilAnim * 0.6, recoilAnim);
        g.score = score;
        g.kills = kills;
        g.overheat = overheat;
      }
    }
    this.guns = this.guns.filter((g) => seenSlots.has(g.slot));

    // Reconcile bullets
    const nextBullets = [];
    for (const barr of snap.b) {
      const [id, ownerSlot, x, y, vx, vy] = barr;
      const color = OUTLAW_SLOTS[ownerSlot % OUTLAW_SLOTS.length].color;
      const existing = this.bullets.find((b) => b.id === id);
      if (existing) {
        existing.x = existing.x * 0.35 + x * 0.65;
        existing.y = existing.y * 0.35 + y * 0.65;
        existing.vx = vx;
        existing.vy = vy;
        nextBullets.push(existing);
      } else {
        nextBullets.push({ id, ownerSlot, x, y, vx, vy, color });
      }
    }
    this.bullets = nextBullets;
  }

  stepVisual(rawDt) {
    const dt = Math.min(rawDt, 0.05) * this.timeScale;
    const blend = Math.min(1, rawDt * 20);

    for (const g of this.guns) {
      if (!g.alive) continue;
      if (this.phase === 'active') {
        g.targetX += g.vx * dt;
        g.targetY += g.vy * dt;
        g.targetAngle = normalizeAngle(g.targetAngle + g.omega * dt);
      }
      g.x += (g.targetX - g.x) * blend;
      g.y += (g.targetY - g.y) * blend;
      g.angle = normalizeAngle(g.angle + shortestAngleDiff(g.angle, g.targetAngle) * blend);
      g.recoilAnim = Math.max(0, g.recoilAnim - rawDt * 5);
    }

    for (const b of this.bullets) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
    }
  }
}
