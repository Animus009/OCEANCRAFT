import * as THREE from 'three';

export interface ProceduralMaterialBank {
  raftPlank: THREE.MeshStandardMaterial;
  darkWood: THREE.MeshStandardMaterial;
  barrelWood: THREE.MeshStandardMaterial;
  rope: THREE.MeshStandardMaterial;
  iron: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  sailCloth: THREE.MeshStandardMaterial;
  pirateSail: THREE.MeshStandardMaterial;
  sand: THREE.MeshStandardMaterial;
  grass: THREE.MeshStandardMaterial;
  rock: THREE.MeshStandardMaterial;
  volcanicRock: THREE.MeshStandardMaterial;
  snow: THREE.MeshStandardMaterial;
  palmBark: THREE.MeshStandardMaterial;
  palmLeaf: THREE.MeshStandardMaterial;
  fernLeaf: THREE.MeshStandardMaterial;
  grassBlade: THREE.MeshStandardMaterial;
  bushLeaf: THREE.MeshStandardMaterial;
  kelpLeaf: THREE.MeshStandardMaterial;
  islandTerrain: THREE.MeshStandardMaterial;
  soil: THREE.MeshStandardMaterial;
  crateWood: THREE.MeshStandardMaterial;
  textures: THREE.Texture[];
  dispose: () => void;
}

function makeCanvas(size = 512): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
  clampEdge = false,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.min(16, anisotropy);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a crisp tangent-space RGB Normal Map from a grayscale height canvas using a Sobel filter.
 */
function heightCanvasToNormalCanvas(heightCanvas: HTMLCanvasElement, strength = 2.6): HTMLCanvasElement {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const srcCtx = heightCanvas.getContext('2d')!;
  const src = srcCtx.getImageData(0, 0, w, h).data;

  const [out, outCtx] = makeCanvas(w);
  const dst = outCtx.createImageData(w, h);
  const d = dst.data;

  const sample = (x: number, y: number) => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * w + x) * 4;
      d[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  outCtx.putImageData(dst, 0, 0);
  return out;
}

