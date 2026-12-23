import * as THREE from 'three';
import { BVHLoader } from 'three/addons/loaders/BVHLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { VRM, VRMHumanBoneName } from '@pixiv/three-vrm';
import {
  createVRMAnimationClip,
  VRMAnimationLoaderPlugin,
  type VRMAnimation,
} from '@pixiv/three-vrm-animation';
import {
  categoryToMoment,
  computeOptimalFadeSec,
  defaultTriggerWhen,
  type AnimationCategory,
  type AnimationFormat,
  type StoredAnimationMeta,
} from '../lib/animationStore';
import type { CompanionMood } from '../lib/types';
import type { AvatarPose } from './buildAnimeCompanion';

// Standard Mixamo / Unity / Blender / MMD-style humanoid bone lookup -> VRMHumanBoneName
const HUMANOID_RIG_MAP: Record<string, VRMHumanBoneName> = {
  // Hips & Torso
  mixamorigHips: 'hips',
  Hips: 'hips',
  hips: 'hips',
  Pelvis: 'hips',
  J_Bip_C_Hips: 'hips',
  mixamorigSpine: 'spine',
  Spine: 'spine',
  spine: 'spine',
  J_Bip_C_Spine: 'spine',
  mixamorigSpine1: 'chest',
  Spine1: 'chest',
  Chest: 'chest',
  chest: 'chest',
  J_Bip_C_Chest: 'chest',
  mixamorigSpine2: 'upperChest',
  Spine2: 'upperChest',
  UpperChest: 'upperChest',
  upperChest: 'upperChest',
  J_Bip_C_UpperChest: 'upperChest',
  mixamorigNeck: 'neck',
  Neck: 'neck',
  neck: 'neck',
  J_Bip_C_Neck: 'neck',
  mixamorigHead: 'head',
  Head: 'head',
  head: 'head',
  J_Bip_C_Head: 'head',
  // Left Arm
  mixamorigLeftShoulder: 'leftShoulder',
  LeftShoulder: 'leftShoulder',
  J_Bip_L_Shoulder: 'leftShoulder',
  mixamorigLeftArm: 'leftUpperArm',
  LeftArm: 'leftUpperArm',
  LeftUpperArm: 'leftUpperArm',
  J_Bip_L_UpperArm: 'leftUpperArm',
  mixamorigLeftForeArm: 'leftLowerArm',
  LeftForeArm: 'leftLowerArm',
  LeftLowerArm: 'leftLowerArm',
  J_Bip_L_LowerArm: 'leftLowerArm',
  mixamorigLeftHand: 'leftHand',
  LeftHand: 'leftHand',
  J_Bip_L_Hand: 'leftHand',
  // Left Fingers
  mixamorigLeftHandThumb1: 'leftThumbMetacarpal',
  mixamorigLeftHandThumb2: 'leftThumbProximal',
  mixamorigLeftHandThumb3: 'leftThumbDistal',
  mixamorigLeftHandIndex1: 'leftIndexProximal',
  mixamorigLeftHandIndex2: 'leftIndexIntermediate',
  mixamorigLeftHandIndex3: 'leftIndexDistal',
  mixamorigLeftHandMiddle1: 'leftMiddleProximal',
  mixamorigLeftHandMiddle2: 'leftMiddleIntermediate',
  mixamorigLeftHandMiddle3: 'leftMiddleDistal',
  mixamorigLeftHandRing1: 'leftRingProximal',
  mixamorigLeftHandRing2: 'leftRingIntermediate',
  mixamorigLeftHandRing3: 'leftRingDistal',
  mixamorigLeftHandPinky1: 'leftLittleProximal',
  mixamorigLeftHandPinky2: 'leftLittleIntermediate',
  mixamorigLeftHandPinky3: 'leftLittleDistal',
  // Right Arm
  mixamorigRightShoulder: 'rightShoulder',
  RightShoulder: 'rightShoulder',
  J_Bip_R_Shoulder: 'rightShoulder',
  mixamorigRightArm: 'rightUpperArm',
  RightArm: 'rightUpperArm',
  RightUpperArm: 'rightUpperArm',
  J_Bip_R_UpperArm: 'rightUpperArm',
  mixamorigRightForeArm: 'rightLowerArm',
  RightForeArm: 'rightLowerArm',
  RightLowerArm: 'rightLowerArm',
  J_Bip_R_LowerArm: 'rightLowerArm',
  mixamorigRightHand: 'rightHand',
  RightHand: 'rightHand',
  J_Bip_R_Hand: 'rightHand',
  // Right Fingers
  mixamorigRightHandThumb1: 'rightThumbMetacarpal',
  mixamorigRightHandThumb2: 'rightThumbProximal',
  mixamorigRightHandThumb3: 'rightThumbDistal',
  mixamorigRightHandIndex1: 'rightIndexProximal',
  mixamorigRightHandIndex2: 'rightIndexIntermediate',
  mixamorigRightHandIndex3: 'rightIndexDistal',
  mixamorigRightHandMiddle1: 'rightMiddleProximal',
  mixamorigRightHandMiddle2: 'rightMiddleIntermediate',
  mixamorigRightHandMiddle3: 'rightMiddleDistal',
  mixamorigRightHandRing1: 'rightRingProximal',
  mixamorigRightHandRing2: 'rightRingIntermediate',
  mixamorigRightHandRing3: 'rightRingDistal',
  mixamorigRightHandPinky1: 'rightLittleProximal',
  mixamorigRightHandPinky2: 'rightLittleIntermediate',
  mixamorigRightHandPinky3: 'rightLittleDistal',
  // Left Leg
  mixamorigLeftUpLeg: 'leftUpperLeg',
  LeftUpLeg: 'leftUpperLeg',
  LeftUpperLeg: 'leftUpperLeg',
  J_Bip_L_UpperLeg: 'leftUpperLeg',
  mixamorigLeftLeg: 'leftLowerLeg',
  LeftLeg: 'leftLowerLeg',
  LeftLowerLeg: 'leftLowerLeg',
  J_Bip_L_LowerLeg: 'leftLowerLeg',
  mixamorigLeftFoot: 'leftFoot',
  LeftFoot: 'leftFoot',
  J_Bip_L_Foot: 'leftFoot',
  mixamorigLeftToeBase: 'leftToes',
  LeftToeBase: 'leftToes',
  LeftToes: 'leftToes',
  J_Bip_L_ToeBase: 'leftToes',
  // Right Leg
  mixamorigRightUpLeg: 'rightUpperLeg',
  RightUpLeg: 'rightUpperLeg',
  RightUpperLeg: 'rightUpperLeg',
  J_Bip_R_UpperLeg: 'rightUpperLeg',
  mixamorigRightLeg: 'rightLowerLeg',
  RightLeg: 'rightLowerLeg',
  RightLowerLeg: 'rightLowerLeg',
  J_Bip_R_LowerLeg: 'rightLowerLeg',
  mixamorigRightFoot: 'rightFoot',
  RightFoot: 'rightFoot',
  J_Bip_R_Foot: 'rightFoot',
  mixamorigRightToeBase: 'rightToes',
  RightToeBase: 'rightToes',
  RightToes: 'rightToes',
  J_Bip_R_ToeBase: 'rightToes',
  // Common BVH / CMU / Bandai Namco / Poser / Daz naming aliases
  hip: 'hips',
  pelvis: 'hips',
  LowerBack: 'spine',
  Abdomen: 'spine',
  abdomen: 'spine',
  Abdomen2: 'chest',
  chest1: 'chest',
  Chest2: 'upperChest',
  Torso: 'chest',
  Ribcage: 'upperChest',
  LeftCollar: 'leftShoulder',
  lCollar: 'leftShoulder',
  LCollar: 'leftShoulder',
  RightCollar: 'rightShoulder',
  rCollar: 'rightShoulder',
  RCollar: 'rightShoulder',
  lShldr: 'leftUpperArm',
  lUpArm: 'leftUpperArm',
  rShldr: 'rightUpperArm',
  rUpArm: 'rightUpperArm',
  LeftElbow: 'leftLowerArm',
  lForeArm: 'leftLowerArm',
  RightElbow: 'rightLowerArm',
  rForeArm: 'rightLowerArm',
  LeftWrist: 'leftHand',
  lHand: 'leftHand',
  RightWrist: 'rightHand',
  rHand: 'rightHand',
  LeftHip: 'leftUpperLeg',
  lThigh: 'leftUpperLeg',
  RightHip: 'rightUpperLeg',
  rThigh: 'rightUpperLeg',
  LeftKnee: 'leftLowerLeg',
  lShin: 'leftLowerLeg',
  RightKnee: 'rightLowerLeg',
  rShin: 'rightLowerLeg',
  LeftAnkle: 'leftFoot',
  lFoot: 'leftFoot',
  RightAnkle: 'rightFoot',
  rFoot: 'rightFoot',
  LeftToe: 'leftToes',
  lToe: 'leftToes',
  RightToe: 'rightToes',
  rToe: 'rightToes',
  // Blender / Rigify / Unreal / common custom naming aliases
  root: 'hips',
  pelvis_l: 'hips',
  spine_01: 'spine',
  spine_02: 'chest',
  spine_03: 'upperChest',
  upper_arm_l: 'leftUpperArm',
  upperarm_l: 'leftUpperArm',
  upperarml: 'leftUpperArm',
  left_arm: 'leftUpperArm',
  l_arm: 'leftUpperArm',
  arm_l: 'leftUpperArm',
  l_upper_arm: 'leftUpperArm',
  upper_arm_r: 'rightUpperArm',
  upperarm_r: 'rightUpperArm',
  upperarmr: 'rightUpperArm',
  right_arm: 'rightUpperArm',
  r_arm: 'rightUpperArm',
  arm_r: 'rightUpperArm',
  r_upper_arm: 'rightUpperArm',
  forearm_l: 'leftLowerArm',
  lowerarm_l: 'leftLowerArm',
  lowerarml: 'leftLowerArm',
  left_forearm: 'leftLowerArm',
  l_forearm: 'leftLowerArm',
  forearm_r: 'rightLowerArm',
  lowerarm_r: 'rightLowerArm',
  lowerarmr: 'rightLowerArm',
  right_forearm: 'rightLowerArm',
  r_forearm: 'rightLowerArm',
  clavicle_l: 'leftShoulder',
  shoulder_l: 'leftShoulder',
  clavicle_r: 'rightShoulder',
  shoulder_r: 'rightShoulder',
  hand_l: 'leftHand',
  hand_r: 'rightHand',
  thigh_l: 'leftUpperLeg',
  upleg_l: 'leftUpperLeg',
  thigh_r: 'rightUpperLeg',
  upleg_r: 'rightUpperLeg',
  shin_l: 'leftLowerLeg',
  calf_l: 'leftLowerLeg',
  shin_r: 'rightLowerLeg',
  calf_r: 'rightLowerLeg',
  foot_l: 'leftFoot',
  foot_r: 'rightFoot',
  toe_l: 'leftToes',
  toe_r: 'rightToes',
  bip01_pelvis: 'hips',
  bip01_spine: 'spine',
  bip01_spine1: 'chest',
  bip01_spine2: 'upperChest',
  bip01_neck: 'neck',
  bip01_head: 'head',
  bip01_l_clavicle: 'leftShoulder',
  bip01_l_upperarm: 'leftUpperArm',
  bip01_l_forearm: 'leftLowerArm',
  bip01_l_hand: 'leftHand',
  bip01_r_clavicle: 'rightShoulder',
  bip01_r_upperarm: 'rightUpperArm',
  bip01_r_forearm: 'rightLowerArm',
  bip01_r_hand: 'rightHand',
  bip01_l_thigh: 'leftUpperLeg',
  bip01_l_calf: 'leftLowerLeg',
  bip01_l_foot: 'leftFoot',
  bip01_r_thigh: 'rightUpperLeg',
  bip01_r_calf: 'rightLowerLeg',
  bip01_r_foot: 'rightFoot',
};

