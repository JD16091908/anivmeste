const { createHmac, randomBytes, timingSafeEqual } = require('node:crypto');
const { isAllowedOrigin } = require('./server-config');

// Room state is process-local. Without a configured secret, restart invalidates sessions too.
const configuredSecret = process.env.ROOM_SESSION_SECRET;
const secret = configuredSecret?.length >= 32 ? configuredSecret : randomBytes(32);
const production = process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';
const cookieName = production ? '__Host-ani_session' : 'ani_session';
const lifetime = 7 * 86400000;
const proxyHops = /^[0-5]$/.test(process.env.TRUST_PROXY_HOPS || '')
  ? Number(process.env.TRUST_PROXY_HOPS) : Number(production);

function validRoomId(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= 120 && !/[^a-zA-Z0-9_-]/.test(id);
}

function sameSite(req) {
  if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  const origin = req.headers.origin;
  if (!origin || isAllowedOrigin(origin)) return true;
  return !production && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) &&
    origin === 'http://' + req.headers.host;
}

function sign(value) {
  return createHmac('sha256', secret).update(value).digest('base64url');
}

function invite(roomId) {
  const nonce = randomBytes(16).toString('base64url');
  return nonce + '.' + sign('invite:' + roomId + ':' + nonce);
}

function validInvite(roomId, token) {
  if (typeof token !== 'string' || !/^[\w-]{22}\.[\w-]{43}$/.test(token)) return false;
  const [nonce, signature] = token.split('.');
  return timingSafeEqual(Buffer.from(signature), Buffer.from(sign('invite:' + roomId + ':' + nonce)));
}

function readSession(req) {
  const prefix = cookieName + '=';
  const token = (req.headers.cookie || '').split(';').map(v => v.trim())
    .find(v => v.startsWith(prefix))?.slice(prefix.length);
  if (!token || !/^[\w-]{43}\.\d{13}\.[\w-]{43}$/.test(token)) return null;
  const [id, expires, signature] = token.split('.');
  if (Number(expires) <= Date.now()) return null;
  return timingSafeEqual(Buffer.from(signature), Buffer.from(sign(id + '.' + expires))) ? id : null;
}

function issueSession(req, res) {
  const id = readSession(req) || randomBytes(32).toString('base64url');
  const payload = id + '.' + (Date.now() + lifetime);
  res.cookie(cookieName, payload + '.' + sign(payload), {
    httpOnly: true, secure: production || req.secure, sameSite: 'lax', path: '/', maxAge: lifetime
  });
  res.set('Cache-Control', 'private, no-store');
}

function socketAddress(req) {
  const chain = (req.headers['x-forwarded-for'] || '').split(',').map(ip => ip.trim()).filter(Boolean);
  return (proxyHops && chain.at(-proxyHops)) || req.socket.remoteAddress || 'unknown';
}

// Token buckets are local to each connection and discarded on disconnect.
function bucket(capacity, perSecond) {
  let tokens = capacity;
  let last = performance.now();
  return () => {
    const now = performance.now();
    tokens = Math.min(capacity, tokens + (now - last) * perSecond / 1000);
    last = now;
    if (tokens < 1) return false;
    tokens--;
    return true;
  };
}

module.exports = { production, proxyHops, sameSite, validRoomId, readSession, issueSession, socketAddress, bucket, invite, validInvite };
