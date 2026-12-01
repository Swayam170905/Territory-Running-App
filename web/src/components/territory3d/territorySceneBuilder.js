import * as THREE from 'three';

const TERRAIN_SIZE = 9.2;
const HEX_RADIUS = 0.54;
const SQRT3 = Math.sqrt(3);

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function easeInOutCubic(t) {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

/**
 * Deterministic topographic heightfield with a central conquest ridge,
 * flanking hills, a carved valley channel, and smooth perimeter taper.
 */
export function sampleElevation(x, z) {
  const nx = x / (TERRAIN_SIZE * 0.5);
  const nz = z / (TERRAIN_SIZE * 0.5);
  const radial = Math.sqrt(nx * nx + nz * nz);
  const falloff = Math.max(0, 1 - Math.pow(Math.min(1, radial * 0.92), 3.2));

  const mainRidge = 1.28 * Math.exp(-Math.pow((nx - 0.15 * Math.sin(nz * 2.1)) * 1.65, 2));
  const northPeak = 0.86 * Math.exp(-((nx + 0.36) ** 2 + (nz + 0.32) ** 2) * 4.2);
  const eastSpur = 0.72 * Math.exp(-((nx - 0.42) ** 2 + (nz - 0.25) ** 2) * 4.5);
  const valleyDip = -0.34 * Math.exp(-((nx - 0.24) ** 2 + (nz + 0.36) ** 2) * 6.0);
  const microUndulation =
    0.11 * Math.sin(x * 1.45 + 0.4) * Math.cos(z * 1.35 - 0.2) +
    0.05 * Math.sin(x * 2.9 - z * 2.2);

  return (0.14 + mainRidge + northPeak + eastSpur + valleyDip + microUndulation) * falloff;
}

function createStudioEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x050705);

  const overhead = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 16),
    new THREE.MeshBasicMaterial({ color: 0xd9e8d6, side: THREE.DoubleSide })
  );
  overhead.position.set(0, 10, 0);
  overhead.rotation.x = Math.PI / 2;
  envScene.add(overhead);

  const rimLeft = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 4),
    new THREE.MeshBasicMaterial({ color: 0xb6ff00, side: THREE.DoubleSide })
  );
  rimLeft.position.set(-10, 4, -6);
  rimLeft.lookAt(0, 0, 0);
  envScene.add(rimLeft);

  const rimRight = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 3),
    new THREE.MeshBasicMaterial({ color: 0x456b12, side: THREE.DoubleSide })
  );
  rimRight.position.set(10, 3, 6);
  rimRight.lookAt(0, 0, 0);
  envScene.add(rimRight);

  const target = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  overhead.geometry.dispose();
  overhead.material.dispose();
  rimLeft.geometry.dispose();
  rimLeft.material.dispose();
  rimRight.geometry.dispose();
  rimRight.material.dispose();

  return target;
}

