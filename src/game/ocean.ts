import * as THREE from 'three';
import type { WeatherType } from './types';

/**
 * Exact synchronized Gerstner-style wave height function shared between CPU buoyancy
 * (raft, floating barrels, player swimming, sharks, ships) and GPU ocean vertex shader.
 */
export function sampleWaveHeight(x: number, z: number, time: number, stormFactor = 0): number {
  const ampScale = 1 + stormFactor * 1.45;
  const w1 = Math.sin(x * 0.095 + z * 0.055 + time * 1.25) * 0.34;
  const w2 = Math.sin(x * -0.065 + z * 0.125 + time * 1.65) * 0.22;
  const w3 = Math.cos(x * 0.17 - z * 0.14 + time * 2.15) * 0.11;
  return (w1 + w2 + w3) * ampScale;
}

export function sampleWaveSlope(
  x: number,
  z: number,
  time: number,
  stormFactor = 0,
): { pitch: number; roll: number } {
  const eps = 1.6;
  const hL = sampleWaveHeight(x - eps, z, time, stormFactor);
  const hR = sampleWaveHeight(x + eps, z, time, stormFactor);
  const hB = sampleWaveHeight(x, z - eps, time, stormFactor);
  const hF = sampleWaveHeight(x, z + eps, time, stormFactor);
  return {
    roll: Math.atan2(hL - hR, eps * 2) * 0.55,
    pitch: Math.atan2(hF - hB, eps * 2) * 0.55,
  };
}

export interface OceanEnvironment {
  oceanMesh: THREE.Mesh;
  oceanMaterial: THREE.ShaderMaterial;
  skyMesh: THREE.Mesh;
  skyMaterial: THREE.ShaderMaterial;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  rimLight: THREE.DirectionalLight;
  sunDisc: THREE.Mesh;
  cloudsGroup: THREE.Group;
  rainPoints: THREE.Points;
  starsPoints: THREE.Points;
  update: (
    time: number,
    dt: number,
    timeOfDay: number,
    weather: WeatherType,
    centerPos: THREE.Vector3,
    isUnderwater: boolean,
    scene: THREE.Scene,
    onThunder?: () => void,
  ) => number; // returns current stormFactor
  dispose: () => void;
}

