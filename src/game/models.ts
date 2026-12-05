import * as THREE from 'three';
import type { ProceduralMaterialBank } from './textures';
import type { BossDefinition, BuildPieceType, CrewJob, IslandBiome } from './types';

export const RAFT_TILE_SIZE = 2.4;
export const RAFT_STORY_HEIGHT = 2.6;

/**
 * Composite 3-12 part procedural 3D models with bottom-center pivots
 * and contrasting PBR roughness/metalness.
 */
export function buildRaftBlockMesh(type: BuildPieceType, mats: ProceduralMaterialBank): THREE.Group {
  const g = new THREE.Group();
  const S = RAFT_TILE_SIZE;
  const H = RAFT_STORY_HEIGHT;

  if (type === 'foundation') {
    // Main buoyant plank deck
    const deck = new THREE.Mesh(new THREE.BoxGeometry(S - 0.04, 0.24, S - 0.04), mats.raftPlank);
    deck.position.y = 0.12;
    deck.castShadow = true;
    deck.receiveShadow = true;
    g.add(deck);

    // Cross timber float logs underneath
    const logGeo = new THREE.CylinderGeometry(0.16, 0.16, S - 0.08, 8);
    logGeo.rotateZ(Math.PI / 2);
    for (const lz of [-0.72, 0.72]) {
      const log = new THREE.Mesh(logGeo, mats.darkWood);
      log.position.set(0, -0.06, lz);
      g.add(log);
    }

    // Corner rope lashings
    const lashGeo = new THREE.TorusGeometry(0.14, 0.035, 6, 10);
    for (const [lx, lz] of [[-0.85, -0.72], [0.85, -0.72], [-0.85, 0.72], [0.85, 0.72]]) {
      const lash = new THREE.Mesh(lashGeo, mats.rope);
      lash.position.set(lx, 0.05, lz);
      lash.rotation.y = Math.PI / 2;
      g.add(lash);
    }
  } else if (type === 'wall' || type === 'window_wall' || type === 'door_wall') {
    // Corner support posts
    const postGeo = new THREE.BoxGeometry(0.18, H, 0.18);
    for (const px of [-S / 2 + 0.11, S / 2 - 0.11]) {
      const post = new THREE.Mesh(postGeo, mats.darkWood);
      post.position.set(px, H / 2, -S / 2 + 0.12);
      post.castShadow = true;
      post.receiveShadow = true;
      g.add(post);
    }
    if (type === 'wall') {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(S - 0.18, H - 0.08, 0.14), mats.raftPlank);
      panel.position.set(0, H / 2, -S / 2 + 0.12);
      panel.castShadow = true;
      panel.receiveShadow = true;
      g.add(panel);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(S, 0.16, 0.2), mats.darkWood);
      beam.position.set(0, H - 0.08, -S / 2 + 0.12);
      g.add(beam);
    } else if (type === 'window_wall') {
      const lower = new THREE.Mesh(new THREE.BoxGeometry(S - 0.18, 0.95, 0.14), mats.raftPlank);
      lower.position.set(0, 0.475, -S / 2 + 0.12);
      lower.castShadow = true;
      g.add(lower);
      const upper = new THREE.Mesh(new THREE.BoxGeometry(S - 0.18, 0.55, 0.14), mats.raftPlank);
      upper.position.set(0, H - 0.275, -S / 2 + 0.12);
      upper.castShadow = true;
      g.add(upper);
      for (const sx of [-0.82, 0.82]) {
        const side = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.12, 0.14), mats.raftPlank);
        side.position.set(sx, 1.5, -S / 2 + 0.12);
        g.add(side);
      }
      const sill = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.1, 0.24), mats.darkWood);
      sill.position.set(0, 0.96, -S / 2 + 0.12);
      g.add(sill);
    } else {
      // Doorway
      const header = new THREE.Mesh(new THREE.BoxGeometry(S - 0.18, 0.52, 0.16), mats.raftPlank);
      header.position.set(0, H - 0.26, -S / 2 + 0.12);
      header.castShadow = true;
      g.add(header);
      for (const sx of [-0.85, 0.85]) {
        const side = new THREE.Mesh(new THREE.BoxGeometry(0.46, H - 0.5, 0.14), mats.raftPlank);
        side.position.set(sx, (H - 0.5) / 2, -S / 2 + 0.12);
        side.castShadow = true;
        g.add(side);
      }
    }
  } else if (type === 'roof') {
    const slab = new THREE.Mesh(new THREE.BoxGeometry(S - 0.02, 0.2, S - 0.02), mats.raftPlank);
    slab.position.y = 0.1;
    slab.castShadow = true;
    slab.receiveShadow = true;
    g.add(slab);
    for (const bx of [-0.9, 0, 0.9]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, S - 0.06), mats.darkWood);
      beam.position.set(bx, -0.06, 0);
      g.add(beam);
    }
  } else if (type === 'stairs') {
    const steps = 6;
    for (let i = 0; i < steps; i++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(S * 0.78, 0.18, S / steps + 0.06), mats.raftPlank);
      step.position.set(0, ((i + 0.5) / steps) * H, S / 2 - ((i + 0.5) / steps) * S);
      step.castShadow = true;
      step.receiveShadow = true;
      g.add(step);
    }
    for (const sx of [-S * 0.4, S * 0.4]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, Math.hypot(S, H)), mats.darkWood);
      rail.position.set(sx, H * 0.5, 0);
      rail.rotation.x = Math.atan2(H, S);
      g.add(rail);
    }
  } else if (type === 'railing') {
    for (const px of [-S / 2 + 0.14, 0, S / 2 - 0.14]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.96, 0.12), mats.darkWood);
      post.position.set(px, 0.48, -S / 2 + 0.12);
      post.castShadow = true;
      g.add(post);
    }
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(S, 0.1, 0.16), mats.raftPlank);
    topRail.position.set(0, 0.96, -S / 2 + 0.12);
    g.add(topRail);
    const midRail = new THREE.Mesh(new THREE.BoxGeometry(S - 0.12, 0.08, 0.08), mats.rope);
    midRail.position.set(0, 0.52, -S / 2 + 0.12);
    g.add(midRail);
  } else if (type === 'campfire') {
    // Stone ring hearth + crossed logs + glowing flame + iron grill grate seated flush on 0.24 deck
    const stoneGeo = new THREE.DodecahedronGeometry(0.18, 0);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const st = new THREE.Mesh(stoneGeo, mats.rock);
      st.position.set(Math.cos(a) * 0.56, 0.3, Math.sin(a) * 0.56);
      st.scale.set(1.1, 0.75, 1.1);
      g.add(st);
    }
    for (let i = 0; i < 3; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.85, 6), mats.darkWood);
      log.position.set(0, 0.34, 0);
      log.rotation.z = Math.PI / 2 - 0.28;
      log.rotation.y = (i / 3) * Math.PI;
      g.add(log);
    }
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.58, 7),
      new THREE.MeshBasicMaterial({ color: 0xff8c24 }),
    );
    flame.position.y = 0.64;
    flame.name = 'animated_flame';
    g.add(flame);

    const grate = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.05, 0.86), mats.iron);
    grate.position.y = 0.94;
    g.add(grate);
    for (const [lx, lz] of [[-0.4, -0.4], [0.4, -0.4], [-0.4, 0.4], [0.4, 0.4]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.74, 6), mats.iron);
      leg.position.set(lx, 0.58, lz);
      g.add(leg);
    }
  } else if (type === 'purifier') {
    // Wooden A-frame + suspended blue solar water drum + catch basin seated flush on deck
    for (const sx of [-0.62, 0.62]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.85, 7), mats.darkWood);
      post.position.set(sx, 1.12, 0);
      post.castShadow = true;
      g.add(post);
    }
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.45, 7), mats.darkWood);
    bar.rotation.z = Math.PI / 2;
    bar.position.y = 1.98;
    g.add(bar);
    const tank = new THREE.Mesh(
      new THREE.CylinderGeometry(0.38, 0.36, 0.72, 12),
      new THREE.MeshStandardMaterial({ color: 0x1e6bb8, roughness: 0.38, metalness: 0.15 }),
    );
    tank.position.y = 1.44;
    tank.castShadow = true;
    g.add(tank);
    const funnel = new THREE.Mesh(
      new THREE.ConeGeometry(0.36, 0.32, 12),
      new THREE.MeshStandardMaterial({ color: 0x3fa34d, roughness: 0.45, metalness: 0.1 }),
    );
    funnel.rotation.x = Math.PI;
    funnel.position.y = 0.94;
    g.add(funnel);
    const basin = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.24, 0.56),
      new THREE.MeshStandardMaterial({ color: 0x1d4e89, roughness: 0.4, metalness: 0.1 }),
    );
    basin.position.y = 0.35;
    g.add(basin);
    const waterTop = new THREE.Mesh(
      new THREE.PlaneGeometry(0.58, 0.46),
      new THREE.MeshStandardMaterial({ color: 0x4cc9f0, roughness: 0.12, metalness: 0.2 }),
    );
    waterTop.rotation.x = -Math.PI / 2;
    waterTop.position.y = 0.48;
    g.add(waterTop);
  } else if (type === 'chest') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.62, 0.74), mats.crateWood);
    base.position.y = 0.54;
    base.castShadow = true;
    g.add(base);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.22, 0.78), mats.darkWood);
    lid.position.y = 0.94;
    lid.castShadow = true;
    g.add(lid);
    for (const bx of [-0.42, 0.42]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.86, 0.8), mats.iron);
      band.position.set(bx, 0.66, 0);
      g.add(band);
    }
    const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, 0.08), mats.brass);
    clasp.position.set(0, 0.84, 0.4);
    g.add(clasp);
  } else if (type === 'crafting_table') {
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.16, 0.92), mats.raftPlank);
    top.position.y = 1.08;
    top.castShadow = true;
    g.add(top);
    for (const [lx, lz] of [[-0.6, -0.35], [0.6, -0.35], [-0.6, 0.35], [0.6, 0.35]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.88, 0.14), mats.darkWood);
      leg.position.set(lx, 0.64, lz);
      g.add(leg);
    }
    const anvil = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.22, 0.22), mats.iron);
    anvil.position.set(-0.35, 1.26, 0);
    g.add(anvil);
    const blueprint = new THREE.Mesh(
      new THREE.PlaneGeometry(0.55, 0.42),
      new THREE.MeshStandardMaterial({ color: 0x26547c, roughness: 0.8 }),
    );
    blueprint.rotation.x = -Math.PI / 2;
    blueprint.position.set(0.26, 1.17, 0.04);
    g.add(blueprint);
  } else if (type === 'crop_plot') {
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.42, 1.6), mats.darkWood);
    box.position.y = 0.44;
    box.castShadow = true;
    g.add(box);
    const dirt = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.38, 1.42), mats.soil);
    dirt.position.y = 0.48;
    g.add(dirt);
    // Lush arched palm sprout + fern tufts inside planter
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.13, 1.15, 7), mats.palmBark);
    trunk.position.y = 1.18;
    trunk.castShadow = true;
    g.add(trunk);

    const crown = new THREE.Group();
    crown.position.y = 1.72;
    crown.name = 'crop_crown';
    crown.userData = { sway: true, swaySpeed: 1.6, swayAmp: 0.07, phase: 1.4 };
    const frondGeo = createArchedFrondGeometry(1.45, 0.64);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const frond = new THREE.Mesh(frondGeo, mats.palmLeaf);
      frond.rotation.y = a;
      frond.rotation.z = 0.22 + (i % 2) * 0.16;
      frond.castShadow = true;
      crown.add(frond);
    }
    g.add(crown);

    const fernGeo = createArchedFrondGeometry(0.62, 0.3);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const fern = new THREE.Mesh(fernGeo, mats.fernLeaf);
      fern.position.set(Math.cos(a) * 0.28, 0.68, Math.sin(a) * 0.28);
      fern.rotation.y = a;
      fern.rotation.z = 0.35;
      g.add(fern);
    }
  } else if (type === 'sail') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.32, 0.95), mats.darkWood);
    base.position.y = 0.36;
    g.add(base);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 5.2, 10), mats.darkWood);
    mast.position.y = 2.7;
    mast.castShadow = true;
    g.add(mast);
    const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 3.6, 8), mats.darkWood);
    yard.rotation.z = Math.PI / 2;
    yard.position.set(0, 4.4, 0.12);
    g.add(yard);
    const lowerYard = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.4, 8), mats.darkWood);
    lowerYard.rotation.z = Math.PI / 2;
    lowerYard.position.set(0, 1.65, 0.12);
    g.add(lowerYard);
    // Billowing sail curve
    const sailGeo = new THREE.PlaneGeometry(3.2, 2.7, 8, 6);
    const pos = sailGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const bulge = Math.cos((y / 2.7) * Math.PI) * 0.45;
      pos.setZ(i, bulge);
    }
    sailGeo.computeVertexNormals();
    const sail = new THREE.Mesh(sailGeo, mats.sailCloth);
    sail.position.set(0, 3.05, 0.16);
    sail.castShadow = true;
    sail.name = 'sail_cloth';
    g.add(sail);
    const pennant = new THREE.Mesh(
      new THREE.ConeGeometry(0.18, 0.9, 3),
      new THREE.MeshStandardMaterial({ color: 0xd9483b, roughness: 0.8 }),
    );
    pennant.rotation.z = -Math.PI / 2;
    pennant.position.set(0.45, 5.15, 0);
    g.add(pennant);
  } else if (type === 'wheel') {
    const ped = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.12, 0.36), mats.darkWood);
    ped.position.y = 0.56;
    ped.castShadow = true;
    g.add(ped);
    const wheelGroup = new THREE.Group();
    wheelGroup.position.set(0, 1.15, 0.24);
    wheelGroup.name = 'ship_wheel';
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.055, 8, 18), mats.darkWood);
    wheelGroup.add(rim);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 10), mats.brass);
    hub.rotation.x = Math.PI / 2;
    wheelGroup.add(hub);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 1.24, 6), mats.raftPlank);
      spoke.rotation.z = a;
      wheelGroup.add(spoke);
    }
    g.add(wheelGroup);
  } else if (type === 'cannon') {
    // Swivel naval harpoon/cannon turret (inspired by reference image 5!)
    const carriage = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.45, 1.2), mats.darkWood);
    carriage.position.y = 0.32;
    carriage.castShadow = true;
    g.add(carriage);
    const wheelGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.1, 10);
    wheelGeo.rotateZ(Math.PI / 2);
    for (const [wx, wz] of [[-0.55, -0.36], [0.55, -0.36], [-0.55, 0.36], [0.55, 0.36]]) {
      const w = new THREE.Mesh(wheelGeo, mats.iron);
      w.position.set(wx, 0.18, wz);
      g.add(w);
    }
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.23, 1.55, 12), mats.iron);
    barrel.rotation.x = Math.PI / 2 - 0.08;
    barrel.position.set(0, 0.72, -0.12);
    barrel.castShadow = true;
    g.add(barrel);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.04, 8, 12), mats.brass);
    ring.position.set(0, 0.76, -0.78);
    g.add(ring);
  } else if (type === 'lantern') {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.8, 7), mats.darkWood);
    pole.position.y = 0.9;
    g.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.48), mats.darkWood);
    arm.position.set(0, 1.76, 0.2);
    g.add(arm);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.14, 6), mats.iron);
    cap.position.set(0, 1.62, 0.38);
    g.add(cap);
    const glow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.09, 0.24, 6),
      new THREE.MeshBasicMaterial({ color: 0xffd166 }),
    );
    glow.position.set(0, 1.44, 0.38);
    g.add(glow);
  } else if (type === 'armor_wall') {
    // Reinforced riveted ironclad timber bulwark
    for (const px of [-S / 2 + 0.12, S / 2 - 0.12]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, H, 0.24), mats.iron);
      post.position.set(px, H / 2, -S / 2 + 0.14);
      post.castShadow = true;
      g.add(post);
    }
    const core = new THREE.Mesh(new THREE.BoxGeometry(S - 0.18, H - 0.06, 0.18), mats.darkWood);
    core.position.set(0, H / 2, -S / 2 + 0.14);
    core.castShadow = true;
    core.receiveShadow = true;
    g.add(core);
    for (const py of [0.55, 1.35, 2.15]) {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(S - 0.22, 0.52, 0.23), mats.iron);
      plate.position.set(0, py, -S / 2 + 0.14);
      plate.castShadow = true;
      g.add(plate);
    }
    const trim = new THREE.Mesh(new THREE.BoxGeometry(S, 0.14, 0.28), mats.brass);
    trim.position.set(0, H - 0.07, -S / 2 + 0.14);
    g.add(trim);
  } else if (type === 'watchtower') {
    // 4-post timber lookout tower with ladder rungs, top crow's nest platform & safety rails
    const towerH = H * 1.45;
    for (const [px, pz] of [[-0.88, -0.88], [0.88, -0.88], [-0.88, 0.88], [0.88, 0.88]]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, towerH, 0.18), mats.darkWood);
      post.position.set(px, towerH / 2 + 0.12, pz);
      post.castShadow = true;
      g.add(post);
    }
    for (let i = 0; i < 8; i++) {
      const rung = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.07, 0.09), mats.raftPlank);
      rung.position.set(0, 0.55 + i * 0.42, 0.88);
      g.add(rung);
    }
    const nestDeck = new THREE.Mesh(new THREE.BoxGeometry(S - 0.1, 0.2, S - 0.1), mats.raftPlank);
    nestDeck.position.y = towerH + 0.12;
    nestDeck.castShadow = true;
    nestDeck.receiveShadow = true;
    g.add(nestDeck);
    for (const side of [-1, 1]) {
      const railX = new THREE.Mesh(new THREE.BoxGeometry(S - 0.1, 0.12, 0.12), mats.darkWood);
      railX.position.set(0, towerH + 0.92, side * (S / 2 - 0.12));
      g.add(railX);
      const railZ = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, S - 0.1), mats.darkWood);
      railZ.position.set(side * (S / 2 - 0.12), towerH + 0.92, 0);
      g.add(railZ);
    }
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 1.5, 6), mats.brass);
    pole.position.set(-0.9, towerH + 0.9, -0.9);
    g.add(pole);
    const flag = new THREE.Mesh(
      new THREE.BoxGeometry(0.7, 0.36, 0.04),
      new THREE.MeshStandardMaterial({ color: 0xe63946, roughness: 0.7 }),
    );
    flag.position.set(-0.55, towerH + 1.4, -0.9);
    g.add(flag);
  } else if (type === 'anchor') {
    // Wooden winch frame, coiled rope drum, and heavy iron anchor flukes
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.22, 0.95), mats.darkWood);
    base.position.y = 0.32;
    base.castShadow = true;
    g.add(base);
    for (const sx of [-0.46, 0.46]) {
      const stand = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.82, 0.24), mats.darkWood);
      stand.position.set(sx, 0.78, 0);
      stand.castShadow = true;
      g.add(stand);
    }
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.78, 12), mats.rope);
    drum.rotation.z = Math.PI / 2;
    drum.position.set(0, 0.92, 0);
    g.add(drum);
    const shank = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.05, 0.14), mats.iron);
    shank.position.set(0, 0.72, 0.56);
    shank.rotation.x = 0.22;
    g.add(shank);
    const cross = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.12, 0.14), mats.iron);
    cross.position.set(0, 1.12, 0.48);
    g.add(cross);
    const fluke = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.075, 6, 12, Math.PI), mats.iron);
    fluke.rotation.z = Math.PI;
    fluke.position.set(0, 0.52, 0.64);
    g.add(fluke);
  } else if (type === 'trophy_pedestal') {
    // Carved stone & gilded brass Boss Trophy Altar with glowing sovereign crystal
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.26, 1.15), mats.rock);
    plinth.position.y = 0.35;
    plinth.castShadow = true;
    g.add(plinth);
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.95, 0.68), mats.rock);
    pillar.position.y = 0.92;
    pillar.castShadow = true;
    g.add(pillar);
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.14, 0.86), mats.brass);
    collar.position.y = 1.44;
    g.add(collar);
    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.32, 0),
      new THREE.MeshStandardMaterial({
        color: 0xffd166,
        emissive: 0xf4a261,
        emissiveIntensity: 0.75,
        roughness: 0.22,
        metalness: 0.55,
      }),
    );
    crystal.position.y = 1.9;
    crystal.name = 'animated_flame';
    g.add(crystal);
  }

  return g;
}

