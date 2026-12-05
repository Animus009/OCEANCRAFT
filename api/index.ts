import crypto from 'crypto';
import express from 'express';

export const MAX_PUBLIC_LOBBIES = 25;
export const MAX_PRIVATE_ROOMS = 200;
export const MAX_PLAYERS_PER_LOBBY = 50;

export const ALLOWED_BLOCK_TYPES = new Set([
  'foundation',
  'wall',
  'armor_wall',
  'window_wall',
  'door_wall',
  'stairs',
  'roof',
  'railing',
  'watchtower',
  'campfire',
  'purifier',
  'chest',
  'crop_plot',
  'sail',
  'wheel',
  'anchor',
  'cannon',
  'lantern',
  'trophy_pedestal',
  'crafting_table',
]);

export const PLAYER_COLORS = [
  '#e09f3e',
  '#48cae4',
  '#e76f51',
  '#52b788',
  '#f4a261',
  '#90be6d',
  '#4ea8de',
  '#f9c74f',
];

export interface SocketLike {
  readyState: number;
  send(data: string): void;
  close(): void;
}

export interface RemotePlayerState {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  anim: string;
  heldItem: string;
  team: 'neutral' | 'blue' | 'red';
  hp: number;
  color: string;
}

export interface SyncedRaftBlock {
  key: string;
  gx: number;
  gy: number;
  gz: number;
  type: string;
  rot: number;
  hp: number;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderTeam?: 'neutral' | 'blue' | 'red';
  channel: 'global' | 'team' | 'system';
  text: string;
  ts: number;
}

export interface Room {
  id: string;
  name: string;
  isPrivate: boolean;
  code?: string;
  passwordSalt?: string;
  passwordHash?: string;
  validJoinTokens: Map<string, number>;
  sessionTokens: Map<string, string>;
  lastChatAt: Map<string, number>;
  lastBuildAt: Map<string, number>;
  mode: 'survival' | 'sandbox' | 'tdm';
  maxPlayers: number;
  hostId: string | null;
  locked: boolean;
  allowBuild: boolean;
  allowPvp: boolean;
  seed: number;
  players: Map<string, RemotePlayerState>;
  playerLastSeen: Map<string, number>;
  sockets: Map<string, SocketLike>;
  blocks: Map<string, SyncedRaftBlock>;
  chat: ChatMessage[];
  bannedIds: Set<string>;
  createdAt: number;
}

export const rooms = new Map<string, Room>();
export const codeToRoomId = new Map<string, string>();

function hashRoomPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 32).toString('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

export function issueJoinToken(room: Room): string {
  const now = Date.now();
  // Prune expired join tokens
  for (const [tok, exp] of room.validJoinTokens.entries()) {
    if (exp <= now) room.validJoinTokens.delete(tok);
  }
  const token = crypto.randomBytes(24).toString('hex');
  room.validJoinTokens.set(token, now + 5 * 60_000);
  return token;
}

export function verifyJoinAccess(room: Room, joinToken?: string, rawPassword?: string): boolean {
  if (!room.passwordHash || !room.passwordSalt) return true;
  if (joinToken && typeof joinToken === 'string') {
    const exp = room.validJoinTokens.get(joinToken);
    if (exp && exp > Date.now()) {
      return true;
    }
  }
  if (rawPassword && typeof rawPassword === 'string') {
    const candidate = hashRoomPassword(sanitizeText(rawPassword, 32), room.passwordSalt);
    return safeEqualHex(candidate, room.passwordHash);
  }
  return false;
}

export function verifySessionToken(room: Room, playerId: string, token: unknown): boolean {
  if (typeof token !== 'string' || !token) return false;
  const expected = room.sessionTokens.get(playerId);
  if (!expected) return false;
  return safeEqualHex(token, expected);
}

export function createDefaultRaftBlocks(): Map<string, SyncedRaftBlock> {
  const m = new Map<string, SyncedRaftBlock>();
  const coords = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 0, 1],
    [1, 0, 1],
  ];
  for (const [gx, gy, gz] of coords) {
    const key = `${gx},${gy},${gz},foundation`;
    m.set(key, { key, gx, gy, gz, type: 'foundation', rot: 0, hp: 100 });
  }
  return m;
}

