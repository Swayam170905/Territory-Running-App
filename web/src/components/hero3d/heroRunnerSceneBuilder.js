import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const SQRT3 = Math.sqrt(3);
const HEX_RADIUS = 0.62;
const RUN_START_X = -0.6;
const RUN_END_X = 3.8;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Generates an interactive studio environment cubemap for subtle dark green &
 * lime reflections without external HDR dependencies.
 */
export function createHeroEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x050705);

  const limeRim = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 4.5),
    new THREE.MeshBasicMaterial({ color: 0xb6ff00, side: THREE.DoubleSide })
  );
  limeRim.position.set(-7, 4, -6);
  limeRim.lookAt(0, 1, 0);
  envScene.add(limeRim);

  const lowBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 18),
    new THREE.MeshBasicMaterial({ color: 0x162417, side: THREE.DoubleSide })
  );
  lowBounce.position.set(0, -4, 0);
  lowBounce.rotation.x = Math.PI / 2;
  envScene.add(lowBounce);

  const envMap = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  [limeRim, lowBounce].forEach((m) => {
    m.geometry.dispose();
    m.material.dispose();
  });
  return envMap;
}

/**
 * Shared photorealistic curved studio plane with black-edge key dissolution,
 * subtle neon-lime rim luminescence, and volumetric floor aura.
 * Used for both Landing Page and Auth Page photographic WebGL stages when a
 * custom rigged .glb character is not supplied.
 */