export function buildFloatingDebrisMesh(
  kind: 'wood' | 'plastic' | 'leaf' | 'barrel' | 'crate' | 'scrap',
  mats: ProceduralMaterialBank,
): THREE.Group {
  const g = new THREE.Group();
  if (kind === 'barrel') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.96, 12), mats.barrelWood);
    body.castShadow = true;
    g.add(body);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.06, 12), mats.darkWood);
    lid.position.y = 0.49;
    g.add(lid);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.025, 6, 10), mats.iron);
    handle.position.y = 0.54;
    g.add(handle);
  } else if (kind === 'crate') {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.74, 0.88), mats.crateWood);
    box.castShadow = true;
    g.add(box);
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.12, 0.92), mats.rope);
    g.add(strap);
  } else if (kind === 'wood') {
    const p1 = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.12, 0.34), mats.raftPlank);
    const p2 = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.11, 0.28), mats.darkWood);
    p2.position.set(0.08, 0.09, 0.1);
    p2.rotation.y = 0.25;
    g.add(p1, p2);
  } else if (kind === 'plastic') {
    const bottleMat = new THREE.MeshStandardMaterial({ color: 0x72c8e8, roughness: 0.25, metalness: 0.05 });
    const jug = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.52, 8), bottleMat);
    jug.rotation.z = Math.PI / 2.2;
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.09, 0.1, 8),
      new THREE.MeshStandardMaterial({ color: 0xd9483b, roughness: 0.4 }),
    );
    cap.position.set(-0.28, 0.04, 0);
    cap.rotation.z = Math.PI / 2.2;
    g.add(jug, cap);
  } else if (kind === 'leaf') {
    for (let i = 0; i < 3; i++) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.05, 0.34), mats.palmLeaf);
      f.rotation.y = i * 0.72;
      f.position.y = i * 0.04;
      g.add(f);
    }
  } else {
    // Scrap metal bundle
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.1, 0.62), mats.iron);
    const gear = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.06, 6, 10), mats.brass);
    gear.rotation.x = Math.PI / 2;
    gear.position.y = 0.08;
    g.add(plate, gear);
  }
  return g;
}

function createArchedFrondGeometry(length: number, width: number): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(length, width, 6, 2);
  geo.translate(length * 0.5, 0, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const t = x / length;
    // Graceful upward then drooping parabolic arch + slight V-trough cross section
    const archY = Math.sin(t * Math.PI * 0.85) * length * 0.22 - t * t * length * 0.38;
    const vFold = -Math.abs(y) * 0.22;
    pos.setZ(i, y);
    pos.setY(i, archY + vFold);
  }
  geo.computeVertexNormals();
  return geo;
}

export function buildPalmTreeMesh(mats: ProceduralMaterialBank, scale = 1, lean = 0.16): THREE.Group {
  const g = new THREE.Group();
  const segs = 7;

  // Deeply rooted flared stump stays permanently grounded even after the tree is felled
  const stumpHeight = 1.25 * scale;
  const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.32 * scale, 0.56 * scale, stumpHeight, 8), mats.palmBark);
  stump.position.y = -0.1 * scale;
  stump.castShadow = true;
  stump.receiveShadow = true;
  stump.name = 'tree_stump';
  g.add(stump);

  // Fresh pale cut-timber ring exposed on top of the stump once the upper trunk falls
  const cutFace = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28 * scale, 0.28 * scale, 0.04 * scale, 8),
    mats.raftPlank,
  );
  cutFace.position.y = 0.53 * scale;
  cutFace.name = 'tree_cut_face';
  g.add(cutFace);

  // Upper trunk + canopy group pivoted right at stump height so chopping shakes and topples realistically
  const upper = new THREE.Group();
  upper.name = 'tree_upper';
  upper.position.set(0, 0.52 * scale, 0);

  let curX = 0;
  let curY = 0;

  for (let i = 0; i < segs; i++) {
    const t = i / segs;
    const rBot = (0.33 - t * 0.15) * scale;
    const rTop = (0.3 - t * 0.15) * scale;
    const h = 1.02 * scale;
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, 8), mats.palmBark);
    const angle = lean * (i + 0.45);
    seg.position.set(curX + Math.sin(angle) * h * 0.45, curY + Math.cos(angle) * h * 0.45, 0);
    seg.rotation.z = -angle;
    seg.castShadow = true;
    seg.receiveShadow = true;
    upper.add(seg);
    curX += Math.sin(angle) * h * 0.92;
    curY += Math.cos(angle) * h * 0.92;
  }

  // Swaying canopy crown pivot
  const crown = new THREE.Group();
  crown.position.set(curX, curY + 0.05 * scale, 0);
  crown.userData = { sway: true, swaySpeed: 1.4, swayAmp: 0.06, phase: scale * 7.3 };

  // Cluster of coconuts tucked under the canopy
  const cocoMat = new THREE.MeshStandardMaterial({ color: 0x5c381b, roughness: 0.84 });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const coco = new THREE.Mesh(new THREE.SphereGeometry(0.21 * scale, 8, 6), cocoMat);
    coco.position.set(Math.cos(a) * 0.28 * scale, -0.18 * scale, Math.sin(a) * 0.28 * scale);
    crown.add(coco);
  }

  // Two tiers of arched feathered alpha-cut palm fronds (10 total)
  const lowerGeo = createArchedFrondGeometry(3.2 * scale, 1.35 * scale);
  const upperGeo = createArchedFrondGeometry(2.45 * scale, 1.1 * scale);

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const frond = new THREE.Mesh(lowerGeo, mats.palmLeaf);
    frond.rotation.y = a;
    frond.rotation.z = 0.08;
    frond.castShadow = true;
    crown.add(frond);
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const frond = new THREE.Mesh(upperGeo, mats.palmLeaf);
    frond.position.y = 0.18 * scale;
    frond.rotation.y = a;
    frond.rotation.z = 0.42;
    frond.castShadow = true;
    crown.add(frond);
  }

  upper.add(crown);
  g.add(upper);
  return g;
}

export function buildFernMesh(mats: ProceduralMaterialBank, scale = 1): THREE.Group {
  const g = new THREE.Group();
  g.userData = { sway: true, swaySpeed: 2.1, swayAmp: 0.08, phase: scale * 11 };
  const geo = createArchedFrondGeometry(1.35 * scale, 0.62 * scale);
  const count = 6;
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(geo, mats.fernLeaf);
    m.rotation.y = (i / count) * Math.PI * 2 + (i % 2) * 0.25;
    m.rotation.z = 0.28 + (i % 2) * 0.14;
    m.position.y = 0.06;
    g.add(m);
  }
  return g;
}

