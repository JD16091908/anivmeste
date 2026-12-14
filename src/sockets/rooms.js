const { isKodikOrigin } = require('../services/kodik');
const catCatalog = require('../../public/cat-catalog');
const { validRoomId, bucket, validInvite, invite } = require('../security');
const rooms = new Map();
// roomId -> {
//   users: Map(userKey -> user),
//   hostKey,
//   state,
//   cleanupTimer,
//   createdAt,
//   lastHostSeenAt,
//   adUsers: Set(userKey),
//   resumeAfterAds
// }

const ROOM_EMPTY_TTL_MS = 30 * 60 * 1000;

const EMPTY_PLAYBACK = () => ({
  paused: true,
  currentTime: 0,
  updatedAt: Date.now()
});

function createEmptyState() {
  return {
    animeId: null,
    animeUrl: null,
    episodeNumber: null,
    embedUrl: null,
    title: null,
    playback: EMPTY_PLAYBACK()
  };
}

function cleanText(value, max) {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, max) : '';
}

function sanitizeUsername(username) {
  return cleanText(username, 30).replace(/\s+/g, ' ') || 'Гость';
}

function normalizeTime(value, fallback = 0) {
  return Number.isFinite(value) && value >= 0 && value <= 604800 ? value : fallback;
}

function clearRoomCleanup(room) {
  if (!room?.cleanupTimer) return;

  clearTimeout(room.cleanupTimer);
  room.cleanupTimer = null;
}

function scheduleRoomCleanup(roomId, room) {
  clearRoomCleanup(room);

  room.cleanupTimer = setTimeout(() => {
    const currentRoom = rooms.get(roomId);

    if (!currentRoom) return;
    if (currentRoom.users.size > 0) return;

    rooms.delete(roomId);
  }, ROOM_EMPTY_TTL_MS).unref();
}

function getRoom(roomId) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, {
      users: new Map(),
      chatStyles: new Map(),
      hostKey: null,
      version: 0,
      barrier: 0,
      media: 0,
      state: createEmptyState(),
      cleanupTimer: null,
      createdAt: Date.now(),
      lastHostSeenAt: 0,
      adUsers: new Set(),
      resumeAfterAds: false
    });
  }

  return rooms.get(roomId);
}

function getEffectivePlayback(playback) {
  const safe = playback || EMPTY_PLAYBACK();
  const currentTime = normalizeTime(safe.currentTime, 0);
  const updatedAt = Number(safe.updatedAt || Date.now()) || Date.now();
  const paused = !!safe.paused;

  if (paused) {
    return {
      paused,
      currentTime,
      updatedAt
    };
  }

  const elapsed = Math.max(0, (Date.now() - updatedAt) / 1000);

  return {
    paused,
    currentTime: currentTime + elapsed,
    updatedAt: Date.now()
  };
}

function setRoomPlayback(room, playbackPatch = {}) {
  const current = getEffectivePlayback(room.state.playback);

  room.state.playback = {
    paused: typeof playbackPatch.paused === 'boolean' ? playbackPatch.paused : current.paused,
    currentTime: normalizeTime(playbackPatch.currentTime, current.currentTime),
    updatedAt: Date.now()
  };

  return room.state.playback;
}

function buildUsersList(room) {
  const hostIsOnline = room.hostKey ? room.users.has(room.hostKey) : false;

  return [...room.users.values()].map((user) => ({
    username: user.username,
    chatStyle: user.style.chatStyle,
    catId: user.style.catId,
    isHost: user.userKey === room.hostKey,
    hostIsOnline,
    currentTime: normalizeTime(user.currentTime, 0),
    playbackPaused: !!user.paused,
    timeUpdatedAt: user.timeUpdatedAt || 0,
    inAdvertisement: room.adUsers.has(user.userKey)
  }));
}

function emitUsers(io, roomId, room) {
  io.to('watch:' + roomId).emit('room-users', buildUsersList(room));
}

function snapshot(room) {
  return {
    ...room.state,
    media: room.media,
    version: room.version,
    playback: getEffectivePlayback(room.state.playback),
    adUsersCount: room.adUsers.size,
    hostIsOnline: room.users.has(room.hostKey)
  };
}

function publish(io, id, room, reason, endedTogether = false) {
  room.version++;
  if (reason === 'ads' || reason === 'video') room.barrier = room.version;
  io.to('watch:' + id).emit('room-state', { ...snapshot(room), reason, endedTogether });
}