function createWoodPlanksPBR(
  palette: [string, string, string],
  grainHex: string,
  seamHex: string,
  planks = 5,
  anisotropy = 8,
): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const S = 512;
  const [c, ctx] = makeCanvas(S);
  const [h, hctx] = makeCanvas(S);
  const [r, rctx] = makeCanvas(S);

  hctx.fillStyle = '#9a9a9a';
  hctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#b8b8b8';
  rctx.fillRect(0, 0, S, S);

  let seed = planks * 977 + palette[0].charCodeAt(1) * 53;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const plankH = S / planks;
  for (let i = 0; i < planks; i++) {
    const y0 = i * plankH;
    // Rich per-plank warm/cool tint variation
    const grad = ctx.createLinearGradient(0, y0, S, y0 + plankH);
    grad.addColorStop(0, palette[i % palette.length]);
    grad.addColorStop(0.55, palette[(i + 1) % palette.length]);
    grad.addColorStop(1, palette[(i + 2) % palette.length]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, y0, S, plankH);

    // Subtle damp salt-weathered variation in roughness
    rctx.fillStyle = `rgb(${165 + Math.floor(rand() * 35)},${165 + Math.floor(rand() * 35)},${165 + Math.floor(rand() * 35)})`;
    rctx.fillRect(0, y0, S, plankH);

    // Organic knot whorls (1-2 per plank)
    const knots = 1 + (i % 2);
    const knotCoords: Array<[number, number, number]> = [];
    for (let k = 0; k < knots; k++) {
      const kx = 64 + rand() * (S - 128);
      const ky = y0 + 18 + rand() * (plankH - 36);
      const kr = 8 + rand() * 9;
      knotCoords.push([kx, ky, kr]);

      for (let ring = 4; ring >= 1; ring--) {
        ctx.strokeStyle = grainHex;
        ctx.globalAlpha = 0.28 + (4 - ring) * 0.1;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(kx, ky, kr * (ring * 0.55), kr * (ring * 0.24), 0, 0, Math.PI * 2);
        ctx.stroke();

        hctx.strokeStyle = ring === 1 ? '#555555' : '#858585';
        hctx.lineWidth = 2;
        hctx.beginPath();
        hctx.ellipse(kx, ky, kr * (ring * 0.5), kr * (ring * 0.22), 0, 0, Math.PI * 2);
        hctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // Fine flowing wood grain fibers bending around knots
    for (let g = 0; g < 54; g++) {
      const gyBase = y0 + 4 + ((g + rand() * 0.6) / 54) * (plankH - 8);
      ctx.strokeStyle = g % 5 === 0 ? 'rgba(255,244,216,0.16)' : grainHex;
      ctx.globalAlpha = g % 5 === 0 ? 0.2 : 0.12 + rand() * 0.16;
      ctx.lineWidth = 1 + (g % 3 === 0 ? 1.2 : 0.6);

      hctx.strokeStyle = g % 2 === 0 ? '#787878' : '#b2b2b2';
      hctx.globalAlpha = 0.28;
      hctx.lineWidth = 1.2;

      ctx.beginPath();
      hctx.beginPath();
      for (let x = 0; x <= S; x += 16) {
        let dy = Math.sin(x * 0.025 + i * 1.9 + g * 0.4) * 2.2;
        for (const [kx, ky, kr] of knotCoords) {
          const distX = x - kx;
          const distY = gyBase - ky;
          const d2 = distX * distX + distY * distY * 4;
          if (d2 < kr * kr * 12) {
            dy += Math.sign(distY || 1) * Math.exp(-d2 / (kr * kr * 4)) * kr * 0.48;
          }
        }
        const py = Math.max(y0 + 3, Math.min(y0 + plankH - 3, gyBase + dy));
        if (x === 0) {
          ctx.moveTo(x, py);
          hctx.moveTo(x, py);
        } else {
          ctx.lineTo(x, py);
          hctx.lineTo(x, py);
        }
      }
      ctx.stroke();
      hctx.stroke();
    }
    ctx.globalAlpha = 1;
    hctx.globalAlpha = 1;

    // Beveled horizontal plank groove + sunlit top lip
    ctx.fillStyle = seamHex;
    ctx.fillRect(0, y0, S, 5);
    ctx.fillStyle = 'rgba(255,246,222,0.22)';
    ctx.fillRect(0, y0 + 5, S, 3);
    ctx.fillStyle = 'rgba(24,12,4,0.25)';
    ctx.fillRect(0, y0 + plankH - 3, S, 3);

    hctx.fillStyle = '#181818';
    hctx.fillRect(0, y0, S, 5);
    hctx.fillStyle = '#d0d0d0';
    hctx.fillRect(0, y0 + 5, S, 3);
    rctx.fillStyle = '#efefef';
    rctx.fillRect(0, y0, S, 6);

    // Cross-butt joint + recessed forged iron nail heads
    const jointX = Math.floor(68 + ((i * 173 + 95) % (S - 136)));
    ctx.fillStyle = seamHex;
    ctx.fillRect(jointX, y0, 4, plankH);
    hctx.fillStyle = '#202020';
    hctx.fillRect(jointX, y0, 4, plankH);

    for (const nx of [jointX - 14, jointX + 18]) {
      for (const ny of [y0 + plankH * 0.28, y0 + plankH * 0.72]) {
        // Nail shadow recess
        ctx.fillStyle = 'rgba(28,16,8,0.5)';
        ctx.beginPath();
        ctx.arc(nx, ny, 5.2, 0, Math.PI * 2);
        ctx.fill();
        // Forged iron nail head
        ctx.fillStyle = '#474c54';
        ctx.beginPath();
        ctx.arc(nx, ny, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#8b96a3';
        ctx.beginPath();
        ctx.arc(nx - 1, ny - 1, 1.4, 0, Math.PI * 2);
        ctx.fill();

        hctx.fillStyle = '#303030';
        hctx.beginPath();
        hctx.arc(nx, ny, 4.5, 0, Math.PI * 2);
        hctx.fill();
        rctx.fillStyle = '#555555';
        rctx.beginPath();
        rctx.arc(nx, ny, 4, 0, Math.PI * 2);
        rctx.fill();
      }
    }
  }

  const normalCanvas = heightCanvasToNormalCanvas(h, 3.2);
  return {
    map: finalizeTexture(c, true, anisotropy),
    normalMap: finalizeTexture(normalCanvas, false, anisotropy),
    roughnessMap: finalizeTexture(r, false, anisotropy),
  };
}

function createLayeredTerrainDetailPBR(
  baseRgb: [number, number, number],
  varRgb: [number, number, number],
  pattern: 'sand' | 'grass' | 'rock' | 'soil' | 'terrain_detail',
  anisotropy: number,
  repeat = 1,
): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const S = 512;
  const [c, ctx] = makeCanvas(S);
  const [h, hctx] = makeCanvas(S);
  const [r, rctx] = makeCanvas(S);

  ctx.fillStyle = `rgb(${baseRgb[0]},${baseRgb[1]},${baseRgb[2]})`;
  ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, S, S);
  rctx.fillStyle = pattern === 'rock' ? '#c8c8c8' : '#e0e0e0';
  rctx.fillRect(0, 0, S, S);

  let s = baseRgb[0] * 37 + baseRgb[1] * 19 + pattern.length * 101;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };

  if (pattern === 'sand') {
    // Wind-carved coastal sand ripples
    for (let y = 0; y < S; y += 2) {
      const wave = Math.sin(y * 0.14) * 0.5 + 0.5;
      const v = Math.round(108 + wave * 42);
      hctx.fillStyle = `rgb(${v},${v},${v})`;
      hctx.fillRect(0, y, S, 2);
      ctx.fillStyle = wave > 0.5 ? 'rgba(255,248,225,0.08)' : 'rgba(155,128,84,0.08)';
      ctx.fillRect(0, y, S, 2);
    }
  }

  const count = pattern === 'rock' ? 1800 : 2800;
  for (let i = 0; i < count; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const rad = pattern === 'rock' ? 3 + rand() * 14 : 1.5 + rand() * 6;
    const t = rand() * 2 - 1;
    const cr = Math.max(0, Math.min(255, Math.round(baseRgb[0] + t * varRgb[0])));
    const cg = Math.max(0, Math.min(255, Math.round(baseRgb[1] + t * varRgb[1])));
    const cb = Math.max(0, Math.min(255, Math.round(baseRgb[2] + t * varRgb[2])));
    ctx.fillStyle = `rgba(${cr},${cg},${cb},${pattern === 'terrain_detail' ? 0.24 : 0.36})`;

    if (pattern === 'grass') {
      // Micro grass blades
      ctx.strokeStyle = `rgba(${cr},${cg},${cb},0.55)`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rand() - 0.5) * 6, y - 6 - rand() * 7);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    const bv = Math.max(20, Math.min(240, Math.round(128 + t * (pattern === 'rock' ? 80 : 52))));
    hctx.fillStyle = `rgba(${bv},${bv},${bv},0.35)`;
    hctx.beginPath();
    hctx.arc(x, y, rad * 0.85, 0, Math.PI * 2);
    hctx.fill();
  }

  if (pattern === 'rock') {
    // Stratified rock cracks
    for (let k = 0; k < 24; k++) {
      let cx = rand() * S;
      let cy = rand() * S;
      ctx.strokeStyle = 'rgba(20,22,26,0.38)';
      ctx.lineWidth = 1.5 + rand() * 2;
      hctx.strokeStyle = '#1d1d1d';
      hctx.lineWidth = 2.2;
      ctx.beginPath();
      hctx.beginPath();
      ctx.moveTo(cx, cy);
      hctx.moveTo(cx, cy);
      for (let step = 0; step < 6; step++) {
        cx += (rand() - 0.5) * 55;
        cy += (rand() - 0.5) * 55;
        ctx.lineTo(cx, cy);
        hctx.lineTo(cx, cy);
      }
      ctx.stroke();
      hctx.stroke();
    }
  }

  const normalCanvas = heightCanvasToNormalCanvas(h, pattern === 'rock' ? 4.2 : 2.2);
  return {
    map: finalizeTexture(c, true, anisotropy, repeat, repeat),
    normalMap: finalizeTexture(normalCanvas, false, anisotropy, repeat, repeat),
    roughnessMap: finalizeTexture(r, false, anisotropy, repeat, repeat),
  };
}