export function buildTropicalBushMesh(mats: ProceduralMaterialBank, scale = 1, blossomHex = 0xff5c8a): THREE.Group {
  const g = new THREE.Group();
  g.userData = { sway: true, swaySpeed: 1.7, swayAmp: 0.045, phase: scale * 9 };
  const geo = new THREE.DodecahedronGeometry(0.65 * scale, 1);
  const offsets: Array<[number, number, number, number]> = [
    [0, 0.42, 0, 1.05],
    [0.45, 0.34, 0.22, 0.78],
    [-0.42, 0.36, 0.18, 0.82],
    [0.12, 0.32, -0.44, 0.76],
    [0, 0.72, -0.05, 0.68],
  ];
  for (const [ox, oy, oz, sc] of offsets) {
    const lobe = new THREE.Mesh(geo, mats.bushLeaf);
    lobe.position.set(ox * scale, oy * scale, oz * scale);
    lobe.scale.set(sc, sc * 0.84, sc);
    lobe.castShadow = true;
    lobe.receiveShadow = true;
    g.add(lobe);
  }

  // Vibrant tropical flower accents
  const flowerMat = new THREE.MeshStandardMaterial({
    color: blossomHex,
    emissive: blossomHex,
    emissiveIntensity: 0.18,
    roughness: 0.55,
  });
  const flowerGeo = new THREE.SphereGeometry(0.11 * scale, 6, 5);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const fl = new THREE.Mesh(flowerGeo, flowerMat);
    fl.position.set(Math.cos(a) * 0.52 * scale, (0.52 + (i % 2) * 0.22) * scale, Math.sin(a) * 0.52 * scale);
    g.add(fl);
  }
  return g;
}

export interface StructureBoxCollider {
  lx: number;
  lz: number;
  halfW: number;
  halfD: number;
  rotY: number;
  minY: number;
  maxY: number;
}

export interface StructureFloorPad {
  lx: number;
  lz: number;
  halfW: number;
  halfD: number;
  rotY: number;
  floorY: number;
  rampEndY?: number; // If set, smoothly interpolates from floorY (at local z = +halfD) to rampEndY (at local z = -halfD)
}

export interface IslandChestRecord {
  id: string;
  lx: number;
  ly: number;
  lz: number;
  label: string;
  tier: 'house' | 'tavern' | 'watchtower' | 'temple';
  looted: boolean;
  mesh: THREE.Group;
  lidPivot: THREE.Object3D;
}

export interface IslandTreeRecord {
  id: string;
  lx: number;
  lz: number;
  baseY: number;
  scale: number;
  hp: number;
  maxHp: number;
  chopped: boolean;
  falling: boolean;
  fallProgress: number;
  fallAxisX: number;
  fallAxisZ: number;
  shakeTimer: number;
  group: THREE.Group;
  upperGroup: THREE.Group;
  collider: IslandCollider;
}

interface StructureBuildCollector {
  ox: number;
  oy: number;
  oz: number;
  rotY: number;
  boxes: StructureBoxCollider[];
  floors: StructureFloorPad[];
  chests: IslandChestRecord[];
}

function toIslandLocal(col: StructureBuildCollector, sx: number, sz: number): { lx: number; lz: number } {
  const c = Math.cos(col.rotY);
  const s = Math.sin(col.rotY);
  return {
    lx: col.ox + sx * c + sz * s,
    lz: col.oz - sx * s + sz * c,
  };
}

function registerBoxWall(
  col: StructureBuildCollector,
  sx: number,
  syMin: number,
  syMax: number,
  sz: number,
  w: number,
  d: number,
  extraRotY = 0,
) {
  const p = toIslandLocal(col, sx, sz);
  col.boxes.push({
    lx: p.lx,
    lz: p.lz,
    halfW: w * 0.5,
    halfD: d * 0.5,
    rotY: col.rotY + extraRotY,
    minY: col.oy + syMin,
    maxY: col.oy + syMax,
  });
}

function registerFloorPad(
  col: StructureBuildCollector,
  sx: number,
  sy: number,
  sz: number,
  w: number,
  d: number,
  rampEndSy?: number,
  extraRotY = 0,
) {
  const p = toIslandLocal(col, sx, sz);
  col.floors.push({
    lx: p.lx,
    lz: p.lz,
    halfW: w * 0.5,
    halfD: d * 0.5,
    rotY: col.rotY + extraRotY,
    floorY: col.oy + sy,
    rampEndY: rampEndSy !== undefined ? col.oy + rampEndSy : undefined,
  });
}

function buildInteriorLootChest(
  id: string,
  label: string,
  tier: IslandChestRecord['tier'],
  mats: ProceduralMaterialBank,
  looted: boolean,
): { group: THREE.Group; lidPivot: THREE.Group } {
  const g = new THREE.Group();
  const isTemple = tier === 'temple';
  const bodyMat = isTemple ? mats.brass : mats.crateWood;
  const trimMat = isTemple ? mats.iron : mats.brass;

  const base = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.52, 0.66), bodyMat);
  base.position.y = 0.26;
  base.castShadow = true;
  base.receiveShadow = true;
  g.add(base);

  const lidPivot = new THREE.Group();
  lidPivot.position.set(0, 0.52, -0.33);
  const lid = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.2, 0.7), bodyMat);
  lid.position.set(0, 0.1, 0.33);
  lid.castShadow = true;
  lidPivot.add(lid);
  const band = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.07, 0.72), trimMat);
  band.position.set(0, 0.04, 0.33);
  lidPivot.add(band);

  if (looted) {
    lidPivot.rotation.x = -1.25;
  } else {
    const clasp = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.18, 0.08),
      new THREE.MeshBasicMaterial({ color: isTemple ? 0x48cae4 : 0xffd166 }),
    );
    clasp.position.set(0, -0.02, 0.68);
    lidPivot.add(clasp);
  }
  g.add(lidPivot);
  g.userData = { chestId: id, label, tier };
  return { group: g, lidPivot };
}

function addLanternProp(parent: THREE.Group, x: number, y: number, z: number, mats: ProceduralMaterialBank, hanging = false) {
  if (hanging) {
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.62, 5), mats.iron);
    chain.position.set(x, y + 0.34, z);
    parent.add(chain);
  }
  const frame = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.34, 6), mats.iron);
  frame.position.set(x, y, z);
  const glow = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 7, 6),
    new THREE.MeshBasicMaterial({ color: 0xffca63 }),
  );
  glow.position.set(x, y, z);
  parent.add(frame, glow);
}

/**
 * Enterable Coastal Island House — open 1.9m doorway, framed open windows,
 * walkable front porch + entry steps, furnished interior (bed, table, hanging lantern, loot chest),
 * and deep foundation pilings so hillside placement never floats.
 */
function buildEnterableHouse(
  col: StructureBuildCollector,
  mats: ProceduralMaterialBank,
  chestId: string,
  chestLooted: boolean,
): THREE.Group {
  const g = new THREE.Group();
  const wallH = 3.0;
  const floorY = 0.24;

  // Main timber deck + front porch
  const floor = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.26, 6.8), mats.raftPlank);
  floor.position.set(0, 0.11, 0.6);
  floor.receiveShadow = true;
  floor.castShadow = true;
  g.add(floor);
  registerFloorPad(col, 0, floorY, 0.6, 5.6, 6.8);

  // Deep foundation pilings into sloped terrain
  const stiltGeo = new THREE.CylinderGeometry(0.16, 0.2, 4.2, 7);
  for (const sx of [-2.55, 0, 2.55]) {
    for (const sz of [-2.55, 0.6, 3.7]) {
      const stilt = new THREE.Mesh(stiltGeo, mats.darkWood);
      stilt.position.set(sx, -2.05, sz);
      stilt.castShadow = true;
      g.add(stilt);
    }
  }

  // Walkable front entry steps connecting island ground to porch (local z: 4.0 to 5.6)
  for (let step = 0; step < 3; step++) {
    const tread = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.16, 0.56), mats.raftPlank);
    tread.position.set(0, 0.14 - step * 0.22, 4.25 + step * 0.48);
    tread.receiveShadow = true;
    tread.castShadow = true;
    g.add(tread);
  }
  registerFloorPad(col, 0, -0.58, 4.75, 2.5, 1.85, floorY);

  // Back wall (z = -2.65)
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(5.4, wallH, 0.24), mats.darkWood);
  backWall.position.set(0, floorY + wallH * 0.5, -2.65);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  g.add(backWall);
  registerBoxWall(col, 0, 0, wallH + 0.4, -2.65, 5.5, 0.36);

  // Left & Right walls with framed open windows (x = ±2.65, z = -2.65..+2.35)
  for (const side of [-1, 1]) {
    const wx = side * 2.65;
    const lower = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.08, 5.1), mats.darkWood);
    lower.position.set(wx, floorY + 0.54, -0.15);
    lower.castShadow = true;
    lower.receiveShadow = true;
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.72, 5.1), mats.darkWood);
    upper.position.set(wx, floorY + wallH - 0.36, -0.15);
    upper.castShadow = true;
    const pierA = new THREE.Mesh(new THREE.BoxGeometry(0.26, 1.25, 1.5), mats.darkWood);
    pierA.position.set(wx, floorY + 1.68, -1.9);
    const pierB = new THREE.Mesh(new THREE.BoxGeometry(0.26, 1.25, 1.5), mats.darkWood);
    pierB.position.set(wx, floorY + 1.68, 1.6);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.1, 2.15), mats.raftPlank);
    sill.position.set(wx, floorY + 1.1, -0.15);
    g.add(lower, upper, pierA, pierB, sill);
    registerBoxWall(col, wx, 0, wallH + 0.4, -0.15, 0.38, 5.2);
  }

  // Front wall with wide 1.95m OPEN WALK-THROUGH DOORWAY (z = +2.35)
  for (const side of [-1, 1]) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(1.72, wallH, 0.24), mats.darkWood);
    panel.position.set(side * 1.84, floorY + wallH * 0.5, 2.35);
    panel.castShadow = true;
    panel.receiveShadow = true;
    g.add(panel);
    registerBoxWall(col, side * 1.84, 0, wallH + 0.4, 2.35, 1.78, 0.36);
  }
  // Doorway header transom beam (y = 2.48..3.24 so 1.7m player walks straight under!)
  const header = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.68, 0.26), mats.darkWood);
  header.position.set(0, floorY + wallH - 0.34, 2.35);
  header.castShadow = true;
  g.add(header);

  // Porch corner posts
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, wallH, 6), mats.darkWood);
    post.position.set(side * 2.55, floorY + wallH * 0.5, 3.72);
    post.castShadow = true;
    g.add(post);
  }

  // Pitched Gable Roof overhanging the porch
  const roofL = new THREE.Mesh(new THREE.BoxGeometry(3.65, 0.22, 7.2), mats.raftPlank);
  roofL.position.set(-1.45, floorY + wallH + 0.72, 0.58);
  roofL.rotation.z = 0.46;
  roofL.castShadow = true;
  roofL.receiveShadow = true;
  const roofR = new THREE.Mesh(new THREE.BoxGeometry(3.65, 0.22, 7.2), mats.raftPlank);
  roofR.position.set(1.45, floorY + wallH + 0.72, 0.58);
  roofR.rotation.z = -0.46;
  roofR.castShadow = true;
  roofR.receiveShadow = true;
  const ridgeBeam = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 7.3), mats.darkWood);
  ridgeBeam.position.set(0, floorY + wallH + 1.48, 0.58);
  g.add(roofL, roofR, ridgeBeam);

  // Cozy furnished interior: bed, wooden table, barrel, glowing hanging lantern, and loot chest!
  const bedFrame = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.36, 2.05), mats.darkWood);
  bedFrame.position.set(-1.75, floorY + 0.18, -1.25);
  const mattress = new THREE.Mesh(
    new THREE.BoxGeometry(1.04, 0.18, 1.92),
    new THREE.MeshStandardMaterial({ color: 0x2a9d8f, roughness: 0.85 }),
  );
  mattress.position.set(-1.75, floorY + 0.44, -1.25);
  const pillow = new THREE.Mesh(
    new THREE.BoxGeometry(0.84, 0.14, 0.38),
    new THREE.MeshStandardMaterial({ color: 0xf4ece0, roughness: 0.9 }),
  );
  pillow.position.set(-1.75, floorY + 0.56, -1.96);
  g.add(bedFrame, mattress, pillow);

  const tableTop = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.12, 0.85), mats.raftPlank);
  tableTop.position.set(1.65, floorY + 0.84, -0.45);
  const tableLeg = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.8, 0.55), mats.darkWood);
  tableLeg.position.set(1.65, floorY + 0.4, -0.45);
  const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.07, 0.18, 7), mats.crateWood);
  mug.position.set(1.52, floorY + 0.98, -0.38);
  g.add(tableTop, tableLeg, mug);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.38, 0.88, 9), mats.barrelWood);
  barrel.position.set(1.9, floorY + 0.44, 1.35);
  g.add(barrel);

  addLanternProp(g, 0, floorY + wallH - 0.15, -0.2, mats, true);
  addLanternProp(g, 1.55, floorY + 2.3, 3.72, mats, false);

  // Interactive Interior Loot Chest
  const chestLocalX = 0.25;
  const chestLocalZ = -1.92;
  const builtChest = buildInteriorLootChest(chestId, 'House Supply Chest', 'house', mats, chestLooted);
  builtChest.group.position.set(chestLocalX, floorY, chestLocalZ);
  g.add(builtChest.group);
  const cWorld = toIslandLocal(col, chestLocalX, chestLocalZ);
  col.chests.push({
    id: chestId,
    lx: cWorld.lx,
    ly: col.oy + floorY + 0.4,
    lz: cWorld.lz,
    label: 'House Supply Chest',
    tier: 'house',
    looted: chestLooted,
    mesh: builtChest.group,
    lidPivot: builtChest.lidPivot,
  });

  return g;
}

