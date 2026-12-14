const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { io: client } = require('socket.io-client');

// No external services or real credentials are used by these tests.
process.env.NODE_ENV = 'test';
process.env.RENDER = 'false';
process.env.TRUST_PROXY_HOPS = '0';
process.env.KODIK_TOKEN = '';
process.env.KODIK_EMBED_HOSTS = 'video.example';
const { server, io } = require('../server');
const { readSession, validRoomId, bucket } = require('../src/security');
const russianLayout = require('../public/search-layout');
let base;

before(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
});
after(() => new Promise(resolve => io.close(resolve)));

test('Only solo allows direct banner scripts and shared banners stay sandboxed', async () => {
  const sources = [];
  const clientCode = await (await fetch(base + '/banner.js')).text();
  for (const size of ['320x50', '728x90']) {
    const res = await fetch(base + '/ads/' + size);
    assert.equal(res.status, 200);
    const html = await res.text();
    const csp = res.headers.get('content-security-policy');
    const nonce = html.match(/<script nonce="([^"]+)"/)[1];
    assert.ok(csp.includes("script-src 'nonce-" + nonce + "' https://bancadeltempoidea.org"));
    assert.match(csp, /sandbox allow-scripts/);
    assert.doesNotMatch(csp, /allow-same-origin|allow-top-navigation/);
    assert.match(csp, /frame-ancestors 'self'/);
    const options = JSON.parse(html.match(/window.atOptions = (.+);/)[1]);
    assert.equal(options.width + 'x' + options.height, size);
    assert.equal(options.format, 'iframe');
    sources.push('https://bancadeltempoidea.org/22/' + options.key);
    assert.ok(clientCode.includes("'" + size + "': '" + options.key + "'"));
    assert.ok(html.includes('src="https://bancadeltempoidea.org/22/' + options.key + '"'));
  }
  assert.equal((await fetch(base + '/ads/other')).status, 404);
  for (const path of ['/room/solo', '/room/testing']) {
    const res = await fetch(base + path);
    const policy = res.headers.get('content-security-policy');
    if (path === '/room/solo') assert.ok(policy.includes("script-src 'self' " + sources.reverse().join(' ') + ";"));
    else assert.doesNotMatch(policy, /bancadeltempoidea/);
    const html = await res.text();
    assert.match(html, /id="watchBanner" hidden/);
    assert.doesNotMatch(html, /bancadeltempoidea/);
  }
});

async function cookie() {
  const res = await fetch(base + '/room/testing');
  const header = res.headers.get('set-cookie');
  assert.match(header, /HttpOnly/i);
  assert.match(header, /SameSite=Lax/i);
  assert.match(res.headers.get('cache-control'), /no-store/);
  return header.split(';')[0];
}

function open(t, session, transports) {
  const socket = client(base, {
    extraHeaders: { Cookie: session, Origin: base },
    transports, reconnection: false, forceNew: true
  });
  t.after(() => socket.close());
  return socket;
}

async function join(socket, { roomId, token }) {
  const sync = once(socket, 'sync-state');
  socket.emit('join-room', { roomId, token, username: 'Зритель' });
  return (await sync)[0];
}

test('Public pages have a script policy and do not expose private files', async () => {
  for (const route of ['/', '/support', '/room/solo', '/room/testing']) {
    const res = await fetch(base + route);
    assert.equal(res.status, 200);
    const policy = res.headers.get('content-security-policy');
    if (route !== '/room/solo') assert.match(policy, /script-src 'self'\s*;/);
    assert.match(policy, /frame-ancestors 'none'/);
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.doesNotMatch(await res.text(), /<script\s*>/i);
  }
  for (const file of ['/kodik.txt', '/.kodik-private.txt', '/.env', '/package.json']) {
    assert.equal((await fetch(base + file)).status, 404);
  }
  assert.equal((await fetch(base + '/room/solo')).headers.get('set-cookie'), null);
});