const REGION_NAMES = [
  'Coral Horizon', 'Emerald Shoals', 'Suncrest Sea', 'Azure Trench', 'Tradewind Reach',
  'Tempest Atoll', 'Sunken Spire', 'Pelican Cove', 'Driftwood Bay', 'Gale Meridian',
  'Sapphire Reef', 'Tidebreaker', 'Mariner Pass', 'Nautilus Deep', 'Albatross Wake',
  'Kraken Sound', 'Cinder Cay', 'Golden Strait', 'Compass Isle', 'Maelstrom Edge',
  'Starboard Basin', 'Seaglass Haven', 'Abyssal Rim', 'Typhoon Gate', 'Horizon Prime',
];

for (let i = 0; i < MAX_PUBLIC_LOBBIES; i++) {
  const id = `pub-${i + 1}`;
  const mode: 'survival' | 'sandbox' | 'tdm' = i < 18 ? 'survival' : i < 22 ? 'sandbox' : 'tdm';
  rooms.set(id, {
    id,
    name: `${REGION_NAMES[i]} #${i + 1}`,
    isPrivate: false,
    validJoinTokens: new Map(),
    sessionTokens: new Map(),
    lastChatAt: new Map(),
    lastBuildAt: new Map(),
    mode,
    maxPlayers: mode === 'tdm' ? 10 : MAX_PLAYERS_PER_LOBBY,
    hostId: null,
    locked: false,
    allowBuild: true,
    allowPvp: mode === 'tdm',
    seed: 104729 + i * 7919,
    players: new Map(),
    playerLastSeen: new Map(),
    sockets: new Map(),
    blocks: createDefaultRaftBlocks(),
    chat: [],
    bannedIds: new Set(),
    createdAt: Date.now(),
  });
}

export function generateRoomCode(): string | null {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 32; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) {
      code += chars[bytes[i] % chars.length];
    }
    if (!codeToRoomId.has(code)) return code;
  }
  return null;
}

export function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

function visibleChatForPlayer(room: Room, playerTeam: 'neutral' | 'blue' | 'red'): ChatMessage[] {
  return room.chat
    .filter((m) => m.channel !== 'team' || !m.senderTeam || m.senderTeam === playerTeam)
    .slice(-25)
    .map(({ senderTeam: _omit, ...rest }) => rest);
}

function pruneIdlePrivateRooms() {
  const now = Date.now();
  for (const r of rooms.values()) {
    if (!r.isPrivate) continue;
    pruneStaleHttpPlayers(r);
    if (r.players.size === 0 && now - r.createdAt > 10 * 60_000) {
      if (r.code) codeToRoomId.delete(r.code);
      rooms.delete(r.id);
    }
  }
}

export function broadcast(room: Room, payload: object, excludeId?: string) {
  const msg = JSON.stringify(payload);
  for (const [pid, ws] of room.sockets.entries()) {
    if (pid === excludeId) continue;
    if (ws.readyState === 1) {
      ws.send(msg);
    }
  }
}

export function pruneStaleHttpPlayers(room: Room) {
  const now = Date.now();
  for (const [pid, lastSeen] of room.playerLastSeen.entries()) {
    if (room.sockets.has(pid)) continue; // active WebSocket connection handles its own lifecycle
    if (now - lastSeen > 25_000) {
      removePlayerFromRoom(room, pid);
    }
  }
}