/**
 * Generates an alpha-cut, finely veined tropical palm frond texture.
 */
function createPalmFrondTexture(anisotropy: number): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const S = 512;
  const [c, ctx] = makeCanvas(S);
  const [h, hctx] = makeCanvas(S);
  ctx.clearRect(0, 0, S, S);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, S, S);

  // Central woody midrib (rachis)
  const ribGrad = ctx.createLinearGradient(0, S / 2, S, S / 2);
  ribGrad.addColorStop(0, '#7c9a32');
  ribGrad.addColorStop(0.5, '#69a82e');
  ribGrad.addColorStop(1, '#4b8f29');
  ctx.fillStyle = ribGrad;
  ctx.beginPath();
  ctx.moveTo(0, S / 2 - 12);
  ctx.lineTo(S - 18, S / 2 - 3);
  ctx.lineTo(S - 18, S / 2 + 3);
  ctx.lineTo(0, S / 2 + 12);
  ctx.closePath();
  ctx.fill();

  hctx.fillStyle = '#e5e5e5';
  hctx.fillRect(0, S / 2 - 6, S - 18, 12);

  // 22 pairs of serrated feathery leaflets
  const pairs = 22;
  for (let i = 0; i < pairs; i++) {
    const t = i / (pairs - 1);
    const baseX = 24 + t * (S - 54);
    const envelope = Math.sin(t * Math.PI * 0.92 + 0.14);
    const leafLen = 65 + envelope * 175;
    const leafW = 14 + envelope * 10;

    for (const side of [-1, 1]) {
      const tipX = baseX + 52 + (1 - t) * 28;
      const tipY = S / 2 + side * leafLen;
      const midX = baseX + 26;
      const midY = S / 2 + side * (leafLen * 0.55);

      const lg = ctx.createLinearGradient(baseX, S / 2, tipX, tipY);
      lg.addColorStop(0, '#3e8c26');
      lg.addColorStop(0.55, i % 3 === 0 ? '#5bb634' : '#4fa82e');
      lg.addColorStop(1, '#82cc3f');
      ctx.fillStyle = lg;

      ctx.beginPath();
      ctx.moveTo(baseX, S / 2 + side * 4);
      ctx.quadraticCurveTo(midX - leafW * 0.4, midY, tipX, tipY);
      ctx.quadraticCurveTo(midX + leafW * 0.75, midY - side * 8, baseX + leafW * 0.9, S / 2 + side * 4);
      ctx.closePath();
      ctx.fill();

      // Leaflet center vein
      ctx.strokeStyle = 'rgba(182, 232, 110, 0.5)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(baseX + 4, S / 2 + side * 5);
      ctx.quadraticCurveTo(midX, midY, tipX, tipY);
      ctx.stroke();

      hctx.fillStyle = '#b4b4b4';
      hctx.beginPath();
      hctx.moveTo(baseX, S / 2 + side * 4);
      hctx.quadraticCurveTo(midX - leafW * 0.4, midY, tipX, tipY);
      hctx.quadraticCurveTo(midX + leafW * 0.75, midY - side * 8, baseX + leafW * 0.9, S / 2 + side * 4);
      hctx.closePath();
      hctx.fill();
    }
  }

  return {
    map: finalizeTexture(c, true, anisotropy, 1, 1, true),
    normalMap: finalizeTexture(heightCanvasToNormalCanvas(h, 2.2), false, anisotropy, 1, 1, true),
  };
}

