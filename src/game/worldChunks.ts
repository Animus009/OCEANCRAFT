import * as THREE from 'three';
import {
  buildIslandChunkProps,
  buildHumanoidMesh,
  type IslandChestRecord,
  type IslandCollider,
  type IslandTreeRecord,
  type StructureBoxCollider,
  type StructureFloorPad,
} from './models';
import { generateCrewCandidate } from './data';
import { BOSS_REGISTRY } from './bosses';
import type { ProceduralMaterialBank } from './textures';
import type { CrewMember, DiscoveredPOI, IslandBiome } from './types';

export const CHUNK_SIZE = 104;

export type IslandSizeTier = 'small' | 'big' | 'massive';

const BIOME_LIST: IslandBiome[] = [
  'tropical', 'forest', 'rocky', 'volcanic', 'desert',
  'frozen', 'ancient', 'pirate', 'boss_atoll', 'legendary',
];

const ISLAND_PREFIXES = [
  'Palm', 'Coral', 'Emerald', 'Suncrest', 'Driftwood', 'Cinder', 'Sapphire',
  'Pelican', 'Starboard', 'Barnacle', 'Gale', 'Nautilus', 'Sunken', 'Golden', 'Tempest',
];
const ISLAND_SUFFIXES = [
  'Atoll', 'Cay', 'Isle', 'Shoal', 'Haven', 'Reef', 'Key', 'Spire', 'Cove', 'Outpost',
];
const MASSIVE_SUFFIXES = [
  'Continent', 'Highlands', 'Bastion', 'Stronghold', 'Archipelago', 'Sanctuary', 'Dominion',
];

export interface IslandDescriptor {
  id: string;
  cx: number;
  cz: number;
  x: number;
  z: number;
  radius: number;
  peakHeight: number;
  sizeTier: IslandSizeTier;
  biome: IslandBiome;
  name: string;
  seed: number;
  hasSurvivor: boolean;
  survivorRecruited: boolean;
  survivor?: CrewMember;
  hasTreasure: boolean;
  treasureLooted: boolean;
  treasurePos: { x: number; y: number; z: number };
}

interface LoadedChunk {
  key: string;
  cx: number;
  cz: number;
  group: THREE.Group;
  island: IslandDescriptor | null;
  colliders: IslandCollider[];
  boxColliders: StructureBoxCollider[];
  floors: StructureFloorPad[];
  trees: IslandTreeRecord[];
  chests: IslandChestRecord[];
  swayNodes: THREE.Object3D[];
  survivorMesh?: THREE.Group;
  treasureMesh?: THREE.Group;
}

export interface TreeChopResult {
  hit: boolean;
  felled: boolean;
  hitPos: THREE.Vector3;
  remainingHp: number;
  maxHp: number;
  woodYield: number;
  leafYield: number;
  coconutYield: number;
}

function hash2D(cx: number, cz: number, seed: number): number {
  let h = (cx * 374761393 + cz * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0);
}

export class WorldChunkStreamer {
  private scene: THREE.Scene;
  private mats: ProceduralMaterialBank;
  private seed: number;
  private chunks = new Map<string, LoadedChunk>();
  private persistentIslands = new Map<string, IslandDescriptor>();
  private discoveredIds = new Set<string>();
  private recruitedChunks = new Set<string>();
  private lootedTreasures = new Set<string>();
  private choppedTreeIds = new Set<string>();
  private lootedChestIds = new Set<string>();
  private worldGroup = new THREE.Group();

  constructor(scene: THREE.Scene, mats: ProceduralMaterialBank, seed: number) {
    this.scene = scene;
    this.mats = mats;
    this.seed = seed;
    this.scene.add(this.worldGroup);
  }

  public setSeed(seed: number, discoveredIds: string[] = []) {
    this.clearAll();
    this.seed = seed;
    this.discoveredIds = new Set(discoveredIds);
    this.choppedTreeIds.clear();
    this.lootedChestIds.clear();
  }

  public getLoadedChunkCount(): number {
    return this.chunks.size;
  }