const COMPACT_RIG_MAP = new Map<string, VRMHumanBoneName>();
for (const [k, v] of Object.entries(HUMANOID_RIG_MAP)) {
  COMPACT_RIG_MAP.set(k.toLowerCase().replace(/[^a-z0-9]/g, ''), v);
}

function resolveVrmBoneName(
  rawNodeName: string,
  hasCollarBones = false,
): VRMHumanBoneName | null {
  const cleaned = rawNodeName.replace(/^.*:/, '').trim();
  const direct = HUMANOID_RIG_MAP[cleaned] || HUMANOID_RIG_MAP[rawNodeName];

  const compact = cleaned.toLowerCase().replace(/[^a-z0-9]/g, '');

  // In CMU/mocap BVH rigs that include explicit Collar bones, "LeftShoulder"/"RightShoulder"
  // represent the upper arm rather than the clavicle.
  if (hasCollarBones) {
    if (compact === 'leftshoulder' || compact === 'lshoulder') return 'leftUpperArm';
    if (compact === 'rightshoulder' || compact === 'rshoulder') return 'rightUpperArm';
  }

  return direct ?? COMPACT_RIG_MAP.get(compact) ?? null;
}

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

function retargetExternalClipToVRM(
  clip: THREE.AnimationClip,
  assetRoot: THREE.Object3D,
  vrm: VRM,
  options?: { isBvh?: boolean },
): THREE.AnimationClip {
  const isBvh = Boolean(options?.isBvh);
  const tracks: THREE.KeyframeTrack[] = [];
  const restRotationInverse = new THREE.Quaternion();
  const parentRestWorldRotation = new THREE.Quaternion();
  const quatA = new THREE.Quaternion();
  const vec3 = new THREE.Vector3();

  assetRoot.updateMatrixWorld(true);

  let hasCollarBones = false;
  let hasExplicitUpperArmBones = false;
  let sourceHips: THREE.Object3D | undefined;
  const rigNodesByName = new Map<string, THREE.Object3D>();
  const rigNodesByCompact = new Map<string, THREE.Object3D>();
  assetRoot.traverse((obj) => {
    if (obj.name) {
      if (!rigNodesByName.has(obj.name)) {
        rigNodesByName.set(obj.name, obj);
      }
      const cleanName = obj.name.replace(/^.*[/|:]/, '').trim();
      const compactKey = cleanName.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (compactKey && !rigNodesByCompact.has(compactKey)) {
        rigNodesByCompact.set(compactKey, obj);
      }
      if (compactKey.includes('collar')) hasCollarBones = true;
      if (
        compactKey === 'leftarm' ||
        compactKey === 'rightarm' ||
        compactKey === 'leftupperarm' ||
        compactKey === 'rightupperarm' ||
        compactKey === 'mixamorigleftarm' ||
        compactKey === 'mixamorigrightarm' ||
        compactKey === 'upperarml' ||
        compactKey === 'upperarmr'
      ) {
        hasExplicitUpperArmBones = true;
      }
      if (
        !sourceHips &&
        (compactKey === 'mixamorighips' ||
          compactKey === 'hips' ||
          compactKey === 'hip' ||
          compactKey === 'pelvis' ||
          compactKey === 'jbipchips')
      ) {
        sourceHips = obj;
      }
    }
  });

  // Only treat "LeftShoulder"/"RightShoulder" as upper arm in collar rigs WITHOUT explicit upper arm bones
  const useCollarRemap = hasCollarBones && !hasExplicitUpperArmBones;

  // Measure VRM hips height from exact normalizedRestPose (unaffected by modelWrap.scale or current pose)
  const vrmHips = vrm.humanoid?.getNormalizedBoneNode('hips');
  const normRestHipsY = vrm.humanoid?.normalizedRestPose?.hips?.position?.[1];
  let vrmHipsHeight =
    typeof normRestHipsY === 'number' && Number.isFinite(normRestHipsY) && normRestHipsY > 0.1
      ? normRestHipsY
      : vrmHips
        ? Math.abs(vrmHips.position.y)
        : 0;
  if (vrmHipsHeight < 0.1) {
    const parentScaleY = Math.max(0.01, vrm.scene.parent?.scale.y ?? 1);
    const vrmHipsY = vrmHips ? vrmHips.getWorldPosition(vec3).y : parentScaleY;
    const vrmRootY = vrm.scene.getWorldPosition(vec3).y;
    vrmHipsHeight = Math.abs(vrmHipsY - vrmRootY) / parentScaleY;
  }
  vrmHipsHeight = Math.max(0.25, vrmHipsHeight);

  // Compute hips position scale safely so FBX/BVH unit differences (cm vs m) never stretch or bury the model
  const hipsPosTrack = clip.tracks.find((t) => {
    if (!(t instanceof THREE.VectorKeyframeTrack) || !t.name.endsWith('.position')) return false;
    const lastDot = t.name.lastIndexOf('.');
    const nodeName = lastDot >= 0 ? t.name.slice(0, lastDot) : t.name;
    return resolveVrmBoneName(nodeName, useCollarRemap) === 'hips';
  });
  const trackFirstHipsY =
    hipsPosTrack && hipsPosTrack.values.length >= 2 && Number.isFinite(hipsPosTrack.values[1])
      ? Math.abs(hipsPosTrack.values[1])
      : 0;
  const restHipsY = sourceHips && Number.isFinite(sourceHips.position.y) ? Math.abs(sourceHips.position.y) : 0;

  let motionHipsHeight = restHipsY;
  if (trackFirstHipsY >= 0.1) {
    // If rest Y is near zero OR disagrees with track units by >3x (common in Mixamo/FBX cm-vs-m exports), prefer track Y
    if (restHipsY < 0.05 || restHipsY / trackFirstHipsY < 0.33 || restHipsY / trackFirstHipsY > 3) {
      motionHipsHeight = trackFirstHipsY;
    }
  }
  const treatHipsYAsDelta = motionHipsHeight < 0.05;
  const rawScale =
    !treatHipsYAsDelta && (sourceHips || isBvh)
      ? vrmHipsHeight / motionHipsHeight
      : 1;
  const hipsPositionScale = Number.isFinite(rawScale)
    ? Math.min(20, Math.max(0.001, rawScale))
    : 1;

  const isVrm0 = vrm.meta?.metaVersion === '0';
  const usedTrackKeys = new Set<string>();
  let totalSamples = 0;

  for (const track of clip.tracks) {
    const dotIdx = track.name.lastIndexOf('.');
    if (dotIdx === -1) continue;
    const rawRigName = track.name.slice(0, dotIdx);
    const propertyName = track.name.slice(dotIdx + 1);
    const vrmBoneName = resolveVrmBoneName(rawRigName, useCollarRemap);
    if (!vrmBoneName) continue;

    const vrmNode = vrm.humanoid?.getNormalizedBoneNode(vrmBoneName);
    if (!vrmNode || !vrmNode.name) continue;

    // Prevent two source bones from fighting over the same VRM bone (causes severe joint twisting)
    const targetTrackKey = `${vrmNode.name}.${propertyName}`;
    if (usedTrackKeys.has(targetTrackKey)) continue;

    const cleanRigName = rawRigName.replace(/^.*[/|:]/, '').trim();
    const compactRigKey = cleanRigName.toLowerCase().replace(/[^a-z0-9]/g, '');
    const rigNode =
      rigNodesByName.get(rawRigName) ??
      rigNodesByName.get(cleanRigName) ??
      rigNodesByCompact.get(compactRigKey);

    // Build strictly monotonic non-NaN timestamps
    const rawTimes = track.times;
    if (!rawTimes || rawTimes.length === 0) continue;
    const timesCopy = new Float32Array(rawTimes.length);
    for (let t = 0; t < rawTimes.length; t++) {
      const val = Number.isFinite(rawTimes[t]) ? Math.max(0, rawTimes[t]) : t > 0 ? timesCopy[t - 1] : 0;
      timesCopy[t] = t > 0 && val < timesCopy[t - 1] ? timesCopy[t - 1] : val;
    }

    if (track instanceof THREE.QuaternionKeyframeTrack && propertyName === 'quaternion') {
      if (rigNode) {
        rigNode.getWorldQuaternion(restRotationInverse).normalize().invert();
        if (rigNode.parent) {
          rigNode.parent.getWorldQuaternion(parentRestWorldRotation).normalize();
        } else {
          parentRestWorldRotation.identity();
        }
      } else {
        restRotationInverse.identity();
        parentRestWorldRotation.identity();
      }

      const srcVals = track.values;
      const values = new Float32Array(srcVals.length);
      let prevX = 0;
      let prevY = 0;
      let prevZ = 0;
      let prevW = 1;
      for (let i = 0; i < srcVals.length; i += 4) {
        const qx = srcVals[i];
        const qy = srcVals[i + 1];
        const qz = srcVals[i + 2];
        const qw = srcVals[i + 3];
        const lenSq = qx * qx + qy * qy + qz * qz + qw * qw;
        if (
          !Number.isFinite(lenSq) ||
          lenSq < 1e-8
        ) {
          values[i] = prevX;
          values[i + 1] = prevY;
          values[i + 2] = prevZ;
          values[i + 3] = prevW;
          continue;
        }
        quatA.set(qx, qy, qz, qw).normalize();
        quatA.premultiply(parentRestWorldRotation).multiply(restRotationInverse).normalize();
        let ox = isVrm0 ? -quatA.x : quatA.x;
        let oy = quatA.y;
        let oz = isVrm0 ? -quatA.z : quatA.z;
        let ow = quatA.w;
        // Enforce unit length and shortest-path hemisphere continuity so slerps never twist 360° inside-out
        const outLen = Math.hypot(ox, oy, oz, ow);
        if (outLen > 1e-6) {
          ox /= outLen;
          oy /= outLen;
          oz /= outLen;
          ow /= outLen;
        } else {
          ox = prevX;
          oy = prevY;
          oz = prevZ;
          ow = prevW;
        }
        if (i > 0 && ox * prevX + oy * prevY + oz * prevZ + ow * prevW < 0) {
          ox = -ox;
          oy = -oy;
          oz = -oz;
          ow = -ow;
        }
        values[i] = ox;
        values[i + 1] = oy;
        values[i + 2] = oz;
        values[i + 3] = ow;
        prevX = ox;
        prevY = oy;
        prevZ = oz;
        prevW = ow;
      }
      usedTrackKeys.add(targetTrackKey);
      totalSamples += timesCopy.length;
      tracks.push(
        new THREE.QuaternionKeyframeTrack(
          targetTrackKey,
          timesCopy as unknown as number[],
          values as unknown as number[],
        ),
      );
    } else if (
      track instanceof THREE.VectorKeyframeTrack &&
      propertyName === 'position' &&
      vrmBoneName === 'hips'
    ) {
      const srcVals = track.values;
      // Anchor horizontal start position at origin so external clips never teleport sideways in AR
      const originX = srcVals.length >= 3 && Number.isFinite(srcVals[0]) ? srcVals[0] : 0;
      const originZ = srcVals.length >= 3 && Number.isFinite(srcVals[2]) ? srcVals[2] : 0;
      const minSafeY = vrmHipsHeight * 0.16;
      const maxSafeY = vrmHipsHeight * 1.5;
      const values = new Float32Array(srcVals.length);
      for (let i = 0; i < srcVals.length; i++) {
        const v = Number.isFinite(srcVals[i]) ? srcVals[i] : 0;
        const axis = i % 3;
        if (axis === 1) {
          const rawY = treatHipsYAsDelta ? vrmHipsHeight + v : v * hipsPositionScale;
          values[i] = Math.min(maxSafeY, Math.max(minSafeY, rawY));
        } else {
          const centered = axis === 0 ? v - originX : v - originZ;
          const scaled = Math.min(2.5, Math.max(-2.5, centered * hipsPositionScale));
          values[i] = isVrm0 ? -scaled : scaled;
        }
      }
      usedTrackKeys.add(targetTrackKey);
      totalSamples += timesCopy.length;
      tracks.push(
        new THREE.VectorKeyframeTrack(
          targetTrackKey,
          timesCopy as unknown as number[],
          values as unknown as number[],
        ),
      );
    }
  }

  const retargeted = new THREE.AnimationClip(clip.name || 'animation', clip.duration, tracks);
  // Skip expensive optimize() pass on huge mocap clips so Android stays silky smooth
  if (totalSamples <= 6000) {
    retargeted.optimize();
  }
  return retargeted;
}