function buildTerrainLayer(segments, track) {
  const group = new THREE.Group();

  // 1. Sculpted topographic surface
  const geo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, segments, segments);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cLow = new THREE.Color(0x050705);
  const cMid = new THREE.Color(0x0a100b);
  const cHigh = new THREE.Color(0x162417);
  const cPeak = new THREE.Color(0x23381e);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = sampleElevation(x, z);
    pos.setY(i, y);

    const h = Math.max(0, Math.min(1, y / 1.65));
    if (h < 0.35) {
      tmp.copy(cLow).lerp(cMid, h / 0.35);
    } else if (h < 0.72) {
      tmp.copy(cMid).lerp(cHigh, (h - 0.35) / 0.37);
    } else {
      tmp.copy(cHigh).lerp(cPeak, (h - 0.72) / 0.28);
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.28,
    envMapIntensity: 0.85,
  });
  const terrainMesh = new THREE.Mesh(geo, terrainMat);
  terrainMesh.castShadow = true;
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);
  track(geo, terrainMat);

  // 2. Subtle structural wireframe mesh overlay
  const wireMat = new THREE.MeshBasicMaterial({
    color: 0x1d2b1e,
    wireframe: true,
    transparent: true,
    opacity: 0.26,
  });
  const wireMesh = new THREE.Mesh(geo, wireMat);
  wireMesh.position.y = 0.004;
  group.add(wireMesh);
  track(null, wireMat);

  // 3. Topographic contour isolines computed from exact heightfield
  const contourPositions = [];
  const majorPositions = [];
  const gridN = 64;
  const step = TERRAIN_SIZE / gridN;
  const half = TERRAIN_SIZE / 2;
  const heights = [];
  for (let r = 0; r <= gridN; r++) {
    const row = [];
    const z = -half + r * step;
    for (let c = 0; c <= gridN; c++) {
      row.push(sampleElevation(-half + c * step, z));
    }
    heights.push(row);
  }

  const levels = [0.16, 0.3, 0.44, 0.58, 0.72, 0.86, 1.0, 1.15, 1.3, 1.46];
  levels.forEach((lvl, idx) => {
    const targetArr = idx % 3 === 1 ? majorPositions : contourPositions;
    for (let r = 0; r < gridN; r++) {
      const z0 = -half + r * step;
      const z1 = z0 + step;
      for (let c = 0; c < gridN; c++) {
        const x0 = -half + c * step;
        const x1 = x0 + step;
        const v00 = heights[r][c];
        const v10 = heights[r][c + 1];
        const v11 = heights[r + 1][c + 1];
        const v01 = heights[r + 1][c];

        const pts = [];
        const interp = (a, b, ax, az, bx, bz) => {
          if ((a < lvl && b >= lvl) || (b < lvl && a >= lvl)) {
            const t = (lvl - a) / (b - a);
            pts.push(ax + (bx - ax) * t, lvl + 0.014, az + (bz - az) * t);
          }
        };
        interp(v00, v10, x0, z0, x1, z0);
        interp(v10, v11, x1, z0, x1, z1);
        interp(v11, v01, x1, z1, x0, z1);
        interp(v01, v00, x0, z1, x0, z0);

        if (pts.length === 6) {
          targetArr.push(...pts);
        } else if (pts.length === 12) {
          targetArr.push(pts[0], pts[1], pts[2], pts[3], pts[4], pts[5]);
          targetArr.push(pts[6], pts[7], pts[8], pts[9], pts[10], pts[11]);
        }
      }
    }
  });

  const minorGeo = new THREE.BufferGeometry();
  minorGeo.setAttribute('position', new THREE.Float32BufferAttribute(contourPositions, 3));
  const minorMat = new THREE.LineBasicMaterial({
    color: 0x628f22,
    transparent: true,
    opacity: 0.34,
  });
  group.add(new THREE.LineSegments(minorGeo, minorMat));
  track(minorGeo, minorMat);

  const majorGeo = new THREE.BufferGeometry();
  majorGeo.setAttribute('position', new THREE.Float32BufferAttribute(majorPositions, 3));
  const majorMat = new THREE.LineBasicMaterial({
    color: 0xb6ff00,
    transparent: true,
    opacity: 0.42,
  });
  group.add(new THREE.LineSegments(majorGeo, majorMat));
  track(majorGeo, majorMat);

  // 4. Precision Dark Anodized Hardware Plinth + Skirt
  const plinthGeo = new THREE.BoxGeometry(TERRAIN_SIZE + 0.24, 0.28, TERRAIN_SIZE + 0.24);
  const plinthMat = new THREE.MeshStandardMaterial({
    color: 0x070a07,
    roughness: 0.32,
    metalness: 0.85,
    envMapIntensity: 1.1,
  });
  const plinth = new THREE.Mesh(plinthGeo, plinthMat);
  plinth.position.y = -0.15;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);
  track(plinthGeo, plinthMat);

  const plinthEdges = new THREE.EdgesGeometry(plinthGeo);
  const plinthEdgeMat = new THREE.LineBasicMaterial({
    color: 0xb6ff00,
    transparent: true,
    opacity: 0.28,
  });
  const plinthRim = new THREE.LineSegments(plinthEdges, plinthEdgeMat);
  plinthRim.position.y = -0.15;
  group.add(plinthRim);
  track(plinthEdges, plinthEdgeMat);

  return { group, minorMat, majorMat, plinthEdgeMat };
}

