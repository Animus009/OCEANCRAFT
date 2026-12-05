import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { OceanAudioEngine, type SoundSlotKey } from './audio';
import { BOSS_REGISTRY, getBossById } from './bosses';
import { buildBossArena3D, updateBossArena3D, type ActiveBossArena } from './bossSystem/arenaBuilder';
import { animateBrobloxBoss, buildBrobloxBossRig, type BrobloxBossRig } from './bossSystem/modelBuilder';
import { disposeAllBossMaterials } from './bossSystem/textures';
import type { BossAnimState } from './bossSystem/types';
import {
  BUILD_PIECE_MAP,
  CRAFTING_RECIPES,
  CREW_JOB_LABELS,
  ITEMS,
  createInitialQuests,
  generateCrewCandidate,
} from './data';
import {
  RAFT_STORY_HEIGHT,
  RAFT_TILE_SIZE,
  buildCrewToolMesh,
  buildFloatingDebrisMesh,
  buildHumanoidMesh,
  buildPirateShipMesh,
  buildRaftBlockMesh,
  buildSharkMesh,
  buildViewmodelMesh,
} from './models';
import { MultiplayerClient, type RemotePlayerData, type RoomInitPayload } from './multiplayer';
import { createOceanEnvironment, sampleWaveHeight, sampleWaveSlope, type OceanEnvironment } from './ocean';
import { loadWorldState, saveWorldState } from './storage';
import { createMaterialBank, type ProceduralMaterialBank } from './textures';
import type {
  ActiveBossHud,
  BossDefinition,
  BuildPieceType,
  ChatMessage,
  CrewCommand,
  CrewJob,
  CrewMember,
  GameMode,
  GameSettings,
  HudSnapshot,
  InventorySlot,
  QuestDef,
  RaftBlock,
  SaveGameData,
  ScreenState,
  TDMState,
  WeatherType,
} from './types';
import { WorldChunkStreamer } from './worldChunks';

interface FloatingDebris {
  id: number;
  kind: 'wood' | 'plastic' | 'leaf' | 'barrel' | 'crate' | 'scrap';
  mesh: THREE.Group;
  x: number;
  z: number;
  bobY: number;
  bobVel: number;
  mass: number;
  rotSpeed: number;
  hooked: boolean;
}

interface Projectile {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  damage: number;
  owner: 'player' | 'enemy' | 'blue' | 'red';
  ownerName: string;
  weaponName: string;
  life: number;
  explosive?: boolean;
}

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
}

interface ActivePirate {
  id: string;
  mesh: THREE.Group;
  hp: number;
  maxHp: number;
  pos: THREE.Vector3;
  knockVel: THREE.Vector3;
  localOffset: THREE.Vector2;
  onRaft: boolean;
  attackCd: number;
}

interface ActiveBossEntity {
  def: BossDefinition;
  mesh: THREE.Group;
  rig: BrobloxBossRig;
  arena: ActiveBossArena;
  animState: BossAnimState;
  hp: number;
  maxHp: number;
  pos: THREE.Vector3;
  yaw: number;
  phase: number;
  attackTimer: number;
  abilityIndex: number;
  telegraphText: string | null;
  telegraphTimer: number;
  chargeVel: THREE.Vector3;
  chargeTimer: number;
  shockwaveHitDone: boolean;
  dying: boolean;
  deathTimer: number;
}

interface TDMBot {
  id: string;
  name: string;
  team: 'blue' | 'red';
  mesh: THREE.Group;
  pos: THREE.Vector3;
  yaw: number;
  hp: number;
  maxHp: number;
  fireCd: number;
  respawnTimer: number;
  strafeDir: number;
  strafeTimer: number;
}

interface CrewActor {
  data: CrewMember;
  mesh: THREE.Group;
  targetX: number;
  targetZ: number;
  faceYaw: number | null;
  working: boolean;
  workAnimTime: number;
  workDuration: number;
  toolMesh: THREE.Group | null;
  workLine: THREE.Line;
  workLineGeo: THREE.BufferGeometry;
  workLineTarget: THREE.Vector3;
  showWorkLine: boolean;
  snaggedDebris: FloatingDebris | null;
  badgeSprite: THREE.Sprite;
  badgeCanvas: HTMLCanvasElement;
  badgeTex: THREE.CanvasTexture;
  lastBadgeKey: string;
}

const HOOK_ROPE_SEGS = 14;

interface RemoteAvatar {
  data: RemotePlayerData;
  mesh: THREE.Group;
  targetPos: THREE.Vector3;
  targetYaw: number;
}

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onChatMessage: (msg: ChatMessage) => void;
  onPauseToggle: () => void;
  onOpenPanel: (panel: 'inventory' | 'map' | 'build' | 'crew' | 'bosses' | 'chat' | null) => void;
}

