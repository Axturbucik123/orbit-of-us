const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

const PORT = process.env.PORT || 3000;
const rooms = new Map();

const WORLD_W = 1000;
const WORLD_H = 620;
const TICK_MS = 50;

function randomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function makeRoom() {
  return {
    code: randomCode(),
    createdAt: Date.now(),
    phase: 'lobby',
    players: {},
    pads: [],
    stars: [],
    pulse: { progress: 0, overlapMs: 0, streak: 0 },
    bloom: { progress: 0, needed: 6, cooldown: 0, pairId: 0 },
    finale: { energy: 0, completed: false },
    heartBursts: [],
    lastTick: Date.now(),
    message: 'A tiny universe made for two.'
  };
}

function sanitizeName(name, fallback) {
  const cleaned = String(name || '').trim().replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 18);
  return cleaned || fallback;
}

function getPublicRoomState(room) {
  return {
    code: room.code,
    phase: room.phase,
    players: Object.values(room.players).map(p => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      connected: p.connected,
      x: p.x,
      y: p.y,
      ready: p.ready,
      holding: p.holding,
      trail: p.trail.slice(-24)
    })),
    pulse: room.pulse,
    bloom: room.bloom,
    stars: room.stars,
    pads: room.pads,
    finale: room.finale,
    message: room.message,
    world: { width: WORLD_W, height: WORLD_H }
  };
}

function emitRoom(room) {
  io.to(room.code).emit('room:update', getPublicRoomState(room));
}

function ensurePads(room) {
  if (room.pads.length) return;
  room.pads = [];
  for (let i = 0; i < 3; i++) {
    const y = 140 + i * 140 + Math.random() * 40;
    const x = 170 + Math.random() * 140;
    room.pads.push({ id: `${room.bloom.pairId}-${i}-L`, pair: i, side: 'left', x, y, active: true });
    room.pads.push({ id: `${room.bloom.pairId}-${i}-R`, pair: i, side: 'right', x: WORLD_W - x, y, active: true });
  }
}

function ensureStars(room) {
  if (room.stars.length) return;
  room.stars = Array.from({ length: 36 }, (_, i) => ({
    id: i + 1,
    x: 120 + Math.random() * (WORLD_W - 240),
    y: 90 + Math.random() * (WORLD_H - 180),
    size: 1 + Math.random() * 2.5,
    glow: 0.4 + Math.random() * 0.6
  }));
}

function resetPlayerPositions(room) {
  const ids = Object.keys(room.players);
  ids.forEach((id, index) => {
    const p = room.players[id];
    p.x = index === 0 ? WORLD_W * 0.28 : WORLD_W * 0.72;
    p.y = WORLD_H * 0.52;
    p.holding = false;
    p.trail = [];
  });
}

function goToPhase(room, phase) {
  room.phase = phase;
  room.message = {
    lobby: 'Invite Lina with the room code. When both of you are in, press Ready.',
    pulse: 'Stage 1: Hold SPACE together to charge the heart. You need 3 perfect overlaps.',
    bloom: 'Stage 2: Walk onto mirrored flower pads at the same time to make the garden bloom.',
    finale: 'Stage 3: Move together through the stars. When your trails meet, the sky wakes up.',
    complete: 'You did it. The whole little universe is awake now.'
  }[phase] || room.message;

  if (phase === 'pulse') {
    room.pulse = { progress: 0, overlapMs: 0, streak: 0 };
    resetPlayerPositions(room);
  }
  if (phase === 'bloom') {
    room.bloom = { progress: 0, needed: 6, cooldown: 0, pairId: room.bloom.pairId + 1 };
    room.pads = [];
    ensurePads(room);
    resetPlayerPositions(room);
  }
  if (phase === 'finale') {
    room.finale = { energy: 0, completed: false };
    room.stars = [];
    ensureStars(room);
    resetPlayerPositions(room);
  }
  if (phase === 'complete') {
    room.finale.completed = true;
  }
  emitRoom(room);
}

function maybeStart(room) {
  const players = Object.values(room.players).filter(p => p.connected);
  if (players.length === 2 && players.every(p => p.ready)) {
    goToPhase(room, 'pulse');
  }
}

