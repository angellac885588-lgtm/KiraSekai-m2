import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRM, VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import type { CompanionMood } from '../lib/types';
import type { AvatarPose } from './buildAnimeCompanion';

const ALL_VRM_BONES: Array<Parameters<NonNullable<VRM['humanoid']>['getNormalizedBoneNode']>[0]> = [
  'hips',
  'spine',
  'chest',
  'upperChest',
  'neck',
  'head',
  'leftShoulder',
  'leftUpperArm',
  'leftLowerArm',
  'leftHand',
  'rightShoulder',
  'rightUpperArm',
  'rightLowerArm',
  'rightHand',
  'leftUpperLeg',
  'leftLowerLeg',
  'leftFoot',
  'leftToes',
  'rightUpperLeg',
  'rightLowerLeg',
  'rightFoot',
  'rightToes',
  'leftThumbMetacarpal',
  'leftThumbProximal',
  'leftThumbDistal',
  'leftIndexProximal',
  'leftIndexIntermediate',
  'leftIndexDistal',
  'leftMiddleProximal',
  'leftMiddleIntermediate',
  'leftMiddleDistal',
  'leftRingProximal',
  'leftRingIntermediate',
  'leftRingDistal',
  'leftLittleProximal',
  'leftLittleIntermediate',
  'leftLittleDistal',
  'rightThumbMetacarpal',
  'rightThumbProximal',
  'rightThumbDistal',
  'rightIndexProximal',
  'rightIndexIntermediate',
  'rightIndexDistal',
  'rightMiddleProximal',
  'rightMiddleIntermediate',
  'rightMiddleDistal',
  'rightRingProximal',
  'rightRingIntermediate',
  'rightRingDistal',
  'rightLittleProximal',
  'rightLittleIntermediate',
  'rightLittleDistal',
];

export interface VRMClipEntry {
  id: string;
  clip: THREE.AnimationClip;
  fadeSec?: number;
  seamlessLoopScore?: number;
}

export interface VRMAvatarController {
  root: THREE.Group;
  vrm: VRM;
  playClip: (
    id: string,
    clip: THREE.AnimationClip,
    options: {
      isLoop: boolean;
      isIdle?: boolean;
      isTalking?: boolean;
      isPosture?: boolean;
      holdWhenFinished?: boolean;
      fadeDuration?: number;
      seamlessLoopScore?: number;
    },
  ) => void;
  stopClip: (fadeDuration?: number) => void;
  setIdleClips: (clips: VRMClipEntry[]) => void;
  setTalkingClip: (entry: VRMClipEntry | null) => void;
  setTalkingClips: (clips: VRMClipEntry[]) => void;
  getActiveClipId: () => string | null;
  getActiveClipProgress: () => { id: string | null; time: number; duration: number };
  isHighActivity: () => boolean;
  isTransitioning: () => boolean;
  getBoneWorldPositions: () => {
    head: THREE.Vector3;
    hips: THREE.Vector3;
    leftHand: THREE.Vector3 | null;
    rightHand: THREE.Vector3 | null;
  };
  triggerTouchReaction: (
    gesture: 'pat' | 'pinch' | 'tap',
    side?: 'left' | 'right',
    expression?: 'happy' | 'surprised' | 'angry',
  ) => void;
  update: (params: {
    dt: number;
    elapsed: number;
    pose: AvatarPose;
    mood: CompanionMood;
    speakingLevel: number;
    pointerX: number;
    pointerY: number;
  }) => void;
  dispose: () => void;
}

function smoothstep(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

function safeNormalizeQuat(q: THREE.Quaternion, fallback?: THREE.Quaternion): void {
  const lenSq = q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w;
  if (!Number.isFinite(lenSq) || lenSq < 1e-8) {
    if (fallback) q.copy(fallback);
    else q.identity();
    return;
  }
  const invLen = 1 / Math.sqrt(lenSq);
  q.set(q.x * invLen, q.y * invLen, q.z * invLen, q.w * invLen);
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 8, 128, 128, 122);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.56)');
    grad.addColorStop(0.38, 'rgba(0, 0, 0, 0.34)');
    grad.addColorStop(0.7, 'rgba(0, 0, 0, 0.11)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function dampBoneRot(
  bone: THREE.Object3D | null | undefined,
  x: number,
  y: number,
  z: number,
  lambda: number,
  dt: number,
) {
  if (!bone) return;
  bone.rotation.x = THREE.MathUtils.damp(bone.rotation.x, x, lambda, dt);
  bone.rotation.y = THREE.MathUtils.damp(bone.rotation.y, y, lambda, dt);
  bone.rotation.z = THREE.MathUtils.damp(bone.rotation.z, z, lambda, dt);
}

function setExpr(vrm: VRM, name: string, value: number) {
  const mgr = vrm.expressionManager;
  if (!mgr) return;
  try {
    mgr.setValue(name, THREE.MathUtils.clamp(value, 0, 1));
  } catch {
    // Expression might not exist on every VRM avatar
  }
}