/**
 * Enterable Two-Story Harbor Tavern / Island Manor (for Big & Massive islands) —
 * Spacious main hall with double-wide open doorway, bar counter, tables, hearth,
 * lootable Captain's Chest, AND an interior staircase leading to an overlook balcony!
 */
function buildEnterableTavern(
  col: StructureBuildCollector,
  mats: ProceduralMaterialBank,
  chestId: string,
  chestLooted: boolean,
): THREE.Group {
  const g = new THREE.Group();
  const floorY = 0.26;
  const upperY = 3.25;
  const wallH = 5.6;

  // Ground floor + wide veranda porch
  const floor = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.28, 9.0), mats.raftPlank);
  floor.position.set(0, 0.12, 0.8);
  floor.receiveShadow = true;
  floor.castShadow = true;
  g.add(floor);
  registerFloorPad(col, 0, floorY, 0.8, 8.6, 9.0);

  // Sturdy foundation stilts
  const stiltGeo = new THREE.CylinderGeometry(0.2, 0.24, 5.2, 7);
  for (const sx of [-4.0, -1.4, 1.4, 4.0]) {
    for (const sz of [-3.4, 0.8, 5.0]) {
      const stilt = new THREE.Mesh(stiltGeo, mats.darkWood);
      stilt.position.set(sx, -2.5, sz);
      g.add(stilt);
    }
  }

  // Wide front entry steps
  for (let step = 0; step < 4; step++) {
    const tread = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.16, 0.56), mats.raftPlank);
    tread.position.set(0, 0.14 - step * 0.22, 5.5 + step * 0.48);
    tread.receiveShadow = true;
    g.add(tread);
  }
  registerFloorPad(col, 0, -0.78, 6.2, 3.4, 2.2, floorY);

  // Back wall (z = -3.6)
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(8.4, wallH, 0.28), mats.darkWood);
  backWall.position.set(0, floorY + wallH * 0.5, -3.6);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  g.add(backWall);
  registerBoxWall(col, 0, 0, wallH + 0.5, -3.6, 8.5, 0.42);

  // Left & Right full-height walls with ground & upper windows
  for (const side of [-1, 1]) {
    const wx = side * 4.2;
    const baseWall = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.15, 7.2), mats.darkWood);
    baseWall.position.set(wx, floorY + 0.58, -0.05);
    const midBand = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.9, 7.2), mats.darkWood);
    midBand.position.set(wx, floorY + 3.25, -0.05);
    const topBand = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.6, 7.2), mats.darkWood);
    topBand.position.set(wx, floorY + wallH - 0.3, -0.05);
    for (const pz of [-3.1, 0, 3.0]) {
      const colMesh = new THREE.Mesh(new THREE.BoxGeometry(0.32, wallH, 0.9), mats.darkWood);
      colMesh.position.set(wx, floorY + wallH * 0.5, pz);
      g.add(colMesh);
    }
    g.add(baseWall, midBand, topBand);
    registerBoxWall(col, wx, 0, wallH + 0.5, -0.05, 0.42, 7.3);
  }

  // Front wall (z = +3.5) with wide 2.4m OPEN DOUBLE DOORWAY
  for (const side of [-1, 1]) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(3.0, wallH, 0.28), mats.darkWood);
    panel.position.set(side * 2.75, floorY + wallH * 0.5, 3.5);
    panel.castShadow = true;
    g.add(panel);
    registerBoxWall(col, side * 2.75, 0, wallH + 0.5, 3.5, 3.05, 0.42);
  }
  // Upper doorway header & balcony opening
  const transom = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.72, 0.3), mats.darkWood);
  transom.position.set(0, floorY + 2.75, 3.5);
  const upperDoorBeam = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.55, 0.3), mats.darkWood);
  upperDoorBeam.position.set(0, floorY + wallH - 0.28, 3.5);
  g.add(transom, upperDoorBeam);

  // Second-floor interior gallery + exterior front balcony overlooking the bay!
  const upperDeckBack = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.24, 3.6), mats.raftPlank);
  upperDeckBack.position.set(0, upperY - 0.12, -1.75);
  upperDeckBack.receiveShadow = true;
  g.add(upperDeckBack);
  registerFloorPad(col, 0, upperY, -1.75, 8.2, 3.6);

  const upperDeckRight = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.24, 3.6), mats.raftPlank);
  upperDeckRight.position.set(2.15, upperY - 0.12, 1.85);
  upperDeckRight.receiveShadow = true;
  g.add(upperDeckRight);
  registerFloorPad(col, 2.15, upperY, 1.85, 3.8, 3.6);

  const balconyDeck = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.24, 1.85), mats.raftPlank);
  balconyDeck.position.set(0, upperY - 0.12, 4.4);
  balconyDeck.receiveShadow = true;
  g.add(balconyDeck);
  registerFloorPad(col, 0, upperY, 4.4, 8.4, 1.85);

  // Balcony safety rail + front veranda posts
  const balcRail = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.14, 0.14), mats.darkWood);
  balcRail.position.set(0, upperY + 0.92, 5.22);
  g.add(balcRail);
  registerBoxWall(col, 0, upperY, upperY + 1.1, 5.22, 8.4, 0.25);
  for (const sx of [-4.0, -1.5, 1.5, 4.0]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.14, wallH, 6), mats.darkWood);
    post.position.set(sx, floorY + wallH * 0.5, 5.15);
    g.add(post);
  }

  // Interior walkable wooden staircase on the left side (x = -2.85, climbing from z = +2.8 to z = -0.3)
  const stairSteps = 10;
  for (let i = 0; i < stairSteps; i++) {
    const t = (i + 0.5) / stairSteps;
    const step = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.16, 0.42), mats.raftPlank);
    step.position.set(-2.95, floorY + t * (upperY - floorY), 2.7 - t * 3.1);
    step.receiveShadow = true;
    step.castShadow = true;
    g.add(step);
  }
  registerFloorPad(col, -2.95, floorY, 1.15, 2.0, 3.3, upperY);

  // Grand pitched roof
  const roofL = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.24, 9.6), mats.raftPlank);
  roofL.position.set(-2.2, floorY + wallH + 0.95, 0.78);
  roofL.rotation.z = 0.42;
  roofL.castShadow = true;
  const roofR = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.24, 9.6), mats.raftPlank);
  roofR.position.set(2.2, floorY + wallH + 0.95, 0.78);
  roofR.rotation.z = -0.42;
  roofR.castShadow = true;
  g.add(roofL, roofR);

  // Interior tavern furnishings: oak bar counter, barrels, stone hearth, hanging lanterns
  const barCounter = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.05, 0.72), mats.darkWood);
  barCounter.position.set(1.8, floorY + 0.52, -1.65);
  const barTop = new THREE.Mesh(new THREE.BoxGeometry(3.55, 0.12, 0.92), mats.raftPlank);
  barTop.position.set(1.8, floorY + 1.08, -1.65);
  g.add(barCounter, barTop);

  for (let i = 0; i < 3; i++) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.38, 0.9, 9), mats.barrelWood);
    b.position.set(1.1 + i * 0.9, floorY + 0.45, -2.85);
    g.add(b);
  }

  // Warm tavern hearth glow
  const hearth = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.6, 0.8), mats.rock);
  hearth.position.set(-1.3, floorY + 0.8, -3.1);
  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.32, 0.7, 6),
    new THREE.MeshBasicMaterial({ color: 0xff8c2b }),
  );
  flame.position.set(-1.3, floorY + 0.55, -2.75);
  g.add(hearth, flame);

  addLanternProp(g, 0, floorY + 2.6, 0.6, mats, true);
  addLanternProp(g, 0, upperY + 2.2, 0.2, mats, true);
  addLanternProp(g, -1.6, floorY + 2.3, 5.15, mats, false);
  addLanternProp(g, 1.6, floorY + 2.3, 5.15, mats, false);

  // Upstairs Captain's Tavern Treasure Chest
  const cx = 1.9;
  const cz = -2.45;
  const builtChest = buildInteriorLootChest(chestId, "Captain's Tavern Chest", 'tavern', mats, chestLooted);
  builtChest.group.position.set(cx, upperY, cz);
  g.add(builtChest.group);
  const cWorld = toIslandLocal(col, cx, cz);
  col.chests.push({
    id: chestId,
    lx: cWorld.lx,
    ly: col.oy + upperY + 0.4,
    lz: cWorld.lz,
    label: "Captain's Tavern Chest",
    tier: 'tavern',
    looted: chestLooted,
    mesh: builtChest.group,
    lidPivot: builtChest.lidPivot,
  });

  return g;
}

/**
 * Enterable Cliffside Watchtower / Lookout Outpost —
 * Open ground timber room + walkable ramp up to a high panoramic lookout deck with a beacon fire!
 */
function buildEnterableWatchtower(
  col: StructureBuildCollector,
  mats: ProceduralMaterialBank,
  chestId: string,
  chestLooted: boolean,
): THREE.Group {
  const g = new THREE.Group();
  const floorY = 0.24;
  const deckY = 3.6;

  // Ground deck + deep stilts
  const baseFloor = new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.26, 5.0), mats.raftPlank);
  baseFloor.position.set(0, 0.11, 0);
  baseFloor.receiveShadow = true;
  g.add(baseFloor);
  registerFloorPad(col, 0, floorY, 0, 5.0, 5.0);

  const stiltGeo = new THREE.CylinderGeometry(0.18, 0.22, 4.6, 7);
  for (const sx of [-2.2, 2.2]) {
    for (const sz of [-2.2, 2.2]) {
      const stilt = new THREE.Mesh(stiltGeo, mats.darkWood);
      stilt.position.set(sx, -2.2, sz);
      g.add(stilt);

      // Tall corner watchtower timbers
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 6.4, 7), mats.darkWood);
      pillar.position.set(sx, floorY + 3.2, sz);
      pillar.castShadow = true;
      g.add(pillar);
    }
  }

  // Entry ramp on front (+Z)
  for (let i = 0; i < 3; i++) {
    const tread = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.16, 0.55), mats.raftPlank);
    tread.position.set(0, 0.12 - i * 0.22, 2.75 + i * 0.45);
    g.add(tread);
  }
  registerFloorPad(col, 0, -0.58, 3.25, 2.3, 1.7, floorY);

  // Ground enclosure walls (leaving open front doorway)
  const backW = new THREE.Mesh(new THREE.BoxGeometry(4.6, 3.1, 0.24), mats.darkWood);
  backW.position.set(0, floorY + 1.55, -2.25);
  const leftW = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.1, 4.6), mats.darkWood);
  leftW.position.set(-2.25, floorY + 1.55, 0);
  g.add(backW, leftW);
  registerBoxWall(col, 0, 0, 3.3, -2.25, 4.7, 0.36);
  registerBoxWall(col, -2.25, 0, 3.3, 0, 0.36, 4.7);

  // Exterior walkable wooden staircase on the right (+X) climbing from ground floor up to lookout deck!
  const stairX = 3.1;
  for (let i = 0; i < 11; i++) {
    const t = (i + 0.5) / 11;
    const step = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.16, 0.46), mats.raftPlank);
    step.position.set(stairX, floorY + t * (deckY - floorY), 2.3 - t * 4.5);
    step.receiveShadow = true;
    g.add(step);
  }
  registerFloorPad(col, stairX, floorY, 0.05, 1.7, 4.7, deckY);

  // Upper lookout platform (extended right to meet stairs cleanly)
  const upperDeck = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.24, 5.4), mats.raftPlank);
  upperDeck.position.set(0.65, deckY - 0.12, 0);
  upperDeck.receiveShadow = true;
  upperDeck.castShadow = true;
  g.add(upperDeck);
  registerFloorPad(col, 0.65, deckY, 0, 6.6, 5.4);

  // Upper lookout railings (leaving stairway landing open at +X, -Z)
  const railFront = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.14, 0.14), mats.darkWood);
  railFront.position.set(0, deckY + 0.96, 2.55);
  const railBack = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.14, 0.14), mats.darkWood);
  railBack.position.set(0, deckY + 0.96, -2.55);
  const railLeft = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 5.2), mats.darkWood);
  railLeft.position.set(-2.55, deckY + 0.96, 0);
  g.add(railFront, railBack, railLeft);
  registerBoxWall(col, 0, deckY, deckY + 1.1, 2.55, 5.2, 0.24);
  registerBoxWall(col, 0, deckY, deckY + 1.1, -2.55, 5.2, 0.24);
  registerBoxWall(col, -2.55, deckY, deckY + 1.1, 0, 0.24, 5.2);

  // Canopy roof + blazing lighthouse beacon fire on top
  const cap = new THREE.Mesh(new THREE.ConeGeometry(3.8, 1.85, 4), mats.raftPlank);
  cap.position.set(0, deckY + 3.55, 0);
  cap.rotation.y = Math.PI / 4;
  cap.castShadow = true;
  const beaconBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.42, 0.42, 8), mats.iron);
  beaconBowl.position.set(0, deckY + 4.58, 0);
  const beaconFlame = new THREE.Mesh(
    new THREE.ConeGeometry(0.48, 1.2, 7),
    new THREE.MeshBasicMaterial({ color: 0xffa62b }),
  );
  beaconFlame.position.set(0, deckY + 5.22, 0);
  g.add(cap, beaconBowl, beaconFlame);

  // Supply Chest inside ground room
  const builtChest = buildInteriorLootChest(chestId, 'Watchtower Supply Chest', 'watchtower', mats, chestLooted);
  builtChest.group.position.set(-0.9, floorY, -1.25);
  g.add(builtChest.group);
  const cWorld = toIslandLocal(col, -0.9, -1.25);
  col.chests.push({
    id: chestId,
    lx: cWorld.lx,
    ly: col.oy + floorY + 0.4,
    lz: cWorld.lz,
    label: 'Watchtower Supply Chest',
    tier: 'watchtower',
    looted: chestLooted,
    mesh: builtChest.group,
    lidPivot: builtChest.lidPivot,
  });

  return g;
}

