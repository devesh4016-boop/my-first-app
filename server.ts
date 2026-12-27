import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  MAX_ROOM_PLAYERS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  type MpClientMessage,
  type MpConvoyState,
  type MpErrorCode,
  type MpGameMode,
  type MpLobbySettings,
  type MpPlayerState,
  type MpRoomSnapshot,
  type MpServerMessage,
} from './src/game/mpTypes.ts';
import type { ContractZoneId, EquipmentId, PaintId, VehicleId, WeatherId } from './src/game/types.ts';
import { ServerSnowState } from './serverSnow.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MAX_ACTIVE_ROOMS = 200;
const HEARTBEAT_MS = 25_000;
const MAX_MESSAGES_PER_SEC = 35;

const VALID_VEHICLES = new Set<VehicleId>(['pickup', 'tractor', 'dump', 'titan']);
const VALID_PAINTS = new Set<PaintId>(['crimson', 'mint', 'marigold', 'pine']);
const VALID_EQUIPMENT = new Set<EquipmentId>(['straight', 'vplow', 'wing', 'blower', 'brine', 'loader']);
const VALID_ZONES = new Set<ContractZoneId>(['all', 'driveways', 'square', 'highway']);
const VALID_WEATHERS = new Set<WeatherId>(['morning', 'dusk', 'blizzard', 'night_ice']);
const VALID_MODES = new Set<MpGameMode>(['coop', 'turf_war']);

interface ConnectedClient {
  id: string;
  ws: WebSocket;
  roomCode: string | null;
  isAlive: boolean;
  rateWindowStart: number;
  rateCount: number;
}

interface InternalRoom {
  code: string;
  hostId: string;
  status: 'lobby' | 'playing';
  settings: MpLobbySettings;
  players: Map<string, MpPlayerState>;
  playerOrder: string[];
  playerPlowing: Map<string, boolean>;
  snow: ServerSnowState;
  convoy: MpConvoyState;
  matchStartedAt: number | null;
  createdAt: number;
}

const CONVOY_MAX_DIST_SQ = 15.0 * 15.0;
const CONVOY_MIN_HEADING_DOT = 0.55;
const CONVOY_MIN_SPEED = 1.5;

const clients = new Map<string, ConnectedClient>();
const rooms = new Map<string, InternalRoom>();

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 64; attempt++) {
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += ROOM_CODE_ALPHABET[crypto.randomInt(ROOM_CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  throw new Error('Failed to allocate unique room code');
}

function sanitizeNickname(raw: unknown): string {
  if (typeof raw !== 'string') return 'PlowDriver';
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .trim()
    .slice(0, 20);
  return cleaned.length > 0 ? cleaned : 'PlowDriver';
}

function sanitizeCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toUpperCase();
  if (code.length !== ROOM_CODE_LENGTH) return null;
  for (let i = 0; i < code.length; i++) {
    if (!ROOM_CODE_ALPHABET.includes(code[i])) return null;
  }
  return code;
}

function safeVehicle(raw: unknown): VehicleId {
  return typeof raw === 'string' && VALID_VEHICLES.has(raw as VehicleId)
    ? (raw as VehicleId)
    : 'pickup';
}

function safePaint(raw: unknown): PaintId {
  return typeof raw === 'string' && VALID_PAINTS.has(raw as PaintId)
    ? (raw as PaintId)
    : 'crimson';
}

function safeEquipment(raw: unknown): EquipmentId {
  return typeof raw === 'string' && VALID_EQUIPMENT.has(raw as EquipmentId)
    ? (raw as EquipmentId)
    : 'straight';
}

function safeFiniteNum(raw: unknown, min: number, max: number, fallback = 0): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.max(min, Math.min(max, raw));
}