function generateHexCells() {
  const cells = [];
  for (let q = -5; q <= 5; q++) {
    for (let r = -5; r <= 5; r++) {
      const cx = HEX_RADIUS * SQRT3 * (q + r * 0.5);
      const cz = HEX_RADIUS * 1.5 * r;
      if (Math.hypot(cx, cz) <= 3.95) {
        cells.push({ q, r, cx, cz, cy: sampleElevation(cx, cz), key: `${q},${r}` });
      }
    }
  }
  return cells;
}

function hexVertices2D(cx, cz, radius) {
  const verts = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    verts.push([cx + radius * Math.cos(angle), cz + radius * Math.sin(angle)]);
  }
  return verts;
}

function buildHexGridLayer(cells, track) {
  const group = new THREE.Group();
  const linePositions = [];
  const plateVertices = [];
  const plateIndices = [];

  cells.forEach((cell) => {
    const ring = hexVertices2D(cell.cx, cell.cz, HEX_RADIUS * 0.96);
    const innerRing = hexVertices2D(cell.cx, cell.cz, HEX_RADIUS * 0.84);
    const centerIdx = plateVertices.length / 3;
    plateVertices.push(cell.cx, cell.cy + 0.03, cell.cz);

    for (let i = 0; i < 6; i++) {
      const [x1, z1] = ring[i];
      const [x2, z2] = ring[(i + 1) % 6];
      const y1 = sampleElevation(x1, z1) + 0.038;
      const y2 = sampleElevation(x2, z2) + 0.038;
      linePositions.push(x1, y1, z1, x2, y2, z2);

      const [ix, iz] = innerRing[i];
      plateVertices.push(ix, sampleElevation(ix, iz) + 0.03, iz);
    }

    for (let i = 0; i < 6; i++) {
      const next = (i + 1) % 6;
      plateIndices.push(centerIdx, centerIdx + 1 + i, centerIdx + 1 + next);
    }
  });

  const gridGeo = new THREE.BufferGeometry();
  gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
  const gridMat = new THREE.LineBasicMaterial({
    color: 0xb6ff00,
    transparent: true,
    opacity: 0.36,
  });
  group.add(new THREE.LineSegments(gridGeo, gridMat));
  track(gridGeo, gridMat);

  const plateGeo = new THREE.BufferGeometry();
  plateGeo.setAttribute('position', new THREE.Float32BufferAttribute(plateVertices, 3));
  plateGeo.setIndex(plateIndices);
  plateGeo.computeVertexNormals();
  const plateMat = new THREE.MeshStandardMaterial({
    color: 0x0a100b,
    roughness: 0.5,
    metalness: 0.6,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
  });
  group.add(new THREE.Mesh(plateGeo, plateMat));
  track(plateGeo, plateMat);

  return { group, gridMat, plateMat };
}

const CLAIMED_KEYS = new Set([
  '-2,3', '-1,2', '-1,1', '0,1', '0,0', '1,-1', '1,-2', '2,-2', '2,-3',
  '-2,2', '0,2', '1,0', '-1,0', '2,-1', '0,-1',
]);

const FORTIFIED_KEYS = new Set(['-1,1', '0,0', '1,-1', '2,-2']);

function buildOwnershipLayer(cells, track) {
  const group = new THREE.Group();

  const hexShape = new THREE.Shape();
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    const px = HEX_RADIUS * 0.86 * Math.cos(angle);
    const py = HEX_RADIUS * 0.86 * Math.sin(angle);
    if (i === 0) hexShape.moveTo(px, py);
    else hexShape.lineTo(px, py);
  }
  hexShape.closePath();

  const extrudeGeo = new THREE.ExtrudeGeometry(hexShape, {
    depth: 0.11,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.02,
    bevelSegments: 2,
  });
  extrudeGeo.rotateX(-Math.PI / 2);

  const edgeGeo = new THREE.EdgesGeometry(extrudeGeo);

  const coreMat = new THREE.MeshStandardMaterial({
    color: 0xb6ff00,
    emissive: 0x7acc00,
    emissiveIntensity: 0.55,
    roughness: 0.18,
    metalness: 0.35,
    transparent: true,
    opacity: 0.82,
  });

  const fortifiedMat = new THREE.MeshStandardMaterial({
    color: 0x162814,
    emissive: 0x528f00,
    emissiveIntensity: 0.5,
    roughness: 0.25,
    metalness: 0.7,
    transparent: true,
    opacity: 0.92,
  });

  const rimMat = new THREE.LineBasicMaterial({
    color: 0xd9ff66,
    transparent: true,
    opacity: 0.9,
  });

  track(extrudeGeo, coreMat);
  track(edgeGeo, fortifiedMat);
  track(null, rimMat);

  const cellEntries = [];
  cells.forEach((cell, idx) => {
    if (!CLAIMED_KEYS.has(cell.key)) return;
    const isFortified = FORTIFIED_KEYS.has(cell.key);
    const prism = new THREE.Mesh(extrudeGeo, isFortified ? fortifiedMat : coreMat);
    const baseY = cell.cy + 0.02;
    prism.position.set(cell.cx, baseY, cell.cz);
    prism.castShadow = true;
    prism.receiveShadow = true;

    const rim = new THREE.LineSegments(edgeGeo, rimMat);
    prism.add(rim);

    group.add(prism);
    cellEntries.push({ prism, baseY, phase: idx * 0.45 });
  });

  return { group, cellEntries, coreMat, fortifiedMat, rimMat };
}