/**
 * Enterable Ancient Stone Temple / Island Sanctuary —
 * Stepped stone terrace, tall open portal archway, carved colonnade walls, glowing braziers,
 * and a central Ancient Relic Altar Chest you can walk right up to!
 */
function buildEnterableTemple(
  col: StructureBuildCollector,
  mats: ProceduralMaterialBank,
  chestId: string,
  chestLooted: boolean,
): THREE.Group {
  const g = new THREE.Group();
  const floorY = 0.65;
  const wallH = 4.2;

  // Deep stone foundation plinth so slopes never leave floating edges
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(8.6, 4.4, 8.6), mats.rock);
  plinth.position.set(0, floorY - 2.2, 0);
  plinth.receiveShadow = true;
  plinth.castShadow = true;
  g.add(plinth);
  registerFloorPad(col, 0, floorY, 0, 8.6, 8.6);

  // Stepped stone grand staircase on +Z face
  for (let i = 0; i < 4; i++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(3.4 + i * 0.35, 0.24, 0.62), mats.rock);
    step.position.set(0, floorY - 0.14 - i * 0.24, 4.5 + i * 0.52);
    step.receiveShadow = true;
    g.add(step);
  }
  registerFloorPad(col, 0, floorY - 1.1, 5.25, 3.8, 2.3, floorY);

  // Back sanctuary wall + side colonnade walls (open arches along sides!)
  const backW = new THREE.Mesh(new THREE.BoxGeometry(8.0, wallH, 0.72), mats.rock);
  backW.position.set(0, floorY + wallH * 0.5, -3.75);
  backW.castShadow = true;
  g.add(backW);
  registerBoxWall(col, 0, 0, wallH + 1, -3.75, 8.1, 0.84);

  // 8 Stone Colonnade Pillars around perimeter (leaving wide 2.8m front portal open!)
  const pillarPositions: Array<[number, number]> = [
    [-3.6, -3.4], [3.6, -3.4],
    [-3.6, -1.1], [3.6, -1.1],
    [-3.6, 1.3], [3.6, 1.3],
    [-3.6, 3.6], [3.6, 3.6],
    [-1.7, 3.6], [1.7, 3.6],
  ];
  for (const [px, pz] of pillarPositions) {
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, wallH, 8), mats.rock);
    pillar.position.set(px, floorY + wallH * 0.5, pz);
    pillar.castShadow = true;
    pillar.receiveShadow = true;
    g.add(pillar);
    registerBoxWall(col, px, 0, wallH + 1, pz, 0.92, 0.92);
  }

  // Carved stone entablature lintel beams overhead + weathered broken arch roof
  const lintelFront = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.78, 0.95), mats.rock);
  lintelFront.position.set(0, floorY + wallH + 0.35, 3.6);
  const lintelL = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.78, 8.2), mats.rock);
  lintelL.position.set(-3.6, floorY + wallH + 0.35, 0);
  const lintelR = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.78, 8.2), mats.rock);
  lintelR.position.set(3.6, floorY + wallH + 0.35, 0);
  const roofBack = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.45, 4.4), mats.rock);
  roofBack.position.set(0, floorY + wallH + 0.85, -1.8);
  roofBack.castShadow = true;
  g.add(lintelFront, lintelL, lintelR, roofBack);

  // Glowing cyan rune braziers flanking the sanctuary interior
  const runeGlowMat = new THREE.MeshBasicMaterial({ color: 0x48cae4 });
  for (const side of [-1, 1]) {
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.48, 1.0, 6), mats.rock);
    stand.position.set(side * 2.2, floorY + 0.5, -1.6);
    const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), runeGlowMat);
    orb.position.set(side * 2.2, floorY + 1.35, -1.6);
    g.add(stand, orb);
  }

  // Central Stone Altar Pedestal + Ancient Relic Chest
  const altar = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.56, 1.4), mats.rock);
  altar.position.set(0, floorY + 0.28, -1.45);
  g.add(altar);

  const builtChest = buildInteriorLootChest(chestId, 'Ancient Temple Relic Chest', 'temple', mats, chestLooted);
  builtChest.group.position.set(0, floorY + 0.56, -1.45);
  g.add(builtChest.group);
  const cWorld = toIslandLocal(col, 0, -1.45);
  col.chests.push({
    id: chestId,
    lx: cWorld.lx,
    ly: col.oy + floorY + 0.96,
    lz: cWorld.lz,
    label: 'Ancient Temple Relic Chest',
    tier: 'temple',
    looted: chestLooted,
    mesh: builtChest.group,
    lidPivot: builtChest.lidPivot,
  });

  return g;
}

/**
 * Walkable Coastal Wooden Harbor Pier extending from sandy beach into turquoise ocean shallows.
 */
function buildIslandDock(col: StructureBuildCollector, mats: ProceduralMaterialBank): THREE.Group {
  const g = new THREE.Group();
  const deckY = 0.72;
  const dockLen = 11.5;

  const deck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.24, dockLen), mats.raftPlank);
  deck.position.set(0, deckY - 0.12, dockLen * 0.5);
  deck.receiveShadow = true;
  deck.castShadow = true;
  g.add(deck);
  registerFloorPad(col, 0, deckY, dockLen * 0.5, 3.4, dockLen);

  // Beach approach ramp
  const ramp = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.18, 2.6), mats.raftPlank);
  ramp.position.set(0, deckY - 0.35, -1.15);
  ramp.rotation.x = 0.22;
  ramp.receiveShadow = true;
  g.add(ramp);
  registerFloorPad(col, 0, deckY, -1.15, 3.2, 2.6, deckY - 0.58);

  // Pilings & mooring bollards
  const pilingGeo = new THREE.CylinderGeometry(0.16, 0.2, 4.4, 7);
  for (let z = 0.8; z <= dockLen - 0.6; z += 2.6) {
    for (const sx of [-1.52, 1.52]) {
      const p = new THREE.Mesh(pilingGeo, mats.darkWood);
      p.position.set(sx, deckY - 1.75, z);
      p.castShadow = true;
      g.add(p);
    }
  }
  // Pier end lantern post & supply crates
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.4, 6), mats.darkWood);
  post.position.set(1.38, deckY + 1.2, dockLen - 0.7);
  g.add(post);
  addLanternProp(g, 1.38, deckY + 2.35, dockLen - 0.7, mats, false);

  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.78, 0.85), mats.crateWood);
  crate.position.set(-1.05, deckY + 0.39, dockLen - 1.4);
  crate.castShadow = true;
  g.add(crate);

  return g;
}

export function buildSharkMesh(scale = 1, primaryColor = '#466173', accentColor = '#dce8ee'): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: primaryColor, roughness: 0.42, metalness: 0.12 });
  const bellyMat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.55, metalness: 0.05 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111111 });

  const torso = new THREE.Mesh(new THREE.ConeGeometry(0.55 * scale, 2.8 * scale, 10), bodyMat);
  torso.rotation.x = Math.PI / 2;
  torso.scale.set(0.85, 1, 1.05);
  torso.castShadow = true;
  g.add(torso);

  const snout = new THREE.Mesh(new THREE.ConeGeometry(0.46 * scale, 1.35 * scale, 10), bodyMat);
  snout.rotation.x = -Math.PI / 2;
  snout.position.z = 1.95 * scale;
  g.add(snout);

  const belly = new THREE.Mesh(new THREE.BoxGeometry(0.62 * scale, 0.26 * scale, 2.1 * scale), bellyMat);
  belly.position.set(0, -0.28 * scale, 0.45 * scale);
  g.add(belly);

  const dorsal = new THREE.Mesh(new THREE.ConeGeometry(0.28 * scale, 1.05 * scale, 5), bodyMat);
  dorsal.position.set(0, 0.68 * scale, 0.35 * scale);
  dorsal.rotation.x = -0.35;
  dorsal.castShadow = true;
  g.add(dorsal);

  for (const s of [-1, 1]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(1.15 * scale, 0.09 * scale, 0.52 * scale), bodyMat);
    fin.position.set(s * 0.78 * scale, -0.12 * scale, 0.55 * scale);
    fin.rotation.y = s * -0.4;
    fin.rotation.z = s * -0.25;
    g.add(fin);

    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.08 * scale, 6, 6), eyeMat);
    eye.position.set(s * 0.32 * scale, 0.12 * scale, 1.55 * scale);
    g.add(eye);
  }

  const tailGroup = new THREE.Group();
  tailGroup.position.set(0, 0, -1.35 * scale);
  tailGroup.name = 'shark_tail';
  const tailSeg = new THREE.Mesh(new THREE.ConeGeometry(0.32 * scale, 1.3 * scale, 7), bodyMat);
  tailSeg.rotation.x = Math.PI / 2;
  tailSeg.position.z = -0.55 * scale;
  tailGroup.add(tailSeg);
  const caudal = new THREE.Mesh(new THREE.BoxGeometry(0.12 * scale, 1.35 * scale, 0.55 * scale), bodyMat);
  caudal.position.set(0, 0.15 * scale, -1.18 * scale);
  caudal.rotation.x = 0.22;
  tailGroup.add(caudal);
  g.add(tailGroup);

  return g;
}

export function buildHumanoidMesh(opts: {
  skinColor: string;
  outfitColor: string;
  hatColor?: string;
  hairColor?: string;
  isPirate?: boolean;
  scale?: number;
}): THREE.Group {
  const s = opts.scale ?? 1;
  const g = new THREE.Group();
  const skinMat = new THREE.MeshStandardMaterial({ color: opts.skinColor, roughness: 0.72 });
  const clothMat = new THREE.MeshStandardMaterial({ color: opts.outfitColor, roughness: 0.8 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x2b3645, roughness: 0.85 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x3b2618, roughness: 0.78 });
  const hairMat = new THREE.MeshStandardMaterial({ color: opts.hairColor ?? '#2c1e16', roughness: 0.86 });

  for (const side of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.16 * s, 0.82 * s, 0);
    leg.name = side < 0 ? 'leg_l' : 'leg_r';
    const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.22 * s, 0.58 * s, 0.24 * s), pantsMat);
    thigh.position.y = -0.29 * s;
    thigh.castShadow = true;
    leg.add(thigh);
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.23 * s, 0.26 * s, 0.28 * s), bootMat);
    boot.position.set(0, -0.68 * s, 0.03 * s);
    leg.add(boot);
    g.add(leg);
  }

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56 * s, 0.68 * s, 0.3 * s), clothMat);
  torso.position.y = 1.16 * s;
  torso.castShadow = true;
  g.add(torso);

  const belt = new THREE.Mesh(
    new THREE.BoxGeometry(0.58 * s, 0.1 * s, 0.33 * s),
    new THREE.MeshStandardMaterial({ color: 0x422814, roughness: 0.65 }),
  );
  belt.position.y = 0.87 * s;
  g.add(belt);

  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.38 * s, 1.44 * s, 0);
    arm.name = side < 0 ? 'arm_l' : 'arm_r';
    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.18 * s, 0.32 * s, 0.2 * s), clothMat);
    sleeve.position.y = -0.14 * s;
    arm.add(sleeve);
    const forearm = new THREE.Mesh(new THREE.BoxGeometry(0.15 * s, 0.32 * s, 0.16 * s), skinMat);
    forearm.position.y = -0.44 * s;
    arm.add(forearm);
    g.add(arm);
  }

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.42 * s, 0.42 * s, 0.42 * s), skinMat);
  head.position.y = 1.72 * s;
  head.castShadow = true;
  g.add(head);

  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x161616 });
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.06 * s, 0.06 * s, 0.04 * s), eyeMat);
    eye.position.set(side * 0.09 * s, 1.74 * s, 0.21 * s);
    g.add(eye);
  }

  const hair = new THREE.Mesh(new THREE.BoxGeometry(0.45 * s, 0.15 * s, 0.45 * s), hairMat);
  hair.position.y = 1.94 * s;
  g.add(hair);

  if (opts.isPirate) {
    const hatMat = new THREE.MeshStandardMaterial({ color: opts.hatColor ?? '#231f28', roughness: 0.8 });
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.42 * s, 0.44 * s, 0.07 * s, 6), hatMat);
    brim.position.y = 1.96 * s;
    g.add(brim);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.24 * s, 0.3 * s, 0.22 * s, 6), hatMat);
    crown.position.y = 2.08 * s;
    g.add(crown);
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.06 * s, 0.72 * s, 0.09 * s),
      new THREE.MeshStandardMaterial({ color: 0xc5cdd4, roughness: 0.25, metalness: 0.9 }),
    );
    blade.position.set(0.38 * s, 1.05 * s, 0.44 * s);
    blade.rotation.x = Math.PI / 2.6;
    g.add(blade);
  } else if (opts.hatColor) {
    const bandana = new THREE.Mesh(
      new THREE.BoxGeometry(0.46 * s, 0.1 * s, 0.46 * s),
      new THREE.MeshStandardMaterial({ color: opts.hatColor, roughness: 0.85 }),
    );
    bandana.position.y = 1.88 * s;
    g.add(bandana);
  }

  return g;
}

