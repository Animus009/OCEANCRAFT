import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import type { BuildPieceType, ChatMessage, LobbySummary } from './types';
import type { MultiplayerCallbacks, RemotePlayerData, RoomInitPayload } from './multiplayer';

const REGION_NAMES = [
  'Coral Horizon', 'Emerald Shoals', 'Suncrest Sea', 'Azure Trench', 'Tradewind Reach',
  'Tempest Atoll', 'Sunken Spire', 'Pelican Cove', 'Driftwood Bay', 'Gale Meridian',
  'Sapphire Reef', 'Tidebreaker', 'Mariner Pass', 'Nautilus Deep', 'Albatross Wake',
  'Kraken Sound', 'Cinder Cay', 'Golden Strait', 'Compass Isle', 'Maelstrom Edge',
  'Starboard Basin', 'Seaglass Haven', 'Abyssal Rim', 'Typhoon Gate', 'Horizon Prime',
];

const PLAYER_COLORS = [
  '#e09f3e',
  '#48cae4',
  '#e76f51',
  '#52b788',
  '#f4a261',
  '#90be6d',
  '#4ea8de',
  '#f9c74f',
];

const ALLOWED_BLOCK_TYPES = new Set<string>([
  'foundation', 'wall', 'armor_wall', 'window_wall', 'door_wall', 'stairs',
  'roof', 'railing', 'watchtower', 'campfire', 'purifier', 'chest',
  'crop_plot', 'sail', 'wheel', 'anchor', 'cannon', 'lantern',
  'trophy_pedestal', 'crafting_table',
]);

export interface PublicLobbyTemplate {
  id: string;
  name: string;
  mode: 'survival' | 'sandbox' | 'tdm';
  maxPlayers: number;
  seed: number;
  allowPvp: boolean;
}

export const PUBLIC_LOBBY_TEMPLATES: PublicLobbyTemplate[] = REGION_NAMES.map((region, i) => {
  const mode: 'survival' | 'sandbox' | 'tdm' = i < 18 ? 'survival' : i < 22 ? 'sandbox' : 'tdm';
  return {
    id: `pub-${i + 1}`,
    name: `${region} #${i + 1}`,
    mode,
    maxPlayers: mode === 'tdm' ? 10 : 50,
    seed: 104729 + i * 7919,
    allowPvp: mode === 'tdm',
  };
});

function sanitizeStr(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

function blockKeyToDocId(key: string): string {
  // Matches ^[a-zA-Z0-9_\-]+$ (Firestore valid ID without commas)
  return key.replace(/,/g, '_').replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 64);
}

function generateInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