function buildRouteLayer(cells, track) {
  const group = new THREE.Group();
  const byKey = new Map(cells.map((c) => [c.key, c]));

  const primaryKeys = ['-2,3', '-2,2', '-1,1', '0,1', '0,0', '1,0', '1,-1', '2,-2', '2,-3'];
  const primaryPts = primaryKeys
    .map((k) => byKey.get(k))
    .filter(Boolean)
    .map((c) => new THREE.Vector3(c.cx, c.cy + 0.19, c.cz));

  const primaryCurve = new THREE.CatmullRomCurve3(primaryPts, false, 'catmullrom', 0.45);
  const coreGeo = new THREE.TubeGeometry(primaryCurve, 120, 0.042, 10, false);
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xb6ff00,
    emissiveIntensity: 1.45,
    roughness: 0.15,
    metalness: 0.1,
  });
  const coreTube = new THREE.Mesh(coreGeo, coreMat);
  coreTube.castShadow = true;
  group.add(coreTube);
  track(coreGeo, coreMat);

  const glowGeo = new THREE.TubeGeometry(primaryCurve, 120, 0.105, 10, false);
  const glowMat = new THREE.MeshBasicMaterial({
    color: 0xb6ff00,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  group.add(new THREE.Mesh(glowGeo, glowMat));
  track(glowGeo, glowMat);

  // Secondary feeder trail
  const secondaryKeys = ['-1,2', '0,2', '0,1', '-1,0', '-2,2'];
  const secondaryPts = secondaryKeys
    .map((k) => byKey.get(k))
    .filter(Boolean)
    .map((c) => new THREE.Vector3(c.cx, c.cy + 0.17, c.cz));
  const secondaryCurve = new THREE.CatmullRomCurve3(secondaryPts, false, 'catmullrom', 0.5);
  const secGeo = new THREE.TubeGeometry(secondaryCurve, 64, 0.022, 8, false);
  const secMat = new THREE.MeshStandardMaterial({
    color: 0xb6ff00,
    emissive: 0x7cb800,
    emissiveIntensity: 0.8,
    transparent: true,
    opacity: 0.72,
  });
  group.add(new THREE.Mesh(secGeo, secMat));
  track(secGeo, secMat);

  // Travelling live runner pulse beacon along primary curve
  const runnerGroup = new THREE.Group();
  const orbGeo = new THREE.SphereGeometry(0.11, 16, 16);
  const orbMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const orb = new THREE.Mesh(orbGeo, orbMat);
  runnerGroup.add(orb);
  track(orbGeo, orbMat);

  const haloGeo = new THREE.RingGeometry(0.16, 0.25, 24);
  haloGeo.rotateX(-Math.PI / 2);
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xb6ff00,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
  });
  const halo = new THREE.Mesh(haloGeo, haloMat);
  runnerGroup.add(halo);
  track(haloGeo, haloMat);

  group.add(runnerGroup);

  return { group, primaryCurve, runnerGroup, halo, coreMat, glowMat };
}

