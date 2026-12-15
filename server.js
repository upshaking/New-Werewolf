'use strict';

const http = require('node:http');
const { randomBytes, randomInt, randomUUID } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const { networkInterfaces } = require('node:os');
const path = require('node:path');
const { startGame, getGameView, actGame, tickGame } = require('./game.js');
const { advanceBots } = require('./bots.js');

const MAX_PLAYERS = 13;
const MAX_ROOMS = 300;
const ROOM_IDLE_MS = 6 * 60 * 60 * 1000;
const SOLO_ACTIVE_MS = 90 * 1000;
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_BODY_BYTES = 8 * 1024;
const DEFAULT_SETTINGS = Object.freeze({ sheriff: false, turnSeconds: 45, speechSeconds: 60 });
const BOT_NAMES = ['阿照', '雾枝', '岑风', '小满', '霜河', '青禾', '夜鸦', '泊舟', '松影', '晚星', '沉木', '寒溪'];
const STATIC = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/roles.js', ['roles.js', 'text/javascript; charset=utf-8']],
  ['/assets/white-wolf-king.png', ['assets/white-wolf-king.png', 'image/png']],
  ['/assets/roles-a.png', ['assets/roles-a.png', 'image/png']],
  ['/assets/roles-b.png', ['assets/roles-b.png', 'image/png']],
  ['/assets/roles-a-v2.png', ['assets/roles-a-v2.png', 'image/png']],
  ['/assets/roles-b-v2.png', ['assets/roles-b-v2.png', 'image/png']],
  ['/rules', ['../README.md', 'text/plain; charset=utf-8']],
]);

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(response, status, value) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(value));
}

async function readJson(request) {
  let bytes = 0;
  const chunks = [];
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  if (bytes === 0) return {};
  if (bytes > MAX_BODY_BYTES) throw new RequestError(413, '提交内容太长。');
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')) {
    throw new RequestError(415, '请使用 JSON 提交。');
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (body === null || Array.isArray(body) || typeof body !== 'object') {
      throw new Error('Expected a JSON object');
    }
    return body;
  } catch {
    throw new RequestError(400, '提交内容不是有效的 JSON 对象。');
  }
}

function parseSettings(body, previous = DEFAULT_SETTINGS) {
  const settings = { ...previous };
  if (Object.hasOwn(body, 'sheriff')) {
    if (typeof body.sheriff !== 'boolean') throw new RequestError(400, '请选择是否开启警长。');
    settings.sheriff = body.sheriff;
  }
  for (const [field, label, max] of [['turnSeconds', '操作', 180], ['speechSeconds', '发言', 300]]) {
    if (!Object.hasOwn(body, field)) continue;
    const seconds = body[field];
    if (!Number.isInteger(seconds) || seconds < 5 || seconds > max) {
      throw new RequestError(400, `${label}时限应为 5 至 ${max} 秒的整数。`);
    }
    settings[field] = seconds;
  }
  return settings;
}

