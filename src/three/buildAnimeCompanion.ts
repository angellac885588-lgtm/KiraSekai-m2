import * as THREE from 'three';
import type { CompanionId, CompanionMood } from '../lib/types';
import { createAnimeFaceController, type MouthShape } from './animeFaceTexture';

export type AvatarPose = 'standing' | 'sitting' | 'walking' | 'waving' | 'curious';

export interface CompanionPalette {
  hairMain: number;
  hairDark: number;
  earInner: number;
  dressPrimary: number;
  dressSecondary: number;
  accentRibbon: number;
  shoeColor: number;
  stockingColor: number;
  skinColor: number;
  outlineColor: number;
  hasCatEars: boolean;
}

const PALETTES: Record<CompanionId, CompanionPalette> = {
  // Inspired by the silver-haired cat-ear maid companion in the user's videos
  aoi: {
    hairMain: 0xb9b1aa,
    hairDark: 0x7b746f,
    earInner: 0xf4a8b8,
    dressPrimary: 0x1c1c26,
    dressSecondary: 0xf4f4f8,
    accentRibbon: 0xe6b94c,
    shoeColor: 0x181820,
    stockingColor: 0x262632,
    skinColor: 0xffebe2,
    outlineColor: 0x2a2429,
    hasCatEars: true,
  },
  haru: {
    hairMain: 0x45496a,
    hairDark: 0x2a2d46,
    earInner: 0xd9a8cc,
    dressPrimary: 0x35364a,
    dressSecondary: 0xe9e7f2,
    accentRibbon: 0xa594d6,
    shoeColor: 0x201f2d,
    stockingColor: 0x2e2d3f,
    skinColor: 0xfdece8,
    outlineColor: 0x1e1d2b,
    hasCatEars: false,
  },
  nori: {
    hairMain: 0x9b6440,
    hairDark: 0x623b24,
    earInner: 0xf4b292,
    dressPrimary: 0x4d5a47,
    dressSecondary: 0xf7f5f0,
    accentRibbon: 0xe8a87a,
    shoeColor: 0x3d2a20,
    stockingColor: 0x2a2a30,
    skinColor: 0xffe7d8,
    outlineColor: 0x2e2018,
    hasCatEars: true,
  },
};