function setAd(io, id, room, key, active) {
  if (room.adUsers.has(key) === active) return;
  if (active) {
    if (!room.adUsers.size) {
      room.resumeAfterAds = !room.state.playback.paused;
      setRoomPlayback(room, { paused: true });
    }
    room.adUsers.add(key);
  } else {
    room.adUsers.delete(key);
    if (!room.adUsers.size) {
      setRoomPlayback(room, { paused: !room.resumeAfterAds });
      room.resumeAfterAds = false;
    }
  }
  publish(io, id, room, 'ads');
  emitUsers(io, id, room);
}

function safeEmbed(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value.startsWith('//') ? 'https:' + value : value);
    const allowed = (process.env.KODIK_EMBED_HOSTS || '').split(',').map(x => x.trim()).filter(Boolean);
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !(isKodikOrigin(url.origin) || allowed.includes(url.hostname))) return null;
    return url.href;
  } catch {
    return null;
  }
}

// Keep a room-local style across renames and short disconnects.
function availableCats(room) {
  const taken = new Set([...room.users.values()].map(user => user.style.catId));
  return catCatalog.map((_, index) => index).filter(index => !taken.has(index));
}

function randomCat(available) {
  return available[Math.floor(Math.random() * available.length)] ?? Math.floor(Math.random() * catCatalog.length);
}

function chatStyleFor(room, key) {
  const styles = room.chatStyles;
  const available = availableCats(room);
  if (styles.has(key)) {
    const saved = styles.get(key);
    if (available.length && !available.includes(saved.catId)) saved.catId = randomCat(available);
    return saved;
  }
  if (styles.size >= 256) {
    for (const previous of styles.keys()) {
      if (!room.users.has(previous)) {
        styles.delete(previous);
        break;
      }
    }
  }
  const used = new Set([...styles.values()].map(style => style.chatStyle));
  let slot = 0;
  while (used.has(slot)) slot++;
  const style = { chatStyle: slot, catId: randomCat(available) };
  styles.set(key, style);
  return style;
}

const CHAT_RULES_VERSION = 2;