export function createStudioSpriteStage(
  track,
  {
    textureUrl,
    width = 4.15,
    height = 2.34,
    centerY = 1.15,
    ellipseScale = [1.02, 1.12],
    onReady,
  }
) {
  const group = new THREE.Group();

  const planeGeo = new THREE.PlaneGeometry(width, height, 24, 16);
  const pos = planeGeo.attributes.position;
  const halfW = Math.max(0.5, width * 0.5);
  const halfH = Math.max(0.5, height * 0.5);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const curveZ =
      -0.12 * (x / halfW) * (x / halfW) + 0.04 * (1 - (y / halfH) * (y / halfH));
    pos.setZ(i, curveZ);
  }
  planeGeo.computeVertexNormals();

  const uniforms = {
    uMap: { value: null },
    uTime: { value: 0 },
    uEnergy: { value: 0 },
    uLoaded: { value: 0 },
    uDim: { value: 1 },
    uEllipse: { value: new THREE.Vector2(ellipseScale[0], ellipseScale[1]) },
  };

  const sprinterMat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uLoaded;
      uniform float uDim;
      uniform vec2 uEllipse;
      varying vec2 vUv;

      void main() {
        if (uLoaded < 0.5) discard;
        vec4 tex = texture2D(uMap, vUv);

        vec2 centered = (vUv - vec2(0.5, 0.5)) * uEllipse;
        float dist = length(centered);
        float innerHold = 1.0 - smoothstep(0.24, 0.45, dist);
        float edgeMask = 1.0 - smoothstep(0.36, 0.51, dist);

        float peak = max(tex.r, max(tex.g, tex.b));
        float blackKey = smoothstep(0.012, 0.055, peak);
        float alpha = clamp(mix(blackKey, 1.0, innerHold * 0.92), 0.0, 1.0) * edgeMask;

        if (alpha < 0.02) discard;

        float greenRim = clamp(tex.g - tex.r * 0.55, 0.0, 1.0);
        vec3 col = tex.rgb * uDim + vec3(0.714, 1.0, 0.0) * greenRim * (0.14 + 0.28 * uEnergy + 0.05 * sin(uTime * 2.2));

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const mesh = new THREE.Mesh(planeGeo, sprinterMat);
  mesh.position.set(0, centerY, 0);
  group.add(mesh);
  track(planeGeo, sprinterMat);

  // Subtle volumetric #B6FF00 studio halo behind figure
  const auraCanvas = document.createElement('canvas');
  auraCanvas.width = 256;
  auraCanvas.height = 256;
  const ctx = auraCanvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
    grad.addColorStop(0, 'rgba(182, 255, 0, 0.30)');
    grad.addColorStop(0.45, 'rgba(105, 165, 0, 0.10)');
    grad.addColorStop(1, 'rgba(5, 7, 5, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const auraTex = new THREE.CanvasTexture(auraCanvas);
  const auraGeo = new THREE.PlaneGeometry(width * 1.08, height * 1.25);
  const auraMat = new THREE.MeshBasicMaterial({
    map: auraTex,
    transparent: true,
    opacity: 0.68,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const auraMesh = new THREE.Mesh(auraGeo, auraMat);
  auraMesh.position.set(-0.15, centerY + 0.05, -0.45);
  group.add(auraMesh);
  track(auraGeo, auraMat);
  track(auraTex, null);

  // Grounded foot contact halo
  const footAuraGeo = new THREE.RingGeometry(0.18, 0.72, 32);
  footAuraGeo.rotateX(-Math.PI / 2);
  const footAuraMat = new THREE.MeshBasicMaterial({
    color: 0xb6ff00,
    transparent: true,
    opacity: 0.2,
    side: THREE.DoubleSide,
  });
  const footAura = new THREE.Mesh(footAuraGeo, footAuraMat);
  footAura.position.set(0.02, 0.02, 0);
  footAura.scale.set(1.4, 1, 0.72);
  group.add(footAura);
  track(footAuraGeo, footAuraMat);

  let disposed = false;
  const texLoader = new THREE.TextureLoader();
  texLoader.load(
    textureUrl,
    (texture) => {
      if (disposed) {
        texture.dispose();
        return;
      }
      texture.colorSpace = THREE.SRGBColorSpace;
      uniforms.uMap.value = texture;
      uniforms.uLoaded.value = 1;
      track(texture, null);
      onReady?.();
    },
    undefined,
    () => {
      onReady?.();
    }
  );

  return {
    group,
    mesh,
    auraMat,
    footAuraMat,
    uniforms,
    dispose: () => {
      disposed = true;
    },
  };
}

/**
 * Optional rigged GLB loader hook for genuine skeletal athletes when an
 * external Mixamo / Ready Player Me .glb is placed under web/public/assets/.
 */
export function loadOptionalRiggedGlb(url, { onLoaded, onError } = {}) {
  const loader = new GLTFLoader();
  loader.load(
    url,
    (gltf) => {
      const mixer = new THREE.AnimationMixer(gltf.scene);
      const clips = gltf.animations || [];
      onLoaded?.({ scene: gltf.scene, mixer, clips });
    },
    undefined,
    (err) => {
      onError?.(err);
    }
  );
}

function buildEmergingTerrain(track) {
  const group = new THREE.Group();
  const width = 18;
  const depth = 12;
  const segX = 68;
  const segZ = 44;

  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const corridorMask = smoothstep(1.0, 3.3, Math.abs(z));
    const hill =
      (Math.sin(x * 0.52) * Math.cos(z * 0.58) * 0.72 +
        Math.exp(-((z + 3.8) ** 2) * 0.25) * 1.55 +
        Math.exp(-((x - 2.6) ** 2 + (z + 2.9) ** 2) * 0.26) * 1.15) *
      corridorMask;
    pos.setY(i, Math.max(0, hill) - 0.02);
  }
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    color: 0x080c08,
    roughness: 0.78,
    metalness: 0.28,
    envMapIntensity: 0.7,
    transparent: true,
    opacity: 0.94,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  group.add(mesh);
  track(geo, mat);

  const wireMat = new THREE.MeshBasicMaterial({
    color: 0x243b26,
    wireframe: true,
    transparent: true,
    opacity: 0.26,
  });
  const wire = new THREE.Mesh(geo, wireMat);
  wire.position.y = 0.01;
  group.add(wire);
  track(null, wireMat);

  return { group, terrainMat: mat, wireMat };
}

function buildHexGroundLayer(track) {
  const group = new THREE.Group();

  const hexShape = new THREE.Shape();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 180) * (60 * i - 30);
    const px = HEX_RADIUS * 0.88 * Math.cos(a);
    const py = HEX_RADIUS * 0.88 * Math.sin(a);
    if (i === 0) hexShape.moveTo(px, py);
    else hexShape.lineTo(px, py);
  }
  hexShape.closePath();

  const tileGeo = new THREE.ShapeGeometry(hexShape);
  tileGeo.rotateX(-Math.PI / 2);

  const ringGeo = new THREE.EdgesGeometry(tileGeo);
  track(tileGeo, null);
  track(ringGeo, null);

  const cells = [];
  for (let q = -5; q <= 8; q++) {
    for (let r = -2; r <= 2; r++) {
      const cx = HEX_RADIUS * SQRT3 * (q + r * 0.5);
      const cz = HEX_RADIUS * 1.5 * r;
      if (cx < -4.2 || cx > 6.4 || Math.abs(cz) > 2.6) continue;

      const fillMat = new THREE.MeshStandardMaterial({
        color: 0x0a100b,
        emissive: 0xb6ff00,
        emissiveIntensity: 0,
        roughness: 0.35,
        metalness: 0.55,
        transparent: true,
        opacity: 0.14,
      });
      const outlineMat = new THREE.LineBasicMaterial({
        color: 0xb6ff00,
        transparent: true,
        opacity: 0.16,
      });

      const tile = new THREE.Mesh(tileGeo, fillMat);
      tile.position.set(cx, 0.008, cz);
      tile.receiveShadow = true;

      const outline = new THREE.LineSegments(ringGeo, outlineMat);
      tile.add(outline);
      group.add(tile);

      track(null, fillMat);
      track(null, outlineMat);

      const isLane = Math.abs(cz) < 0.95;
      cells.push({ cx, cz, tile, fillMat, outlineMat, isLane });
    }
  }

  return { group, cells };
}