export function removePlayerFromRoom(room: Room, playerId: string) {
  const player = room.players.get(playerId);
  room.players.delete(playerId);
  room.playerLastSeen.delete(playerId);
  room.sessionTokens.delete(playerId);
  room.lastChatAt.delete(playerId);
  room.lastBuildAt.delete(playerId);
  room.sockets.delete(playerId);
  if (room.hostId === playerId) {
    const nextHost = room.players.keys().next().value ?? null;
    room.hostId = nextHost;
    if (nextHost) {
      broadcast(room, { type: 'room:host', hostId: nextHost });
    }
  }
  broadcast(room, {
    type: 'player:left',
    playerId,
    playerCount: room.players.size,
  });
  if (player) {
    const sysMsg: ChatMessage = {
      id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      senderId: 'system',
      senderName: 'Harbor',
      channel: 'system',
      text: `${player.name} left the voyage.`,
      ts: Date.now(),
    };
    room.chat.push(sysMsg);
    if (room.chat.length > 50) room.chat.shift();
    broadcast(room, { type: 'chat:message', message: sysMsg });
  }
  if (room.isPrivate && room.players.size === 0 && Date.now() - room.createdAt > 600_000) {
    if (room.code) codeToRoomId.delete(room.code);
    rooms.delete(room.id);
  }
}

export function joinPlayerToRoom(
  room: Room,
  playerId: string,
  rawName: unknown,
  ws?: SocketLike,
  authOpts?: { joinToken?: string; password?: string },
): { ok: true; state: RemotePlayerState; sessionToken: string; initPayload: Record<string, unknown> } | { ok: false; error: string } {
  pruneStaleHttpPlayers(room);
  if (room.bannedIds.has(playerId)) {
    return { ok: false, error: 'You cannot join this room.' };
  }
  if (!verifyJoinAccess(room, authOpts?.joinToken, authOpts?.password)) {
    return { ok: false, error: 'Valid room invite password required to join this private room.' };
  }
  if (room.locked && room.hostId !== playerId) {
    return { ok: false, error: 'Room is locked.' };
  }
  if (room.players.size >= room.maxPlayers && !room.players.has(playerId)) {
    return { ok: false, error: 'Room is full.' };
  }

  const name = sanitizeText(rawName, 22) || `Sailor ${playerId.slice(-4)}`;
  const color = PLAYER_COLORS[room.players.size % PLAYER_COLORS.length];
  const blueCount = Array.from(room.players.values()).filter((p) => p.team === 'blue').length;
  const redCount = Array.from(room.players.values()).filter((p) => p.team === 'red').length;
  const team: 'neutral' | 'blue' | 'red' =
    room.mode === 'tdm' ? (blueCount <= redCount ? 'blue' : 'red') : 'neutral';

  const state: RemotePlayerState = {
    id: playerId,
    name,
    x: 0,
    y: 1.8,
    z: 0,
    yaw: 0,
    pitch: 0,
    anim: 'idle',
    heldItem: 'hook',
    team,
    hp: 100,
    color,
  };

  if (!room.hostId) room.hostId = playerId;
  room.players.set(playerId, state);
  room.playerLastSeen.set(playerId, Date.now());
  const sessionToken = crypto.randomBytes(24).toString('hex');
  room.sessionTokens.set(playerId, sessionToken);
  if (ws) room.sockets.set(playerId, ws);

  const initPayload = {
    type: 'room:init',
    selfId: playerId,
    sessionToken,
    room: {
      id: room.id,
      name: room.name,
      code: room.code,
      isPrivate: room.isPrivate,
      mode: room.mode,
      seed: room.seed,
      hostId: room.hostId,
      locked: room.locked,
      allowBuild: room.allowBuild,
      allowPvp: room.allowPvp,
      maxPlayers: room.maxPlayers,
    },
    players: Array.from(room.players.values()),
    blocks: Array.from(room.blocks.values()),
    chat: visibleChatForPlayer(room, team),
  };

  broadcast(room, { type: 'player:joined', player: state, playerCount: room.players.size }, playerId);

  const sysMsg: ChatMessage = {
    id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    senderId: 'system',
    senderName: 'Harbor',
    channel: 'system',
    text: `${name} boarded ${room.name}.`,
    ts: Date.now(),
  };
  room.chat.push(sysMsg);
  if (room.chat.length > 50) room.chat.shift();
  broadcast(room, { type: 'chat:message', message: sysMsg });

  return { ok: true, state, sessionToken, initPayload };
}