/**
 * Generates an alpha-cut tuft of lush island grass blades or swaying underwater kelp.
 */
function createBladeTuftTexture(isKelp: boolean, anisotropy: number): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = makeCanvas(S);
  ctx.clearRect(0, 0, S, S);

  const blades = isKelp ? 7 : 13;
  for (let i = 0; i < blades; i++) {
    const t = i / (blades - 1);
    const bx = 24 + t * (S - 48);
    const height = isKelp ? 175 + ((i * 29) % 68) : 130 + ((i * 41) % 105);
    const lean = (t - 0.5) * (isKelp ? 42 : 76) + Math.sin(i * 2.1) * 14;
    const width = isKelp ? 18 : 13;

    const grad = ctx.createLinearGradient(bx, S, bx + lean, S - height);
    if (isKelp) {
      grad.addColorStop(0, '#134f46');
      grad.addColorStop(0.55, '#1d7a64');
      grad.addColorStop(1, '#36a87d');
    } else {
      grad.addColorStop(0, '#2a5f1e');
      grad.addColorStop(0.5, '#4c9e30');
      grad.addColorStop(1, '#8ed14b');
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(bx - width / 2, S);
    ctx.quadraticCurveTo(bx + lean * 0.35 - width * 0.25, S - height * 0.55, bx + lean, S - height);
    ctx.quadraticCurveTo(bx + lean * 0.35 + width * 0.4, S - height * 0.55, bx + width / 2, S);
    ctx.closePath();
    ctx.fill();
  }

  return finalizeTexture(c, true, anisotropy, 1, 1, true);
}