function buildGpsTrail(track) {
  const group = new THREE.Group();
  const points = [];
  const steps = 48;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = RUN_START_X - 1.4 + t * (RUN_END_X - RUN_START_X + 1.8);
    const z = Math.sin(t * Math.PI * 2.2) * 0.22;
    points.push(new THREE.Vector3(x, 0.045, z));
  }
  const curve = new THREE.CatmullRomCurve3(points);
  const tubularSegments = 120;
  const radialSegments = 8;

  const coreGeo = new THREE.TubeGeometry(curve, tubularSegments, 0.036, radialSegments, false);
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xb6ff00,
    emissiveIntensity: 1.5,
    roughness: 0.15,
    metalness: 0.1,
  });
  group.add(new THREE.Mesh(coreGeo, coreMat));
  track(coreGeo, coreMat);

  const glowGeo = new THREE.TubeGeometry(curve, tubularSegments, 0.095, radialSegments, false);
  const glowMat = new THREE.MeshBasicMaterial({
    color: 0xb6ff00,
    transparent: true,
    opacity: 0.26,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  group.add(new THREE.Mesh(glowGeo, glowMat));
  track(glowGeo, glowMat);

  const totalIndices = coreGeo.index ? coreGeo.index.count : 0;
  coreGeo.setDrawRange(0, 0);
  glowGeo.setDrawRange(0, 0);

  return { group, curve, coreGeo, glowGeo, totalIndices };
}

function buildAtmosphericParticles(isMobile, track) {
  const group = new THREE.Group();

  const hexGeo = new THREE.RingGeometry(0.055, 0.085, 6);
  const hexMat = new THREE.MeshBasicMaterial({
    color: 0xb6ff00,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
  });
  const count = isMobile ? 28 : 54;
  const hexes = new THREE.InstancedMesh(hexGeo, hexMat, count);
  const seeds = [];
  const dummy = new THREE.Object3D();

  for (let i = 0; i < count; i++) {
    const s = {
      x: (Math.sin(i * 19.7) * 0.5 + 0.5) * 14 - 5,
      y: (Math.cos(i * 7.3) * 0.5 + 0.5) * 3.6 + 0.25,
      z: i % 3 === 0 ? 0.65 + (i % 4) * 0.28 : -0.65 - (i % 5) * 0.65,
      speed: 0.35 + (i % 5) * 0.12,
      scale: 0.58 + (i % 4) * 0.32,
      phase: i * 1.13,
    };
    seeds.push(s);
    dummy.position.set(s.x, s.y, s.z);
    dummy.scale.setScalar(s.scale);
    dummy.updateMatrix();
    hexes.setMatrixAt(i, dummy.matrix);
  }
  hexes.instanceMatrix.needsUpdate = true;
  group.add(hexes);
  track(hexGeo, hexMat);

  const streakCount = 16;
  const streakPts = new Float32Array(streakCount * 6);
  const streakGeo = new THREE.BufferGeometry();
  streakGeo.setAttribute('position', new THREE.BufferAttribute(streakPts, 3));
  const streakMat = new THREE.LineBasicMaterial({
    color: 0xb6ff00,
    transparent: true,
    opacity: 0,
  });
  group.add(new THREE.LineSegments(streakGeo, streakMat));
  track(streakGeo, streakMat);

  return {
    group,
    hexes,
    seeds,
    dummy,
    streakGeo,
    streakMat,
    streakPts,
    streakCount,
  };
}

export function computeHeroSequence(rawProgress) {
  const p = clamp(rawProgress, 0, 1);

  const runBlend = smoothstep(0.05, 0.24, p);
  const runnerYaw = THREE.MathUtils.lerp(-0.18, 0.04, smoothstep(0.05, 0.35, p));
  const runMove = smoothstep(0.08, 0.94, p);
  const runnerX = THREE.MathUtils.lerp(RUN_START_X, RUN_END_X, runMove);
  const runnerZ = Math.sin(runMove * Math.PI * 1.4) * 0.22;

  const terrainReveal = smoothstep(0.14, 0.8, p);
  const speedStreakAlpha = smoothstep(0.1, 0.28, p) * (1 - smoothstep(0.84, 1.0, p));

  return {
    p,
    runBlend,
    runnerYaw,
    runnerX,
    runnerZ,
    runMove,
    terrainReveal,
    speedStreakAlpha,
  };
}

export function buildHeroRunnerScene(renderer, { isMobile = false, onModelLoaded } = {}) {
  const disposables = [];
  const track = (geo, mat) => {
    if (geo) disposables.push(geo);
    if (mat) disposables.push(mat);
  };

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050705);
  scene.fog = new THREE.FogExp2(0x050705, 0.046);

  const envMap = createHeroEnvironment(renderer);
  scene.environment = envMap.texture;

  const camera = new THREE.PerspectiveCamera(isMobile ? 42 : 34, 1, 0.1, 80);

  const ambient = new THREE.AmbientLight(0x1f2b20, 1.35);
  scene.add(ambient);

  const keyLight = new THREE.DirectionalLight(0xf6fff4, 2.5);
  keyLight.position.set(3.2, 6.5, 5.2);
  scene.add(keyLight);

  const terrain = buildEmergingTerrain(track);
  scene.add(terrain.group);

  const hexLayer = buildHexGroundLayer(track);
  scene.add(hexLayer.group);

  const gpsTrail = buildGpsTrail(track);
  scene.add(gpsTrail.group);

  const particles = buildAtmosphericParticles(isMobile, track);
  scene.add(particles.group);

  const runnerAnchor = new THREE.Group();
  runnerAnchor.position.set(RUN_START_X, 0, 0);
  scene.add(runnerAnchor);

  // Photorealistic curved-depth WebGL sprinter fallback (zero primitive robot geometry).
  // When an external Mixamo/RPM /assets/athlete-running.glb is added later, pass it to
  // attachRunningGlb() to swap seamlessly to skeletal AnimationMixer playback.
  const sprinterStage = createStudioSpriteStage(track, {
    textureUrl: '/assets/elite-sprinter.jpg',
    width: 4.15,
    height: 2.34,
    centerY: 1.15,
    ellipseScale: [1.02, 1.12],
    onReady: onModelLoaded,
  });
  runnerAnchor.add(sprinterStage.group);

  let glbState = null;

  function attachRunningGlb(url) {
    loadOptionalRiggedGlb(url, {
      onLoaded: ({ scene: glbScene, mixer, clips }) => {
        sprinterStage.group.visible = false;
        const clip = clips.find((c) => /run|sprint/i.test(c.name)) || clips[0];
        const action = clip ? mixer.clipAction(clip) : null;
        action?.play();
        glbScene.rotation.y = Math.PI / 2;
        runnerAnchor.add(glbScene);
        glbState = { mixer, scene: glbScene };
      },
    });
  }

  function update(progress, elapsed, dt = 0.016, { reducedMotion = false, mobile = false, pointerX = 0, pointerY = 0 } = {}) {
    const s = computeHeroSequence(progress);

    if (glbState?.mixer && !reducedMotion) {
      glbState.mixer.update(dt * (0.65 + s.runBlend * 0.7));
    }

    const strideBob = reducedMotion ? 0 : Math.abs(Math.sin(s.runMove * Math.PI * 6 + elapsed * 1.4)) * 0.065;
    runnerAnchor.position.set(s.runnerX, glbState ? 0 : strideBob, s.runnerZ);
    runnerAnchor.rotation.y = s.runnerYaw + (reducedMotion ? 0 : pointerX * 0.08);
    sprinterStage.mesh.rotation.x = reducedMotion ? 0 : pointerY * 0.04;

    sprinterStage.uniforms.uTime.value = elapsed;
    sprinterStage.uniforms.uEnergy.value = s.runBlend;
    sprinterStage.auraMat.opacity = 0.56 + s.runBlend * 0.3;
    sprinterStage.footAuraMat.opacity = 0.18 + s.runBlend * 0.24;

    // Illuminate hexagonal ground cells beneath the runner's trajectory
    hexLayer.cells.forEach((cell) => {
      const behind = cell.cx <= s.runnerX + 0.55 && cell.isLane;
      const dist = Math.hypot(cell.cx - s.runnerX, cell.cz - s.runnerZ);
      const nearFoot = Math.max(0, 1 - dist / 1.45);

      if (behind || nearFoot > 0.15) {
        const wake = behind ? clamp(1 - (s.runnerX - cell.cx) * 0.14, 0.25, 1) : 0;
        const glow = Math.max(nearFoot * 1.45, wake * (0.45 + s.runBlend * 0.55));
        cell.fillMat.emissiveIntensity = glow;
        cell.fillMat.opacity = 0.22 + glow * 0.44;
        cell.outlineMat.opacity = 0.35 + glow * 0.62;
        cell.tile.position.y = 0.008 + nearFoot * 0.05;
      } else {
        cell.fillMat.emissiveIntensity = 0;
        cell.fillMat.opacity = 0.1 + s.terrainReveal * 0.12;
        cell.outlineMat.opacity = 0.16 + s.terrainReveal * 0.22;
        cell.tile.position.y = 0.008;
      }
    });

    // Progressive glowing GPS route ribbon
    const trailFraction = clamp(
      (s.runnerX - (RUN_START_X - 1.4)) / (RUN_END_X - RUN_START_X + 1.8),
      0.04,
      1
    );
    const drawCount = Math.floor(gpsTrail.totalIndices * trailFraction);
    gpsTrail.coreGeo.setDrawRange(0, drawCount);
    gpsTrail.glowGeo.setDrawRange(0, drawCount);

    terrain.group.position.y = THREE.MathUtils.lerp(-0.45, 0, s.terrainReveal);
    terrain.terrainMat.opacity = 0.4 + s.terrainReveal * 0.55;
    terrain.wireMat.opacity = 0.1 + s.terrainReveal * 0.24;

    particles.seeds.forEach((seed, idx) => {
      const drift = reducedMotion ? 0 : Math.sin(elapsed * seed.speed + seed.phase) * 0.22;
      const rot = reducedMotion ? 0.4 : elapsed * seed.speed * 0.65;
      particles.dummy.position.set(seed.x, seed.y + drift, seed.z);
      particles.dummy.rotation.set(rot * 0.5, rot, 0);
      particles.dummy.scale.setScalar(seed.scale);
      particles.dummy.updateMatrix();
      particles.hexes.setMatrixAt(idx, particles.dummy.matrix);
    });
    particles.hexes.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < particles.streakCount; i++) {
      const y = 0.35 + ((i * 0.17) % 1.45);
      const z = ((i % 5) - 2) * 0.26;
      const len = 0.55 + (i % 3) * 0.35;
      const phaseOffset = reducedMotion ? 0 : ((elapsed * 4.8 + i * 0.4) % 1.8);
      const headX = s.runnerX - 0.35 - phaseOffset * 0.9;
      const idx6 = i * 6;
      particles.streakPts[idx6] = headX;
      particles.streakPts[idx6 + 1] = y;
      particles.streakPts[idx6 + 2] = z;
      particles.streakPts[idx6 + 3] = headX - len;
      particles.streakPts[idx6 + 4] = y;
      particles.streakPts[idx6 + 5] = z;
    }
    particles.streakGeo.attributes.position.needsUpdate = true;
    particles.streakMat.opacity = s.speedStreakAlpha * 0.68;

    const orbitAngle = THREE.MathUtils.lerp(0.32, 0.08, smoothstep(0.05, 0.45, s.p));
    const camDist = mobile ? 5.65 : THREE.MathUtils.lerp(4.45, 5.25, smoothstep(0.05, 0.6, s.p));
    const camHeight = mobile ? 1.68 : THREE.MathUtils.lerp(1.36, 1.62, s.runBlend);

    const heroRightShift = mobile ? 0 : THREE.MathUtils.lerp(-1.12, -0.1, smoothstep(0.08, 0.42, s.p));
    const lookX = s.runnerX + heroRightShift + (reducedMotion ? 0 : pointerX * 0.14);
    const lookY = mobile ? 0.68 : 1.02 + (reducedMotion ? 0 : pointerY * 0.08);

    camera.position.set(
      lookX + Math.sin(orbitAngle) * camDist,
      camHeight,
      s.runnerZ + Math.cos(orbitAngle) * camDist
    );
    camera.lookAt(lookX, lookY, s.runnerZ);
  }

  function resize(width, height, mobile) {
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.fov = mobile ? 44 : 33;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2));
    renderer.setSize(width, height, false);
  }

  function dispose() {
    sprinterStage.dispose();
    disposables.forEach((item) => {
      if (typeof item?.dispose === 'function') item.dispose();
    });
    envMap.dispose();
  }

  return { scene, camera, update, resize, dispose, attachRunningGlb };
}
