const express = require('express');
const path = require('path');
const helmet = require('helmet');
const banner = require('./banner');
const rateLimit = require('express-rate-limit');

const {
  searchAnime,
  animeBySelection
} = require('./services/kodik');

const { randomBytes } = require('node:crypto');
const { production, proxyHops, sameSite, validRoomId, issueSession, invite } = require('./security');
const app = express();
app.set('trust proxy', proxyHops);
app.set('query parser', 'simple');
app.set('env', production ? 'production' : 'development');
app.disable('x-powered-by');

app.use(helmet({
  crossOriginEmbedderPolicy: false,
  referrerPolicy: { policy: 'no-referrer' },
  frameguard: { action: 'deny' },
  strictTransportSecurity: production ? { maxAge: 31536000, includeSubDomains: false } : false,
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'none'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      formAction: ["'self'"],
      scriptSrc: ["'self'", req => req.path === '/room/solo'
        ? banner.sources.join(' ') : ''],
      scriptSrcAttr: ["'none'"],
      styleSrc: ["'self'"],
      styleSrcAttr: ["'unsafe-inline'"],
      imgSrc: ["'self'", 'https:', 'data:'],
      fontSrc: ["'self'"],
      frameSrc: ["'self'", 'https:'],
      connectSrc: ["'self'", 'wss://anivmeste.ru', ...(production ? [] : ['ws://localhost:*', 'ws://127.0.0.1:*'])],
      upgradeInsecureRequests: production ? [] : null
    }
  }
}));

app.use((req, res, next) => {
  res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  if (production && (!req.secure || req.headers.host !== 'anivmeste.ru')) {
    if (!req.originalUrl.startsWith('/')) return res.sendStatus(400);
    return res.redirect(308, 'https://anivmeste.ru' + req.originalUrl);
  }
  next();
});

const limit = max => rateLimit({
  windowMs: 60000,
  max,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Слишком много запросов. Попробуйте через минуту.' }
});

app.use(limit(360));
app.get('/ads/:size', banner);
app.use('/api', limit(120), (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!sameSite(req)) return res.status(403).json({ error: 'Запрос отклонён' });
  next();
});

app.get('/robots.txt', (req, res) => {
  res.type('text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  return res.sendFile(path.join(__dirname, '../public/robots.txt'));
});

app.get('/sitemap.xml', (req, res) => {
  res.type('application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  return res.sendFile(path.join(__dirname, '../public/sitemap.xml'));
});

const publicDir = path.join(__dirname, '../public');
const serveAsset = express.static(publicDir, { index: false, redirect: false, maxAge: '1h' });
app.get('/chat-send.wav', serveAsset);
app.use((req, res, next) => {
  if (/^\/[a-zA-Z0-9_-]+\.(css|js|png|webp|ico|svg|woff2|webmanifest)$/.test(req.path) ||
      ['/Manrope-LICENSE.txt', '/yandex-verification.html', '/yandex_9cd6397d1ec6b021.html'].includes(req.path)) {
    return serveAsset(req, res, next);
  }
  next();
});

app.post('/api/rooms', limit(20), (req, res) => {
  const roomId = 'r_' + randomBytes(16).toString('hex');
  res.json({ roomId, token: invite(roomId) });
});

app.get('/api/room-session', limit(12), (req, res) => {
  issueSession(req, res);
  res.sendStatus(204);
});

app.get(['/api/kodik/search', '/api/yummy/search'], limit(90), async (req, res, next) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (q.length < 2 || q.length > 160 || /[\x00-\x1f]/.test(q)) {
    return res.status(400).json({ error: 'Введите от 2 до 160 символов' });
  }
  try {
    res.json(await searchAnime(q));
  } catch (error) { next(error); }
});

function identifier(value) {
  if (value == null || value === '') return null;
  if (Number.isSafeInteger(value) && value > 0) return value;
  return typeof value === 'string' && /^[a-zA-Z0-9:_-]{1,100}$/.test(value) ? value : undefined;
}

app.post(['/api/kodik/anime/by-selection', '/api/yummy/anime/by-selection'], limit(30),
  express.json({ limit: '8kb', inflate: false }), async (req, res, next) => {
    if (!req.is('application/json')) return res.status(415).json({ error: 'Требуется JSON' });
    const data = req.body;
    const title = typeof data?.title === 'string' ? data.title.trim() : '';
    const shikimoriId = identifier(data?.shikimoriId);
    const kodikId = identifier(data?.kodikId);
    const materialId = identifier(data?.materialId);
    if (!data || Array.isArray(data) || [shikimoriId, kodikId, materialId].includes(undefined) ||
        (data.title != null && typeof data.title !== 'string') || title.length > 500 ||
        (!title && !shikimoriId && !kodikId)) {
      return res.status(400).json({ error: 'Некорректные данные аниме' });
    }
    try {
      const result = await animeBySelection({ title, shikimoriId, kodikId, materialId });
      if (!result) return res.status(404).json({ error: 'Не удалось определить выбранное аниме' });
      res.json(result);
    } catch (error) { next(error); }
  });

app.get('/room.html', (req, res) => res.redirect(301, '/'));
app.get('/room/:roomId', (req, res) => {
  const id = req.params.roomId;
  if (!validRoomId(id)) return res.sendStatus(404);
  if (req.path !== '/room/' + id) return res.redirect(302, '/room/' + id);
  res.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.set('Cache-Control', 'private, no-store');
  if (id !== 'solo') issueSession(req, res);
  return res.sendFile(path.join(publicDir, 'room.html'));
});

app.get('/index.html', (req, res) => res.redirect(301, '/'));
app.get(/^\/anime(?:\/.*)?$/, (req, res) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.setHeader('Cache-Control', 'no-store');
  return res.status(404).sendFile(path.join(__dirname, '../public/index.html'));
});

app.get('/', (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=300');
  return res.sendFile(path.join(__dirname, '../public/index.html'));
});

app.get('/support', (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=300');
  return res.sendFile(path.join(__dirname, '../public/support.html'));
});

app.get('/support.html', (req, res) => {
  return res.redirect(301, '/support');
});

app.use('/api', (req, res) => {
  return res.status(404).json({ error: 'API route not found' });
});

app.use((req, res) => {
  res.status(404);
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.setHeader('Cache-Control', 'no-store');
  return res.sendFile(path.join(__dirname, '../public/index.html'));
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = [400, 403, 404, 413, 415, 416, 503].includes(error.status) ? error.status : 502;
  res.set('Cache-Control', 'no-store');
  res.status(status).json({ error: status < 500 ? 'Некорректный запрос' : 'Сервис временно недоступен' });
});

module.exports = app;