  public getIslandDescriptor(cx: number, cz: number): IslandDescriptor | null {
    const key = `${cx},${cz}`;
    if (this.persistentIslands.has(key)) {
      return this.persistentIslands.get(key)!;
    }

    // Keep chunk (0,0) open sea for the starting raft
    if (cx === 0 && cz === 0) return null;

    const h = hash2D(cx, cz, this.seed);
    const isStarterMassive = cx === 1 && cz === -1;
    const isStarterBig = cx === -1 && cz === 1;
    const isGuaranteedStarter = isStarterMassive || isStarterBig;

    // Roughly 34% of chunks contain an island (small, big, or massive)
    if (!isGuaranteedStarter && (h % 100) > 33) {
      return null;
    }

    let sizeTier: IslandSizeTier;
    let radius: number;
    let peakHeight: number;
    let x: number;
    let z: number;

    if (isStarterMassive) {
      // Massive Tropical Island right within sight of the starter raft!
      sizeTier = 'massive';
      radius = 48;
      peakHeight = 18.5;
      x = 76;
      z = -74;
    } else if (isStarterBig) {
      // Big Forest & Ancient Island across the opposite channel
      sizeTier = 'big';
      radius = 34;
      peakHeight = 13.5;
      x = -72;
      z = 74;
    } else {
      const sizeRoll = (h >> 4) % 100;
      if (sizeRoll < 28) {
        sizeTier = 'massive';
        radius = 44 + (h % 11); // 44..54m radius (~100m diameter!)
        peakHeight = 16.0 + ((h >> 8) % 7);
      } else if (sizeRoll < 66) {
        sizeTier = 'big';
        radius = 28 + (h % 11); // 28..38m radius
        peakHeight = 10.5 + ((h >> 8) % 6);
      } else {
        sizeTier = 'small';
        radius = 15 + (h % 8); // 15..22m radius
        peakHeight = 6.0 + ((h >> 8) % 5);
      }
      const maxOffset = Math.max(4, (CHUNK_SIZE * 0.5) - radius - 4);
      const offsetX = (((h % 21) - 10) / 10) * maxOffset;
      const offsetZ = ((((h >> 5) % 21) - 10) / 10) * maxOffset;
      x = cx * CHUNK_SIZE + offsetX;
      z = cz * CHUNK_SIZE + offsetZ;

      // Never generate an island inside or adjacent to any deep-ocean Boss Expedition sanctuary
      const islandClearance = radius * 1.35 + 82;
      const clearanceSq = islandClearance * islandClearance;
      for (let i = 0; i < BOSS_REGISTRY.length; i++) {
        const b = BOSS_REGISTRY[i];
        const bdx = b.worldX - x;
        const bdz = b.worldZ - z;
        if (bdx * bdx + bdz * bdz < clearanceSq) {
          return null;
        }
      }
    }

    const biome: IslandBiome = isStarterMassive
      ? 'tropical'
      : isStarterBig
        ? 'forest'
        : BIOME_LIST[(h >> 12) % BIOME_LIST.length];

    const prefix = ISLAND_PREFIXES[(h >> 3) % ISLAND_PREFIXES.length];
    const suffix =
      sizeTier === 'massive'
        ? MASSIVE_SUFFIXES[(h >> 7) % MASSIVE_SUFFIXES.length]
        : ISLAND_SUFFIXES[(h >> 7) % ISLAND_SUFFIXES.length];
    const name = sizeTier === 'massive' ? `Grand ${prefix} ${suffix}` : `${prefix} ${suffix}`;

    const hasSurvivor = isGuaranteedStarter || sizeTier === 'massive' || (h % 4 === 0);
    const survivor = hasSurvivor ? generateCrewCandidate(h, key) : undefined;
    const treasureAngle = ((h >> 10) % 360) * (Math.PI / 180);
    const treasureDist = radius * 0.96;

    const desc: IslandDescriptor = {
      id: `isl-${key}`,
      cx,
      cz,
      x,
      z,
      radius,
      peakHeight,
      sizeTier,
      biome,
      name,
      seed: h,
      hasSurvivor,
      survivorRecruited: this.recruitedChunks.has(key),
      survivor,
      hasTreasure: true,
      treasureLooted: this.lootedTreasures.has(key),
      treasurePos: {
        x: x + Math.cos(treasureAngle) * treasureDist,
        y: -1.4,
        z: z + Math.sin(treasureAngle) * treasureDist,
      },
    };
    // Seat underwater reef treasure chest directly on exact seabed slope
    const txL = Math.cos(treasureAngle) * treasureDist;
    const tzL = Math.sin(treasureAngle) * treasureDist;
    const bedH = this.sampleIslandLocalHeight(desc, txL, tzL);
    desc.treasurePos.y = Math.min(-0.45, Math.max(-2.8, bedH - 0.08));

    this.persistentIslands.set(key, desc);
    return desc;
  }

