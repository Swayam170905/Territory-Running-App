import * as THREE from 'three';
import {
  createHeroEnvironment,
  createStudioSpriteStage,
  loadOptionalRiggedGlb,
} from '../hero3d/heroRunnerSceneBuilder.js';

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * Pure gaze, idle breathing, blink, and privacy turn-away solver.
 * Never reads or stores credentials; reacts only to boolean focus presence
 * and damped normalized viewport pointer coordinates.
 */
export function computeAthleteGazeState({
  pointerX = 0,
  pointerY = 0,
  privacyActive = false,
  elapsed = 0,
  dt = 0.016,
  reducedMotion = false,
  mobile = false,
  prev = { yaw: 0, pitch: 0, eyeYaw: 0, eyePitch: 0, dim: 1 },
} = {}) {
  let targetYaw = 0;
  let targetPitch = 0;
  let targetEyeYaw = 0;
  let targetEyePitch = 0;
  let targetDim = 1;

  if (privacyActive) {
    // Turn head & eyes gently away to the left (away from right-hand form)
    targetYaw = -0.34;
    targetPitch = 0.055;
    targetEyeYaw = -0.32;
    targetEyePitch = -0.14;
    targetDim = 0.85;
  } else if (!mobile && !reducedMotion) {
    targetYaw = clamp(pointerX * 0.21, -0.22, 0.22);
    targetPitch = clamp(-pointerY * 0.075, -0.08, 0.08);
    targetEyeYaw = clamp(pointerX * 0.2, -0.24, 0.24);
    targetEyePitch = clamp(pointerY * 0.14, -0.15, 0.15);
  }

  const damp = reducedMotion ? 1 : 1 - Math.exp(-6.2 * Math.max(0.001, dt));
  const yaw = prev.yaw + (targetYaw - prev.yaw) * damp;
  const pitch = prev.pitch + (targetPitch - prev.pitch) * damp;
  const eyeYaw = prev.eyeYaw + (targetEyeYaw - prev.eyeYaw) * damp;
  const eyePitch = prev.eyePitch + (targetEyePitch - prev.eyePitch) * damp;
  const dim = prev.dim + (targetDim - prev.dim) * damp;

  const breathLift = reducedMotion ? 0 : Math.sin(elapsed * 1.45) * 0.012;
  const breathScale = reducedMotion ? 1 : 1 + Math.sin(elapsed * 1.45) * 0.006;

  // Natural brief blink cycle every ~3.8 seconds
  const blinkCycle = elapsed % 3.8;
  const blink =
    !reducedMotion && blinkCycle > 3.64
      ? Math.sin(((blinkCycle - 3.64) / 0.16) * Math.PI)
      : 0;

  return {
    yaw,
    pitch,
    eyeYaw,
    eyePitch,
    dim,
    breathLift,
    breathScale,
    blink,
    privacyActive: Boolean(privacyActive),
  };
}

function buildMinimalFloorAccent(track) {
  const group = new THREE.Group();

  // Single faint hex border at athlete's feet
  const hexShape = new THREE.Shape();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 180) * (60 * i - 30);
    const px = 1.08 * Math.cos(a);
    const py = 1.08 * Math.sin(a);
    if (i === 0) hexShape.moveTo(px, py);
    else hexShape.lineTo(px, py);
  }
  hexShape.closePath();

  const shapeGeo = new THREE.ShapeGeometry(hexShape);
  shapeGeo.rotateX(-Math.PI / 2);
  const edgeGeo = new THREE.EdgesGeometry(shapeGeo);
  const edgeMat = new THREE.LineBasicMaterial({
    color: 0xb6ff00,
    transparent: true,
    opacity: 0.24,
  });
  const hexLine = new THREE.LineSegments(edgeGeo, edgeMat);
  hexLine.position.y = 0.012;
  group.add(hexLine);
  shapeGeo.dispose();
  track(edgeGeo, edgeMat);

  // Subtle topographic contour rings around base
  [1.45, 2.05].forEach((radius, idx) => {
    const ringGeo = new THREE.RingGeometry(radius, radius + 0.012, 64);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x3f6212,
      transparent: true,
      opacity: idx === 0 ? 0.24 : 0.14,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(ringGeo, ringMat);
    mesh.position.y = 0.008;
    group.add(mesh);
    track(ringGeo, ringMat);
  });

  return { group, edgeMat };
}

