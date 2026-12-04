# bullet-battle

## Deploy to Vercel

The game is fully static (`public/`), so no build step is needed. `vercel.json` serves `public/` as-is.

```bash
npx vercel        # preview
npx vercel --prod # production
```

Or import the repo in the Vercel dashboard. The settings are already in `vercel.json`, so leave them at their defaults.

**Multiplayer on Vercel:** Vercel can't host the embedded PeerJS WebSocket broker in `server.js`. The client checks for `/api/health` at startup. When it's missing, the client automatically uses the free public PeerJS Cloud broker (`0.peerjs.com`). Gameplay traffic still goes peer-to-peer over WebRTC. `npm start` still runs the self-hosted broker locally.

**Mobile:** tap anywhere to fire. If the phone is held upright during a match, the arena turns 90° to fill the screen, so it works with rotation lock on. On Android it also goes fullscreen and locks to landscape.