function createRoomCode(rooms) {
  let code;
  do {
    code = Array.from({ length: 6 }, () => ROOM_ALPHABET[randomInt(ROOM_ALPHABET.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function playerName(value) {
  if (typeof value !== 'string') throw new RequestError(400, '请输入昵称。');
  const name = value.trim();
  if (!name || Array.from(name).length > 20 || /\p{Cc}/u.test(name)) {
    throw new RequestError(400, '昵称应为 1 至 20 个字符。');
  }
  return name;
}

function addPlayer(room, rawName) {
  if (room.players.length >= MAX_PLAYERS) throw new RequestError(409, '房间已满。');
  const name = playerName(rawName);
  const comparable = (value) => value.normalize('NFKC').toLowerCase();
  if (room.players.some((player) => comparable(player.name) === comparable(name))) {
    throw new RequestError(409, '这个昵称已被使用。');
  }
  const occupied = new Set(room.players.map((player) => player.seat));
  let seat = 1;
  while (occupied.has(seat)) seat += 1;

  const player = { id: randomUUID(), name, seat, bot: false };
  const token = randomBytes(32).toString('base64url');
  room.players.push(player);
  room.players.sort((first, second) => first.seat - second.seat);
  room.sessions.set(token, player.id);
  room.hostId ??= player.id;
  return { code: room.code, token };
}

function dealRoom(room, now) {
  startGame(room, now);
  room.round += 1;
}

function createRoom(rooms, body, mode, now) {
  if (rooms.size >= MAX_ROOMS) throw new RequestError(503, '房间暂时已满，请稍后再试。');
  const room = {
    code: createRoomCode(rooms), mode, players: [], bots: new Set(), sessions: new Map(),
    hostId: null, settings: parseSettings(body), game: null, round: 0, lastActivity: now,
  };
  const session = addPlayer(room, body.name);
  if (mode === 'solo') {
    for (const [index, label] of BOT_NAMES.entries()) {
      const id = randomUUID();
      const name = label === room.players[0].name ? `${label} · AI` : label;
      room.players.push({ id, name, seat: index + 2, bot: true });
      room.bots.add(id);
    }
    dealRoom(room, now);
  }
  rooms.set(room.code, room);
  return session;
}

function memberSession(room, request) {
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.authorization ?? '')?.[1];
  const playerId = room.sessions.get(token);
  if (!playerId) throw new RequestError(401, '找不到这个座位，请重新加入房间。');
  return { token, playerId };
}

function lanInviteOrigin(request) {
  const loopbackHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;
  const loopbackAddress = /^(?:127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/;
  if (!loopbackHost.test(request.headers.host ?? '') || !loopbackAddress.test(request.socket.remoteAddress ?? '')) return null;
  const addresses = Object.values(networkInterfaces()).flat()
    .filter((entry) => entry?.family === 'IPv4' && !entry.internal)
    .map((entry) => entry.address);
  const address = addresses.find((value) => value.startsWith('192.168.'))
    ?? addresses.find((value) => /^(?:10\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(value));
  return address ? `http://${address}:${request.socket.localPort}` : null;
}

function roomView(room, playerId, now, request) {
  const game = room.game ? getGameView(room, playerId) : null;
  if (game) game.players = game.players.map((player) => ({ ...player, bot: room.bots.has(player.id) }));
  return {
    code: room.code,
    mode: room.mode,
    round: room.round,
    players: room.players,
    selfId: playerId,
    hostId: room.hostId,
    settings: room.settings,
    inviteOrigin: room.mode === 'multiplayer' ? lanInviteOrigin(request) : null,
    serverTime: now,
    game,
  };
}

function checkHost(room, playerId) {
  if (playerId !== room.hostId) throw new RequestError(403, '只有房主可以执行这个操作。');
}

function leaveRoom(rooms, room, session) {
  if (room.game) {
    throw new RequestError(409, '发牌后座位会保留至返回大厅。');
  }

  room.players = room.players.filter((player) => player.id !== session.playerId);
  room.sessions.delete(session.token);
  if (!room.players.length) rooms.delete(room.code);
  if (room.hostId === session.playerId) room.hostId = room.players[0]?.id ?? null;
}

async function routeApi(rooms, request, response, pathname) {
  const method = request.method;
  if (method === 'POST' && (pathname === '/api/rooms' || pathname === '/api/solo')) {
    const body = await readJson(request);
    const mode = pathname === '/api/solo' ? 'solo' : 'multiplayer';
    return sendJson(response, 201, createRoom(rooms, body, mode, Date.now()));
  }

  const match = /^\/api\/rooms\/([A-Za-z0-9]{6})(?:\/(join|settings|start|action|reset|leave))?$/.exec(pathname);
  if (!match) throw new RequestError(404, '这个页面不存在。');
  const [, code, command] = match;
  const room = rooms.get(code.toUpperCase());
  if (!room) throw new RequestError(404, '找不到这个房间。');
  if (method === 'POST' && command === 'join') {
    const body = await readJson(request);
    if (rooms.get(room.code) !== room) throw new RequestError(404, '这个房间已关闭。');
    if (room.mode === 'solo' || room.game) throw new RequestError(409, '房间当前未开放加入。');
    const session = addPlayer(room, body.name);
    room.lastActivity = Date.now();
    return sendJson(response, 201, session);
  }

  const session = memberSession(room, request);
  const { playerId } = session;
  if (method === 'GET' && !command) {
    const now = Date.now();
    room.lastActivity = now;
    if (room.game) tickGame(room, now);
    return sendJson(response, 200, roomView(room, playerId, now, request));
  }
  if (method !== 'POST' || !command) throw new RequestError(405, '这个操作不支持当前请求方式。');

  const body = await readJson(request);
  if (room.sessions.get(session.token) !== playerId) throw new RequestError(401, '该座位已退出房间。');
  const now = Date.now();
  room.lastActivity = now;
  if (room.game) tickGame(room, now);

  switch (command) {
    case 'settings':
      checkHost(room, playerId);
      if (room.game) throw new RequestError(409, '发牌后设置已锁定。');
      room.settings = parseSettings(body, room.settings);
      break;
    case 'start':
      checkHost(room, playerId);
      if (room.game) throw new RequestError(409, '房间已经发牌。');
      if (room.players.length !== MAX_PLAYERS) throw new RequestError(409, '需要 13 位玩家才能开局。');
      dealRoom(room, now);
      break;
    case 'action':
      if (!room.game) throw new RequestError(409, '发牌后才能行动。');
      if (body.round != null && body.round !== room.round) throw new RequestError(409, '已经发了新一局的牌，请重新选择。');
      try {
        actGame(room, playerId, body, now);
      } catch (error) {
        if (!(error instanceof Error) || error.name !== 'Error') throw error;
        throw new RequestError(400, error.message);
      }
      break;
    case 'reset':
      checkHost(room, playerId);
      if (room.mode === 'solo') {
        room.game = null;
        dealRoom(room, now);
        break;
      }
      if (!room.game || !getGameView(room, playerId).winner) {
        throw new RequestError(409, '对局结算后才可以返回大厅。');
      }
      room.game = null;
      break;
    case 'leave':
      leaveRoom(rooms, room, session);
      return sendJson(response, 200, { left: true });
    default:
      throw new RequestError(405, '这个操作不支持当前请求方式。');
  }
  return sendJson(response, 200, roomView(room, playerId, now, request));
}

function createAppServer() {
  const rooms = new Map();
  const server = http.createServer({ requestTimeout: 15000 }, async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'same-origin');
    try {
      const pathname = new URL(request.url, 'http://localhost').pathname;
      if (pathname.startsWith('/api/')) {
        await routeApi(rooms, request, response, pathname);
        return;
      }
      const file = STATIC.get(pathname);
      if (!file || (request.method !== 'GET' && request.method !== 'HEAD')) {
        throw new RequestError(404, '这个页面不存在。');
      }
      const [filename, mime] = file;
      const content = await readFile(path.join(__dirname, 'public', filename));
      response.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': content.length,
        'Cache-Control': mime === 'image/png' ? 'public, max-age=3600' : 'no-cache',
      });
      response.end(request.method === 'HEAD' ? undefined : content);
    } catch (error) {
      if (error instanceof RequestError) {
        sendJson(response, error.status, { error: error.message });
      } else {
        console.error(error);
        sendJson(response, 500, { error: '服务器暂时无法完成这个操作。' });
      }
    }
  });

  const timer = setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      if (now - room.lastActivity > ROOM_IDLE_MS) {
        rooms.delete(room.code);
        continue;
      }
      if (!room.game) continue;
      try {
        tickGame(room, now);
        if (room.mode === 'solo' && now - room.lastActivity < SOLO_ACTIVE_MS) advanceBots(room, now);
      } catch (error) {
        console.error(`Room ${room.code} could not advance`, error);
      }
    }
  }, 250);
  timer.unref();
  server.on('close', () => clearInterval(timer));
  return server;
}

if (require.main === module) {
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? '0.0.0.0';
  const server = createAppServer();
  server.listen(port, host, () => {
    const address = server.address();
    const displayHost = host === '0.0.0.0' ? 'localhost' : host.includes(':') ? `[${host}]` : host;
    console.log(`狼人杀改：http://${displayHost}:${address.port}`);
  });
}

module.exports = { createAppServer };