function buildSubtleAmbientMotes(isMobile, track) {
  const count = isMobile ? 10 : 20;
  const geo = new THREE.RingGeometry(0.035, 0.052, 6);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xb6ff00,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const dummy = new THREE.Object3D();
  const seeds = Array.from({ length: count }, (_, i) => ({
    x: (Math.sin(i * 12.7) * 0.5 + 0.5) * 4.4 - 2.2,
    y: 0.35 + (i % 6) * 0.48,
    z: -0.6 - (i % 4) * 0.55,
    speed: 0.28 + (i % 3) * 0.08,
    phase: i * 1.1,
  }));
  track(geo, mat);
  return { mesh, dummy, seeds };
}

export function buildAuthAthleteScene(renderer, { isMobile = false, onModelLoaded } = {}) {
  const disposables = [];
  const track = (geo, mat) => {
    if (geo) disposables.push(geo);
    if (mat) disposables.push(mat);
  };

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050705);
  scene.fog = new THREE.FogExp2(0x050705, 0.068);

  const envMap = createHeroEnvironment(renderer);
  scene.environment = envMap.texture;

  const camera = new THREE.PerspectiveCamera(isMobile ? 42 : 34, 1, 0.1, 40);

  const ambient = new THREE.AmbientLight(0x1f2d21, 1.3);
  scene.add(ambient);

  const keyLight = new THREE.DirectionalLight(0xf6fff4, 2.2);
  keyLight.position.set(2.5, 4.8, 4.2);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xb6ff00, 1.8);
  rimLight.position.set(-3.2, 3.6, -2.5);
  scene.add(rimLight);

  const floorAccent = buildMinimalFloorAccent(track);
  scene.add(floorAccent.group);

  const motes = buildSubtleAmbientMotes(isMobile, track);
  scene.add(motes.mesh);

  const athleteAnchor = new THREE.Group();
  scene.add(athleteAnchor);

  // Clean photorealistic standing sprinter studio fallback (no primitive/robot geometry).
  // Optional GLB loader hook below binds real eye/neck/head/blink targets if provided.
  const standingStage = createStudioSpriteStage(track, {
    textureUrl: '/assets/athlete-standing.jpg',
    width: 2.38,
    height: 3.45,
    centerY: 1.66,
    ellipseScale: [1.06, 1.02],
    onReady: onModelLoaded,
  });
  athleteAnchor.add(standingStage.group);

  let riggedController = null;
  let gaze = {
    yaw: 0,
    pitch: 0,
    eyeYaw: 0,
    eyePitch: 0,
    dim: 1,
    breathLift: 0,
    breathScale: 1,
    blink: 0,
    privacyActive: false,
  };

  function attachStandingGlb(url) {
    loadOptionalRiggedGlb(url, {
      onLoaded: ({ scene: glbScene, mixer, clips }) => {
        standingStage.group.visible = false;
        const idleClip = clips.find((c) => /idle|stand|breath/i.test(c.name)) || clips[0];
        if (idleClip) mixer.clipAction(idleClip).play();

        const headBone = glbScene.getObjectByName('Head') || glbScene.getObjectByName('mixamorigHead');
        const neckBone = glbScene.getObjectByName('Neck') || glbScene.getObjectByName('mixamorigNeck');
        const leftEye = glbScene.getObjectByName('LeftEye');
        const rightEye = glbScene.getObjectByName('RightEye');
        const blinkMeshes = [];
        glbScene.traverse((child) => {
          if (child.isMesh && child.morphTargetDictionary) {
            blinkMeshes.push(child);
          }
        });

        athleteAnchor.add(glbScene);
        riggedController = { mixer, headBone, neckBone, leftEye, rightEye, blinkMeshes };
      },
    });
  }

  function update(
    elapsed,
    dt,
    { pointerX = 0, pointerY = 0, privacyActive = false, reducedMotion = false, mobile = false } = {}
  ) {
    gaze = computeAthleteGazeState({
      pointerX,
      pointerY,
      privacyActive,
      elapsed,
      dt,
      reducedMotion,
      mobile,
      prev: gaze,
    });

    if (riggedController) {
      riggedController.mixer.update(reducedMotion ? 0 : dt);
      if (riggedController.neckBone) {
        riggedController.neckBone.rotation.y = gaze.yaw * 0.45;
        riggedController.neckBone.rotation.x = gaze.pitch * 0.45;
      }
      if (riggedController.headBone) {
        riggedController.headBone.rotation.y = gaze.yaw * 0.65;
        riggedController.headBone.rotation.x = gaze.pitch * 0.65;
      }
      if (riggedController.leftEye) {
        riggedController.leftEye.rotation.y = gaze.eyeYaw;
        riggedController.leftEye.rotation.x = -gaze.eyePitch;
      }
      if (riggedController.rightEye) {
        riggedController.rightEye.rotation.y = gaze.eyeYaw;
        riggedController.rightEye.rotation.x = -gaze.eyePitch;
      }
      riggedController.blinkMeshes.forEach((m) => {
        const lIdx = m.morphTargetDictionary?.eyeBlinkLeft;
        const rIdx = m.morphTargetDictionary?.eyeBlinkRight;
        if (lIdx !== undefined) m.morphTargetInfluences[lIdx] = gaze.blink;
        if (rIdx !== undefined) m.morphTargetInfluences[rIdx] = gaze.blink;
      });
    } else {
      athleteAnchor.position.y = gaze.breathLift;
      athleteAnchor.scale.set(gaze.breathScale, 1 + gaze.breathLift * 0.35, 1);
      athleteAnchor.rotation.y = gaze.yaw;
      athleteAnchor.rotation.x = gaze.pitch;
      standingStage.uniforms.uTime.value = elapsed;
      standingStage.uniforms.uDim.value = gaze.dim;
      standingStage.uniforms.uEnergy.value = privacyActive ? 0.15 : 0.6;
      standingStage.auraMat.opacity = privacyActive ? 0.36 : 0.62;
    }

    floorAccent.edgeMat.opacity = privacyActive ? 0.16 : 0.28;
    rimLight.intensity = privacyActive ? 1.25 : 1.95;

    motes.seeds.forEach((s, idx) => {
      const yOff = reducedMotion ? 0 : Math.sin(elapsed * s.speed + s.phase) * 0.14;
      motes.dummy.position.set(s.x, s.y + yOff, s.z);
      motes.dummy.rotation.z = reducedMotion ? 0 : elapsed * 0.3 + idx;
      motes.dummy.updateMatrix();
      motes.mesh.setMatrixAt(idx, motes.dummy.matrix);
    });
    motes.mesh.instanceMatrix.needsUpdate = true;

    const camX = mobile ? 0 : gaze.yaw * -0.45;
    const camY = mobile ? 1.85 : 1.78 - gaze.pitch * 0.35;
    const camDist = mobile ? 4.45 : 4.25;
    camera.position.set(camX, camY, camDist);
    camera.lookAt(0, mobile ? 1.72 : 1.68, 0);
  }

  function resize(width, height, mobile) {
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.fov = mobile ? 44 : 36;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.3 : 1.8));
    renderer.setSize(width, height, false);
  }

  function dispose() {
    standingStage.dispose();
    disposables.forEach((item) => {
      if (typeof item?.dispose === 'function') item.dispose();
    });
    envMap.dispose();
  }

  return { scene, camera, update, resize, dispose, attachStandingGlb };
}