export function applyPlayerState(room: Room, playerId: string, data: Record<string, unknown>) {
  const p = room.players.get(playerId);
  if (!p) return;
  room.playerLastSeen.set(playerId, Date.now());
  const x = Number(data.x);
  const y = Number(data.y);
  const z = Number(data.z);
  const yaw = Number(data.yaw);
  const pitch = Number(data.pitch);
  const hp = Number(data.hp);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
  p.x = Math.max(-50000, Math.min(50000, x));
  p.y = Math.max(-120, Math.min(400, y));
  p.z = Math.max(-50000, Math.min(50000, z));
  p.yaw = Number.isFinite(yaw) ? Math.max(-100, Math.min(100, yaw)) : 0;
  p.pitch = Number.isFinite(pitch) ? Math.max(-10, Math.min(10, pitch)) : 0;
  p.anim = sanitizeText(data.anim, 16) || 'idle';
  p.heldItem = sanitizeText(data.heldItem, 24) || 'hook';
  p.hp = Number.isFinite(hp) ? Math.max(0, Math.min(200, hp)) : 100;

  broadcast(room, { type: 'player:moved', player: p }, playerId);
}

export function applyPlaceBlock(room: Room, playerId: string, data: Record<string, unknown>) {
  if (!room.allowBuild && room.hostId !== playerId) return null;
  const now = Date.now();
  const prevBuild = room.lastBuildAt.get(playerId) ?? 0;
  if (now - prevBuild < 120) return null;
  room.lastBuildAt.set(playerId, now);

  const gx = Math.round(Number(data.gx));
  const gy = Math.round(Number(data.gy));
  const gz = Math.round(Number(data.gz));
  const blockType = sanitizeText(data.blockType, 28);
  const rot = ((Math.round(Number(data.rot) || 0) % 4) + 4) % 4;
  if (
    !ALLOWED_BLOCK_TYPES.has(blockType) ||
    !Number.isFinite(gx) ||
    !Number.isFinite(gy) ||
    !Number.isFinite(gz) ||
    Math.abs(gx) > 64 ||
    Math.abs(gz) > 64 ||
    gy < 0 ||
    gy > 6 ||
    room.blocks.size >= 600
  ) {
    return null;
  }
  const key = `${gx},${gy},${gz},${blockType}`;
  if (room.blocks.has(key)) return null;
  const hp = blockType === 'armor_wall' ? 300 : blockType === 'watchtower' ? 180 : 100;
  const block: SyncedRaftBlock = { key, gx, gy, gz, type: blockType, rot, hp };
  room.blocks.set(key, block);
  broadcast(room, { type: 'raft:placed', block, by: playerId });
  return block;
}

export function applyRemoveBlock(room: Room, playerId: string, rawKey: unknown): string | null {
  if (!room.allowBuild && room.hostId !== playerId) return null;
  const now = Date.now();
  const prevBuild = room.lastBuildAt.get(playerId) ?? 0;
  if (now - prevBuild < 120) return null;
  room.lastBuildAt.set(playerId, now);

  const key = sanitizeText(rawKey, 64);
  const existing = room.blocks.get(key);
  if (!existing) return null;
  if (existing.type === 'foundation') {
    let foundCount = 0;
    for (const b of room.blocks.values()) {
      if (b.type === 'foundation') foundCount++;
      if (b.key !== key && b.gx === existing.gx && b.gz === existing.gz) return null;
    }
    if (foundCount <= 1) return null;
  }
  room.blocks.delete(key);
  broadcast(room, { type: 'raft:removed', key, by: playerId });
  return key;
}