function createBarrelPBR(anisotropy: number): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const S = 512;
  const [c, ctx] = makeCanvas(S);
  const [h, hctx] = makeCanvas(S);
  const [r, rctx] = makeCanvas(S);

  ctx.fillStyle = '#8b5b31';
  ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = '#888888';
  hctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#c8c8c8';
  rctx.fillRect(0, 0, S, S);

  const staves = 12;
  const sw = S / staves;
  for (let i = 0; i < staves; i++) {
    const x = i * sw;
    ctx.fillStyle = i % 2 === 0 ? '#936236' : '#80512a';
    ctx.fillRect(x, 0, sw, S);
    // Vertical stave grain
    for (let g = 0; g < 12; g++) {
      ctx.fillStyle = 'rgba(56,30,10,0.16)';
      ctx.fillRect(x + 3 + (g * 3.2) % (sw - 6), 0, 1.5, S);
    }
    ctx.fillStyle = '#3b210d';
    ctx.fillRect(x, 0, 3, S);
    hctx.fillStyle = '#252525';
    hctx.fillRect(x, 0, 3, S);
  }

  // Riveted rusted iron bands
  for (const hy of [68, 178, 314, 424]) {
    const bg = ctx.createLinearGradient(0, hy, 0, hy + 28);
    bg.addColorStop(0, '#5a6069');
    bg.addColorStop(0.5, '#353940');
    bg.addColorStop(1, '#6e4933');
    ctx.fillStyle = bg;
    ctx.fillRect(0, hy, S, 28);
    hctx.fillStyle = '#e8e8e8';
    hctx.fillRect(0, hy, S, 28);
    rctx.fillStyle = '#5c5c5c';
    rctx.fillRect(0, hy, S, 28);

    for (let rx = 24; rx < S; rx += 64) {
      ctx.fillStyle = '#7e8791';
      ctx.beginPath();
      ctx.arc(rx, hy + 14, 4.5, 0, Math.PI * 2);
      ctx.fill();
      hctx.fillStyle = '#ffffff';
      hctx.beginPath();
      hctx.arc(rx, hy + 14, 5, 0, Math.PI * 2);
      hctx.fill();
    }
  }

  return {
    map: finalizeTexture(c, true, anisotropy),
    normalMap: finalizeTexture(heightCanvasToNormalCanvas(h, 3.0), false, anisotropy),
    roughnessMap: finalizeTexture(r, false, anisotropy),
  };
}

function createSailPBR(pirate: boolean, anisotropy: number): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const S = 512;
  const [c, ctx] = makeCanvas(S);
  const [h, hctx] = makeCanvas(S);

  ctx.fillStyle = pirate ? '#231f26' : '#f0e4c8';
  ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, S, S);

  // Canvas weave crosshatch
  ctx.strokeStyle = pirate ? 'rgba(255,255,255,0.045)' : 'rgba(130,98,60,0.1)';
  hctx.strokeStyle = '#969696';
  ctx.lineWidth = 1;
  for (let i = 0; i < S; i += 8) {
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(S, i);
    ctx.moveTo(i, 0);
    ctx.lineTo(i, S);
    ctx.stroke();

    if (i % 64 === 0) {
      hctx.beginPath();
      hctx.moveTo(0, i);
      hctx.lineTo(S, i);
      hctx.stroke();
    }
  }

  if (!pirate) {
    ctx.fillStyle = '#246b94';
    ctx.fillRect(0, 184, S, 88);
    ctx.fillStyle = '#d4a359';
    ctx.fillRect(0, 174, S, 10);
    ctx.fillRect(0, 272, S, 10);
    // Crisp golden compass rose emblem
    ctx.fillStyle = '#fbf3de';
    ctx.beginPath();
    ctx.moveTo(256, 190);
    ctx.lineTo(270, 218);
    ctx.lineTo(298, 228);
    ctx.lineTo(270, 238);
    ctx.lineTo(256, 266);
    ctx.lineTo(242, 238);
    ctx.lineTo(214, 228);
    ctx.lineTo(242, 218);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillStyle = '#8b1e24';
    ctx.fillRect(0, 28, S, 22);
    ctx.fillRect(0, 462, S, 22);
    ctx.strokeStyle = '#ece3d0';
    ctx.lineWidth = 20;
    ctx.beginPath();
    ctx.moveTo(156, 356);
    ctx.lineTo(356, 184);
    ctx.moveTo(356, 356);
    ctx.lineTo(156, 184);
    ctx.stroke();
    ctx.fillStyle = '#ece3d0';
    ctx.beginPath();
    ctx.arc(256, 236, 60, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(224, 276, 64, 38);
    ctx.fillStyle = '#231f26';
    ctx.beginPath();
    ctx.arc(232, 232, 14, 0, Math.PI * 2);
    ctx.arc(280, 232, 14, 0, Math.PI * 2);
    ctx.fill();
  }

  return {
    map: finalizeTexture(c, true, anisotropy),
    normalMap: finalizeTexture(heightCanvasToNormalCanvas(h, 1.8), false, anisotropy),
  };
}