const OCEAN_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uStorm;
  uniform vec2 uCenter;

  varying vec3 vWorldPos;
  varying float vWaveY;
  varying vec3 vNormal;

  float waveH(vec2 p, float t, float amp) {
    float w1 = sin(p.x * 0.095 + p.y * 0.055 + t * 1.25) * 0.34;
    float w2 = sin(p.x * -0.065 + p.y * 0.125 + t * 1.65) * 0.22;
    float w3 = cos(p.x * 0.17 - p.y * 0.14 + t * 2.15) * 0.11;
    float micro = sin(p.x * 0.42 + p.y * 0.36 + t * 3.1) * 0.045;
    return (w1 + w2 + w3 + micro) * amp;
  }

  void main() {
    float amp = 1.0 + uStorm * 1.45;
    vec3 localPos = position;
    vec2 wp = localPos.xz + uCenter;
    float h = waveH(wp, uTime, amp);
    localPos.y = h;

    float eps = 0.7;
    float hX = waveH(wp + vec2(eps, 0.0), uTime, amp);
    float hZ = waveH(wp + vec2(0.0, eps), uTime, amp);
    vec3 n = normalize(vec3(h - hX, eps, h - hZ));

    vNormal = n;
    vWaveY = h;
    vec4 worldPosition = modelMatrix * vec4(localPos, 1.0);
    vWorldPos = worldPosition.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const OCEAN_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uStorm;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uDeepColor;
  uniform vec3 uShallowColor;
  uniform vec3 uSkyHorizon;
  uniform vec3 uFogColor;
  uniform float uFogDensity;

  varying vec3 vWorldPos;
  varying float vWaveY;
  varying vec3 vNormal;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    vec3 V = normalize(cameraPosition - vWorldPos);
    // 3-octave wind-driven capillary ripple normal perturbation for lifelike ocean surface shimmer
    vec2 uv1 = vWorldPos.xz * 0.22 + vec2(uTime * 0.28, uTime * 0.16);
    vec2 uv2 = vWorldPos.xz * 0.56 - vec2(uTime * 0.23, uTime * -0.34);
    vec2 uv3 = vWorldPos.xz * 1.45 + vec2(uTime * -0.45, uTime * 0.38);
    float r1 = vnoise(uv1) - 0.5;
    float r2 = vnoise(uv2) - 0.5;
    float r3 = vnoise(uv3) - 0.5;
    vec3 N = normalize(vNormal + vec3(r1 * 0.24 + r2 * 0.15 + r3 * 0.08, 0.0, r2 * 0.24 - r1 * 0.14 + r3 * 0.07));

    float ndotv = max(dot(N, V), 0.0);
    // Physically accurate Schlick water Fresnel (F0 = 0.02)
    float fresnel = 0.02 + 0.98 * pow(1.0 - ndotv, 4.4);

    // Rich marine optical depth gradient + turquoise wave subsurface scatter
    float crest = smoothstep(-0.35, 0.55, vWaveY);
    vec3 waterBase = mix(uDeepColor, uShallowColor, crest * 0.52 + (1.0 - ndotv) * 0.14);

    // Sun wrap + sunlit wave-crest subsurface translucency
    float sunWrap = max(dot(N, uSunDir) * 0.5 + 0.5, 0.0);
    waterBase *= (0.7 + 0.4 * sunWrap);
    float sss = pow(max(dot(V, -uSunDir + N * 0.45), 0.0), 3.4) * smoothstep(-0.05, 0.55, vWaveY + 0.18);
    waterBase += vec3(0.06, 0.48, 0.54) * sss * 0.62;

    // Sky reflection via Fresnel
    vec3 color = mix(waterBase, uSkyHorizon * 1.02, clamp(fresnel * 0.84, 0.0, 0.88));

    // Sun specular path + micro-glitter sparkle across swells
    vec3 H = normalize(uSunDir + V);
    float specBroad = pow(max(dot(N, H), 0.0), 72.0) * 0.42;
    float specSharp = pow(max(dot(N, H), 0.0), 420.0) * 2.15;
    color += uSunColor * (specBroad + specSharp);

    // Realistic wind-streaked whitecap foam on breaking wave crests & choppy storms
    float foamNoise = vnoise(vWorldPos.xz * 0.72 + vec2(uTime * 0.48, uTime * 0.22));
    float fineFoam = vnoise(vWorldPos.xz * 2.4 - uTime * 0.6);
    float foamMask = smoothstep(0.34 - uStorm * 0.17, 0.68 - uStorm * 0.14, vWaveY + foamNoise * 0.24 + fineFoam * 0.1);
    color = mix(color, vec3(0.94, 0.98, 1.0), foamMask * (0.48 + uStorm * 0.42));

    // Exponential atmospheric horizon fog
    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
    color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

    gl_FragColor = vec4(color, 0.96);
  }