  public sampleIslandLocalHeight(desc: IslandDescriptor, lx: number, lz: number): number {
    const dist = Math.hypot(lx, lz);
    const norm = dist / desc.radius;
    if (norm >= 1.28) return -3.8;

    const falloff = Math.max(0, 1 - norm * norm);
    const seedF = desc.seed * 0.01;

    if (desc.sizeTier === 'massive') {
      // Dramatic multi-peak mountain ridges + broad walkable coastal meadows & upper plateau
      const p1x = lx - desc.radius * 0.22;
      const p1z = lz + desc.radius * 0.16;
      const peak1 = Math.exp(-(p1x * p1x + p1z * p1z) / (desc.radius * desc.radius * 0.18)) * desc.peakHeight * 0.85;

      const p2x = lx + desc.radius * 0.28;
      const p2z = lz - desc.radius * 0.2;
      const peak2 = Math.exp(-(p2x * p2x + p2z * p2z) / (desc.radius * desc.radius * 0.14)) * desc.peakHeight * 0.65;

      const meadow = Math.pow(falloff, 1.35) * 6.4;
      const ridge =
        Math.sin(lx * 0.11 + seedF) * 1.45 +
        Math.cos(lz * 0.1 - seedF * 1.4) * 1.3 +
        Math.sin((lx + lz) * 0.075) * 1.1;

      return meadow + (peak1 + peak2) * falloff + ridge * falloff * 0.75 - 1.55 * Math.min(1, norm * 1.12);
    }

    if (desc.sizeTier === 'big') {
      // Twin-ridge big island with generous walkable terraces
      const p1x = lx - desc.radius * 0.18;
      const p1z = lz - desc.radius * 0.14;
      const peak1 = Math.exp(-(p1x * p1x + p1z * p1z) / (desc.radius * desc.radius * 0.22)) * desc.peakHeight * 0.65;
      const meadow = Math.pow(falloff, 1.5) * 5.2;
      const ridge =
        Math.sin(lx * 0.16 + seedF) * 1.05 +
        Math.cos(lz * 0.15 - seedF * 1.3) * 0.95 +
        Math.sin((lx - lz) * 0.11) * 0.7;

      return meadow + peak1 * falloff + ridge * falloff * 0.75 - 1.45 * Math.min(1, norm * 1.14);
    }

    // Small scenic island
    const ridge =
      Math.sin(lx * 0.24 + seedF) * 0.85 +
      Math.cos(lz * 0.21 - seedF * 2) * 0.75 +
      Math.sin((lx + lz) * 0.14) * 0.6;
    return falloff * falloff * (desc.peakHeight + ridge) - 1.35 * Math.min(1, norm * 1.15);
  }