export function applyChatSend(
  room: Room,
  playerId: string,
  rawText: unknown,
  rawChannel: unknown,
): ChatMessage | null {
  const now = Date.now();
  const prevChat = room.lastChatAt.get(playerId) ?? 0;
  if (now - prevChat < 650) return null;
  const text = sanitizeText(rawText, 220);
  if (!text) return null;
  const sender = room.players.get(playerId);
  if (!sender) return null;
  room.lastChatAt.set(playerId, now);

  const channel = rawChannel === 'team' ? 'team' : 'global';
  const msg: ChatMessage = {
    id: `c-${now}-${Math.random().toString(36).slice(2, 6)}`,
    senderId: playerId,
    senderName: sender.name,
    senderTeam: sender.team,
    channel,
    text,
    ts: now,
  };
  room.chat.push(msg);
  if (room.chat.length > 60) room.chat.shift();
  const { senderTeam: _omit, ...publicMsg } = msg;
  if (channel === 'team') {
    for (const [pid, pws] of room.sockets.entries()) {
      const target = room.players.get(pid);
      if (target && target.team === sender.team && pws.readyState === 1) {
        pws.send(JSON.stringify({ type: 'chat:message', message: publicMsg }));
      }
    }
  } else {
    broadcast(room, { type: 'chat:message', message: publicMsg });
  }
  return publicMsg;
}

export function applyRoomConfig(room: Room, playerId: string, data: Record<string, unknown>) {
  if (room.hostId !== playerId) return;
  // Never allow locking or disabling building on public lobbies
  if (room.isPrivate) {
    if (typeof data.locked === 'boolean') room.locked = data.locked;
    if (typeof data.allowBuild === 'boolean') room.allowBuild = data.allowBuild;
  }
  if (typeof data.allowPvp === 'boolean') room.allowPvp = data.allowPvp;
  broadcast(room, {
    type: 'room:updated',
    locked: room.locked,
    allowBuild: room.allowBuild,
    allowPvp: room.allowPvp,
  });
}

function getPublicLobbySummary() {
  const list: Array<{
    id: string;
    name: string;
    mode: string;
    players: number;
    maxPlayers: number;
    seed: number;
    allowPvp: boolean;
  }> = [];
  for (const r of rooms.values()) {
    if (!r.isPrivate) {
      pruneStaleHttpPlayers(r);
      list.push({
        id: r.id,
        name: r.name,
        mode: r.mode,
        players: r.players.size,
        maxPlayers: r.maxPlayers,
        seed: r.seed,
        allowPvp: r.allowPvp,
      });
    }
  }
  return list;
}