function sendJson(ws: WebSocket, msg: MpServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function sendError(ws: WebSocket, code: MpErrorCode, message: string): void {
  sendJson(ws, { type: 'error', error: { code, message } });
}

function snapshotRoom(room: InternalRoom): MpRoomSnapshot {
  const orderedPlayers: MpPlayerState[] = [];
  for (const id of room.playerOrder) {
    const p = room.players.get(id);
    if (p) orderedPlayers.push({ ...p });
  }
  return {
    code: room.code,
    hostId: room.hostId,
    status: room.status,
    settings: { ...room.settings },
    players: orderedPlayers,
    maxPlayers: MAX_ROOM_PLAYERS,
    matchStartedAt: room.matchStartedAt,
  };
}

function broadcastRoom(room: InternalRoom, msg: MpServerMessage, excludeId?: string): void {
  for (const id of room.playerOrder) {
    if (id === excludeId) continue;
    const c = clients.get(id);
    if (c && c.ws.readyState === WebSocket.OPEN) {
      sendJson(c.ws, msg);
    }
  }
}

function removePlayerFromRoom(client: ConnectedClient): void {
  const code = client.roomCode;
  if (!code) return;
  client.roomCode = null;

  const room = rooms.get(code);
  if (!room) return;

  const departing = room.players.get(client.id);
  const departingName = departing?.nickname ?? 'Player';
  const wasHost = room.hostId === client.id;

  room.players.delete(client.id);
  room.playerPlowing.delete(client.id);
  room.playerOrder = room.playerOrder.filter((id) => id !== client.id);

  if (room.playerOrder.length === 0) {
    rooms.delete(code);
    return;
  }

  // Automatic Host Migration: promote earliest-remaining connected player immediately
  if (wasHost) {
    const newHostId = room.playerOrder[0];
    const newHost = room.players.get(newHostId);
    if (newHost) {
      room.hostId = newHostId;
      newHost.isHost = true;
      newHost.ready = true;
      broadcastRoom(room, {
        type: 'lobby:host_migrated',
        newHostId,
        newHostName: newHost.nickname,
        previousHostName: departingName,
      });
    }
  }

  recomputeConvoy(room);
  broadcastRoom(room, { type: 'lobby:state', room: snapshotRoom(room) });
}

function recomputeConvoy(room: InternalRoom): void {
  const activeSet = new Set<string>();
  const activePlayers = room.playerOrder
    .map((id) => room.players.get(id))
    .filter((p): p is MpPlayerState => Boolean(p));

  for (let i = 0; i < activePlayers.length; i++) {
    const a = activePlayers[i];
    if (!room.playerPlowing.get(a.id) || Math.abs(a.speed) < CONVOY_MIN_SPEED) continue;
    const afx = Math.sin(a.yaw);
    const afz = Math.cos(a.yaw);
    for (let j = i + 1; j < activePlayers.length; j++) {
      const b = activePlayers[j];
      if (!room.playerPlowing.get(b.id) || Math.abs(b.speed) < CONVOY_MIN_SPEED) continue;
      const dx = a.x - b.x;
      const dz = a.z - b.z;
      if (dx * dx + dz * dz > CONVOY_MAX_DIST_SQ) continue;
      const bfx = Math.sin(b.yaw);
      const bfz = Math.cos(b.yaw);
      const dot = afx * bfx + afz * bfz;
      if (dot >= CONVOY_MIN_HEADING_DOT) {
        activeSet.add(a.id);
        activeSet.add(b.id);
      }
    }
  }

  const nextIds = Array.from(activeSet).sort();
  const nextActive = nextIds.length >= 2;
  const changed =
    nextActive !== room.convoy.active ||
    nextIds.length !== room.convoy.playerIds.length ||
    nextIds.some((id, idx) => id !== room.convoy.playerIds[idx]);

  if (changed) {
    room.convoy = {
      active: nextActive,
      playerIds: nextIds,
      multiplier: nextActive ? 1.5 : 1.0,
    };
    broadcastRoom(room, { type: 'convoy:state', convoy: room.convoy });
  }
}

function handleClientMessage(client: ConnectedClient, rawData: string): void {
  // Simple sliding-window rate limit per socket
  const now = Date.now();
  if (now - client.rateWindowStart >= 1000) {
    client.rateWindowStart = now;
    client.rateCount = 0;
  }
  client.rateCount++;
  if (client.rateCount > MAX_MESSAGES_PER_SEC) {
    sendError(client.ws, 'RATE_LIMITED', 'Too many messages sent. Please slow down.');
    return;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawData);
  } catch {
    sendError(client.ws, 'INVALID_MESSAGE', 'Malformed JSON payload.');
    return;
  }

  if (!parsed || typeof parsed !== 'object' || !('type' in parsed)) {
    sendError(client.ws, 'INVALID_MESSAGE', 'Missing message type.');
    return;
  }

  const msg = parsed as MpClientMessage;

  switch (msg.type) {
    case 'lobby:create': {
      removePlayerFromRoom(client);
      if (rooms.size >= MAX_ACTIVE_ROOMS) {
        sendError(client.ws, 'SERVER_FULL', 'Too many active rooms right now. Try again shortly.');
        return;
      }
      const preferred = typeof msg.preferredCode === 'string' ? sanitizeCode(msg.preferredCode) : null;
      const code = preferred && !rooms.has(preferred) ? preferred : generateRoomCode();
      const player: MpPlayerState = {
        id: client.id,
        nickname: sanitizeNickname(msg.nickname),
        vehicle: safeVehicle(msg.vehicle),
        paint: safePaint(msg.paint),
        equipment: safeEquipment(msg.equipment),
        ready: true,
        isHost: true,
        score: 0,
        clearedCells: 0,
        x: 0,
        y: 0,
        z: 17.4,
        yaw: Math.PI / 2,
        rotationY: Math.PI / 2,
        speed: 0,
        bladeAngle: 0,
        isBladeDown: true,
        teamColor: 'gold',
        connected: true,
      };
      const room: InternalRoom = {
        code,
        hostId: client.id,
        status: 'lobby',
        settings: {
          zone: 'all',
          weather: 'morning',
          gameMode: 'coop',
        },
        players: new Map([[client.id, player]]),
        playerOrder: [client.id],
        playerPlowing: new Map([[client.id, false]]),
        snow: new ServerSnowState(1.25),
        convoy: { active: false, playerIds: [], multiplier: 1.0 },
        matchStartedAt: null,
        createdAt: Date.now(),
      };
      rooms.set(code, room);
      client.roomCode = code;
      sendJson(client.ws, { type: 'lobby:state', room: snapshotRoom(room) });
      return;
    }

    case 'lobby:join': {
      const code = sanitizeCode(msg.code);
      if (!code) {
        sendError(
          client.ws,
          'INVALID_CODE',
          'Room codes must be 6 letters/numbers (excluding 0, O, I, and 1).'
        );
        return;
      }
      const room = rooms.get(code);
      if (!room) {
        sendError(client.ws, 'ROOM_NOT_FOUND', `Room "${code}" was not found. Check the code and retry.`);
        return;
      }
      if (room.playerOrder.includes(client.id)) {
        sendJson(client.ws, { type: 'lobby:state', room: snapshotRoom(room) });
        return;
      }
      if (room.playerOrder.length >= MAX_ROOM_PLAYERS) {
        sendError(client.ws, 'ROOM_FULL', `Room "${code}" is full (${MAX_ROOM_PLAYERS}/${MAX_ROOM_PLAYERS} players).`);
        return;
      }

      removePlayerFromRoom(client);

      const isLateJoin = room.status === 'playing';
      const spawnIndex = room.playerOrder.length;
      const player: MpPlayerState = {
        id: client.id,
        nickname: sanitizeNickname(msg.nickname),
        vehicle: safeVehicle(msg.vehicle),
        paint: safePaint(msg.paint),
        equipment: safeEquipment(msg.equipment),
        ready: isLateJoin,
        isHost: false,
        score: 0,
        clearedCells: 0,
        x: spawnIndex * -3.8,
        y: 0,
        z: room.settings.zone === 'square' ? 10.2 : 17.4,
        yaw: Math.PI / 2,
        rotationY: Math.PI / 2,
        speed: 0,
        bladeAngle: 0,
        isBladeDown: true,
        teamColor: spawnIndex % 2 === 0 ? 'gold' : 'blue',
        connected: true,
      };
      room.players.set(client.id, player);
      room.playerPlowing.set(client.id, false);
      room.playerOrder.push(client.id);
      client.roomCode = code;

      broadcastRoom(room, { type: 'lobby:state', room: snapshotRoom(room) });

      // Late joiners immediately receive match launch + authoritative RLE snow snapshot!
      if (isLateJoin) {
        sendJson(client.ws, { type: 'match:started', room: snapshotRoom(room) });
        sendJson(client.ws, { type: 'snow:snapshot', snapshot: room.snow.buildSnapshot() });
        sendJson(client.ws, { type: 'convoy:state', convoy: room.convoy });
      }
      return;
    }

    case 'lobby:leave': {
      removePlayerFromRoom(client);
      sendJson(client.ws, { type: 'lobby:left' });
      return;
    }

    case 'lobby:profile': {
      const room = client.roomCode ? rooms.get(client.roomCode) : null;
      if (!room) {
        sendError(client.ws, 'NOT_IN_ROOM', 'Join a lobby first.');
        return;
      }
      const p = room.players.get(client.id);
      if (!p) return;
      if (msg.nickname !== undefined) p.nickname = sanitizeNickname(msg.nickname);
      if (msg.vehicle !== undefined) p.vehicle = safeVehicle(msg.vehicle);
      if (msg.paint !== undefined) p.paint = safePaint(msg.paint);
      if (msg.equipment !== undefined) p.equipment = safeEquipment(msg.equipment);
      if (msg.bladeAngle === -1 || msg.bladeAngle === 0 || msg.bladeAngle === 1) {
        p.bladeAngle = msg.bladeAngle;
      }
      broadcastRoom(room, { type: 'lobby:state', room: snapshotRoom(room) });
      return;
    }

    case 'lobby:ready': {
      const room = client.roomCode ? rooms.get(client.roomCode) : null;
      if (!room) {
        sendError(client.ws, 'NOT_IN_ROOM', 'Join a lobby first.');
        return;
      }
      const p = room.players.get(client.id);
      if (!p) return;
      p.ready = Boolean(msg.ready);
      broadcastRoom(room, { type: 'lobby:state', room: snapshotRoom(room) });
      return;
    }

    case 'lobby:settings': {
      const room = client.roomCode ? rooms.get(client.roomCode) : null;
      if (!room) {
        sendError(client.ws, 'NOT_IN_ROOM', 'Join a lobby first.');
        return;
      }
      if (room.hostId !== client.id) {
        sendError(client.ws, 'NOT_HOST', 'Only the room host can change match settings.');
        return;
      }
      if (msg.settings && typeof msg.settings === 'object') {
        if (msg.settings.zone && VALID_ZONES.has(msg.settings.zone)) {
          room.settings.zone = msg.settings.zone;
        }
        if (msg.settings.weather && VALID_WEATHERS.has(msg.settings.weather)) {
          room.settings.weather = msg.settings.weather;
        }
        if (msg.settings.gameMode && VALID_MODES.has(msg.settings.gameMode)) {
          room.settings.gameMode = msg.settings.gameMode;
        }
      }
      broadcastRoom(room, { type: 'lobby:state', room: snapshotRoom(room) });
      return;
    }

    case 'lobby:start': {
      const room = client.roomCode ? rooms.get(client.roomCode) : null;
      if (!room) {
        sendError(client.ws, 'NOT_IN_ROOM', 'Join a lobby first.');
        return;
      }
      if (room.hostId !== client.id) {
        sendError(client.ws, 'NOT_HOST', 'Only the host can start the match.');
        return;
      }
      const unready = room.playerOrder.filter((id) => {
        const p = room.players.get(id);
        return p && !p.isHost && !p.ready;
      });
      if (unready.length > 0) {
        sendError(client.ws, 'PLAYERS_NOT_READY', 'Waiting for all connected players to mark Ready.');
        return;
      }
      room.status = 'playing';
      room.matchStartedAt = Date.now();
      room.snow.reset(1.25);
      room.convoy = { active: false, playerIds: [], multiplier: 1.0 };
      room.playerOrder.forEach((id, idx) => {
        const p = room.players.get(id);
        if (p) {
          p.score = 0;
          p.clearedCells = 0;
          p.x = -idx * 3.8;
          p.y = 0;
          p.z = room.settings.zone === 'square' ? 10.2 : 17.4;
          p.yaw = Math.PI / 2;
          p.rotationY = Math.PI / 2;
          p.speed = 0;
          p.teamColor = idx % 2 === 0 ? 'gold' : 'blue';
        }
        room.playerPlowing.set(id, false);
      });
      broadcastRoom(room, { type: 'match:started', room: snapshotRoom(room) });
      broadcastRoom(room, { type: 'snow:snapshot', snapshot: room.snow.buildSnapshot() });
      return;
    }

    case 'lobby:return': {
      const room = client.roomCode ? rooms.get(client.roomCode) : null;
      if (!room) return;
      if (room.hostId !== client.id) {
        sendError(client.ws, 'NOT_HOST', 'Only the host can return the room to lobby.');
        return;
      }
      room.status = 'lobby';
      room.matchStartedAt = null;
      room.convoy = { active: false, playerIds: [], multiplier: 1.0 };
      room.playerOrder.forEach((id) => {
        const p = room.players.get(id);
        if (p) p.ready = p.isHost;
        room.playerPlowing.set(id, false);
      });
      broadcastRoom(room, { type: 'lobby:state', room: snapshotRoom(room) });
      return;
    }

    case 'snow:request_sync': {
      const room = client.roomCode ? rooms.get(client.roomCode) : null;
      if (!room || room.status !== 'playing') return;
      sendJson(client.ws, { type: 'snow:snapshot', snapshot: room.snow.buildSnapshot() });
      sendJson(client.ws, { type: 'convoy:state', convoy: room.convoy });
      return;
    }

    case 'snow:cleared_indices': {
      const room = client.roomCode ? rooms.get(client.roomCode) : null;
      if (!room || room.status !== 'playing' || !Array.isArray(msg.indices)) return;
      const clean = msg.indices
        .filter((n) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 84 * 84)
        .slice(0, 200);
      if (clean.length === 0) return;
      const teamColor =
        msg.teamColor === 'gold' || msg.teamColor === 'blue'
          ? msg.teamColor
          : room.players.get(client.id)?.teamColor;
      broadcastRoom(
        room,
        { type: 'snow:cleared_indices', playerId: client.id, indices: clean, teamColor },
        client.id
      );
      return;
    }

    case 'match:pose': {
      const room = client.roomCode ? rooms.get(client.roomCode) : null;
      if (!room || room.status !== 'playing') return;
      const p = room.players.get(client.id);
      if (!p) return;
      p.x = safeFiniteNum(msg.x, -30, 30, p.x);
      p.y = safeFiniteNum(msg.y, -2, 6, 0);
      p.z = safeFiniteNum(msg.z, -30, 30, p.z);
      p.yaw = safeFiniteNum(msg.yaw ?? msg.rotationY, -Math.PI * 100, Math.PI * 100, p.yaw);
      p.rotationY = p.yaw;
      p.speed = safeFiniteNum(msg.speed, -40, 40, 0);
      p.score = Math.floor(safeFiniteNum(msg.score, 0, 10_000_000, p.score));
      p.clearedCells = Math.floor(safeFiniteNum(msg.clearedCells, 0, 1_000_000, p.clearedCells));

      const plowing = Boolean(msg.plowing);
      const bladeAngle: -1 | 0 | 1 =
        msg.bladeAngle === -1 ? -1 : msg.bladeAngle === 1 ? 1 : 0;
      const isBladeDown = msg.isBladeDown !== undefined ? Boolean(msg.isBladeDown) : true;
      p.bladeAngle = bladeAngle;
      p.isBladeDown = isBladeDown;
      const bladeHalfWidth = safeFiniteNum(msg.bladeHalfWidth, 0.8, 3.6, 1.5);
      const saltRadius = safeFiniteNum(msg.saltRadius, 0, 4.5, 0);
      const hasHeavyBlade = Boolean(msg.hasHeavyBlade);

      room.playerPlowing.set(client.id, plowing);

      // Update server-authoritative 2D snow heightmap & compaction
      room.snow.applyVehicleAction({
        x: p.x,
        z: p.z,
        yaw: p.yaw,
        speed: p.speed,
        plowing,
        bladeAngle,
        bladeHalfWidth,
        saltRadius,
        hasHeavyBlade,
      });

      recomputeConvoy(room);

      broadcastRoom(
        room,
        {
          type: 'match:pose',
          pose: {
            id: p.id,
            x: p.x,
            y: p.y,
            z: p.z,
            yaw: p.yaw,
            rotationY: p.yaw,
            speed: p.speed,
            score: p.score,
            clearedCells: p.clearedCells,
            plowing,
            bladeAngle,
            isBladeDown,
          },
        },
        client.id
      );
      return;
    }

    default:
      sendError(client.ws, 'INVALID_MESSAGE', 'Unknown lobby command.');
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeRooms: rooms.size });
  });

  const server = http.createServer(app);

  // Attach WebSocket lobby & relay server on the same port (3000)
  const wss = new WebSocketServer({
    server,
    path: '/ws/lobby',
    maxPayload: 8192,
    verifyClient: ({ req }: { req: http.IncomingMessage }) => {
      const origin = req.headers.origin;
      const host = req.headers['x-forwarded-host'] || req.headers.host;
      if (!origin || !host) return true;
      try {
        const originHost = new URL(origin).host;
        const allowedHosts = String(host)
          .split(',')
          .map((h) => h.trim());
        return allowedHosts.includes(originHost);
      } catch {
        return false;
      }
    },
  });

  wss.on('connection', (ws) => {
    const id = crypto.randomUUID();
    const client: ConnectedClient = {
      id,
      ws,
      roomCode: null,
      isAlive: true,
      rateWindowStart: Date.now(),
      rateCount: 0,
    };
    clients.set(id, client);

    sendJson(ws, { type: 'connected', playerId: id });

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('message', (data) => {
      if (typeof data !== 'string' && !Buffer.isBuffer(data)) return;
      handleClientMessage(client, data.toString('utf-8'));
    });

    ws.on('close', () => {
      removePlayerFromRoom(client);
      clients.delete(id);
    });

    ws.on('error', () => {
      removePlayerFromRoom(client);
      clients.delete(id);
    });
  });

  // Periodic heartbeat ping to detect silent drops and migrate hosts cleanly
  const heartbeat = setInterval(() => {
    for (const [id, client] of clients.entries()) {
      if (!client.isAlive) {
        client.ws.terminate();
        removePlayerFromRoom(client);
        clients.delete(id);
        continue;
      }
      client.isAlive = false;
      client.ws.ping();
    }
  }, HEARTBEAT_MS);

  // Flush compressed snow deltas to active rooms at 10 Hz
  const snowFlush = setInterval(() => {
    for (const room of rooms.values()) {
      if (room.status !== 'playing') continue;
      const delta = room.snow.flushDelta();
      if (delta) {
        broadcastRoom(room, { type: 'snow:delta', delta });
      }
    }
  }, 100);

  wss.on('close', () => {
    clearInterval(heartbeat);
    clearInterval(snowFlush);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Flurry Ridge server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Flurry Ridge server:', err);
  process.exit(1);
});