test('API validates inputs, origins and response privacy before returning data', async () => {
  for (const name of ['kodik','yummy']) {
    const url = base + '/api/' + name;
    assert.equal((await fetch(url + '/search?q=a')).status, 400);
    assert.equal((await fetch(url + '/search?q=test', { headers: { Origin: 'https://other.example' } })).status, 403);
    const post = body => fetch(url + '/anime/by-selection', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    assert.equal((await post({title: []})).status, 400);
    assert.equal((await post({title: 'a'.repeat(9000)})).status, 413);
    const unavailable = await fetch(url + '/search?q=test');
    assert.equal(unavailable.status, 503);
    assert.deepEqual(Object.keys(await unavailable.json()), ['error']);
  }
});

test('Room identity comes from a signed session', { timeout: 5000 }, async t => {
  const original = await cookie();
  const identity = readSession({headers:{cookie: original}});
  assert.ok(identity);
  const refresh = await fetch(base + '/api/room-session', { headers: { Cookie: original } });
  assert.equal(readSession({headers:{cookie:refresh.headers.get('set-cookie')}}), identity);
  const invalid = original.slice(0, -1) + (original.endsWith('a') ? 'b' : 'a');
  assert.equal(readSession({headers:{cookie:invalid}}), null);
  const socket = open(t, invalid, ['websocket']);
  const [error] = await once(socket, 'connect_error');
  assert.equal(error.message, 'SESSION_REQUIRED');
});

async function createRoom() {
  const response = await fetch(base + '/api/rooms', { method: 'POST' });
  assert.equal(response.status, 200);
  return response.json();
}

test('Only complete invitations for the right room can join', { timeout: 6000 }, async t => {
  const first = await createRoom();
  const second = await createRoom();
  assert.notEqual(first.roomId, second.roomId);
  const visitor = open(t, await cookie());
  for (const token of [undefined, second.token, first.token.slice(1), 'invalid']) {
    visitor.emit('join-room', { roomId: first.roomId, token });
    await once(visitor, 'join-error');
  }
  const host = open(t, await cookie());
  assert.equal((await join(host, first)).isHost, true);
  const copy = async () => {
    host.emit('create-invite', { roomId: first.roomId });
    return (await once(host, 'invite-created'))[0].token;
  };
  const a = await copy(), b = await copy();
  assert.equal(new Set([first.token, a, b]).size, 3);
  assert.equal((await join(visitor, { ...first, token: a })).isHost, false);
  assert.equal((await join(open(t, await cookie()), { ...first, token: b })).isHost, false);
});

test('Host, viewer, chat, avatar and reconnect use separate sessions', { timeout: 10000 }, async t => {
  const link = await createRoom();
  const session = await cookie();
  const host = open(t, session, ['websocket']);
  const hostState = await join(host, link);
  assert.equal(hostState.isHost, true);
  const guest = open(t, await cookie(), ['polling']);
  const initial = await join(guest, link);
  assert.equal(initial.isHost, false);
  const { roomId } = link;
  const video = { roomId, media: initial.media, title: 'Test', embedUrl: 'https://video.example/episode' };
  guest.emit('change-video', video);
  guest.emit('request-sync', { roomId });
  assert.equal((await once(guest, 'sync-state'))[0].embedUrl, null);
  const update = once(guest, 'room-state');
  host.emit('change-video', video);
  const [state] = await update;
  assert.equal(state.embedUrl, video.embedUrl);
  const playback = once(guest, 'room-state');
  host.emit('player-control', { roomId, media: state.media, version: state.version, action: 'pause', currentTime: 42 });
  assert.equal((await playback)[0].playback.currentTime, 42);
  const rulesVersion = initial.rulesVersion;
  guest.emit('accept-chat-rules', { roomId, rulesVersion });
  guest.emit('change-cat', { roomId, catId: 'random' });
  await once(guest, 'cat-saved');
  const message = once(host, 'chat-message');
  guest.emit('chat-message', { roomId, rulesVersion, message: 'Привет' });
  const [entry] = await message;
  assert.equal(entry.message, 'Привет');
  assert.ok(Number.isInteger(entry.catId));
  assert.equal(entry.userKey, undefined);
  host.close();
  const again = await join(open(t, session), link);
  assert.equal(again.isHost, true);
  assert.equal(again.playback.currentTime, 42);
});

test('Local rate limits, room names and keyboard conversion', () => {
  const allow = bucket(2, 0);
  assert.deepEqual([allow(), allow(), allow()], [true, true, false]);
  assert.equal(validRoomId('r_abc123'), true);
  assert.equal(validRoomId('a/b'), false);
  assert.equal(russianLayout('l;jl;j'), 'джоджо');
});