async function hashPassword(code: string, password: string): Promise<string> {
  const clean = password.trim();
  if (!clean) return '';
  const data = new TextEncoder().encode(`${code}:${clean}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function isPlayerFresh(lastSeen: unknown): boolean {
  if (!lastSeen) return true;
  if (typeof (lastSeen as Timestamp).toMillis === 'function') {
    return Date.now() - (lastSeen as Timestamp).toMillis() < 60_000;
  }
  return true;
}

export async function fetchCloudPublicLobbies(): Promise<LobbySummary[]> {
  const user = auth.currentUser;
  const counts = new Map<string, number>();

  if (user) {
    try {
      const q = query(collection(db, 'rooms'), where('isPrivate', '==', false), limit(25));
      const snap = await getDocs(q);
      // Count active players only for public rooms that already exist in Firestore
      await Promise.all(
        snap.docs.map(async (roomDoc) => {
          try {
            const pq = query(
              collection(db, 'rooms', roomDoc.id, 'players'),
              where('roomId', '==', roomDoc.id),
              limit(50),
            );
            const c = await getCountFromServer(pq);
            counts.set(roomDoc.id, c.data().count);
          } catch {
            counts.set(roomDoc.id, 0);
          }
        }),
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'rooms');
    }
  }

  return PUBLIC_LOBBY_TEMPLATES.map((tpl) => ({
    id: tpl.id,
    name: tpl.name,
    mode: tpl.mode,
    players: counts.get(tpl.id) ?? 0,
    maxPlayers: tpl.maxPlayers,
    seed: tpl.seed,
    allowPvp: tpl.allowPvp,
  }));
}

export async function quickJoinCloudLobby(
  mode: 'survival' | 'sandbox' | 'tdm',
): Promise<{ roomId: string; name: string; seed: number } | { error: string }> {
  const lobbies = await fetchCloudPublicLobbies();
  const candidates = lobbies.filter((l) => l.mode === mode && l.players < l.maxPlayers);
  candidates.sort((a, b) => b.players - a.players);
  if (candidates.length === 0) {
    return { error: 'All cloud lobbies for this mode are currently full.' };
  }
  const chosen = candidates[0];
  return { roomId: chosen.id, name: chosen.name, seed: chosen.seed };
}

export async function createCloudPrivateRoom(opts: {
  name: string;
  mode: 'survival' | 'sandbox' | 'tdm';
  maxPlayers: number;
  password?: string;
  allowPvp: boolean;
  allowBuild: boolean;
}): Promise<{ roomId: string; code: string; name: string; seed: number } | { error: string }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    return { error: 'Please sign in with Google first to create a Cloud Private Room.' };
  }

  const name = sanitizeStr(opts.name, 36) || 'Private Expedition';
  const mode = ['survival', 'sandbox', 'tdm'].includes(opts.mode) ? opts.mode : 'survival';
  const maxPlayers = Math.max(2, Math.min(50, Math.round(Number(opts.maxPlayers) || 12)));
  const seed = Math.floor(100000 + Math.random() * 899999);
  const code = generateInviteCode();
  const roomId = `priv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const passHash = await hashPassword(code, opts.password || '');

  const batch = writeBatch(db);
  const roomRef = doc(db, 'rooms', roomId);
  const codeRef = doc(db, 'roomCodes', code);

  batch.set(roomRef, {
    id: roomId,
    name,
    isPrivate: true,
    code,
    mode,
    maxPlayers,
    hostId: user.uid,
    locked: false,
    allowBuild: opts.allowBuild !== false,
    allowPvp: Boolean(opts.allowPvp),
    seed,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(codeRef, {
    code,
    roomId,
    hostId: user.uid,
    name,
    mode,
    seed,
    passHash,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `rooms/${roomId}`);
  }

  return { roomId, code, name, seed };
}

export async function resolveCloudInviteCode(
  rawCode: string,
  password?: string,
): Promise<{ roomId: string; code: string; name: string; mode: 'survival' | 'sandbox' | 'tdm'; seed: number } | { error: string }> {
  const user = auth.currentUser;
  if (!user) {
    return { error: 'Please sign in with Google first to join a Cloud Private Room.' };
  }
  const code = sanitizeStr(rawCode, 6).toUpperCase();
  if (!/^[A-Z2-9]{6}$/.test(code)) {
    return { error: 'Invite code must be 6 valid characters.' };
  }

  const codePath = `roomCodes/${code}`;
  let codeSnap;
  try {
    codeSnap = await getDoc(doc(db, 'roomCodes', code));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, codePath);
  }
  if (!codeSnap.exists()) {
    return { error: 'Invite code not found.' };
  }
  const codeData = codeSnap.data();
  const expectedHash = String(codeData.passHash || '');
  if (expectedHash) {
    const providedHash = await hashPassword(code, password || '');
    if (providedHash !== expectedHash) {
      return { error: 'Incorrect room password.' };
    }
  }

  const roomId = String(codeData.roomId);
  let roomSnap;
  try {
    roomSnap = await getDoc(doc(db, 'rooms', roomId));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `rooms/${roomId}`);
  }
  if (!roomSnap.exists()) {
    return { error: 'This private room no longer exists.' };
  }
  const rData = roomSnap.data();
  if (rData.locked && rData.hostId !== user.uid) {
    return { error: 'This private room is locked by the host.' };
  }

  return {
    roomId,
    code,
    name: String(rData.name),
    mode: rData.mode as 'survival' | 'sandbox' | 'tdm',
    seed: Number(rData.seed),
  };
}

export class FirebaseRoomSession {
  private roomId: string;
  private uid: string;
  private playerName: string;
  private cb: MultiplayerCallbacks;
  private unsubs: Unsubscribe[] = [];
  private active = false;

  private lastWriteTs = 0;
  private lastSentState: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    anim: string;
    heldItem: string;
    hp: number;
  } | null = null;
  private pendingState: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    anim: string;
    heldItem: string;
    hp: number;
  } | null = null;
  private heartbeatTimer: number | null = null;
  private selfTeam: 'neutral' | 'blue' | 'red' = 'neutral';
  private selfColor = PLAYER_COLORS[0];
  private roomIsPrivate = false;
  private roomHostId = '';
  private roomAllowBuild = true;
  private lastChatSentTs = 0;
  private lastBlockActionTs = 0;
  private pageHideHandler: (() => void) | null = null;

  private knownPlayers = new Set<string>();
  private playerTeams = new Map<string, 'neutral' | 'blue' | 'red'>();
  private knownBlocks = new Set<string>();
  private blockMeta = new Map<string, { gx: number; gy: number; gz: number; type: BuildPieceType }>();
  private seenMessages = new Set<string>();

  constructor(roomId: string, uid: string, playerName: string, cb: MultiplayerCallbacks) {
    this.roomId = roomId;
    this.uid = uid;
    this.playerName = sanitizeStr(playerName, 22) || `Sailor ${uid.slice(0, 4)}`;
    this.cb = cb;
  }

  public async connect(): Promise<void> {
    const roomRef = doc(db, 'rooms', this.roomId);
    let roomSnap;
    try {
      roomSnap = await getDoc(roomRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `rooms/${this.roomId}`);
    }

    let roomMeta: RoomInitPayload['room'];

    if (!roomSnap.exists()) {
      const tpl = PUBLIC_LOBBY_TEMPLATES.find((t) => t.id === this.roomId);
      if (!tpl) {
        this.cb.onError('Cloud lobby not found.');
        return;
      }
      try {
        await setDoc(roomRef, {
          id: tpl.id,
          name: tpl.name,
          isPrivate: false,
          code: '',
          mode: tpl.mode,
          maxPlayers: tpl.maxPlayers,
          hostId: this.uid,
          locked: false,
          allowBuild: true,
          allowPvp: tpl.allowPvp,
          seed: tpl.seed,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `rooms/${this.roomId}`);
      }
      roomMeta = {
        id: tpl.id,
        name: tpl.name,
        code: undefined,
        isPrivate: false,
        mode: tpl.mode,
        seed: tpl.seed,
        hostId: this.uid,
        locked: false,
        allowBuild: true,
        allowPvp: tpl.allowPvp,
        maxPlayers: tpl.maxPlayers,
      };
    } else {
      const d = roomSnap.data();
      if (d.locked && d.hostId !== this.uid) {
        this.cb.onError('This ocean room is locked by the host.');
        return;
      }
      roomMeta = {
        id: String(d.id),
        name: String(d.name),
        code: d.code ? String(d.code) : undefined,
        isPrivate: Boolean(d.isPrivate),
        mode: d.mode as 'survival' | 'sandbox' | 'tdm',
        seed: Number(d.seed),
        hostId: String(d.hostId),
        locked: Boolean(d.locked),
        allowBuild: Boolean(d.allowBuild),
        allowPvp: Boolean(d.allowPvp),
        maxPlayers: Number(d.maxPlayers),
      };
    }

    // Fetch existing players & blocks once for clean initialization
    const playersQ = query(
      collection(db, 'rooms', this.roomId, 'players'),
      where('roomId', '==', this.roomId),
      limit(50),
    );
    let existingPlayersSnap;
    try {
      existingPlayersSnap = await getDocs(playersQ);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, `rooms/${this.roomId}/players`);
    }

    const activePlayers: RemotePlayerData[] = [];
    for (const d of existingPlayersSnap.docs) {
      const p = d.data();
      if (!isPlayerFresh(p.lastSeen)) continue;
      activePlayers.push({
        id: String(p.id),
        name: String(p.name),
        x: Number(p.x),
        y: Number(p.y),
        z: Number(p.z),
        yaw: Number(p.yaw),
        pitch: Number(p.pitch),
        anim: String(p.anim),
        heldItem: String(p.heldItem),
        team: p.team as 'neutral' | 'blue' | 'red',
        hp: Number(p.hp),
        color: String(p.color),
      });
    }

    const otherActivePlayers = activePlayers.filter((p) => p.id !== this.uid);
    if (otherActivePlayers.length >= roomMeta.maxPlayers) {
      this.cb.onError('This ocean room is currently full.');
      return;
    }

    this.roomIsPrivate = roomMeta.isPrivate;
    this.roomHostId = roomMeta.hostId;
    this.roomAllowBuild = roomMeta.allowBuild;

    const colorIdx = Math.abs(this.uid.charCodeAt(0) + activePlayers.length) % PLAYER_COLORS.length;
    this.selfColor = PLAYER_COLORS[colorIdx];
    const blueCount = activePlayers.filter((p) => p.team === 'blue').length;
    const redCount = activePlayers.filter((p) => p.team === 'red').length;
    this.selfTeam = roomMeta.mode === 'tdm' ? (blueCount <= redCount ? 'blue' : 'red') : 'neutral';

    const selfState: RemotePlayerData = {
      id: this.uid,
      name: this.playerName,
      x: 0,
      y: 1.8,
      z: 0,
      yaw: 0,
      pitch: 0,
      anim: 'idle',
      heldItem: 'hook',
      team: this.selfTeam,
      hp: 100,
      color: this.selfColor,
    };

    const playerRef = doc(db, 'rooms', this.roomId, 'players', this.uid);
    try {
      await setDoc(playerRef, {
        ...selfState,
        roomId: this.roomId,
        lastSeen: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `rooms/${this.roomId}/players/${this.uid}`);
    }

    // Fetch existing raft blocks (seed 2x2 starter foundations once if room has zero blocks)
    const blocksQ = query(
      collection(db, 'rooms', this.roomId, 'blocks'),
      where('roomId', '==', this.roomId),
      limit(250),
    );
    let blocksSnap;
    try {
      blocksSnap = await getDocs(blocksQ);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, `rooms/${this.roomId}/blocks`);
    }

    const initBlocks: RoomInitPayload['blocks'] = [];
    if (blocksSnap.empty) {
      const starterCoords = [
        [0, 0, 0],
        [1, 0, 0],
        [0, 0, 1],
        [1, 0, 1],
      ];
      const seedBatch = writeBatch(db);
      for (const [gx, gy, gz] of starterCoords) {
        const key = `${gx},${gy},${gz},foundation`;
        const bId = blockKeyToDocId(key);
        seedBatch.set(doc(db, 'rooms', this.roomId, 'blocks', bId), {
          roomId: this.roomId,
          key,
          gx,
          gy,
          gz,
          type: 'foundation',
          rot: 0,
          hp: 100,
          placedBy: this.uid,
          updatedAt: serverTimestamp(),
        });
        initBlocks.push({ key, gx, gy, gz, type: 'foundation', rot: 0, hp: 100 });
      }
      try {
        await seedBatch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `rooms/${this.roomId}/blocks`);
      }
    } else {
      for (const bd of blocksSnap.docs) {
        const b = bd.data();
        initBlocks.push({
          key: String(b.key),
          gx: Number(b.gx),
          gy: Number(b.gy),
          gz: Number(b.gz),
          type: b.type as BuildPieceType,
          rot: Number(b.rot),
          hp: Number(b.hp),
        });
      }
    }

    // Fetch recent chat messages (single-field where avoids composite index requirement)
    const msgQ = query(
      collection(db, 'rooms', this.roomId, 'messages'),
      where('roomId', '==', this.roomId),
      limit(50),
    );
    let msgSnap;
    try {
      msgSnap = await getDocs(msgQ);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, `rooms/${this.roomId}/messages`);
    }

    const initChat: ChatMessage[] = msgSnap.docs
      .map((md) => {
        const m = md.data();
        return {
          id: String(m.id),
          senderId: String(m.senderId),
          senderName: String(m.senderName),
          channel: m.channel as 'global' | 'team' | 'system',
          text: String(m.text),
          ts: Number(m.ts),
        };
      })
      .sort((a, b) => a.ts - b.ts)
      .slice(-25);

    const mergedPlayers = activePlayers.filter((p) => p.id !== this.uid);
    mergedPlayers.push(selfState);

    this.knownPlayers = new Set(mergedPlayers.map((p) => p.id));
    this.playerTeams = new Map(mergedPlayers.map((p) => [p.id, p.team]));
    this.knownBlocks = new Set(initBlocks.map((b) => b.key));
    this.blockMeta = new Map(initBlocks.map((b) => [b.key, { gx: b.gx, gy: b.gy, gz: b.gz, type: b.type }]));
    this.seenMessages = new Set(initChat.map((m) => m.id));
    this.active = true;

    const visibleInitChat = initChat.filter((m) => {
      if (m.channel !== 'team') return true;
      const team = this.playerTeams.get(m.senderId);
      return !team || team === this.selfTeam;
    });

    this.cb.onInit({
      selfId: this.uid,
      room: roomMeta,
      players: mergedPlayers,
      blocks: initBlocks,
      chat: visibleInitChat,
    });

    // Attach real-time Firestore listeners (all bounded & cleaned up on disconnect)
    const unsubRoom = onSnapshot(
      roomRef,
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data();
        this.roomHostId = String(d.hostId || this.roomHostId);
        this.roomAllowBuild = Boolean(d.allowBuild);
        this.cb.onRoomUpdated({
          locked: Boolean(d.locked),
          allowBuild: Boolean(d.allowBuild),
          allowPvp: Boolean(d.allowPvp),
        });
      },
      (error) => handleFirestoreError(error, OperationType.GET, `rooms/${this.roomId}`),
    );

    const unsubPlayers = onSnapshot(
      playersQ,
      (snap) => {
        const currentIds = new Set<string>();
        const liveList: RemotePlayerData[] = [];
        for (const docSnap of snap.docs) {
          const p = docSnap.data();
          if (!isPlayerFresh(p.lastSeen)) continue;
          const rp: RemotePlayerData = {
            id: String(p.id),
            name: String(p.name),
            x: Number(p.x),
            y: Number(p.y),
            z: Number(p.z),
            yaw: Number(p.yaw),
            pitch: Number(p.pitch),
            anim: String(p.anim),
            heldItem: String(p.heldItem),
            team: p.team as 'neutral' | 'blue' | 'red',
            hp: Number(p.hp),
            color: String(p.color),
          };
          currentIds.add(rp.id);
          liveList.push(rp);
        }

        for (const rp of liveList) {
          this.playerTeams.set(rp.id, rp.team);
          if (rp.id === this.uid) continue;
          if (!this.knownPlayers.has(rp.id)) {
            this.cb.onPlayerJoined(rp, liveList.length);
          } else {
            this.cb.onPlayerMoved(rp);
          }
        }
        for (const prevId of this.knownPlayers) {
          if (prevId !== this.uid && !currentIds.has(prevId)) {
            this.cb.onPlayerLeft(prevId, liveList.length);
          }
        }
        this.knownPlayers = currentIds;
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `rooms/${this.roomId}/players`),
    );

    const unsubBlocks = onSnapshot(
      blocksQ,
      (snap) => {
        const nextKeys = new Set<string>();
        const nextMeta = new Map<string, { gx: number; gy: number; gz: number; type: BuildPieceType }>();
        for (const docSnap of snap.docs) {
          const b = docSnap.data();
          const key = String(b.key);
          const gx = Number(b.gx);
          const gy = Number(b.gy);
          const gz = Number(b.gz);
          const type = b.type as BuildPieceType;
          nextKeys.add(key);
          nextMeta.set(key, { gx, gy, gz, type });
          if (!this.knownBlocks.has(key)) {
            this.cb.onBlockPlaced({
              key,
              gx,
              gy,
              gz,
              type,
              rot: Number(b.rot),
              hp: Number(b.hp),
            });
          }
        }
        for (const oldKey of this.knownBlocks) {
          if (!nextKeys.has(oldKey)) {
            this.cb.onBlockRemoved(oldKey);
          }
        }
        this.knownBlocks = nextKeys;
        this.blockMeta = nextMeta;
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `rooms/${this.roomId}/blocks`),
    );

    const unsubMsgs = onSnapshot(
      msgQ,
      (snap) => {
        const ordered = snap.docs
          .map((d) => {
            const m = d.data();
            return {
              id: String(m.id),
              senderId: String(m.senderId),
              senderName: String(m.senderName),
              channel: m.channel as 'global' | 'team' | 'system',
              text: String(m.text),
              ts: Number(m.ts),
            };
          })
          .sort((a, b) => a.ts - b.ts)
          .slice(-30);
        for (const m of ordered) {
          if (m.channel === 'team') {
            const senderTeam = this.playerTeams.get(m.senderId);
            if (senderTeam && senderTeam !== this.selfTeam) continue;
          }
          if (!this.seenMessages.has(m.id)) {
            this.seenMessages.add(m.id);
            this.cb.onChat(m);
          }
        }
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `rooms/${this.roomId}/messages`),
    );

    this.unsubs = [unsubRoom, unsubPlayers, unsubBlocks, unsubMsgs];

    // Best-effort presence cleanup when closing tab/browser
    this.pageHideHandler = () => {
      if (this.active && auth.currentUser?.uid === this.uid) {
        void deleteDoc(doc(db, 'rooms', this.roomId, 'players', this.uid)).catch(() => {});
      }
    };
    window.addEventListener('pagehide', this.pageHideHandler);

    // Quota-efficient 1s sync loop (skips no-op writes unless >15s heartbeat elapsed)
    this.heartbeatTimer = window.setInterval(() => {
      void this.flushPlayerState();
    }, 1000);

    // Announce join in room chat
    void this.sendChat(`${this.playerName} joined the ocean voyage!`, 'global');
  }

  public queuePlayerState(state: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    anim: string;
    heldItem: string;
    hp: number;
  }) {
    this.pendingState = state;
  }

  private async flushPlayerState() {
    if (!this.active || !this.pendingState) return;
    const now = Date.now();
    const s = this.pendingState;
    const prev = this.lastSentState;

    const moved =
      !prev ||
      Math.hypot(s.x - prev.x, s.z - prev.z) > 0.35 ||
      Math.abs(s.y - prev.y) > 0.25 ||
      Math.abs(s.yaw - prev.yaw) > 0.18 ||
      s.anim !== prev.anim ||
      s.heldItem !== prev.heldItem ||
      Math.abs(s.hp - prev.hp) >= 1;

    const heartbeatDue = now - this.lastWriteTs >= 15_000;
    if (!moved && !heartbeatDue) return;

    this.lastWriteTs = now;
    this.lastSentState = { ...s };

    const ref = doc(db, 'rooms', this.roomId, 'players', this.uid);
    try {
      await updateDoc(ref, {
        name: this.playerName,
        x: Math.max(-50000, Math.min(50000, Number(s.x.toFixed(2)))),
        y: Math.max(-120, Math.min(400, Number(s.y.toFixed(2)))),
        z: Math.max(-50000, Math.min(50000, Number(s.z.toFixed(2)))),
        yaw: Math.max(-100, Math.min(100, Number(s.yaw.toFixed(2)))),
        pitch: Math.max(-10, Math.min(10, Number(s.pitch.toFixed(2)))),
        anim: sanitizeStr(s.anim, 16) || 'idle',
        heldItem: sanitizeStr(s.heldItem, 24) || 'hook',
        team: this.selfTeam,
        hp: Math.max(0, Math.min(200, Math.round(s.hp))),
        color: this.selfColor,
        lastSeen: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `rooms/${this.roomId}/players/${this.uid}`);
    }
  }

  public async placeBlock(gx: number, gy: number, gz: number, blockType: BuildPieceType, rot: number) {
    if (!this.active || !ALLOWED_BLOCK_TYPES.has(blockType)) return;
    if (!this.roomAllowBuild && this.roomHostId !== this.uid) return;
    const now = Date.now();
    if (now - this.lastBlockActionTs < 180) return;
    if (this.knownBlocks.size >= 250) return;

    const rgx = Math.max(-64, Math.min(64, Math.round(gx)));
    const rgy = Math.max(0, Math.min(6, Math.round(gy)));
    const rgz = Math.max(-64, Math.min(64, Math.round(gz)));
    const rrot = ((Math.round(rot) % 4) + 4) % 4;
    const key = `${rgx},${rgy},${rgz},${blockType}`;
    if (this.knownBlocks.has(key)) return;

    this.lastBlockActionTs = now;
    const bId = blockKeyToDocId(key);
    const hp = blockType === 'armor_wall' ? 300 : blockType === 'watchtower' ? 180 : 100;
    this.knownBlocks.add(key);
    this.blockMeta.set(key, { gx: rgx, gy: rgy, gz: rgz, type: blockType });

    try {
      await setDoc(doc(db, 'rooms', this.roomId, 'blocks', bId), {
        roomId: this.roomId,
        key,
        gx: rgx,
        gy: rgy,
        gz: rgz,
        type: blockType,
        rot: rrot,
        hp,
        placedBy: this.uid,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      this.knownBlocks.delete(key);
      this.blockMeta.delete(key);
      handleFirestoreError(error, OperationType.CREATE, `rooms/${this.roomId}/blocks/${bId}`);
    }
  }

  public async removeBlock(key: string) {
    if (!this.active) return;
    if (!this.roomAllowBuild && this.roomHostId !== this.uid) return;
    const now = Date.now();
    if (now - this.lastBlockActionTs < 180) return;

    const target = this.blockMeta.get(key);
    if (target && target.type === 'foundation') {
      let foundCount = 0;
      for (const [k, b] of this.blockMeta.entries()) {
        if (b.type === 'foundation') foundCount++;
        if (k !== key && b.gx === target.gx && b.gz === target.gz) return;
      }
      if (foundCount <= 1) return;
    }

    this.lastBlockActionTs = now;
    const bId = blockKeyToDocId(key);
    this.knownBlocks.delete(key);
    this.blockMeta.delete(key);
    try {
      await deleteDoc(doc(db, 'rooms', this.roomId, 'blocks', bId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `rooms/${this.roomId}/blocks/${bId}`);
    }
  }

  public async sendChat(text: string, channel: 'global' | 'team' = 'global') {
    if (!this.active) return;
    const now = Date.now();
    if (now - this.lastChatSentTs < 700) return;
    const clean = sanitizeStr(text, 220);
    if (!clean) return;
    this.lastChatSentTs = now;
    const safeChannel: 'global' | 'team' = channel === 'team' ? 'team' : 'global';
    const id = `m-${now}-${Math.random().toString(36).slice(2, 6)}`;
    try {
      await setDoc(doc(db, 'rooms', this.roomId, 'messages', id), {
        id,
        roomId: this.roomId,
        senderId: this.uid,
        senderName: this.playerName,
        channel: safeChannel,
        text: clean,
        ts: now,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `rooms/${this.roomId}/messages/${id}`);
    }
  }

  public async updateRoomConfig(cfg: { locked?: boolean; allowBuild?: boolean; allowPvp?: boolean }) {
    if (!this.active || this.roomHostId !== this.uid) return;
    const updates: Record<string, unknown> = { updatedAt: serverTimestamp() };
    // Public lobbies can never be locked or have building disabled
    if (this.roomIsPrivate) {
      if (typeof cfg.locked === 'boolean') updates.locked = cfg.locked;
      if (typeof cfg.allowBuild === 'boolean') updates.allowBuild = cfg.allowBuild;
    }
    if (typeof cfg.allowPvp === 'boolean') updates.allowPvp = cfg.allowPvp;
    try {
      await updateDoc(doc(db, 'rooms', this.roomId), updates);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `rooms/${this.roomId}`);
    }
  }

  public disconnect() {
    this.active = false;
    if (this.pageHideHandler) {
      window.removeEventListener('pagehide', this.pageHideHandler);
      this.pageHideHandler = null;
    }
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const u of this.unsubs) {
      try {
        u();
      } catch {
        // ignore
      }
    }
    this.unsubs = [];
    // Clean up player doc so other players see departure immediately
    if (auth.currentUser?.uid === this.uid) {
      void deleteDoc(doc(db, 'rooms', this.roomId, 'players', this.uid)).catch(() => {});
    }
  }

  public isConnected(): boolean {
    return this.active;
  }
}