  public getTerrainHeightAt(wx: number, wz: number): number {
    const cx = Math.round(wx / CHUNK_SIZE);
    const cz = Math.round(wz / CHUNK_SIZE);
    let maxH = -12;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const chunk = this.chunks.get(`${cx + dx},${cz + dz}`);
        if (!chunk?.island) continue;
        const lx = wx - chunk.island.x;
        const lz = wz - chunk.island.z;
        if (lx * lx + lz * lz < (chunk.island.radius * 1.32) ** 2) {
          const h = this.sampleIslandLocalHeight(chunk.island, lx, lz);
          if (h > maxH) maxH = h;
        }
      }
    }
    return maxH;
  }

  /**
   * Returns the highest walkable interior floor, porch, staircase ramp, watchtower deck,
   * temple terrace, or wooden dock surface reachable from the player's current foot height.
   */
  public getStructureFloorHeightAt(wx: number, wy: number, wz: number): number {
    const footY = wy - 1.62;
    let bestY = -12;
    for (const chunk of this.chunks.values()) {
      const isl = chunk.island;
      if (!isl || chunk.floors.length === 0) continue;
      const dxIsl = wx - isl.x;
      const dzIsl = wz - isl.z;
      const maxR = isl.radius * 1.45 + 14;
      if (dxIsl * dxIsl + dzIsl * dzIsl > maxR * maxR) continue;

      for (const pad of chunk.floors) {
        const relX = dxIsl - pad.lx;
        const relZ = dzIsl - pad.lz;
        const c = Math.cos(pad.rotY);
        const s = Math.sin(pad.rotY);
        // Inverse Y-rotation into pad-local space
        const localX = relX * c - relZ * s;
        const localZ = relX * s + relZ * c;

        if (Math.abs(localX) <= pad.halfW + 0.18 && Math.abs(localZ) <= pad.halfD + 0.18) {
          let surfaceY = pad.floorY;
          if (pad.rampEndY !== undefined && pad.halfD > 0.05) {
            // t = 0 at localZ = +halfD (bottom of steps), t = 1 at localZ = -halfD (top landing)
            const t = THREE.MathUtils.clamp((pad.halfD - localZ) / (pad.halfD * 2), 0, 1);
            surfaceY = THREE.MathUtils.lerp(pad.floorY, pad.rampEndY, t);
          }
          // Only snap onto surfaces we can step up onto (never pull player through a ceiling from below!)
          if (surfaceY <= footY + 1.15 && surfaceY > bestY) {
            bestY = surfaceY;
          }
        }
      }
    }
    return bestY;
  }

  public update(playerX: number, playerZ: number, renderDistance: number) {
    // Ensure render radius always covers massive islands well ahead
    const radiusBlocks = Math.max(120, Math.min(280, renderDistance + 48));
    const chunkRad = Math.ceil(radiusBlocks / CHUNK_SIZE);
    const pcx = Math.round(playerX / CHUNK_SIZE);
    const pcz = Math.round(playerZ / CHUNK_SIZE);

    const needed = new Set<string>();
    for (let dx = -chunkRad; dx <= chunkRad; dx++) {
      for (let dz = -chunkRad; dz <= chunkRad; dz++) {
        const cx = pcx + dx;
        const cz = pcz + dz;
        const dist = Math.hypot(cx * CHUNK_SIZE - playerX, cz * CHUNK_SIZE - playerZ);
        if (dist <= radiusBlocks + CHUNK_SIZE * 0.85) {
          const key = `${cx},${cz}`;
          needed.add(key);
          if (!this.chunks.has(key)) {
            this.loadChunk(cx, cz);
          }
        }
      }
    }

    // Unload chunks beyond hysteresis buffer (preserving persistent state)
    for (const [key, chunk] of this.chunks.entries()) {
      if (!needed.has(key)) {
        const dist = Math.hypot(chunk.cx * CHUNK_SIZE - playerX, chunk.cz * CHUNK_SIZE - playerZ);
        if (dist > radiusBlocks + CHUNK_SIZE * 1.4) {
          this.unloadChunk(key);
        }
      }
    }

    // Mark nearby islands discovered
    for (const chunk of this.chunks.values()) {
      if (chunk.island && !this.discoveredIds.has(chunk.island.id)) {
        const d = Math.hypot(chunk.island.x - playerX, chunk.island.z - playerZ);
        if (d < chunk.island.radius + 45) {
          this.discoveredIds.add(chunk.island.id);
        }
      }
    }
  }

  private findGroundedSurvivorSpot(island: IslandDescriptor): { x: number; y: number; z: number } {
    let bestLx = island.radius * 0.62;
    let bestLz = island.radius * 0.28;
    let bestH = this.sampleIslandLocalHeight(island, bestLx, bestLz);

    for (let step = 0; step < 20; step++) {
      const a = (step / 20) * Math.PI * 2 + 0.55;
      for (const frac of [0.76, 0.64, 0.52, 0.4]) {
        const lx = Math.cos(a) * island.radius * frac;
        const lz = Math.sin(a) * island.radius * frac;
        const hC = this.sampleIslandLocalHeight(island, lx, lz);
        const hMin = Math.min(
          hC,
          this.sampleIslandLocalHeight(island, lx + 0.4, lz),
          this.sampleIslandLocalHeight(island, lx - 0.4, lz),
          this.sampleIslandLocalHeight(island, lx, lz + 0.4),
          this.sampleIslandLocalHeight(island, lx, lz - 0.4),
        );
        if (hMin >= 0.45 && hMin <= 3.0) {
          return { x: island.x + lx, y: hMin - 0.04, z: island.z + lz };
        }
        if (hMin > bestH) {
          bestH = hMin;
          bestLx = lx;
          bestLz = lz;
        }
      }
    }
    return { x: island.x + bestLx, y: bestH - 0.04, z: island.z + bestLz };
  }

  private loadChunk(cx: number, cz: number) {
    const key = `${cx},${cz}`;
    const island = this.getIslandDescriptor(cx, cz);
    const group = new THREE.Group();
    let colliders: IslandCollider[] = [];
    let boxColliders: StructureBoxCollider[] = [];
    let floors: StructureFloorPad[] = [];
    let trees: IslandTreeRecord[] = [];
    let chests: IslandChestRecord[] = [];
    let swayNodes: THREE.Object3D[] = [];
    let survivorMesh: THREE.Group | undefined;
    let treasureMesh: THREE.Group | undefined;

    if (island) {
      const built = buildIslandChunkProps(
        island.id,
        island.biome,
        island.radius,
        island.sizeTier,
        island.seed,
        this.mats,
        (lx, lz) => this.sampleIslandLocalHeight(island, lx, lz),
        this.choppedTreeIds,
        this.lootedChestIds,
      );
      built.group.position.set(island.x, 0, island.z);
      group.add(built.group);
      colliders = built.colliders;
      boxColliders = built.boxColliders;
      floors = built.floors;
      trees = built.trees;
      chests = built.chests;
      swayNodes = built.swayNodes;

      // Spawn stranded survivor NPC firmly grounded on dry beach sand if not yet recruited
      if (island.hasSurvivor && !island.survivorRecruited && island.survivor) {
        const spot = this.findGroundedSurvivorSpot(island);
        survivorMesh = buildHumanoidMesh({
          skinColor: island.survivor.skinColor,
          outfitColor: island.survivor.outfitColor,
          hatColor: island.survivor.hatColor,
          hairColor: island.survivor.hairColor,
        });
        survivorMesh.position.set(spot.x, spot.y, spot.z);
        survivorMesh.rotation.y = Math.atan2(spot.x - island.x, spot.z - island.z);

        // Grounded timber signal torch post planted beside the survivor
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.3, 6), this.mats.darkWood);
        post.position.set(0.72, 1.0, 0.15);
        post.castShadow = true;
        const torchFire = new THREE.Mesh(
          new THREE.ConeGeometry(0.22, 0.52, 6),
          new THREE.MeshBasicMaterial({ color: 0xffa62b }),
        );
        torchFire.position.set(0.72, 2.28, 0.15);
        survivorMesh.add(post, torchFire);
        group.add(survivorMesh);
      }

      // Underwater reef treasure chest seated directly on seabed
      if (island.hasTreasure && !island.treasureLooted) {
        treasureMesh = new THREE.Group();
        const box = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.65, 0.68), this.mats.crateWood);
        box.position.y = 0.32;
        const trim = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.14, 0.72), this.mats.brass);
        trim.position.y = 0.62;
        const clasp = new THREE.Mesh(
          new THREE.BoxGeometry(0.18, 0.18, 0.08),
          new THREE.MeshBasicMaterial({ color: 0xffd166 }),
        );
        clasp.position.set(0, 0.48, 0.36);
        treasureMesh.add(box, trim, clasp);
        treasureMesh.position.set(island.treasurePos.x, island.treasurePos.y, island.treasurePos.z);
        group.add(treasureMesh);
      }
    }

    this.worldGroup.add(group);
    this.chunks.set(key, {
      key,
      cx,
      cz,
      group,
      island,
      colliders,
      boxColliders,
      floors,
      trees,
      chests,
      swayNodes,
      survivorMesh,
      treasureMesh,
    });
  }

  private unloadChunk(key: string) {
    const chunk = this.chunks.get(key);
    if (!chunk) return;
    this.worldGroup.remove(chunk.group);
    chunk.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        // Never dispose shared ProceduralMaterialBank materials
      }
    });
    this.chunks.delete(key);
  }

  public updateVegetationSway(elapsed: number, stormFactor: number) {
    const gust = 1 + stormFactor * 1.45;
    for (const chunk of this.chunks.values()) {
      for (const node of chunk.swayNodes) {
        const ud = node.userData;
        const speed = (ud.swaySpeed ?? 1.5) * (1 + stormFactor * 0.45);
        const amp = (ud.swayAmp ?? 0.06) * gust;
        const phase = ud.phase ?? 0;
        node.rotation.z = Math.sin(elapsed * speed + phase) * amp;
        node.rotation.x = Math.cos(elapsed * speed * 0.78 + phase) * amp * 0.65;
      }
      if (chunk.survivorMesh) {
        const ar = chunk.survivorMesh.getObjectByName('arm_r');
        if (ar) {
          ar.rotation.z = 2.55 + Math.sin(elapsed * 5.2 + chunk.cx) * 0.35;
        }
      }
    }
  }

  /**
   * Animates chopped tree impact wobble and gravity-accelerated trunk toppling physics.
   */
  public updateFallingTrees(dt: number) {
    for (const chunk of this.chunks.values()) {
      for (const tree of chunk.trees) {
        if (tree.shakeTimer > 0 && !tree.falling && !tree.chopped) {
          tree.shakeTimer = Math.max(0, tree.shakeTimer - dt);
          const intensity = (tree.shakeTimer / 0.28) * 0.12;
          tree.upperGroup.rotation.z = Math.sin(tree.shakeTimer * 52) * intensity;
          tree.upperGroup.rotation.x = Math.cos(tree.shakeTimer * 44) * intensity * 0.7;
          if (tree.shakeTimer === 0) {
            tree.upperGroup.rotation.set(0, 0, 0);
          }
        }

        if (tree.falling) {
          tree.fallProgress += dt * 0.92;
          if (tree.fallProgress < 1.0) {
            // Accelerating fall curve (ease-in gravity)
            const t = tree.fallProgress;
            const angle = Math.min(1.52, t * t * 1.68);
            tree.upperGroup.rotation.set(tree.fallAxisX * angle, 0, tree.fallAxisZ * angle);
          } else if (tree.fallProgress < 1.35) {
            // Ground impact bounce + settle
            const bounceT = (tree.fallProgress - 1.0) / 0.35;
            const bounce = Math.sin(bounceT * Math.PI) * 0.09 * (1 - bounceT);
            const angle = 1.52 - bounce;
            tree.upperGroup.rotation.set(tree.fallAxisX * angle, 0, tree.fallAxisZ * angle);
          } else if (tree.fallProgress < 2.2) {
            // Gently sink fallen trunk away into timber harvest while stump remains
            const sink = (tree.fallProgress - 1.35) / 0.85;
            tree.upperGroup.position.y = 0.52 * tree.scale - sink * 1.2;
            tree.upperGroup.scale.setScalar(Math.max(0.01, 1 - sink * 0.95));
          } else {
            tree.falling = false;
            tree.upperGroup.visible = false;
          }
        }
      }
    }
  }

  /**
   * Finds the closest living island palm tree intersected by the player's aim ray within range.
   */
  public findAimedTree(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    range: number,
  ): { island: IslandDescriptor; tree: IslandTreeRecord; hitPos: THREE.Vector3; dist: number } | null {
    let best: { island: IslandDescriptor; tree: IslandTreeRecord; hitPos: THREE.Vector3; dist: number } | null = null;
    let bestDist = range + 0.6;

    for (const chunk of this.chunks.values()) {
      const isl = chunk.island;
      if (!isl || chunk.trees.length === 0) continue;
      const distIsl = Math.hypot(origin.x - isl.x, origin.z - isl.z);
      if (distIsl > isl.radius * 1.4 + range) continue;

      for (const tree of chunk.trees) {
        if (tree.chopped || tree.falling) continue;
        const tx = isl.x + tree.lx;
        const tz = isl.z + tree.lz;
        const minY = tree.baseY - 0.3;
        const maxY = tree.baseY + 7.2 * tree.scale;

        // Horizontal distance to tree center
        const toX = tx - origin.x;
        const toZ = tz - origin.z;
        const horizDist = Math.hypot(toX, toZ);
        if (horizDist > bestDist + 1.0) continue;

        // Project trunk center onto aim ray
        const toY = (minY + 1.8 * tree.scale) - origin.y;
        const proj = toX * dir.x + toY * dir.y + toZ * dir.z;
        if (proj < 0.2 || proj > bestDist) continue;

        const px = origin.x + dir.x * proj;
        const py = origin.y + dir.y * proj;
        const pz = origin.z + dir.z * proj;

        const radialErr = Math.hypot(px - tx, pz - tz);
        const hitRadius = Math.max(0.95, 0.85 * tree.scale);
        if (radialErr <= hitRadius && py >= minY - 0.5 && py <= maxY) {
          bestDist = proj;
          best = {
            island: isl,
            tree,
            hitPos: new THREE.Vector3(tx, THREE.MathUtils.clamp(py, tree.baseY + 0.5, tree.baseY + 3.0), tz),
            dist: proj,
          };
        }
      }
    }
    return best;
  }

  /**
   * Strikes an aimed island palm tree; triggers wood-chip wobble and fells it with falling physics at 0 HP.
   */
  public chopTreeAt(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    range: number,
    damage: number,
  ): TreeChopResult | null {
    const aimed = this.findAimedTree(origin, dir, range);
    if (!aimed) return null;

    const { tree, hitPos } = aimed;
    tree.hp = Math.max(0, tree.hp - damage);
    tree.shakeTimer = 0.28;

    let felled = false;
    let woodYield = 0;
    let leafYield = 0;
    let coconutYield = 0;

    if (tree.hp <= 0) {
      felled = true;
      tree.chopped = true;
      tree.falling = true;
      tree.fallProgress = 0;
      tree.collider.active = false;
      this.choppedTreeIds.add(tree.id);

      // Compute local fall rotation axis so trunk topples cleanly away from the player's axe strike
      const worldFallX = dir.x;
      const worldFallZ = dir.z;
      const len = Math.hypot(worldFallX, worldFallZ) || 1;
      const nx = worldFallX / len;
      const nz = worldFallZ / len;
      const ry = tree.group.rotation.y;
      const c = Math.cos(-ry);
      const s = Math.sin(-ry);
      const localDirX = nx * c + nz * s;
      const localDirZ = -nx * s + nz * c;
      // Rotating around X tilts +Y toward +Z; rotating around -Z tilts +Y toward +X
      tree.fallAxisX = localDirZ;
      tree.fallAxisZ = -localDirX;

      woodYield = Math.round(5 + tree.scale * 3);
      leafYield = Math.round(3 + tree.scale * 2);
      coconutYield = tree.scale > 1.1 ? 2 : 1;
    }

    return {
      hit: true,
      felled,
      hitPos,
      remainingHp: tree.hp,
      maxHp: tree.maxHp,
      woodYield,
      leafYield,
      coconutYield,
    };
  }

  public resolveObstacleCollisions(pos: THREE.Vector3, playerRadius = 0.48) {
    const footY = pos.y - 1.62;
    const headY = pos.y + 0.15;

    for (const chunk of this.chunks.values()) {
      const isl = chunk.island;
      if (!isl) continue;
      const distToIsl = Math.hypot(pos.x - isl.x, pos.z - isl.z);
      if (distToIsl > isl.radius * 1.45 + 14) continue;

      // 1. Circular colliders (living palm trunks & boulders)
      for (const col of chunk.colliders) {
        if (col.active === false) continue;
        const cx = isl.x + col.lx;
        const cz = isl.z + col.lz;
        const dx = pos.x - cx;
        const dz = pos.z - cz;
        const minD = col.radius + playerRadius;
        const dSq = dx * dx + dz * dz;
        if (dSq < minD * minD && dSq > 0.0001) {
          const d = Math.sqrt(dSq);
          const push = minD - d;
          pos.x += (dx / d) * push;
          pos.z += (dz / d) * push;
        }
      }

      // 2. Oriented Box Colliders for Enterable House / Tavern / Watchtower / Temple Walls
      for (const box of chunk.boxColliders) {
        if (headY <= box.minY || footY >= box.maxY) continue;
        const cx = isl.x + box.lx;
        const cz = isl.z + box.lz;
        const relX = pos.x - cx;
        const relZ = pos.z - cz;
        const c = Math.cos(box.rotY);
        const s = Math.sin(box.rotY);

        // Rotate into box local space
        const localX = relX * c - relZ * s;
        const localZ = relX * s + relZ * c;

        const clampedX = THREE.MathUtils.clamp(localX, -box.halfW, box.halfW);
        const clampedZ = THREE.MathUtils.clamp(localZ, -box.halfD, box.halfD);
        const diffX = localX - clampedX;
        const diffZ = localZ - clampedZ;
        const distSq = diffX * diffX + diffZ * diffZ;

        if (distSq < playerRadius * playerRadius) {
          let pushLocalX = 0;
          let pushLocalZ = 0;
          if (distSq > 0.00001) {
            const d = Math.sqrt(distSq);
            const push = playerRadius - d;
            pushLocalX = (diffX / d) * push;
            pushLocalZ = (diffZ / d) * push;
          } else {
            // Player center is inside box — push out nearest face
            const penX = box.halfW - Math.abs(localX) + playerRadius;
            const penZ = box.halfD - Math.abs(localZ) + playerRadius;
            if (penX < penZ) {
              pushLocalX = localX >= 0 ? penX : -penX;
            } else {
              pushLocalZ = localZ >= 0 ? penZ : -penZ;
            }
          }
          // Transform push back to world space
          pos.x += pushLocalX * c + pushLocalZ * s;
          pos.z += -pushLocalX * s + pushLocalZ * c;
        }
      }
    }
  }

  public findNearbyInteractable(px: number, py: number, pz: number):
    | { type: 'survivor'; island: IslandDescriptor; dist: number }
    | { type: 'treasure'; island: IslandDescriptor; dist: number }
    | { type: 'structure_chest'; island: IslandDescriptor; chest: IslandChestRecord; dist: number }
    | null {
    const pVec = new THREE.Vector3(px, py, pz);
    for (const chunk of this.chunks.values()) {
      const isl = chunk.island;
      if (!isl) continue;

      // 1. Enterable house / tavern / watchtower / temple interior chests
      for (const chest of chunk.chests) {
        if (chest.looted) continue;
        const d = Math.hypot(isl.x + chest.lx - px, chest.ly - (py - 0.5), isl.z + chest.lz - pz);
        if (d < 3.6) {
          return { type: 'structure_chest', island: isl, chest, dist: d };
        }
      }

      if (chunk.survivorMesh && !isl.survivorRecruited) {
        const d = chunk.survivorMesh.position.distanceTo(pVec);
        if (d < 5.5) return { type: 'survivor', island: isl, dist: d };
      }
      if (chunk.treasureMesh && !isl.treasureLooted) {
        const d = chunk.treasureMesh.position.distanceTo(pVec);
        if (d < 4.5) return { type: 'treasure', island: isl, dist: d };
      }
    }
    return null;
  }

  public markStructureChestLooted(chest: IslandChestRecord): boolean {
    if (chest.looted) return false;
    chest.looted = true;
    this.lootedChestIds.add(chest.id);
    chest.lidPivot.rotation.x = -1.25;
    return true;
  }

  public markSurvivorRecruited(island: IslandDescriptor): CrewMember | null {
    const key = `${island.cx},${island.cz}`;
    island.survivorRecruited = true;
    this.recruitedChunks.add(key);
    const chunk = this.chunks.get(key);
    if (chunk?.survivorMesh) {
      chunk.group.remove(chunk.survivorMesh);
      chunk.survivorMesh = undefined;
    }
    return island.survivor ?? null;
  }

  public markTreasureLooted(island: IslandDescriptor): boolean {
    const key = `${island.cx},${island.cz}`;
    if (island.treasureLooted) return false;
    island.treasureLooted = true;
    this.lootedTreasures.add(key);
    const chunk = this.chunks.get(key);
    if (chunk?.treasureMesh) {
      chunk.group.remove(chunk.treasureMesh);
      chunk.treasureMesh = undefined;
    }
    return true;
  }

  public getDiscoveredPOIs(): DiscoveredPOI[] {
    const list: DiscoveredPOI[] = [];
    for (const isl of this.persistentIslands.values()) {
      list.push({
        id: isl.id,
        name: isl.name,
        type: isl.hasSurvivor && !isl.survivorRecruited ? 'survivor' : isl.biome === 'pirate' ? 'pirate_camp' : 'island',
        biome: isl.biome,
        x: isl.x,
        z: isl.z,
        radius: isl.radius,
        discovered: this.discoveredIds.has(isl.id),
      });
    }
    return list;
  }

  public getDiscoveredIds(): string[] {
    return Array.from(this.discoveredIds);
  }

  /**
   * Ensures a world (x, z) coordinate sits in open ocean well clear of every nearby island shoreline.
   */
  public findOpenWaterPosition(wx: number, wz: number, clearance = 38): { x: number; z: number } {
    let x = wx;
    let z = wz;
    for (let pass = 0; pass < 5; pass++) {
      let pushed = false;
      const ccx = Math.round(x / CHUNK_SIZE);
      const ccz = Math.round(z / CHUNK_SIZE);
      for (let ox = -2; ox <= 2; ox++) {
        for (let oz = -2; oz <= 2; oz++) {
          const isl = this.getIslandDescriptor(ccx + ox, ccz + oz);
          if (!isl) continue;
          const minDist = isl.radius * 1.35 + clearance;
          const dx = x - isl.x;
          const dz = z - isl.z;
          const dist = Math.hypot(dx, dz);
          if (dist < minDist) {
            const ang = dist > 0.01 ? Math.atan2(dz, dx) : pass * 1.3 + 0.5;
            x = isl.x + Math.cos(ang) * (minDist + 4);
            z = isl.z + Math.sin(ang) * (minDist + 4);
            pushed = true;
          }
        }
      }
      if (!pushed) break;
    }
    return { x, z };
  }

  /**
   * Keeps bosses and their 3D arenas from clipping into any island terrain during chases or charges.
   */
  public resolveBossIslandCollision(pos: THREE.Vector3, clearance = 12): boolean {
    let collided = false;
    const ccx = Math.round(pos.x / CHUNK_SIZE);
    const ccz = Math.round(pos.z / CHUNK_SIZE);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const chunk = this.chunks.get(`${ccx + ox},${ccz + oz}`);
        const isl = chunk?.island ?? this.getIslandDescriptor(ccx + ox, ccz + oz);
        if (!isl) continue;
        const minDist = isl.radius * 1.32 + clearance;
        const dx = pos.x - isl.x;
        const dz = pos.z - isl.z;
        const dist = Math.hypot(dx, dz);
        if (dist < minDist) {
          const nx = dist > 0.01 ? dx / dist : 1;
          const nz = dist > 0.01 ? dz / dist : 0;
          pos.x = isl.x + nx * minDist;
          pos.z = isl.z + nz * minDist;
          collided = true;
        }
      }
    }
    return collided;
  }

  public spawnSandboxIslandNear(px: number, pz: number): IslandDescriptor {
    const cx = Math.round((px + 64) / CHUNK_SIZE);
    const cz = Math.round((pz - 64) / CHUNK_SIZE);
    const key = `${cx},${cz}`;
    if (this.chunks.has(key)) this.unloadChunk(key);
    const h = hash2D(cx + 13, cz + 7, this.seed + (Date.now() % 997));
    const desc: IslandDescriptor = {
      id: `isl-sb-${key}-${Date.now() % 999}`,
      cx,
      cz,
      x: px + 62,
      z: pz - 62,
      radius: 46,
      peakHeight: 18.0,
      sizeTier: 'massive',
      biome: BIOME_LIST[h % BIOME_LIST.length],
      name: `Grand ${ISLAND_PREFIXES[h % ISLAND_PREFIXES.length]} ${MASSIVE_SUFFIXES[h % MASSIVE_SUFFIXES.length]}`,
      seed: h,
      hasSurvivor: true,
      survivorRecruited: false,
      survivor: generateCrewCandidate(h, key),
      hasTreasure: true,
      treasureLooted: false,
      treasurePos: { x: px + 62 + 44, y: -1.4, z: pz - 62 },
    };
    const bedH = this.sampleIslandLocalHeight(desc, 44, 0);
    desc.treasurePos.y = Math.min(-0.45, Math.max(-2.8, bedH - 0.08));

    this.persistentIslands.set(key, desc);
    this.discoveredIds.add(desc.id);
    this.loadChunk(cx, cz);
    return desc;
  }

  public clearAll() {
    for (const key of Array.from(this.chunks.keys())) {
      this.unloadChunk(key);
    }
    this.persistentIslands.clear();
  }

  public dispose() {
    this.clearAll();
    this.scene.remove(this.worldGroup);
  }
}