export function createApiApp() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    let totalPlayers = 0;
    for (const r of rooms.values()) {
      pruneStaleHttpPlayers(r);
      totalPlayers += r.players.size;
    }
    res.json({
      ok: true,
      runtime: process.env.VERCEL ? 'vercel-serverless' : 'node-server',
      configuredPublicLobbies: MAX_PUBLIC_LOBBIES,
      slotsPerLobby: MAX_PLAYERS_PER_LOBBY,
      totalConfiguredSlots: MAX_PUBLIC_LOBBIES * MAX_PLAYERS_PER_LOBBY,
      activePlayers: totalPlayers,
    });
  });

  app.get('/api/lobbies', (_req, res) => {
    res.json({ lobbies: getPublicLobbySummary() });
  });

  app.post('/api/quick-join', (req, res) => {
    const requestedMode = ['survival', 'sandbox', 'tdm'].includes(req.body?.mode)
      ? req.body.mode
      : 'survival';
    const candidates = Array.from(rooms.values()).filter((r) => {
      pruneStaleHttpPlayers(r);
      return !r.isPrivate && !r.locked && r.mode === requestedMode && r.players.size < r.maxPlayers;
    });
    candidates.sort((a, b) => b.players.size - a.players.size);
    if (candidates.length === 0) {
      res.status(503).json({ error: 'All lobbies for this mode are currently full. Queued.' });
      return;
    }
    const chosen = candidates[0];
    res.json({
      roomId: chosen.id,
      name: chosen.name,
      mode: chosen.mode,
      seed: chosen.seed,
      players: chosen.players.size,
      maxPlayers: chosen.maxPlayers,
    });
  });

  app.post('/api/rooms/private', (req, res) => {
    pruneIdlePrivateRooms();
    let privateCount = 0;
    for (const r of rooms.values()) {
      if (r.isPrivate) privateCount++;
    }
    if (privateCount >= MAX_PRIVATE_ROOMS) {
      res.status(503).json({ error: 'Private ocean capacity reached. Please try again shortly.' });
      return;
    }

    const name = sanitizeText(req.body?.name, 36) || 'Private Expedition';
    const mode: 'survival' | 'sandbox' | 'tdm' = ['survival', 'sandbox', 'tdm'].includes(req.body?.mode)
      ? req.body.mode
      : 'survival';
    const maxPlayers = Math.max(2, Math.min(50, Math.round(Number(req.body?.maxPlayers) || 12)));
    const rawPassword = sanitizeText(req.body?.password, 32) || undefined;
    const allowPvp = Boolean(req.body?.allowPvp);
    const allowBuild = req.body?.allowBuild !== false;
    const seed =
      Number.isFinite(Number(req.body?.seed)) && Number(req.body?.seed) >= 1
        ? Math.min(99999999, Math.floor(Number(req.body.seed)))
        : Math.floor(100000 + Math.random() * 899999);

    const code = generateRoomCode();
    if (!code) {
      res.status(503).json({ error: 'Could not allocate an invite code right now. Please retry.' });
      return;
    }

    const passwordSalt = rawPassword ? crypto.randomBytes(16).toString('hex') : undefined;
    const passwordHash = rawPassword && passwordSalt ? hashRoomPassword(rawPassword, passwordSalt) : undefined;
    const id = `priv-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    const room: Room = {
      id,
      name,
      isPrivate: true,
      code,
      passwordSalt,
      passwordHash,
      validJoinTokens: new Map(),
      sessionTokens: new Map(),
      lastChatAt: new Map(),
      lastBuildAt: new Map(),
      mode,
      maxPlayers,
      hostId: null,
      locked: false,
      allowBuild,
      allowPvp,
      seed,
      players: new Map(),
      playerLastSeen: new Map(),
      sockets: new Map(),
      blocks: createDefaultRaftBlocks(),
      chat: [],
      bannedIds: new Set(),
      createdAt: Date.now(),
    };
    const joinToken = issueJoinToken(room);
    rooms.set(id, room);
    codeToRoomId.set(code, id);

    res.json({
      roomId: id,
      code,
      joinToken,
      name: room.name,
      mode: room.mode,
      seed: room.seed,
      maxPlayers: room.maxPlayers,
      hasPassword: Boolean(passwordHash),
    });
  });

  app.post('/api/rooms/resolve-code', (req, res) => {
    const code = sanitizeText(req.body?.code, 10).toUpperCase();
    const password = sanitizeText(req.body?.password, 32);
    const roomId = codeToRoomId.get(code);
    if (!roomId) {
      res.status(404).json({ error: 'Invite code not found.' });
      return;
    }
    const room = rooms.get(roomId);
    if (!room) {
      res.status(404).json({ error: 'Room no longer exists.' });
      return;
    }
    pruneStaleHttpPlayers(room);
    if (room.locked) {
      res.status(403).json({ error: 'This private room is currently locked by the host.' });
      return;
    }
    if (room.passwordHash && room.passwordSalt) {
      const candidate = hashRoomPassword(password, room.passwordSalt);
      if (!safeEqualHex(candidate, room.passwordHash)) {
        res.status(401).json({ error: 'Incorrect room password.' });
        return;
      }
    }
    if (room.players.size >= room.maxPlayers) {
      res.status(409).json({ error: 'This private room is full.' });
      return;
    }
    const joinToken = issueJoinToken(room);
    res.json({
      roomId: room.id,
      code: room.code,
      joinToken,
      name: room.name,
      mode: room.mode,
      seed: room.seed,
      players: room.players.size,
      maxPlayers: room.maxPlayers,
    });
  });

  // HTTP Multiplayer Fallback Sync endpoints (authenticated via per-session cryptographic token)
  app.post('/api/mp/join', (req, res) => {
    const roomId = sanitizeText(req.body?.roomId, 64);
    const joinToken = sanitizeText(req.body?.joinToken, 128);
    const password = sanitizeText(req.body?.password, 32);
    const room = rooms.get(roomId);
    if (!room) {
      res.status(404).json({ error: 'Lobby not found.' });
      return;
    }
    const playerId = `h-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    const result = joinPlayerToRoom(room, playerId, req.body?.name, undefined, { joinToken, password });
    if (!result.ok) {
      res.status(403).json({ error: result.error });
      return;
    }
    res.json(result.initPayload);
  });

  app.post('/api/mp/poll', (req, res) => {
    const roomId = sanitizeText(req.body?.roomId, 64);
    const playerId = sanitizeText(req.body?.playerId, 64);
    const bearer = req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : req.body?.sessionToken;
    const room = rooms.get(roomId);
    if (!room) {
      res.status(404).json({ error: 'Lobby not found.' });
      return;
    }
    const player = room.players.get(playerId);
    if (!player) {
      res.status(410).json({ error: 'Session expired. Rejoining...' });
      return;
    }
    if (!verifySessionToken(room, playerId, bearer)) {
      res.status(401).json({ error: 'Invalid session token.' });
      return;
    }
    pruneStaleHttpPlayers(room);
    if (req.body?.state && typeof req.body.state === 'object') {
      applyPlayerState(room, playerId, req.body.state as Record<string, unknown>);
    } else {
      room.playerLastSeen.set(playerId, Date.now());
    }
    res.json({
      room: {
        locked: room.locked,
        allowBuild: room.allowBuild,
        allowPvp: room.allowPvp,
      },
      players: Array.from(room.players.values()),
      blocks: Array.from(room.blocks.values()),
      chat: visibleChatForPlayer(room, player.team),
    });
  });

  app.post('/api/mp/action', (req, res) => {
    const roomId = sanitizeText(req.body?.roomId, 64);
    const playerId = sanitizeText(req.body?.playerId, 64);
    const bearer = req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : req.body?.sessionToken;
    const type = sanitizeText(req.body?.type, 32);
    const room = rooms.get(roomId);
    if (!room || !room.players.has(playerId)) {
      res.status(404).json({ error: 'Room session not found.' });
      return;
    }
    if (!verifySessionToken(room, playerId, bearer)) {
      res.status(401).json({ error: 'Invalid session token.' });
      return;
    }
    room.playerLastSeen.set(playerId, Date.now());
    if (type === 'raft:place') {
      const block = applyPlaceBlock(room, playerId, req.body);
      res.json({ ok: Boolean(block), block });
      return;
    }
    if (type === 'raft:remove') {
      const key = applyRemoveBlock(room, playerId, req.body?.key);
      res.json({ ok: Boolean(key), key });
      return;
    }
    if (type === 'chat:send') {
      const message = applyChatSend(room, playerId, req.body?.text, req.body?.channel);
      res.json({ ok: Boolean(message), message });
      return;
    }
    if (type === 'room:config') {
      applyRoomConfig(room, playerId, req.body);
      res.json({ ok: true });
      return;
    }
    res.status(400).json({ error: 'Unknown action type.' });
  });

  app.post('/api/mp/leave', (req, res) => {
    const roomId = sanitizeText(req.body?.roomId, 64);
    const playerId = sanitizeText(req.body?.playerId, 64);
    const bearer = req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : req.body?.sessionToken;
    const room = rooms.get(roomId);
    if (room && playerId && verifySessionToken(room, playerId, bearer)) {
      removePlayerFromRoom(room, playerId);
    }
    res.json({ ok: true });
  });

  return app;
}

const app = createApiApp();
export default app;