function createPalmBarkPBR(anisotropy: number): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const S = 512;
  const [c, ctx] = makeCanvas(S);
  const [h, hctx] = makeCanvas(S);

  ctx.fillStyle = '#735235';
  ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, S, S);

  // Overlapping diamond-ringed palm trunk scars
  for (let y = 0; y < S; y += 26) {
    ctx.fillStyle = '#472f1b';
    ctx.fillRect(0, y, S, 6);
    ctx.fillStyle = '#8d6947';
    ctx.fillRect(0, y + 6, S, 8);
    hctx.fillStyle = '#2c2c2c';
    hctx.fillRect(0, y, S, 7);
    hctx.fillStyle = '#d4d4d4';
    hctx.fillRect(0, y + 7, S, 9);

    for (let x = 0; x < S; x += 28) {
      ctx.strokeStyle = 'rgba(42,24,10,0.34)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 14, y + 26);
      ctx.stroke();
    }
  }

  return {
    map: finalizeTexture(c, true, anisotropy, 1, 3),
    normalMap: finalizeTexture(heightCanvasToNormalCanvas(h, 3.6), false, anisotropy, 1, 3),
  };
}

function createRopePBR(anisotropy: number): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const S = 256;
  const [c, ctx] = makeCanvas(S);
  const [h, hctx] = makeCanvas(S);
  ctx.fillStyle = '#c4a068';
  ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, S, S);

  for (let i = -S; i < S * 2; i += 20) {
    ctx.strokeStyle = '#8f6b38';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + S, S);
    ctx.stroke();

    ctx.strokeStyle = '#e0c28f';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(i + 7, 0);
    ctx.lineTo(i + 7 + S, S);
    ctx.stroke();

    hctx.strokeStyle = '#2e2e2e';
    hctx.lineWidth = 6;
    hctx.beginPath();
    hctx.moveTo(i, 0);
    hctx.lineTo(i + S, S);
    hctx.stroke();
    hctx.strokeStyle = '#dedede';
    hctx.lineWidth = 6;
    hctx.beginPath();
    hctx.moveTo(i + 8, 0);
    hctx.lineTo(i + 8 + S, S);
    hctx.stroke();
  }
  return {
    map: finalizeTexture(c, true, anisotropy, 2, 2),
    normalMap: finalizeTexture(heightCanvasToNormalCanvas(h, 3.0), false, anisotropy, 2, 2),
  };
}

function createHammeredMetalPBR(baseHex: string, anisotropy: number): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const S = 256;
  const [c, ctx] = makeCanvas(S);
  const [h, hctx] = makeCanvas(S);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = '#888888';
  hctx.fillRect(0, 0, S, S);

  let s = baseHex.charCodeAt(2) * 193;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };

  for (let i = 0; i < 420; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 4 + rand() * 14;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    const v = Math.round(108 + rand() * 44);
    hctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
    hctx.beginPath();
    hctx.arc(x, y, r, 0, Math.PI * 2);
    hctx.fill();
  }
  return {
    map: finalizeTexture(c, true, anisotropy),
    normalMap: finalizeTexture(heightCanvasToNormalCanvas(h, 1.8), false, anisotropy),
  };
}