export function buildPirateShipMesh(mats: ProceduralMaterialBank): THREE.Group {
  const g = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.2, 13.5), mats.darkWood);
  hull.position.y = 0.8;
  hull.castShadow = true;
  g.add(hull);

  const bow = new THREE.Mesh(new THREE.ConeGeometry(2.9, 4.4, 4), mats.darkWood);
  bow.rotation.x = Math.PI / 2;
  bow.rotation.y = Math.PI / 4;
  bow.position.set(0, 1.15, 8.6);
  g.add(bow);

  const sternCabin = new THREE.Mesh(new THREE.BoxGeometry(5.4, 2.2, 3.8), mats.darkWood);
  sternCabin.position.set(0, 2.8, -4.6);
  sternCabin.castShadow = true;
  g.add(sternCabin);

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.32, 11.5, 9), mats.darkWood);
  mast.position.set(0, 6.2, 0.6);
  g.add(mast);

  const sail = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 5.8), mats.pirateSail);
  sail.position.set(0, 7.6, 0.95);
  g.add(sail);

  for (const sx of [-2.85, 2.85]) {
    for (const sz of [-1.2, 2.4]) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 1.3, 8), mats.iron);
      c.rotation.z = Math.PI / 2;
      c.position.set(sx, 1.9, sz);
      g.add(c);
    }
  }
  return g;
}

export function buildBossMesh(boss: BossDefinition, mats: ProceduralMaterialBank): THREE.Group {
  const s = boss.scale;
  const g = new THREE.Group();
  const pMat = new THREE.MeshStandardMaterial({ color: boss.primaryColor, roughness: 0.45, metalness: 0.22 });
  const aMat = new THREE.MeshStandardMaterial({
    color: boss.accentColor,
    emissive: boss.accentColor,
    emissiveIntensity: 0.35,
    roughness: 0.3,
    metalness: 0.4,
  });

  if (boss.archetype === 'megalodon') {
    const shark = buildSharkMesh(2.3 * s, boss.primaryColor, boss.accentColor);
    g.add(shark);
  } else if (boss.archetype === 'kraken' || boss.archetype === 'reef_hydra') {
    const mantle = new THREE.Mesh(new THREE.SphereGeometry(2.1 * s, 14, 12), pMat);
    mantle.scale.set(1, 1.35, 1);
    mantle.position.y = 2.4 * s;
    mantle.castShadow = true;
    g.add(mantle);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.42 * s, 10, 8), aMat);
      eye.position.set(side * 1.15 * s, 2.1 * s, 1.65 * s);
      g.add(eye);
    }
    const count = boss.archetype === 'kraken' ? 8 : 5;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const limb = new THREE.Group();
      limb.name = `boss_limb_${i}`;
      limb.position.set(Math.cos(a) * 1.8 * s, 1.2 * s, Math.sin(a) * 1.8 * s);
      const tent = new THREE.Mesh(new THREE.ConeGeometry(0.45 * s, 4.4 * s, 8), pMat);
      tent.position.set(Math.cos(a) * 1.4 * s, 1.1 * s, Math.sin(a) * 1.4 * s);
      tent.rotation.z = -Math.cos(a) * 0.6;
      tent.rotation.x = Math.sin(a) * 0.6;
      limb.add(tent);
      g.add(limb);
    }
  } else if (boss.archetype === 'crab_colossus') {
    const shell = new THREE.Mesh(new THREE.DodecahedronGeometry(2.6 * s, 1), pMat);
    shell.scale.set(1.25, 0.72, 1.0);
    shell.position.y = 1.9 * s;
    shell.castShadow = true;
    g.add(shell);
    for (const side of [-1, 1]) {
      const claw = new THREE.Mesh(new THREE.BoxGeometry(1.5 * s, 0.9 * s, 2.1 * s), aMat);
      claw.position.set(side * 2.8 * s, 1.8 * s, 2.1 * s);
      claw.name = side < 0 ? 'boss_limb_0' : 'boss_limb_1';
      g.add(claw);
      for (let l = 0; l < 3; l++) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.2 * s, 0.14 * s, 2.4 * s, 6), pMat);
        leg.position.set(side * 2.7 * s, 0.9 * s, (l - 1) * 1.3 * s);
        leg.rotation.z = side * 0.55;
        g.add(leg);
      }
    }
  } else if (boss.archetype === 'cursed_captain') {
    const cap = buildHumanoidMesh({
      skinColor: '#7a8a7e',
      outfitColor: boss.primaryColor,
      hatColor: boss.accentColor,
      isPirate: true,
      scale: 2.1 * s,
    });
    g.add(cap);
    const aura = new THREE.Mesh(new THREE.TorusGeometry(2.2 * s, 0.12 * s, 8, 24), aMat);
    aura.rotation.x = Math.PI / 2;
    aura.position.y = 0.4;
    g.add(aura);
  } else if (boss.archetype === 'ancient_automaton' || boss.archetype === 'coral_golem' || boss.archetype === 'tidal_titan') {
    const chest = new THREE.Mesh(new THREE.BoxGeometry(2.8 * s, 3.2 * s, 1.8 * s), pMat);
    chest.position.y = 3.2 * s;
    chest.castShadow = true;
    g.add(chest);
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.85 * s, 0), aMat);
    core.position.set(0, 3.4 * s, 0.92 * s);
    g.add(core);
    const head = new THREE.Mesh(new THREE.BoxGeometry(1.4 * s, 1.3 * s, 1.4 * s), pMat);
    head.position.y = 5.5 * s;
    g.add(head);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(1.1 * s, 0.28 * s, 0.2 * s), aMat);
    visor.position.set(0, 5.55 * s, 0.72 * s);
    g.add(visor);
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.95 * s, 3.1 * s, 0.95 * s), pMat);
      arm.position.set(side * 2.1 * s, 3.0 * s, 0.2 * s);
      arm.name = side < 0 ? 'boss_limb_0' : 'boss_limb_1';
      g.add(arm);
    }
  } else {
    const isRay = boss.archetype === 'abyssal_ray';
    if (isRay) {
      const wing = new THREE.Mesh(new THREE.ConeGeometry(4.4 * s, 1.2 * s, 4), pMat);
      wing.scale.set(1.4, 0.4, 1.1);
      wing.position.y = 1.6 * s;
      g.add(wing);
      const spine = new THREE.Mesh(new THREE.ConeGeometry(0.5 * s, 5.5 * s, 6), aMat);
      spine.rotation.x = Math.PI / 2;
      spine.position.set(0, 1.7 * s, -2.5 * s);
      g.add(spine);
    } else {
      for (let i = 0; i < 6; i++) {
        const seg = new THREE.Mesh(new THREE.SphereGeometry((1.45 - i * 0.16) * s, 10, 8), i % 2 === 0 ? pMat : mats.volcanicRock);
        seg.position.set(0, (1.4 + Math.sin(i * 0.9) * 1.1) * s, (2.2 - i * 1.55) * s);
        seg.name = `boss_limb_${i}`;
        seg.castShadow = true;
        g.add(seg);
      }
      const crest = new THREE.Mesh(new THREE.ConeGeometry(0.9 * s, 2.3 * s, 6), aMat);
      crest.position.set(0, 3.4 * s, 2.4 * s);
      crest.rotation.x = 0.45;
      g.add(crest);
    }
  }

  return g;
}

export interface IslandCollider {
  lx: number;
  lz: number;
  radius: number;
  active?: boolean;
}

export interface BuiltIslandChunk {
  group: THREE.Group;
  colliders: IslandCollider[];
  boxColliders: StructureBoxCollider[];
  floors: StructureFloorPad[];
  trees: IslandTreeRecord[];
  chests: IslandChestRecord[];
  swayNodes: THREE.Object3D[];
}

