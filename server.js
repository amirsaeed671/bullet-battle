const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { ExpressPeerServer } = require('peer');

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const app = express();
const server = http.createServer(app);

// Allow all hosts, origins, and iframe embedding for live preview & cross-device play
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.removeHeader('X-Frame-Options');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

// Mount embedded PeerJS signaling server at /peerjs for ultra-fast WebRTC signaling
const peerServer = ExpressPeerServer(server, {
  path: '/',
  proxied: true,
  allow_discovery: false,
  alive_timeout: 60000,
  expire_timeout: 10000
});

app.use('/peerjs', peerServer);

// Fallback route for peerjs.min.js if node_modules exists and vendor copy is requested
app.get('/vendor/peerjs.min.js', (req, res, next) => {
  const publicVendor = path.join(__dirname, 'public', 'vendor', 'peerjs.min.js');
  if (fs.existsSync(publicVendor)) {
    return res.sendFile(publicVendor);
  }
  const nmVendor = path.join(__dirname, 'node_modules', 'peerjs', 'dist', 'peerjs.min.js');
  if (fs.existsSync(nmVendor)) {
    return res.sendFile(nmVendor);
  }
  next();
});

// Health endpoint
app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'neon-outlaw-pistol-duel', webrtcSignaling: '/peerjs' });
});

// Serve static frontend files
app.use(express.static(path.join(__dirname, 'public')));

// SPA fallback compatible with Express 4 & 5
app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

server.listen(PORT, HOST, () => {
  console.log(`Neon Outlaw Pistol Duel running at http://${HOST}:${PORT}`);
});
