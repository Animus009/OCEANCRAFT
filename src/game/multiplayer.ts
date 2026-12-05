import { auth, isCloudAuthReady } from '../firebase';
import {
  createCloudPrivateRoom,
  fetchCloudPublicLobbies,
  FirebaseRoomSession,
  quickJoinCloudLobby,
  resolveCloudInviteCode,
} from './firebaseMultiplayer';
import type { BuildPieceType, ChatMessage, LobbySummary } from './types';

export interface RemotePlayerData {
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

export interface RoomInitPayload {
  selfId: string;
  room: {
    id: string;
    name: string;
    code?: string;
    isPrivate: boolean;
    mode: 'survival' | 'sandbox' | 'tdm';
    seed: number;
    hostId: string;
    locked: boolean;
    allowBuild: boolean;
    allowPvp: boolean;
    maxPlayers: number;
  };
  players: RemotePlayerData[];
  blocks: Array<{ key: string; gx: number; gy: number; gz: number; type: BuildPieceType; rot: number; hp: number }>;
  chat: ChatMessage[];
}

export interface MultiplayerCallbacks {
  onInit: (payload: RoomInitPayload) => void;
  onPlayerJoined: (player: RemotePlayerData, count: number) => void;
  onPlayerMoved: (player: RemotePlayerData) => void;
  onPlayerLeft: (playerId: string, count: number) => void;
  onBlockPlaced: (block: { key: string; gx: number; gy: number; gz: number; type: BuildPieceType; rot: number; hp: number }) => void;
  onBlockRemoved: (key: string) => void;
  onChat: (msg: ChatMessage) => void;
  onRoomUpdated: (cfg: { locked: boolean; allowBuild: boolean; allowPvp: boolean }) => void;
  onError: (msg: string) => void;
  onDisconnect: () => void;
}

const API_BASE = ((import.meta.env.VITE_MP_SERVER_URL as string | undefined) || '').replace(/\/+$/, '');

function apiUrl(pathname: string): string {
  return `${API_BASE}${pathname}`;
}

function wsUrl(): string {
  if (API_BASE) {
    const u = new URL(API_BASE);
    const proto = u.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${u.host}/ws`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private fbSession: FirebaseRoomSession | null = null;
  private cb: MultiplayerCallbacks;
  private lastSendTs = 0;

  // HTTP fallback sync state (used automatically when not signed into Cloud Firebase and WS is unavailable)
  private httpActive = false;
  private httpRoomId: string | null = null;
  private httpPlayerId: string | null = null;
  private httpSessionToken: string | null = null;
  private httpJoinToken: string | undefined = undefined;
  private httpPlayerName = '';
  private httpPollTimer: number | null = null;
  private httpPolling = false;
  private pendingPlayerState: Record<string, unknown> | null = null;
  private knownPlayerIds = new Set<string>();
  private knownBlockKeys = new Set<string>();
  private seenChatIds = new Set<string>();

  constructor(cb: MultiplayerCallbacks) {
    this.cb = cb;
  }

  public static async fetchPublicLobbies(): Promise<LobbySummary[]> {
    // 1. Global Firebase Cloud Lobbies (works on Vercel, mobile, desktop, everywhere!)
    if (isCloudAuthReady()) {
      try {
        return await fetchCloudPublicLobbies();
      } catch {
        // Fall through to REST API if cloud fetch fails
      }
    }
    // 2. Fallback to Node/Serverless REST API
    try {
      const res = await fetch(apiUrl('/api/lobbies'));
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.lobbies) && data.lobbies.length > 0) {
          return data.lobbies;
        }
      }
    } catch {
      // Fall through to static templates so UI is never blank
    }
    return fetchCloudPublicLobbies();
  }

  public static async quickJoin(
    mode: 'survival' | 'sandbox' | 'tdm',
  ): Promise<{ roomId: string; name: string; seed: number } | { error: string }> {
    if (isCloudAuthReady()) {
      try {
        return await quickJoinCloudLobby(mode);
      } catch (e) {
        return { error: e instanceof Error ? e.message : 'Cloud quick join failed.' };
      }
    }
    try {
      const res = await fetch(apiUrl('/api/quick-join'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      const data = await res.json();
      if (!res.ok) return { error: data.error || 'Could not quick join.' };
      return data;
    } catch {
      return { error: 'Sign in with Google above to join Global Cloud Multiplayer (works on Vercel & all devices).' };
    }
  }

  public static async createPrivateRoom(opts: {
    name: string;
    mode: 'survival' | 'sandbox' | 'tdm';
    maxPlayers: number;
    password?: string;
    allowPvp: boolean;
    allowBuild: boolean;
  }): Promise<{ roomId: string; code: string; joinToken?: string; name: string; seed: number } | { error: string }> {
    if (isCloudAuthReady()) {
      try {
        return await createCloudPrivateRoom(opts);
      } catch (e) {
        return { error: e instanceof Error ? e.message : 'Could not create Cloud Private Room.' };
      }
    }
    try {
      const res = await fetch(apiUrl('/api/rooms/private'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(opts),
      });
      const data = await res.json();
      if (!res.ok) return { error: data.error || 'Could not create private room.' };
      return data;
    } catch {
      return { error: 'Sign in with Google above to create a Global Cloud Private Room.' };
    }
  }

  public static async resolveInviteCode(
    code: string,
    password?: string,
  ): Promise<{ roomId: string; code: string; joinToken?: string; name: string; mode: 'survival' | 'sandbox' | 'tdm'; seed: number } | { error: string }> {
    if (isCloudAuthReady()) {
      try {
        return await resolveCloudInviteCode(code, password);
      } catch (e) {
        return { error: e instanceof Error ? e.message : 'Could not resolve cloud invite code.' };
      }
    }
    try {
      const res = await fetch(apiUrl('/api/rooms/resolve-code'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, password }),
      });
      const data = await res.json();
      if (!res.ok) return { error: data.error || 'Invalid room code.' };
      return data;
    } catch {
      return { error: 'Sign in with Google above to join via Cloud Invite Code.' };
    }
  }

  public connect(roomId: string, playerName: string, joinToken?: string) {
    this.disconnect();

    // Primary transport: Global Firebase Firestore real-time sync (works everywhere, including Vercel!)
    const user = auth.currentUser;
    if (user && user.emailVerified) {
      const session = new FirebaseRoomSession(roomId, user.uid, playerName, this.cb);
      this.fbSession = session;
      void session.connect().catch((err) => {
        this.cb.onError(err instanceof Error ? err.message : 'Cloud multiplayer connection error.');
      });
      return;
    }

    // Secondary transport: WebSocket (/ws) with automatic HTTP sync fallback (/api/mp/*)
    this.httpRoomId = roomId;
    this.httpPlayerName = playerName;
    this.httpJoinToken = joinToken;

    let opened = false;
    let fellBack = false;

    const triggerHttpFallback = () => {
      if (fellBack || opened) return;
      fellBack = true;
      if (this.ws) {
        try {
          this.ws.close();
        } catch {
          // ignore
        }
        this.ws = null;
      }
      void this.connectHttpFallback(roomId, playerName, joinToken);
    };

    try {
      const ws = new WebSocket(wsUrl());
      this.ws = ws;

      const fallbackTimeout = window.setTimeout(() => {
        if (!opened) triggerHttpFallback();
      }, 2500);

      ws.onopen = () => {
        opened = true;
        window.clearTimeout(fallbackTimeout);
        ws.send(JSON.stringify({ type: 'room:join', roomId, name: playerName, joinToken }));
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data));
          if (msg.type === 'room:init') this.cb.onInit(msg as RoomInitPayload);
          else if (msg.type === 'player:joined') this.cb.onPlayerJoined(msg.player, msg.playerCount);
          else if (msg.type === 'player:moved') this.cb.onPlayerMoved(msg.player);
          else if (msg.type === 'player:left') this.cb.onPlayerLeft(msg.playerId, msg.playerCount);
          else if (msg.type === 'raft:placed') this.cb.onBlockPlaced(msg.block);
          else if (msg.type === 'raft:removed') this.cb.onBlockRemoved(msg.key);
          else if (msg.type === 'chat:message') this.cb.onChat(msg.message);
          else if (msg.type === 'room:updated') this.cb.onRoomUpdated(msg);
          else if (msg.type === 'error') this.cb.onError(msg.message || 'Multiplayer error');
        } catch {
          // Ignore malformed packets
        }
      };

      ws.onerror = () => {
        window.clearTimeout(fallbackTimeout);
        if (!opened) triggerHttpFallback();
      };

      ws.onclose = () => {
        window.clearTimeout(fallbackTimeout);
        if (!opened) {
          triggerHttpFallback();
          return;
        }
        if (this.ws === ws) {
          this.ws = null;
          this.cb.onDisconnect();
        }
      };
    } catch {
      triggerHttpFallback();
    }
  }

  private async connectHttpFallback(roomId: string, playerName: string, joinToken?: string) {
    try {
      const res = await fetch(apiUrl('/api/mp/join'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId, name: playerName, joinToken }),
      });
      const data = await res.json();
      if (!res.ok) {
        this.cb.onError(data.error || 'Could not join multiplayer ocean.');
        return;
      }

      const init = data as RoomInitPayload & { sessionToken?: string };
      this.httpActive = true;
      this.httpRoomId = roomId;
      this.httpPlayerId = init.selfId;
      this.httpSessionToken = typeof init.sessionToken === 'string' ? init.sessionToken : null;
      this.knownPlayerIds = new Set(init.players.map((p) => p.id));
      this.knownBlockKeys = new Set(init.blocks.map((b) => b.key));
      this.seenChatIds = new Set(init.chat.map((c) => c.id));
      this.cb.onInit(init);

      this.httpPollTimer = window.setInterval(() => {
        void this.pollHttpRoom();
      }, 450);
    } catch {
      this.cb.onError('Multiplayer server unavailable. Sign in with Google for Global Cloud Multiplayer.');
    }
  }

  private async pollHttpRoom() {
    if (!this.httpActive || !this.httpRoomId || !this.httpPlayerId || this.httpPolling) return;
    this.httpPolling = true;
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (this.httpSessionToken) headers.Authorization = `Bearer ${this.httpSessionToken}`;
      const res = await fetch(apiUrl('/api/mp/poll'), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          roomId: this.httpRoomId,
          playerId: this.httpPlayerId,
          state: this.pendingPlayerState,
        }),
      });
      if (res.status === 410 && this.httpRoomId) {
        this.httpPolling = false;
        this.stopHttpPollingOnly();
        await this.connectHttpFallback(this.httpRoomId, this.httpPlayerName, this.httpJoinToken);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as {
        room: { locked: boolean; allowBuild: boolean; allowPvp: boolean };
        players: RemotePlayerData[];
        blocks: Array<{ key: string; gx: number; gy: number; gz: number; type: BuildPieceType; rot: number; hp: number }>;
        chat: ChatMessage[];
      };

      const nextPlayerIds = new Set<string>();
      for (const p of data.players) {
        nextPlayerIds.add(p.id);
        if (p.id === this.httpPlayerId) continue;
        if (!this.knownPlayerIds.has(p.id)) {
          this.cb.onPlayerJoined(p, data.players.length);
        } else {
          this.cb.onPlayerMoved(p);
        }
      }
      for (const oldId of this.knownPlayerIds) {
        if (oldId !== this.httpPlayerId && !nextPlayerIds.has(oldId)) {
          this.cb.onPlayerLeft(oldId, data.players.length);
        }
      }
      this.knownPlayerIds = nextPlayerIds;

      const nextBlockKeys = new Set<string>();
      for (const b of data.blocks) {
        nextBlockKeys.add(b.key);
        if (!this.knownBlockKeys.has(b.key)) {
          this.cb.onBlockPlaced(b);
        }
      }
      for (const oldKey of this.knownBlockKeys) {
        if (!nextBlockKeys.has(oldKey)) {
          this.cb.onBlockRemoved(oldKey);
        }
      }
      this.knownBlockKeys = nextBlockKeys;

      for (const msg of data.chat) {
        if (!this.seenChatIds.has(msg.id)) {
          this.seenChatIds.add(msg.id);
          this.cb.onChat(msg);
        }
      }

      if (data.room) {
        this.cb.onRoomUpdated(data.room);
      }
    } catch {
      // Transient network hiccup
    } finally {
      this.httpPolling = false;
    }
  }

  private stopHttpPollingOnly() {
    if (this.httpPollTimer !== null) {
      window.clearInterval(this.httpPollTimer);
      this.httpPollTimer = null;
    }
    this.httpActive = false;
  }

  private sendHttpAction(payload: Record<string, unknown>) {
    if (!this.httpActive || !this.httpRoomId || !this.httpPlayerId) return;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.httpSessionToken) headers.Authorization = `Bearer ${this.httpSessionToken}`;
    void fetch(apiUrl('/api/mp/action'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        roomId: this.httpRoomId,
        playerId: this.httpPlayerId,
        ...payload,
      }),
    }).catch(() => {});
  }

  public sendPlayerState(state: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    anim: string;
    heldItem: string;
    hp: number;
  }) {
    if (this.fbSession) {
      this.fbSession.queuePlayerState(state);
      return;
    }
    if (this.httpActive) {
      this.pendingPlayerState = state;
      return;
    }
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const now = performance.now();
    if (now - this.lastSendTs < 65) return;
    this.lastSendTs = now;
    this.ws.send(JSON.stringify({ type: 'player:state', ...state }));
  }

  public sendPlaceBlock(gx: number, gy: number, gz: number, blockType: BuildPieceType, rot: number) {
    if (this.fbSession) {
      void this.fbSession.placeBlock(gx, gy, gz, blockType, rot);
      return;
    }
    if (this.httpActive) {
      const key = `${gx},${gy},${gz},${blockType}`;
      this.knownBlockKeys.add(key);
      this.sendHttpAction({ type: 'raft:place', gx, gy, gz, blockType, rot });
      return;
    }
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'raft:place', gx, gy, gz, blockType, rot }));
  }

  public sendRemoveBlock(key: string) {
    if (this.fbSession) {
      void this.fbSession.removeBlock(key);
      return;
    }
    if (this.httpActive) {
      this.knownBlockKeys.delete(key);
      this.sendHttpAction({ type: 'raft:remove', key });
      return;
    }
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'raft:remove', key }));
  }

  public sendChat(text: string, channel: 'global' | 'team' = 'global') {
    if (this.fbSession) {
      void this.fbSession.sendChat(text, channel);
      return;
    }
    if (this.httpActive) {
      this.sendHttpAction({ type: 'chat:send', text, channel });
      return;
    }
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'chat:send', text, channel }));
  }

  public sendRoomConfig(cfg: { locked?: boolean; allowBuild?: boolean; allowPvp?: boolean }) {
    if (this.fbSession) {
      void this.fbSession.updateRoomConfig(cfg);
      return;
    }
    if (this.httpActive) {
      this.sendHttpAction({ type: 'room:config', ...cfg });
      return;
    }
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'room:config', ...cfg }));
  }

  public disconnect() {
    if (this.fbSession) {
      this.fbSession.disconnect();
      this.fbSession = null;
    }

    if (this.httpActive && this.httpRoomId && this.httpPlayerId) {
      const roomId = this.httpRoomId;
      const playerId = this.httpPlayerId;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (this.httpSessionToken) headers.Authorization = `Bearer ${this.httpSessionToken}`;
      void fetch(apiUrl('/api/mp/leave'), {
        method: 'POST',
        headers,
        body: JSON.stringify({ roomId, playerId }),
      }).catch(() => {});
    }
    this.stopHttpPollingOnly();
    this.httpRoomId = null;
    this.httpPlayerId = null;
    this.httpSessionToken = null;
    this.httpJoinToken = undefined;
    this.pendingPlayerState = null;

    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: 'room:leave' }));
        }
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
  }

  public isConnected(): boolean {
    return Boolean(this.fbSession?.isConnected()) || this.httpActive || Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
  }
}