export function buildIslandChunkProps(
  islandId: string,
  biome: IslandBiome,
  radius: number,
  sizeTier: 'small' | 'big' | 'massive',
  seed: number,
  mats: ProceduralMaterialBank,
  getHeight: (lx: number, lz: number) => number,
  choppedTreeIds: Set<string>,
  lootedChestIds: Set<string>,
): BuiltIslandChunk {
  const group = new THREE.Group();
  const colliders: IslandCollider[] = [];
  const boxColliders: StructureBoxCollider[] = [];
  const floors: StructureFloorPad[] = [];
  const trees: IslandTreeRecord[] = [];
  const chests: IslandChestRecord[] = [];
  const swayNodes: THREE.Object3D[] = [];
  // Keep clear zones around enterable structures so trees/rocks never block doorways or poke through floors
  const clearZones: Array<{ lx: number; lz: number; r: number }> = [];

  let s = seed | 1;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };

  // High-resolution sculpted terrain mesh scaled to island size tier
  const segs = sizeTier === 'massive' ? 64 : sizeTier === 'big' ? 48 : 36;
  const geo = new THREE.PlaneGeometry(radius * 2.55, radius * 2.55, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cWetSand = new THREE.Color(biome === 'frozen' ? 0xbdd8eb : biome === 'volcanic' ? 0x2c2424 : 0xcfb274);
  const cSand = new THREE.Color(biome === 'frozen' ? 0xdbeeff : biome === 'volcanic' ? 0x453b3c : 0xebd79e);
  const cMid = new THREE.Color(
    biome === 'desert'
      ? 0xdcb46c
      : biome === 'volcanic'
        ? 0x3b2f2f
        : biome === 'frozen'
          ? 0xe8f4fa
          : biome === 'rocky'
            ? 0x627c4e
            : 0x4b9938,
  );
  const cPeak = new THREE.Color(
    biome === 'volcanic' ? 0x261c1d : biome === 'frozen' ? 0xffffff : 0x6d7479,
  );
  const tmp = new THREE.Color();

  const peakStart = sizeTier === 'massive' ? 9.5 : sizeTier === 'big' ? 7.2 : 5.6;
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const lz = pos.getZ(i);
    const h = getHeight(lx, lz);
    pos.setY(i, h);
    if (h < 0.35) {
      tmp.copy(cWetSand);
    } else if (h < 1.45) {
      tmp.copy(cWetSand).lerp(cSand, Math.min(1, (h - 0.35) / 1.1));
    } else if (h < peakStart) {
      tmp.copy(cSand).lerp(cMid, Math.min(1, (h - 1.45) / 2.2));
    } else {
      tmp.copy(cMid).lerp(cPeak, Math.min(1, (h - peakStart) / 6.0));
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const terrain = new THREE.Mesh(geo, mats.islandTerrain);
  terrain.receiveShadow = true;
  terrain.castShadow = true;
  group.add(terrain);

  const getGroundedHeight = (lx: number, lz: number, footRadius: number): number => {
    const hC = getHeight(lx, lz);
    if (footRadius <= 0.1) return hC;
    return Math.min(
      hC,
      getHeight(lx + footRadius, lz),
      getHeight(lx - footRadius, lz),
      getHeight(lx, lz + footRadius),
      getHeight(lx, lz - footRadius),
    );
  };

  const isInsideClearZone = (lx: number, lz: number, pad = 0): boolean => {
    for (const cz of clearZones) {
      const d = Math.hypot(lx - cz.lx, lz - cz.lz);
      if (d < cz.r + pad) return true;
    }
    return false;
  };

  // Helper to find a firm dry hillside/beach site for an enterable structure
  const findStructureSite = (
    preferredAngle: number,
    minFrac: number,
    maxFrac: number,
    footRadius: number,
    minH: number,
    maxH: number,
  ): { lx: number; lz: number; y: number; rotY: number } | null => {
    for (let attempt = 0; attempt < 24; attempt++) {
      const a = preferredAngle + (attempt === 0 ? 0 : (attempt % 2 === 0 ? 1 : -1) * Math.ceil(attempt / 2) * 0.28);
      for (const frac of [minFrac, (minFrac + maxFrac) * 0.5, maxFrac]) {
        const lx = Math.cos(a) * radius * frac;
        const lz = Math.sin(a) * radius * frac;
        if (isInsideClearZone(lx, lz, footRadius + 2.2)) continue;
        const hC = getHeight(lx, lz);
        const hMin = getGroundedHeight(lx, lz, footRadius * 0.72);
        const slope = hC - hMin;
        if (hMin >= minH && hC <= maxH && slope < 2.6) {
          // Face seaward (+Z local faces outward toward ocean)
          const rotY = Math.atan2(lx, lz);
          return { lx, lz, y: hC - 0.08, rotY };
        }
      }
    }
    return null;
  };

  // ==================== 1. ENTERABLE HOUSES, TAVERNS, WATCHTOWERS, TEMPLES & DOCKS ====================
  let chestIndex = 0;
  const placeStructure = (
    kind: 'house' | 'tavern' | 'watchtower' | 'temple' | 'dock',
    lx: number,
    y: number,
    lz: number,
    rotY: number,
    clearR: number,
  ) => {
    const cid = `${islandId}-chest-${chestIndex++}`;
    const looted = lootedChestIds.has(cid);
    const col: StructureBuildCollector = {
      ox: lx,
      oy: y,
      oz: lz,
      rotY,
      boxes: boxColliders,
      floors,
      chests,
    };
    let mesh: THREE.Group;
    if (kind === 'tavern') {
      mesh = buildEnterableTavern(col, mats, cid, looted);
    } else if (kind === 'watchtower') {
      mesh = buildEnterableWatchtower(col, mats, cid, looted);
    } else if (kind === 'temple') {
      mesh = buildEnterableTemple(col, mats, cid, looted);
    } else if (kind === 'dock') {
      mesh = buildIslandDock(col, mats);
    } else {
      mesh = buildEnterableHouse(col, mats, cid, looted);
    }
    mesh.position.set(lx, y, lz);
    mesh.rotation.y = rotY;
    group.add(mesh);
    clearZones.push({ lx, lz, r: clearR });
  };

  const harborAngle = (seed % 360) * (Math.PI / 180);

  if (sizeTier === 'massive') {
    // Massive island settlement: Wooden Boat Pier + Grand Two-Story Tavern + 3 Enterable Coastal Houses + Cliffside Watchtower + Ancient Temple!
    // 1) Coastal Pier extending out into the harbor shallows
    for (let frac = 0.72; frac <= 1.05; frac += 0.05) {
      const dx = Math.cos(harborAngle) * radius * frac;
      const dz = Math.sin(harborAngle) * radius * frac;
      const dh = getHeight(dx, dz);
      if (dh <= 0.55 && dh >= -0.65) {
        placeStructure('dock', dx, 0, dz, Math.atan2(dx, dz), 5.2);
        break;
      }
    }

    // 2) Grand Harbor Tavern overlooking the bay
    const tavernSite = findStructureSite(harborAngle + 0.18, 0.35, 0.58, 4.4, 1.35, 7.5);
    if (tavernSite) {
      placeStructure('tavern', tavernSite.lx, tavernSite.y, tavernSite.lz, tavernSite.rotY, 7.4);
    }

    // 3) Village of 3 Enterable Coastal Houses around the island meadows
    for (let hIdx = 0; hIdx < 3; hIdx++) {
      const angle = harborAngle + 0.95 + hIdx * 1.45;
      const site = findStructureSite(angle, 0.32, 0.62, 3.2, 1.25, 8.5);
      if (site) {
        placeStructure('house', site.lx, site.y, site.lz, site.rotY, 5.4);
      }
    }

    // 4) Cliffside Watchtower on a scenic ridge
    const towerSite = findStructureSite(harborAngle - 1.15, 0.24, 0.54, 3.0, 2.2, 14.0);
    if (towerSite) {
      placeStructure('watchtower', towerSite.lx, towerSite.y, towerSite.lz, towerSite.rotY, 5.2);
    }

    // 5) Enterable Ancient Stone Temple near the upper plateau / heart of the massive island
    const templeSite = findStructureSite(harborAngle + Math.PI, 0.1, 0.36, 4.5, 2.4, 18.0);
    if (templeSite) {
      placeStructure('temple', templeSite.lx, templeSite.y, templeSite.lz, templeSite.rotY, 7.2);
    }
  } else if (sizeTier === 'big') {
    // Big island: Wooden Pier + Tavern or Temple + 2 Enterable Houses + Watchtower
    for (let frac = 0.7; frac <= 1.05; frac += 0.06) {
      const dx = Math.cos(harborAngle) * radius * frac;
      const dz = Math.sin(harborAngle) * radius * frac;
      const dh = getHeight(dx, dz);
      if (dh <= 0.55 && dh >= -0.65) {
        placeStructure('dock', dx, 0, dz, Math.atan2(dx, dz), 5.0);
        break;
      }
    }

    const useTemple = biome === 'ancient' || biome === 'boss_atoll' || biome === 'legendary' || biome === 'rocky';
    const mainSite = findStructureSite(harborAngle + 0.3, 0.16, 0.44, 4.4, 1.35, 11.0);
    if (mainSite) {
      placeStructure(useTemple ? 'temple' : 'tavern', mainSite.lx, mainSite.y, mainSite.lz, mainSite.rotY, 7.0);
    }

    for (let hIdx = 0; hIdx < 2; hIdx++) {
      const site = findStructureSite(harborAngle + 1.55 + hIdx * 1.9, 0.28, 0.58, 3.2, 1.2, 9.0);
      if (site) {
        placeStructure('house', site.lx, site.y, site.lz, site.rotY, 5.2);
      }
    }

    const towerSite = findStructureSite(harborAngle - 1.1, 0.22, 0.5, 2.9, 2.0, 12.0);
    if (towerSite) {
      placeStructure('watchtower', towerSite.lx, towerSite.y, towerSite.lz, towerSite.rotY, 4.8);
    }
  } else {
    // Small island: 1 Enterable House or Enterable Ancient Temple
    const isAncient = biome === 'ancient' || biome === 'boss_atoll' || biome === 'legendary';
    const site = findStructureSite(harborAngle, 0.04, 0.34, isAncient ? 4.2 : 3.0, 1.1, 7.5);
    if (site) {
      placeStructure(isAncient ? 'temple' : 'house', site.lx, site.y, site.lz, site.rotY, isAncient ? 6.6 : 5.0);
    }
  }

  const lushBiome = biome !== 'desert' && biome !== 'frozen' && biome !== 'volcanic';

  // ==================== 2. CHOPPABLE PALM TREES (WITH FALLING PHYSICS & STUMPS) ====================
  const sizeMult = sizeTier === 'massive' ? 3.8 : sizeTier === 'big' ? 2.15 : 1.0;
  const baseTrees = biome === 'forest' ? 14 : biome === 'tropical' ? 11 : lushBiome ? 8 : 4;
  const treeTarget = Math.round(baseTrees * sizeMult);
  let treeIdx = 0;

  for (let attempt = 0; attempt < treeTarget * 2 && treeIdx < treeTarget; attempt++) {
    const a = rand() * Math.PI * 2;
    const d = radius * (0.1 + Math.sqrt(rand()) * 0.72);
    const lx = Math.cos(a) * d;
    const lz = Math.sin(a) * d;
    if (isInsideClearZone(lx, lz, 1.6)) continue;

    // Avoid trees overlapping tightly
    let tooClose = false;
    for (const t of trees) {
      if (Math.hypot(t.lx - lx, t.lz - lz) < 2.6) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const h = getGroundedHeight(lx, lz, 0.55);
    const maxTreeH = sizeTier === 'massive' ? 17.5 : sizeTier === 'big' ? 12.5 : 8.5;
    if (h > 0.85 && h < maxTreeH) {
      const sc = 0.88 + rand() * 0.62;
      const treeId = `${islandId}-tree-${treeIdx++}`;
      const alreadyChopped = choppedTreeIds.has(treeId);
      const palm = buildPalmTreeMesh(mats, sc, 0.07 + rand() * 0.14);
      palm.position.set(lx, h - 0.12, lz);
      palm.rotation.y = rand() * Math.PI * 2;
      group.add(palm);

      const upperGroup = (palm.getObjectByName('tree_upper') as THREE.Group) ?? palm;
      if (alreadyChopped) {
        upperGroup.visible = false;
      } else {
        palm.traverse((n) => {
          if (n.userData?.sway) swayNodes.push(n);
        });
      }

      const col: IslandCollider = {
        lx,
        lz,
        radius: 0.55 * sc,
        active: !alreadyChopped,
      };
      colliders.push(col);

      const maxHp = Math.round(75 + sc * 25);
      trees.push({
        id: treeId,
        lx,
        lz,
        baseY: h - 0.12,
        scale: sc,
        hp: alreadyChopped ? 0 : maxHp,
        maxHp,
        chopped: alreadyChopped,
        falling: false,
        fallProgress: 0,
        fallAxisX: 1,
        fallAxisZ: 0,
        shakeTimer: 0,
        group: palm,
        upperGroup,
        collider: col,
      });
    }
  }

  // ==================== 3. TROPICAL FERNS, FLOWERING BUSHES & TALL GRASS ====================
  if (lushBiome) {
    const bushColors = [0xff5964, 0xffbe0b, 0xf15bb5, 0xff8fab];
    const bushCount = Math.round((biome === 'forest' ? 14 : 9) * (sizeTier === 'massive' ? 2.6 : sizeTier === 'big' ? 1.6 : 1));
    for (let i = 0; i < bushCount; i++) {
      const a = rand() * Math.PI * 2;
      const d = radius * (0.12 + Math.sqrt(rand()) * 0.68);
      const lx = Math.cos(a) * d;
      const lz = Math.sin(a) * d;
      if (isInsideClearZone(lx, lz, 0.9)) continue;
      const h = getGroundedHeight(lx, lz, 0.5);
      if (h > 1.15 && h < 13.5) {
        const bush = buildTropicalBushMesh(mats, 0.72 + rand() * 0.55, bushColors[i % bushColors.length]);
        bush.position.set(lx, h - 0.16, lz);
        bush.rotation.y = rand() * Math.PI * 2;
        group.add(bush);
        swayNodes.push(bush);
      }
    }

    const fernCount = Math.round((biome === 'forest' ? 18 : 12) * (sizeTier === 'massive' ? 2.4 : sizeTier === 'big' ? 1.5 : 1));
    for (let i = 0; i < fernCount; i++) {
      const a = rand() * Math.PI * 2;
      const d = radius * (0.1 + Math.sqrt(rand()) * 0.72);
      const lx = Math.cos(a) * d;
      const lz = Math.sin(a) * d;
      if (isInsideClearZone(lx, lz, 0.7)) continue;
      const h = getGroundedHeight(lx, lz, 0.45);
      if (h > 0.9 && h < 13.0) {
        const fern = buildFernMesh(mats, 0.7 + rand() * 0.55);
        fern.position.set(lx, h - 0.14, lz);
        fern.rotation.y = rand() * Math.PI * 2;
        group.add(fern);
        swayNodes.push(fern);
      }
    }

    // Instanced Tall Grass Tufts (1 draw call even on massive islands!)
    const grassCount = Math.round((biome === 'forest' ? 115 : 80) * (sizeTier === 'massive' ? 2.8 : sizeTier === 'big' ? 1.7 : 1));
    const grassQuadA = new THREE.PlaneGeometry(1.15, 0.92);
    grassQuadA.translate(0, 0.42, 0);
    const grassInst = new THREE.InstancedMesh(grassQuadA, mats.grassBlade, grassCount * 2);
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    let placed = 0;

    for (let i = 0; i < grassCount; i++) {
      const a = rand() * Math.PI * 2;
      const d = radius * (0.08 + Math.sqrt(rand()) * 0.72);
      const lx = Math.cos(a) * d;
      const lz = Math.sin(a) * d;
      if (isInsideClearZone(lx, lz, 0.5)) continue;
      const h = getGroundedHeight(lx, lz, 0.35);
      if (h <= 1.05 || h > 13.0) continue;
      const sc = 0.75 + rand() * 0.65;
      const ry = rand() * Math.PI;
      tint.setHSL(0.26 + (rand() - 0.5) * 0.05, 0.58, 0.5 + (rand() - 0.5) * 0.14);

      for (let q = 0; q < 2; q++) {
        dummy.position.set(lx, h - 0.12, lz);
        dummy.rotation.set(0, ry + q * (Math.PI / 2), 0);
        dummy.scale.set(sc, sc, sc);
        dummy.updateMatrix();
        grassInst.setMatrixAt(placed, dummy.matrix);
        grassInst.setColorAt(placed, tint);
        placed++;
      }
    }
    grassInst.count = placed;
    grassInst.instanceMatrix.needsUpdate = true;
    if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
    grassInst.computeBoundingSphere();
    group.add(grassInst);
  }

  // ==================== 4. SCULPTED COASTAL & CLIFF BOULDERS ====================
  const rockMat = biome === 'volcanic' ? mats.volcanicRock : mats.rock;
  const rockGeo = new THREE.DodecahedronGeometry(1.45, 0);
  const rockCount = sizeTier === 'massive' ? 24 : sizeTier === 'big' ? 15 : 9;
  for (let i = 0; i < rockCount; i++) {
    const a = rand() * Math.PI * 2;
    const d = radius * (0.24 + rand() * 0.68);
    const lx = Math.cos(a) * d;
    const lz = Math.sin(a) * d;
    if (isInsideClearZone(lx, lz, 2.2)) continue;
    const sc = 0.7 + rand() * (sizeTier === 'massive' ? 2.1 : 1.45);
    const h = getGroundedHeight(lx, lz, sc * 0.8);
    if (h < -0.75) continue;
    const rock = new THREE.Mesh(rockGeo, rockMat);
    rock.scale.set(sc * 1.2, sc * 0.88, sc);
    rock.position.set(lx, h - 0.38 * sc, lz);
    rock.rotation.set(rand(), rand(), rand());
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);
    colliders.push({ lx, lz, radius: 1.3 * sc, active: true });
  }

  // ==================== 5. SHALLOW CORAL REEFS & SWAYING KELP ====================
  const coralColors = [0xff4d6d, 0xffbe0b, 0x00bbf9, 0x9b5de5, 0xf15bb5, 0x2ec4b6];
  const coralGeo = new THREE.ConeGeometry(0.42, 1.35, 5);
  const coralCount = sizeTier === 'massive' ? 38 : sizeTier === 'big' ? 26 : 18;
  for (let i = 0; i < coralCount; i++) {
    const a = rand() * Math.PI * 2;
    const d = radius * (0.84 + rand() * 0.32);
    const lx = Math.cos(a) * d;
    const lz = Math.sin(a) * d;
    const seaBedY = getHeight(lx, lz);
    if (seaBedY > -0.25 || seaBedY < -3.2) continue;
    const coralCluster = new THREE.Group();
    const cMat = new THREE.MeshStandardMaterial({
      color: coralColors[i % coralColors.length],
      roughness: 0.58,
      metalness: 0.05,
    });
    for (let b = 0; b < 4; b++) {
      const branch = new THREE.Mesh(coralGeo, cMat);
      branch.position.set((b - 1.5) * 0.25, 0.32, ((b * 7) % 3 - 1) * 0.22);
      branch.rotation.z = (b - 1.5) * 0.32;
      branch.scale.setScalar(0.6 + rand() * 0.55);
      coralCluster.add(branch);
    }
    coralCluster.position.set(lx, seaBedY - 0.14, lz);
    group.add(coralCluster);
  }

  const kelpGeo = new THREE.PlaneGeometry(1.1, 2.4);
  kelpGeo.translate(0, 1.2, 0);
  const kelpCount = sizeTier === 'massive' ? 30 : sizeTier === 'big' ? 22 : 16;
  for (let i = 0; i < kelpCount; i++) {
    const a = rand() * Math.PI * 2;
    const d = radius * (0.9 + rand() * 0.34);
    const lx = Math.cos(a) * d;
    const lz = Math.sin(a) * d;
    const seaBedY = getHeight(lx, lz);
    if (seaBedY > -0.65 || seaBedY < -3.6) continue;
    const kelp = new THREE.Group();
    kelp.position.set(lx, seaBedY - 0.15, lz);
    kelp.userData = { sway: true, swaySpeed: 1.5, swayAmp: 0.16, phase: i * 1.3 };
    const k1 = new THREE.Mesh(kelpGeo, mats.kelpLeaf);
    const k2 = new THREE.Mesh(kelpGeo, mats.kelpLeaf);
    k2.rotation.y = Math.PI / 2;
    kelp.add(k1, k2);
    group.add(kelp);
    swayNodes.push(kelp);
  }

  return { group, colliders, boxColliders, floors, trees, chests, swayNodes };
}

export function buildViewmodelMesh(itemId: string, mats: ProceduralMaterialBank): THREE.Group {
  const g = new THREE.Group();

  if (itemId === 'hook' || itemId === 'hook_iron') {
    const metal = itemId === 'hook_iron' ? mats.brass : mats.iron;
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.44, 8), mats.darkWood);
    handle.rotation.x = Math.PI / 2.2;
    g.add(handle);
    const shank = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.35, 8), metal);
    shank.position.set(0, 0.08, -0.26);
    shank.rotation.x = Math.PI / 2.5;
    g.add(shank);
    for (const side of [-1, 0, 1]) {
      const prong = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.22, 6), metal);
      prong.position.set(side * 0.09, 0.16, -0.4);
      prong.rotation.z = side * -0.9;
      prong.rotation.x = -0.6;
      g.add(prong);
    }
  } else if (itemId === 'hammer') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.56, 8), mats.raftPlank);
    shaft.position.set(0, -0.04, -0.15);
    shaft.rotation.x = -0.35;
    g.add(shaft);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.32), mats.iron);
    head.position.set(0, 0.22, -0.25);
    g.add(head);
  } else if (itemId === 'axe') {
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.032, 0.72, 8), mats.darkWood);
    handle.position.set(0, -0.02, -0.18);
    handle.rotation.x = -0.32;
    g.add(handle);
    const poll = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.13, 0.14), mats.iron);
    poll.position.set(0, 0.28, -0.3);
    poll.rotation.x = -0.32;
    g.add(poll);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.22, 0.22), mats.iron);
    blade.position.set(0, 0.29, -0.44);
    blade.rotation.x = -0.32;
    g.add(blade);
    const edge = new THREE.Mesh(
      new THREE.BoxGeometry(0.016, 0.23, 0.05),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.9, roughness: 0.18 }),
    );
    edge.position.set(0, 0.29, -0.55);
    edge.rotation.x = -0.32;
    g.add(edge);
  } else if (itemId === 'wooden_spear' || itemId === 'iron_spear' || itemId === 'leviathan_trident') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 1.25, 8), mats.darkWood);
    shaft.rotation.x = Math.PI / 2.15;
    shaft.position.set(0, -0.02, -0.36);
    g.add(shaft);
    const tipMat =
      itemId === 'leviathan_trident'
        ? new THREE.MeshStandardMaterial({ color: 0x48cae4, emissive: 0x00b4d8, emissiveIntensity: 0.6, metalness: 0.9, roughness: 0.15 })
        : itemId === 'iron_spear'
          ? mats.iron
          : mats.raftPlank;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.34, 6), tipMat);
    tip.rotation.x = -Math.PI / 2.15;
    tip.position.set(0, 0.06, -1.02);
    g.add(tip);
    if (itemId === 'leviathan_trident') {
      for (const s of [-1, 1]) {
        const tine = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.28, 5), tipMat);
        tine.rotation.x = -Math.PI / 2.15;
        tine.position.set(s * 0.11, 0.06, -0.96);
        g.add(tine);
      }
    }
  } else if (itemId === 'cutlass' || itemId === 'pirate_king_cutlass') {
    const isCursed = itemId === 'pirate_king_cutlass';
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.03, 0.24, 8), mats.darkWood);
    grip.position.set(0, -0.08, -0.14);
    g.add(grip);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 0.1), mats.brass);
    guard.position.set(0, 0.04, -0.16);
    g.add(guard);
    const bladeMat = isCursed
      ? new THREE.MeshStandardMaterial({ color: 0x34d399, emissive: 0x10b981, emissiveIntensity: 0.7, metalness: 0.88, roughness: 0.16 })
      : mats.iron;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.038, isCursed ? 0.86 : 0.72, 0.1), bladeMat);
    blade.position.set(0, isCursed ? 0.42 : 0.36, -0.25);
    blade.rotation.x = -0.3;
    g.add(blade);
  } else if (itemId === 'guardian_halberd') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 1.32, 8), mats.brass);
    shaft.rotation.x = Math.PI / 2.2;
    shaft.position.set(0, -0.02, -0.38);
    g.add(shaft);
    const runeMat = new THREE.MeshStandardMaterial({ color: 0x5eead4, emissive: 0x2dd4bf, emissiveIntensity: 0.8, metalness: 0.85, roughness: 0.18 });
    const axeHead = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.32, 0.28), runeMat);
    axeHead.position.set(0, 0.14, -0.94);
    g.add(axeHead);
    const spearTip = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.3, 4), mats.brass);
    spearTip.rotation.x = -Math.PI / 2.2;
    spearTip.position.set(0, 0.06, -1.14);
    g.add(spearTip);
  } else if (itemId === 'worldbreaker_hammer') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.92, 8), mats.iron);
    shaft.position.set(0, -0.04, -0.24);
    shaft.rotation.x = -0.35;
    g.add(shaft);
    const magmaMat = new THREE.MeshStandardMaterial({ color: 0x241616, emissive: 0xff5a1f, emissiveIntensity: 0.95, metalness: 0.6, roughness: 0.35 });
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.46), magmaMat);
    head.position.set(0, 0.36, -0.4);
    head.rotation.x = -0.35;
    g.add(head);
  } else if (itemId === 'void_scythe') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 1.38, 8), mats.iron);
    shaft.rotation.x = Math.PI / 2.3;
    shaft.position.set(0, -0.02, -0.38);
    g.add(shaft);
    const voidMat = new THREE.MeshStandardMaterial({ color: 0xe879f9, emissive: 0xa855f7, emissiveIntensity: 1.0, metalness: 0.9, roughness: 0.12 });
    const curved = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.12, 0.58), voidMat);
    curved.position.set(-0.22, 0.16, -0.98);
    curved.rotation.y = 0.95;
    g.add(curved);
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), voidMat);
    gem.position.set(0, 0.12, -1.04);
    g.add(gem);
  } else if (itemId === 'flintlock' || itemId === 'musket' || itemId === 'blunderbuss') {
    const len = itemId === 'musket' ? 0.92 : itemId === 'blunderbuss' ? 0.68 : 0.48;
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.11, len * 0.78), mats.darkWood);
    stock.position.set(0, -0.04, -len * 0.32);
    g.add(stock);
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(itemId === 'blunderbuss' ? 0.055 : 0.032, 0.032, len, 10),
      mats.iron,
    );
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.03, -len * 0.45);
    g.add(barrel);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.01, 6, 10), mats.brass);
    band.position.set(0, 0.03, -len * 0.7);
    g.add(band);
  } else if (itemId === 'bow') {
    const arc = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.024, 6, 14, Math.PI), mats.raftPlank);
    arc.rotation.z = -Math.PI / 2;
    arc.position.set(0, 0.06, -0.32);
    g.add(arc);
    const str = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.7, 5), mats.rope);
    str.position.set(0, 0.06, -0.26);
    g.add(str);
  } else if (itemId === 'fishing_rod') {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.026, 1.35, 7), mats.raftPlank);
    pole.rotation.x = Math.PI / 2.6;
    pole.position.set(0, 0.18, -0.58);
    g.add(pole);
    const reel = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.06, 8), mats.brass);
    reel.rotation.z = Math.PI / 2;
    reel.position.set(0.04, -0.05, -0.18);
    g.add(reel);
  } else if (itemId === 'cup_water' || itemId === 'cup_empty') {
    const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.08, 0.18, 10), mats.crateWood);
    mug.position.set(0, -0.04, -0.26);
    g.add(mug);
    if (itemId === 'cup_water') {
      const liquid = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.08, 0.03, 10),
        new THREE.MeshStandardMaterial({ color: 0x4cc9f0, roughness: 0.1 }),
      );
      liquid.position.set(0, 0.03, -0.26);
      g.add(liquid);
    }
  } else {
    // Generic held resource / food item
    const itemBox = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.18), mats.raftPlank);
    itemBox.position.set(0, -0.04, -0.26);
    g.add(itemBox);
  }

  return g;
}