function distance(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

function tickRoom(room) {
  const players = Object.values(room.players).filter(p => p.connected);
  if (players.length < 1) return;

  if (room.phase === 'pulse') {
    if (players.length === 2 && players.every(p => p.holding)) {
      room.pulse.overlapMs += TICK_MS;
      room.pulse.progress = Math.min(100, (room.pulse.overlapMs / 1200) * 100);
      if (room.pulse.overlapMs >= 1200) {
        room.pulse.streak += 1;
        room.pulse.overlapMs = 0;
        room.pulse.progress = 0;
        io.to(room.code).emit('fx:burst', { kind: 'heart', count: room.pulse.streak });
        if (room.pulse.streak >= 3) {
          goToPhase(room, 'bloom');
          return;
        }
      }
    } else if (room.pulse.overlapMs > 0) {
      room.pulse.overlapMs = Math.max(0, room.pulse.overlapMs - TICK_MS * 1.5);
      room.pulse.progress = Math.max(0, (room.pulse.overlapMs / 1200) * 100);
    }
  }

  if (room.phase === 'bloom') {
    if (room.bloom.cooldown > 0) room.bloom.cooldown -= TICK_MS;
    if (players.length === 2 && room.bloom.cooldown <= 0) {
      for (let pair = 0; pair < 3; pair++) {
        const left = room.pads.find(p => p.pair === pair && p.side === 'left' && p.active);
        const right = room.pads.find(p => p.pair === pair && p.side === 'right' && p.active);
        if (!left || !right) continue;
        const p1 = players[0];
        const p2 = players[1];
        const leftHit = distance(p1, left) < 42 || distance(p2, left) < 42;
        const rightHit = distance(p1, right) < 42 || distance(p2, right) < 42;
        if (leftHit && rightHit) {
          left.active = false;
          right.active = false;
          room.bloom.progress += 1;
          room.bloom.cooldown = 550;
          io.to(room.code).emit('fx:burst', { kind: 'flower', count: room.bloom.progress });
          if (room.bloom.progress >= room.bloom.needed) {
            goToPhase(room, 'finale');
            return;
          }
          if (room.pads.filter(p => p.active).length === 0) {
            room.bloom.pairId += 1;
            room.pads = [];
            ensurePads(room);
          }
          break;
        }
      }
    }
  }

  if (room.phase === 'finale') {
    if (players.length === 2) {
      const [a, b] = players;
      const d = distance(a, b);
      if (d < 120) {
        room.finale.energy = Math.min(100, room.finale.energy + 1.7);
      } else {
        room.finale.energy = Math.max(0, room.finale.energy - 0.8);
      }
      if (room.finale.energy >= 100 && !room.finale.completed) {
        room.message = 'The message unlocked.';
        goToPhase(room, 'complete');
        return;
      }
    }
  }

  emitRoom(room);
}

setInterval(() => {
  for (const room of rooms.values()) {
    tickRoom(room);
    const connectedPlayers = Object.values(room.players).filter(p => p.connected).length;
    if (connectedPlayers === 0 && Date.now() - room.createdAt > 1000 * 60 * 60 * 4) {
      rooms.delete(room.code);
    }
  }
}, TICK_MS);

app.use(express.static(path.join(__dirname, 'public')));

app.get('/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});

io.on('connection', socket => {
  socket.on('room:create', ({ name, avatar }) => {
    let room = makeRoom();
    while (rooms.has(room.code)) room = makeRoom();
    rooms.set(room.code, room);

    const player = {
      id: socket.id,
      name: sanitizeName(name, 'Player 1'),
      avatar: avatar === 'bubu' ? 'bubu' : 'dudu',
      connected: true,
      ready: false,
      x: WORLD_W * 0.28,
      y: WORLD_H * 0.52,
      holding: false,
      trail: []
    };

    room.players[socket.id] = player;
    socket.join(room.code);
    socket.data.roomCode = room.code;
    socket.emit('room:joined', { code: room.code, playerId: socket.id });
    emitRoom(room);
  });

  socket.on('room:join', ({ code, name, avatar }) => {
    const room = rooms.get(String(code || '').toUpperCase());
    if (!room) {
      socket.emit('room:error', { message: 'Room not found.' });
      return;
    }
    if (Object.keys(room.players).length >= 2) {
      socket.emit('room:error', { message: 'This room already has two players.' });
      return;
    }
    const index = Object.keys(room.players).length;
    room.players[socket.id] = {
      id: socket.id,
      name: sanitizeName(name, `Player ${index + 1}`),
      avatar: avatar === 'bubu' ? 'bubu' : 'dudu',
      connected: true,
      ready: false,
      x: index === 0 ? WORLD_W * 0.28 : WORLD_W * 0.72,
      y: WORLD_H * 0.52,
      holding: false,
      trail: []
    };
    socket.join(room.code);
    socket.data.roomCode = room.code;
    socket.emit('room:joined', { code: room.code, playerId: socket.id });
    emitRoom(room);
  });

  socket.on('player:ready', () => {
    const room = rooms.get(socket.data.roomCode);
    const player = room?.players?.[socket.id];
    if (!room || !player) return;
    player.ready = !player.ready;
    emitRoom(room);
    maybeStart(room);
  });

  socket.on('player:move', ({ x, y }) => {
    const room = rooms.get(socket.data.roomCode);
    const player = room?.players?.[socket.id];
    if (!room || !player) return;
    player.x = Math.max(40, Math.min(WORLD_W - 40, Number(x) || 0));
    player.y = Math.max(40, Math.min(WORLD_H - 40, Number(y) || 0));
    player.trail.push({ x: player.x, y: player.y, t: Date.now() });
    if (player.trail.length > 40) player.trail.shift();
  });

  socket.on('player:hold', ({ holding }) => {
    const room = rooms.get(socket.data.roomCode);
    const player = room?.players?.[socket.id];
    if (!room || !player) return;
    player.holding = Boolean(holding);
  });

  socket.on('game:restart', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room) return;
    Object.values(room.players).forEach(p => {
      p.ready = false;
      p.holding = false;
    });
    room.pads = [];
    room.stars = [];
    room.message = 'Invite Lina with the room code. When both of you are in, press Ready.';
    room.phase = 'lobby';
    emitRoom(room);
  });

  socket.on('disconnect', () => {
    const roomCode = socket.data.roomCode;
    if (!roomCode) return;
    const room = rooms.get(roomCode);
    if (!room) return;
    if (room.players[socket.id]) {
      delete room.players[socket.id];
    }
    emitRoom(room);
    if (Object.keys(room.players).length === 0) {
      room.createdAt = Date.now();
    }
  });
});

server.listen(PORT, () => {
  console.log(`Orbit of Us listening on ${PORT}`);
});