function buildMarkersLayer(cells, track) {
  const group = new THREE.Group();
  const byKey = new Map(cells.map((c) => [c.key, c]));
  const checkpointKeys = ['-2,3', '-1,1', '0,0', '1,-1', '2,-3'];

  const stemGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.62, 8);
  const diamondGeo = new THREE.OctahedronGeometry(0.145, 0);
  const reticleGeo = new THREE.TorusGeometry(0.24, 0.012, 8, 28);
  reticleGeo.rotateX(Math.PI / 2);
  const baseRingGeo = new THREE.RingGeometry(0.11, 0.16, 24);
  baseRingGeo.rotateX(-Math.PI / 2);

  const stemMat = new THREE.MeshStandardMaterial({
    color: 0xb6ff00,
    emissive: 0x5c8f00,
    emissiveIntensity: 0.6,
    metalness: 0.8,
    roughness: 0.25,
  });
  const diamondMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xb6ff00,
    emissiveIntensity: 1.15,
    metalness: 0.25,
    roughness: 0.15,
  });
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xb6ff00,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
  });

  track(stemGeo, stemMat);
  track(diamondGeo, diamondMat);
  track(reticleGeo, ringMat);
  track(baseRingGeo, null);

  const beacons = [];
  checkpointKeys.forEach((key, idx) => {
    const cell = byKey.get(key);
    if (!cell) return;
    const beacon = new THREE.Group();
    const baseY = cell.cy + 0.15;
    beacon.position.set(cell.cx, baseY, cell.cz);

    const socket = new THREE.Mesh(baseRingGeo, ringMat);
    beacon.add(socket);

    const stem = new THREE.Mesh(stemGeo, stemMat);
    stem.position.y = 0.31;
    beacon.add(stem);

    const diamond = new THREE.Mesh(diamondGeo, diamondMat);
    diamond.position.y = 0.72;
    beacon.add(diamond);

    const reticle = new THREE.Mesh(reticleGeo, ringMat);
    reticle.position.y = 0.72;
    beacon.add(reticle);

    group.add(beacon);
    beacons.push({ beacon, diamond, reticle, baseY, stagger: idx * 0.08 });
  });

  return { group, beacons, ringMat };
}

function buildDataVizLayer(cells, track) {
  const group = new THREE.Group();

  // Outer symmetrical polar compass ring
  const outerRingGeo = new THREE.RingGeometry(4.15, 4.21, 72);
  outerRingGeo.rotateX(-Math.PI / 2);
  const outerRingMat = new THREE.MeshBasicMaterial({
    color: 0xb6ff00,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
  });
  const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
  group.add(outerRing);
  track(outerRingGeo, outerRingMat);

  // Inner dashed reticle ring + tick marks
  const innerRingGeo = new THREE.RingGeometry(2.65, 2.68, 64);
  innerRingGeo.rotateX(-Math.PI / 2);
  const innerRingMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
  });
  const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
  group.add(innerRing);
  track(innerRingGeo, innerRingMat);

  // Engineering corner brackets + radial calibration ticks
  const linePts = [];
  const half = TERRAIN_SIZE * 0.5 + 0.3;
  const brk = 0.85;
  const corners = [
    [-1, -1], [1, -1], [1, 1], [-1, 1],
  ];
  corners.forEach(([sx, sz]) => {
    const x = sx * half;
    const z = sz * half;
    linePts.push(x, 0, z, x - sx * brk, 0, z);
    linePts.push(x, 0, z, x, 0, z - sz * brk);
  });

  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const r0 = i % 3 === 0 ? 3.85 : 3.98;
    const r1 = 4.12;
    linePts.push(Math.cos(a) * r0, 0, Math.sin(a) * r0, Math.cos(a) * r1, 0, Math.sin(a) * r1);
  }

  const bracketsGeo = new THREE.BufferGeometry();
  bracketsGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePts, 3));
  const bracketsMat = new THREE.LineBasicMaterial({
    color: 0xb6ff00,
    transparent: true,
    opacity: 0,
  });
  const brackets = new THREE.LineSegments(bracketsGeo, bracketsMat);
  group.add(brackets);
  track(bracketsGeo, bracketsMat);

  // Vertical spatial alignment guide rays (kept inside rootGroup, spanning terrain -> dataViz)
  const rayPts = [];
  const byKey = new Map(cells.map((c) => [c.key, c]));
  const guideKeys = ['-2,3', '0,0', '2,-3'];
  guideKeys.forEach((key) => {
    const c = byKey.get(key);
    if (!c) return;
    rayPts.push(c.cx, 0, c.cz, c.cx, 1, c.cz);
  });
  corners.forEach(([sx, sz]) => {
    const x = sx * (TERRAIN_SIZE * 0.48);
    const z = sz * (TERRAIN_SIZE * 0.48);
    rayPts.push(x, 0, z, x, 1, z);
  });

  const rayGeo = new THREE.BufferGeometry();
  rayGeo.setAttribute('position', new THREE.Float32BufferAttribute(rayPts, 3));
  const rayMat = new THREE.LineBasicMaterial({
    color: 0xb6ff00,
    transparent: true,
    opacity: 0,
  });
  const alignmentRays = new THREE.LineSegments(rayGeo, rayMat);
  track(rayGeo, rayMat);

  return {
    group,
    outerRing,
    brackets,
    outerRingMat,
    innerRingMat,
    bracketsMat,
    alignmentRays,
    rayMat,
  };
}