`;

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uTopColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uTime;
  uniform float uStorm;
  varying vec3 vDir;

  float shash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float snoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(shash(i), shash(i + vec2(1.0, 0.0)), f.x),
      mix(shash(i + vec2(0.0, 1.0)), shash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  void main() {
    vec3 dir = normalize(vDir);
    float h = clamp(dir.y, 0.0, 1.0);
    // Natural atmospheric Rayleigh scattering horizon band
    vec3 col = mix(uHorizonColor, uTopColor, pow(h, 0.48));
    float horizonHaze = exp(-h * 9.5) * 0.18;
    col = mix(col, uHorizonColor * 1.12, horizonHaze);

    // Subtle high-altitude wispy cirrus clouds
    if (dir.y > 0.04) {
      vec2 skyUv = dir.xz / (dir.y + 0.16) * 1.4 + vec2(uTime * 0.008, uTime * 0.003);
      float c1 = snoise(skyUv * 2.2);
      float c2 = snoise(skyUv * 5.4 + vec2(3.1, -1.7));
      float cirrus = smoothstep(0.56, 0.88, c1 * 0.65 + c2 * 0.35) * smoothstep(0.04, 0.25, dir.y) * (1.0 - uStorm * 0.6);
      col = mix(col, mix(uHorizonColor, vec3(1.0), 0.72), cirrus * 0.36);
    }

    // Mie forward sun halo & crisp solar corona
    float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
    col += uSunColor * pow(sunDot, 7.0) * 0.22;
    col += uSunColor * pow(sunDot, 160.0) * 0.92;
    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createOceanEnvironment(scene: THREE.Scene, isSoftwareGl: boolean): OceanEnvironment {
  // 1. Ocean plane that smoothly follows the player in world-snapped steps
  const oceanSegs = isSoftwareGl ? 64 : 112;
  const oceanGeo = new THREE.PlaneGeometry(540, 540, oceanSegs, oceanSegs);
  oceanGeo.rotateX(-Math.PI / 2);

  const oceanMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uStorm: { value: 0 },
      uCenter: { value: new THREE.Vector2(0, 0) },
      uSunDir: { value: new THREE.Vector3(0.5, 0.7, -0.4).normalize() },
      uSunColor: { value: new THREE.Color(0xfff4d6) },
      uDeepColor: { value: new THREE.Color(0x064875) },
      uShallowColor: { value: new THREE.Color(0x0f8fa8) },
      uSkyHorizon: { value: new THREE.Color(0x8fd6f2) },
      uFogColor: { value: new THREE.Color(0x9bdbf5) },
      uFogDensity: { value: 0.0038 },
    },
    vertexShader: OCEAN_VERT,
    fragmentShader: OCEAN_FRAG,
    transparent: true,
    side: THREE.DoubleSide,
  });

  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMaterial);
  oceanMesh.frustumCulled = false;
  oceanMesh.renderOrder = 1;
  scene.add(oceanMesh);

  // 2. Sky dome
  const skyGeo = new THREE.SphereGeometry(420, 24, 16);
  const skyMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTopColor: { value: new THREE.Color(0x1f82db) },
      uHorizonColor: { value: new THREE.Color(0xa6e1fa) },
      uSunDir: { value: new THREE.Vector3(0.5, 0.7, -0.4).normalize() },
      uSunColor: { value: new THREE.Color(0xfff4cf) },
      uTime: { value: 0 },
      uStorm: { value: 0 },
    },
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMaterial);
  skyMesh.frustumCulled = false;
  scene.add(skyMesh);

  // 3. Sun & Night Moon discs
  const sunDisc = new THREE.Mesh(
    new THREE.SphereGeometry(12, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xfff8d9, fog: false }),
  );
  scene.add(sunDisc);

  const moonDisc = new THREE.Mesh(
    new THREE.SphereGeometry(9, 14, 10),
    new THREE.MeshBasicMaterial({ color: 0xdbeafe, fog: false }),
  );
  scene.add(moonDisc);

  // 4. Soft organic volumetric cumulus clouds (billowing rounded puffs instead of rigid blocks)
  const cloudsGroup = new THREE.Group();
  const cloudMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.98,
    metalness: 0.0,
    emissive: 0x2c3e52,
    emissiveIntensity: 0.16,
    transparent: true,
    opacity: 0.92,
  });
  const cloudGeo = new THREE.IcosahedronGeometry(1, 2);
  for (let i = 0; i < 24; i++) {
    const cg = new THREE.Group();
    const angle = (i / 24) * Math.PI * 2;
    const dist = 105 + ((i * 37) % 175);
    cg.position.set(Math.cos(angle) * dist, 58 + ((i * 19) % 28), Math.sin(angle) * dist);
    const puffs = 4 + (i % 3);
    for (let p = 0; p < puffs; p++) {
      const m = new THREE.Mesh(cloudGeo, cloudMat);
      const sx = 9 + ((i + p) % 4) * 3.8;
      const sy = 3.2 + (p % 2) * 2.4;
      const sz = 7.5 + ((i * p) % 4) * 3.1;
      m.scale.set(sx, sy, sz);
      m.position.set((p - puffs * 0.5) * 6.2, (p % 2) * 1.9, ((p * 5) % 7) - 3);
      cg.add(m);
    }
    cg.userData = { speed: 0.65 + (i % 5) * 0.22 };
    cloudsGroup.add(cg);
  }
  scene.add(cloudsGroup);

  // 4b. Living ambient wildlife: soaring coastal seagulls riding ocean thermals
  const gullsGroup = new THREE.Group();
  const gullBodyGeo = new THREE.ConeGeometry(0.11, 0.68, 5);
  gullBodyGeo.rotateX(Math.PI / 2);
  const gullWingGeo = new THREE.BoxGeometry(0.68, 0.03, 0.22);
  gullWingGeo.translate(0.34, 0, 0);
  const gullMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.85 });
  const gullTipMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85 });
  interface GullActor {
    group: THREE.Group;
    wingL: THREE.Object3D;
    wingR: THREE.Object3D;
    orbitR: number;
    orbitSpeed: number;
    baseY: number;
    phase: number;
  }
  const gulls: GullActor[] = [];
  for (let i = 0; i < 6; i++) {
    const gg = new THREE.Group();
    const body = new THREE.Mesh(gullBodyGeo, gullMat);
    gg.add(body);
    const wingL = new THREE.Group();
    const wlm = new THREE.Mesh(gullWingGeo, i % 2 === 0 ? gullMat : gullTipMat);
    wlm.scale.x = -1;
    wingL.add(wlm);
    const wingR = new THREE.Group();
    const wrm = new THREE.Mesh(gullWingGeo, gullMat);
    wingR.add(wrm);
    gg.add(wingL, wingR);
    gullsGroup.add(gg);
    gulls.push({
      group: gg,
      wingL,
      wingR,
      orbitR: 22 + i * 9,
      orbitSpeed: 0.16 + (i % 3) * 0.05,
      baseY: 16 + (i % 4) * 5.5,
      phase: i * 1.15,
    });
  }
  scene.add(gullsGroup);

  // 5. Starfield for night sky
  const starCount = 450;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(0.12 + Math.random() * 0.88);
    const r = 360;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi);
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({
    color: 0xe6f0ff,
    size: 2.2,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    fog: false,
  });
  const starsPoints = new THREE.Points(starGeo, starMat);
  scene.add(starsPoints);

  // 6. Rain particle system
  const rainCount = isSoftwareGl ? 300 : 750;
  const rainPos = new Float32Array(rainCount * 3);
  for (let i = 0; i < rainCount; i++) {
    rainPos[i * 3] = (Math.random() - 0.5) * 56;
    rainPos[i * 3 + 1] = Math.random() * 28;
    rainPos[i * 3 + 2] = (Math.random() - 0.5) * 56;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.PointsMaterial({
    color: 0xc5e4f5,
    size: 0.24,
    transparent: true,
    opacity: 0.65,
  });
  const rainPoints = new THREE.Points(rainGeo, rainMat);
  rainPoints.visible = false;
  rainPoints.frustumCulled = false;
  scene.add(rainPoints);

  // 7. Balanced warm/cool outdoor lighting rig
  const sunLight = new THREE.DirectionalLight(0xfff1d0, 2.2);
  sunLight.position.set(55, 85, -45);
  sunLight.castShadow = !isSoftwareGl;
  sunLight.shadow.mapSize.width = 2048;
  sunLight.shadow.mapSize.height = 2048;
  sunLight.shadow.camera.near = 5;
  sunLight.shadow.camera.far = 220;
  const sd = 42;
  sunLight.shadow.camera.left = -sd;
  sunLight.shadow.camera.right = sd;
  sunLight.shadow.camera.top = sd;
  sunLight.shadow.camera.bottom = -sd;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.025;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const hemiLight = new THREE.HemisphereLight(0x8ed6f7, 0x165b73, 0.85);
  scene.add(hemiLight);

  const rimLight = new THREE.DirectionalLight(0x7fd8f5, 0.45);
  rimLight.position.set(-40, 28, 50);
  scene.add(rimLight);

  scene.fog = new THREE.FogExp2(0x9bdbf5, 0.0038);

  // Pre-allocated colors to avoid per-frame allocations
  const _dayTop = new THREE.Color(0x1b7cd6);
  const _dayHor = new THREE.Color(0x9ee0fb);
  const _sunsetTop = new THREE.Color(0x3a4a7a);
  const _sunsetHor = new THREE.Color(0xf49d5d);
  const _nightTop = new THREE.Color(0x061024);
  const _nightHor = new THREE.Color(0x102542);
  const _stormTop = new THREE.Color(0x243342);
  const _stormHor = new THREE.Color(0x4b6070);
  const _underwaterFog = new THREE.Color(0x085970);
  const _topCol = new THREE.Color();
  const _horCol = new THREE.Color();
  const _sunCol = new THREE.Color();
  const _sunDir = new THREE.Vector3();

  let currentStorm = 0;
  let lightningTimer = 7.5;
  let lightningFlash = 0;

  return {
    oceanMesh,
    oceanMaterial,
    skyMesh,
    skyMaterial,
    sunLight,
    hemiLight,
    rimLight,
    sunDisc,
    cloudsGroup,
    rainPoints,
    starsPoints,
    update(time, dt, timeOfDay, weather, centerPos, isUnderwater, sc, onThunder) {
      const targetStorm = weather === 'storm' ? 1.0 : weather === 'rain' ? 0.55 : weather === 'fog' ? 0.25 : 0.0;
      currentStorm = THREE.MathUtils.damp(currentStorm, targetStorm, 1.8, dt);

      // Live storm lightning flashes + thunder callback
      if (weather === 'storm') {
        lightningTimer -= dt;
        if (lightningTimer <= 0) {
          lightningTimer = 6.5 + Math.random() * 9.5;
          lightningFlash = 1.0;
          onThunder?.();
        }
      }
      if (lightningFlash > 0) {
        lightningFlash = Math.max(0, lightningFlash - dt * 4.5);
      }

      // Sun arc across sky: timeOfDay 0..1 (0.25 = sunrise, 0.5 = noon, 0.75 = sunset, 0/1 = midnight)
      const sunAngle = (timeOfDay - 0.25) * Math.PI * 2;
      const sunElev = Math.sin(sunAngle);
      const sunAzim = Math.cos(sunAngle);
      _sunDir.set(sunAzim * 0.78, Math.max(-0.45, sunElev), -0.45).normalize();

      const dayWeight = THREE.MathUtils.smoothstep(sunElev, -0.08, 0.32);
      const sunsetWeight = Math.max(0, 1 - Math.abs(sunElev - 0.06) / 0.26) * (1 - currentStorm * 0.7);

      _topCol.copy(_nightTop).lerp(_dayTop, dayWeight).lerp(_sunsetTop, sunsetWeight * 0.65);
      _horCol.copy(_nightHor).lerp(_dayHor, dayWeight).lerp(_sunsetHor, sunsetWeight * 0.85);

      if (currentStorm > 0.01) {
        _topCol.lerp(_stormTop, currentStorm * 0.78);
        _horCol.lerp(_stormHor, currentStorm * 0.78);
      }
      if (lightningFlash > 0.02) {
        _topCol.lerp(new THREE.Color(0xdbeafe), lightningFlash * 0.72);
        _horCol.lerp(new THREE.Color(0xf0f9ff), lightningFlash * 0.68);
      }

      _sunCol.setHex(0xfff4d4).lerp(new THREE.Color(0xff9b54), sunsetWeight).lerp(new THREE.Color(0x7ca2d6), 1 - dayWeight);

      // Follow camera/player horizontally
      const snapX = Math.floor(centerPos.x / 4) * 4;
      const snapZ = Math.floor(centerPos.z / 4) * 4;
      oceanMesh.position.set(snapX, 0, snapZ);
      skyMesh.position.set(centerPos.x, 0, centerPos.z);
      starsPoints.position.set(centerPos.x, 0, centerPos.z);
      cloudsGroup.position.set(centerPos.x, 0, centerPos.z);

      for (const c of cloudsGroup.children) {
        c.position.x += (c.userData.speed || 0.8) * dt * (1 + currentStorm * 2.5);
        if (c.position.x > 260) c.position.x = -260;
      }

      // Animate soaring tropical seagulls (hide during heavy storms or underwater)
      gullsGroup.visible = !isUnderwater && currentStorm < 0.75;
      if (gullsGroup.visible) {
        for (const gull of gulls) {
          const a = time * gull.orbitSpeed + gull.phase;
          const gx = centerPos.x + Math.cos(a) * gull.orbitR;
          const gz = centerPos.z + Math.sin(a) * gull.orbitR;
          const gy = gull.baseY + Math.sin(time * 0.8 + gull.phase) * 2.2;
          gull.group.position.set(gx, gy, gz);
          gull.group.rotation.y = -a;
          const flap = Math.sin(time * 6.5 + gull.phase * 3) * 0.42;
          gull.wingL.rotation.z = -flap;
          gull.wingR.rotation.z = flap;
        }
      }

      sunDisc.position.copy(centerPos).addScaledVector(_sunDir, 330);
      sunDisc.visible = sunElev > -0.15;

      moonDisc.position.copy(centerPos).addScaledVector(_sunDir, -330);
      moonDisc.position.y = Math.max(32, -_sunDir.y * 330);
      moonDisc.visible = sunElev < 0.05 && currentStorm < 0.7;

      sunLight.position.set(
        centerPos.x + _sunDir.x * 85,
        Math.max(12, Math.abs(_sunDir.y) * 95),
        centerPos.z + _sunDir.z * 85,
      );
      sunLight.target.position.set(centerPos.x, 0, centerPos.z);
      sunLight.target.updateMatrixWorld();
      sunLight.color.copy(_sunCol);
      sunLight.intensity = (0.35 + dayWeight * 1.95) * (1 - currentStorm * 0.42) + lightningFlash * 2.6;

      hemiLight.color.copy(_horCol);
      hemiLight.intensity = (0.32 + dayWeight * 0.62) * (1 - currentStorm * 0.2) + lightningFlash * 0.85;

      starMat.opacity = Math.max(0, (1 - dayWeight) * (1 - currentStorm) * 0.88);
      cloudMat.color.copy(_horCol).lerp(new THREE.Color(0xffffff), dayWeight * (1 - currentStorm * 0.65));

      const fogDensity = isUnderwater
        ? 0.042
        : weather === 'fog'
          ? 0.012
          : weather === 'storm'
            ? 0.0082
            : weather === 'rain'
              ? 0.0058
              : 0.0034;

      const fogColor = isUnderwater ? _underwaterFog : _horCol;
      if (sc.fog instanceof THREE.FogExp2) {
        sc.fog.color.copy(fogColor);
        sc.fog.density = fogDensity;
      }
      sc.background = fogColor;

      // Update shader uniforms
      oceanMaterial.uniforms.uTime.value = time;
      oceanMaterial.uniforms.uStorm.value = currentStorm;
      oceanMaterial.uniforms.uCenter.value.set(snapX, snapZ);
      oceanMaterial.uniforms.uSunDir.value.copy(_sunDir);
      oceanMaterial.uniforms.uSunColor.value.copy(_sunCol);
      oceanMaterial.uniforms.uSkyHorizon.value.copy(_horCol);
      oceanMaterial.uniforms.uFogColor.value.copy(fogColor);
      oceanMaterial.uniforms.uFogDensity.value = fogDensity;
      oceanMaterial.uniforms.uDeepColor.value.setHex(dayWeight > 0.3 ? 0x043d66 : 0x031a30);
      oceanMaterial.uniforms.uShallowColor.value.setHex(dayWeight > 0.3 ? 0x0e8da6 : 0x09354a);

      skyMaterial.uniforms.uTopColor.value.copy(_topCol);
      skyMaterial.uniforms.uHorizonColor.value.copy(_horCol);
      skyMaterial.uniforms.uSunDir.value.copy(_sunDir);
      skyMaterial.uniforms.uSunColor.value.copy(_sunCol);
      skyMaterial.uniforms.uTime.value = time;
      skyMaterial.uniforms.uStorm.value = currentStorm;

      // Update rain particles
      const raining = weather === 'rain' || weather === 'storm';
      rainPoints.visible = raining && !isUnderwater;
      if (rainPoints.visible) {
        rainPoints.position.set(centerPos.x, 0, centerPos.z);
        const arr = rainGeo.attributes.position.array as Float32Array;
        const speed = weather === 'storm' ? 32 : 22;
        for (let i = 0; i < arr.length; i += 3) {
          arr[i + 1] -= speed * dt;
          arr[i] += (weather === 'storm' ? 4.5 : 1.2) * dt;
          if (arr[i + 1] < 0) {
            arr[i + 1] = 24 + Math.random() * 6;
            arr[i] = (Math.random() - 0.5) * 56;
            arr[i + 2] = (Math.random() - 0.5) * 56;
          }
        }
        rainGeo.attributes.position.needsUpdate = true;
      }

      return currentStorm;
    },
    dispose() {
      oceanGeo.dispose();
      oceanMaterial.dispose();
      skyGeo.dispose();
      skyMaterial.dispose();
      sunDisc.geometry.dispose();
      (sunDisc.material as THREE.Material).dispose();
      moonDisc.geometry.dispose();
      (moonDisc.material as THREE.Material).dispose();
      cloudGeo.dispose();
      cloudMat.dispose();
      gullBodyGeo.dispose();
      gullWingGeo.dispose();
      gullMat.dispose();
      gullTipMat.dispose();
      starGeo.dispose();
      starMat.dispose();
      rainGeo.dispose();
      rainMat.dispose();
    },
  };
}