const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export class OceanCraftEngine {
  private container: HTMLElement;
  private cb: EngineCallbacks;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private mats: ProceduralMaterialBank;
  private oceanEnv: OceanEnvironment;
  private audio: OceanAudioEngine;
  private worldStreamer: WorldChunkStreamer;
  private mpClient: MultiplayerClient;

  // Frame loop state
  private frameId = 0;
  private disposed = false;
  private lastTime = performance.now();
  private elapsed = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private lastHudPush = 0;
  private hitstopTimer = 0;
  private screenShake = 0;

  // Game mode & UI pause state
  private screen: ScreenState = 'menu';
  private paused = false;
  private modalOpen = false;
  private mode: GameMode = 'survival';
  private settings: GameSettings;
  private seed = 104729;
  private playerName = 'Mariner';

  // Time & weather
  private day = 1;
  private timeOfDay = 0.42; // Bright sunlit morning/noon on start
  private weather: WeatherType = 'clear';
  private weatherTimer = 95;
  private stormFactor = 0;

  // Player state
  private playerPos = new THREE.Vector3(1.2, 2.2, 1.2);
  private playerVel = new THREE.Vector3();
  private playerYaw = Math.PI * 0.12;
  private playerPitch = -0.14;
  private onGround = true;
  private underwater = false;
  private wasInWater = false;
  private flying = false;
  private lastSpaceTap = 0;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private slideTimer = 0;
  private slideDir = new THREE.Vector3();
  private leanAngle = 0;
  private bobPhase = 0;
  private pointerLocked = false;
  private lastPointerLockExitAt = 0;
  private pointerLockPending = false;
  private draggingLook = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private peakAirFallSpeed = 0;
  private landDip = 0;
  private stepTimer = 0;
  private survivalHazardTimer = 0;
  private swimSplashTimer = 0;
  private swayLagX = 0;
  private swayLagY = 0;
  private prevCamYaw = 0;
  private prevCamPitch = 0;

  // Survival stats
  private hp = 100;
  private maxHp = 100;
  private hunger = 100;
  private thirst = 100;
  private stamina = 100;
  private oxygen = 100;
  private coins = 40;

  // Inventory & hotbar
  private hotbarIndex = 0;
  private hotbar: (InventorySlot | null)[] = new Array(9).fill(null);
  private inventory: (InventorySlot | null)[] = new Array(24).fill(null);

  // Raft & building + 4-corner spring buoyancy physics
  private raftGroup = new THREE.Group();
  private raftPos = new THREE.Vector3(0, 0, 0);
  private raftYaw = 0;
  private raftSpeed = 0;
  private raftHeaveY = 0;
  private raftHeaveVel = 0;
  private raftPitch = 0;
  private raftPitchVel = 0;
  private raftRoll = 0;
  private raftRollVel = 0;
  private wakeSpawnTimer = 0;
  private sailOpen = false;
  private anchorDropped = false;
  private steering = false;
  private blocks = new Map<string, RaftBlock>();
  private blockMeshes = new Map<string, THREE.Group>();
  private selectedBuildPiece: BuildPieceType = 'foundation';
  private buildRotation = 0;
  private ghostMesh: THREE.Group | null = null;
  private ghostMat: THREE.MeshBasicMaterial;
  private ghostTarget: { gx: number; gy: number; gz: number; valid: boolean } | null = null;
  private undoStack: Array<{ action: 'place' | 'remove'; block: RaftBlock }> = [];
  private redoStack: Array<{ action: 'place' | 'remove'; block: RaftBlock }> = [];

  // Held viewmodel
  private viewmodelAnchor = new THREE.Group();
  private viewmodelMesh: THREE.Group | null = null;
  private currentViewmodelId = '';
  private swingAnim = 0;
  private actionCooldown = 0;

  // Grappling hook state (14-segment catenary rope)
  private hookState: 'idle' | 'flying' | 'reeling' = 'idle';
  private hookPos = new THREE.Vector3();
  private hookVel = new THREE.Vector3();
  private hookTargetDebris: FloatingDebris | null = null;
  private hookWakeTimer = 0;
  private hookHeadMesh: THREE.Mesh;
  private hookRopeLine: THREE.Line;
  private hookRopeGeo: THREE.BufferGeometry;

  // Debris, Shark, Pirates, Bosses, Crew, TDM, Multiplayer
  private debrisList: FloatingDebris[] = [];
  private nextDebrisId = 1;
  private sharkMesh: THREE.Group;
  private sharkAngle = 0;
  private sharkPos = new THREE.Vector3(14, -0.35, -10);
  private sharkHp = 90;
  private sharkState: 'circle' | 'bite' | 'flee' = 'circle';
  private sharkTimer = 14;

  private pirateShipMesh: THREE.Group | null = null;
  private pirateShipPos = new THREE.Vector3();
  private pirateShipHp = 0;
  private pirateShipActive = false;
  private pirateRaidTimer = 120;
  private pirates: ActivePirate[] = [];
  private pirateAlert: string | null = null;

  private activeBoss: ActiveBossEntity | null = null;
  private defeatedBossIds = new Set<number>();
  private discoveredBossIds = new Set<number>();
  private trackedBossId: number | null = null;

  private crewActors: CrewActor[] = [];
  private quests: QuestDef[] = createInitialQuests();
  private projectiles: Projectile[] = [];
  private particles: Particle[] = [];
  private particleGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);

  // TDM 5v5
  private tdmGroup = new THREE.Group();
  private tdmBots: TDMBot[] = [];
  private tdmState: TDMState | null = null;

  // Multiplayer
  private remoteAvatars = new Map<string, RemoteAvatar>();
  private mpRoomInfo: HudSnapshot['multiplayerRoom'] = null;
  private mpSelfId: string | null = null;

  // Input state
  private keys = new Set<string>();
  private mobileMove = { x: 0, y: 0 };
  private mobileSprint = false;
  private interactPrompt: string | null = null;
  private statusToast: string | null = null;
  private toastTimer = 0;

  constructor(container: HTMLElement, settings: GameSettings, cb: EngineCallbacks) {
    this.container = container;
    this.settings = settings;
    this.cb = cb;
    this.isSoftwareGl = detectSoftwareWebGL();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    const isTouchGpu = typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0);
    const maxPr = isTouchGpu ? 1.5 : 2;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, maxPr));
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && settings.graphicsPreset !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    // Mandatory studio reflection environment via RoomEnvironment
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(
      72,
      (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
      0.1,
      520,
    );
    this.scene.add(this.camera);

    this.mats = createMaterialBank(this.renderer);
    this.oceanEnv = createOceanEnvironment(this.scene, this.isSoftwareGl);
    this.audio = new OceanAudioEngine();
    this.audio.applySettings(settings);
    this.audio.loadCustomSoundsFromStorage().catch(() => {});
    this.worldStreamer = new WorldChunkStreamer(this.scene, this.mats, this.seed);

    this.scene.add(this.raftGroup);
    this.scene.add(this.tdmGroup);

    // First-person held viewmodel attached to camera
    this.viewmodelAnchor.position.set(0.42, -0.36, -0.62);
    this.camera.add(this.viewmodelAnchor);

    // Ghost building preview material
    this.ghostMat = new THREE.MeshBasicMaterial({
      color: 0x38d9a9,
      transparent: true,
      opacity: 0.45,
      wireframe: false,
      depthWrite: false,
    });

    // Grappling hook projectile & 14-segment catenary rope line
    this.hookHeadMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), this.mats.iron);
    this.hookHeadMesh.visible = false;
    this.scene.add(this.hookHeadMesh);

    const ropePts: THREE.Vector3[] = [];
    for (let i = 0; i <= HOOK_ROPE_SEGS; i++) ropePts.push(new THREE.Vector3());
    this.hookRopeGeo = new THREE.BufferGeometry().setFromPoints(ropePts);
    this.hookRopeLine = new THREE.Line(
      this.hookRopeGeo,
      new THREE.LineBasicMaterial({ color: 0xd9b984 }),
    );
    this.hookRopeLine.frustumCulled = false;
    this.hookRopeLine.visible = false;
    this.scene.add(this.hookRopeLine);

    // Reef Shark
    this.sharkMesh = buildSharkMesh(1.0);
    this.scene.add(this.sharkMesh);

    // Multiplayer client
    this.mpClient = new MultiplayerClient({
      onInit: (payload) => this.handleMpInit(payload),
      onPlayerJoined: (player, count) => this.handleMpPlayerJoined(player, count),
      onPlayerMoved: (player) => this.handleMpPlayerMoved(player),
      onPlayerLeft: (id, count) => this.handleMpPlayerLeft(id, count),
      onBlockPlaced: (b) => this.placeBlockDirect(b.gx, b.gy, b.gz, b.type, b.rot, false),
      onBlockRemoved: (key) => this.removeBlockByKey(key, false),
      onChat: (msg) => this.cb.onChatMessage(msg),
      onRoomUpdated: (cfg) => {
        if (this.mpRoomInfo) {
          this.mpRoomInfo = { ...this.mpRoomInfo, ...cfg };
          this.pushHudNow();
        }
      },
      onError: (err) => this.showToast(err),
      onDisconnect: () => {
        if (this.mpRoomInfo) {
          this.mpRoomInfo = { ...this.mpRoomInfo, connected: false };
          this.pushHudNow();
        }
      },
    });

    // Stage the scenic Title Screen showcase raft & surrounding islands
    this.setupTitleShowcase();
    this.bindEvents();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.lastTime = performance.now();
    this.tick();
  }

  private setupTitleShowcase() {
    this.clearRaftBlocks();
    this.clearDebris();
    this.raftPos.set(0, 0, 0);
    this.raftYaw = 0;

    // Build an iconic sunlit showcase raft for the live animated Title Screen
    for (let gx = -1; gx <= 2; gx++) {
      for (let gz = -1; gz <= 2; gz++) {
        this.placeBlockDirect(gx, 0, gz, 'foundation', 0, false);
      }
    }
    this.placeBlockDirect(0, 0, -1, 'wall', 0, false);
    this.placeBlockDirect(1, 0, -1, 'window_wall', 0, false);
    this.placeBlockDirect(2, 0, -1, 'door_wall', 0, false);
    this.placeBlockDirect(1, 0, 0, 'campfire', 0, false);
    this.placeBlockDirect(-1, 0, 0, 'crop_plot', 0, false);
    this.placeBlockDirect(2, 0, 1, 'purifier', 0, false);
    this.placeBlockDirect(0, 0, 2, 'wheel', 0, false);
    this.placeBlockDirect(1, 0, 1, 'sail', 0, false);
    this.placeBlockDirect(-1, 0, 2, 'chest', 0, false);
    this.placeBlockDirect(2, 0, 2, 'cannon', 2, false);

    this.worldStreamer.setSeed(this.seed);
    this.worldStreamer.update(0, 0, 180);
    for (let i = 0; i < 16; i++) this.spawnDebris(true);
  }

  // ==================== PUBLIC MODE START / LIFECYCLE ====================

  public startNewGame(mode: GameMode, opts?: { seed?: number; playerName?: string; roomId?: string; joinToken?: string }) {
    this.audio.unlock();
    this.mpClient.disconnect();
    this.clearRemoteAvatars();
    this.mpRoomInfo = null;
    this.mode = mode;
    this.screen = 'playing';
    this.paused = false;
    this.modalOpen = false;
    this.seed = opts?.seed ?? Math.floor(100000 + Math.random() * 899999);
    if (opts?.playerName) this.playerName = opts.playerName;

    this.resetCoreWorldState();

    if (mode === 'tdm') {
      this.setupTDMArena();
    } else {
      this.clearTDMArena();
      this.worldStreamer.setSeed(this.seed);
      this.buildStarterRaft(mode === 'sandbox');
      this.worldStreamer.update(0, 0, this.settings.renderDistance);
      for (let i = 0; i < 24; i++) this.spawnDebris(true);

      if (mode === 'sandbox') {
        this.populateSandboxInventory();
        this.showToast('Sandbox Mode active: Unlimited resources, flight (double Space), and World Director.');
      } else {
        this.populateSurvivalInventory();
        this.showToast('Survive the sea! Cast your Hook (Left Click) to snag floating planks & barrels.');
      }

      if (mode === 'multiplayer' && opts?.roomId) {
        this.mpClient.connect(opts.roomId, this.playerName, opts.joinToken);
        this.showToast('Connecting to OCEANCRAFT multiplayer ocean...');
      }
    }

    this.refreshViewmodel();
    this.pushHudNow();
  }

  public async loadSavedGame(): Promise<boolean> {
    this.audio.unlock();
    const save = await loadWorldState('survival');
    if (!save) return false;

    this.mpClient.disconnect();
    this.clearRemoteAvatars();
    this.mpRoomInfo = null;
    this.clearTDMArena();
    this.mode = save.mode === 'sandbox' ? 'sandbox' : 'survival';
    this.screen = 'playing';
    this.paused = false;
    this.modalOpen = false;
    this.seed = save.seed;
    this.day = save.day;
    this.timeOfDay = save.timeOfDay;
    this.weather = save.weather;
    this.playerName = save.playerName || 'Mariner';

    this.resetCoreWorldState();
    this.worldStreamer.setSeed(this.seed, save.discoveredPoiIds || []);
    this.raftPos.set(save.raftPos.x, 0, save.raftPos.z);
    this.raftYaw = save.raftPos.yaw || 0;
    this.playerPos.set(save.playerPos.x, save.playerPos.y, save.playerPos.z);
    this.playerYaw = save.playerPos.yaw || 0;
    this.hp = save.stats.hp;
    this.hunger = save.stats.hunger;
    this.thirst = save.stats.thirst;
    this.coins = save.stats.coins;
    this.hotbar = save.hotbar.slice(0, 9);
    while (this.hotbar.length < 9) this.hotbar.push(null);
    this.inventory = save.inventory.slice(0, 24);
    while (this.inventory.length < 24) this.inventory.push(null);
    this.defeatedBossIds = new Set(save.defeatedBossIds || []);
    this.discoveredBossIds = new Set(save.discoveredBossIds || []);
    this.quests = save.quests?.length ? save.quests : createInitialQuests();

    this.clearRaftBlocks();
    for (const b of save.blocks) {
      this.placeBlockDirect(b.gx, b.gy, b.gz, b.type, b.rot, false);
      const placed = this.blocks.get(b.key);
      if (placed) {
        placed.hp = b.hp;
        placed.meta = b.meta;
      }
    }

    this.clearCrew();
    for (const cm of save.crew || []) {
      this.addCrewActor(cm);
    }

    this.worldStreamer.update(this.playerPos.x, this.playerPos.z, this.settings.renderDistance);
    for (let i = 0; i < 22; i++) this.spawnDebris(true);
    this.refreshViewmodel();
    this.showToast(`Loaded Day ${this.day} voyage!`);
    this.pushHudNow();
    return true;
  }

  public async saveCurrentGame(): Promise<boolean> {
    if (this.mode === 'tdm') return false;
    const data: SaveGameData = {
      version: 1,
      savedAt: Date.now(),
      mode: this.mode,
      seed: this.seed,
      day: this.day,
      timeOfDay: this.timeOfDay,
      weather: this.weather,
      playerName: this.playerName,
      playerPos: { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z, yaw: this.playerYaw },
      raftPos: { x: this.raftPos.x, z: this.raftPos.z, yaw: this.raftYaw },
      stats: { hp: this.hp, hunger: this.hunger, thirst: this.thirst, coins: this.coins },
      hotbar: this.hotbar,
      inventory: this.inventory,
      blocks: Array.from(this.blocks.values()),
      crew: this.crewActors.map((c) => c.data),
      defeatedBossIds: Array.from(this.defeatedBossIds),
      discoveredBossIds: Array.from(this.discoveredBossIds),
      discoveredPoiIds: this.worldStreamer.getDiscoveredIds(),
      quests: this.quests,
    };
    const ok = await saveWorldState(this.mode === 'sandbox' ? 'sandbox' : 'survival', data);
    if (ok) this.showToast('Voyage saved to local harbor!');
    return ok;
  }

  public returnToMenu() {
    this.mpClient.disconnect();
    this.clearRemoteAvatars();
    this.mpRoomInfo = null;
    this.clearTDMArena();
    this.clearBoss();
    this.clearPirateRaid();
    this.clearCrew();
    this.screen = 'menu';
    this.paused = false;
    this.modalOpen = false;
    this.exitPointerLock();
    this.setupTitleShowcase();
    this.pushHudNow();
  }

  private resetCoreWorldState() {
    this.clearRaftBlocks();
    this.clearDebris();
    this.clearProjectiles();
    this.clearBoss();
    this.clearPirateRaid();
    this.clearCrew();

    this.raftPos.set(0, 0, 0);
    this.raftYaw = 0;
    this.raftSpeed = 0;
    this.sailOpen = false;
    this.anchorDropped = false;
    this.steering = false;
    this.raftHeaveY = 0;
    this.raftHeaveVel = 0;
    this.raftPitch = 0;
    this.raftPitchVel = 0;
    this.raftRoll = 0;
    this.raftRollVel = 0;
    this.sailOpen = false;
    this.steering = false;

    this.playerPos.set(1.2, 2.2, 1.2);
    this.playerVel.set(0, 0, 0);
    this.playerYaw = 0;
    this.playerPitch = -0.1;
    this.flying = false;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.slideTimer = 0;
    this.wasInWater = false;
    this.hp = 100;
    this.maxHp = 100;
    this.hunger = 100;
    this.thirst = 100;
    this.stamina = 100;
    this.oxygen = 100;
    this.coins = 50;
    this.day = 1;
    this.timeOfDay = 0.42;
    this.weather = 'clear';
    this.hotbarIndex = 0;
    this.hotbar = new Array(9).fill(null);
    this.inventory = new Array(24).fill(null);
    this.quests = createInitialQuests();
    this.undoStack = [];
    this.redoStack = [];
    this.sharkHp = 90;
    this.sharkState = 'circle';
    this.sharkTimer = 18;
    this.pirateRaidTimer = 135;
    this.discoveredBossIds = new Set<number>();
    this.defeatedBossIds = new Set<number>();
    this.trackedBossId = null;
  }

  private buildStarterRaft(expandedSandbox: boolean) {
    // Classic 2x2 wooden starting raft (or 3x3 with stations in Sandbox)
    const maxC = expandedSandbox ? 2 : 1;
    for (let gx = 0; gx <= maxC; gx++) {
      for (let gz = 0; gz <= maxC; gz++) {
        this.placeBlockDirect(gx, 0, gz, 'foundation', 0, false);
      }
    }
    if (expandedSandbox) {
      this.placeBlockDirect(1, 0, 0, 'sail', 0, false);
      this.placeBlockDirect(1, 0, 2, 'wheel', 0, false);
      this.placeBlockDirect(0, 0, 1, 'campfire', 0, false);
      this.placeBlockDirect(2, 0, 1, 'purifier', 0, false);
    }
  }

  private populateSurvivalInventory() {
    this.hotbar[0] = { itemId: 'hook', count: 1, durability: 100 };
    this.hotbar[1] = { itemId: 'hammer', count: 1, durability: 100 };
    this.hotbar[2] = { itemId: 'wooden_spear', count: 1, durability: 100 };
    this.hotbar[3] = { itemId: 'axe', count: 1, durability: 100 };
    this.hotbar[4] = { itemId: 'fishing_rod', count: 1, durability: 100 };
    this.hotbar[5] = { itemId: 'cup_water', count: 2 };
    this.hotbar[6] = { itemId: 'cooked_fish', count: 2 };
    this.hotbar[7] = { itemId: 'flintlock', count: 1, ammo: 6, durability: 100 };
    this.addItem('wood', 10);
    this.addItem('plastic', 8);
    this.addItem('leaf', 8);
    this.addItem('rope', 4);
    this.addItem('bullet', 18);
  }

  private populateSandboxInventory() {
    this.hotbar[0] = { itemId: 'hammer', count: 1, durability: 100 };
    this.hotbar[1] = { itemId: 'hook_iron', count: 1, durability: 100 };
    this.hotbar[2] = { itemId: 'axe', count: 1, durability: 100 };
    this.hotbar[3] = { itemId: 'leviathan_trident', count: 1, durability: 100 };
    this.hotbar[4] = { itemId: 'musket', count: 1, ammo: 5, durability: 100 };
    this.hotbar[5] = { itemId: 'blunderbuss', count: 1, ammo: 4, durability: 100 };
    this.hotbar[6] = { itemId: 'cutlass', count: 1, durability: 100 };
    this.hotbar[7] = { itemId: 'cup_water', count: 8 };
    this.hotbar[8] = { itemId: 'medkit', count: 10 };
    this.addItem('fishing_rod', 1);
    for (const id of ['wood', 'plastic', 'leaf', 'rope', 'scrap', 'stone', 'metal', 'bullet', 'arrow', 'boss_essence']) {
      this.addItem(id, 99);
    }
  }

  // ==================== INVENTORY & CRAFTING ====================

  public getItemCount(itemId: string): number {
    if (this.mode === 'sandbox') return 999;
    let total = 0;
    for (const s of this.hotbar) if (s?.itemId === itemId) total += s.count;
    for (const s of this.inventory) if (s?.itemId === itemId) total += s.count;
    return total;
  }

  public addItem(itemId: string, amount: number): boolean {
    const def = ITEMS[itemId];
    if (!def || amount <= 0) return false;
    let rem = amount;

    // Stack onto existing slots first
    const allSlots = [this.hotbar, this.inventory];
    if (def.maxStack > 1) {
      for (const arr of allSlots) {
        for (const s of arr) {
          if (s && s.itemId === itemId && s.count < def.maxStack) {
            const add = Math.min(rem, def.maxStack - s.count);
            s.count += add;
            rem -= add;
            if (rem <= 0) return true;
          }
        }
      }
    }

    // Put in empty slots (prefer hotbar for tools/weapons, inventory for resources)
    const order = def.category === 'tool' || def.category === 'weapon' ? [this.hotbar, this.inventory] : [this.inventory, this.hotbar];
    for (const arr of order) {
      for (let i = 0; i < arr.length; i++) {
        if (!arr[i]) {
          const put = Math.min(rem, def.maxStack);
          arr[i] = {
            itemId,
            count: put,
            durability: def.category === 'tool' || def.category === 'weapon' ? 100 : undefined,
            ammo: def.magSize,
          };
          rem -= put;
          if (rem <= 0) return true;
        }
      }
    }
    return rem < amount;
  }

  public consumeItems(cost: Record<string, number>): boolean {
    if (this.mode === 'sandbox') return true;
    for (const [id, needed] of Object.entries(cost)) {
      if (this.getItemCount(id) < needed) return false;
    }
    for (const [id, needed] of Object.entries(cost)) {
      let rem = needed;
      for (const arr of [this.inventory, this.hotbar]) {
        for (let i = 0; i < arr.length; i++) {
          const s = arr[i];
          if (s && s.itemId === id) {
            const take = Math.min(rem, s.count);
            s.count -= take;
            rem -= take;
            if (s.count <= 0) arr[i] = null;
            if (rem <= 0) break;
          }
        }
        if (rem <= 0) break;
      }
    }
    return true;
  }

  public craftRecipe(recipeId: string): boolean {
    const rec = CRAFTING_RECIPES.find((r) => r.id === recipeId);
    if (!rec) return false;
    if (rec.requiresBench && this.mode !== 'sandbox') {
      let nearBench = false;
      for (const b of this.blocks.values()) {
        if (b.type === 'crafting_table') {
          const bx = this.raftPos.x + b.gx * RAFT_TILE_SIZE;
          const bz = this.raftPos.z + b.gz * RAFT_TILE_SIZE;
          if (Math.hypot(this.playerPos.x - bx, this.playerPos.z - bz) <= 7.5) {
            nearBench = true;
            break;
          }
        }
      }
      if (!nearBench) {
        this.audio.playNpcWarning();
        this.showToast(`Stand near a Crafting Bench on your raft to craft ${rec.name}`);
        return false;
      }
    }
    if (!this.consumeItems(rec.cost)) {
      this.audio.playNpcWarning();
      this.showToast('Not enough resources to craft ' + rec.name);
      return false;
    }
    this.addItem(rec.outputId, rec.outputCount);
    this.audio.playCraft();
    this.showToast(`Crafted ${rec.name}`);
    this.refreshViewmodel();
    this.pushHudNow();
    return true;
  }

  public equipSlotToHotbar(invIdx: number, targetHotbarIdx: number) {
    const tmp = this.hotbar[targetHotbarIdx];
    this.hotbar[targetHotbarIdx] = this.inventory[invIdx];
    this.inventory[invIdx] = tmp;
    this.refreshViewmodel();
    this.pushHudNow();
  }

  public useConsumableAt(source: 'hotbar' | 'inventory', idx: number) {
    const arr = source === 'hotbar' ? this.hotbar : this.inventory;
    const slot = arr[idx];
    if (!slot) return;
    const def = ITEMS[slot.itemId];
    if (!def || def.category !== 'consumable') return;
    const needsHunger = Boolean(def.hungerRestore && this.hunger < 99.5);
    const needsThirst = Boolean(def.thirstRestore && this.thirst < 99.5);
    const needsHealth = Boolean(def.healthRestore && this.hp < this.maxHp - 0.5);
    if (this.mode !== 'sandbox' && !needsHunger && !needsThirst && !needsHealth) {
      this.audio.playNpcWarning();
      this.showToast(`Already at full stats — saved ${def.name}`);
      return;
    }
    if (def.hungerRestore) this.hunger = Math.min(100, this.hunger + def.hungerRestore);
    if (def.thirstRestore) this.thirst = Math.min(100, this.thirst + def.thirstRestore);
    if (def.healthRestore) this.hp = Math.min(this.maxHp, this.hp + def.healthRestore);
    if (this.mode !== 'sandbox') {
      slot.count -= 1;
      if (slot.count <= 0) arr[idx] = null;
    }
    this.audio.playEatDrink();
    this.advanceQuest('q_sustain', 1);
    this.showToast(`Consumed ${def.name}`);
    this.refreshViewmodel();
    this.pushHudNow();
  }

  public selectHotbarSlot(index: number) {
    if (index < 0 || index > 8) return;
    if (this.hotbarIndex !== index) {
      this.audio.playUiClick();
    }
    this.hotbarIndex = index;
    this.refreshViewmodel();
    this.pushHudNow();
  }

  public selectBuildPiece(type: BuildPieceType) {
    this.selectedBuildPiece = type;
    this.audio.playUiClick();
    // Automatically switch to Build Hammer if present on hotbar
    const hammerIdx = this.hotbar.findIndex((s) => s?.itemId === 'hammer');
    if (hammerIdx >= 0) this.hotbarIndex = hammerIdx;
    this.rebuildGhostMesh();
    this.refreshViewmodel();
    this.pushHudNow();
  }

  public rotateBuildPiece() {
    this.buildRotation = (this.buildRotation + 1) % 4;
    this.audio.playUiClick();
    this.pushHudNow();
  }

  // ==================== RAFT BUILDING ====================

  private placeBlockDirect(
    gx: number,
    gy: number,
    gz: number,
    type: BuildPieceType,
    rot: number,
    syncToServer: boolean,
  ): RaftBlock | null {
    const key = `${gx},${gy},${gz},${type}`;
    if (this.blocks.has(key)) return null;
    const maxHp = type === 'armor_wall' ? 300 : type === 'watchtower' ? 180 : 100;
    const block: RaftBlock = {
      key,
      gx,
      gy,
      gz,
      type,
      rot,
      hp: maxHp,
      maxHp,
      meta:
        type === 'purifier'
          ? { waterCharge: 1 }
          : type === 'crop_plot'
            ? { cropGrowth: 1 }
            : type === 'cannon' || type === 'trophy_pedestal'
              ? { cooldownUntil: 0 }
              : undefined,
    };
    const mesh = buildRaftBlockMesh(type, this.mats);
    mesh.position.set(gx * RAFT_TILE_SIZE, gy * RAFT_STORY_HEIGHT, gz * RAFT_TILE_SIZE);
    mesh.rotation.y = rot * (Math.PI / 2);
    this.raftGroup.add(mesh);
    this.blocks.set(key, block);
    this.blockMeshes.set(key, mesh);

    if (syncToServer && this.mpClient.isConnected()) {
      this.mpClient.sendPlaceBlock(gx, gy, gz, type, rot);
    }
    return block;
  }

  private removeBlockByKey(key: string, syncToServer: boolean, refundMaterials = false): RaftBlock | null {
    const block = this.blocks.get(key);
    if (!block) return null;
    // Prevent removing the very last foundation or a foundation supporting structures above it
    if (block.type === 'foundation') {
      let foundCount = 0;
      for (const b of this.blocks.values()) {
        if (b.type === 'foundation') foundCount++;
        if (b.key !== key && b.gx === block.gx && b.gz === block.gz) {
          this.showToast('Clear walls and stations on this tile before removing the foundation!');
          return null;
        }
      }
      if (foundCount <= 1) {
        this.showToast('Cannot remove your final raft foundation!');
        return null;
      }
    }
    // Prevent floating upper-story roofs when demolishing their only supporting wall/stairs
    const isSupportWall =
      block.type === 'wall' ||
      block.type === 'armor_wall' ||
      block.type === 'window_wall' ||
      block.type === 'door_wall' ||
      block.type === 'stairs';
    if (isSupportWall) {
      const roofAbove = this.blocks.get(`${block.gx},${block.gy + 1},${block.gz},roof`);
      if (roofAbove) {
        let otherSupport = false;
        for (const b of this.blocks.values()) {
          if (b.key === key) continue;
          const sameTileSupport =
            b.gx === block.gx &&
            b.gy === block.gy &&
            b.gz === block.gz &&
            (b.type === 'wall' ||
              b.type === 'armor_wall' ||
              b.type === 'window_wall' ||
              b.type === 'door_wall' ||
              b.type === 'stairs');
          const adjRoof =
            b.type === 'roof' &&
            b.gy === block.gy + 1 &&
            Math.abs(b.gx - block.gx) + Math.abs(b.gz - block.gz) === 1;
          if (sameTileSupport || adjRoof) {
            otherSupport = true;
            break;
          }
        }
        if (!otherSupport) {
          this.audio.playNpcWarning();
          this.showToast('Remove the unsupported upper roof before demolishing this wall!');
          return null;
        }
      }
    }
    const mesh = this.blockMeshes.get(key);
    if (mesh) {
      this.raftGroup.remove(mesh);
      this.blockMeshes.delete(key);
    }
    this.blocks.delete(key);
    if (refundMaterials && this.mode !== 'sandbox') {
      const def = BUILD_PIECE_MAP[block.type];
      if (def) {
        for (const [itemId, qty] of Object.entries(def.cost)) {
          const back = Math.max(1, Math.floor(qty * 0.5));
          this.addItem(itemId, back);
        }
      }
    }
    if (syncToServer && this.mpClient.isConnected()) {
      this.mpClient.sendRemoveBlock(key);
    }
    return block;
  }

  public undoBuild() {
    if (this.mode !== 'sandbox') return;
    const last = this.undoStack.pop();
    if (!last) return;
    if (last.action === 'place') {
      this.removeBlockByKey(last.block.key, true);
      this.redoStack.push(last);
      this.showToast('Undid placement');
    } else {
      this.placeBlockDirect(last.block.gx, last.block.gy, last.block.gz, last.block.type, last.block.rot, true);
      this.redoStack.push(last);
      this.showToast('Restored removed piece');
    }
    this.pushHudNow();
  }

  public redoBuild() {
    if (this.mode !== 'sandbox') return;
    const item = this.redoStack.pop();
    if (!item) return;
    if (item.action === 'place') {
      this.placeBlockDirect(item.block.gx, item.block.gy, item.block.gz, item.block.type, item.block.rot, true);
      this.undoStack.push(item);
    } else {
      this.removeBlockByKey(item.block.key, true);
      this.undoStack.push(item);
    }
    this.pushHudNow();
  }

  private clearRaftBlocks() {
    for (const m of this.blockMeshes.values()) this.raftGroup.remove(m);
    this.blockMeshes.clear();
    this.blocks.clear();
  }

  private rebuildGhostMesh() {
    if (this.ghostMesh) {
      this.raftGroup.remove(this.ghostMesh);
      this.ghostMesh = null;
    }
    const g = buildRaftBlockMesh(this.selectedBuildPiece, this.mats);
    g.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.material = this.ghostMat;
        o.castShadow = false;
        o.receiveShadow = false;
      }
    });
    g.visible = false;
    this.raftGroup.add(g);
    this.ghostMesh = g;
  }

  private updateBuildGhost() {
    const held = this.hotbar[this.hotbarIndex];
    const inBuild = this.screen === 'playing' && held?.itemId === 'hammer' && this.mode !== 'tdm';
    if (!inBuild) {
      if (this.ghostMesh) this.ghostMesh.visible = false;
      this.ghostTarget = null;
      return;
    }
    if (!this.ghostMesh) this.rebuildGhostMesh();
    if (!this.ghostMesh) return;

    // Project camera ray ~4.2m forward into raft local coordinates
    this.camera.getWorldDirection(_forward);
    _vec3A.copy(this.camera.position).addScaledVector(_forward, 4.4);
    this.raftGroup.worldToLocal(_vec3A);

    const gx = Math.round(_vec3A.x / RAFT_TILE_SIZE);
    const gz = Math.round(_vec3A.z / RAFT_TILE_SIZE);
    let gy = Math.max(0, Math.min(4, Math.floor((_vec3A.y + 0.3) / RAFT_STORY_HEIGHT)));
    if (this.selectedBuildPiece === 'foundation') gy = 0;

    const key = `${gx},${gy},${gz},${this.selectedBuildPiece}`;
    let valid = !this.blocks.has(key);

    if (this.selectedBuildPiece === 'foundation') {
      // Must be adjacent to an existing foundation
      const adj =
        this.blocks.has(`${gx + 1},0,${gz},foundation`) ||
        this.blocks.has(`${gx - 1},0,${gz},foundation`) ||
        this.blocks.has(`${gx},0,${gz + 1},foundation`) ||
        this.blocks.has(`${gx},0,${gz - 1},foundation`);
      valid = valid && adj;
    } else if (gy === 0) {
      // Stations, walls, and stairs on deck level MUST sit on a foundation
      valid = valid && this.blocks.has(`${gx},0,${gz},foundation`);
    } else {
      // Upper-story pieces MUST have real structural support underneath (no floating blocks in thin air!)
      const hasWallBelow =
        this.blocks.has(`${gx},${gy - 1},${gz},wall`) ||
        this.blocks.has(`${gx},${gy - 1},${gz},armor_wall`) ||
        this.blocks.has(`${gx},${gy - 1},${gz},window_wall`) ||
        this.blocks.has(`${gx},${gy - 1},${gz},door_wall`) ||
        this.blocks.has(`${gx},${gy - 1},${gz},stairs`);
      const hasAdjRoof =
        this.blocks.has(`${gx + 1},${gy},${gz},roof`) ||
        this.blocks.has(`${gx - 1},${gy},${gz},roof`) ||
        this.blocks.has(`${gx},${gy},${gz + 1},roof`) ||
        this.blocks.has(`${gx},${gy},${gz - 1},roof`);
      const hasFloorHere = this.blocks.has(`${gx},${gy},${gz},roof`);

      if (this.selectedBuildPiece === 'roof') {
        valid = valid && (hasWallBelow || hasAdjRoof);
      } else {
        valid = valid && hasFloorHere;
      }
    }

    const pieceDef = BUILD_PIECE_MAP[this.selectedBuildPiece];
    const canAfford = this.mode === 'sandbox' || Object.entries(pieceDef.cost).every(([id, n]) => this.getItemCount(id) >= n);
    valid = valid && canAfford;

    this.ghostMat.color.setHex(valid ? 0x38d9a9 : 0xe05252);
    this.ghostMesh.position.set(gx * RAFT_TILE_SIZE, gy * RAFT_STORY_HEIGHT + 0.02, gz * RAFT_TILE_SIZE);
    this.ghostMesh.rotation.y = this.buildRotation * (Math.PI / 2);
    this.ghostMesh.visible = true;
    this.ghostTarget = { gx, gy, gz, valid };
  }

  // ==================== CREW NPC SYSTEM ====================

  private clearCrew() {
    for (const c of this.crewActors) {
      this.raftGroup.remove(c.mesh);
      this.scene.remove(c.workLine);
      c.workLineGeo.dispose();
      c.badgeTex.dispose();
      (c.badgeSprite.material as THREE.SpriteMaterial).dispose();
    }
    this.crewActors = [];
  }

  private getFoundationBlocks(): RaftBlock[] {
    const out: RaftBlock[] = [];
    for (const b of this.blocks.values()) {
      if (b.type === 'foundation') out.push(b);
    }
    return out;
  }

  private clampLocalPointToRaft(lx: number, lz: number): { x: number; z: number; tile: RaftBlock | null } {
    const foundations = this.getFoundationBlocks();
    if (foundations.length === 0) return { x: 0, z: 0, tile: null };

    const gx = Math.round(lx / RAFT_TILE_SIZE);
    const gz = Math.round(lz / RAFT_TILE_SIZE);
    const exact = this.blocks.get(`${gx},0,${gz},foundation`);
    if (exact) {
      const cx = exact.gx * RAFT_TILE_SIZE;
      const cz = exact.gz * RAFT_TILE_SIZE;
      const margin = RAFT_TILE_SIZE * 0.44;
      return {
        x: THREE.MathUtils.clamp(lx, cx - margin, cx + margin),
        z: THREE.MathUtils.clamp(lz, cz - margin, cz + margin),
        tile: exact,
      };
    }

    // Clamp onto the nearest existing foundation tile so crew NEVER walk off into thin air!
    let best = foundations[0];
    let bestD = Infinity;
    for (const f of foundations) {
      const fx = f.gx * RAFT_TILE_SIZE;
      const fz = f.gz * RAFT_TILE_SIZE;
      const d = (fx - lx) * (fx - lx) + (fz - lz) * (fz - lz);
      if (d < bestD) {
        bestD = d;
        best = f;
      }
    }
    const cx = best.gx * RAFT_TILE_SIZE;
    const cz = best.gz * RAFT_TILE_SIZE;
    const margin = RAFT_TILE_SIZE * 0.4;
    return {
      x: THREE.MathUtils.clamp(lx, cx - margin, cx + margin),
      z: THREE.MathUtils.clamp(lz, cz - margin, cz + margin),
      tile: best,
    };
  }

  private attachCrewTool(actor: CrewActor) {
    const armR = actor.mesh.getObjectByName('arm_r');
    if (!armR) return;
    if (actor.toolMesh) {
      armR.remove(actor.toolMesh);
      actor.toolMesh = null;
    }
    const tool = buildCrewToolMesh(actor.data.job, this.mats);
    armR.add(tool);
    actor.toolMesh = tool;
  }

  private drawCrewBadge(actor: CrewActor, statusText: string, progress01: number) {
    const pct = Math.round(THREE.MathUtils.clamp(progress01, 0, 1) * 20);
    const key = `${actor.data.name}|${actor.data.job}|${statusText}|${pct}`;
    if (key === actor.lastBadgeKey) return;
    actor.lastBadgeKey = key;

    const canvas = actor.badgeCanvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Rounded dark-nautical pill card
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = 'rgba(7, 24, 39, 0.86)';
    ctx.strokeStyle = 'rgba(218, 168, 86, 0.85)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(6, 6, w - 12, h - 12, 16);
    ctx.fill();
    ctx.stroke();

    // Name & Job header
    const jobLabel = CREW_JOB_LABELS[actor.data.job].label;
    ctx.fillStyle = '#f8f0dc';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${actor.data.name} · ${jobLabel}`, w / 2, 38);

    // Live work status line
    ctx.fillStyle = '#72efdd';
    ctx.font = '600 20px system-ui, sans-serif';
    ctx.fillText(statusText.slice(0, 28), w / 2, 68);

    // Live golden work progress bar
    const barX = 28;
    const barY = 82;
    const barW = w - 56;
    const barH = 11;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(barX, barY, barW, barH);
    ctx.fillStyle = '#f4c063';
    ctx.fillRect(barX, barY, barW * (pct / 20), barH);

    actor.badgeTex.needsUpdate = true;
  }

  private findPerimeterTiles(): Array<{ tile: RaftBlock; outX: number; outZ: number }> {
    const foundations = this.getFoundationBlocks();
    const edges: Array<{ tile: RaftBlock; outX: number; outZ: number }> = [];
    const dirs: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const f of foundations) {
      for (const [dx, dz] of dirs) {
        if (!this.blocks.has(`${f.gx + dx},0,${f.gz + dz},foundation`)) {
          edges.push({ tile: f, outX: dx, outZ: dz });
        }
      }
    }
    return edges;
  }

  private assignCrewWorkTarget(actor: CrewActor) {
    const foundations = this.getFoundationBlocks();
    if (foundations.length === 0) return;

    const job = actor.data.job;
    const allBlocks = Array.from(this.blocks.values());

    // Helper: pick stand spot slightly offset from a station block on a valid foundation
    const standNearBlock = (b: RaftBlock) => {
      const bx = b.gx * RAFT_TILE_SIZE;
      const bz = b.gz * RAFT_TILE_SIZE;
      const clamped = this.clampLocalPointToRaft(bx + 0.68, bz + 0.68);
      actor.targetX = clamped.x;
      actor.targetZ = clamped.z;
      actor.faceYaw = Math.atan2(bx - clamped.x, bz - clamped.z);
    };

    if (job === 'cook') {
      const fire = allBlocks.find((b) => b.type === 'campfire');
      if (fire) {
        standNearBlock(fire);
        return;
      }
    } else if (job === 'farmer') {
      const plot = allBlocks.find((b) => b.type === 'crop_plot');
      if (plot) {
        standNearBlock(plot);
        return;
      }
    } else if (job === 'engineer') {
      const st =
        allBlocks.find((b) => b.type === 'crafting_table') ||
        allBlocks.find((b) => b.type === 'purifier') ||
        allBlocks.find((b) => b.type === 'sail');
      if (st) {
        standNearBlock(st);
        return;
      }
    } else if (job === 'navigator') {
      const helm = allBlocks.find((b) => b.type === 'wheel') || allBlocks.find((b) => b.type === 'sail');
      if (helm) {
        standNearBlock(helm);
        actor.faceYaw = Math.PI; // Look forward over bow
        return;
      }
      // Stand at bow-most tile looking ahead
      let bow = foundations[0];
      for (const f of foundations) if (f.gz < bow.gz) bow = f;
      actor.targetX = bow.gx * RAFT_TILE_SIZE;
      actor.targetZ = bow.gz * RAFT_TILE_SIZE - 0.65;
      actor.faceYaw = Math.PI;
      return;
    } else if (job === 'builder') {
      const damaged = allBlocks.find((b) => b.hp < b.maxHp);
      if (damaged) {
        standNearBlock(damaged);
        return;
      }
    } else if (job === 'fisher') {
      const edges = this.findPerimeterTiles();
      if (edges.length > 0) {
        const pick = edges[Math.floor(Math.random() * edges.length)];
        actor.targetX = pick.tile.gx * RAFT_TILE_SIZE + pick.outX * (RAFT_TILE_SIZE * 0.34);
        actor.targetZ = pick.tile.gz * RAFT_TILE_SIZE + pick.outZ * (RAFT_TILE_SIZE * 0.34);
        actor.faceYaw = Math.atan2(pick.outX, pick.outZ);
        return;
      }
    } else if (job === 'collector') {
      // Find nearest floating debris in the sea and move to the closest raft edge facing it!
      let nearestDebris: FloatingDebris | null = null;
      let bestDist = 34;
      for (const d of this.debrisList) {
        if (d.hooked) continue;
        const dist = Math.hypot(d.x - this.raftPos.x, d.z - this.raftPos.z);
        if (dist < bestDist) {
          bestDist = dist;
          nearestDebris = d;
        }
      }
      const edges = this.findPerimeterTiles();
      if (nearestDebris && edges.length > 0) {
        _vec3A.set(nearestDebris.x, this.raftPos.y, nearestDebris.z);
        this.raftGroup.worldToLocal(_vec3A);
        let bestEdge = edges[0];
        let edgeDist = Infinity;
        for (const e of edges) {
          const ex = e.tile.gx * RAFT_TILE_SIZE + e.outX * 0.8;
          const ez = e.tile.gz * RAFT_TILE_SIZE + e.outZ * 0.8;
          const dd = Math.hypot(ex - _vec3A.x, ez - _vec3A.z);
          if (dd < edgeDist) {
            edgeDist = dd;
            bestEdge = e;
          }
        }
        actor.targetX = bestEdge.tile.gx * RAFT_TILE_SIZE + bestEdge.outX * (RAFT_TILE_SIZE * 0.34);
        actor.targetZ = bestEdge.tile.gz * RAFT_TILE_SIZE + bestEdge.outZ * (RAFT_TILE_SIZE * 0.34);
        actor.faceYaw = Math.atan2(_vec3A.x - actor.targetX, _vec3A.z - actor.targetZ);
        return;
      } else if (edges.length > 0) {
        const pick = edges[Math.floor(Math.random() * edges.length)];
        actor.targetX = pick.tile.gx * RAFT_TILE_SIZE + pick.outX * (RAFT_TILE_SIZE * 0.34);
        actor.targetZ = pick.tile.gz * RAFT_TILE_SIZE + pick.outZ * (RAFT_TILE_SIZE * 0.34);
        actor.faceYaw = Math.atan2(pick.outX, pick.outZ);
        return;
      }
    } else if (job === 'medic') {
      _vec3A.copy(this.playerPos);
      this.raftGroup.worldToLocal(_vec3A);
      const clamped = this.clampLocalPointToRaft(_vec3A.x + 0.85, _vec3A.z + 0.85);
      actor.targetX = clamped.x;
      actor.targetZ = clamped.z;
      actor.faceYaw = Math.atan2(_vec3A.x - clamped.x, _vec3A.z - clamped.z);
      return;
    }

    // Fallback: patrol a valid foundation tile
    const tile = foundations[Math.floor(Math.random() * foundations.length)];
    actor.targetX = tile.gx * RAFT_TILE_SIZE + (Math.random() - 0.5) * 0.9;
    actor.targetZ = tile.gz * RAFT_TILE_SIZE + (Math.random() - 0.5) * 0.9;
    actor.faceYaw = null;
  }

  private addCrewActor(member: CrewMember) {
    const foundations = this.getFoundationBlocks();
    // Always spawn solidly on an existing raft foundation tile (spread across tiles so crew don't overlap or float in mid-air!)
    const spawnTile =
      foundations.length > 0
        ? foundations[this.crewActors.length % foundations.length]
        : { gx: 0, gz: 0 };
    const spread = ((this.crewActors.length % 4) - 1.5) * 0.32;
    const spawnX = spawnTile.gx * RAFT_TILE_SIZE + spread;
    const spawnZ = spawnTile.gz * RAFT_TILE_SIZE + ((this.crewActors.length % 2) * 0.5 - 0.25);

    member.localX = spawnX / RAFT_TILE_SIZE;
    member.localZ = spawnZ / RAFT_TILE_SIZE;
    if (member.workTimer > 3 || member.workTimer <= 0) member.workTimer = 2.2;

    const mesh = buildHumanoidMesh({
      skinColor: member.skinColor,
      outfitColor: member.outfitColor,
      hatColor: member.hatColor,
      hairColor: member.hairColor,
    });
    // Seat boots flush on top of 0.24m foundation deck
    mesh.position.set(spawnX, 0.24, spawnZ);

    // Overhead status badge sprite so players can see each crew member's live work progress
    const badgeCanvas = document.createElement('canvas');
    badgeCanvas.width = 360;
    badgeCanvas.height = 108;
    const badgeTex = new THREE.CanvasTexture(badgeCanvas);
    badgeTex.colorSpace = THREE.SRGBColorSpace;
    const badgeMat = new THREE.SpriteMaterial({ map: badgeTex, transparent: true, depthTest: false });
    const badgeSprite = new THREE.Sprite(badgeMat);
    badgeSprite.position.set(0, 2.48, 0);
    badgeSprite.scale.set(1.75, 0.52, 1);
    mesh.add(badgeSprite);

    this.raftGroup.add(mesh);

    // Visible fishing/grappling work line (for Fisher & Collector jobs)
    const linePts: THREE.Vector3[] = [];
    for (let i = 0; i <= 8; i++) linePts.push(new THREE.Vector3());
    const workLineGeo = new THREE.BufferGeometry().setFromPoints(linePts);
    const workLine = new THREE.Line(
      workLineGeo,
      new THREE.LineBasicMaterial({ color: 0xe6cfa8 }),
    );
    workLine.frustumCulled = false;
    workLine.visible = false;
    this.scene.add(workLine);

    const actor: CrewActor = {
      data: member,
      mesh,
      targetX: spawnX,
      targetZ: spawnZ,
      faceYaw: null,
      working: false,
      workAnimTime: 0,
      workDuration: 4.8,
      toolMesh: null,
      workLine,
      workLineGeo,
      workLineTarget: new THREE.Vector3(),
      showWorkLine: false,
      snaggedDebris: null,
      badgeSprite,
      badgeCanvas,
      badgeTex,
      lastBadgeKey: '',
    };

    this.attachCrewTool(actor);
    this.assignCrewWorkTarget(actor);
    this.drawCrewBadge(actor, `Starting ${CREW_JOB_LABELS[member.job].label}...`, 0.15);
    this.crewActors.push(actor);
  }

  public recruitRescueCrew(): boolean {
    if (this.crewActors.length >= 10) {
      this.showToast('Crew roster is full (10/10).');
      return false;
    }
    const cost = 75 + this.crewActors.length * 25;
    if (this.coins < cost) {
      this.showToast(`Need ${cost} Coins to hire a new sailor (all crew hires require payment).`);
      return false;
    }
    this.coins -= cost;
    const member = generateCrewCandidate(Date.now() + this.crewActors.length * 91, `${Date.now()}`);
    this.addCrewActor(member);
    this.advanceQuest('q_crew', 1);
    this.audio.playCrewReaction();
    this.showToast(`Hired ${member.name} (${CREW_JOB_LABELS[member.job].label}) for ${cost} Coins!`);
    this.pushHudNow();
    return true;
  }

  public setCrewJob(crewId: string, job: CrewJob) {
    const actor = this.crewActors.find((c) => c.data.id === crewId);
    if (!actor) return;
    if (actor.snaggedDebris) {
      actor.snaggedDebris.hooked = false;
      actor.snaggedDebris = null;
    }
    actor.data.job = job;
    // Automatically put them into active work/defend mode so assigning a job ALWAYS starts work immediately
    actor.data.command = job === 'guard' || job === 'hunter' ? 'defend' : 'work';
    actor.data.workTimer = 2.0;
    actor.workDuration = job === 'guard' || job === 'hunter' ? 2.2 : 4.8;
    actor.working = false;
    actor.showWorkLine = false;
    actor.workLine.visible = false;
    actor.data.lastAction = `Starting ${CREW_JOB_LABELS[job].label} shift...`;

    this.attachCrewTool(actor);
    this.assignCrewWorkTarget(actor);
    this.drawCrewBadge(actor, `Working: ${CREW_JOB_LABELS[job].label}`, 0.25);
    this.audio.playCrewReaction();
    this.showToast(`${actor.data.name} equipped tools and started working as ${CREW_JOB_LABELS[job].label}!`);
    this.pushHudNow();
  }

  public setCrewCommand(crewId: string, command: CrewCommand) {
    const actor = this.crewActors.find((c) => c.data.id === crewId);
    if (!actor) return;
    actor.data.command = command;
    if (command === 'work' || command === 'defend') {
      actor.data.workTimer = Math.min(actor.data.workTimer, 2.0);
      this.assignCrewWorkTarget(actor);
    }
    this.pushHudNow();
  }

  public dismissCrew(crewId: string) {
    const idx = this.crewActors.findIndex((c) => c.data.id === crewId);
    if (idx < 0) return;
    const c = this.crewActors[idx];
    if (c.snaggedDebris) c.snaggedDebris.hooked = false;
    this.raftGroup.remove(c.mesh);
    this.scene.remove(c.workLine);
    c.workLineGeo.dispose();
    c.badgeTex.dispose();
    (c.badgeSprite.material as THREE.SpriteMaterial).dispose();
    this.crewActors.splice(idx, 1);
    this.pushHudNow();
  }

  private updateCrewAI(dt: number) {
    if (this.crewActors.length === 0 || this.mode === 'tdm') return;
    const foundations = this.getFoundationBlocks();
    if (foundations.length === 0) return;

    const handWorld = new THREE.Vector3();

    for (const actor of this.crewActors) {
      const { data, mesh } = actor;
      actor.workAnimTime += dt;

      // 1. Update movement target based on command
      if (data.command === 'follow') {
        _vec3A.copy(this.playerPos);
        this.raftGroup.worldToLocal(_vec3A);
        const clamped = this.clampLocalPointToRaft(_vec3A.x, _vec3A.z);
        actor.targetX = clamped.x;
        actor.targetZ = clamped.z;
        actor.faceYaw = null;
      }

      // 2. Smoothly walk to assigned workstation (clamped strictly to valid raft deck tiles!)
      const dx = actor.targetX - mesh.position.x;
      const dz = actor.targetZ - mesh.position.z;
      const dist = Math.hypot(dx, dz);

      const ll = mesh.getObjectByName('leg_l');
      const lr = mesh.getObjectByName('leg_r');
      const al = mesh.getObjectByName('arm_l');
      const ar = mesh.getObjectByName('arm_r');

      if (dist > 0.28 && data.command !== 'stay') {
        actor.working = false;
        const step = Math.min(dist, 2.8 * dt);
        const nextX = mesh.position.x + (dx / dist) * step;
        const nextZ = mesh.position.z + (dz / dist) * step;
        const safe = this.clampLocalPointToRaft(nextX, nextZ);
        mesh.position.x = safe.x;
        mesh.position.z = safe.z;
        mesh.rotation.y = Math.atan2(dx, dz);

        // Walking stride animation
        const swing = Math.sin(this.elapsed * 9 + actor.workAnimTime) * 0.52;
        if (ll) ll.rotation.x = swing;
        if (lr) lr.rotation.x = -swing;
        if (al) al.rotation.x = -swing * 0.7;
        if (ar) ar.rotation.x = swing * 0.5 - 0.35;
      } else {
        // Arrived at workstation — perform visible job animation!
        actor.working = true;
        if (ll) ll.rotation.x = THREE.MathUtils.damp(ll.rotation.x, 0, 10, dt);
        if (lr) lr.rotation.x = THREE.MathUtils.damp(lr.rotation.x, 0, 10, dt);
        if (actor.faceYaw !== null) {
          mesh.rotation.y = THREE.MathUtils.damp(mesh.rotation.y, actor.faceYaw, 8, dt);
        }

        // Distinct per-job working arm motions
        const t = actor.workAnimTime;
        if (data.job === 'builder' || data.job === 'engineer') {
          if (ar) ar.rotation.x = -1.15 + Math.sin(t * 9.5) * 0.72;
          if (al) al.rotation.x = -0.45 + Math.cos(t * 4.5) * 0.18;
        } else if (data.job === 'fisher') {
          if (ar) ar.rotation.x = -0.95 + Math.sin(t * 2.8) * 0.16;
          if (al) al.rotation.x = -0.75 + Math.sin(t * 2.8) * 0.1;
        } else if (data.job === 'collector') {
          if (ar) ar.rotation.x = -1.05 + Math.sin(t * 6.5) * 0.35;
          if (al) al.rotation.x = -0.95 - Math.sin(t * 6.5) * 0.35;
        } else if (data.job === 'cook') {
          if (ar) ar.rotation.x = -0.95 + Math.sin(t * 5.2) * 0.28;
          if (al) al.rotation.x = -0.55;
        } else if (data.job === 'farmer') {
          if (ar) ar.rotation.x = -0.85 + Math.sin(t * 4.2) * 0.32;
          if (al) al.rotation.x = -0.4 + Math.cos(t * 4.2) * 0.2;
        } else if (data.job === 'navigator') {
          if (ar) ar.rotation.x = -1.45;
          if (al) al.rotation.x = -0.3;
        } else if (data.job === 'medic') {
          if (ar) ar.rotation.x = -1.0 + Math.sin(t * 4) * 0.22;
          if (al) al.rotation.x = -0.85 + Math.cos(t * 4) * 0.22;
        } else {
          // Guard / Hunter alert stance
          if (ar) ar.rotation.x = -1.05 + Math.sin(t * 3.5) * 0.14;
          if (al) al.rotation.x = -0.45;
        }
      }

      // Always keep boots firmly planted on raft deck planks (never floating!)
      const finalSafe = this.clampLocalPointToRaft(mesh.position.x, mesh.position.z);
      mesh.position.set(finalSafe.x, 0.24, finalSafe.z);
      data.localX = mesh.position.x / RAFT_TILE_SIZE;
      data.localZ = mesh.position.z / RAFT_TILE_SIZE;

      // 3. Visual cast line for Fisher & active debris reeling for Collector
      mesh.getWorldPosition(handWorld);
      handWorld.y += 1.32;
      actor.showWorkLine = false;

      if (data.command !== 'follow' && data.command !== 'stay') {
        if (data.job === 'fisher' && actor.working) {
          const castDist = 5.5;
          const castX = handWorld.x + Math.sin(mesh.rotation.y + this.raftYaw) * castDist;
          const castZ = handWorld.z + Math.cos(mesh.rotation.y + this.raftYaw) * castDist;
          const wy = sampleWaveHeight(castX, castZ, this.elapsed, this.stormFactor);
          actor.workLineTarget.set(castX, wy, castZ);
          actor.showWorkLine = true;
        } else if (data.job === 'collector' && actor.working) {
          // Physically latch onto and reel real floating debris across the water!
          if (!actor.snaggedDebris || !this.debrisList.includes(actor.snaggedDebris)) {
            actor.snaggedDebris = null;
            let best: FloatingDebris | null = null;
            let bestD = 32;
            for (const d of this.debrisList) {
              if (d.hooked) continue;
              const dd = Math.hypot(d.x - handWorld.x, d.z - handWorld.z);
              if (dd < bestD) {
                bestD = dd;
                best = d;
              }
            }
            if (best) {
              best.hooked = true;
              actor.snaggedDebris = best;
              data.lastAction = `Reeling ${best.kind}...`;
            }
          }

          if (actor.snaggedDebris) {
            const d = actor.snaggedDebris;
            const toX = handWorld.x - d.x;
            const toZ = handWorld.z - d.z;
            const distD = Math.hypot(toX, toZ) || 1;
            const pull = (8.5 / d.mass) * dt;
            d.x += (toX / distD) * Math.min(distD, pull);
            d.z += (toZ / distD) * Math.min(distD, pull);

            const wy = sampleWaveHeight(d.x, d.z, this.elapsed, this.stormFactor);
            actor.workLineTarget.set(d.x, wy + 0.15, d.z);
            actor.showWorkLine = true;

            // Turn crew member to face the debris being reeled
            _vec3A.set(d.x, this.raftPos.y, d.z);
            this.raftGroup.worldToLocal(_vec3A);
            actor.faceYaw = Math.atan2(_vec3A.x - mesh.position.x, _vec3A.z - mesh.position.z);

            if (distD < 2.2) {
              const kindName = d.kind;
              this.collectDebris(d);
              actor.snaggedDebris = null;
              data.lastAction = `Reeled in ${kindName}!`;
              data.workTimer = 3.5;
              this.spawnBurst(actor.workLineTarget, 0xc8f0ff, 6);
              this.assignCrewWorkTarget(actor);
            }
          }
        }
      }

      if (actor.showWorkLine) {
        actor.workLine.visible = true;
        const pts = actor.workLineGeo.attributes.position as THREE.BufferAttribute;
        for (let s = 0; s <= 8; s++) {
          const u = s / 8;
          const x = THREE.MathUtils.lerp(handWorld.x, actor.workLineTarget.x, u);
          const z = THREE.MathUtils.lerp(handWorld.z, actor.workLineTarget.z, u);
          const sag = Math.sin(u * Math.PI) * (data.job === 'fisher' ? 0.55 : 0.35);
          const y = THREE.MathUtils.lerp(handWorld.y, actor.workLineTarget.y, u) - sag;
          pts.setXYZ(s, x, y, z);
        }
        pts.needsUpdate = true;
      } else {
        actor.workLine.visible = false;
      }

      // 4. Active Job Work Cycle Execution (runs reliably for every assigned job!)
      if (data.command !== 'stay') {
        data.workTimer -= dt;
      }

      const workProg = 1 - THREE.MathUtils.clamp(data.workTimer / Math.max(1, actor.workDuration), 0, 1);
      this.drawCrewBadge(actor, data.lastAction, workProg);

      if (data.workTimer <= 0 && data.command !== 'stay') {
        const isCombatJob = data.job === 'guard' || data.job === 'hunter';
        actor.workDuration = isCombatJob ? 2.1 : 4.6 + Math.random() * 1.4;
        data.workTimer = actor.workDuration;

        if (data.job === 'fisher') {
          this.addItem('raw_fish', 1);
          data.lastAction = 'Caught +1 Raw Fish';
          this.spawnBurst(actor.showWorkLine ? actor.workLineTarget : handWorld, 0x90e0ef, 7);
          this.audio.playSplash();
        } else if (data.job === 'collector') {
          if (!actor.snaggedDebris) {
            const loot = ['wood', 'plastic', 'leaf'][Math.floor(Math.random() * 3)];
            this.addItem(loot, 2);
            data.lastAction = `Salvaged +2 ${ITEMS[loot].name.split(' ')[0]}`;
            this.spawnBurst(handWorld, 0xffe08a, 6);
            this.assignCrewWorkTarget(actor);
          }
        } else if (data.job === 'builder') {
          let repaired = 0;
          for (const b of this.blocks.values()) {
            if (b.hp < b.maxHp) {
              b.hp = Math.min(b.maxHp, b.hp + 45);
              repaired++;
            }
          }
          if (repaired > 0) {
            data.lastAction = `Repaired ${repaired} tiles`;
            this.audio.playRepair();
          } else {
            const bonus = Math.random() < 0.65 ? 'wood' : 'rope';
            this.addItem(bonus, 1);
            data.lastAction = `Reinforced hull (+1 ${ITEMS[bonus].name.split(' ')[0]})`;
          }
          this.spawnBurst(handWorld, 0xf4c063, 7);
          this.assignCrewWorkTarget(actor);
        } else if (data.job === 'cook') {
          if (this.consumeItems({ raw_fish: 1 })) {
            this.addItem('cooked_fish', 1);
            data.lastAction = 'Grilled +1 Reef Fish';
            this.spawnBurst(handWorld, 0xff8c24, 8);
          } else {
            // Even without raw fish, actively boils seawater / prepares fresh rations!
            this.addItem('cup_water', 1);
            data.lastAction = 'Boiled +1 Pure Water';
            this.spawnBurst(handWorld, 0x72efdd, 6);
          }
        } else if (data.job === 'farmer') {
          this.addItem('coconut', 1);
          this.addItem('leaf', 1);
          data.lastAction = 'Harvested Coconut & Leaf';
          this.spawnBurst(handWorld, 0x80ed99, 7);
        } else if (data.job === 'engineer') {
          const item = Math.random() < 0.7 ? 'scrap' : 'rope';
          this.addItem(item, 1);
          data.lastAction = `Crafted +1 ${ITEMS[item].name.split(' ')[0]}`;
          this.spawnBurst(handWorld, 0xffd166, 7);
        } else if (data.job === 'medic') {
          this.hp = Math.min(this.maxHp, this.hp + 14);
          this.stamina = Math.min(100, this.stamina + 20);
          data.lastAction = 'Healed crew (+14 HP)';
          this.spawnBurst(handWorld, 0x52b788, 9);
        } else if (data.job === 'navigator') {
          const nextBoss = BOSS_REGISTRY.find((b) => !this.discoveredBossIds.has(b.id));
          this.coins += 8;
          if (nextBoss) {
            this.discoveredBossIds.add(nextBoss.id);
            data.lastAction = `Charted ${nextBoss.name.slice(0, 14)} (+8g)`;
          } else {
            data.lastAction = 'Charted trade route (+8g)';
          }
          this.spawnBurst(handWorld, 0x64c4e8, 6);
        } else if (isCombatJob) {
          // Actively engage pirates, bosses, pirate ships, or sharks!
          if (this.pirates.length > 0) {
            const target = this.pirates[0];
            const dir = target.pos.clone().add(new THREE.Vector3(0, 1.1, 0)).sub(handWorld).normalize();
            this.spawnProjectile(handWorld, dir, 44, 26, 'player', data.name, 'Crew Harpoon');
            data.lastAction = 'Firing at pirate!';
          } else if (this.activeBoss) {
            const dir = this.activeBoss.pos.clone().add(new THREE.Vector3(0, 2.0, 0)).sub(handWorld).normalize();
            this.spawnProjectile(handWorld, dir, 46, 30, 'player', data.name, 'Crew Harpoon');
            data.lastAction = `Shooting ${this.activeBoss.def.name.slice(0, 12)}`;
          } else if (this.pirateShipActive && this.pirateShipPos.distanceTo(handWorld) < 58) {
            const dir = this.pirateShipPos.clone().add(new THREE.Vector3(0, 2.2, 0)).sub(handWorld).normalize();
            this.spawnProjectile(handWorld, dir, 46, 28, 'player', data.name, 'Crew Bolt');
            data.lastAction = 'Shelling pirate ship!';
          } else if (this.sharkMesh.visible && this.sharkPos.distanceTo(handWorld) < 22) {
            const dir = this.sharkPos.clone().sub(handWorld).normalize();
            this.spawnProjectile(handWorld, dir, 42, 24, 'player', data.name, 'Shark Spear');
            data.lastAction = 'Spearing reef shark!';
          } else {
            data.lastAction = 'Guarding raft deck';
            this.assignCrewWorkTarget(actor);
          }
        }
        this.drawCrewBadge(actor, data.lastAction, 1);
      }
    }
  }

  // ==================== BROBLOX 500-BOSS SYSTEM ====================

  public spawnBossById(bossId: number, nearPlayer = true) {
    const def = getBossById(bossId);
    if (!def) return;
    // Close summon-cancel loophole in Survival: cannot despawn an active boss mid-fight by summoning another
    if (this.activeBoss && !this.activeBoss.dying && this.mode === 'survival') {
      const activeDist = Math.hypot(
        this.activeBoss.pos.x - this.playerPos.x,
        this.activeBoss.pos.z - this.playerPos.z,
      );
      if (activeDist < 130) {
        this.audio.playNpcWarning();
        this.showToast(`Already fighting ${this.activeBoss.def.name}! Defeat it or sail away (>140m) to disengage.`);
        return;
      }
    }
    // Uncharted non-featured bosses in Survival require either sailing to them (Track) or spending 1 Boss Core
    if (nearPlayer && this.mode === 'survival' && !this.discoveredBossIds.has(def.id) && !def.blueprint.featured) {
      if (!this.consumeItems({ boss_essence: 1 })) {
        this.audio.playNpcWarning();
        this.showToast('Uncharted boss! Track & sail to its waters for free, or spend 1 Boss Core to summon it here.');
        return;
      }
    }
    this.clearBoss();
    this.discoveredBossIds.add(def.id);
    this.trackedBossId = def.id;

    const maxAniso = this.isSoftwareGl ? 1 : Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const lowMem = this.isSoftwareGl || this.settings.graphicsPreset === 'low';
    const rig = buildBrobloxBossRig(def, maxAniso, lowMem);
    const mesh = rig.root;

    const spawnDist = nearPlayer ? 32 : 0;
    const rawBx = nearPlayer ? this.playerPos.x + Math.sin(this.playerYaw) * -spawnDist : def.worldX;
    const rawBz = nearPlayer ? this.playerPos.z + Math.cos(this.playerYaw) * -spawnDist : def.worldZ;
    // Guarantee the boss and its 3D arena ALWAYS rise in deep open water, never inside an island
    const openWater = this.worldStreamer.findOpenWaterPosition(rawBx, rawBz, 44);
    const bx = openWater.x;
    const bz = openWater.z;
    mesh.position.set(bx, 0, bz);
    this.scene.add(mesh);

    // Build thematic 3D open-ocean Boss Arena around the open-water encounter zone
    const arenaCenter = new THREE.Vector3(bx, 0, bz);
    const arena = buildBossArena3D(def, arenaCenter);
    this.scene.add(arena.group);

    this.activeBoss = {
      def,
      mesh,
      rig,
      arena,
      animState: {
        action: 'intro',
        actionTimer: 1.85,
        actionDuration: 1.85,
        phase: 1,
        enraged: false,
        speedRatio: 0,
        hitFlash: 0,
      },
      hp: def.maxHp,
      maxHp: def.maxHp,
      pos: new THREE.Vector3(bx, 0, bz),
      yaw: Math.atan2(this.playerPos.x - bx, this.playerPos.z - bz),
      phase: 1,
      attackTimer: 2.2,
      abilityIndex: 0,
      telegraphText: `${def.name} rises in ${def.blueprint.arenaName}!`,
      telegraphTimer: 2.0,
      chargeVel: new THREE.Vector3(),
      chargeTimer: 0,
      shockwaveHitDone: false,
      dying: false,
      deathTimer: 0,
    };

    const ap = def.blueprint.audioProfile;
    this.audio.playBossCue(ap.basePitch, ap.timbre, 'intro');
    this.audio.setCombatIntensity(0.85);
    this.screenShake = Math.max(this.screenShake, 0.24);
    this.showToast(`BOSS AWAKENED: ${def.name} (${def.rank} · Lv.${def.level}) — ${def.blueprint.arenaName}`);
    this.pushHudNow();
  }

  public trackBossOnCompass(bossId: number) {
    const def = getBossById(bossId);
    if (!def) return;
    this.trackedBossId = bossId;
    const known = this.discoveredBossIds.has(bossId) || def.blueprint.featured;
    this.showToast(
      known
        ? `Tracking ${def.name} (${def.rank} · Lv.${def.level}) on your Map & Compass`
        : `Charted coordinates for Uncharted ${def.categoryLabel} Boss (Lv.${def.level}) on your Map & Compass`,
    );
    this.pushHudNow();
  }

  private clearBoss() {
    if (this.activeBoss) {
      this.scene.remove(this.activeBoss.mesh);
      this.scene.remove(this.activeBoss.arena.group);
      this.activeBoss.rig.dispose();
      this.activeBoss.arena.dispose();
      this.activeBoss = null;
      this.audio.setCombatIntensity(0);
    }
  }

  private getSignatureWeaponItemId(boss: BossDefinition): string | null {
    if (boss.id === 1) return 'leviathan_trident';
    if (boss.id === 2) return 'pirate_king_cutlass';
    if (boss.id === 3) return 'guardian_halberd';
    if (boss.id === 4) return 'worldbreaker_hammer';
    if (boss.id === 5) return 'void_scythe';
    const wt = boss.blueprint.rewardWeaponType;
    if (wt === 'trident') return 'leviathan_trident';
    if (wt === 'cutlass' || wt === 'dual_cutlass') return 'pirate_king_cutlass';
    if (wt === 'halberd' || wt === 'rune_staff') return 'guardian_halberd';
    if (wt === 'warhammer' || wt === 'battleaxe') return 'worldbreaker_hammer';
    if (wt === 'scythe' || wt === 'void_blade' || wt === 'greatsword') return 'void_scythe';
    return 'leviathan_trident';
  }

  private damageBoss(amount: number, weaponId: string) {
    if (!this.activeBoss || this.activeBoss.dying) return;
    const b = this.activeBoss;
    let mult = 1;
    if (
      (b.def.weakness === 'spear' && (weaponId.includes('spear') || weaponId === 'guardian_halberd')) ||
      (b.def.weakness === 'firearm' && (weaponId === 'flintlock' || weaponId === 'musket' || weaponId === 'blunderbuss')) ||
      (b.def.weakness === 'blade' && (weaponId.includes('cutlass') || weaponId === 'void_scythe')) ||
      (b.def.weakness === 'harpoon' && weaponId === 'leviathan_trident') ||
      (b.def.weakness === 'explosive' && weaponId === 'worldbreaker_hammer')
    ) {
      mult = 1.45;
    }

    // Blocking bosses deflect 60% damage
    const blockMult = b.animState.action === 'block' ? 0.4 : 1.0;
    const dealt = Math.max(4, Math.round((amount * mult - b.def.defense * 0.22) * blockMult));
    b.hp = Math.max(0, b.hp - dealt);
    b.animState.hitFlash = 1.0;
    if (b.animState.action === 'idle' || b.animState.action === 'walk' || b.animState.action === 'run') {
      b.animState.action = 'damage';
      b.animState.actionDuration = 0.24;
      b.animState.actionTimer = 0.24;
    }

    this.audio.playBossHit();
    this.hitstopTimer = 0.032;
    this.screenShake = Math.max(this.screenShake, 0.14);
    this.spawnBurst(b.pos.clone().add(new THREE.Vector3(0, 2.4 * b.def.scale, 0)), 0xffbe0b, 12);

    // Multi-phase transitions (Phase 1 Awakening -> Phase 2 Enraged -> Phase 3 Ultimate)
    const hpRatio = b.hp / b.maxHp;
    const newPhase = b.def.phases >= 3 && hpRatio < 0.35 ? 3 : b.def.phases >= 2 && hpRatio < 0.68 ? 2 : 1;
    if (newPhase > b.phase && b.hp > 0) {
      b.phase = newPhase;
      b.animState.phase = newPhase;
      b.animState.enraged = newPhase >= 2;
      b.animState.action = 'phase_transition';
      b.animState.actionDuration = 1.35;
      b.animState.actionTimer = 1.35;
      b.arena.hazardActive = true;
      b.arena.hazardProgress = 0;
      b.arena.hazardMaxRadius = 22;
      b.shockwaveHitDone = false;
      const phaseTitle = newPhase === 2 ? 'ENRAGED' : 'ULTIMATE FORM';
      b.telegraphText = `${b.def.name} enters Phase ${newPhase}: ${phaseTitle}!`;
      b.telegraphTimer = 2.4;
      const ap = b.def.blueprint.audioProfile;
      this.audio.playBossCue(ap.basePitch, ap.timbre, 'enrage');
      this.screenShake = Math.max(this.screenShake, 0.35);
      this.spawnBurst(b.pos.clone().add(new THREE.Vector3(0, 2.5, 0)), new THREE.Color(b.def.accentColor).getHex(), 26);
      this.showToast(`${b.def.name} entered Phase ${b.phase} (${phaseTitle})!`);
    }

    if (b.hp <= 0 && !b.dying) {
      b.dying = true;
      b.deathTimer = 1.65;
      b.animState.action = 'death';
      b.animState.actionDuration = 1.65;
      b.animState.actionTimer = 1.65;
      b.telegraphText = `${b.def.name} has been vanquished!`;
      b.telegraphTimer = 2.0;
      const ap = b.def.blueprint.audioProfile;
      this.audio.playBossCue(ap.basePitch, ap.timbre, 'death');
      this.spawnBurst(b.pos.clone().add(new THREE.Vector3(0, 2.5, 0)), 0x48cae4, 34);
    }
    this.pushHudNow();
  }

  private completeBossDefeat(b: ActiveBossEntity) {
    const firstKill = !this.defeatedBossIds.has(b.def.id);
    this.defeatedBossIds.add(b.def.id);
    // Prevent infinite full-gold re-farming: first victory awards 100%, rematches award 35% bounty
    const earnedCoins = firstKill ? b.def.rewardCoins : Math.max(15, Math.round(b.def.rewardCoins * 0.35));
    this.coins += earnedCoins;
    this.addItem('boss_essence', Math.max(1, Math.ceil(b.def.tier / 2)));
    if (firstKill) this.addItem('boss_trophy', 1);
    this.addItem('metal', firstKill ? 3 : 1);

    // Award usable signature weapon on first kill (or guaranteed for the 5 featured bosses)
    const sigItemId = this.getSignatureWeaponItemId(b.def);
    let weaponNotice = '';
    if (sigItemId && (firstKill || b.def.blueprint.featured) && this.getItemCount(sigItemId) === 0) {
      this.addItem(sigItemId, 1);
      weaponNotice = ` & ${ITEMS[sigItemId]?.name || b.def.rewardWeaponName}!`;
    }

    this.advanceQuest('q_boss', 1);
    this.audio.playBossRewardDrop();
    this.audio.playVictoryFanfare();
    this.showToast(
      `VICTORY! Defeated ${b.def.name}! +${earnedCoins}g, ${b.def.rewardMaterial}${weaponNotice}`,
    );
    this.clearBoss();
    this.pushHudNow();
  }

  private updateBoss(dt: number) {
    // Discover distant bosses during ocean expeditions (sighting at 120m, awaken combat at 54m)
    if (!this.activeBoss && this.mode !== 'tdm') {
      for (let i = 0; i < BOSS_REGISTRY.length; i++) {
        const def = BOSS_REGISTRY[i];
        if (!def || this.defeatedBossIds.has(def.id)) continue;
        const d = Math.hypot(def.worldX - this.playerPos.x, def.worldZ - this.playerPos.z);
        if (d < 120 && !this.discoveredBossIds.has(def.id)) {
          this.discoveredBossIds.add(def.id);
          this.trackedBossId = def.id;
          this.showToast(`Expedition Discovery! ${def.name} (Lv.${def.level}) spotted in deep water (${Math.round(d)}m away)`);
          this.pushHudNow();
        }
        if (d < 54) {
          this.spawnBossById(def.id, false);
          break;
        }
      }
      if (!this.activeBoss) return;
    }
    if (this.activeBoss && !this.activeBoss.dying) {
      const fleeDist = Math.hypot(
        this.activeBoss.pos.x - this.playerPos.x,
        this.activeBoss.pos.z - this.playerPos.z,
      );
      if (fleeDist > 155) {
        this.showToast(`Disengaged from ${this.activeBoss.def.name}.`);
        this.clearBoss();
        this.pushHudNow();
        return;
      }
    }

    const b = this.activeBoss;
    if (!b) return;

    // Update arena animations & shockwave ring
    updateBossArena3D(b.arena, dt, this.elapsed, b.pos);

    // Hit flash & telegraph timers
    if (b.animState.hitFlash > 0) b.animState.hitFlash = Math.max(0, b.animState.hitFlash - dt * 3.5);
    if (b.telegraphTimer > 0) {
      b.telegraphTimer -= dt;
      if (b.telegraphTimer <= 0) b.telegraphText = null;
    }

    // Handle dramatic death collapse before granting rewards and cleaning up arena
    if (b.dying) {
      b.deathTimer -= dt;
      b.animState.actionTimer = Math.max(0, b.deathTimer);
      animateBrobloxBoss(b.rig, b.animState, dt, this.elapsed);
      if (b.deathTimer <= 0) {
        this.completeBossDefeat(b);
      }
      return;
    }

    // Action animation timer countdown
    if (b.animState.actionTimer > 0) {
      b.animState.actionTimer -= dt;
      if (b.animState.actionTimer <= 0) {
        b.animState.action = 'idle';
        b.animState.actionDuration = 0;
      }
    }

    // Shockwave expanding hazard check (jump or sail back to dodge!)
    if (b.arena.hazardActive && !b.shockwaveHitDone && b.arena.hazardProgress > 0.35 && b.arena.hazardProgress < 0.85) {
      const ringR = b.arena.hazardProgress * b.arena.hazardMaxRadius;
      const pDist = Math.hypot(this.playerPos.x - b.pos.x, this.playerPos.z - b.pos.z);
      const playerLow = this.playerPos.y < b.pos.y + 3.2;
      if (Math.abs(pDist - ringR) < 2.6 && playerLow) {
        b.shockwaveHitDone = true;
        this.damagePlayer(Math.round(b.def.damage * 1.15), `${b.def.name} Shockwave`);
        this.screenShake = Math.max(this.screenShake, 0.25);
      }
    }

    const dx = this.playerPos.x - b.pos.x;
    const dz = this.playerPos.z - b.pos.z;
    const dist = Math.max(0.01, Math.hypot(dx, dz));
    const targetYaw = Math.atan2(dx, dz);
    // Smooth shortest-angle yaw turn
    const deltaYaw = Math.atan2(Math.sin(targetYaw - b.yaw), Math.cos(targetYaw - b.yaw));
    b.yaw += deltaYaw * Math.min(1, dt * 5.2);

    const speedMult = 1 + (b.phase - 1) * 0.28;
    const lockedInAnim = b.animState.action === 'intro' || b.animState.action === 'phase_transition';
    let movingSpeedRatio = 0;

    if (!lockedInAnim) {
      if (b.chargeTimer > 0) {
        b.chargeTimer -= dt;
        b.pos.x += b.chargeVel.x * dt;
        b.pos.z += b.chargeVel.z * dt;
        movingSpeedRatio = 1.25;
        if (dist < 4.5 * b.def.scale) {
          b.chargeTimer = 0;
          this.damagePlayer(Math.round(b.def.damage * 1.25), `${b.def.name} Charge`);
          this.screenShake = Math.max(this.screenShake, 0.28);
        }
      } else {
        const desiredDist = b.def.attackRange * 0.82;
        if (dist > desiredDist) {
          const step = b.def.speed * speedMult * dt;
          b.pos.x += (dx / dist) * step;
          b.pos.z += (dz / dist) * step;
          movingSpeedRatio = b.phase >= 2 ? 1.0 : 0.72;
        } else {
          // Tactical arena strafe around player/raft
          const strafeSign = b.phase % 2 === 0 ? -1 : 1;
          const perpX = (-dz / dist) * strafeSign;
          const perpZ = (dx / dist) * strafeSign;
          b.pos.x += perpX * b.def.speed * 0.58 * speedMult * dt;
          b.pos.z += perpZ * b.def.speed * 0.58 * speedMult * dt;
          movingSpeedRatio = 0.5;
        }
      }

      // Prevent boss from ever clipping inside island shorelines — steer smoothly along open water
      const hitIsland = this.worldStreamer.resolveBossIslandCollision(b.pos, 8 + b.def.scale * 3.5);
      if (hitIsland && b.chargeTimer > 0) {
        b.chargeTimer = 0;
      }

      // Keep boss within a sane tether of its arena so it never drifts away or gets stuck
      const arenaDx = b.pos.x - b.arena.center.x;
      const arenaDz = b.pos.z - b.arena.center.z;
      const arenaDist = Math.hypot(arenaDx, arenaDz);
      if (arenaDist > b.arena.radius * 1.35) {
        // Gently relocate arena in open water if player sailed far out to sea with the boss pursuing
        b.arena.center.lerp(b.pos, dt * 0.45);
        this.worldStreamer.resolveBossIslandCollision(b.arena.center, b.arena.radius + 8);
        b.arena.group.position.set(b.arena.center.x, 0, b.arena.center.z);
      }
    }

    const wy = sampleWaveHeight(b.pos.x, b.pos.z, this.elapsed, this.stormFactor);
    b.pos.y = wy - 0.1;
    b.mesh.position.copy(b.pos);
    b.mesh.rotation.y = b.yaw;

    b.animState.speedRatio = movingSpeedRatio;
    if (b.animState.action === 'idle' && movingSpeedRatio > 0.15) {
      b.animState.action = movingSpeedRatio > 0.85 ? 'run' : 'walk';
    }
    animateBrobloxBoss(b.rig, b.animState, dt, this.elapsed);

    // Modular Reactive Boss AI Ability Rotation
    if (!lockedInAnim && b.chargeTimer <= 0) {
      b.attackTimer -= dt;
      if (b.attackTimer <= 0 && dist < 62) {
        const specs = b.def.blueprint.abilitySpecs;
        const chosen = specs[b.abilityIndex % specs.length];
        b.abilityIndex++;
        b.attackTimer = Math.max(1.45, chosen.cooldown / speedMult);

        const ap = b.def.blueprint.audioProfile;
        const origin = b.pos.clone().add(new THREE.Vector3(0, 2.3 * b.def.scale, 0));
        const dirToPlayer = this.playerPos.clone().add(new THREE.Vector3(0, 1.0, 0)).sub(origin).normalize();

        if (chosen.kind === 'melee_slam' && dist < chosen.range + 4.5) {
          b.animState.action = 'attack_melee';
          b.animState.actionDuration = 0.95;
          b.animState.actionTimer = 0.95;
          b.telegraphText = `${b.def.name}: ${chosen.name}!`;
          b.telegraphTimer = 1.25;
          this.audio.playBossCue(ap.basePitch, ap.timbre, 'attack');
          this.damagePlayer(Math.round(b.def.damage * chosen.damageMult), `${b.def.name} (${chosen.name})`);
          this.screenShake = Math.max(this.screenShake, 0.22);
        } else if (chosen.kind === 'charge_dash' && dist < chosen.range + 16) {
          b.animState.action = 'attack_special';
          b.animState.actionDuration = 1.1;
          b.animState.actionTimer = 1.1;
          b.chargeTimer = 0.95;
          const spd = b.def.speed * 2.55 * speedMult;
          b.chargeVel.set((dx / dist) * spd, 0, (dz / dist) * spd);
          b.telegraphText = `INCOMING CHARGE: ${chosen.name}!`;
          b.telegraphTimer = 1.4;
          this.audio.playBossCue(ap.basePitch, ap.timbre, 'special');
        } else if (chosen.kind === 'aoe_shockwave') {
          b.animState.action = 'attack_special';
          b.animState.actionDuration = 1.2;
          b.animState.actionTimer = 1.2;
          b.arena.hazardActive = true;
          b.arena.hazardProgress = 0;
          b.arena.hazardMaxRadius = Math.max(20, chosen.range);
          b.shockwaveHitDone = false;
          b.telegraphText = `SHOCKWAVE: ${chosen.name} — Jump or Evade!`;
          b.telegraphTimer = 1.7;
          this.audio.playBossCue(ap.basePitch, ap.timbre, 'special');
          this.screenShake = Math.max(this.screenShake, 0.2);
        } else if (chosen.kind === 'shield_block') {
          b.animState.action = 'block';
          b.animState.actionDuration = 2.1;
          b.animState.actionTimer = 2.1;
          b.telegraphText = `${b.def.name} raised ${chosen.name} (60% Damage Reduced)`;
          b.telegraphTimer = 2.0;
          this.audio.playBossCue(ap.basePitch, ap.timbre, 'attack');
        } else {
          // projectile_volley or beam_sweep
          b.animState.action = 'attack_ranged';
          b.animState.actionDuration = 0.85;
          b.animState.actionTimer = 0.85;
          b.telegraphText = `${b.def.name}: ${chosen.name}!`;
          b.telegraphTimer = 1.3;
          const shots = chosen.kind === 'beam_sweep' ? 2 + b.phase : Math.min(4, b.phase + 1);
          for (let s = 0; s < shots; s++) {
            const spread = (s - (shots - 1) / 2) * (chosen.kind === 'beam_sweep' ? 0.14 : 0.18);
            const dVec = dirToPlayer.clone().applyAxisAngle(_up, spread);
            this.spawnProjectile(
              origin,
              dVec,
              25 + b.phase * 4.5,
              Math.round(b.def.damage * chosen.damageMult),
              'enemy',
              b.def.name,
              chosen.name,
              true,
            );
          }
          this.audio.playBossCue(ap.basePitch, ap.timbre, 'attack');
        }
      }
    }
  }

  // ==================== PIRATE SHIP RAIDS ====================

  public triggerPirateRaid() {
    if (this.mode === 'tdm') return;
    this.clearPirateRaid();
    this.pirateShipMesh = buildPirateShipMesh(this.mats);
    const angle = Math.random() * Math.PI * 2;
    this.pirateShipPos.set(
      this.raftPos.x + Math.cos(angle) * 62,
      0,
      this.raftPos.z + Math.sin(angle) * 62,
    );
    this.pirateShipMesh.position.copy(this.pirateShipPos);
    this.scene.add(this.pirateShipMesh);
    this.pirateShipHp = 260;
    this.pirateShipActive = true;
    this.pirateAlert = 'PIRATE WARSHIP APPROACHING! Defend your raft!';
    this.audio.playPirateHorn();
    this.audio.setCombatIntensity(0.75);
    this.showToast('Lookout: Pirate ship spotted off the beam! Prepare to repel boarders!');
    this.pushHudNow();
  }

  private clearPirateRaid() {
    if (this.pirateShipMesh) {
      this.scene.remove(this.pirateShipMesh);
      this.pirateShipMesh = null;
    }
    for (const p of this.pirates) this.scene.remove(p.mesh);
    this.pirates = [];
    this.pirateShipActive = false;
    this.pirateAlert = null;
    if (!this.activeBoss) this.audio.setCombatIntensity(0);
  }

  private spawnBoardingPirates() {
    const foundations = this.getFoundationBlocks();
    const count = 3;
    for (let i = 0; i < count; i++) {
      const mesh = buildHumanoidMesh({
        skinColor: '#d4a373',
        outfitColor: i === 0 ? '#780000' : '#2b2d42',
        hatColor: '#1a1820',
        isPirate: true,
      });
      // Spawn directly onto existing raft foundation tiles so pirates never appear floating in air
      const tile = foundations.length > 0 ? foundations[i % foundations.length] : { gx: 0, gz: 0 };
      const localPos = new THREE.Vector3(tile.gx * RAFT_TILE_SIZE, 0.24, tile.gz * RAFT_TILE_SIZE);
      this.raftGroup.localToWorld(localPos);
      mesh.position.copy(localPos);
      this.scene.add(mesh);
      this.pirates.push({
        id: `pir-${Date.now()}-${i}`,
        mesh,
        hp: i === 0 ? 85 : 55,
        maxHp: i === 0 ? 85 : 55,
        pos: localPos.clone(),
        knockVel: new THREE.Vector3(),
        localOffset: new THREE.Vector2((i - 1) * 2.0, 2.2),
        onRaft: true,
        attackCd: 1.5 + i * 0.4,
      });
    }
    this.audio.playPirateShout();
    this.pirateAlert = 'PIRATES BOARDED THE RAFT! Fight them off!';
  }

  private updatePirates(dt: number) {
    if (this.mode === 'tdm') return;
    if (!this.pirateShipActive && this.mode === 'survival') {
      this.pirateRaidTimer -= dt;
      if (this.pirateRaidTimer <= 0) {
        this.pirateRaidTimer = 180 + Math.random() * 90;
        this.triggerPirateRaid();
      }
      return;
    }

    if (this.pirateShipActive && this.pirateShipMesh) {
      const dx = this.raftPos.x - this.pirateShipPos.x;
      const dz = this.raftPos.z - this.pirateShipPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 19) {
        this.pirateShipPos.x += (dx / dist) * 5.2 * dt;
        this.pirateShipPos.z += (dz / dist) * 5.2 * dt;
        this.pirateShipMesh.rotation.y = Math.atan2(dx, dz);
      } else if (this.pirates.length === 0) {
        this.spawnBoardingPirates();
      }
      const wy = sampleWaveHeight(this.pirateShipPos.x, this.pirateShipPos.z, this.elapsed, this.stormFactor);
      this.pirateShipMesh.position.set(this.pirateShipPos.x, wy - 0.25, this.pirateShipPos.z);
    }

    for (let i = this.pirates.length - 1; i >= 0; i--) {
      const p = this.pirates[i];
      // Integrate knockback physics impulse
      p.pos.addScaledVector(p.knockVel, dt);
      p.knockVel.multiplyScalar(Math.max(0, 1 - 6.5 * dt));

      const dx = this.playerPos.x - p.pos.x;
      const dz = this.playerPos.z - p.pos.z;
      const dist = Math.hypot(dx, dz);
      const overRaft = this.isPointOverRaft(p.pos.x, p.pos.z);
      const terrainH = this.worldStreamer.getTerrainHeightAt(p.pos.x, p.pos.z);
      const moveSpeed = overRaft || terrainH > 0.2 ? 3.6 : 2.1;

      if (dist > 2.2) {
        p.pos.x += (dx / dist) * moveSpeed * dt;
        p.pos.z += (dz / dist) * moveSpeed * dt;
      }

      const wy = sampleWaveHeight(p.pos.x, p.pos.z, this.elapsed, this.stormFactor);
      // Ground pirates onto raft deck, island terrain, or realistically submerged swimming in water (NEVER floating in air!)
      if (overRaft) {
        p.pos.y = this.raftPos.y + 0.24;
      } else if (terrainH > wy - 0.15) {
        p.pos.y = terrainH - 0.04;
      } else {
        p.pos.y = wy - 0.85;
      }

      p.mesh.position.copy(p.pos);
      p.mesh.rotation.y = Math.atan2(dx, dz);

      const sw = Math.sin(this.elapsed * 9 + i) * 0.5;
      const ll = p.mesh.getObjectByName('leg_l');
      const lr = p.mesh.getObjectByName('leg_r');
      if (ll) ll.rotation.x = sw;
      if (lr) lr.rotation.x = -sw;

      p.attackCd -= dt;
      if (p.attackCd <= 0 && dist < 16) {
        p.attackCd = 2.2;
        if (dist < 3.2) {
          this.damagePlayer(9, 'Pirate Raider');
        } else {
          const origin = p.pos.clone().add(new THREE.Vector3(0, 1.4, 0));
          const dir = this.playerPos.clone().add(new THREE.Vector3(0, 1.2, 0)).sub(origin).normalize();
          this.spawnProjectile(origin, dir, 30, 8, 'enemy', 'Pirate Gunner', 'Flintlock');
        }
      }
    }
  }

  // ==================== TEAM DEATHMATCH 5V5 ====================

  private clearTDMArena() {
    while (this.tdmGroup.children.length > 0) {
      this.tdmGroup.remove(this.tdmGroup.children[0]);
    }
    this.tdmBots = [];
    this.tdmState = null;
  }

  private setupTDMArena() {
    this.clearTDMArena();
    this.clearRaftBlocks();
    this.worldStreamer.clearAll();
    this.sharkMesh.visible = false;

    // Build two opposing floating fortresses connected by timber bridges + central contest platform
    const addDeck = (x: number, y: number, z: number, w: number, h: number, d: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.receiveShadow = true;
      m.castShadow = true;
      this.tdmGroup.add(m);
    };

    const blueMat = new THREE.MeshStandardMaterial({ color: 0x1d6fa5, roughness: 0.65 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xa62c2b, roughness: 0.65 });

    // Blue Fortress (z = -24)
    addDeck(0, 0.2, -24, 18, 0.6, 12, this.mats.raftPlank);
    addDeck(-6, 1.4, -20, 4, 1.8, 0.6, blueMat);
    addDeck(6, 1.4, -20, 4, 1.8, 0.6, blueMat);

    // Red Fortress (z = +24)
    addDeck(0, 0.2, 24, 18, 0.6, 12, this.mats.raftPlank);
    addDeck(-6, 1.4, 20, 4, 1.8, 0.6, redMat);
    addDeck(6, 1.4, 20, 4, 1.8, 0.6, redMat);

    // Three bridges + central combat deck
    addDeck(0, 0.2, 0, 14, 0.6, 14, this.mats.raftPlank);
    addDeck(0, 0.2, -13, 4.5, 0.5, 13, this.mats.darkWood);
    addDeck(0, 0.2, 13, 4.5, 0.5, 13, this.mats.darkWood);
    addDeck(-11, 0.2, 0, 3.2, 0.5, 38, this.mats.darkWood);
    addDeck(11, 0.2, 0, 3.2, 0.5, 38, this.mats.darkWood);

    // Cover crates on central deck
    addDeck(-4, 1.1, -3, 2, 1.4, 2, this.mats.crateWood);
    addDeck(4, 1.1, 3, 2, 1.4, 2, this.mats.crateWood);
    addDeck(0, 1.2, 0, 2.4, 1.6, 2.4, this.mats.barrelWood);

    this.tdmState = {
      blueScore: 0,
      redScore: 0,
      scoreLimit: 25,
      timeRemaining: 300,
      playerTeam: 'blue',
      playerKills: 0,
      playerDeaths: 0,
      respawnTimer: 0,
      matchOver: false,
      winner: null,
      killFeed: [],
      loadout: 'corsair',
    };

    this.applyTDMLoadout('corsair');
    this.playerPos.set(0, 2.1, -24);
    this.playerYaw = Math.PI; // Facing +Z toward Red Fortress

    // Spawn 4 Blue allied bots + 5 Red enemy bots (True 5v5!)
    const blueNames = ['Vance', 'Kira', 'Bram', 'Sora'];
    const redNames = ['Blackbeard', 'Vex', 'Rico', 'Scarlett', 'Krag'];

    blueNames.forEach((name, i) => this.spawnTDMBot(`bot-b-${i}`, name, 'blue', (i - 1.5) * 3.5, -22));
    redNames.forEach((name, i) => this.spawnTDMBot(`bot-r-${i}`, name, 'red', (i - 2) * 3.2, 22));
    this.showToast('5v5 Team Deathmatch: Azure Fleet vs Crimson Corsairs — First to 25!');
  }

  public applyTDMLoadout(loadout: 'corsair' | 'sharpshooter' | 'breacher') {
    if (this.tdmState) this.tdmState.loadout = loadout;
    this.hotbar = new Array(9).fill(null);
    if (loadout === 'corsair') {
      this.hotbar[0] = { itemId: 'flintlock', count: 1, ammo: 6 };
      this.hotbar[1] = { itemId: 'cutlass', count: 1 };
      this.hotbar[2] = { itemId: 'medkit', count: 2 };
    } else if (loadout === 'sharpshooter') {
      this.hotbar[0] = { itemId: 'musket', count: 1, ammo: 5 };
      this.hotbar[1] = { itemId: 'flintlock', count: 1, ammo: 6 };
      this.hotbar[2] = { itemId: 'medkit', count: 1 };
    } else {
      this.hotbar[0] = { itemId: 'blunderbuss', count: 1, ammo: 4 };
      this.hotbar[1] = { itemId: 'iron_spear', count: 1 };
      this.hotbar[2] = { itemId: 'medkit', count: 2 };
    }
    this.addItem('bullet', 64);
    this.hotbarIndex = 0;
    this.refreshViewmodel();
    this.pushHudNow();
  }

  public rematchTDM() {
    this.setupTDMArena();
    this.pushHudNow();
  }

  private spawnTDMBot(id: string, name: string, team: 'blue' | 'red', x: number, z: number) {
    const mesh = buildHumanoidMesh({
      skinColor: '#d9a782',
      outfitColor: team === 'blue' ? '#1e88e5' : '#d62828',
      hatColor: team === 'blue' ? '#0d3b66' : '#590d22',
      isPirate: team === 'red',
    });
    mesh.position.set(x, 0.5, z);
    this.tdmGroup.add(mesh);
    this.tdmBots.push({
      id,
      name,
      team,
      mesh,
      pos: new THREE.Vector3(x, 0.5, z),
      yaw: team === 'blue' ? 0 : Math.PI,
      hp: 100,
      maxHp: 100,
      fireCd: 1 + Math.random() * 1.4,
      respawnTimer: 0,
      strafeDir: Math.random() > 0.5 ? 1 : -1,
      strafeTimer: 2,
    });
  }

  private updateTDM(dt: number) {
    const st = this.tdmState;
    if (!st || st.matchOver) return;

    st.timeRemaining = Math.max(0, st.timeRemaining - dt);
    if (st.timeRemaining <= 0) {
      st.matchOver = true;
      st.winner = st.blueScore > st.redScore ? 'blue' : st.redScore > st.blueScore ? 'red' : 'draw';
      this.exitPointerLock();
      this.pushHudNow();
      return;
    }

    if (st.respawnTimer > 0) {
      st.respawnTimer = Math.max(0, st.respawnTimer - dt);
      if (st.respawnTimer === 0) {
        this.hp = 100;
        this.playerPos.set((Math.random() - 0.5) * 8, 2.2, st.playerTeam === 'blue' ? -24 : 24);
        this.playerYaw = st.playerTeam === 'blue' ? Math.PI : 0;
      }
    }

    for (const bot of this.tdmBots) {
      if (bot.respawnTimer > 0) {
        bot.respawnTimer -= dt;
        bot.mesh.visible = false;
        if (bot.respawnTimer <= 0) {
          bot.hp = 100;
          bot.pos.set((Math.random() - 0.5) * 10, 0.5, bot.team === 'blue' ? -23 : 23);
          bot.mesh.visible = true;
        }
        continue;
      }

      // Find nearest living opponent (bot or player)
      let targetPos: THREE.Vector3 | null = null;
      let bestD = 999;
      if (bot.team !== st.playerTeam && st.respawnTimer <= 0) {
        const d = bot.pos.distanceTo(this.playerPos);
        if (d < bestD) {
          bestD = d;
          targetPos = this.playerPos;
        }
      }
      for (const other of this.tdmBots) {
        if (other.team === bot.team || other.respawnTimer > 0) continue;
        const d = bot.pos.distanceTo(other.pos);
        if (d < bestD) {
          bestD = d;
          targetPos = other.pos;
        }
      }

      bot.strafeTimer -= dt;
      if (bot.strafeTimer <= 0) {
        bot.strafeTimer = 1.6 + Math.random() * 1.8;
        bot.strafeDir *= -1;
      }

      if (targetPos) {
        const dx = targetPos.x - bot.pos.x;
        const dz = targetPos.z - bot.pos.z;
        const dist = Math.hypot(dx, dz) || 1;
        bot.yaw = Math.atan2(dx, dz);

        // Move toward center lanes and strafe ONLY across actual TDM platforms & bridges (never floating over water!)
        const moveX = (dist > 14 ? dx / dist : (-dz / dist) * bot.strafeDir) * 3.8 * dt;
        const moveZ = (dist > 14 ? dz / dist : (dx / dist) * bot.strafeDir * 0.4) * 3.8 * dt;
        const nx = THREE.MathUtils.clamp(bot.pos.x + moveX, -12.0, 12.0);
        const nz = THREE.MathUtils.clamp(bot.pos.z + moveZ, -27.5, 27.5);
        if (this.isOverTDMDeck(nx, nz)) {
          bot.pos.x = nx;
          bot.pos.z = nz;
        } else if (this.isOverTDMDeck(bot.pos.x, nz)) {
          bot.pos.z = nz;
          bot.strafeDir *= -1;
        } else if (this.isOverTDMDeck(nx, bot.pos.z)) {
          bot.pos.x = nx;
        } else {
          // Guide back toward center bridge lane
          bot.pos.x = THREE.MathUtils.damp(bot.pos.x, 0, 4, dt);
        }
        bot.pos.y = 0.5;

        bot.fireCd -= dt;
        if (bot.fireCd <= 0 && dist < 38) {
          bot.fireCd = 1.15 + Math.random() * 0.9;
          const origin = bot.pos.clone().add(new THREE.Vector3(0, 1.45, 0));
          const aim = targetPos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.1, 1.1, (Math.random() - 0.5) * 1.1));
          const dir = aim.sub(origin).normalize();
          this.spawnProjectile(origin, dir, 48, 22, bot.team, bot.name, 'Flintlock');
        }
      }

      bot.mesh.position.copy(bot.pos);
      bot.mesh.rotation.y = bot.yaw;
      const swing = Math.sin(this.elapsed * 8 + bot.pos.x) * 0.45;
      const ll = bot.mesh.getObjectByName('leg_l');
      const lr = bot.mesh.getObjectByName('leg_r');
      if (ll) ll.rotation.x = swing;
      if (lr) lr.rotation.x = -swing;
    }
  }

  private recordTDMKill(killer: string, killerTeam: 'blue' | 'red', victim: string, victimTeam: 'blue' | 'red', weapon: string) {
    const st = this.tdmState;
    if (!st || st.matchOver) return;
    if (killerTeam === 'blue') st.blueScore++;
    else st.redScore++;
    st.killFeed.unshift({
      id: `kf-${Date.now()}-${Math.random()}`,
      killer,
      killerTeam,
      victim,
      victimTeam,
      weapon,
      ts: Date.now(),
    });
    if (st.killFeed.length > 5) st.killFeed.pop();
    if (st.blueScore >= st.scoreLimit || st.redScore >= st.scoreLimit) {
      st.matchOver = true;
      st.winner = st.blueScore >= st.scoreLimit ? 'blue' : 'red';
      this.exitPointerLock();
    }
    this.pushHudNow();
  }

  // ==================== COMBAT, HOOK, FISHING, INTERACTION ====================

  public triggerPrimaryAction() {
    if (this.screen !== 'playing' || this.paused || this.modalOpen) return;
    if (this.mode === 'tdm' && this.tdmState && (this.tdmState.respawnTimer > 0 || this.tdmState.matchOver)) return;
    this.audio.unlock();

    const held = this.hotbar[this.hotbarIndex];
    if (!held) {
      // Allow bare-hand tree chopping on islands even with an empty slot
      if (this.actionCooldown <= 0 && this.mode !== 'tdm') {
        this.actionCooldown = 0.44;
        this.swingAnim = 1;
        this.audio.playSwing();
        this.tryChopAimedTree(20, 4.6);
      }
      return;
    }
    const def = ITEMS[held.itemId];
    if (!def) return;

    // 1. Grappling Hook
    if (def.id === 'hook' || def.id === 'hook_iron') {
      if (this.hookState === 'idle') {
        this.castGrapplingHook(def.range ?? 34);
      } else {
        this.hookState = 'reeling';
        this.audio.playRopePull();
      }
      return;
    }

    // 1b. Woodcutting Axe — fells island trees rapidly and works in melee
    if (def.id === 'axe') {
      if (this.actionCooldown > 0) return;
      this.actionCooldown = 0.34;
      this.swingAnim = 1;
      this.audio.playSwing();
      if (!this.tryChopAimedTree(def.damage ?? 42, def.range ?? 5.4)) {
        this.performMeleeStrike(28, 4.6, def.id, def.name);
      }
      return;
    }

    // 2. Build Hammer
    if (def.id === 'hammer' && this.mode !== 'tdm') {
      if (this.mpRoomInfo && !this.mpRoomInfo.allowBuild && !this.mpRoomInfo.isHost) {
        this.audio.playNpcWarning();
        this.showToast('Building is currently disabled by the room host.');
        return;
      }
      if (this.ghostTarget?.valid) {
        const piece = BUILD_PIECE_MAP[this.selectedBuildPiece];
        const targetKey = `${this.ghostTarget.gx},${this.ghostTarget.gy},${this.ghostTarget.gz},${this.selectedBuildPiece}`;
        if (this.blocks.has(targetKey)) {
          this.showToast('A piece already occupies this raft slot.');
          return;
        }
        if (this.consumeItems(piece.cost)) {
          const placed = this.placeBlockDirect(
            this.ghostTarget.gx,
            this.ghostTarget.gy,
            this.ghostTarget.gz,
            this.selectedBuildPiece,
            this.buildRotation,
            true,
          );
          if (placed) {
            this.undoStack.push({ action: 'place', block: placed });
            this.redoStack = [];
            this.audio.playBuild();
            this.swingAnim = 1;
            this.advanceQuest('q_expand', 1);
            this.pushHudNow();
          }
        }
      } else {
        // Also allow chopping an island tree directly if player clicks a tree while holding the hammer
        if (this.actionCooldown <= 0 && this.tryChopAimedTree(24, 4.8)) {
          this.actionCooldown = 0.4;
          this.swingAnim = 1;
          return;
        }
        this.showToast('Aim at a valid raft grid slot (green highlight). Press B to change piece, R to rotate.');
      }
      return;
    }

    // 3. Fishing Rod (must be on raft or near ocean shoreline, not dry inland/indoors!)
    if (def.id === 'fishing_rod') {
      if (this.actionCooldown > 0) return;
      const terrainH = this.worldStreamer.getTerrainHeightAt(this.playerPos.x, this.playerPos.z);
      const onRaft = this.isPointOverRaft(this.playerPos.x, this.playerPos.z);
      const inHouse = this.worldStreamer.getStructureFloorHeightAt(this.playerPos.x, this.playerPos.y, this.playerPos.z) > -8;
      if ((!onRaft && terrainH > 1.2) || inHouse) {
        this.audio.playNpcWarning();
        this.showToast('Move to your raft edge or ocean shoreline to cast your Fishing Rod!');
        return;
      }
      this.actionCooldown = 1.9;
      this.swingAnim = 1;
      this.audio.playFishCatch();
      const caught = Math.random() < 0.8 ? 'raw_fish' : 'scrap';
      this.addItem(caught, 1);
      this.showToast(`Reeled in 1 ${ITEMS[caught].name}!`);
      this.pushHudNow();
      return;
    }

    // 4. Consumables
    if (def.category === 'consumable') {
      this.useConsumableAt('hotbar', this.hotbarIndex);
      return;
    }

    // 5. Weapons (Melee & Firearms)
    if (def.category === 'weapon') {
      if (this.actionCooldown > 0) return;
      this.swingAnim = 1;

      if (def.ammoType) {
        // Ranged weapon
        if ((held.ammo ?? 0) <= 0 && this.mode !== 'sandbox') {
          this.triggerReload();
          return;
        }
        if (this.mode !== 'sandbox') held.ammo = (held.ammo ?? 1) - 1;
        this.actionCooldown = def.id === 'musket' ? 0.65 : def.id === 'blunderbuss' ? 0.72 : 0.34;
        this.audio.playGunshot();
        const recoilStrength = def.id === 'blunderbuss' ? 0.085 : def.id === 'musket' ? 0.055 : 0.032;
        this.playerPitch = THREE.MathUtils.clamp(this.playerPitch + recoilStrength, -1.42, 1.42);
        this.screenShake = Math.max(this.screenShake, def.id === 'blunderbuss' ? 0.22 : 0.1);

        const origin = this.camera.position.clone();
        this.camera.getWorldDirection(_forward);
        // Physical recoil kickback impulse
        this.playerVel.x -= _forward.x * (def.id === 'blunderbuss' ? 3.2 : 1.1);
        this.playerVel.z -= _forward.z * (def.id === 'blunderbuss' ? 3.2 : 1.1);
        const pellets = def.id === 'blunderbuss' ? 5 : 1;
        const dmgPer = def.id === 'blunderbuss' ? Math.round((def.damage ?? 80) / 3.2) : (def.damage ?? 40);
        const ownerTeam = this.mode === 'tdm' ? (this.tdmState?.playerTeam ?? 'blue') : 'player';
        for (let i = 0; i < pellets; i++) {
          const dir = _forward.clone();
          if (pellets > 1) {
            dir.x += (Math.random() - 0.5) * 0.12;
            dir.y += (Math.random() - 0.5) * 0.09;
            dir.z += (Math.random() - 0.5) * 0.12;
            dir.normalize();
          }
          this.spawnProjectile(origin.clone().addScaledVector(dir, 0.8), dir, 72, dmgPer, ownerTeam, this.playerName, def.name);
        }
        this.pushHudNow();
      } else {
        // Melee spear / cutlass / trident / signature boss weapons
        this.actionCooldown = 0.38;
        if (def.rarity === 'legendary') {
          this.audio.playWeaponSpecial(def.id);
        } else {
          this.audio.playSwing();
        }
        this.performMeleeStrike(def.damage ?? 28, def.range ?? 5.0, def.id, def.name);
      }
    }
  }

  public triggerSecondaryAction() {
    if (this.screen !== 'playing' || this.paused || this.modalOpen) return;
    const held = this.hotbar[this.hotbarIndex];
    if (held?.itemId === 'hammer' && this.mode !== 'tdm') {
      // Remove hovered block (with 50% material refund in Survival) or rotate
      if (this.ghostTarget) {
        const key = `${this.ghostTarget.gx},${this.ghostTarget.gy},${this.ghostTarget.gz},${this.selectedBuildPiece}`;
        const existing = this.blocks.get(key) || Array.from(this.blocks.values()).find(
          (b) => b.gx === this.ghostTarget!.gx && b.gy === this.ghostTarget!.gy && b.gz === this.ghostTarget!.gz && b.type !== 'foundation',
        );
        if (existing) {
          if (this.mpRoomInfo && !this.mpRoomInfo.allowBuild && !this.mpRoomInfo.isHost) {
            this.audio.playNpcWarning();
            this.showToast('Demolishing raft pieces is disabled by the room host.');
            return;
          }
          const removed = this.removeBlockByKey(existing.key, true, true);
          if (removed) {
            this.undoStack.push({ action: 'remove', block: removed });
            this.audio.playDemolish();
            this.showToast(
              this.mode === 'sandbox'
                ? `Removed ${BUILD_PIECE_MAP[removed.type].name}`
                : `Salvaged ${BUILD_PIECE_MAP[removed.type].name} (50% materials refunded)`,
            );
            this.pushHudNow();
            return;
          }
        }
      }
      this.rotateBuildPiece();
    } else if (held && ITEMS[held.itemId]?.category === 'consumable') {
      this.useConsumableAt('hotbar', this.hotbarIndex);
    }
  }

  public triggerReload() {
    if (this.screen !== 'playing' || this.paused || this.modalOpen) return;
    if (this.mode === 'tdm' && this.tdmState && (this.tdmState.respawnTimer > 0 || this.tdmState.matchOver)) return;
    const held = this.hotbar[this.hotbarIndex];
    if (!held) return;
    const def = ITEMS[held.itemId];
    if (!def?.ammoType || !def.magSize) {
      if (held.itemId === 'hammer') this.rotateBuildPiece();
      return;
    }
    const need = def.magSize - (held.ammo ?? 0);
    if (need <= 0) return;
    const avail = this.getItemCount(def.ammoType);
    if (avail <= 0) {
      this.showToast(`Out of ${ITEMS[def.ammoType].name}! Craft more in Inventory (Tab).`);
      return;
    }
    const load = Math.min(need, avail);
    this.consumeItems({ [def.ammoType]: load });
    held.ammo = (held.ammo ?? 0) + load;
    this.audio.playReload();
    this.showToast(`Reloaded ${def.name} (${held.ammo}/${def.magSize})`);
    this.pushHudNow();
  }

  public triggerInteract() {
    if (this.screen !== 'playing' || this.paused || this.modalOpen) return;
    this.audio.unlock();

    // If currently steering, release helm
    if (this.steering) {
      this.steering = false;
      this.showToast('Released ship helm.');
      this.pushHudNow();
      return;
    }

    // 1. Check nearby raft stations
    _vec3A.copy(this.playerPos);
    this.raftGroup.worldToLocal(_vec3A);
    let bestStation: RaftBlock | null = null;
    let bestDist = 3.4;
    for (const b of this.blocks.values()) {
      const def = BUILD_PIECE_MAP[b.type];
      if (!def.isStation) continue;
      const d = Math.hypot(
        b.gx * RAFT_TILE_SIZE - _vec3A.x,
        b.gy * RAFT_STORY_HEIGHT + 0.8 - _vec3A.y,
        b.gz * RAFT_TILE_SIZE - _vec3A.z,
      );
      if (d < bestDist) {
        bestDist = d;
        bestStation = b;
      }
    }

    if (bestStation) {
      if (bestStation.type === 'campfire') {
        if (this.consumeItems({ raw_fish: 1 })) {
          this.addItem('cooked_fish', 1);
          this.audio.playCraft();
          this.showToast('Grilled 1 Reef Fish!');
        } else {
          this.showToast('Catch Raw Reef Fish with the Fishing Rod (Slot 4) to cook here.');
        }
      } else if (bestStation.type === 'purifier') {
        const charge = bestStation.meta?.waterCharge ?? 1;
        if (this.mode !== 'sandbox' && charge < 1) {
          this.audio.playUiClick();
          this.showToast(`Water Purifier distilling (${Math.floor(charge * 100)}%) — wait a moment.`);
        } else {
          if (this.mode !== 'sandbox') {
            bestStation.meta = { ...(bestStation.meta || {}), waterCharge: 0 };
          }
          this.addItem('cup_water', 1);
          this.audio.playEatDrink();
          this.showToast('Collected 1 Purified Water!');
        }
      } else if (bestStation.type === 'crop_plot') {
        const growth = bestStation.meta?.cropGrowth ?? 1;
        if (this.mode !== 'sandbox' && growth < 1) {
          this.audio.playUiClick();
          this.showToast(`Palm Crop growing (${Math.floor(growth * 100)}%) — wait for coconuts to ripen.`);
        } else {
          if (this.mode !== 'sandbox') {
            bestStation.meta = { ...(bestStation.meta || {}), cropGrowth: 0 };
          }
          this.addItem('coconut', 2);
          this.audio.playPickup();
          this.showToast('Harvested 2 Fresh Coconuts!');
        }
      } else if (bestStation.type === 'sail') {
        if (!this.sailOpen && this.anchorDropped) {
          this.anchorDropped = false;
          this.audio.playAnchor();
        }
        this.sailOpen = !this.sailOpen;
        this.audio.playSailToggle();
        this.showToast(this.sailOpen ? 'Sail unfurled! Catching the trade wind.' : 'Sail furled. Raft slowing down.');
      } else if (bestStation.type === 'anchor') {
        this.anchorDropped = !this.anchorDropped;
        if (this.anchorDropped) {
          this.sailOpen = false;
          this.raftSpeed *= 0.2;
        }
        this.audio.playAnchor();
        this.showToast(this.anchorDropped ? 'Iron Anchor dropped! Raft locked steady against currents.' : 'Iron Anchor raised! Ready to sail.');
      } else if (bestStation.type === 'trophy_pedestal') {
        const nowMs = performance.now();
        const readyAt = bestStation.meta?.cooldownUntil ?? 0;
        if (this.mode !== 'sandbox' && nowMs < readyAt) {
          const secs = Math.ceil((readyAt - nowMs) / 1000);
          this.audio.playUiClick();
          this.showToast(`Boss Trophy Altar recharging (${secs}s remaining).`);
        } else {
          bestStation.meta = { ...(bestStation.meta || {}), cooldownUntil: nowMs + 30000 };
          const bonus = Math.min(35, 20 + this.defeatedBossIds.size * 2);
          this.hp = Math.min(100, this.hp + bonus);
          this.stamina = Math.min(100, this.stamina + 35);
          this.audio.playLevelUp();
          this.spawnBurst(this.playerPos.clone(), 0xffd166, 18);
          this.showToast(`Captain's Rally! Restored +${bonus} HP & +35 Stamina (${this.defeatedBossIds.size} Bosses slain).`);
        }
      } else if (bestStation.type === 'wheel') {
        if (this.anchorDropped) {
          this.anchorDropped = false;
          this.audio.playAnchor();
        }
        this.steering = true;
        this.sailOpen = true;
        this.audio.playEngineHelm();
        this.showToast('At the helm! Use A/D to turn your raft, W/S for speed, F to release.');
      } else if (bestStation.type === 'cannon') {
        const nowMs = performance.now();
        const readyAt = bestStation.meta?.cooldownUntil ?? 0;
        if (this.mode !== 'sandbox' && nowMs < readyAt) {
          const secs = ((readyAt - nowMs) / 1000).toFixed(1);
          this.showToast(`Cannon reloading (${secs}s)...`);
          this.pushHudNow();
          return;
        }
        if (this.mode !== 'sandbox' && !this.consumeItems({ bullet: 1 })) {
          this.audio.playNpcWarning();
          this.showToast('Need 1 Lead Shot to fire the Deck Harpoon Cannon! Craft ammo in Inventory (Tab).');
          this.pushHudNow();
          return;
        }
        bestStation.meta = { ...(bestStation.meta || {}), cooldownUntil: nowMs + 2200 };
        this.audio.playCannon();
        this.screenShake = 0.3;
        this.playerPitch = THREE.MathUtils.clamp(this.playerPitch + 0.09, -1.42, 1.42);
        this.raftPitchVel -= 0.45;
        this.camera.getWorldDirection(_forward);
        this.playerVel.x -= _forward.x * 3.8;
        this.playerVel.z -= _forward.z * 3.8;
        this.spawnProjectile(
          this.camera.position.clone().addScaledVector(_forward, 1.2),
          _forward.clone(),
          56,
          115,
          'player',
          this.playerName,
          'Harpoon Cannon',
          true,
        );
        this.showToast('Fired Deck Harpoon Cannon!');
      } else if (bestStation.type === 'crafting_table') {
        this.audio.playUiClick();
        this.cb.onOpenPanel('inventory');
      } else if (bestStation.type === 'chest') {
        this.audio.playChestOpen();
        this.cb.onOpenPanel('inventory');
      }
      this.pushHudNow();
      return;
    }

    // 2. Check nearby island interior chests, stranded survivors, or underwater treasure chests
    const worldInter = this.worldStreamer.findNearbyInteractable(this.playerPos.x, this.playerPos.y, this.playerPos.z);
    if (worldInter?.type === 'structure_chest') {
      const chest = worldInter.chest;
      if (this.worldStreamer.markStructureChestLooted(chest)) {
        const chestWorldPos = new THREE.Vector3(
          worldInter.island.x + chest.lx,
          chest.ly + 0.35,
          worldInter.island.z + chest.lz,
        );
        this.spawnBurst(chestWorldPos, chest.tier === 'temple' ? 0x48cae4 : 0xffd166, 16);
        this.audio.playChestOpen();
        if (chest.tier === 'temple') {
          this.audio.playRareDiscovery();
          this.coins += 220;
          this.addItem('metal', 4);
          this.addItem('boss_essence', 2);
          this.addItem('medkit', 1);
          this.showToast(`Looted ${chest.label}! +220 Coins, 4 Metal, 2 Boss Cores & Medkit!`);
        } else if (chest.tier === 'tavern') {
          this.coins += 120;
          this.addItem('metal', 3);
          this.addItem('cooked_fish', 4);
          this.addItem('cup_water', 2);
          this.addItem('medkit', 1);
          this.showToast(`Looted ${chest.label}! +120 Coins, 3 Metal, Rations & Medkit!`);
        } else if (chest.tier === 'watchtower') {
          this.coins += 75;
          this.addItem('scrap', 4);
          this.addItem('bullet', 10);
          this.addItem('medkit', 1);
          this.showToast(`Looted ${chest.label}! +75 Coins, 4 Scrap, 10 Lead Shot & Medkit!`);
        } else {
          this.coins += 45;
          this.addItem('wood', 6);
          this.addItem('rope', 3);
          this.addItem('cooked_fish', 2);
          this.showToast(`Looted ${chest.label}! +45 Coins, 6 Planks, 3 Rope & 2 Grilled Fish!`);
        }
        this.pushHudNow();
        return;
      }
    }
    if (worldInter?.type === 'survivor') {
      if (this.crewActors.length >= 10) {
        this.showToast('Crew roster is full (10/10).');
        return;
      }
      const hireCost = 65;
      if (this.coins < hireCost) {
        this.audio.playNpcWarning();
        this.showToast(`Need ${hireCost} Coins to hire ${worldInter.island.survivor?.name ?? 'this sailor'} onto your crew.`);
        return;
      }
      const crew = this.worldStreamer.markSurvivorRecruited(worldInter.island);
      if (crew) {
        this.coins -= hireCost;
        this.addCrewActor(crew);
        this.advanceQuest('q_crew', 1);
        this.audio.playCrewReaction();
        this.showToast(`Hired ${crew.name} (${CREW_JOB_LABELS[crew.job].label}) for ${hireCost} Coins!`);
      }
      this.pushHudNow();
      return;
    }
    if (worldInter?.type === 'treasure') {
      if (this.worldStreamer.markTreasureLooted(worldInter.island)) {
        this.coins += 85;
        this.addItem('metal', 2);
        this.addItem('scrap', 4);
        this.addItem('medkit', 1);
        this.audio.playChestOpen();
        this.audio.playRareDiscovery();
        this.showToast('Opened Sunken Treasure Chest! +85 Coins, 2 Metal, 4 Scrap & Medkit!');
        this.pushHudNow();
        return;
      }
    }

    // 3. Collect nearby floating debris directly by hand
    for (let i = this.debrisList.length - 1; i >= 0; i--) {
      const d = this.debrisList[i];
      if (Math.hypot(d.x - this.playerPos.x, d.z - this.playerPos.z) < 4.2) {
        this.collectDebris(d);
        return;
      }
    }
  }

  private castGrapplingHook(maxRange: number) {
    this.hookState = 'flying';
    this.hookTargetDebris = null;
    this.camera.getWorldDirection(_forward);
    this.hookPos.copy(this.camera.position).addScaledVector(_forward, 0.8);
    const speed = Math.min(34, maxRange * 0.85);
    this.hookVel.copy(_forward).multiplyScalar(speed);
    this.hookVel.y += 4.2;
    this.hookHeadMesh.visible = true;
    this.hookRopeLine.visible = true;
    this.swingAnim = 1;
    this.audio.playHookThrow();
  }

  private updateGrapplingHook(dt: number) {
    if (this.hookState === 'idle') return;

    const handOrigin = this.camera.position.clone().add(new THREE.Vector3(0, -0.25, 0));
    if (this.hookState === 'flying') {
      this.hookVel.y -= 14.5 * dt;
      this.hookPos.addScaledVector(this.hookVel, dt);

      // Check snag on floating debris
      for (const d of this.debrisList) {
        const wy = sampleWaveHeight(d.x, d.z, this.elapsed, this.stormFactor);
        if (Math.hypot(this.hookPos.x - d.x, this.hookPos.z - d.z) < 2.2 && Math.abs(this.hookPos.y - wy) < 2.2) {
          this.hookTargetDebris = d;
          d.hooked = true;
          this.hookState = 'reeling';
          this.audio.playSplash();
          this.spawnBurst(this.hookPos, 0xc8f0ff, 8);
          break;
        }
      }

      const wy = sampleWaveHeight(this.hookPos.x, this.hookPos.z, this.elapsed, this.stormFactor);
      if (this.hookPos.y <= wy || this.hookPos.distanceTo(this.playerPos) > 48) {
        this.hookPos.y = wy;
        this.hookState = 'reeling';
        this.audio.playSplash();
        this.spawnBurst(this.hookPos, 0xe0f7ff, 7);
      }
    } else if (this.hookState === 'reeling') {
      const baseSpeed = this.hotbar[this.hotbarIndex]?.itemId === 'hook_iron' ? 25 : 17;
      const massFactor = this.hookTargetDebris ? this.hookTargetDebris.mass : 0.85;
      const pullSpeed = baseSpeed / massFactor;
      const toPlayer = handOrigin.clone().sub(this.hookPos);
      const dist = toPlayer.length();
      if (dist < 2.1) {
        if (this.hookTargetDebris) {
          this.collectDebris(this.hookTargetDebris);
          this.hookTargetDebris = null;
        }
        this.hookState = 'idle';
        this.hookHeadMesh.visible = false;
        this.hookRopeLine.visible = false;
        return;
      }
      toPlayer.normalize();
      this.hookPos.addScaledVector(toPlayer, pullSpeed * dt);
      if (this.hookTargetDebris) {
        this.hookTargetDebris.x = this.hookPos.x;
        this.hookTargetDebris.z = this.hookPos.z;
        this.hookWakeTimer -= dt;
        if (this.hookWakeTimer <= 0) {
          this.hookWakeTimer = 0.13;
          this.spawnBurst(this.hookPos, 0xe0f7ff, 3);
        }
      } else {
        // Snag debris swept along the return line!
        for (const d of this.debrisList) {
          if (Math.hypot(this.hookPos.x - d.x, this.hookPos.z - d.z) < 1.85) {
            this.hookTargetDebris = d;
            d.hooked = true;
            break;
          }
        }
      }
    }

    this.hookHeadMesh.position.copy(this.hookPos);
    // 14-segment catenary sag physics (sags under gravity while flying, pulls taut under tension when reeling heavy cargo)
    const span = handOrigin.distanceTo(this.hookPos);
    const tension = this.hookState === 'reeling' ? (this.hookTargetDebris ? 0.14 : 0.32) : 0.72;
    const maxSag = Math.min(2.6, span * 0.12 * tension);
    const pts = this.hookRopeGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i <= HOOK_ROPE_SEGS; i++) {
      const u = i / HOOK_ROPE_SEGS;
      const rx = THREE.MathUtils.lerp(handOrigin.x, this.hookPos.x, u);
      const rz = THREE.MathUtils.lerp(handOrigin.z, this.hookPos.z, u);
      const sway = Math.sin(u * Math.PI) * Math.sin(this.elapsed * 9 + u * 5) * 0.08 * tension;
      const ry = THREE.MathUtils.lerp(handOrigin.y, this.hookPos.y, u) - Math.sin(u * Math.PI) * maxSag;
      pts.setXYZ(i, rx + sway, ry, rz);
    }
    pts.needsUpdate = true;
  }

  private performMeleeStrike(damage: number, range: number, weaponId: string, weaponName: string) {
    this.camera.getWorldDirection(_forward);
    const origin = this.camera.position;

    // Check Shark
    if (this.sharkMesh.visible && this.sharkPos.distanceTo(origin) < range + 2.2) {
      this.sharkPos.addScaledVector(_forward, 1.4);
      this.damageShark(damage);
      return;
    }

    // Check Pirates with physical knockback impulse
    for (let i = this.pirates.length - 1; i >= 0; i--) {
      const p = this.pirates[i];
      if (p.pos.distanceTo(origin) < range + 1.4) {
        p.hp -= damage;
        p.knockVel.set(_forward.x * 7.5, 0, _forward.z * 7.5);
        this.audio.playHit();
        this.hitstopTimer = 0.03;
        this.spawnBurst(p.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), 0xe63946, 8);
        if (p.hp <= 0) this.killPirate(i);
        return;
      }
    }

    // Check Boss
    if (this.activeBoss && this.activeBoss.pos.distanceTo(origin) < range + 4.5 * this.activeBoss.def.scale) {
      this.damageBoss(damage, weaponId);
      return;
    }

    // Check TDM bots
    if (this.mode === 'tdm' && this.tdmState) {
      for (const bot of this.tdmBots) {
        if (bot.team === this.tdmState.playerTeam || bot.respawnTimer > 0) continue;
        if (bot.pos.distanceTo(origin) < range + 1.5) {
          bot.hp -= damage;
          this.audio.playHit();
          this.spawnBurst(bot.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), 0xff6b6b, 8);
          if (bot.hp <= 0) {
            bot.respawnTimer = 4.0;
            this.tdmState.playerKills++;
            this.recordTDMKill(this.playerName, this.tdmState.playerTeam, bot.name, bot.team, weaponName);
          }
          return;
        }
      }
    }

    // Check choppable island trees if no enemy was hit
    if (this.mode !== 'tdm') {
      this.tryChopAimedTree(Math.max(24, Math.round(damage * 0.85)), range + 0.5);
    }
  }

  private tryChopAimedTree(damage: number, range: number): boolean {
    if (this.mode === 'tdm') return false;
    this.camera.getWorldDirection(_forward);
    const res = this.worldStreamer.chopTreeAt(this.camera.position, _forward, range, damage);
    if (!res) return false;

    // Realistic woodcutting exertion
    if (this.mode !== 'sandbox') {
      this.stamina = Math.max(0, this.stamina - 6);
    }

    // Wood chips + tropical leaf burst at exact strike point
    this.spawnBurst(res.hitPos, 0xb67d43, res.felled ? 16 : 8);
    this.spawnBurst(res.hitPos.clone().add(new THREE.Vector3(0, 1.2, 0)), 0x4ea836, res.felled ? 14 : 5);
    this.screenShake = Math.max(this.screenShake, res.felled ? 0.14 : 0.045);

    if (res.felled) {
      this.audio.playTreeChop();
      this.audio.playTreeFall();
      this.addItem('wood', res.woodYield);
      this.addItem('leaf', res.leafYield);
      if (res.coconutYield > 0) this.addItem('coconut', res.coconutYield);
      this.showToast(
        `Felled Palm Tree! +${res.woodYield} Planks, +${res.leafYield} Fronds${res.coconutYield > 0 ? `, +${res.coconutYield} Coconut${res.coconutYield > 1 ? 's' : ''}` : ''}`,
      );
      this.pushHudNow();
    } else {
      this.audio.playTreeChop();
    }
    return true;
  }

  private damageShark(dmg: number) {
    this.sharkHp -= dmg;
    this.audio.playHit();
    this.hitstopTimer = 0.035;
    this.spawnBurst(this.sharkPos.clone().add(new THREE.Vector3(0, 0.4, 0)), 0xff6b6b, 10);
    if (this.sharkHp <= 0) {
      this.sharkHp = 95;
      this.sharkState = 'flee';
      this.sharkTimer = 28;
      this.addItem('raw_fish', 3);
      this.coins += 25;
      this.showToast('Defeated Reef Shark! +3 Raw Fish & +25 Coins');
    } else if (this.sharkState === 'bite') {
      this.sharkState = 'flee';
      this.sharkTimer = 12;
    }
    this.pushHudNow();
  }

  private killPirate(index: number) {
    const p = this.pirates[index];
    this.scene.remove(p.mesh);
    this.pirates.splice(index, 1);
    this.coins += 30;
    this.addItem('scrap', 2);
    this.addItem('bullet', 4);
    if (this.pirates.length === 0 && this.pirateShipActive) {
      this.coins += 90;
      this.addItem('metal', 2);
      this.showToast('Pirate Raid repelled! Warship retreating! +90 Coins & 2 Metal');
      this.clearPirateRaid();
    }
    this.pushHudNow();
  }

  private damagePlayer(dmg: number, source: string) {
    if (this.mode === 'sandbox') return;
    if (this.mode === 'tdm' && this.tdmState && (this.tdmState.respawnTimer > 0 || this.tdmState.matchOver)) return;
    this.hp = Math.max(0, this.hp - dmg);
    this.audio.playDamage();
    this.screenShake = Math.max(this.screenShake, 0.2);

    if (this.hp <= 0) {
      this.audio.playPlayerDeath();
      if (this.mode === 'tdm' && this.tdmState) {
        this.tdmState.playerDeaths++;
        this.tdmState.respawnTimer = 4.0;
        const enemyTeam = this.tdmState.playerTeam === 'blue' ? 'red' : 'blue';
        this.recordTDMKill(source, enemyTeam, this.playerName, this.tdmState.playerTeam, 'Flintlock');
      } else {
        // Respawn on raft with partial vitals and a 10% rescue gold penalty (capped at 50g)
        const lostCoins = Math.min(50, Math.floor(this.coins * 0.1));
        this.coins = Math.max(0, this.coins - lostCoins);
        this.hp = Math.min(this.maxHp, 65);
        this.hunger = Math.max(35, this.hunger);
        this.thirst = Math.max(35, this.thirst);
        this.playerPos.set(this.raftPos.x + 1.2, 2.5, this.raftPos.z + 1.2);
        this.playerVel.set(0, 0, 0);
        this.showToast(
          lostCoins > 0
            ? `Knocked out by ${source}! Revived on raft (65 HP, -${lostCoins}g rescue loss).`
            : `Knocked out by ${source}! Revived on your raft with 65 HP.`,
        );
      }
    }
    this.pushHudNow();
  }

  // ==================== FLOATING DEBRIS & SHARK ====================

  private clearDebris() {
    for (const d of this.debrisList) this.scene.remove(d.mesh);
    this.debrisList = [];
  }

  private spawnDebris(initialSpread = false) {
    const kinds: FloatingDebris['kind'][] = ['wood', 'wood', 'plastic', 'plastic', 'leaf', 'leaf', 'barrel', 'crate', 'scrap'];
    const kind = kinds[Math.floor(Math.random() * kinds.length)];
    const mesh = buildFloatingDebrisMesh(kind, this.mats);
    const angle = Math.random() * Math.PI * 2;
    const dist = initialSpread ? 7 + Math.random() * 34 : 36 + Math.random() * 14;
    const x = this.raftPos.x + (initialSpread ? Math.cos(angle) * dist : -26 + Math.random() * 52);
    const z = this.raftPos.z + (initialSpread ? Math.sin(angle) * dist : -dist);
    const wy = sampleWaveHeight(x, z, this.elapsed, this.stormFactor);
    mesh.position.set(x, wy, z);
    this.scene.add(mesh);
    const mass = kind === 'barrel' || kind === 'crate' ? 1.75 : kind === 'wood' || kind === 'scrap' ? 1.05 : 0.7;
    this.debrisList.push({
      id: this.nextDebrisId++,
      kind,
      mesh,
      x,
      z,
      bobY: wy,
      bobVel: 0,
      mass,
      rotSpeed: (Math.random() - 0.5) * 0.6,
      hooked: false,
    });
  }

  private collectDebris(d: FloatingDebris) {
    const idx = this.debrisList.indexOf(d);
    if (idx >= 0) {
      this.scene.remove(d.mesh);
      this.debrisList.splice(idx, 1);
    }
    this.audio.playPickup();
    this.advanceQuest('q_salvage', 1);

    if (d.kind === 'barrel' || d.kind === 'crate') {
      this.addItem('wood', 2 + Math.floor(Math.random() * 2));
      this.addItem('plastic', 2);
      this.addItem('scrap', 1 + Math.floor(Math.random() * 2));
      this.addItem('leaf', 2);
      if (Math.random() < 0.35) this.addItem('coconut', 1);
      this.coins += 5;
      this.showToast(`Salvaged ${d.kind === 'barrel' ? 'Supply Barrel' : 'Cargo Crate'}! (+Wood, Plastic, Scrap, Coins)`);
    } else {
      const qty = d.kind === 'scrap' ? 1 : 2;
      this.addItem(d.kind, qty);
      this.showToast(`+${qty} ${ITEMS[d.kind].name}`);
    }
    this.pushHudNow();
  }

  private updateDebris(dt: number) {
    if (this.mode === 'tdm') return;
    while (this.debrisList.length < 24) this.spawnDebris(false);

    for (let i = this.debrisList.length - 1; i >= 0; i--) {
      const d = this.debrisList[i];
      if (!d.hooked) {
        // Ocean current drift + gentle raft hull deflection so barrels bump around the hull instead of slicing through it
        d.z += (1.35 + this.stormFactor * 1.1) * dt;
        d.x += Math.sin(this.elapsed * 0.3 + d.id) * 0.25 * dt;
        if (this.isPointOverRaft(d.x, d.z)) {
          const pushX = d.x - this.raftPos.x;
          const pushZ = d.z - this.raftPos.z;
          const plen = Math.hypot(pushX, pushZ) || 1;
          d.x += (pushX / plen) * 2.4 * dt;
          d.z += (pushZ / plen) * 2.4 * dt;
        }
      }
      // Spring-damped buoyancy bobbing per debris item mass
      const wy = sampleWaveHeight(d.x, d.z, this.elapsed, this.stormFactor);
      const springK = 24 / d.mass;
      const damp = 4.6;
      d.bobVel += ((wy - d.bobY) * springK - d.bobVel * damp) * dt;
      d.bobY += d.bobVel * dt;

      const slope = sampleWaveSlope(d.x, d.z, this.elapsed, this.stormFactor);
      d.mesh.position.set(d.x, d.bobY + 0.02, d.z);
      d.mesh.rotation.y += d.rotSpeed * dt;
      d.mesh.rotation.x = THREE.MathUtils.damp(d.mesh.rotation.x, slope.pitch * 0.5, 5, dt);
      d.mesh.rotation.z = THREE.MathUtils.damp(d.mesh.rotation.z, slope.roll * 0.5 + Math.sin(this.elapsed * 1.6 + d.id) * 0.08, 5, dt);

      if (!d.hooked && Math.hypot(d.x - this.raftPos.x, d.z - this.raftPos.z) > 62) {
        this.scene.remove(d.mesh);
        this.debrisList.splice(i, 1);
      }
    }
  }

  private updateShark(dt: number) {
    if (this.mode === 'tdm') {
      this.sharkMesh.visible = false;
      return;
    }
    this.sharkMesh.visible = true;
    this.sharkTimer -= dt;

    if (this.sharkState === 'circle') {
      this.sharkAngle += 0.42 * dt;
      const rad = 11.5;
      const tx = this.raftPos.x + Math.cos(this.sharkAngle) * rad;
      const tz = this.raftPos.z + Math.sin(this.sharkAngle) * rad;
      this.sharkPos.x = THREE.MathUtils.damp(this.sharkPos.x, tx, 3, dt);
      this.sharkPos.z = THREE.MathUtils.damp(this.sharkPos.z, tz, 3, dt);
      this.sharkMesh.rotation.y = Math.atan2(-Math.sin(this.sharkAngle), Math.cos(this.sharkAngle));

      if (this.screen === 'playing' && this.mode === 'survival' && this.sharkTimer <= 0) {
        this.sharkState = 'bite';
        this.sharkTimer = 6;
      }
    } else if (this.sharkState === 'bite') {
      // Swim toward player if swimming, otherwise nip raft edge
      const targetX = this.underwater ? this.playerPos.x : this.raftPos.x + 1.2;
      const targetZ = this.underwater ? this.playerPos.z : this.raftPos.z + 1.2;
      const dx = targetX - this.sharkPos.x;
      const dz = targetZ - this.sharkPos.z;
      const dist = Math.hypot(dx, dz) || 1;
      if (dist > 2.2) {
        this.sharkPos.x += (dx / dist) * 5.2 * dt;
        this.sharkPos.z += (dz / dist) * 5.2 * dt;
        this.sharkMesh.rotation.y = Math.atan2(dx, dz);
      } else if (this.sharkTimer <= 4.5) {
        this.audio.playSharkBite();
        if (this.underwater) {
          this.damagePlayer(14, 'Reef Shark');
        } else {
          this.audio.playNpcWarning();
          this.showToast('Shark biting the raft! Stab it with your Spear (Slot 3)!');
        }
        this.sharkState = 'flee';
        this.sharkTimer = 16;
      }
    } else {
      // Flee outward then resume circling
      const dx = this.sharkPos.x - this.raftPos.x;
      const dz = this.sharkPos.z - this.raftPos.z;
      const dist = Math.hypot(dx, dz) || 1;
      if (dist < 24) {
        this.sharkPos.x += (dx / dist) * 7.5 * dt;
        this.sharkPos.z += (dz / dist) * 7.5 * dt;
        this.sharkMesh.rotation.y = Math.atan2(dx, dz);
      }
      if (this.sharkTimer <= 0) {
        this.sharkState = 'circle';
        this.sharkTimer = 22;
      }
    }

    const wy = sampleWaveHeight(this.sharkPos.x, this.sharkPos.z, this.elapsed, this.stormFactor);
    this.sharkPos.y = wy - 0.32;
    this.sharkMesh.position.copy(this.sharkPos);
    const tail = this.sharkMesh.getObjectByName('shark_tail');
    if (tail) tail.rotation.y = Math.sin(this.elapsed * 9) * 0.42;
  }

  // ==================== PROJECTILES & PARTICLES ====================

  private clearProjectiles() {
    for (const p of this.projectiles) this.scene.remove(p.mesh);
    this.projectiles = [];
  }

  private spawnProjectile(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    speed: number,
    damage: number,
    owner: Projectile['owner'],
    ownerName: string,
    weaponName: string,
    explosive = false,
  ) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(explosive ? 0.24 : 0.1, 7, 6),
      new THREE.MeshBasicMaterial({
        color: owner === 'enemy' || owner === 'red' ? 0xff595e : owner === 'blue' ? 0x4cc9f0 : 0xffd166,
      }),
    );
    mesh.position.copy(origin);
    this.scene.add(mesh);
    this.projectiles.push({
      mesh,
      pos: origin.clone(),
      vel: dir.clone().multiplyScalar(speed),
      damage,
      owner,
      ownerName,
      weaponName,
      life: 2.8,
      explosive,
    });
  }

  private spawnBurst(pos: THREE.Vector3, colorHex: number, count: number) {
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.particleGeo, mat);
      m.position.copy(pos);
      this.scene.add(m);
      this.particles.push({
        mesh: m,
        vel: new THREE.Vector3((Math.random() - 0.5) * 7, 2 + Math.random() * 5, (Math.random() - 0.5) * 7),
        life: 0.55 + Math.random() * 0.35,
        maxLife: 0.9,
        gravity: 13,
      });
    }
  }

  private updateProjectilesAndParticles(dt: number) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.life -= dt;
      pr.vel.y -= (pr.explosive ? 9.8 : 3.2) * dt;
      pr.pos.addScaledVector(pr.vel, dt);
      pr.mesh.position.copy(pr.pos);

      let hit = false;

      if (pr.owner === 'enemy' || (this.mode === 'tdm' && this.tdmState && pr.owner !== this.tdmState.playerTeam)) {
        if (pr.pos.distanceTo(this.playerPos) < 1.35) {
          this.damagePlayer(pr.damage, pr.ownerName);
          hit = true;
        }
      }

      if (!hit && (pr.owner === 'player' || pr.owner === 'blue' || pr.owner === 'red')) {
        // Hit Shark
        if (this.sharkMesh.visible && pr.pos.distanceTo(this.sharkPos) < 2.1) {
          this.damageShark(pr.damage);
          hit = true;
        }
        // Hit Boss
        if (!hit && this.activeBoss && pr.pos.distanceTo(this.activeBoss.pos.clone().add(new THREE.Vector3(0, 2, 0))) < 3.6 * this.activeBoss.def.scale) {
          this.damageBoss(pr.damage, this.hotbar[this.hotbarIndex]?.itemId || 'flintlock');
          hit = true;
        }
        // Hit Pirates with knockback impulse
        if (!hit) {
          for (let pi = this.pirates.length - 1; pi >= 0; pi--) {
            if (pr.pos.distanceTo(this.pirates[pi].pos.clone().add(new THREE.Vector3(0, 1.1, 0))) < 1.3) {
              this.pirates[pi].hp -= pr.damage;
              const kDir = pr.vel.clone().setY(0).normalize();
              this.pirates[pi].knockVel.addScaledVector(kDir, pr.explosive ? 9.5 : 4.5);
              this.audio.playHit();
              this.spawnBurst(pr.pos, 0xe63946, 8);
              if (this.pirates[pi].hp <= 0) this.killPirate(pi);
              hit = true;
              break;
            }
          }
        }
        // Hit Pirate Ship
        if (!hit && this.pirateShipActive && pr.pos.distanceTo(this.pirateShipPos.clone().add(new THREE.Vector3(0, 2, 0))) < 6.5) {
          this.pirateShipHp -= pr.damage;
          this.spawnBurst(pr.pos, 0xff9f1c, 12);
          this.audio.playHit();
          if (this.pirateShipHp <= 0) {
            this.coins += 120;
            this.addItem('wood', 10);
            this.addItem('metal', 3);
            this.showToast('Sank the Pirate Warship! +120 Coins, 10 Wood, 3 Metal!');
            this.clearPirateRaid();
          }
          hit = true;
        }
        // Hit TDM bots
        if (!hit && this.mode === 'tdm' && this.tdmState) {
          for (const bot of this.tdmBots) {
            if (bot.respawnTimer > 0 || bot.team === pr.owner) continue;
            if (pr.pos.distanceTo(bot.pos.clone().add(new THREE.Vector3(0, 1.1, 0))) < 1.25) {
              bot.hp -= pr.damage;
              this.spawnBurst(pr.pos, 0xff6b6b, 7);
              if (pr.owner === this.tdmState.playerTeam && pr.ownerName === this.playerName) {
                this.audio.playHit();
              }
              if (bot.hp <= 0) {
                bot.respawnTimer = 4.0;
                if (pr.ownerName === this.playerName) this.tdmState.playerKills++;
                this.recordTDMKill(
                  pr.ownerName,
                  pr.owner === 'blue' ? 'blue' : 'red',
                  bot.name,
                  bot.team,
                  pr.weaponName,
                );
              }
              hit = true;
              break;
            }
          }
        }
      }

      const wy = sampleWaveHeight(pr.pos.x, pr.pos.z, this.elapsed, this.stormFactor);
      if (hit || pr.life <= 0 || pr.pos.y < wy - 0.5) {
        if (!hit && pr.pos.y <= wy) this.spawnBurst(pr.pos, 0xcaf0f8, 5);
        this.scene.remove(pr.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      pt.vel.y -= pt.gravity * dt;
      pt.mesh.position.addScaledVector(pt.vel, dt);
      pt.mesh.scale.setScalar(Math.max(0.01, pt.life / pt.maxLife));
      if (pt.life <= 0) {
        this.scene.remove(pt.mesh);
        this.particles.splice(i, 1);
      }
    }
  }

  // ==================== PLAYER PHYSICS, BUOYANCY & MOVEMENT ====================

  private updatePlayerAndRaft(dt: number) {
    // 1. 4-Corner Spring-Damped Raft Buoyancy & Sailing Physics
    if (this.mode !== 'tdm') {
      const hasSail = Array.from(this.blocks.values()).some((b) => b.type === 'sail');
      const engineerBonus = this.crewActors.filter((c) => c.data.job === 'engineer').length * 0.9;
      const targetSpeed = !this.anchorDropped && hasSail && this.sailOpen ? 6.2 + engineerBonus : 0;

      // Regenerate passive station timers (Purifier distills over 22s; Crop Plot grows over 28s)
      for (const b of this.blocks.values()) {
        if (b.type === 'purifier') {
          const cur = b.meta?.waterCharge ?? 1;
          if (cur < 1) {
            b.meta = { ...(b.meta || {}), waterCharge: Math.min(1, cur + dt / 22) };
          }
        } else if (b.type === 'crop_plot') {
          const cur = b.meta?.cropGrowth ?? 1;
          if (cur < 1) {
            b.meta = { ...(b.meta || {}), cropGrowth: Math.min(1, cur + dt / 28) };
          }
        }
      }

      if (this.steering) {
        const turnInput = (this.keys.has(this.settings.keybinds.left) ? 1 : 0) - (this.keys.has(this.settings.keybinds.right) ? 1 : 0);
        this.raftYaw += turnInput * 0.85 * dt;
        // Realistic sailing heel: raft tilts gently outward when turning under speed
        if (turnInput !== 0 && this.raftSpeed > 0.6) {
          this.raftRollVel += turnInput * 0.45 * Math.min(1, this.raftSpeed / 4.5) * dt;
        }
        if (this.keys.has(this.settings.keybinds.forward)) {
          this.anchorDropped = false;
          this.sailOpen = true;
        }
        if (this.keys.has(this.settings.keybinds.backward)) this.sailOpen = false;
      }

      this.raftSpeed = THREE.MathUtils.damp(this.raftSpeed, targetSpeed, this.anchorDropped ? 5.5 : 1.5, dt);
      const prevRaftX = this.raftPos.x;
      const prevRaftZ = this.raftPos.z;
      this.raftPos.x += Math.sin(this.raftYaw) * this.raftSpeed * dt;
      this.raftPos.z -= Math.cos(this.raftYaw) * this.raftSpeed * dt;

      // Sample ocean waves at 4 hull corners for realistic spring-damped heave, pitch & roll
      const span = 2.6;
      const cosY = Math.cos(this.raftYaw);
      const sinY = Math.sin(this.raftYaw);
      const sampleCorner = (lx: number, lz: number) =>
        sampleWaveHeight(
          this.raftPos.x + lx * cosY + lz * sinY,
          this.raftPos.z - lx * sinY + lz * cosY,
          this.elapsed,
          this.stormFactor,
        );
      const hFL = sampleCorner(-span, -span);
      const hFR = sampleCorner(span, -span);
      const hBL = sampleCorner(-span, span);
      const hBR = sampleCorner(span, span);

      const targetHeave = (hFL + hFR + hBL + hBR) * 0.25;
      const targetPitch = Math.atan2(((hBL + hBR) - (hFL + hFR)) * 0.5, span * 2) * 0.58;
      const targetRoll = Math.atan2(((hFL + hBL) - (hFR + hBR)) * 0.5, span * 2) * 0.58;

      this.raftHeaveVel += ((targetHeave - this.raftHeaveY) * 20 - this.raftHeaveVel * 5.6) * dt;
      this.raftHeaveY += this.raftHeaveVel * dt;
      this.raftPitchVel += ((targetPitch - this.raftPitch) * 14 - this.raftPitchVel * 4.8) * dt;
      this.raftPitch += this.raftPitchVel * dt;
      this.raftRollVel += ((targetRoll - this.raftRoll) * 14 - this.raftRollVel * 4.8) * dt;
      this.raftRoll += this.raftRollVel * dt;

      this.raftPos.y = this.raftHeaveY;
      this.raftGroup.position.copy(this.raftPos);
      this.raftGroup.rotation.set(this.raftPitch, this.raftYaw, this.raftRoll);

      // Wake spray foam trail behind stern when sailing
      if (this.raftSpeed > 1.4) {
        this.wakeSpawnTimer -= dt;
        if (this.wakeSpawnTimer <= 0) {
          this.wakeSpawnTimer = 0.14;
          const stern = new THREE.Vector3(
            this.raftPos.x - Math.sin(this.raftYaw) * 2.4 + (Math.random() - 0.5) * 2.2,
            this.raftPos.y + 0.08,
            this.raftPos.z + Math.cos(this.raftYaw) * 2.4 + (Math.random() - 0.5) * 2.2,
          );
          this.spawnBurst(stern, 0xe8f9ff, 3);
        }
      }

      // Carry player along with moving raft when standing on it
      if (this.isPointOverRaft(this.playerPos.x, this.playerPos.z) && !this.underwater) {
        this.playerPos.x += this.raftPos.x - prevRaftX;
        this.playerPos.z += this.raftPos.z - prevRaftZ;
      }

      // Animate flames, billowing sails & swaying raft crop planters
      for (const m of this.blockMeshes.values()) {
        const flame = m.getObjectByName('animated_flame');
        if (flame) {
          flame.scale.set(
            0.9 + Math.sin(this.elapsed * 14) * 0.14,
            0.85 + Math.cos(this.elapsed * 19) * 0.22,
            0.9 + Math.sin(this.elapsed * 14) * 0.14,
          );
        }
        const sail = m.getObjectByName('sail_cloth');
        if (sail) {
          sail.scale.z = this.sailOpen ? 1.15 + Math.sin(this.elapsed * 3.5) * 0.12 : 0.22;
        }
        const crop = m.getObjectByName('crop_crown');
        if (crop) {
          const gust = 1 + this.stormFactor * 1.4;
          crop.rotation.z = Math.sin(this.elapsed * 1.7 + m.position.x) * 0.07 * gust;
          crop.rotation.x = Math.cos(this.elapsed * 1.3 + m.position.z) * 0.05 * gust;
        }
      }
    }

    if (this.screen !== 'playing' || this.paused || this.modalOpen) return;
    if (this.mode === 'tdm' && this.tdmState && (this.tdmState.respawnTimer > 0 || this.tdmState.matchOver)) return;

    // 2. Gather input (desktop keyboard + mobile joystick)
    let moveF = 0;
    let moveR = 0;
    if (!this.steering) {
      if (this.keys.has(this.settings.keybinds.forward) || this.settings.autoRun) moveF += 1;
      if (this.keys.has(this.settings.keybinds.backward)) moveF -= 1;
      if (this.keys.has(this.settings.keybinds.right)) moveR += 1;
      if (this.keys.has(this.settings.keybinds.left)) moveR -= 1;
      moveF += this.mobileMove.y;
      moveR += this.mobileMove.x;
    }
    const len = Math.hypot(moveF, moveR);
    if (len > 1) {
      moveF /= len;
      moveR /= len;
    }

    const exhausted = this.mode === 'survival' && (this.hunger < 15 || this.thirst < 15 || this.stamina < 8);
    const sprinting = !exhausted && (this.keys.has(this.settings.keybinds.sprint) || this.mobileSprint) && this.stamina > 8 && moveF > 0.2;
    const crouching = this.keys.has(this.settings.keybinds.crouch);

    // Lean Q/E
    const targetLean = (this.keys.has('KeyQ') ? 0.075 : 0) - (this.keys.has('KeyE') ? 0.075 : 0);
    this.leanAngle = THREE.MathUtils.damp(this.leanAngle, targetLean, 10, dt);

    _forward.set(-Math.sin(this.playerYaw), 0, -Math.cos(this.playerYaw));
    _right.set(Math.cos(this.playerYaw), 0, -Math.sin(this.playerYaw));

    // Crouch-slide impulse when tapping Crouch while sprinting on ground
    if (this.slideTimer > 0) {
      this.slideTimer = Math.max(0, this.slideTimer - dt);
      const slideSpd = 10.6 * (0.45 + 0.55 * (this.slideTimer / 0.45));
      this.playerVel.x = THREE.MathUtils.damp(this.playerVel.x, this.slideDir.x * slideSpd, 10, dt);
      this.playerVel.z = THREE.MathUtils.damp(this.playerVel.z, this.slideDir.z * slideSpd, 10, dt);
    } else {
      const fatigueScale = exhausted ? 0.8 : 1.0;
      const speed = (this.flying
        ? (sprinting ? 22 : 12)
        : this.underwater
          ? (sprinting ? 6.0 : 4.1)
          : crouching
            ? 3.1
            : sprinting
              ? 8.3
              : 5.4) * fatigueScale;

      _vec3A.set(0, 0, 0).addScaledVector(_forward, moveF * speed).addScaledVector(_right, moveR * speed);
      this.playerVel.x = THREE.MathUtils.damp(this.playerVel.x, _vec3A.x, this.onGround ? 12 : 5.5, dt);
      this.playerVel.z = THREE.MathUtils.damp(this.playerVel.z, _vec3A.z, this.onGround ? 12 : 5.5, dt);
    }

    // Coyote time & jump buffer timers for ultra-responsive platforming physics
    if (this.onGround) this.coyoteTimer = 0.12;
    else this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    if (this.jumpBufferTimer > 0) this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);

    // Compute exact support surface height (Raft tiles / TDM arena / Procedural Islands / Enterable Houses)
    const waveAtPlayer = sampleWaveHeight(this.playerPos.x, this.playerPos.z, this.elapsed, this.stormFactor);
    const supportY = this.getSupportSurfaceHeight(this.playerPos.x, this.playerPos.y, this.playerPos.z);

    if (this.flying && this.mode === 'sandbox') {
      let flyY = 0;
      if (this.keys.has(this.settings.keybinds.jump)) flyY += 10;
      if (crouching) flyY -= 10;
      this.playerVel.y = THREE.MathUtils.damp(this.playerVel.y, flyY, 10, dt);
      this.playerPos.addScaledVector(this.playerVel, dt);
      this.onGround = false;
      this.underwater = false;
      this.wasInWater = false;
      this.peakAirFallSpeed = 0;
    } else {
      const wasOnGround = this.onGround;
      const inWater = supportY < waveAtPlayer - 0.15 && this.playerPos.y < waveAtPlayer + 0.55;
      // Plunge splash impulse when jumping/diving from air into ocean waves (water cushions fall safely!)
      if (inWater && !this.wasInWater && this.playerVel.y < -4.2) {
        this.audio.playSplash();
        this.spawnBurst(new THREE.Vector3(this.playerPos.x, waveAtPlayer + 0.15, this.playerPos.z), 0xdbf5ff, 14);
        this.playerVel.y *= 0.36;
        this.peakAirFallSpeed = 0;
      }
      this.wasInWater = inWater;
      this.underwater = this.playerPos.y < waveAtPlayer - 0.35;
      this.audio.setUnderwater(this.underwater);

      if (inWater) {
        // Swimming & diving buoyancy with hydrodynamic drag + realistic ocean wave current drift
        const buoyTarget = waveAtPlayer + 0.32;
        if (this.keys.has(this.settings.keybinds.jump)) {
          this.playerVel.y = THREE.MathUtils.damp(this.playerVel.y, 4.8, 7, dt);
        } else if (crouching) {
          this.playerVel.y = THREE.MathUtils.damp(this.playerVel.y, -4.4, 7, dt);
        } else {
          const pull = (buoyTarget - this.playerPos.y) * 4.5;
          this.playerVel.y = THREE.MathUtils.damp(this.playerVel.y, THREE.MathUtils.clamp(pull, -3.5, 4.5), 5, dt);
        }
        // Subtle real-life ocean swell current drift (stronger during storms)
        const currentStr = 0.25 + this.stormFactor * 1.15;
        this.playerPos.x += Math.cos(this.elapsed * 0.4) * currentStr * dt;
        this.playerPos.z += Math.sin(this.elapsed * 0.32) * currentStr * dt;

        // Surface swimming stroke splash ripples
        if (!this.underwater && Math.hypot(moveF, moveR) > 0.25) {
          this.swimSplashTimer -= dt;
          if (this.swimSplashTimer <= 0) {
            this.swimSplashTimer = sprinting ? 0.38 : 0.58;
            this.audio.playFootstep('water');
            this.spawnBurst(new THREE.Vector3(this.playerPos.x, waveAtPlayer + 0.08, this.playerPos.z), 0xdbf5ff, 3);
          }
        }
        this.onGround = false;
        this.peakAirFallSpeed = 0;
      } else {
        this.playerVel.y -= 21.5 * dt;
        if (!this.onGround && this.playerVel.y < -this.peakAirFallSpeed) {
          this.peakAirFallSpeed = -this.playerVel.y;
        }
      }

      this.playerPos.addScaledVector(this.playerVel, dt);

      // Solid horizontal collision push-out against raft walls/stations & island structures/obstacles
      if (this.mode !== 'tdm') {
        this.resolveRaftCollisions(this.playerPos);
        this.worldStreamer.resolveObstacleCollisions(this.playerPos, 0.48);
      }

      // Ground / Raft Floor / House Floor collision
      const eyeH = crouching || this.slideTimer > 0 ? 1.12 : 1.68;
      const minFootY = supportY;
      if (this.playerPos.y - eyeH <= minFootY && supportY > -8) {
        this.playerPos.y = minFootY + eyeH;
        if (this.playerVel.y < 0) this.playerVel.y = 0;
        this.onGround = true;

        // Realistic landing impact knee-dip + cliff/tower fall damage
        if (!wasOnGround && this.peakAirFallSpeed > 5.0) {
          const impact = this.peakAirFallSpeed;
          this.landDip = Math.min(0.28, impact * 0.017);
          if (impact > 13.5) {
            this.audio.playHeavyLand();
            this.screenShake = Math.max(this.screenShake, Math.min(0.26, (impact - 12) * 0.03));
            if (this.mode !== 'sandbox' && this.mode !== 'tdm') {
              const fallDmg = Math.round((impact - 12.5) * 6.5);
              if (fallDmg > 0) {
                this.damagePlayer(fallDmg, 'Hard Fall');
                this.showToast(`Hard landing! -${fallDmg} HP`);
              }
            }
          } else {
            const onWood =
              this.isPointOverRaft(this.playerPos.x, this.playerPos.z) ||
              this.worldStreamer.getStructureFloorHeightAt(this.playerPos.x, this.playerPos.y, this.playerPos.z) > -8;
            this.audio.playFootstep(onWood ? 'wood' : 'sand');
          }
        }
        this.peakAirFallSpeed = 0;
      } else {
        this.onGround = false;
      }

      // Execute buffered jump on landing or within coyote grace window (uses stamina)
      if (this.jumpBufferTimer > 0 && (this.onGround || this.coyoteTimer > 0)) {
        this.playerVel.y = 8.4;
        this.onGround = false;
        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
        if (this.mode !== 'sandbox') {
          this.stamina = Math.max(0, this.stamina - 9);
        }
      }

      // Clamp seafloor
      if (this.playerPos.y < -14) {
        this.playerPos.y = -14;
        this.playerVel.y = Math.max(0, this.playerVel.y);
      }

      // TDM arena bounds
      if (this.mode === 'tdm') {
        this.playerPos.x = THREE.MathUtils.clamp(this.playerPos.x, -13, 13);
        this.playerPos.z = THREE.MathUtils.clamp(this.playerPos.z, -29, 29);
      }
    }

    // Stamina, Oxygen, Hunger, Thirst (with realistic exertion & rain hydration relief)
    const swimmingFast = this.wasInWater && sprinting;
    if ((sprinting || swimmingFast) && this.mode !== 'sandbox') {
      this.stamina = Math.max(0, this.stamina - (swimmingFast ? 20 : 16) * dt);
    } else {
      const standingStill = Math.hypot(moveF, moveR) < 0.1;
      const regenRate = exhausted ? 14 : standingStill ? 28 : 19;
      this.stamina = Math.min(100, this.stamina + regenRate * dt);
    }

    if (this.underwater && this.mode !== 'sandbox') {
      this.oxygen = Math.max(0, this.oxygen - 9 * dt);
    } else {
      this.oxygen = Math.min(100, this.oxygen + 28 * dt);
    }

    if (this.mode === 'survival') {
      const exertionMult = sprinting ? 1.45 : this.wasInWater ? 1.25 : 1.0;
      const rainRelief = (this.weather === 'rain' || this.weather === 'storm') ? 0.45 : 1.0;
      this.hunger = Math.max(0, this.hunger - 0.32 * exertionMult * dt);
      this.thirst = Math.max(0, this.thirst - 0.45 * exertionMult * rainRelief * dt);
    }

    // Pulsed hazard ticks so drowning, starvation, and dehydration are genuinely lethal without buzzing damage audio
    const isDrowning = this.underwater && this.mode !== 'sandbox' && this.oxygen <= 0;
    const isStarving = this.mode === 'survival' && (this.hunger <= 0 || this.thirst <= 0);
    if (isDrowning || isStarving) {
      this.survivalHazardTimer -= dt;
      if (this.survivalHazardTimer <= 0) {
        if (isDrowning) {
          this.survivalHazardTimer = 1.1;
          this.damagePlayer(8, 'Drowning');
        } else {
          this.survivalHazardTimer = 2.0;
          const cause = this.thirst <= 0 ? 'Dehydration' : 'Starvation';
          this.damagePlayer(4, cause);
        }
      }
    } else {
      this.survivalHazardTimer = Math.min(this.survivalHazardTimer, 0.35);
    }

    // Surface-accurate footsteps synchronized to walking/sprinting cadence
    const movingHoriz = Math.hypot(this.playerVel.x, this.playerVel.z);
    if (this.onGround && movingHoriz > 1.2 && this.slideTimer <= 0) {
      this.stepTimer -= dt;
      if (this.stepTimer <= 0) {
        this.stepTimer = sprinting ? 0.31 : crouching ? 0.62 : 0.46;
        const wading = this.playerPos.y - 1.65 < waveAtPlayer + 0.18;
        const onWood =
          this.isPointOverRaft(this.playerPos.x, this.playerPos.z) ||
          this.worldStreamer.getStructureFloorHeightAt(this.playerPos.x, this.playerPos.y, this.playerPos.z) > -8;
        this.audio.playFootstep(wading ? 'water' : onWood ? 'wood' : 'sand', sprinting);
      }
    } else {
      this.stepTimer = Math.min(this.stepTimer, 0.12);
    }

    // Camera position + subtle walk bob + organic idle breathing + knee landing dip + impact shake
    if (this.onGround && movingHoriz > 0.8 && this.settings.cameraBob && this.slideTimer <= 0) {
      this.bobPhase += dt * (sprinting ? 12.5 : 8.5);
    }
    this.landDip = THREE.MathUtils.damp(this.landDip, 0, 12, dt);
    const breathAmp = exhausted ? 0.022 : 0.011;
    const breathSpeed = exhausted ? 3.2 : 1.75;
    const breathY = this.settings.cameraBob ? Math.sin(this.elapsed * breathSpeed) * breathAmp : 0;
    const bobY = this.settings.cameraBob && this.onGround && this.slideTimer <= 0 ? Math.sin(this.bobPhase) * 0.055 * Math.min(1, movingHoriz / 5) : 0;
    const shakeX = this.screenShake > 0 ? (Math.random() - 0.5) * this.screenShake : 0;
    const shakeY = this.screenShake > 0 ? (Math.random() - 0.5) * this.screenShake : 0;
    this.screenShake = Math.max(0, this.screenShake - dt * 1.4);

    this.camera.position.set(this.playerPos.x + shakeX, this.playerPos.y + bobY + breathY - this.landDip + shakeY, this.playerPos.z);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(this.playerPitch, this.playerYaw, this.leanAngle);

    // Animate held viewmodel with realistic damped turn inertia & breathing weight
    const dYaw = THREE.MathUtils.clamp(this.playerYaw - this.prevCamYaw, -0.15, 0.15);
    const dPitch = THREE.MathUtils.clamp(this.playerPitch - this.prevCamPitch, -0.15, 0.15);
    this.prevCamYaw = this.playerYaw;
    this.prevCamPitch = this.playerPitch;
    this.swayLagX = THREE.MathUtils.damp(this.swayLagX, dYaw * 0.65, 11, dt);
    this.swayLagY = THREE.MathUtils.damp(this.swayLagY, dPitch * 0.55, 11, dt);

    if (this.swingAnim > 0) this.swingAnim = Math.max(0, this.swingAnim - dt * 4.5);
    const swingCurve = Math.sin(this.swingAnim * Math.PI);
    this.viewmodelAnchor.position.set(
      0.42 - swingCurve * 0.14 - this.swayLagX * 0.25,
      -0.36 + bobY * 0.5 + breathY * 0.8 - this.landDip * 0.3 - swingCurve * 0.12 - this.swayLagY * 0.2,
      -0.62 - swingCurve * 0.22,
    );
    this.viewmodelAnchor.rotation.set(-swingCurve * 0.65 - this.swayLagY * 0.35, swingCurve * 0.2 - this.swayLagX * 0.45, 0);

    // Sync to multiplayer server if online
    if (this.mpClient.isConnected()) {
      this.mpClient.sendPlayerState({
        x: this.playerPos.x,
        y: this.playerPos.y - 1.65,
        z: this.playerPos.z,
        yaw: this.playerYaw,
        pitch: this.playerPitch,
        anim: movingHoriz > 0.6 ? 'walk' : 'idle',
        heldItem: this.hotbar[this.hotbarIndex]?.itemId || 'hook',
        hp: this.hp,
      });
    }
  }

  private resolveRaftCollisions(worldPos: THREE.Vector3) {
    _vec3B.copy(worldPos);
    this.raftGroup.worldToLocal(_vec3B);
    const footY = _vec3B.y - 1.55;
    const pRad = 0.42;
    let moved = false;

    for (const b of this.blocks.values()) {
      const baseY = b.gy * RAFT_STORY_HEIGHT;
      if (footY > baseY + RAFT_STORY_HEIGHT - 0.2 || footY + 1.6 < baseY + 0.15) continue;

      const bx = b.gx * RAFT_TILE_SIZE;
      const bz = b.gz * RAFT_TILE_SIZE;
      const dx = _vec3B.x - bx;
      const dz = _vec3B.z - bz;
      if (Math.abs(dx) > RAFT_TILE_SIZE || Math.abs(dz) > RAFT_TILE_SIZE) continue;

      if (b.type === 'wall' || b.type === 'window_wall' || b.type === 'door_wall' || b.type === 'railing') {
        if (b.type === 'railing' && footY > baseY + 0.92) continue;
        // Rotate player offset into block's unrotated local frame
        const ang = -b.rot * (Math.PI / 2);
        const c = Math.cos(ang);
        const s = Math.sin(ang);
        const rx = dx * c - dz * s;
        const rz = dx * s + dz * c;

        // Wall slab lies along local z = -RAFT_TILE_SIZE / 2 + 0.12
        const wallZ = -RAFT_TILE_SIZE * 0.5 + 0.12;
        const halfThick = 0.14 + pRad;
        const halfWidth = RAFT_TILE_SIZE * 0.5;

        if (Math.abs(rx) < halfWidth + pRad * 0.5 && Math.abs(rz - wallZ) < halfThick) {
          // Leave doorway center cleanly walkable!
          if (b.type === 'door_wall' && Math.abs(rx) < 0.52) continue;
          const pushZ = rz >= wallZ ? wallZ + halfThick : wallZ - halfThick;
          const invC = Math.cos(-ang);
          const invS = Math.sin(-ang);
          _vec3B.x = bx + (rx * invC - pushZ * invS);
          _vec3B.z = bz + (rx * invS + pushZ * invC);
          moved = true;
        }
      } else if (
        b.type === 'campfire' ||
        b.type === 'purifier' ||
        b.type === 'chest' ||
        b.type === 'crafting_table' ||
        b.type === 'cannon' ||
        b.type === 'wheel' ||
        b.type === 'crop_plot'
      ) {
        const colRad = b.type === 'crop_plot' ? 0.85 : 0.62;
        const minD = colRad + pRad;
        const distSq = dx * dx + dz * dz;
        if (distSq < minD * minD && distSq > 0.0001) {
          const d = Math.sqrt(distSq);
          const push = minD - d;
          _vec3B.x += (dx / d) * push;
          _vec3B.z += (dz / d) * push;
          moved = true;
        }
      }
    }

    if (moved) {
      this.raftGroup.localToWorld(_vec3B);
      worldPos.x = _vec3B.x;
      worldPos.z = _vec3B.z;
    }
  }

  private isOverTDMDeck(wx: number, wz: number): boolean {
    const onBlue = Math.abs(wx) <= 8.6 && wz >= -29.4 && wz <= -18.4;
    const onRed = Math.abs(wx) <= 8.6 && wz >= 18.4 && wz <= 29.4;
    const onMid = Math.abs(wx) <= 6.6 && Math.abs(wz) <= 6.6;
    const onCenterBridge = Math.abs(wx) <= 1.95 && Math.abs(wz) <= 19.6;
    const onSideBridge = Math.abs(Math.abs(wx) - 11) <= 1.35 && Math.abs(wz) <= 19.0;
    return onBlue || onRed || onMid || onCenterBridge || onSideBridge;
  }

  private isPointOverRaft(wx: number, wz: number): boolean {
    _vec3B.set(wx, this.raftPos.y, wz);
    this.raftGroup.worldToLocal(_vec3B);
    const gx = Math.round(_vec3B.x / RAFT_TILE_SIZE);
    const gz = Math.round(_vec3B.z / RAFT_TILE_SIZE);
    return this.blocks.has(`${gx},0,${gz},foundation`);
  }

  private getSupportSurfaceHeight(wx: number, wy: number, wz: number): number {
    if (this.mode === 'tdm') {
      // TDM platforms & bridges sit at Y = 0.5
      if (this.isOverTDMDeck(wx, wz)) return 0.5;
      return -10;
    }

    let bestY = Math.max(
      this.worldStreamer.getTerrainHeightAt(wx, wz),
      this.worldStreamer.getStructureFloorHeightAt(wx, wy, wz),
    );

    // Check raft foundations, stairs, and upper story roofs
    _vec3B.set(wx, wy, wz);
    this.raftGroup.worldToLocal(_vec3B);
    const gx = Math.round(_vec3B.x / RAFT_TILE_SIZE);
    const gz = Math.round(_vec3B.z / RAFT_TILE_SIZE);
    const footLocalY = _vec3B.y - 1.55;

    for (let gy = 0; gy <= 4; gy++) {
      if (gy === 0 && this.blocks.has(`${gx},0,${gz},foundation`)) {
        const deckWorldY = this.raftPos.y + 0.26;
        if (deckWorldY > bestY) bestY = deckWorldY;
      }
      if (this.blocks.has(`${gx},${gy},${gz},roof`)) {
        const roofWorldY = this.raftPos.y + gy * RAFT_STORY_HEIGHT + 0.22;
        if (footLocalY >= gy * RAFT_STORY_HEIGHT - 0.55 && roofWorldY > bestY) {
          bestY = roofWorldY;
        }
      }
      const stair = this.blocks.get(`${gx},${gy},${gz},stairs`);
      if (stair) {
        const localFrac = THREE.MathUtils.clamp(0.5 - (_vec3B.z - gz * RAFT_TILE_SIZE) / RAFT_TILE_SIZE, 0, 1);
        const stairWorldY = this.raftPos.y + gy * RAFT_STORY_HEIGHT + localFrac * RAFT_STORY_HEIGHT + 0.25;
        if (stairWorldY > bestY) bestY = stairWorldY;
      }
      if (this.blocks.has(`${gx},${gy},${gz},watchtower`)) {
        const towerTopY = this.raftPos.y + gy * RAFT_STORY_HEIGHT + RAFT_STORY_HEIGHT * 1.45 + 0.22;
        if (footLocalY >= gy * RAFT_STORY_HEIGHT + 0.8 && towerTopY > bestY) {
          bestY = towerTopY;
        }
      }
    }

    return bestY;
  }

  private updateInteractPrompt() {
    if (this.screen !== 'playing' || this.mode === 'tdm') {
      this.interactPrompt = null;
      return;
    }
    if (this.steering) {
      this.interactPrompt = 'Steering Raft — [A/D] Turn · [W/S] Sail · [F] Release Helm';
      return;
    }
    _vec3A.copy(this.playerPos);
    this.raftGroup.worldToLocal(_vec3A);
    const nowMs = performance.now();
    for (const b of this.blocks.values()) {
      const def = BUILD_PIECE_MAP[b.type];
      if (!def.isStation) continue;
      const d = Math.hypot(
        b.gx * RAFT_TILE_SIZE - _vec3A.x,
        b.gy * RAFT_STORY_HEIGHT + 0.8 - _vec3A.y,
        b.gz * RAFT_TILE_SIZE - _vec3A.z,
      );
      if (d < 3.4) {
        const waterPct = Math.floor((b.meta?.waterCharge ?? 1) * 100);
        const cropPct = Math.floor((b.meta?.cropGrowth ?? 1) * 100);
        const cdRem = Math.max(0, Math.ceil(((b.meta?.cooldownUntil ?? 0) - nowMs) / 1000));
        const verbs: Partial<Record<BuildPieceType, string>> = {
          campfire: '[F] Grill Raw Fish',
          purifier:
            this.mode === 'sandbox' || waterPct >= 100
              ? '[F] Collect Purified Water'
              : `Water Purifier Distilling (${waterPct}%)`,
          crop_plot:
            this.mode === 'sandbox' || cropPct >= 100
              ? '[F] Harvest Fresh Coconuts'
              : `Palm Crop Growing (${cropPct}%)`,
          sail: this.sailOpen ? '[F] Furl Wind Sail' : '[F] Unfurl Wind Sail',
          anchor: this.anchorDropped ? '[F] Raise Iron Anchor' : '[F] Drop Iron Anchor',
          wheel: '[F] Take the Ship Helm',
          cannon:
            this.mode === 'sandbox' || cdRem <= 0
              ? '[F] Fire Deck Harpoon Cannon (1 Lead Shot)'
              : `Cannon Reloading (${cdRem}s)`,
          trophy_pedestal:
            this.mode === 'sandbox' || cdRem <= 0
              ? '[F] Boss Trophy Altar — Captain Rally (+HP & Stamina)'
              : `Boss Trophy Altar Recharging (${cdRem}s)`,
          crafting_table: '[F] Open Crafting Bench',
          chest: '[F] Open Storage Chest',
        };
        this.interactPrompt = verbs[b.type] || `[F] Use ${def.name}`;
        return;
      }
    }

    const worldInter = this.worldStreamer.findNearbyInteractable(this.playerPos.x, this.playerPos.y, this.playerPos.z);
    if (worldInter?.type === 'structure_chest') {
      this.interactPrompt = `[F] Open ${worldInter.chest.label}`;
      return;
    }
    if (worldInter?.type === 'survivor') {
      this.interactPrompt = `[F] Hire ${worldInter.island.survivor?.name ?? 'Sailor'} (65g)`;
      return;
    }
    if (worldInter?.type === 'treasure') {
      this.interactPrompt = '[F] Open Sunken Reef Treasure Chest';
      return;
    }

    // Check if aiming at a choppable island tree
    this.camera.getWorldDirection(_forward);
    const aimedTree = this.worldStreamer.findAimedTree(this.camera.position, _forward, 5.5);
    if (aimedTree) {
      const pct = Math.max(1, Math.ceil((aimedTree.tree.hp / aimedTree.tree.maxHp) * 100));
      this.interactPrompt = `[Click] Chop Palm Tree (${pct}%)`;
      return;
    }

    for (const d of this.debrisList) {
      if (Math.hypot(d.x - this.playerPos.x, d.z - this.playerPos.z) < 4.0) {
        this.interactPrompt = '[F] Pick up floating salvage';
        return;
      }
    }

    this.interactPrompt = null;
  }

  // ==================== MULTIPLAYER HANDLERS ====================

  private clearRemoteAvatars() {
    for (const a of this.remoteAvatars.values()) this.scene.remove(a.mesh);
    this.remoteAvatars.clear();
  }

  private handleMpInit(payload: RoomInitPayload) {
    this.mpSelfId = payload.selfId;
    this.seed = payload.room.seed;
    this.worldStreamer.setSeed(this.seed);
    this.clearRaftBlocks();
    for (const b of payload.blocks) {
      this.placeBlockDirect(b.gx, b.gy, b.gz, b.type, b.rot, false);
    }
    this.clearRemoteAvatars();
    for (const p of payload.players) {
      if (p.id !== this.mpSelfId) this.addRemoteAvatar(p);
    }
    this.mpRoomInfo = {
      id: payload.room.id,
      name: payload.room.name,
      code: payload.room.code,
      isPrivate: payload.room.isPrivate,
      playerCount: payload.players.length,
      maxPlayers: payload.room.maxPlayers,
      isHost: payload.room.hostId === payload.selfId,
      locked: payload.room.locked,
      allowBuild: payload.room.allowBuild,
      allowPvp: payload.room.allowPvp,
      connected: true,
    };
    for (const msg of payload.chat) this.cb.onChatMessage(msg);
    this.showToast(`Boarded ${payload.room.name}${payload.room.code ? ` (Code: ${payload.room.code})` : ''}`);
    this.pushHudNow();
  }

  private addRemoteAvatar(p: RemotePlayerData) {
    if (this.remoteAvatars.has(p.id)) return;
    const mesh = buildHumanoidMesh({
      skinColor: '#dfb18d',
      outfitColor: p.color || '#2a6f97',
      hatColor: '#1d3557',
    });
    mesh.position.set(p.x, p.y, p.z);
    this.scene.add(mesh);
    this.remoteAvatars.set(p.id, {
      data: p,
      mesh,
      targetPos: new THREE.Vector3(p.x, p.y, p.z),
      targetYaw: p.yaw,
    });
  }

  private handleMpPlayerJoined(player: RemotePlayerData, count: number) {
    if (player.id !== this.mpSelfId) {
      this.addRemoteAvatar(player);
      this.audio.playPlayerJoin();
    }
    if (this.mpRoomInfo) this.mpRoomInfo = { ...this.mpRoomInfo, playerCount: count };
    this.pushHudNow();
  }

  private handleMpPlayerMoved(player: RemotePlayerData) {
    const av = this.remoteAvatars.get(player.id);
    if (!av) {
      if (player.id !== this.mpSelfId) this.addRemoteAvatar(player);
      return;
    }
    av.data = player;
    av.targetPos.set(player.x, player.y, player.z);
    av.targetYaw = player.yaw;
  }

  private handleMpPlayerLeft(playerId: string, count: number) {
    const av = this.remoteAvatars.get(playerId);
    if (av) {
      this.scene.remove(av.mesh);
      this.remoteAvatars.delete(playerId);
    }
    if (this.mpRoomInfo) this.mpRoomInfo = { ...this.mpRoomInfo, playerCount: count };
    this.pushHudNow();
  }

  public sendChatMessage(text: string, channel: 'global' | 'team' = 'global') {
    if (this.mpClient.isConnected()) {
      this.mpClient.sendChat(text, channel);
    } else {
      // Local echo in single-player/offline mode
      this.cb.onChatMessage({
        id: `local-${Date.now()}`,
        senderId: 'self',
        senderName: this.playerName,
        channel,
        text,
        ts: Date.now(),
      });
    }
  }

  public updateHostRoomConfig(cfg: { locked?: boolean; allowBuild?: boolean; allowPvp?: boolean }) {
    this.mpClient.sendRoomConfig(cfg);
  }

  // ==================== SANDBOX & SETTINGS CONTROLS ====================

  public setWeather(w: WeatherType) {
    this.weather = w;
    this.audio.setWeather(w);
    if (w === 'storm') this.audio.playThunder();
    this.pushHudNow();
  }

  public async loadCustomSounds(): Promise<Record<string, string>> {
    return this.audio.loadCustomSoundsFromStorage();
  }

  public getCustomSoundNames(): Record<string, string> {
    return this.audio.getCustomSoundNames();
  }

  public async uploadCustomSound(key: SoundSlotKey, file: File): Promise<{ ok: boolean; error?: string }> {
    return this.audio.setCustomSound(key, file);
  }

  public async uploadCustomSoundBatch(files: FileList | File[]) {
    return this.audio.setCustomSoundBatch(files);
  }

  public async removeCustomSound(key: SoundSlotKey): Promise<void> {
    await this.audio.removeCustomSound(key);
  }

  public async clearCustomSounds(): Promise<void> {
    await this.audio.clearCustomSounds();
  }

  public previewSound(key: SoundSlotKey): void {
    this.audio.previewSound(key);
  }

  public setTimeOfDay(t: number) {
    this.timeOfDay = ((t % 1) + 1) % 1;
    this.pushHudNow();
  }

  public toggleFlight() {
    if (this.mode !== 'sandbox') return;
    this.flying = !this.flying;
    this.showToast(this.flying ? 'Creative Flight enabled (Space up / C down)' : 'Creative Flight disabled');
    this.pushHudNow();
  }

  public spawnSandboxIsland() {
    if (this.mode !== 'sandbox') return;
    const isl = this.worldStreamer.spawnSandboxIslandNear(this.playerPos.x, this.playerPos.z);
    this.showToast(`Spawned ${isl.name} (${isl.biome}) off your bow!`);
    this.pushHudNow();
  }

  public applySettings(next: GameSettings) {
    this.settings = next;
    this.audio.applySettings(next);
    if (!this.isSoftwareGl) {
      const isTouchGpu = typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0);
      this.renderer.shadowMap.enabled = next.graphicsPreset !== 'low';
      const pr =
        next.graphicsPreset === 'low'
          ? 1
          : next.graphicsPreset === 'medium'
            ? Math.min(window.devicePixelRatio, 1.25)
            : Math.min(window.devicePixelRatio, isTouchGpu ? 1.5 : 2);
      this.renderer.setPixelRatio(pr);
    }
    this.pushHudNow();
  }

  public setPaused(p: boolean) {
    this.paused = p;
    this.audio.playUiClick();
    if (p) {
      this.keys.clear();
      this.exitPointerLock();
    }
    this.pushHudNow();
  }

  public setModalOpen(open: boolean) {
    this.modalOpen = open;
    this.audio.playUiClick();
    if (open) {
      this.keys.clear();
      this.exitPointerLock();
    }
  }

  public requestPointerLock() {
    if (this.screen !== 'playing' || this.paused || this.modalOpen) return;
    this.audio.unlock();
    if (this.pointerLocked || this.pointerLockPending || document.pointerLockElement === this.renderer.domElement) {
      return;
    }
    // Chromium rejects pointer lock acquisition for ~1.25s right after exiting lock; fall back cleanly to drag-look
    if (performance.now() - this.lastPointerLockExitAt < 1350) {
      return;
    }
    try {
      const maybePromise = this.renderer.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (maybePromise && typeof maybePromise.then === 'function') {
        this.pointerLockPending = true;
        maybePromise
          .catch(() => {
            // Browser cooldown or user-gesture restriction — safely ignored while drag-look remains active
          })
          .finally(() => {
            this.pointerLockPending = false;
          });
      }
    } catch {
      this.pointerLockPending = false;
    }
  }

  public exitPointerLock() {
    try {
      if (document.pointerLockElement) {
        this.lastPointerLockExitAt = performance.now();
        document.exitPointerLock();
      }
    } catch {
      // Ignore
    }
  }

  // ==================== MOBILE CONTROLS API ====================

  public setMobileMove(x: number, y: number) {
    this.mobileMove.x = THREE.MathUtils.clamp(x, -1, 1);
    this.mobileMove.y = THREE.MathUtils.clamp(y, -1, 1);
  }

  public setMobileSprint(active: boolean) {
    this.mobileSprint = active;
  }

  public addTouchLook(dx: number, dy: number) {
    if (this.screen !== 'playing' || this.paused || this.modalOpen) return;
    const sens = 0.0042 * this.settings.mouseSensitivity;
    this.playerYaw -= dx * sens;
    const inv = this.settings.invertY ? -1 : 1;
    this.playerPitch = THREE.MathUtils.clamp(this.playerPitch - dy * sens * inv, -1.42, 1.42);
  }

  public triggerJump() {
    if (this.screen !== 'playing' || this.paused || this.modalOpen) return;
    if (this.mode === 'sandbox') {
      const now = performance.now();
      if (now - this.lastSpaceTap < 290) {
        this.flying = !this.flying;
        this.pushHudNow();
      }
      this.lastSpaceTap = now;
    }
    if (this.onGround || this.coyoteTimer > 0) {
      this.playerVel.y = 8.4;
      this.onGround = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      this.audio.playJump();
    } else if (this.underwater) {
      this.playerVel.y = 5.2;
      this.audio.playSplash();
    } else {
      // Buffer jump slightly before landing
      this.jumpBufferTimer = 0.12;
    }
  }

  // ==================== QUESTS & VIEWMODEL ====================

  private advanceQuest(questId: string, delta: number) {
    const q = this.quests.find((item) => item.id === questId);
    if (!q || q.completed) return;
    q.progress = Math.min(q.target, q.progress + delta);
    if (q.progress >= q.target) {
      q.completed = true;
      this.coins += 65;
      this.audio.playQuestComplete();
      this.showToast(`Quest Complete: ${q.title}! (${q.rewardText})`);
      if (questId === 'q_salvage') this.addItem('rope', 4);
      if (questId === 'q_expand') this.addItem('scrap', 3);
      if (questId === 'q_sustain') this.addItem('fishing_rod', 1);
      if (questId === 'q_island') this.addItem('metal', 2);
      if (questId === 'q_crew') this.addItem('medkit', 2);
      if (questId === 'q_boss') this.addItem('boss_essence', 2);
    }
  }

  private refreshViewmodel() {
    const heldId = this.hotbar[this.hotbarIndex]?.itemId || '';
    if (heldId === this.currentViewmodelId) return;
    this.currentViewmodelId = heldId;
    if (this.viewmodelMesh) {
      this.viewmodelAnchor.remove(this.viewmodelMesh);
      this.viewmodelMesh = null;
    }
    if (heldId) {
      this.viewmodelMesh = buildViewmodelMesh(heldId, this.mats);
      this.viewmodelAnchor.add(this.viewmodelMesh);
    }
  }

  public showToast(msg: string) {
    this.statusToast = msg;
    this.toastTimer = 4.2;
    this.pushHudNow();
  }

  // ==================== MAIN SIMULATION LOOP ====================

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = () => {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    this.fpsAccum += rawDt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / Math.max(0.01, this.fpsAccum));
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
    } else {
      this.elapsed += dt;
      this.stepSimulation(dt);
    }

    this.renderer.render(this.scene, this.camera);

    if (now - this.lastHudPush > 110) {
      this.lastHudPush = now;
      this.pushHudNow();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private stepSimulation(dt: number) {
    if (this.actionCooldown > 0) this.actionCooldown -= dt;
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.statusToast = null;
    }

    // Dynamic day/night cycle (1 full day = ~6 minutes) & weather drift
    if (this.screen === 'playing' && !this.paused && this.mode !== 'tdm') {
      this.timeOfDay += dt / 360;
      if (this.timeOfDay >= 1) {
        this.timeOfDay -= 1;
        this.day++;
      }
      this.weatherTimer -= dt;
      if (this.weatherTimer <= 0 && this.mode === 'survival') {
        this.weatherTimer = 85 + Math.random() * 80;
        const roll = Math.random();
        this.weather = roll < 0.62 ? 'clear' : roll < 0.78 ? 'fog' : roll < 0.91 ? 'rain' : 'storm';
        if (this.weather === 'storm') {
          this.audio.playThunder();
          this.showToast('Storm front rolling in! Waves are rising.');
        }
      }
    }

    if (this.screen === 'menu') {
      // Live animated Title Screen camera panning around the sunlit wooden raft
      const camAngle = this.elapsed * 0.14;
      const rad = 16.5;
      const waveY = sampleWaveHeight(0, 0, this.elapsed, 0);
      this.raftPos.set(0, waveY, 0);
      const slope = sampleWaveSlope(0, 0, this.elapsed, 0);
      this.raftGroup.position.copy(this.raftPos);
      this.raftGroup.rotation.set(slope.pitch * 0.5, 0, slope.roll * 0.5);
      this.camera.position.set(Math.cos(camAngle) * rad, 6.2 + Math.sin(this.elapsed * 0.4) * 0.45, Math.sin(camAngle) * rad);
      this.camera.lookAt(1.2, 1.8, 0.8);
      this.viewmodelAnchor.visible = false;
      this.stormFactor = this.oceanEnv.update(this.elapsed, dt, 0.44, 'clear', this.camera.position, false, this.scene);
      this.worldStreamer.updateVegetationSway(this.elapsed, this.stormFactor);
      this.updateDebris(dt);
      this.updateShark(dt);
      this.audio.updateAmbienceState({
        screen: 'menu',
        mode: this.mode,
        weather: 'clear',
        underwater: false,
        onIsland: false,
        raftSpeed: 0,
        hasPirateRaid: false,
        hasActiveBoss: false,
        bossIsLegendary: false,
        inCombat: false,
      });
      return;
    }

    this.viewmodelAnchor.visible = true;

    this.updatePlayerAndRaft(dt);
    const activeBossRank = this.activeBoss?.def.rank;
    const bossIsLegendary =
      Boolean(this.activeBoss?.def.blueprint.featured) ||
      activeBossRank === 'Legendary' ||
      activeBossRank === 'Mythic' ||
      activeBossRank === 'Ancient' ||
      activeBossRank === 'Divine' ||
      activeBossRank === 'Ultimate';
    const onIslandLand =
      this.mode !== 'tdm' &&
      !this.isPointOverRaft(this.playerPos.x, this.playerPos.z) &&
      this.worldStreamer.getTerrainHeightAt(this.playerPos.x, this.playerPos.z) > 0.25;
    this.audio.setWeather(this.mode === 'tdm' ? 'clear' : this.weather);
    this.audio.updateAmbienceState({
      screen: this.screen,
      mode: this.mode,
      weather: this.mode === 'tdm' ? 'clear' : this.weather,
      underwater: this.underwater,
      onIsland: onIslandLand,
      raftSpeed: this.raftSpeed,
      hasPirateRaid: this.pirateShipActive || this.pirates.length > 0,
      hasActiveBoss: Boolean(this.activeBoss && !this.activeBoss.dying),
      bossIsLegendary,
      inCombat: this.sharkState === 'bite' || this.pirates.length > 0,
    });
    this.stormFactor = this.oceanEnv.update(
      this.elapsed,
      dt,
      this.mode === 'tdm' ? 0.46 : this.timeOfDay,
      this.mode === 'tdm' ? 'clear' : this.weather,
      this.camera.position,
      this.underwater,
      this.scene,
      () => this.audio.playThunder(),
    );

    if (!this.paused) {
      if (this.mode !== 'tdm') {
        this.worldStreamer.update(this.playerPos.x, this.playerPos.z, this.settings.renderDistance);
        this.worldStreamer.updateVegetationSway(this.elapsed, this.stormFactor);
        this.worldStreamer.updateFallingTrees(dt);
        // Track island discovery quest
        const discCount = this.worldStreamer.getDiscoveredIds().length;
        const islQuest = this.quests.find((q) => q.id === 'q_island');
        if (islQuest && !islQuest.completed && discCount > islQuest.progress) {
          this.advanceQuest('q_island', discCount - islQuest.progress);
        }
        this.updateDebris(dt);
        this.updateGrapplingHook(dt);
        this.updateBuildGhost();
        this.updateShark(dt);
        this.updateBoss(dt);
        this.updatePirates(dt);
        this.updateCrewAI(dt);
        this.updateInteractPrompt();
      } else {
        this.updateTDM(dt);
      }

      this.updateProjectilesAndParticles(dt);

      // Smooth remote multiplayer avatar interpolation
      for (const av of this.remoteAvatars.values()) {
        av.mesh.position.lerp(av.targetPos, Math.min(1, dt * 10));
        av.mesh.rotation.y = THREE.MathUtils.damp(av.mesh.rotation.y, av.targetYaw, 10, dt);
      }
    }
  }

  public pushHudNow() {
    let activeBossHud: ActiveBossHud | null = null;
    if (this.activeBoss) {
      activeBossHud = {
        bossId: this.activeBoss.def.id,
        name: this.activeBoss.def.name,
        title: this.activeBoss.def.title,
        rank: this.activeBoss.def.rank,
        categoryLabel: this.activeBoss.def.categoryLabel,
        arenaName: this.activeBoss.def.blueprint.arenaName,
        telegraphText: this.activeBoss.telegraphText,
        level: this.activeBoss.def.level,
        hp: Math.ceil(this.activeBoss.hp),
        maxHp: this.activeBoss.maxHp,
        phase: this.activeBoss.phase,
        phases: this.activeBoss.def.phases,
        weakness: this.activeBoss.def.weakness,
        distance: Math.round(this.activeBoss.pos.distanceTo(this.playerPos)),
      };
    }

    const pois = this.worldStreamer.getDiscoveredPOIs();
    // Include discovered boss coordinates on the map
    for (const id of this.discoveredBossIds) {
      if (this.defeatedBossIds.has(id)) continue;
      const b = getBossById(id);
      if (b) {
        pois.push({
          id: `boss-${b.id}`,
          name: `${b.name} (Lv.${b.level})`,
          type: 'boss',
          biome: b.biome,
          x: b.worldX,
          z: b.worldZ,
          radius: 12,
          bossId: b.id,
          discovered: true,
        });
      }
    }
    // Also plot the currently tracked expedition waypoint if it hasn't been discovered yet
    if (
      this.trackedBossId &&
      !this.discoveredBossIds.has(this.trackedBossId) &&
      !this.defeatedBossIds.has(this.trackedBossId)
    ) {
      const tb = getBossById(this.trackedBossId);
      if (tb) {
        pois.push({
          id: `boss-track-${tb.id}`,
          name: `Uncharted Boss Signal (Lv.${tb.level})`,
          type: 'boss',
          biome: tb.biome,
          x: tb.worldX,
          z: tb.worldZ,
          radius: 14,
          bossId: tb.id,
          discovered: false,
        });
      }
    }

    const headingDeg = (((-THREE.MathUtils.radToDeg(this.playerYaw)) % 360) + 360) % 360;

    this.cb.onHudUpdate({
      mode: this.mode,
      hp: Math.round(this.hp),
      maxHp: this.maxHp,
      hunger: Math.round(this.hunger),
      thirst: Math.round(this.thirst),
      stamina: Math.round(this.stamina),
      oxygen: Math.round(this.oxygen),
      underwater: this.underwater,
      coins: this.coins,
      day: this.day,
      timeOfDay: this.timeOfDay,
      weather: this.weather,
      headingDeg: Math.round(headingDeg),
      playerX: Math.round(this.playerPos.x),
      playerY: Math.round(this.playerPos.y),
      playerZ: Math.round(this.playerPos.z),
      raftX: Math.round(this.raftPos.x),
      raftZ: Math.round(this.raftPos.z),
      raftSpeed: Number(this.raftSpeed.toFixed(1)),
      sailOpen: this.sailOpen,
      steering: this.steering,
      flying: this.flying,
      pointerLocked: this.pointerLocked,
      hotbarIndex: this.hotbarIndex,
      hotbar: this.hotbar.map((s) => (s ? { ...s } : null)),
      inventory: this.inventory.map((s) => (s ? { ...s } : null)),
      selectedBuildPiece: this.selectedBuildPiece,
      buildMode: this.hotbar[this.hotbarIndex]?.itemId === 'hammer',
      buildRotation: this.buildRotation,
      interactPrompt: this.interactPrompt,
      statusToast: this.statusToast,
      activeBoss: activeBossHud,
      pirateAlert: this.pirateAlert,
      defeatedBossIds: Array.from(this.defeatedBossIds),
      discoveredBossIds: Array.from(this.discoveredBossIds),
      crew: this.crewActors.map((c) => ({ ...c.data })),
      pois,
      quests: this.quests.map((q) => ({ ...q })),
      raftTileCount: this.blocks.size,
      loadedChunks: this.worldStreamer.getLoadedChunkCount(),
      fps: this.currentFps,
      tdm: this.tdmState ? { ...this.tdmState, killFeed: [...this.tdmState.killFeed] } : null,
      multiplayerRoom: this.mpRoomInfo ? { ...this.mpRoomInfo } : null,
    });
  }

  // ==================== DOM EVENT LISTENERS ====================

  private onResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (this.screen !== 'playing') return;

    if (e.code === 'Escape') {
      e.preventDefault();
      if (this.modalOpen) {
        this.cb.onOpenPanel(null);
      } else {
        this.cb.onPauseToggle();
      }
      return;
    }
    if (e.code === this.settings.keybinds.inventory) {
      e.preventDefault();
      this.cb.onOpenPanel('inventory');
      return;
    }
    if (e.code === this.settings.keybinds.map) {
      e.preventDefault();
      this.cb.onOpenPanel('map');
      return;
    }
    if (e.code === this.settings.keybinds.build) {
      e.preventDefault();
      this.cb.onOpenPanel('build');
      return;
    }

    if (this.paused || this.modalOpen) return;

    if (e.code === this.settings.keybinds.jump && !e.repeat) {
      e.preventDefault();
      this.triggerJump();
    }
    if (e.code === this.settings.keybinds.crouch && !e.repeat && this.onGround && !this.underwater) {
      const horizSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
      if (horizSpeed > 6.2 && this.stamina >= 12) {
        this.slideTimer = 0.45;
        this.slideDir.set(this.playerVel.x, 0, this.playerVel.z).normalize();
        if (this.mode !== 'sandbox') this.stamina = Math.max(0, this.stamina - 12);
      }
    }
    if (e.code === this.settings.keybinds.interact && !e.repeat) {
      this.triggerInteract();
    }
    if (e.code === this.settings.keybinds.reload && !e.repeat) {
      this.triggerReload();
    }
    if (e.code.startsWith('Digit')) {
      const idx = Number(e.code.replace('Digit', '')) - 1;
      if (idx >= 0 && idx <= 8) this.selectHotbarSlot(idx);
    }
    this.keys.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onWindowBlur = () => {
    this.keys.clear();
    this.draggingLook = false;
  };

  private onPointerLockChange = () => {
    const nextLocked = document.pointerLockElement === this.renderer.domElement;
    if (this.pointerLocked && !nextLocked) {
      this.lastPointerLockExitAt = performance.now();
    }
    this.pointerLocked = nextLocked;
    this.pointerLockPending = false;
    this.pushHudNow();
  };

  private onPointerLockError = () => {
    this.pointerLockPending = false;
  };

  private onMouseMove = (e: MouseEvent) => {
    if (this.screen !== 'playing' || this.paused || this.modalOpen) return;
    if (this.pointerLocked) {
      const sens = 0.0022 * this.settings.mouseSensitivity;
      this.playerYaw -= e.movementX * sens;
      const inv = this.settings.invertY ? -1 : 1;
      this.playerPitch = THREE.MathUtils.clamp(this.playerPitch - e.movementY * sens * inv, -1.42, 1.42);
    } else if (this.draggingLook) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.addTouchLook(dx, dy);
    }
  };

  private onMouseDown = (e: MouseEvent) => {
    if (this.screen !== 'playing' || this.paused || this.modalOpen) return;
    this.audio.unlock();
    if (!this.pointerLocked) {
      this.requestPointerLock();
      this.draggingLook = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    }
    if (e.button === 0) {
      this.triggerPrimaryAction();
    } else if (e.button === 2) {
      this.triggerSecondaryAction();
    }
  };

  private onMouseUp = () => {
    this.draggingLook = false;
  };

  private onContextMenu = (e: MouseEvent) => {
    if (this.screen === 'playing') e.preventDefault();
  };

  private onWheel = (e: WheelEvent) => {
    if (this.screen !== 'playing' || this.paused || this.modalOpen) return;
    const dir = e.deltaY > 0 ? 1 : -1;
    this.selectHotbarSlot((this.hotbarIndex + dir + 9) % 9);
  };

  private onVisibilityChange = () => {
    if (document.hidden && this.screen === 'playing' && !this.paused && !this.mpClient.isConnected()) {
      this.cb.onPauseToggle();
    }
  };

  private bindEvents() {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('pointerlockerror', this.onPointerLockError);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    const dom = this.renderer.domElement;
    dom.addEventListener('mousemove', this.onMouseMove);
    dom.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    dom.addEventListener('contextmenu', this.onContextMenu);
    dom.addEventListener('wheel', this.onWheel, { passive: true });
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.mpClient.disconnect();

    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.removeEventListener('pointerlockerror', this.onPointerLockError);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    const dom = this.renderer.domElement;
    dom.removeEventListener('mousemove', this.onMouseMove);
    dom.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    dom.removeEventListener('contextmenu', this.onContextMenu);
    dom.removeEventListener('wheel', this.onWheel);

    this.clearBoss();
    disposeAllBossMaterials();
    this.clearCrew();
    this.worldStreamer.dispose();
    this.oceanEnv.dispose();
    this.mats.dispose();
    this.audio.dispose();
    this.particleGeo.dispose();
    this.hookRopeGeo.dispose();
    this.ghostMat.dispose();
    this.renderer.dispose();
    if (dom.parentElement) dom.parentElement.removeChild(dom);
  }
}