export function createMaterialBank(renderer: THREE.WebGLRenderer): ProceduralMaterialBank {
  const aniso = renderer.capabilities.getMaxAnisotropy();
  const textures: THREE.Texture[] = [];
  const track = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  const raftPbr = createWoodPlanksPBR(['#d29b58', '#c68d4a', '#ba8241'], '#7a491d', '#44260d', 5, aniso);
  track(raftPbr.map); track(raftPbr.normalMap); track(raftPbr.roughnessMap);

  const darkPbr = createWoodPlanksPBR(['#7e512b', '#6d4421', '#5f3a1b'], '#3d210b', '#221105', 4, aniso);
  track(darkPbr.map); track(darkPbr.normalMap); track(darkPbr.roughnessMap);

  const cratePbr = createWoodPlanksPBR(['#ba8647', '#ab763b', '#9e6b34'], '#633c17', '#351c08', 3, aniso);
  track(cratePbr.map); track(cratePbr.normalMap); track(cratePbr.roughnessMap);

  const barrelPbr = createBarrelPBR(aniso);
  track(barrelPbr.map); track(barrelPbr.normalMap); track(barrelPbr.roughnessMap);

  const sandPbr = createLayeredTerrainDetailPBR([236, 214, 156], [20, 18, 14], 'sand', aniso, 6);
  track(sandPbr.map); track(sandPbr.normalMap); track(sandPbr.roughnessMap);

  const grassPbr = createLayeredTerrainDetailPBR([82, 156, 58], [26, 36, 18], 'grass', aniso, 6);
  track(grassPbr.map); track(grassPbr.normalMap); track(grassPbr.roughnessMap);

  const rockPbr = createLayeredTerrainDetailPBR([116, 122, 126], [34, 34, 32], 'rock', aniso, 3);
  track(rockPbr.map); track(rockPbr.normalMap); track(rockPbr.roughnessMap);

  const volcPbr = createLayeredTerrainDetailPBR([54, 46, 48], [26, 16, 14], 'rock', aniso, 3);
  track(volcPbr.map); track(volcPbr.normalMap); track(volcPbr.roughnessMap);

  const terrainDetailPbr = createLayeredTerrainDetailPBR([235, 235, 232], [22, 22, 20], 'terrain_detail', aniso, 8);
  track(terrainDetailPbr.map); track(terrainDetailPbr.normalMap); track(terrainDetailPbr.roughnessMap);

  const soilPbr = createLayeredTerrainDetailPBR([92, 60, 34], [24, 18, 12], 'soil', aniso, 2);
  track(soilPbr.map); track(soilPbr.normalMap); track(soilPbr.roughnessMap);

  const palmBarkPbr = createPalmBarkPBR(aniso);
  track(palmBarkPbr.map); track(palmBarkPbr.normalMap);

  const palmFrondPbr = createPalmFrondTexture(aniso);
  track(palmFrondPbr.map); track(palmFrondPbr.normalMap);

  const grassTuftTex = track(createBladeTuftTexture(false, aniso));
  const kelpTuftTex = track(createBladeTuftTexture(true, aniso));

  const sailPbr = createSailPBR(false, aniso);
  track(sailPbr.map); track(sailPbr.normalMap);

  const pirateSailPbr = createSailPBR(true, aniso);
  track(pirateSailPbr.map); track(pirateSailPbr.normalMap);

  const ropePbr = createRopePBR(aniso);
  track(ropePbr.map); track(ropePbr.normalMap);

  const ironPbr = createHammeredMetalPBR('#525b66', aniso);
  track(ironPbr.map); track(ironPbr.normalMap);

  const brassPbr = createHammeredMetalPBR('#d6a54b', aniso);
  track(brassPbr.map); track(brassPbr.normalMap);

  const raftPlank = new THREE.MeshStandardMaterial({
    map: raftPbr.map,
    normalMap: raftPbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: raftPbr.roughnessMap,
    roughness: 0.85,
    metalness: 0.05,
  });

  const darkWood = new THREE.MeshStandardMaterial({
    map: darkPbr.map,
    normalMap: darkPbr.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: darkPbr.roughnessMap,
    roughness: 0.88,
    metalness: 0.05,
  });

  const crateWood = new THREE.MeshStandardMaterial({
    map: cratePbr.map,
    normalMap: cratePbr.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap: cratePbr.roughnessMap,
    roughness: 0.82,
    metalness: 0.05,
  });

  const barrelWood = new THREE.MeshStandardMaterial({
    map: barrelPbr.map,
    normalMap: barrelPbr.normalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: barrelPbr.roughnessMap,
    roughness: 0.78,
    metalness: 0.18,
  });

  const rope = new THREE.MeshStandardMaterial({
    map: ropePbr.map,
    normalMap: ropePbr.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughness: 0.94,
    metalness: 0.0,
  });

  const iron = new THREE.MeshStandardMaterial({
    map: ironPbr.map,
    normalMap: ironPbr.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.34,
    metalness: 0.88,
  });

  const brass = new THREE.MeshStandardMaterial({
    map: brassPbr.map,
    normalMap: brassPbr.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.24,
    metalness: 0.92,
  });

  const sailCloth = new THREE.MeshStandardMaterial({
    map: sailPbr.map,
    normalMap: sailPbr.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.86,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  const pirateSail = new THREE.MeshStandardMaterial({
    map: pirateSailPbr.map,
    normalMap: pirateSailPbr.normalMap,
    normalScale: new THREE.Vector2(0.5, 0.5),
    roughness: 0.88,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  const sand = new THREE.MeshStandardMaterial({
    map: sandPbr.map,
    normalMap: sandPbr.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 0.9,
    metalness: 0.02,
  });

  const grass = new THREE.MeshStandardMaterial({
    map: grassPbr.map,
    normalMap: grassPbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.88,
    metalness: 0.02,
  });

  const rock = new THREE.MeshStandardMaterial({
    map: rockPbr.map,
    normalMap: rockPbr.normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: rockPbr.roughnessMap,
    roughness: 0.88,
    metalness: 0.08,
    flatShading: true,
  });

  const volcanicRock = new THREE.MeshStandardMaterial({
    map: volcPbr.map,
    normalMap: volcPbr.normalMap,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughnessMap: volcPbr.roughnessMap,
    roughness: 0.85,
    metalness: 0.14,
    flatShading: true,
  });

  const snow = new THREE.MeshStandardMaterial({
    map: sandPbr.map,
    color: 0xeaf6ff,
    roughness: 0.65,
    metalness: 0.05,
  });

  const palmBark = new THREE.MeshStandardMaterial({
    map: palmBarkPbr.map,
    normalMap: palmBarkPbr.normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughness: 0.92,
    metalness: 0.02,
  });

  const palmLeaf = new THREE.MeshStandardMaterial({
    map: palmFrondPbr.map,
    normalMap: palmFrondPbr.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    alphaTest: 0.42,
    roughness: 0.56,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  const fernLeaf = new THREE.MeshStandardMaterial({
    map: palmFrondPbr.map,
    normalMap: palmFrondPbr.normalMap,
    color: 0x9ce878,
    alphaTest: 0.42,
    roughness: 0.62,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  const grassBlade = new THREE.MeshStandardMaterial({
    map: grassTuftTex,
    alphaTest: 0.42,
    roughness: 0.72,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  const bushLeaf = new THREE.MeshStandardMaterial({
    map: grassPbr.map,
    normalMap: grassPbr.normalMap,
    color: 0x5ab840,
    roughness: 0.74,
    metalness: 0.02,
  });

  const kelpLeaf = new THREE.MeshStandardMaterial({
    map: kelpTuftTex,
    alphaTest: 0.35,
    roughness: 0.58,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });

  const islandTerrain = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: terrainDetailPbr.map,
    normalMap: terrainDetailPbr.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughness: 0.9,
    metalness: 0.02,
  });

  const soil = new THREE.MeshStandardMaterial({
    map: soilPbr.map,
    normalMap: soilPbr.normalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughness: 0.95,
    metalness: 0.0,
  });

  const allMaterials = [
    raftPlank, darkWood, crateWood, barrelWood, rope, iron, brass,
    sailCloth, pirateSail, sand, grass, rock, volcanicRock, snow,
    palmBark, palmLeaf, fernLeaf, grassBlade, bushLeaf, kelpLeaf,
    islandTerrain, soil,
  ];

  return {
    raftPlank,
    darkWood,
    barrelWood,
    rope,
    iron,
    brass,
    sailCloth,
    pirateSail,
    sand,
    grass,
    rock,
    volcanicRock,
    snow,
    palmBark,
    palmLeaf,
    fernLeaf,
    grassBlade,
    bushLeaf,
    kelpLeaf,
    islandTerrain,
    soil,
    crateWood,
    textures,
    dispose: () => {
      for (const m of allMaterials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
