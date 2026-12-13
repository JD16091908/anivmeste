const http = require('http');
const { Server } = require('socket.io');

const app = require('./src/app');
const { PORT } = require('./src/server-config');
const { sameSite, socketAddress, readSession, bucket } = require('./src/security');
const { registerRoomSockets } = require('./src/sockets/rooms');

const server = http.createServer({
  headersTimeout: 15000, requestTimeout: 30000, maxHeaderSize: 16384
}, app);
const addresses = new Map();
const prune = setInterval(() => {
  for (const [ip, entry] of addresses) {
    if (!entry.active && Date.now() - entry.last > 120000) addresses.delete(ip);
  }
}, 60000);
prune.unref();

const io = new Server(server, {
  transports: ['websocket', 'polling'],
  maxHttpBufferSize: 16384,
  connectTimeout: 12000,
  pingInterval: 25000,
  pingTimeout: 20000,
  allowRequest: (req, callback) => {
    if (!sameSite(req)) return callback('Forbidden', false);
    const ip = socketAddress(req);
    let entry = addresses.get(ip);
    if (!entry) {
      if (addresses.size >= 10000) return callback('Busy', false);
      entry = { active: 0, allow: bucket(40, 1), createRoom: bucket(20, 1 / 6) };
      addresses.set(ip, entry);
    }
    entry.last = Date.now();
    if (entry.active >= 40 || !entry.allow()) return callback('Busy', false);
    req.connectionBudget = entry;
    callback(null, true);
  }
});

io.engine.on('connection', connection => {
  const entry = connection.request.connectionBudget;
  entry.active++;
  connection.once('close', () => { entry.active--; });
});
io.use((socket, next) => {
  const session = readSession(socket.request);
  if (!session) return next(new Error('SESSION_REQUIRED'));
  socket.data.session = session;
  next();
});
registerRoomSockets(io);

if (require.main === module) server.listen(PORT, '0.0.0.0', () => {
  console.log(`✅ Сервер запущен: http://localhost:${PORT}`);
});

module.exports = { server, io };
