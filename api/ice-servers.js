// Returns TURN relay servers for WebRTC so phones on mobile data (carrier-grade /
// symmetric NAT) can still connect to each other. Credentials stay server-side.
//
// Configure ONE of these in Vercel → Project → Settings → Environment Variables:
//   Cloudflare Realtime TURN (free tier):  CLOUDFLARE_TURN_KEY_ID, CLOUDFLARE_TURN_API_TOKEN
//   Metered.ca TURN (free tier):           METERED_DOMAIN (e.g. myapp.metered.live), METERED_API_KEY
//   Any static TURN server:                TURN_URLS (comma-separated), TURN_USERNAME, TURN_CREDENTIAL
// With none configured it returns an empty list and the game uses STUN only.

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const env = process.env;
  try {
    if (env.CLOUDFLARE_TURN_KEY_ID && env.CLOUDFLARE_TURN_API_TOKEN) {
      const r = await fetch(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${env.CLOUDFLARE_TURN_KEY_ID}/credentials/generate-ice-servers`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.CLOUDFLARE_TURN_API_TOKEN}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ ttl: 86400 })
        }
      );
      if (!r.ok) throw new Error(`cloudflare ${r.status}`);
      const j = await r.json();
      const list = Array.isArray(j.iceServers) ? j.iceServers : [j.iceServers];
      return res.status(200).json({ iceServers: list.filter(Boolean), provider: 'cloudflare' });
    }

    if (env.METERED_DOMAIN && env.METERED_API_KEY) {
      const r = await fetch(
        `https://${env.METERED_DOMAIN}/api/v1/turn/credentials?apiKey=${encodeURIComponent(env.METERED_API_KEY)}`
      );
      if (!r.ok) throw new Error(`metered ${r.status}`);
      const list = await r.json();
      return res.status(200).json({ iceServers: list, provider: 'metered' });
    }

    if (env.TURN_URLS && env.TURN_USERNAME && env.TURN_CREDENTIAL) {
      return res.status(200).json({
        iceServers: [
          {
            urls: env.TURN_URLS.split(',').map((u) => u.trim()).filter(Boolean),
            username: env.TURN_USERNAME,
            credential: env.TURN_CREDENTIAL
          }
        ],
        provider: 'static'
      });
    }

    return res.status(200).json({ iceServers: [], provider: 'none' });
  } catch (err) {
    return res.status(200).json({ iceServers: [], provider: 'error', error: String(err.message || err) });
  }
};