/**
 * Computes normalized explosion curves across the 5 cinematic stages:
 *   0.00 - 0.15 : Assembled Hero
 *   0.15 - 0.30 : Initial Separation
 *   0.30 - 0.55 : Engineering Reveal
 *   0.55 - 0.75 : Fully Exploded View
 *   0.75 - 1.00 : Reassembly
 */
export function computeStageState(rawProgress) {
  const p = Math.max(0, Math.min(1, rawProgress));

  const initSep = smoothstep(0.15, 0.30, p);
  const engReveal = smoothstep(0.30, 0.55, p);
  const fullInspect = smoothstep(0.55, 0.75, p);
  const reassemble = smoothstep(0.75, 1.00, p);

  // Combine expansion up to 0.75, then sequentially collapse back to 0 by 1.00
  const expandCore = Math.min(1, 0.28 * initSep + 0.72 * engReveal);
  const collapseData = 1 - smoothstep(0.75, 0.88, p);
  const collapseMarkers = 1 - smoothstep(0.77, 0.92, p);
  const collapseRoutes = 1 - smoothstep(0.80, 0.95, p);
  const collapseOwnership = 1 - smoothstep(0.83, 0.98, p);
  const collapseGrid = 1 - smoothstep(0.86, 1.00, p);

  const terrainFactor = expandCore * (1 - easeInOutCubic(reassemble));
  const gridFactor = expandCore * collapseGrid;
  const ownershipFactor = expandCore * collapseOwnership;
  const routeFactor = Math.min(1, 0.34 * initSep + 0.66 * engReveal) * collapseRoutes;
  const markerFactor = Math.min(1, 0.42 * initSep + 0.58 * engReveal) * collapseMarkers;
  const dataFactor = Math.min(1, 0.25 * initSep + 0.75 * engReveal) * collapseData;

  const inspectOrbit = (fullInspect - reassemble * fullInspect) * 0.52;
  const rawGridY = -0.48 * gridFactor + 0.22 * initSep * (1 - engReveal);

  return {
    p,
    initSep,
    engReveal,
    fullInspect,
    reassemble,
    terrainY: terrainFactor === 0 ? 0 : -1.42 * terrainFactor,
    gridY: rawGridY === 0 ? 0 : rawGridY,
    ownershipY: 0.48 * ownershipFactor,
    routeY: 1.28 * routeFactor,
    markerY: 2.02 * markerFactor,
    dataY: 2.68 * dataFactor,
    dataOpacity: Math.max(0, Math.min(1, dataFactor)),
    inspectOrbit,
    explodedAmount: expandCore * (1 - easeInOutCubic(reassemble)),
  };
}