export async function loadVRMAvatar(blob: Blob): Promise<VRMAvatarController> {
  const objectUrl = URL.createObjectURL(blob);

  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));

  try {
    const gltf = await loader.loadAsync(objectUrl);
    const vrm = gltf.userData.vrm as VRM | undefined;

    if (!vrm) {
      throw new Error('El archivo no contiene un modelo VRM válido.');
    }

    // Optimize geometry & align VRM 0.x models to face the camera (+Z)
    if (typeof VRMUtils.removeUnnecessaryVertices === 'function') {
      VRMUtils.removeUnnecessaryVertices(gltf.scene);
    }
    if (typeof VRMUtils.combineSkeletons === 'function') {
      VRMUtils.combineSkeletons(gltf.scene);
    }
    if (typeof VRMUtils.rotateVRM0 === 'function') {
      VRMUtils.rotateVRM0(vrm);
    }

    vrm.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.frustumCulled = false;
        if (
          !(obj.geometry instanceof THREE.PlaneGeometry) &&
          !(obj.geometry instanceof THREE.CircleGeometry)
        ) {
          obj.castShadow = true;
          obj.receiveShadow = false;
        }
      }
    });

    // Normalize avatar height to ~1.58m and ground feet flush at y = 0
    const root = new THREE.Group();
    const modelWrap = new THREE.Group();
    modelWrap.add(vrm.scene);

    vrm.scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(vrm.scene);
    const size = new THREE.Vector3();
    box.getSize(size);

    const rawHeight = size.y > 0.1 ? size.y : 1.5;
    const normScale = 1.58 / rawHeight;
    modelWrap.scale.setScalar(normScale);

    // Recompute grounded offset after scaling
    modelWrap.updateMatrixWorld(true);
    const scaledBox = new THREE.Box3().setFromObject(modelWrap);
    const center = new THREE.Vector3();
    scaledBox.getCenter(center);
    modelWrap.position.x -= center.x;
    modelWrap.position.z -= center.z;
    modelWrap.position.y -= scaledBox.min.y;

    root.add(modelWrap);

    // Soft circular contact shadow glued to the floor plane beneath the feet (scales with avatar)
    const shadowTex = createContactShadowTexture();
    const shadowGeo = new THREE.CircleGeometry(0.56, 48);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.88,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.rotation.x = -Math.PI / 2;
    shadowMesh.position.y = 0.003;
    shadowMesh.renderOrder = -1;
    root.add(shadowMesh);

    // Cache normalized humanoid bone references
    const humanoid = vrm.humanoid;
    const hips = humanoid?.getNormalizedBoneNode('hips');
    const spine = humanoid?.getNormalizedBoneNode('spine');
    const chest = humanoid?.getNormalizedBoneNode('chest');
    const neck = humanoid?.getNormalizedBoneNode('neck');
    const head = humanoid?.getNormalizedBoneNode('head');
    const leftUpperArm = humanoid?.getNormalizedBoneNode('leftUpperArm');
    const rightUpperArm = humanoid?.getNormalizedBoneNode('rightUpperArm');
    const leftLowerArm = humanoid?.getNormalizedBoneNode('leftLowerArm');
    const rightLowerArm = humanoid?.getNormalizedBoneNode('rightLowerArm');
    const leftUpperLeg = humanoid?.getNormalizedBoneNode('leftUpperLeg');
    const rightUpperLeg = humanoid?.getNormalizedBoneNode('rightUpperLeg');
    const leftLowerLeg = humanoid?.getNormalizedBoneNode('leftLowerLeg');
    const rightLowerLeg = humanoid?.getNormalizedBoneNode('rightLowerLeg');

    const baseHipsY = hips ? hips.position.y : 0;
    const baseHipsX = hips ? hips.position.x : 0;
    const baseHipsZ = hips ? hips.position.z : 0;

    // Pre-allocate tracked bone pose snapshot buffers for ZERO-CUT cubic ease-in-out transitions
    const trackedBones: THREE.Object3D[] = [];
    const seenBones = new Set<THREE.Object3D>();
    for (const name of ALL_VRM_BONES) {
      const node = humanoid?.getNormalizedBoneNode(name);
      if (node && !seenBones.has(node)) {
        seenBones.add(node);
        trackedBones.push(node);
      }
    }
    const restQuats = trackedBones.map((b) => b.quaternion.clone());
    // Relaxed natural arms-down rest pose for any bone NOT animated by a clip (prevents rigid T-pose/A-pose arms!)
    const naturalRestQuats = trackedBones.map((b) => b.quaternion.clone());
    const boneIndexByName = new Map<string, number>();
    for (let i = 0; i < trackedBones.length; i++) {
      if (trackedBones[i].name) boneIndexByName.set(trackedBones[i].name, i);
    }
    const setNaturalEuler = (node: THREE.Object3D | null | undefined, x: number, y: number, z: number) => {
      if (!node?.name) return;
      const idx = boneIndexByName.get(node.name);
      if (idx === undefined) return;
      naturalRestQuats[idx].setFromEuler(new THREE.Euler(x, y, z));
    };
    setNaturalEuler(leftUpperArm, 0.05, 0, -1.24);
    setNaturalEuler(rightUpperArm, 0.05, 0, 1.24);
    setNaturalEuler(leftLowerArm, 0, -0.06, -0.14);
    setNaturalEuler(rightLowerArm, 0, 0.06, 0.14);

    const snapshotQuats = trackedBones.map((b) => b.quaternion.clone());
    const cleanBoneQuats = trackedBones.map((b) => b.quaternion.clone());
    const hasCleanBone = new Uint8Array(trackedBones.length);
    const activeBoneTargets = new Uint8Array(trackedBones.length);
    const spineIdx = spine?.name ? (boneIndexByName.get(spine.name) ?? -1) : -1;
    const chestIdx = chest?.name ? (boneIndexByName.get(chest.name) ?? -1) : -1;
    const headIdx = head?.name ? (boneIndexByName.get(head.name) ?? -1) : -1;
    const breathQuat = new THREE.Quaternion();
    const breathEuler = new THREE.Euler();
    let activeHipsPosDriven = false;
    const snapshotHipsPos = hips ? hips.position.clone() : new THREE.Vector3();
    const cleanHipsPos = hips ? hips.position.clone() : new THREE.Vector3();
    let hasCleanHipsPos = false;
    const baseHipsVec = new THREE.Vector3(baseHipsX, baseHipsY, baseHipsZ);
    const targetHipsPos = new THREE.Vector3();
    const targetQuat = new THREE.Quaternion();
    const lookQuat = new THREE.Quaternion();
    const lookEuler = new THREE.Euler();

    const clearCleanPose = () => {
      hasCleanBone.fill(0);
      hasCleanHipsPos = false;
    };

    const restoreCleanPose = () => {
      for (let i = 0; i < trackedBones.length; i++) {
        if (hasCleanBone[i] === 1 && activeBoneTargets[i] === 1) {
          trackedBones[i].quaternion.copy(cleanBoneQuats[i]);
        }
      }
      if (hips && activeHipsPosDriven && hasCleanHipsPos) {
        hips.position.copy(cleanHipsPos);
      }
    };

    const snapshotCleanPose = () => {
      for (let i = 0; i < trackedBones.length; i++) {
        if (activeBoneTargets[i] === 1) {
          safeNormalizeQuat(trackedBones[i].quaternion, naturalRestQuats[i]);
          cleanBoneQuats[i].copy(trackedBones[i].quaternion);
          hasCleanBone[i] = 1;
        }
      }
      if (hips && activeHipsPosDriven) {
        if (!Number.isFinite(hips.position.x) || !Number.isFinite(hips.position.z)) {
          hips.position.x = baseHipsX;
          hips.position.z = baseHipsZ;
        }
        if (!Number.isFinite(hips.position.y)) {
          hips.position.y = baseHipsY;
        } else {
          hips.position.y = Math.min(baseHipsY * 1.55, Math.max(baseHipsY * 0.14, hips.position.y));
        }
        cleanHipsPos.copy(hips.position);
        hasCleanHipsPos = true;
      }
    };

    let blendActive = false;
    let blendStartMs = 0;
    let blendDuration = 0.72;

    const captureCurrentPose = () => {
      for (let i = 0; i < trackedBones.length; i++) {
        snapshotQuats[i].copy(trackedBones[i].quaternion);
        safeNormalizeQuat(snapshotQuats[i], naturalRestQuats[i]);
      }
      if (hips) {
        snapshotHipsPos.copy(hips.position);
        if (!Number.isFinite(snapshotHipsPos.x) || !Number.isFinite(snapshotHipsPos.y) || !Number.isFinite(snapshotHipsPos.z)) {
          snapshotHipsPos.copy(baseHipsVec);
        }
      }
    };

    const startPoseBlend = (duration: number) => {
      blendActive = true;
      blendStartMs = performance.now();
      blendDuration = Math.max(0.28, Math.min(1.25, duration));
    };

    // Reset bones to neutral rest orientation before procedural fallback runs after a clip ends
    const mixer = new THREE.AnimationMixer(vrm.scene);
    let activeAction: THREE.AnimationAction | null = null;
    let activeClipId: string | null = null;
    let activeClipDuration = 0;
    let activeIsLoop = true;
    let activeIsIdle = false;
    let activeIsTalking = false;
    let activeIsPosture = false;
    let activeHoldWhenFinished = false;
    let activeFadeDuration = 0.72;
    let activeLoopScore = 0.6;
    let loopWrapBlendedThisCycle = false;

    let idleClips: VRMClipEntry[] = [];
    let idleIndex = 0;
    let nextIdleSwitchAt = 0;
    let talkingClips: VRMClipEntry[] = [];
    let talkingIndex = 0;
    let nextTalkSwitchAt = 0;

    let sustainedSpeechSec = 0;
    let lastSpokeAt = -10;
    let lookAtWeight = 1;
    let currentElapsed = 0;

    const playClipInternal = (
      id: string,
      clip: THREE.AnimationClip,
      options: {
        isLoop: boolean;
        isIdle?: boolean;
        isTalking?: boolean;
        isPosture?: boolean;
        holdWhenFinished?: boolean;
        fadeDuration?: number;
        seamlessLoopScore?: number;
        forceRestart?: boolean;
      },
    ) => {
      if (!clip || clip.tracks.length === 0) {
        return;
      }
      if (
        !options.forceRestart &&
        activeAction &&
        activeClipId === id
      ) {
        return;
      }

      const defaultFade = options.isIdle ? 0.92 : options.isTalking ? 0.58 : 0.68;
      const fade = Math.max(0.32, Math.min(1.2, options.fadeDuration ?? defaultFade));

      // Snapshot the EXACT currently displayed pose before touching the mixer -> ZERO snaps/cuts!
      captureCurrentPose();

      // Mark which bones are driven by the incoming clip so un-animated limbs smoothly blend back to natural rest
      activeBoneTargets.fill(0);
      activeHipsPosDriven = false;
      const hipsNodeName = hips?.name ?? '';
      for (let i = 0; i < clip.tracks.length; i++) {
        const trackName = clip.tracks[i].name;
        const dotIdx = trackName.lastIndexOf('.');
        if (dotIdx === -1) continue;
        const boneName = trackName.slice(0, dotIdx);
        const prop = trackName.slice(dotIdx + 1);
        if (prop === 'quaternion') {
          const bIdx = boneIndexByName.get(boneName);
          if (bIdx !== undefined) activeBoneTargets[bIdx] = 1;
        } else if (prop === 'position' && hipsNodeName && boneName === hipsNodeName) {
          activeHipsPosDriven = true;
        }
      }

      // Cleanly clear previous mixer actions after capturing pose snapshot
      mixer.stopAllAction();

      // Restore un-animated bones to relaxed natural rest pose so switching from arm/leg clips leaves no residue
      for (let i = 0; i < trackedBones.length; i++) {
        trackedBones[i].quaternion.copy(naturalRestQuats[i]);
        trackedBones[i].scale.set(1, 1, 1);
      }
      if (hips) {
        hips.position.copy(baseHipsVec);
      }

      // Play the FULL authentic clip (including 180°/360° turns!)
      const nextAction = mixer.clipAction(clip);
      nextAction.enabled = true;
      nextAction.paused = false;
      nextAction.setEffectiveTimeScale(1);
      nextAction.setEffectiveWeight(1);
      if (options.isLoop) {
        nextAction.setLoop(THREE.LoopRepeat, Infinity);
        nextAction.clampWhenFinished = false;
      } else {
        nextAction.setLoop(THREE.LoopOnce, 1);
        nextAction.clampWhenFinished = true;
      }
      nextAction.reset();
      nextAction.play();

      // Evaluate frame 0 immediately so target pose is valid on the very first blend frame
      clearCleanPose();
      mixer.update(0);
      snapshotCleanPose();

      activeAction = nextAction;
      activeClipId = id;
      activeClipDuration = Math.max(0.15, clip.duration || 0.15);
      activeIsLoop = options.isLoop;
      activeIsIdle = Boolean(options.isIdle);
      activeIsTalking = Boolean(options.isTalking);
      activeIsPosture = Boolean(options.isPosture);
      activeHoldWhenFinished = Boolean(options.holdWhenFinished);
      activeFadeDuration = fade;
      activeLoopScore = options.seamlessLoopScore ?? 0.6;
      loopWrapBlendedThisCycle = false;

      // Immediately apply snapshot for frame 0 to guarantee mathematical continuity
      for (let i = 0; i < trackedBones.length; i++) {
        trackedBones[i].quaternion.copy(snapshotQuats[i]);
      }
      if (hips) {
        hips.position.copy(snapshotHipsPos);
      }
      startPoseBlend(fade);
    };

    const startNextIdle = (elapsed: number, fadeDuration = 0.95) => {
      if (idleClips.length === 0) return false;
      let nextIdx = idleIndex % idleClips.length;
      if (idleClips.length > 1 && idleClips[nextIdx].id === activeClipId) {
        nextIdx = (nextIdx + 1) % idleClips.length;
      }
      const picked = idleClips[nextIdx];
      idleIndex = (nextIdx + 1) % idleClips.length;
      playClipInternal(picked.id, picked.clip, {
        isLoop: true,
        isIdle: true,
        fadeDuration: picked.fadeSec ?? fadeDuration,
        seamlessLoopScore: picked.seamlessLoopScore,
        forceRestart: true,
      });
      // Switch gently between idle poses every 14–22s (longer if clip is long)
      const hold = Math.max(14, Math.min(26, picked.clip.duration * 2.2));
      nextIdleSwitchAt = elapsed + hold + Math.random() * 6;
      return true;
    };

    const startNextTalking = (elapsed: number, fadeDuration = 0.58) => {
      if (talkingClips.length === 0) return false;
      let nextIdx = talkingIndex % talkingClips.length;
      if (talkingClips.length > 1 && talkingClips[nextIdx].id === activeClipId) {
        nextIdx = (nextIdx + 1) % talkingClips.length;
      }
      const picked = talkingClips[nextIdx];
      talkingIndex = (nextIdx + 1) % talkingClips.length;
      playClipInternal(picked.id, picked.clip, {
        isLoop: true,
        isTalking: true,
        fadeDuration: picked.fadeSec ?? fadeDuration,
        seamlessLoopScore: picked.seamlessLoopScore,
        forceRestart: true,
      });
      nextTalkSwitchAt = elapsed + Math.max(6.5, picked.clip.duration * 1.4) + Math.random() * 3.5;
      return true;
    };

    const stopClip: VRMAvatarController['stopClip'] = (fadeDuration = 0.85) => {
      if (!activeAction) return;
      captureCurrentPose();
      mixer.stopAllAction();
      activeAction = null;
      activeClipId = null;
      activeIsIdle = false;
      activeIsTalking = false;
      activeIsPosture = false;
      activeHoldWhenFinished = false;
      activeBoneTargets.fill(0);
      activeHipsPosDriven = false;
      clearCleanPose();
      startPoseBlend(fadeDuration);
    };

    const playClip: VRMAvatarController['playClip'] = (id, clip, options) => {
      playClipInternal(id, clip, {
        isLoop: options.isLoop,
        isIdle: options.isIdle,
        isTalking: options.isTalking,
        isPosture: options.isPosture,
        holdWhenFinished: options.holdWhenFinished,
        fadeDuration: options.fadeDuration,
        seamlessLoopScore: options.seamlessLoopScore,
        forceRestart: true,
      });
    };

    const setIdleClips: VRMAvatarController['setIdleClips'] = (clips) => {
      idleClips = clips;
      if (clips.length === 0 && activeIsIdle) {
        stopClip(0.85);
      } else if (clips.length > 0 && !activeAction) {
        idleIndex = 0;
        startNextIdle(currentElapsed, 0.9);
      }
    };

    const setTalkingClips: VRMAvatarController['setTalkingClips'] = (clips) => {
      talkingClips = clips;
      if (clips.length === 0 && activeIsTalking) {
        if (!startNextIdle(currentElapsed, 0.78)) {
          stopClip(0.75);
        }
      }
    };

    const setTalkingClip: VRMAvatarController['setTalkingClip'] = (entry) => {
      setTalkingClips(entry ? [entry] : []);
    };

    const getActiveClipId = () => activeClipId;
    const getActiveClipProgress = () => ({
      id: activeClipId,
      time: activeAction ? activeAction.time : 0,
      duration: activeClipDuration,
    });
    const isTransitioning = () => blendActive;
    const isHighActivity = () =>
      blendActive ||
      (activeAction !== null && !activeIsIdle && !(activeHoldWhenFinished && activeAction.time >= activeClipDuration - 0.02));

    let nextBlinkAt = 2.4;
    let blinkPhase = 0;
    let touchTimer = 0;
    let touchGesture: 'pat' | 'pinch' | 'tap' = 'tap';
    let touchSide: 'left' | 'right' = 'right';
    let touchExpression: 'happy' | 'surprised' | 'angry' | null = null;
    const leftHandNode = humanoid?.getNormalizedBoneNode('leftHand');
    const rightHandNode = humanoid?.getNormalizedBoneNode('rightHand');
    const tmpWorldHead = new THREE.Vector3();
    const tmpWorldHips = new THREE.Vector3();
    const tmpWorldLH = new THREE.Vector3();
    const tmpWorldRH = new THREE.Vector3();
    const exprWeights = {
      happy: 0,
      relaxed: 0,
      surprised: 0,
      sad: 0,
      angry: 0,
    };

    const getBoneWorldPositions: VRMAvatarController['getBoneWorldPositions'] = () => {
      if (head) {
        head.getWorldPosition(tmpWorldHead);
        tmpWorldHead.y += 0.08;
      } else {
        root.getWorldPosition(tmpWorldHead);
        tmpWorldHead.y += 1.32;
      }
      if (hips) {
        hips.getWorldPosition(tmpWorldHips);
      } else {
        root.getWorldPosition(tmpWorldHips);
        tmpWorldHips.y += 0.78;
      }
      return {
        head: tmpWorldHead.clone(),
        hips: tmpWorldHips.clone(),
        leftHand: leftHandNode ? leftHandNode.getWorldPosition(tmpWorldLH).clone() : null,
        rightHand: rightHandNode ? rightHandNode.getWorldPosition(tmpWorldRH).clone() : null,
      };
    };

    const triggerTouchReaction: VRMAvatarController['triggerTouchReaction'] = (
      gesture,
      side = 'right',
      expression,
    ) => {
      touchGesture = gesture;
      touchSide = side;
      touchExpression = expression ?? null;
      touchTimer = gesture === 'pat' ? 1.65 : gesture === 'pinch' ? 1.55 : 1.1;
    };

    const update: VRMAvatarController['update'] = ({
      dt,
      elapsed,
      pose,
      mood,
      speakingLevel,
      pointerX,
      pointerY,
    }) => {
      // Keep SpringBone physics strictly bounded (<=50ms) while letting mixer follow real time (<=250ms)
      const safeDt = Math.min(0.05, Math.max(0, dt));
      const mixerDt = Math.min(0.25, Math.max(0, dt));
      currentElapsed = elapsed;

      // Sustained speech detection avoids flickering between idle and talking clips
      if (speakingLevel > 0.065) {
        sustainedSpeechSec = Math.min(1, sustainedSpeechSec + mixerDt);
        lastSpokeAt = elapsed;
        if (sustainedSpeechSec >= 0.14 && activeIsIdle && !activeIsPosture && talkingClips.length > 0) {
          startNextTalking(elapsed, 0.58);
        }
      } else {
        sustainedSpeechSec = Math.max(0, sustainedSpeechSec - mixerDt * 2.5);
      }

      const isRecentlySpeaking = elapsed - lastSpokeAt < 0.9;

      // Rotate smoothly through multiple talking clips during long replies
      if (activeIsTalking) {
        if (!isRecentlySpeaking) {
          if (!startNextIdle(elapsed, 0.85)) {
            stopClip(0.8);
          }
        } else if (talkingClips.length > 1 && elapsed > nextTalkSwitchAt) {
          startNextTalking(elapsed, 0.72);
        }
      }

      // Gently rotate between multiple idle clips so she feels continuously alive
      if (activeIsIdle && idleClips.length > 1 && elapsed > nextIdleSwitchAt) {
        startNextIdle(elapsed, 1.05);
      }

      // Monitor one-shot clips and ease seamlessly into talking (if speaking) or idle BEFORE ending
      // Posture clips with holdWhenFinished (like sit-down transitions) stay comfortably held!
      if (activeAction && !activeIsLoop && !activeHoldWhenFinished) {
        const exitLead = Math.min(
          Math.max(0.45, activeFadeDuration * 0.78),
          Math.max(0.26, activeClipDuration * 0.25),
        );
        const remaining = activeClipDuration - activeAction.time;
        if (remaining <= exitLead) {
          if (isRecentlySpeaking && startNextTalking(elapsed, exitLead + 0.18)) {
            // transitioned smoothly straight into talking
          } else if (!startNextIdle(elapsed, Math.max(0.7, exitLead + 0.22))) {
            stopClip(Math.max(0.75, exitLead + 0.2));
          }
        }
      }

      const usingMixer = activeAction !== null;

      if (usingMixer && activeAction) {
        // Pre-blend BEFORE imperfect loop wrap-arounds so the last frame never pops to frame 0
        const curTime = activeAction.time;
        const nearEnd =
          activeIsLoop &&
          activeClipDuration > 0.8 &&
          activeLoopScore < 0.94 &&
          curTime >= activeClipDuration - Math.max(0.28, mixerDt + 0.14);
        if (curTime < activeClipDuration * 0.5) {
          loopWrapBlendedThisCycle = false;
        }
        // Restore pure mixer pose BEFORE advancing so additive overlays (breathing/look-at)
        // and pose blends can NEVER accumulate on held/clamped clips (e.g. sitting!)
        restoreCleanPose();

        if (nearEnd && !loopWrapBlendedThisCycle && !blendActive) {
          captureCurrentPose();
          activeAction.time = 0;
          mixer.update(0);
          snapshotCleanPose();
          loopWrapBlendedThisCycle = true;
          startPoseBlend(0.62);
        } else {
          mixer.update(mixerDt);
        }

        // Normalize every animated bone quaternion, guard NaN/scale deformations, and store clean pose
        snapshotCleanPose();
        for (let i = 0; i < trackedBones.length; i++) {
          trackedBones[i].scale.set(1, 1, 1);
        }
        if (hips && !activeHipsPosDriven) {
          if (!Number.isFinite(hips.position.x) || !Number.isFinite(hips.position.z)) {
            hips.position.x = baseHipsX;
            hips.position.z = baseHipsZ;
          }
          if (!Number.isFinite(hips.position.y)) {
            hips.position.y = baseHipsY;
          } else {
            hips.position.y = Math.min(baseHipsY * 1.55, Math.max(baseHipsY * 0.14, hips.position.y));
          }
        }

        // Subtle alive breathing computed strictly relative to cleanBoneQuats (zero cumulative twisting!)
        if (activeHoldWhenFinished || activeIsPosture) {
          const breathScale =
            activeHoldWhenFinished && activeAction.time >= activeClipDuration - 0.1 ? 1.0 : 0.5;
          if (spine && spineIdx >= 0 && activeBoneTargets[spineIdx] === 1 && hasCleanBone[spineIdx] === 1) {
            breathEuler.set(
              Math.sin(elapsed * 2.0) * 0.016 * breathScale,
              0,
              Math.sin(elapsed * 0.9) * 0.008 * breathScale,
            );
            breathQuat.setFromEuler(breathEuler);
            spine.quaternion.copy(cleanBoneQuats[spineIdx]).multiply(breathQuat);
            safeNormalizeQuat(spine.quaternion, naturalRestQuats[spineIdx]);
          }
          if (chest && chestIdx >= 0 && activeBoneTargets[chestIdx] === 1 && hasCleanBone[chestIdx] === 1) {
            breathEuler.set(Math.sin(elapsed * 2.0 - 0.35) * 0.012 * breathScale, 0, 0);
            breathQuat.setFromEuler(breathEuler);
            chest.quaternion.copy(cleanBoneQuats[chestIdx]).multiply(breathQuat);
            safeNormalizeQuat(chest.quaternion, naturalRestQuats[chestIdx]);
          }
        }

        // Decay touch reaction envelope smoothly (strictly non-cumulative!)
        touchTimer = Math.max(0, touchTimer - safeDt);
        const touchWeight = touchTimer > 0 ? Math.min(1, touchTimer / 0.45) : 0;

        // Smoothly layer subtle clamped head look-at + touch tilt/recoil strictly relative to cleanBoneQuats
        // (prevents head spinning 360° on clamped/static sit clips!)
        const wantLookAt =
          touchWeight > 0.05
            ? 0.85
            : activeIsIdle
              ? 0.34
              : activeIsPosture
                ? 0.2
                : activeIsTalking
                  ? 0.16
                  : 0;
        lookAtWeight = THREE.MathUtils.damp(lookAtWeight, wantLookAt, 5.2, safeDt);
        if (head && headIdx >= 0 && activeBoneTargets[headIdx] === 1 && hasCleanBone[headIdx] === 1 && lookAtWeight > 0.01) {
          const maxYaw = activeIsPosture ? 0.14 : 0.18;
          const maxPitch = activeIsPosture ? 0.06 : 0.08;
          let pitch = THREE.MathUtils.clamp(pointerY * maxPitch, -maxPitch, maxPitch);
          let yaw = THREE.MathUtils.clamp(pointerX * maxYaw, -maxYaw, maxYaw);
          let roll = 0;
          if (touchWeight > 0.01) {
            if (touchGesture === 'pat') {
              pitch += 0.08 * touchWeight;
              roll += Math.sin(elapsed * 7.2) * 0.11 * touchWeight;
            } else if (touchGesture === 'pinch') {
              const dir = touchSide === 'left' ? -1 : 1;
              yaw -= dir * 0.2 * touchWeight;
              roll += dir * 0.16 * touchWeight;
              pitch -= 0.05 * touchWeight;
            }
          }
          lookEuler.set(pitch, yaw, roll);
          lookQuat.setFromEuler(lookEuler);
          targetQuat.copy(cleanBoneQuats[headIdx]).multiply(lookQuat);
          head.quaternion.slerpQuaternions(cleanBoneQuats[headIdx], targetQuat, lookAtWeight);
          safeNormalizeQuat(head.quaternion, naturalRestQuats[headIdx]);
        }

        // Keep ground contact shadow softly sized for standing vs sitting mixer poses
        const mixerShadowScale = pose === 'sitting' ? 1.18 : 1.0;
        shadowMesh.scale.setScalar(
          THREE.MathUtils.damp(shadowMesh.scale.x, mixerShadowScale, 6, safeDt),
        );
      } else {
        // Fallback procedural breathing & pose rig (runs smoothly when no custom clip is active)
        touchTimer = Math.max(0, touchTimer - safeDt);
        const touchWeight = touchTimer > 0 ? Math.min(1, touchTimer / 0.45) : 0;
        let hipsY = baseHipsY;
        let spineX = Math.sin(elapsed * 2.1) * 0.02;
        let chestX = Math.sin(elapsed * 2.1 - 0.3) * 0.015;
        let headX = pointerY * 0.14;
        let headY = pointerX * 0.32;
        let headZ = Math.sin(elapsed * 0.85) * 0.04;
        if (touchWeight > 0.01) {
          if (touchGesture === 'pat') {
            headX += 0.1 * touchWeight;
            headZ += Math.sin(elapsed * 7.2) * 0.14 * touchWeight;
          } else if (touchGesture === 'pinch') {
            const dir = touchSide === 'left' ? -1 : 1;
            headY -= dir * 0.22 * touchWeight;
            headZ += dir * 0.18 * touchWeight;
            headX -= 0.06 * touchWeight;
          }
        }

        let lUAX = 0.06;
        let lUAZ = -1.24;
        let rUAX = 0.06;
        let rUAZ = 1.24;
        let lLAZ = -0.12;
        let rLAZ = 0.12;
        let lLAY = 0;
        let rLAY = 0;

        let lULX = 0;
        let rULX = 0;
        let lLLX = 0;
        let rLLX = 0;
        let shadowScale = 1.0;

        if (pose === 'sitting') {
          hipsY = baseHipsY - 0.28;
          spineX = -0.04;
          lULX = -1.35 + Math.sin(elapsed * 2.2) * 0.04;
          rULX = -1.35 - Math.sin(elapsed * 2.2) * 0.04;
          lLLX = 1.22 + Math.sin(elapsed * 2.2) * 0.1;
          rLLX = 1.22 - Math.sin(elapsed * 2.2) * 0.1;
          lUAX = -0.35;
          rUAX = -0.35;
          lUAZ = -1.1;
          rUAZ = 1.1;
          lLAZ = -0.45;
          rLAZ = 0.45;
          shadowScale = 1.22;
        } else if (pose === 'walking') {
          const cycle = elapsed * 5.0;
          hipsY = baseHipsY + Math.abs(Math.sin(cycle)) * 0.03;
          spineX = 0.05;
          lULX = Math.sin(cycle) * 0.38;
          rULX = -Math.sin(cycle) * 0.38;
          lLLX = Math.max(0, -Math.sin(cycle - 0.5) * 0.48);
          rLLX = Math.max(0, Math.sin(cycle - 0.5) * 0.48);
          lUAX = -Math.sin(cycle) * 0.32;
          rUAX = Math.sin(cycle) * 0.32;
        } else if (pose === 'waving') {
          rUAX = -0.15;
          rUAZ = -0.42 + Math.sin(elapsed * 7.2) * 0.14;
          rLAZ = -0.95 + Math.sin(elapsed * 7.2) * 0.32;
          rLAY = 0.3;
          headZ = -0.08;
        } else if (pose === 'curious') {
          spineX = 0.1;
          headZ = 0.16;
          lUAX = -0.3;
          rUAX = -0.3;
          lUAZ = -0.95;
          rUAZ = 0.95;
          lLAY = -0.3;
          rLAY = 0.3;
        }

        if (speakingLevel > 0.08 && pose !== 'waving') {
          rUAX -= Math.sin(elapsed * 8.5) * 0.12 * speakingLevel;
          headX += Math.sin(elapsed * 6.5) * 0.04 * speakingLevel;
        }

        // During a blend back from a clip to procedural, write target pose smoothly
        const k = blendActive ? 14 : 7;
        if (hips) {
          hips.position.x = THREE.MathUtils.damp(hips.position.x, baseHipsX, k, safeDt);
          hips.position.y = THREE.MathUtils.damp(hips.position.y, hipsY, k, safeDt);
          hips.position.z = THREE.MathUtils.damp(hips.position.z, baseHipsZ, k, safeDt);
        }
        dampBoneRot(spine, spineX, pointerX * 0.08, 0, k, safeDt);
        dampBoneRot(chest, chestX, pointerX * 0.08, 0, k, safeDt);
        dampBoneRot(neck, headX * 0.35, headY * 0.35, headZ * 0.35, k, safeDt);
        dampBoneRot(head, headX * 0.65, headY * 0.65, headZ * 0.65, k, safeDt);

        dampBoneRot(leftUpperArm, lUAX, 0, lUAZ, k, safeDt);
        dampBoneRot(rightUpperArm, rUAX, 0, rUAZ, k, safeDt);
        dampBoneRot(leftLowerArm, 0, lLAY, lLAZ, k, safeDt);
        dampBoneRot(rightLowerArm, 0, rLAY, rLAZ, k, safeDt);

        dampBoneRot(leftUpperLeg, lULX, 0, 0, k, safeDt);
        dampBoneRot(rightUpperLeg, rULX, 0, 0, k, safeDt);
        dampBoneRot(leftLowerLeg, lLLX, 0, 0, k, safeDt);
        dampBoneRot(rightLowerLeg, rLLX, 0, 0, k, safeDt);

        shadowMesh.scale.setScalar(
          THREE.MathUtils.damp(shadowMesh.scale.x, shadowScale, 6, safeDt),
        );
      }

      // Apply smooth wall-clock cubic ease-in-out pose snapshot transition across every humanoid bone
      // Uses strict shortest-path normalized slerp so 180° turns & blends never invert or deform joints
      if (blendActive) {
        const blendElapsedSec = Math.max(0, (performance.now() - blendStartMs) / 1000);
        const alpha = smoothstep(blendElapsedSec / blendDuration);
        for (let i = 0; i < trackedBones.length; i++) {
          const bone = trackedBones[i];
          if (usingMixer && activeBoneTargets[i] === 0) {
            targetQuat.copy(naturalRestQuats[i]);
          } else {
            targetQuat.copy(bone.quaternion);
          }
          safeNormalizeQuat(targetQuat, naturalRestQuats[i]);
          if (snapshotQuats[i].dot(targetQuat) < 0) {
            targetQuat.set(-targetQuat.x, -targetQuat.y, -targetQuat.z, -targetQuat.w);
          }
          bone.quaternion.slerpQuaternions(snapshotQuats[i], targetQuat, alpha);
          safeNormalizeQuat(bone.quaternion, naturalRestQuats[i]);
        }
        if (hips) {
          if (usingMixer && !activeHipsPosDriven) {
            hips.position.lerpVectors(snapshotHipsPos, baseHipsVec, alpha);
          } else {
            targetHipsPos.copy(hips.position);
            hips.position.lerpVectors(snapshotHipsPos, targetHipsPos, alpha);
          }
        }
        if (blendElapsedSec >= blendDuration) {
          blendActive = false;
        }
      }

      // Live blinking, smoothly damped facial mood expressions, and real-time voice lip-sync
      if (elapsed > nextBlinkAt) {
        blinkPhase = 1;
        nextBlinkAt = elapsed + 2.8 + Math.random() * 2.4;
      }
      blinkPhase = Math.max(0, blinkPhase - safeDt * 6.5);
      const blinkVal = Math.sin(blinkPhase * Math.PI);

      const activeTouchW = touchTimer > 0 ? Math.min(1, touchTimer / 0.45) : 0;
      const isPatting = touchGesture === 'pat' && activeTouchW > 0.05;
      const isPinching = touchGesture === 'pinch' && activeTouchW > 0.05;
      const forceHappy = activeTouchW > 0.05 && touchExpression === 'happy';
      const forceSurprised = activeTouchW > 0.05 && touchExpression === 'surprised';
      const forceAngry = activeTouchW > 0.05 && touchExpression === 'angry';

      exprWeights.happy = THREE.MathUtils.damp(
        exprWeights.happy,
        forceHappy
          ? 0.96
          : isPatting
            ? Math.max(0.88, mood === 'happy' ? 0.92 : 0.82)
            : mood === 'happy'
              ? 0.72
              : 0,
        6.8,
        safeDt,
      );
      exprWeights.relaxed = THREE.MathUtils.damp(
        exprWeights.relaxed,
        forceAngry || forceSurprised ? 0 : isPatting ? 0.35 : mood === 'neutral' || mood === 'shy' ? 0.45 : 0,
        5.5,
        safeDt,
      );
      exprWeights.surprised = THREE.MathUtils.damp(
        exprWeights.surprised,
        forceSurprised ? 0.94 : isPinching && !forceAngry ? 0.55 : mood === 'curious' ? 0.55 : 0,
        7.0,
        safeDt,
      );
      exprWeights.sad = THREE.MathUtils.damp(exprWeights.sad, mood === 'thoughtful' ? 0.42 : 0, 5.5, safeDt);
      exprWeights.angry = THREE.MathUtils.damp(
        exprWeights.angry,
        forceAngry ? 0.86 : isPinching && !forceSurprised ? 0.42 : mood === 'teasing' ? 0.28 : 0,
        7.0,
        safeDt,
      );

      if (isPinching && !forceSurprised) {
        setExpr(vrm, 'blink', blinkVal * 0.2);
        setExpr(vrm, touchSide === 'left' ? 'blinkLeft' : 'blinkRight', Math.max(0, 0.88 * activeTouchW));
        setExpr(vrm, touchSide === 'left' ? 'blinkRight' : 'blinkLeft', 0);
      } else {
        setExpr(vrm, 'blinkLeft', 0);
        setExpr(vrm, 'blinkRight', 0);
        // Smooth happy closed-eyes smile on head pat (gesture === 'pat'), open smile on quick tap
        setExpr(vrm, 'blink', isPatting ? Math.max(blinkVal, 0.94 * activeTouchW) : blinkVal);
      }
      setExpr(vrm, 'happy', exprWeights.happy);
      setExpr(vrm, 'relaxed', exprWeights.relaxed);
      setExpr(vrm, 'surprised', exprWeights.surprised);
      setExpr(vrm, 'sad', exprWeights.sad);
      setExpr(vrm, 'angry', exprWeights.angry);

      if (speakingLevel > 0.06) {
        const openA = speakingLevel > 0.2 ? Math.min(1, speakingLevel * 1.15) : 0;
        const openO = speakingLevel <= 0.2 ? Math.min(0.8, speakingLevel * 2.1) : 0;
        setExpr(vrm, 'aa', Math.sin(elapsed * 20) > -0.2 ? openA : openA * 0.25);
        setExpr(vrm, 'oh', openO);
      } else {
        setExpr(vrm, 'aa', 0);
        setExpr(vrm, 'oh', 0);
      }

      vrm.update(safeDt);
    };

    const dispose = () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(vrm.scene);
      if (typeof VRMUtils.deepDispose === 'function') {
        VRMUtils.deepDispose(vrm.scene);
      }
      shadowGeo.dispose();
      shadowMat.dispose();
      shadowTex.dispose();
    };

    return {
      root,
      vrm,
      playClip,
      stopClip,
      setIdleClips,
      setTalkingClip,
      setTalkingClips,
      getActiveClipId,
      getActiveClipProgress,
      isHighActivity,
      isTransitioning,
      getBoneWorldPositions,
      triggerTouchReaction,
      update,
      dispose,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