function sanitizeClipQuaternions(clip: THREE.AnimationClip): void {
  for (const track of clip.tracks) {
    const rawTimes = track.times;
    for (let t = 0; t < rawTimes.length; t++) {
      const v = Number.isFinite(rawTimes[t]) ? Math.max(0, rawTimes[t]) : t > 0 ? rawTimes[t - 1] : 0;
      rawTimes[t] = t > 0 && v < rawTimes[t - 1] ? rawTimes[t - 1] : v;
    }
    if (!(track instanceof THREE.QuaternionKeyframeTrack)) continue;
    const vals = track.values;
    let prevX = 0;
    let prevY = 0;
    let prevZ = 0;
    let prevW = 1;
    for (let i = 0; i < vals.length; i += 4) {
      let x = vals[i];
      let y = vals[i + 1];
      let z = vals[i + 2];
      let w = vals[i + 3];
      const lenSq = x * x + y * y + z * z + w * w;
      if (!Number.isFinite(lenSq) || lenSq < 1e-8) {
        x = prevX;
        y = prevY;
        z = prevZ;
        w = prevW;
      } else {
        const inv = 1 / Math.sqrt(lenSq);
        x *= inv;
        y *= inv;
        z *= inv;
        w *= inv;
      }
      if (i > 0 && x * prevX + y * prevY + z * prevZ + w * prevW < 0) {
        x = -x;
        y = -y;
        z = -z;
        w = -w;
      }
      vals[i] = x;
      vals[i + 1] = y;
      vals[i + 2] = z;
      vals[i + 3] = w;
      prevX = x;
      prevY = y;
      prevZ = z;
      prevW = w;
    }
  }
}