export function buildTerritoryScene(renderer, isMobile) {
  const disposables = [];
  const track = (geo, mat) => {
    if (geo) disposables.push(geo);
    if (mat) disposables.push(mat);
  };

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050705);
  scene.fog = new THREE.FogExp2(0x050705, 0.028);

  const envTarget = createStudioEnvironment(renderer);
  scene.environment = envTarget.texture;

  const camera = new THREE.PerspectiveCamera(isMobile ? 45 : 35, 1, 0.1, 100);
  camera.position.set(8.6, 6.2, 8.8);

  // Cinematic Tactical Lighting (no off-brand blue/purple/orange)
  const ambient = new THREE.AmbientLight(0x142416, 1.35);
  scene.add(ambient);

  const hemi = new THREE.HemisphereLight(0xc2d6bf, 0x050705, 0.75);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xf6fff2, 2.35);
  keyLight.position.set(7.5, 13, 8.5);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.width = isMobile ? 1024 : 2048;
  keyLight.shadow.mapSize.height = isMobile ? 1024 : 2048;
  keyLight.shadow.camera.near = 2;
  keyLight.shadow.camera.far = 32;
  const shadowBounds = 7.5;
  keyLight.shadow.camera.left = -shadowBounds;
  keyLight.shadow.camera.right = shadowBounds;
  keyLight.shadow.camera.top = shadowBounds;
  keyLight.shadow.camera.bottom = -shadowBounds;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const limeRimLeft = new THREE.DirectionalLight(0xb6ff00, 1.75);
  limeRimLeft.position.set(-9.5, 5.5, -7.5);
  scene.add(limeRimLeft);

  const limeUnderFill = new THREE.PointLight(0xb6ff00, 1.4, 18, 1.5);
  limeUnderFill.position.set(0, -1.5, 0);
  scene.add(limeUnderFill);

  // Main Root Hierarchy
  const rootGroup = new THREE.Group();
  scene.add(rootGroup);

  const segments = isMobile ? 64 : 92;
  const cells = generateHexCells();

  const terrain = buildTerrainLayer(segments, track);
  const hexGrid = buildHexGridLayer(cells, track);
  const ownership = buildOwnershipLayer(cells, track);
  const routes = buildRouteLayer(cells, track);
  const markers = buildMarkersLayer(cells, track);
  const dataViz = buildDataVizLayer(cells, track);

  rootGroup.add(terrain.group);
  rootGroup.add(hexGrid.group);
  rootGroup.add(ownership.group);
  rootGroup.add(routes.group);
  rootGroup.add(markers.group);
  rootGroup.add(dataViz.group);
  rootGroup.add(dataViz.alignmentRays);

  // Subtle floating 3D hex particles around the Territory Engine
  const moteGeo = new THREE.RingGeometry(0.05, 0.075, 6);
  const moteMat = new THREE.MeshBasicMaterial({
    color: 0xb6ff00,
    transparent: true,
    opacity: 0.34,
    side: THREE.DoubleSide,
  });
  const moteCount = isMobile ? 22 : 42;
  const motes = new THREE.InstancedMesh(moteGeo, moteMat, moteCount);
  const moteDummy = new THREE.Object3D();
  const moteSeeds = Array.from({ length: moteCount }, (_, i) => ({
    angle: (i / moteCount) * Math.PI * 2,
    radius: 5.2 + (i % 5) * 0.9,
    y: -1.2 + ((i * 0.73) % 4.6),
    speed: 0.14 + (i % 4) * 0.05,
    scale: 0.65 + (i % 3) * 0.35,
  }));
  scene.add(motes);
  track(moteGeo, moteMat);

  const runnerPos = new THREE.Vector3();
  const baseRadius = new THREE.Vector3(8.6, 6.2, 8.8).length();

  function update(progress, elapsed, { reducedMotion = false, mobile = false } = {}) {
    const s = computeStageState(progress);

    // 1. Layer vertical offsets (preserving exact X/Z alignment)
    terrain.group.position.y = s.terrainY;
    hexGrid.group.position.y = s.gridY;
    ownership.group.position.y = s.ownershipY;
    routes.group.position.y = s.routeY;
    markers.group.position.y = s.markerY;
    dataViz.group.position.y = s.dataY;

    // 2. Spatial alignment rays stretch cleanly between terrain plinth and data layer
    const raySpan = Math.max(0.001, s.dataY - s.terrainY);
    dataViz.alignmentRays.position.y = s.terrainY;
    dataViz.alignmentRays.scale.y = raySpan;
    dataViz.rayMat.opacity = s.dataOpacity * 0.28;

    // 3. Subtle material & illumination modulation across explosion stages
    hexGrid.gridMat.opacity = 0.36 + s.explodedAmount * 0.34;
    hexGrid.plateMat.opacity = s.explodedAmount * 0.38;
    terrain.plinthEdgeMat.opacity = 0.28 + s.explodedAmount * 0.35;

    ownership.coreMat.emissiveIntensity = 0.55 + s.explodedAmount * 0.55;
    ownership.rimMat.opacity = 0.85 + s.explodedAmount * 0.15;

    routes.coreMat.emissiveIntensity = 1.35 + s.explodedAmount * 0.65;
    routes.glowMat.opacity = 0.22 + s.explodedAmount * 0.2;

    dataViz.outerRingMat.opacity = s.dataOpacity * 0.48;
    dataViz.innerRingMat.opacity = s.dataOpacity * 0.24;
    dataViz.bracketsMat.opacity = s.dataOpacity * 0.72;

    limeRimLeft.intensity = 1.65 + s.explodedAmount * 1.15;
    limeUnderFill.intensity = 0.9 + s.explodedAmount * 2.1;

    // 4. Staggered beacon animation
    markers.beacons.forEach((b, idx) => {
      const floatWave = reducedMotion ? 0 : Math.sin(elapsed * 2.1 + idx * 1.1) * 0.055;
      b.beacon.position.y = b.baseY + floatWave;
      b.diamond.rotation.y = reducedMotion ? 0.5 : elapsed * 0.95 + idx;
      b.reticle.rotation.z = reducedMotion ? 0 : elapsed * 0.75 * (idx % 2 === 0 ? 1 : -1);
    });

    // 5. Continuous live GPS runner packet on trajectory
    const u = reducedMotion ? 0.62 : (elapsed * 0.09) % 1;
    routes.primaryCurve.getPointAt(u, runnerPos);
    routes.runnerGroup.position.copy(runnerPos);
    if (!reducedMotion) {
      const pulse = 1 + 0.22 * Math.sin(elapsed * 5.2);
      routes.halo.scale.set(pulse, pulse, 1);
      dataViz.outerRing.rotation.z = elapsed * 0.06;
      dataViz.brackets.rotation.y = Math.sin(elapsed * 0.25) * 0.015;
    }

    moteSeeds.forEach((m, idx) => {
      const a = m.angle + (reducedMotion ? 0 : elapsed * m.speed);
      const bob = reducedMotion ? 0 : Math.sin(elapsed * 1.1 + idx) * 0.18;
      moteDummy.position.set(Math.cos(a) * m.radius, m.y + bob, Math.sin(a) * m.radius);
      moteDummy.rotation.set(a * 0.5, a, 0);
      moteDummy.scale.setScalar(m.scale);
      moteDummy.updateMatrix();
      motes.setMatrixAt(idx, moteDummy.matrix);
    });
    motes.instanceMatrix.needsUpdate = true;

    // 6. Hero float & three-quarter inspection camera choreography
    const idleFloat = reducedMotion ? 0 : Math.sin(elapsed * 0.85) * 0.08 * (1 - s.explodedAmount * 0.6);
    rootGroup.position.y = idleFloat;

    const idleYaw = reducedMotion ? 0 : Math.sin(elapsed * 0.24) * 0.085;
    rootGroup.rotation.y = -0.32 + idleYaw + s.inspectOrbit;

    const distScale = mobile ? 1.42 : 1.04;
    const zoomOut = 1 + s.explodedAmount * 0.22;
    const camPitch = 6.2 - s.explodedAmount * 1.35;
    const camDist = baseRadius * distScale * zoomOut;
    const az = 0.78 - s.explodedAmount * 0.18;
    const shiftRight = mobile ? 0 : 1.05;
    const lookAtX = -Math.cos(az) * shiftRight;
    const lookAtZ = Math.sin(az) * shiftRight;
    const lookAtY = mobile
      ? -0.45 + s.explodedAmount * 0.12
      : 0.25 + s.explodedAmount * 0.22;

    camera.position.set(
      lookAtX + Math.sin(az) * camDist * 0.84,
      camPitch * (mobile ? 1.08 : 1.0),
      lookAtZ + Math.cos(az) * camDist * 0.84
    );
    camera.lookAt(lookAtX, lookAtY, lookAtZ);
  }

  function resize(width, height, mobile) {
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.fov = mobile ? 45 : 34;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2));
    renderer.setSize(width, height, false);
  }

  function dispose() {
    disposables.forEach((item) => {
      if (typeof item?.dispose === 'function') item.dispose();
    });
    envTarget.dispose();
  }

  return { scene, camera, rootGroup, update, resize, dispose };
}