/**
 * Visible 3D tool attached to a crew member's right forearm so players immediately
 * see what job each crew member is performing on the raft.
 */
export function buildCrewToolMesh(job: CrewJob, mats: ProceduralMaterialBank): THREE.Group {
  const g = new THREE.Group();
  // Oriented relative to right arm pivot (pointing forward +Z from hand at y = -0.58)
  g.position.set(0, -0.56, 0.14);

  if (job === 'fisher') {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.032, 1.7, 7), mats.raftPlank);
    rod.rotation.x = Math.PI / 2.6;
    rod.position.set(0, 0.28, 0.68);
    g.add(rod);
    const reel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.06, 8), mats.brass);
    reel.rotation.z = Math.PI / 2;
    reel.position.set(0.04, 0.02, 0.12);
    g.add(reel);
  } else if (job === 'collector') {
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.45, 7), mats.darkWood);
    handle.rotation.x = Math.PI / 2;
    handle.position.z = 0.15;
    g.add(handle);
    const hookHead = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.025, 6, 10, Math.PI * 1.4), mats.iron);
    hookHead.position.set(0, 0.04, 0.44);
    g.add(hookHead);
  } else if (job === 'builder') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.56, 7), mats.raftPlank);
    shaft.rotation.x = Math.PI / 2.2;
    shaft.position.set(0, 0.04, 0.24);
    g.add(shaft);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.28), mats.iron);
    head.position.set(0, 0.1, 0.48);
    g.add(head);
  } else if (job === 'cook') {
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.42, 6), mats.darkWood);
    handle.rotation.x = Math.PI / 2;
    handle.position.z = 0.18;
    g.add(handle);
    const pan = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.19, 0.06, 10), mats.iron);
    pan.position.set(0, 0, 0.5);
    g.add(pan);
  } else if (job === 'farmer') {
    const can = new THREE.Mesh(
      new THREE.CylinderGeometry(0.13, 0.15, 0.24, 9),
      new THREE.MeshStandardMaterial({ color: 0x2a9d8f, roughness: 0.45, metalness: 0.35 }),
    );
    can.position.set(0, -0.04, 0.22);
    g.add(can);
    const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.04, 0.28, 6), mats.brass);
    spout.rotation.x = Math.PI / 3;
    spout.position.set(0, 0.04, 0.38);
    g.add(spout);
  } else if (job === 'engineer') {
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 0.54), mats.brass);
    shaft.position.set(0, 0, 0.26);
    g.add(shaft);
    const jaw = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.028, 6, 8, Math.PI * 1.4), mats.iron);
    jaw.rotation.x = Math.PI / 2;
    jaw.position.set(0, 0, 0.54);
    g.add(jaw);
  } else if (job === 'medic') {
    const bag = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.24, 0.16),
      new THREE.MeshStandardMaterial({ color: 0xf4f7fa, roughness: 0.65 }),
    );
    bag.position.set(0, -0.06, 0.18);
    g.add(bag);
    const crossH = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.045, 0.18),
      new THREE.MeshBasicMaterial({ color: 0xe63946 }),
    );
    crossH.position.set(0, -0.06, 0.18);
    const crossV = new THREE.Mesh(
      new THREE.BoxGeometry(0.045, 0.14, 0.18),
      new THREE.MeshBasicMaterial({ color: 0xe63946 }),
    );
    crossV.position.set(0, -0.06, 0.18);
    g.add(crossH, crossV);
  } else if (job === 'navigator') {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.032, 0.44, 10), mats.brass);
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, 0.04, 0.26);
    g.add(tube);
  } else {
    // Guard / Hunter: steel-tipped harpoon spear
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.028, 1.45, 7), mats.darkWood);
    shaft.rotation.x = Math.PI / 2.2;
    shaft.position.set(0, 0.06, 0.46);
    g.add(shaft);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.34, 6), mats.iron);
    tip.rotation.x = Math.PI / 2.2;
    tip.position.set(0, 0.16, 1.24);
    g.add(tip);
  }

  return g;
}