/**
 * Loads a stored animation blob (.vrma, .fbx, .glb, .gltf, .bvh) and converts/retargets it
 * into a THREE.AnimationClip ready for a VRM AnimationMixer.
 */
export async function loadVRMAnimationClip(
  blob: Blob,
  format: AnimationFormat,
  vrm: VRM,
  clipName?: string,
): Promise<THREE.AnimationClip> {
  if (format === 'bvh') {
    const text = await blob.text();
    await yieldToMainThread();
    const bvhLoader = new BVHLoader();
    const result = bvhLoader.parse(text);
    if (!result.clip || result.clip.tracks.length === 0) {
      throw new Error('El archivo BVH no contiene datos de animación válidos.');
    }
    await yieldToMainThread();
    const rootGroup = new THREE.Group();
    if (result.skeleton.bones.length > 0) {
      rootGroup.add(result.skeleton.bones[0]);
    }
    const clip = retargetExternalClipToVRM(result.clip, rootGroup, vrm, { isBvh: true });
    if (clipName) clip.name = clipName;
    return clip;
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    if (format === 'fbx') {
      const fbxLoader = new FBXLoader();
      const asset = await fbxLoader.loadAsync(objectUrl);
      await yieldToMainThread();
      const rawClip =
        asset.animations.find((a) => a.duration > 0.05) || asset.animations[0];
      if (!rawClip) {
        throw new Error('El archivo FBX no contiene ninguna animación.');
      }
      const clip = retargetExternalClipToVRM(rawClip, asset, vrm);
      if (clipName) clip.name = clipName;
      return clip;
    }

    const loader = new GLTFLoader();
    loader.register((parser) => new VRMAnimationLoaderPlugin(parser));
    const gltf = await loader.loadAsync(objectUrl);
    await yieldToMainThread();

    const vrmAnims = gltf.userData.vrmAnimations as VRMAnimation[] | undefined;
    if (vrmAnims && vrmAnims.length > 0) {
      const clip = createVRMAnimationClip(
        vrmAnims[0],
        vrm as unknown as Parameters<typeof createVRMAnimationClip>[1],
      );
      sanitizeClipQuaternions(clip);
      const sampleCount = clip.tracks.reduce((acc, t) => acc + t.times.length, 0);
      if (sampleCount <= 6000) clip.optimize();
      if (clipName) clip.name = clipName;
      return clip;
    }

    const rawClip =
      gltf.animations.find((a) => a.duration > 0.05) || gltf.animations[0];
    if (!rawClip) {
      throw new Error('El archivo no contiene datos de animación válidos.');
    }
    const clip = retargetExternalClipToVRM(rawClip, gltf.scene, vrm);
    if (clipName) clip.name = clipName;
    return clip;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export interface AnimationMetrics {
  durationSec: number;
  trackCount: number;
  motionEnergy: number; // 0..1
  seamlessLoopScore: number; // 0..1
}

function measureClipMetrics(clip: THREE.AnimationClip): AnimationMetrics {
  const durationSec = Number(Math.max(0, clip.duration || 0).toFixed(2));
  const trackCount = clip.tracks.length;

  let energySum = 0;
  let energySamples = 0;
  let loopDotSum = 0;
  let loopTracks = 0;
  let hipsLoopDot = 1;

  const qStart = new THREE.Quaternion();
  const qEnd = new THREE.Quaternion();
  const qPrev = new THREE.Quaternion();
  const qCurr = new THREE.Quaternion();

  for (const track of clip.tracks) {
    if (track instanceof THREE.QuaternionKeyframeTrack && track.values.length >= 8) {
      const count = track.values.length / 4;
      qStart.set(track.values[0], track.values[1], track.values[2], track.values[3]).normalize();
      const last = (count - 1) * 4;
      qEnd.set(
        track.values[last],
        track.values[last + 1],
        track.values[last + 2],
        track.values[last + 3],
      ).normalize();
      const dot = Math.abs(qStart.dot(qEnd));
      loopDotSum += dot;
      loopTracks++;

      const lastDot = track.name.lastIndexOf('.');
      const boneName = lastDot >= 0 ? track.name.slice(0, lastDot) : track.name;
      if (resolveVrmBoneName(boneName) === 'hips') {
        hipsLoopDot = Math.min(hipsLoopDot, dot);
      }

      // Sample up to 16 intervals to gauge movement liveliness
      const step = Math.max(1, Math.floor(count / 16));
      for (let i = step; i < count; i += step) {
        const pi = (i - step) * 4;
        const ci = i * 4;
        qPrev.set(track.values[pi], track.values[pi + 1], track.values[pi + 2], track.values[pi + 3]).normalize();
        qCurr.set(track.values[ci], track.values[ci + 1], track.values[ci + 2], track.values[ci + 3]).normalize();
        energySum += 1 - Math.abs(qPrev.dot(qCurr));
        energySamples++;
      }
    }
  }

  const rawEnergy = energySamples > 0 ? energySum / energySamples : 0;
  // Normalize typical bone angular change into 0..1
  const motionEnergy = Number(Math.min(1, Math.max(0, rawEnergy * 28)).toFixed(2));
  const avgDot = loopTracks > 0 ? loopDotSum / loopTracks : 0.5;
  // Don't let static fingers/toes mask a large hips turn or posture jump between end and start!
  const effectiveLoop = Math.min(avgDot, avgDot * 0.45 + hipsLoopDot * 0.55);
  const seamlessLoopScore = Number(Math.min(1, Math.max(0, effectiveLoop)).toFixed(2));

  return { durationSec, trackCount, motionEnergy, seamlessLoopScore };
}

/**
 * Inspects an uploaded animation file directly (without needing an active VRM)
 * to extract real duration, bone track count, motion energy, and loop similarity.
 */
export async function inspectAnimationFile(
  file: File,
  format: AnimationFormat,
): Promise<AnimationMetrics> {
  if (format === 'bvh') {
    const text = await file.text();
    const bvhLoader = new BVHLoader();
    const result = bvhLoader.parse(text);
    if (!result.clip || result.clip.tracks.length === 0) {
      throw new Error('No se encontraron pistas de animación dentro del archivo BVH.');
    }
    return measureClipMetrics(result.clip);
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    let clip: THREE.AnimationClip | undefined;

    if (format === 'fbx') {
      const loader = new FBXLoader();
      const asset = await loader.loadAsync(objectUrl);
      clip = asset.animations.find((a) => a.duration > 0.05) || asset.animations[0];
    } else {
      const loader = new GLTFLoader();
      loader.register((parser) => new VRMAnimationLoaderPlugin(parser));
      const gltf = await loader.loadAsync(objectUrl);
      const vrmAnims = gltf.userData.vrmAnimations as VRMAnimation[] | undefined;
      if (vrmAnims && vrmAnims.length > 0) {
        const anim = vrmAnims[0];
        const tracks: THREE.KeyframeTrack[] = [];
        for (const [, track] of anim.humanoidTracks.rotation) tracks.push(track);
        for (const [, track] of anim.humanoidTracks.translation) tracks.push(track);
        clip = new THREE.AnimationClip('vrma', anim.duration, tracks);
      } else {
        clip = gltf.animations.find((a) => a.duration > 0.05) || gltf.animations[0];
      }
    }

    if (!clip) {
      throw new Error('No se encontraron pistas de animación dentro del archivo.');
    }

    return measureClipMetrics(clip);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

interface InferenceRule {
  pattern: RegExp;
  category: AnimationCategory;
  mood: CompanionMood;
  label: string;
  isLoop: boolean;
  keywords: string[];
}

const LOCAL_ANIM_RULES: InferenceRule[] = [
  {
    pattern: /\b(idle|breath|stand|wait|reposo|espera|quiet|relax|normal)\b/i,
    category: 'idle',
    mood: 'neutral',
    label: 'Reposo natural',
    isLoop: true,
    keywords: ['reposo', 'idle', 'tranquila', 'espera'],
  },
  {
    pattern: /\b(talk|speak|chat|dialog|habl|explic|convers|gestic)\b/i,
    category: 'talking',
    mood: 'neutral',
    label: 'Hablando',
    isLoop: true,
    keywords: ['hablar', 'explicar', 'conversar', 'decir'],
  },
  {
    pattern: /\b(wave|salut|salud|hello|hola|hi|bye|adios|waving)\b/i,
    category: 'greeting',
    mood: 'happy',
    label: 'Saludo',
    isLoop: false,
    keywords: ['hola', 'saluda', 'saludo', 'adios', 'nos vemos', 'buenos dias'],
  },
  {
    pattern: /\b(bow|reverenc|thank|gracias|greet|polite|ojigi)\b/i,
    category: 'gesture',
    mood: 'happy',
    label: 'Reverencia',
    isLoop: false,
    keywords: ['gracias', 'reverencia', 'perdón', 'perdon', 'disculpa', 'agradecida'],
  },
  {
    pattern: /\b(laugh|risa|reir|happy|joy|feliz|alegre|cheer|jump|salt|excit|celebrat|yay|victory|clap|aplaud)\b/i,
    category: 'happy',
    mood: 'happy',
    label: 'Alegría',
    isLoop: false,
    keywords: ['jaja', 'jeje', 'feliz', 'alegre', 'genial', 'emocion', 'aplaudir', 'celebrar'],
  },
  {
    pattern: /\b(shy|timid|blush|sonroj|embarrass|cute|verguenz|kawaii|fidget)\b/i,
    category: 'shy',
    mood: 'shy',
    label: 'Tímida',
    isLoop: false,
    keywords: ['tímida', 'timida', 'sonroj', 'linda', 'bonita', 'te quiero', 'pena', 'aww'],
  },
  {
    pattern: /\b(curious|look|mira|tilt|huh|question|wonder|search|observ|surpris|sorpres|shock)\b/i,
    category: 'curious',
    mood: 'curious',
    label: 'Curiosa',
    isLoop: false,
    keywords: ['mira', 'curiosa', 'sorpresa', 'enserio', 'en serio', 'qué es', 'que es'],
  },
  {
    pattern: /\b(think|pens|ponder|sad|trist|tired|cansad|sigh|suspir|worri|preocup|sleep|dormir|stretch|estir)\b/i,
    category: 'thoughtful',
    mood: 'thoughtful',
    label: 'Pensativa',
    isLoop: false,
    keywords: ['pensar', 'pensativa', 'triste', 'cansada', 'cansado', 'mmm', 'descanso'],
  },
  {
    pattern: /\b(teas|wink|picar|smirk|playful|broma|silly|pose|model|peace|vsign)\b/i,
    category: 'teasing',
    mood: 'teasing',
    label: 'Pícara',
    isLoop: false,
    keywords: ['broma', 'pícara', 'picara', 'guiño', 'pose', 'foto'],
  },
  {
    pattern: /\b(walk|camin|stroll|paseo|run|corr|step)\b/i,
    category: 'walk',
    mood: 'happy',
    label: 'Caminando',
    isLoop: true,
    keywords: ['camina', 'caminar', 'paseo', 'pasea', 'anda'],
  },
  {
    pattern: /\b(sit|sentad|sient|chair|seiza|kneel|rest)\b/i,
    category: 'sit',
    mood: 'neutral',
    label: 'Sentada',
    isLoop: true,
    keywords: ['siéntate', 'sientate', 'sentada', 'silla', 'descansa'],
  },
  {
    pattern: /\b(dance|baile|bailar|groove|sway|music|musica|idol)\b/i,
    category: 'dance',
    mood: 'happy',
    label: 'Baile',
    isLoop: true,
    keywords: ['baila', 'baile', 'bailar', 'música', 'musica', 'ritmo'],
  },
];

function prettifyName(raw: string): string {
  return raw
    .replace(/\.(vrma|fbx|glb|gltf|bvh)$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 42);
}

/**
 * Instant local AI analyzer (works 100% offline): classifies animation from
 * filename/folder context plus real measured motion energy & loop continuity.
 */
export function inferAnimationMetaLocally(params: {
  fileName: string;
  folderPath?: string;
  format: AnimationFormat;
  sizeBytes: number;
  metrics: AnimationMetrics;
}): StoredAnimationMeta {
  const cleanName = prettifyName(params.fileName) || 'Animación';
  const combined = `${params.folderPath || ''} ${cleanName}`.toLowerCase();

  let matched: InferenceRule | null = null;
  for (const rule of LOCAL_ANIM_RULES) {
    if (rule.pattern.test(combined)) {
      matched = rule;
      break;
    }
  }

  // Fallback motion-based classification when filename is generic (e.g. "anim_01.vrma")
  if (!matched) {
    const looksLikeIdle = params.metrics.motionEnergy < 0.18 && params.metrics.durationSec >= 1.5;
    const looksLikeDance = params.metrics.motionEnergy > 0.65 && params.metrics.durationSec >= 3.0;
    matched = looksLikeIdle
      ? {
          pattern: /.*/,
          category: 'idle',
          mood: 'neutral',
          label: cleanName,
          isLoop: true,
          keywords: ['reposo', 'idle'],
        }
      : looksLikeDance
        ? {
            pattern: /.*/,
            category: 'dance',
            mood: 'happy',
            label: cleanName,
            isLoop: params.metrics.seamlessLoopScore >= 0.72,
            keywords: ['baile', 'baila'],
          }
        : {
            pattern: /.*/,
            category: 'gesture',
            mood: 'happy',
            label: cleanName,
            isLoop: params.metrics.seamlessLoopScore >= 0.9 && params.metrics.durationSec >= 2.0,
            keywords: cleanName
              .toLowerCase()
              .split(/\s+/)
              .filter((w) => w.length >= 3)
              .slice(0, 4),
          };
  }

  return {
    id: `anim_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    name: cleanName,
    label: matched.label === cleanName ? cleanName : `${matched.label} (${cleanName})`.slice(0, 44),
    fileName: params.fileName,
    folderPath: params.folderPath || undefined,
    format: params.format,
    sizeBytes: params.sizeBytes,
    durationSec: params.metrics.durationSec,
    trackCount: params.metrics.trackCount,
    motionEnergy: params.metrics.motionEnergy,
    seamlessLoopScore: params.metrics.seamlessLoopScore,
    category: matched.category,
    moment: categoryToMoment(matched.category),
    triggerWhen: defaultTriggerWhen(matched.category),
    fadeSec: computeOptimalFadeSec(matched.category, params.metrics.motionEnergy),
    mood: matched.mood,
    keywords: matched.keywords,
    isLoop:
      matched.category === 'idle' ||
      matched.category === 'talking' ||
      matched.category === 'walk'
        ? true
        : matched.category === 'sit'
          ? params.metrics.seamlessLoopScore >= 0.8
          : matched.isLoop || params.metrics.seamlessLoopScore >= 0.95,
    aiAnalyzed: false,
    addedAt: Date.now(),
  };
}

function normalizeTextSimple(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

/**
 * Local AI animation selector: chooses the most natural VRM animation for
 * offline / Qwen2.5 replies, pose changes, and fallback when cloud returns none.
 */
export function pickBestLocalAnimation(
  animations: StoredAnimationMeta[],
  context: {
    message?: string;
    reply?: string;
    mood: CompanionMood;
    suggestedPose?: AvatarPose;
  },
): StoredAnimationMeta | null {
  if (animations.length === 0) return null;

  const userNorm = normalizeTextSimple(context.message || '');
  const replyNorm = normalizeTextSimple(context.reply || '');
  const combined = `${userNorm} ${replyNorm}`.trim();

  // Direct pose override
  if (context.suggestedPose === 'sitting') {
    const sit = animations.find((a) => a.category === 'sit');
    if (sit) return sit;
  }
  if (context.suggestedPose === 'walking') {
    const walk = animations.find((a) => a.category === 'walk');
    if (walk) return walk;
  }
  if (context.suggestedPose === 'waving') {
    if (/\b(baila|bailar|baile|ritmo)\b/.test(userNorm)) {
      const dance = animations.find((a) => a.category === 'dance');
      if (dance) return dance;
    }
    const greet = animations.find((a) => a.category === 'greeting');
    if (greet) return greet;
  }
  if (context.suggestedPose === 'curious') {
    const cur = animations.find((a) => a.category === 'curious');
    if (cur) return cur;
  }

  let best: StoredAnimationMeta | null = null;
  let bestScore = 0;

  for (const anim of animations) {
    // Don't actively "trigger" ambient idle or automatic speech clips as one-shot gestures
    if (anim.category === 'idle' || anim.category === 'talking') continue;
    let score = 0;

    for (const kw of anim.keywords) {
      const k = normalizeTextSimple(kw);
      if (!k || k.length < 2) continue;
      if (userNorm.includes(k)) score += 6;
      else if (replyNorm.includes(k)) score += 4;
    }

    if (anim.triggerWhen) {
      const whenWords = normalizeTextSimple(anim.triggerWhen)
        .split(/\s+/)
        .filter((w) => w.length >= 5);
      for (const w of whenWords) {
        if (combined.includes(w)) score += 1.5;
      }
    }

    if (anim.mood === context.mood && context.mood !== 'neutral') {
      score += 3;
    }
    if (/\b(baila|bailar|baile|musica|ritmo)\b/.test(combined) && anim.category === 'dance') score += 8;
    if (/\b(sienta|sentada|sentarte|descansa)\b/.test(combined) && anim.category === 'sit') score += 8;
    if (/\b(camina|pasea|paseo|anda)\b/.test(combined) && anim.category === 'walk') score += 8;
    if (/\b(saluda|hola|adios|nos vemos|chao)\b/.test(combined) && anim.category === 'greeting') score += 7;
    if ((combined.includes('gracias') || combined.includes('perdon')) && anim.category === 'gesture') {
      score += 5;
    }
    if (anim.category === context.mood) score += 2.5;

    if (score > bestScore) {
      bestScore = score;
      best = anim;
    }
  }

  // Require a meaningful match so random gestures never feel robotic
  return bestScore >= 3 ? best : null;
}