function registerRoomSockets(io) {
  io.on('connection', socket => {
    let id, key, room;
    let acceptedRules = false;
    const joinTimeout = setTimeout(() => socket.disconnect(true), 15000);
    const incoming = bucket(60, 20);
    const limits = new Map([
      ['create-invite', bucket(8, 1)],
      ['chat-message', bucket(6, 1)], ['change-cat', bucket(4, 0.5)],
      ['change-username', bucket(4, 0.3)], ['change-video', bucket(8, 2)],
      ['request-sync', bucket(4, 1)], ['update-user-time', bucket(4, 2)],
      ['player-control', bucket(25, 10)], ['viewer-ad-state', bucket(10, 2)]
    ]);
    socket.use(([event, data], next) => {
      if (!incoming()) return socket.disconnect(true);
      if (!data || typeof data !== 'object' || Array.isArray(data) || Buffer.isBuffer(data)) return;
      const allow = limits.get(event);
      if (allow && !allow()) {
        if (event === 'chat-message') socket.emit('system-message', { text: 'Слишком часто. Подождите немного.' });
        if (event === 'change-video' && room) sync();
        return;
      }
      next();
    });
    const sync = () => socket.emit('sync-state', {
      ...snapshot(room), isHost: key === room.hostKey, rulesVersion: CHAT_RULES_VERSION,
      chatStyle: room.users.get(key).style.chatStyle
    });

    socket.on('join-room', data => {
      if (room || !data) return;
      id = data.roomId;
      if (!validRoomId(id) || id === 'solo') return socket.emit('join-error', { message: 'Некорректное имя комнаты' });
      if (!validInvite(id, data.token)) {
        return socket.emit('join-error', { message: 'Нужна действующая ссылка. Попросите участника нажать «Пригласить».' });
      }
      key = socket.data.session;
      if (!key) return socket.disconnect(true);
      if (!rooms.has(id) && (rooms.size >= 2000 || !socket.request.connectionBudget.createRoom())) {
        return socket.emit('join-error', { message: 'Сервер занят. Попробуйте позже.' });
      }
      const target = getRoom(id);
      if (target.users.size >= 64 && !target.users.has(key)) {
        return socket.emit('join-error', { message: 'Комната заполнена' });
      }
      clearTimeout(joinTimeout);
      room = target;
      const old = room.users.get(key);
      if (old) io.sockets.sockets.get(old.socketId)?.disconnect(true);
      clearRoomCleanup(room);
      socket.join('watch:' + id);
      room.users.set(key, {
        style: chatStyleFor(room, key),
        socketId: socket.id, userKey: key, username: sanitizeUsername(data.username),
        currentTime: 0, paused: true, timeUpdatedAt: Date.now()
      });
      room.hostKey ||= key;
      if (key === room.hostKey) room.lastHostSeenAt = Date.now();
      sync();
      emitUsers(io, id, room);
    });

    function listen(event, handler) {
      socket.on(event, data => {
        if (!room || data?.roomId !== id) return;
        const user = room.users.get(key);
        if (user?.socketId === socket.id) handler(data, user);
      });
    }

    listen('create-invite', () => socket.emit('invite-created', { token: invite(id) }));
    listen('request-sync', sync);
    listen('change-cat', (data, user) => {
      const available = availableCats(room);
      const id = data.catId === 'random' && available.length ? randomCat(available) : data.catId;
      if (!available.includes(id)) {
        socket.emit('cat-error');
        return;
      }
      user.style.catId = id;
      emitUsers(io, data.roomId, room);
      socket.emit('cat-saved');
    });
    listen('change-username', (data, user) => {
      user.username = sanitizeUsername(data.username);
      emitUsers(io, id, room);
    });
    listen('update-user-time', (data, user) => {
      if (data.media !== room.media || !Number.isFinite(data.currentTime) || typeof data.paused !== 'boolean') return;
      user.currentTime = normalizeTime(data.currentTime, user.currentTime);
      user.paused = !!data.paused;
      user.timeUpdatedAt = Date.now();
      emitUsers(io, id, room);
    });

    listen('change-video', data => {
      if (key !== room.hostKey) return;
      if (data.media !== room.media || room.adUsers.size) return sync();
      const embedUrl = safeEmbed(data.embedUrl);
      if (!embedUrl) {
        socket.emit('join-error', { message: 'Адрес плеера не разрешён сервером.' });
        return sync();
      }
      const label = v => Number.isFinite(v) ? String(v) : cleanText(v, 250);
      const episode = n => Number.isSafeInteger(n) && n > 0 && n <= 100000 ? n : 1;
      const keepTime = data.keepTime === true && room.state.embedUrl;
      const previous = getEffectivePlayback(room.state.playback);
      room.lastHostSeenAt = Date.now();
      room.media++;
      room.state = {
        animeId: label(data.animeId), animeUrl: label(data.animeUrl),
        embedUrl, title: label(data.title), translationId: label(data.translationId),
        translationTitle: label(data.translationTitle),
        episodeNumber: episode(data.episodeNumber), season: episode(data.season),
        lastHostCommand: 'change-video', lastHostAt: room.lastHostSeenAt,
        playback: keepTime ? previous : { ...EMPTY_PLAYBACK(), paused: data.playing !== true }
      };
      publish(io, id, room, 'video');
      emitUsers(io, id, room);
    });

    listen('player-control', data => {
      if (key !== room.hostKey || data.media !== room.media || !room.state.embedUrl ||
          !['play', 'pause', 'seek', 'tick'].includes(data.action) ||
          normalizeTime(data.currentTime, -1) < 0 ||
          !Number.isInteger(data.version) || data.version < room.barrier || data.version > room.version) return;
      if (room.adUsers.size) return;
      room.lastHostSeenAt = room.state.lastHostAt = Date.now();
      if (data.action !== 'tick') room.state.lastHostCommand = data.action;
      setRoomPlayback(room, {
        currentTime: data.currentTime,
        paused: data.action === 'pause' || (data.action !== 'play' && room.state.playback.paused)
      });
      const endedTogether = (data.action === 'pause' && data.ended === true) || data.nearEnd === true;
      publish(io, id, room, data.action, endedTogether);
    });
    listen('viewer-ad-state', data => {
      if (data.media === room.media && room.state.embedUrl && typeof data.inAdvertisement === 'boolean') {
        setAd(io, id, room, key, data.inAdvertisement);
      }
    });
    listen('accept-chat-rules', data => {
      acceptedRules = data.rulesVersion === CHAT_RULES_VERSION;
    });
    listen('chat-message', (data, user) => {
      const message = cleanText(data.message, 300);
      if (!message || !acceptedRules || data.rulesVersion !== CHAT_RULES_VERSION) return;
      const entry = {
        username: user.username, message, ...user.style,
        time: new Date().toLocaleTimeString('ru-RU', {
          timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit'
        })
      };
      socket.to('watch:' + id).emit('chat-message', entry);
      socket.emit('chat-message', { ...entry, isSelf: true });
    });
    socket.on('disconnect', () => {
      clearTimeout(joinTimeout);
      if (room?.users.get(key)?.socketId !== socket.id) return;
      room.users.delete(key);
      if (room.adUsers.has(key)) setAd(io, id, room, key, false);
      else emitUsers(io, id, room);
      if (!room.users.size) scheduleRoomCleanup(id, room);
    });
  });
}

module.exports = { registerRoomSockets };