function createToonGradient(): THREE.DataTexture {
  // Smooth 3-step anime cel ramp
  const data = new Uint8Array([150, 215, 255]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 120);
  grad.addColorStop(0, 'rgba(14, 12, 20, 0.52)');
  grad.addColorStop(0.55, 'rgba(14, 12, 20, 0.22)');
  grad.addColorStop(1, 'rgba(14, 12, 20, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function addOutline(
  mesh: THREE.Mesh,
  thickness: number,
  outlineMaterial: THREE.MeshBasicMaterial,
) {
  const outline = new THREE.Mesh(mesh.geometry, outlineMaterial);
  outline.scale.setScalar(1 + thickness);
  mesh.add(outline);
}

export interface AnimeCompanionRig {
  root: THREE.Group;
  update: (params: {
    dt: number;
    elapsed: number;
    pose: AvatarPose;
    mood: CompanionMood;
    speakingLevel: number; // 0..1 audio envelope
    pointerX: number; // -1..1
    pointerY: number; // -1..1
  }) => void;
  getBoneWorldPositions?: () => {
    head: THREE.Vector3;
    hips: THREE.Vector3;
    leftHand: THREE.Vector3;
    rightHand: THREE.Vector3;
  };
  triggerTouchReaction?: (gesture: 'pat' | 'pinch' | 'tap', side?: 'left' | 'right') => void;
  setCompanion: (id: CompanionId) => void;
  dispose: () => void;
}

export function buildAnimeCompanion(initialId: CompanionId): AnimeCompanionRig {
  const root = new THREE.Group();
  const gradientMap = createToonGradient();
  const faceCtrl = createAnimeFaceController(initialId);
  const shadowTex = createContactShadowTexture();

  let palette = PALETTES[initialId];

  const matSkin = new THREE.MeshToonMaterial({ color: palette.skinColor, gradientMap });
  const matHair = new THREE.MeshToonMaterial({ color: palette.hairMain, gradientMap });
  const matHairDark = new THREE.MeshToonMaterial({ color: palette.hairDark, gradientMap });
  const matEarInner = new THREE.MeshToonMaterial({ color: palette.earInner, gradientMap });
  const matDress = new THREE.MeshToonMaterial({ color: palette.dressPrimary, gradientMap });
  const matDressTrim = new THREE.MeshToonMaterial({
    color: palette.dressSecondary,
    gradientMap,
  });
  const matAccent = new THREE.MeshToonMaterial({ color: palette.accentRibbon, gradientMap });
  const matStocking = new THREE.MeshToonMaterial({ color: palette.stockingColor, gradientMap });
  const matShoe = new THREE.MeshToonMaterial({ color: palette.shoeColor, gradientMap });
  const matOutline = new THREE.MeshBasicMaterial({
    color: palette.outlineColor,
    side: THREE.BackSide,
  });
  const matFace = new THREE.MeshBasicMaterial({ map: faceCtrl.texture });
  const matShadow = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.88,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });

  // Soft circular ground contact shadow glued beneath feet
  const shadowMesh = new THREE.Mesh(new THREE.CircleGeometry(0.56, 48), matShadow);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.003;
  shadowMesh.renderOrder = -1;
  root.add(shadowMesh);

  // Skeleton pivots
  const bodyRoot = new THREE.Group();
  bodyRoot.position.y = 0.72;
  root.add(bodyRoot);

  // Torso & Waist
  const waistMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.18, 20), matDress);
  waistMesh.position.y = 0.08;
  addOutline(waistMesh, 0.03, matOutline);
  bodyRoot.add(waistMesh);

  const chestGroup = new THREE.Group();
  chestGroup.position.y = 0.17;
  bodyRoot.add(chestGroup);

  const torsoMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.11, 0.24, 20), matDress);
  torsoMesh.position.y = 0.12;
  torsoMesh.scale.set(1.06, 1, 0.78);
  addOutline(torsoMesh, 0.03, matOutline);
  chestGroup.add(torsoMesh);

  // Cute crisp white maid bib / apron bodice front
  const bibMesh = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.21, 0.06), matDressTrim);
  bibMesh.position.set(0, 0.13, 0.095);
  chestGroup.add(bibMesh);

  // Collar + Golden/Accent ribbon bow
  const collarMesh = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.025, 10, 22), matDressTrim);
  collarMesh.rotation.x = Math.PI / 2;
  collarMesh.position.set(0, 0.25, 0);
  chestGroup.add(collarMesh);

  const bowGroup = new THREE.Group();
  bowGroup.position.set(0, 0.2, 0.135);
  const bowCenter = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 12), matAccent);
  const bowWingGeo = new THREE.ConeGeometry(0.035, 0.075, 10);
  const bowLeft = new THREE.Mesh(bowWingGeo, matAccent);
  bowLeft.rotation.z = -Math.PI / 2;
  bowLeft.position.x = -0.04;
  const bowRight = new THREE.Mesh(bowWingGeo, matAccent);
  bowRight.rotation.z = Math.PI / 2;
  bowRight.position.x = 0.04;
  const ribbonL = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.11, 0.01), matAccent);
  ribbonL.position.set(-0.02, -0.06, 0);
  ribbonL.rotation.z = 0.18;
  const ribbonR = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.11, 0.01), matAccent);
  ribbonR.position.set(0.02, -0.06, 0);
  ribbonR.rotation.z = -0.18;
  bowGroup.add(bowCenter, bowLeft, bowRight, ribbonL, ribbonR);
  chestGroup.add(bowGroup);

  // Layered Ruffled Maid Skirt (3 concentric bell layers!)
  const skirtGroup = new THREE.Group();
  skirtGroup.position.y = 0.06;
  bodyRoot.add(skirtGroup);

  const petticoatGeo = new THREE.CylinderGeometry(0.14, 0.44, 0.34, 28, 1, true);
  const matPetticoat = matDressTrim.clone();
  matPetticoat.side = THREE.DoubleSide;
  const petticoat = new THREE.Mesh(petticoatGeo, matPetticoat);
  petticoat.position.y = -0.15;
  skirtGroup.add(petticoat);

  const outerSkirtGeo = new THREE.CylinderGeometry(0.135, 0.42, 0.31, 28, 1, false);
  const outerSkirt = new THREE.Mesh(outerSkirtGeo, matDress);
  outerSkirt.position.y = -0.13;
  addOutline(outerSkirt, 0.024, matOutline);
  skirtGroup.add(outerSkirt);

  // White lace hem ruffles
  const ruffleCount = 12;
  const ruffleGeo = new THREE.SphereGeometry(0.088, 10, 8);
  for (let i = 0; i < ruffleCount; i++) {
    const a = (i / ruffleCount) * Math.PI * 2;
    const rMesh = new THREE.Mesh(ruffleGeo, matDressTrim);
    rMesh.scale.set(1.2, 0.48, 0.8);
    rMesh.position.set(Math.sin(a) * 0.39, -0.28, Math.cos(a) * 0.39);
    rMesh.rotation.y = a;
    skirtGroup.add(rMesh);
  }

  // Apron front panel + back big bow
  const apronMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.145, 0.39, 0.28, 14, 1, true, -0.68, 1.36),
    matDressTrim,
  );
  apronMesh.position.set(0, -0.11, 0.015);
  skirtGroup.add(apronMesh);

  const backBow = new THREE.Group();
  backBow.position.set(0, 0.0, -0.18);
  const bbL = new THREE.Mesh(new THREE.SphereGeometry(0.065, 12, 10), matAccent);
  bbL.scale.set(1.4, 0.75, 0.45);
  bbL.position.x = -0.075;
  const bbR = bbL.clone();
  bbR.position.x = 0.075;
  backBow.add(bbL, bbR);
  skirtGroup.add(backBow);

  // Head & Neck
  const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.052, 0.1, 14), matSkin);
  neckMesh.position.y = 0.29;
  chestGroup.add(neckMesh);

  const headGroup = new THREE.Group();
  headGroup.position.y = 0.35;
  chestGroup.add(headGroup);

  // Sculpted slightly oval cute anime head
  const headSphere = new THREE.Mesh(new THREE.SphereGeometry(0.245, 28, 24), matSkin);
  headSphere.scale.set(1.03, 0.98, 0.96);
  headSphere.position.y = 0.19;
  addOutline(headSphere, 0.024, matOutline);
  headGroup.add(headSphere);

  // Face plate mapped cleanly to the front hemisphere of the head
  const faceGeo = new THREE.SphereGeometry(
    0.248,
    24,
    20,
    -Math.PI * 0.34 + Math.PI / 2,
    Math.PI * 0.68,
    Math.PI * 0.24,
    Math.PI * 0.56,
  );
  const faceMesh = new THREE.Mesh(faceGeo, matFace);
  faceMesh.scale.set(1.03, 0.98, 0.96);
  faceMesh.position.y = 0.19;
  headGroup.add(faceMesh);

  // Hair cap dome
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.264, 26, 20, 0, Math.PI * 2, 0, Math.PI * 0.62),
    matHair,
  );
  hairCap.scale.set(1.04, 1.01, 1.0);
  hairCap.position.set(0, 0.2, -0.01);
  addOutline(hairCap, 0.022, matOutline);
  headGroup.add(hairCap);

  // Layered bangs (angled soft cones across the forehead)
  const bangConfigs = [
    { x: -0.15, y: 0.3, z: 0.21, rx: 0.28, rz: -0.26, w: 0.055, h: 0.2 },
    { x: -0.08, y: 0.32, z: 0.235, rx: 0.2, rz: -0.12, w: 0.05, h: 0.19 },
    { x: 0.0, y: 0.325, z: 0.242, rx: 0.18, rz: 0.02, w: 0.052, h: 0.18 },
    { x: 0.08, y: 0.32, z: 0.235, rx: 0.2, rz: 0.12, w: 0.05, h: 0.19 },
    { x: 0.15, y: 0.3, z: 0.21, rx: 0.28, rz: 0.26, w: 0.055, h: 0.2 },
  ];
  bangConfigs.forEach((b) => {
    const bang = new THREE.Mesh(new THREE.ConeGeometry(b.w, b.h, 10), matHair);
    bang.position.set(b.x, b.y, b.z);
    bang.rotation.set(Math.PI + b.rx, 0, b.rz);
    addOutline(bang, 0.04, matOutline);
    headGroup.add(bang);
  });

  // Framing side hair locks (with gentle swing pivots!)
  const sideLockL = new THREE.Group();
  sideLockL.position.set(-0.22, 0.26, 0.08);
  const sllMesh = new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.38, 10), matHair);
  sllMesh.position.y = -0.17;
  sllMesh.rotation.z = Math.PI - 0.08;
  addOutline(sllMesh, 0.032, matOutline);
  sideLockL.add(sllMesh);
  headGroup.add(sideLockL);

  const sideLockR = new THREE.Group();
  sideLockR.position.set(0.22, 0.26, 0.08);
  const slrMesh = new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.38, 10), matHair);
  slrMesh.position.y = -0.17;
  slrMesh.rotation.z = Math.PI + 0.08;
  addOutline(slrMesh, 0.032, matOutline);
  sideLockR.add(slrMesh);
  headGroup.add(sideLockR);

  // Back bob hair volume
  const hairBackGroup = new THREE.Group();
  hairBackGroup.position.set(0, 0.22, -0.14);
  const backVol = new THREE.Mesh(new THREE.SphereGeometry(0.255, 22, 18), matHairDark);
  backVol.scale.set(1.06, 1.15, 0.72);
  backVol.position.y = -0.09;
  addOutline(backVol, 0.025, matOutline);
  hairBackGroup.add(backVol);
  headGroup.add(hairBackGroup);

  // Cute Maid Headband / Frill
  const headband = new THREE.Mesh(
    new THREE.TorusGeometry(0.255, 0.022, 10, 26, Math.PI * 0.92),
    matDressTrim,
  );
  headband.position.set(0, 0.24, 0.03);
  headband.rotation.z = Math.PI * 0.04;
  headGroup.add(headband);

  // Kemonomimi Cat Ears (visible for Aoi & Nori!)
  const earsGroup = new THREE.Group();
  earsGroup.visible = palette.hasCatEars;
  const earL = new THREE.Group();
  earL.position.set(-0.155, 0.4, 0.04);
  earL.rotation.z = 0.34;
  const earConeGeo = new THREE.ConeGeometry(0.072, 0.16, 12);
  const earOuterL = new THREE.Mesh(earConeGeo, matHair);
  earOuterL.scale.set(1, 1, 0.65);
  earOuterL.position.y = 0.06;
  addOutline(earOuterL, 0.04, matOutline);
  const earInnerL = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.11, 10), matEarInner);
  earInnerL.scale.set(1, 1, 0.5);
  earInnerL.position.set(0, 0.048, 0.026);
  earL.add(earOuterL, earInnerL);

  const earR = new THREE.Group();
  earR.position.set(0.155, 0.4, 0.04);
  earR.rotation.z = -0.34;
  const earOuterR = earOuterL.clone();
  const earInnerR = earInnerL.clone();
  earR.add(earOuterR, earInnerR);

  earsGroup.add(earL, earR);
  headGroup.add(earsGroup);

  // Articulated Arms
  const makeArm = (isLeft: boolean) => {
    const sign = isLeft ? -1 : 1;
    const shoulder = new THREE.Group();
    shoulder.position.set(sign * 0.19, 0.21, 0);

    const puff = new THREE.Mesh(new THREE.SphereGeometry(0.068, 14, 12), matDress);
    puff.scale.set(1.05, 0.95, 1.0);
    addOutline(puff, 0.035, matOutline);
    shoulder.add(puff);

    const upperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.034, 0.2, 12), matSkin);
    upperArm.position.y = -0.12;
    addOutline(upperArm, 0.04, matOutline);
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.y = -0.22;
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.029, 0.19, 12), matSkin);
    forearm.position.y = -0.095;
    addOutline(forearm, 0.04, matOutline);
    elbow.add(forearm);

    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.012, 8, 16), matDressTrim);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = -0.16;
    elbow.add(cuff);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 10), matSkin);
    hand.scale.set(0.95, 1.12, 0.78);
    hand.position.y = -0.205;
    addOutline(hand, 0.045, matOutline);
    elbow.add(hand);

    chestGroup.add(shoulder);
    return { shoulder, elbow, hand };
  };

  const armL = makeArm(true);
  const armR = makeArm(false);

  // Articulated Legs with thigh-high stockings & Mary Jane shoes
  const makeLeg = (isLeft: boolean) => {
    const sign = isLeft ? -1 : 1;
    const hip = new THREE.Group();
    hip.position.set(sign * 0.088, -0.02, 0);

    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.055, 0.34, 14), matSkin);
    thigh.position.y = -0.17;
    addOutline(thigh, 0.032, matOutline);
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.34;
    hip.add(knee);

    // Thigh-high stocking top rim + calf
    const stockingTop = new THREE.Mesh(
      new THREE.TorusGeometry(0.056, 0.011, 8, 16),
      matDressTrim,
    );
    stockingTop.rotation.x = Math.PI / 2;
    stockingTop.position.y = -0.02;
    knee.add(stockingTop);

    const calf = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.04, 0.32, 14), matStocking);
    calf.position.y = -0.16;
    addOutline(calf, 0.034, matOutline);
    knee.add(calf);

    const shoe = new THREE.Mesh(new THREE.SphereGeometry(0.058, 14, 12), matShoe);
    shoe.scale.set(0.95, 0.62, 1.48);
    shoe.position.set(0, -0.335, 0.032);
    addOutline(shoe, 0.035, matOutline);
    knee.add(shoe);

    bodyRoot.add(hip);
    return { hip, knee };
  };

  const legL = makeLeg(true);
  const legR = makeLeg(false);

  // Blink & twitch state
  let nextBlinkAt = 2.6;
  let blinkPhase = 0;
  let earTwitch = 0;
  let nextTwitchAt = 4.2;

  let touchTimer = 0;
  let touchGesture: 'pat' | 'pinch' | 'tap' = 'tap';
  let touchSide: 'left' | 'right' = 'right';
  const tmpHead = new THREE.Vector3();
  const tmpHips = new THREE.Vector3();
  const tmpLeftHand = new THREE.Vector3();
  const tmpRightHand = new THREE.Vector3();

  const getBoneWorldPositions = () => {
    headGroup.getWorldPosition(tmpHead);
    tmpHead.y += 0.16;
    bodyRoot.getWorldPosition(tmpHips);
    armL.hand.getWorldPosition(tmpLeftHand);
    armR.hand.getWorldPosition(tmpRightHand);
    return {
      head: tmpHead.clone(),
      hips: tmpHips.clone(),
      leftHand: tmpLeftHand.clone(),
      rightHand: tmpRightHand.clone(),
    };
  };

  const triggerTouchReaction = (gesture: 'pat' | 'pinch' | 'tap', side: 'left' | 'right' = 'right') => {
    touchGesture = gesture;
    touchSide = side;
    touchTimer = gesture === 'pat' ? 1.4 : gesture === 'pinch' ? 1.25 : 0.7;
    earTwitch = 1;
  };

  const update: AnimeCompanionRig['update'] = ({
    dt,
    elapsed,
    pose,
    mood,
    speakingLevel,
    pointerX,
    pointerY,
  }) => {
    const safeDt = Math.min(0.05, dt);

    // Natural blinking cadence
    if (elapsed > nextBlinkAt) {
      blinkPhase = 1;
      nextBlinkAt = elapsed + 2.8 + Math.random() * 2.4;
    }
    blinkPhase = Math.max(0, blinkPhase - safeDt * 6.5);
    const blinkVal = Math.sin(blinkPhase * Math.PI);

    // Ear twitch cadence
    if (elapsed > nextTwitchAt) {
      earTwitch = 1;
      nextTwitchAt = elapsed + 3.5 + Math.random() * 4.5;
    }
    earTwitch = Math.max(0, earTwitch - safeDt * 5.0);

    // Lip-sync mouth selection driven by real TTS audio envelope
    let mouth: MouthShape = 'smile';
    if (speakingLevel > 0.22) {
      mouth = Math.sin(elapsed * 22) > 0.1 ? 'talkA' : 'talkO';
    } else if (speakingLevel > 0.06) {
      mouth = 'talkO';
    } else if (mood === 'teasing') {
      mouth = 'tease';
    } else if (mood === 'thoughtful' || mood === 'shy') {
      mouth = 'pout';
    } else if (mood === 'happy') {
      mouth = 'smile';
    } else {
      mouth = 'closed';
    }

    // Touch reaction envelope (decays smoothly, strictly non-cumulative!)
    touchTimer = Math.max(0, touchTimer - safeDt);
    const touchWeight = touchTimer > 0 ? Math.min(1, touchTimer / 0.45) : 0;

    faceCtrl.update({
      blink: touchGesture === 'pat' && touchWeight > 0.1 ? Math.max(blinkVal, 0.92 * touchWeight) : blinkVal,
      mood: touchGesture === 'pinch' && touchWeight > 0.2 ? 'teasing' : mood,
      mouth: touchGesture === 'pinch' && touchWeight > 0.2 ? 'pout' : mouth,
      lookX: THREE.MathUtils.clamp(pointerX, -1, 1),
      lookY: THREE.MathUtils.clamp(pointerY, -1, 1),
    });

    // Target pose parameters
    let targetBodyY = 0.72 + Math.sin(elapsed * 2.2) * 0.012;
    let targetBodyRotX = 0;
    let targetLegLX = 0;
    let targetLegRX = 0;
    let targetKneeLX = 0;
    let targetKneeRX = 0;
    let targetArmLX = 0.08;
    let targetArmLZ = -0.22;
    let targetArmRX = 0.08;
    let targetArmRZ = 0.22;
    let targetElbowLX = -0.28;
    let targetElbowRX = -0.28;
    let targetHeadZ = Math.sin(elapsed * 0.9) * 0.04;
    let targetHeadX = 0;
    let targetShadowScale = 1.0;

    if (pose === 'sitting') {
      // Cute seated posture for park benches / ledges (matching video 2!)
      targetBodyY = 0.48 + Math.sin(elapsed * 2.0) * 0.008;
      targetBodyRotX = -0.05;
      targetLegLX = -1.35 + Math.sin(elapsed * 2.3) * 0.05;
      targetLegRX = -1.35 - Math.sin(elapsed * 2.3) * 0.05;
      targetKneeLX = 1.18 + Math.sin(elapsed * 2.3) * 0.14;
      targetKneeRX = 1.18 - Math.sin(elapsed * 2.3) * 0.14;
      targetArmLX = -0.25;
      targetArmLZ = -0.18;
      targetArmRX = -0.25;
      targetArmRZ = 0.18;
      targetElbowLX = -0.65;
      targetElbowRX = -0.65;
      targetShadowScale = 1.22;
    } else if (pose === 'walking') {
      const cycle = elapsed * 5.2;
      targetBodyY = 0.72 + Math.abs(Math.sin(cycle)) * 0.038;
      targetBodyRotX = 0.06;
      targetLegLX = Math.sin(cycle) * 0.42;
      targetLegRX = -Math.sin(cycle) * 0.42;
      targetKneeLX = Math.max(0, -Math.sin(cycle - 0.5) * 0.55);
      targetKneeRX = Math.max(0, Math.sin(cycle - 0.5) * 0.55);
      targetArmLX = -Math.sin(cycle) * 0.36;
      targetArmRX = Math.sin(cycle) * 0.36;
      targetElbowLX = -0.35;
      targetElbowRX = -0.35;
    } else if (pose === 'waving') {
      targetArmRX = -0.3;
      targetArmRZ = 2.45 + Math.sin(elapsed * 7.5) * 0.25;
      targetElbowRX = -0.45 + Math.sin(elapsed * 7.5) * 0.22;
      targetArmLX = 0.05;
      targetArmLZ = -0.2;
      targetHeadZ = -0.09;
    } else if (pose === 'curious') {
      targetBodyRotX = 0.12;
      targetHeadZ = 0.18;
      targetHeadX = -0.06;
      targetArmLX = -0.42;
      targetArmLZ = -0.32;
      targetElbowLX = -0.9;
      targetArmRX = -0.32;
      targetArmRZ = 0.38;
      targetElbowRX = -0.7;
    }

    // Add expressive talking gesture when speaking
    if (speakingLevel > 0.08 && pose !== 'waving') {
      targetArmRX -= Math.sin(elapsed * 9) * 0.18 * speakingLevel;
      targetElbowRX -= 0.25 * speakingLevel;
      targetHeadX += Math.sin(elapsed * 7) * 0.04 * speakingLevel;
    }

    // Smooth exponential damping
    const k = 7.5;
    bodyRoot.position.y = THREE.MathUtils.damp(bodyRoot.position.y, targetBodyY, k, safeDt);
    bodyRoot.rotation.x = THREE.MathUtils.damp(bodyRoot.rotation.x, targetBodyRotX, k, safeDt);
    bodyRoot.rotation.y = THREE.MathUtils.damp(
      bodyRoot.rotation.y,
      pointerX * 0.14 + Math.sin(elapsed * 0.8) * 0.03,
      5,
      safeDt,
    );

    // Subtle non-cumulative head reaction during head pat / cheek pinch
    let touchHeadZ = 0;
    let touchHeadX = 0;
    let touchHeadY = 0;
    if (touchWeight > 0.01) {
      if (touchGesture === 'pat') {
        touchHeadZ = Math.sin(elapsed * 7.5) * 0.12 * touchWeight;
        touchHeadX = 0.08 * touchWeight;
      } else if (touchGesture === 'pinch') {
        const dir = touchSide === 'left' ? -1 : 1;
        touchHeadZ = dir * 0.2 * touchWeight;
        touchHeadY = -dir * 0.18 * touchWeight;
        touchHeadX = -0.06 * touchWeight;
      }
    }

    headGroup.rotation.y = THREE.MathUtils.damp(
      headGroup.rotation.y,
      pointerX * 0.32 + touchHeadY,
      6,
      safeDt,
    );
    headGroup.rotation.x = THREE.MathUtils.damp(
      headGroup.rotation.x,
      targetHeadX + pointerY * 0.16 + touchHeadX,
      6,
      safeDt,
    );
    headGroup.rotation.z = THREE.MathUtils.damp(headGroup.rotation.z, targetHeadZ + touchHeadZ, 5, safeDt);

    legL.hip.rotation.x = THREE.MathUtils.damp(legL.hip.rotation.x, targetLegLX, k, safeDt);
    legR.hip.rotation.x = THREE.MathUtils.damp(legR.hip.rotation.x, targetLegRX, k, safeDt);
    legL.knee.rotation.x = THREE.MathUtils.damp(legL.knee.rotation.x, targetKneeLX, k, safeDt);
    legR.knee.rotation.x = THREE.MathUtils.damp(legR.knee.rotation.x, targetKneeRX, k, safeDt);

    armL.shoulder.rotation.x = THREE.MathUtils.damp(
      armL.shoulder.rotation.x,
      targetArmLX,
      k,
      safeDt,
    );
    armL.shoulder.rotation.z = THREE.MathUtils.damp(
      armL.shoulder.rotation.z,
      targetArmLZ,
      k,
      safeDt,
    );
    armL.elbow.rotation.x = THREE.MathUtils.damp(armL.elbow.rotation.x, targetElbowLX, k, safeDt);

    armR.shoulder.rotation.x = THREE.MathUtils.damp(
      armR.shoulder.rotation.x,
      targetArmRX,
      k,
      safeDt,
    );
    armR.shoulder.rotation.z = THREE.MathUtils.damp(
      armR.shoulder.rotation.z,
      targetArmRZ,
      k,
      safeDt,
    );
    armR.elbow.rotation.x = THREE.MathUtils.damp(armR.elbow.rotation.x, targetElbowRX, k, safeDt);

    // Secondary hair & skirt gentle sway
    sideLockL.rotation.z = Math.sin(elapsed * 2.1) * 0.04;
    sideLockR.rotation.z = -Math.sin(elapsed * 2.1 + 0.5) * 0.04;
    hairBackGroup.rotation.x = Math.sin(elapsed * 1.9) * 0.03 + Math.abs(targetBodyRotX) * 0.25;
    skirtGroup.rotation.z = Math.sin(elapsed * 1.5) * 0.025;

    // Ear twitch!
    const twitchAngle = Math.sin(earTwitch * Math.PI) * 0.22;
    earL.rotation.z = 0.34 + twitchAngle;
    earR.rotation.z = -0.34 - twitchAngle * 0.6;

    shadowMesh.scale.setScalar(
      THREE.MathUtils.damp(shadowMesh.scale.x, targetShadowScale, 6, safeDt),
    );
  };

  const setCompanion = (id: CompanionId) => {
    palette = PALETTES[id];
    matHair.color.setHex(palette.hairMain);
    matHairDark.color.setHex(palette.hairDark);
    matEarInner.color.setHex(palette.earInner);
    matDress.color.setHex(palette.dressPrimary);
    matDressTrim.color.setHex(palette.dressSecondary);
    matPetticoat.color.setHex(palette.dressSecondary);
    matAccent.color.setHex(palette.accentRibbon);
    matStocking.color.setHex(palette.stockingColor);
    matShoe.color.setHex(palette.shoeColor);
    matSkin.color.setHex(palette.skinColor);
    matOutline.color.setHex(palette.outlineColor);
    earsGroup.visible = palette.hasCatEars;
    faceCtrl.setCompanion(id);
  };

  const dispose = () => {
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
      }
    });
    gradientMap.dispose();
    shadowTex.dispose();
    faceCtrl.dispose();
    matSkin.dispose();
    matHair.dispose();
    matHairDark.dispose();
    matEarInner.dispose();
    matDress.dispose();
    matDressTrim.dispose();
    matPetticoat.dispose();
    matAccent.dispose();
    matStocking.dispose();
    matShoe.dispose();
    matOutline.dispose();
    matFace.dispose();
    matShadow.dispose();
  };

  return { root, update, getBoneWorldPositions, triggerTouchReaction, setCompanion, dispose };
}
