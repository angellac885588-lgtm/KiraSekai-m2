import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { getAnimationBlob, type StoredAnimationMeta } from '../lib/animationStore';
import type { ARTouchEvent } from '../lib/arInteractions';
import { LocalHandPresenceTracker, type HandRegionBox } from '../lib/handPresenceTracker';
import type { CompanionId, CompanionMood } from '../lib/types';
import {
  buildAnimeCompanion,
  type AnimeCompanionRig,
  type AvatarPose,
} from '../three/buildAnimeCompanion';
import { loadVRMAnimationClip } from '../three/loadVRMAnimation';
import { loadVRMAvatar, type VRMAvatarController } from '../three/loadVRMAvatar';

export interface ARTransform {
  x: number; // world X offset along floor (-1.3..1.3)
  y: number; // fine vertical floor offset (-0.55..0.35), normally 0 in AR
  z?: number; // world depth offset along floor (-1.8..1.2; negative = closer, positive = farther)
  scale: number; // 0.55..1.75
  rotY?: number; // world Y rotation in radians (free 360° AR turn!)
}

export interface AnimationCommand {
  id: string;
  nonce: number;
  isLoop?: boolean;
  queue?: Array<{ id: string; isLoop?: boolean; holdMs?: number }>;
}

export interface CameraCommand {
  kind: 'zoomIn' | 'zoomOut' | 'top' | 'reset';
  nonce: number;
}

export interface ARXRController {
  start: () => Promise<boolean>;
  stop: () => void;
}

interface XRLikeSession extends EventTarget {
  end: () => Promise<void>;
}

interface XRLikeSystem {
  isSessionSupported: (mode: string) => Promise<boolean>;
  requestSession: (mode: string, options?: Record<string, unknown>) => Promise<XRLikeSession>;
}

interface ARCompanionCanvasProps {
  companionId: CompanionId;
  mood: CompanionMood;
  pose: AvatarPose;
  speakingLevelRef: React.MutableRefObject<number>;
  transform: ARTransform;
  placementMode: boolean;
  worldAnchorEnabled?: boolean;
  followMode?: boolean;
  arViewMode?: 'world' | 'orbit';
  cameraCommand?: CameraCommand | null;
  recenterNonce?: number;
  cameraVideoRef?: React.RefObject<HTMLVideoElement | null>;
  cameraActive?: boolean;
  xrControllerRef?: React.MutableRefObject<ARXRController | null>;
  onXrActiveChange?: (active: boolean) => void;
  vrmBlob: Blob | null;
  animations?: StoredAnimationMeta[];
  animationCommand?: AnimationCommand | null;
  onVrmLoadingChange?: (loading: boolean) => void;
  onVrmError?: (error: string | null) => void;
  onChangeTransform: (next: ARTransform) => void;
  onRequestOrbitMode?: () => void;
  onTapAvatar?: () => void;
  onTouchInteract?: (event: ARTouchEvent) => void;
}

// Pre-allocated math helpers (zero per-frame GC inside render loop)
const _worldUp = new THREE.Vector3(0, 1, 0);
const _zee = new THREE.Vector3(0, 0, 1);
const _q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)); // -PI/2 around X
const _q0 = new THREE.Quaternion();
const _qDevice = new THREE.Quaternion();
const _qYawCal = new THREE.Quaternion();
const _qOrbitOffset = new THREE.Quaternion();
const _eulerDevice = new THREE.Euler();
const _forwardVec = new THREE.Vector3();
const _projVec = new THREE.Vector3();
const _rayNdc = new THREE.Vector2();
const _targetColor = new THREE.Color();
const _keyBaseColor = new THREE.Color(0xfff1dc);
const _hemiSkyBase = new THREE.Color(0xf3f5ff);
const _linAcc = new THREE.Vector3();
const _worldAcc = new THREE.Vector3();
const _xrCamPos = new THREE.Vector3();
const _xrCamDir = new THREE.Vector3();

const AR_CAM_HEIGHT = 1.24; // Typical handheld smartphone chest/eye height above floor
const AR_DEFAULT_DIST = 2.9; // Balanced full-body framing leaving clear headroom below top HUD

function getScreenOrientationRad(): number {
  if (typeof window === 'undefined') return 0;
  const angle =
    typeof window.screen?.orientation?.angle === 'number'
      ? window.screen.orientation.angle
      : typeof (window as unknown as { orientation?: number }).orientation === 'number'
        ? (window as unknown as { orientation: number }).orientation
        : 0;
  return THREE.MathUtils.degToRad(angle || 0);
}

/**
 * Gimbal-lock-free quaternion conversion matching Three.js DeviceOrientationControls:
 * Transforms phone (alpha, beta, gamma) + screen rotation into a Three.js camera quaternion.
 */
function computeDeviceQuaternion(
  alphaDeg: number,
  betaDeg: number,
  gammaDeg: number,
  screenOrientRad: number,
  out: THREE.Quaternion,
): THREE.Quaternion {
  const alpha = THREE.MathUtils.degToRad(alphaDeg);
  const beta = THREE.MathUtils.degToRad(betaDeg);
  const gamma = THREE.MathUtils.degToRad(gammaDeg);
  _eulerDevice.set(beta, alpha, -gamma, 'YXZ');
  out.setFromEuler(_eulerDevice);
  out.multiply(_q1);
  out.multiply(_q0.setFromAxisAngle(_zee, -screenOrientRad));
  return out;
}

function createFloorGridTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const cx = size / 2;
    const cy = size / 2;

    // Soft translucent fill gradient for instant floor-plane depth reading
    const fill = ctx.createRadialGradient(cx, cy, 18, cx, cy, 245);
    fill.addColorStop(0, 'rgba(108, 229, 136, 0.16)');
    fill.addColorStop(0.55, 'rgba(108, 229, 136, 0.08)');
    fill.addColorStop(1, 'rgba(108, 229, 136, 0)');
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, size, size);

    // Subtle crisp perspective grid lines masked radially
    ctx.save();
    const maskGrad = ctx.createRadialGradient(cx, cy, 20, cx, cy, 236);
    maskGrad.addColorStop(0, 'rgba(255,255,255,0.9)');
    maskGrad.addColorStop(0.68, 'rgba(255,255,255,0.55)');
    maskGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = 'rgba(215, 255, 226, 0.52)';
    ctx.lineWidth = 2;
    const step = 48;
    for (let x = cx % step; x < size; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, size);
      ctx.stroke();
    }
    for (let y = cy % step; y < size; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = maskGrad;
    ctx.fillRect(0, 0, size, size);
    ctx.restore();

    // Crisp outer target rings & directional front indicator
    ctx.strokeStyle = 'rgba(108, 229, 136, 0.92)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, cy, 108, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.arc(cx, cy, 146, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Forward chevron pointing toward camera (+Z in texture top->bottom orientation)
    ctx.fillStyle = 'rgba(108, 229, 136, 0.95)';
    ctx.beginPath();
    ctx.moveTo(cx, cy + 132);
    ctx.lineTo(cx - 13, cy + 114);
    ctx.lineTo(cx + 13, cy + 114);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  tex.needsUpdate = true;
  return tex;
}

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export const ARCompanionCanvas: React.FC<ARCompanionCanvasProps> = ({
  companionId,
  mood,
  pose,
  speakingLevelRef,
  transform,
  placementMode,
  worldAnchorEnabled = false,
  followMode = false,
  arViewMode = 'world',
  cameraCommand = null,
  recenterNonce = 0,
  cameraVideoRef,
  cameraActive = false,
  xrControllerRef,
  onXrActiveChange,
  vrmBlob,
  animations = [],
  animationCommand = null,
  onVrmLoadingChange,
  onVrmError,
  onChangeTransform,
  onRequestOrbitMode,
  onTapAvatar,
  onTouchInteract,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const avatarGroupRef = useRef<THREE.Group | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const xrSessionRef = useRef<XRLikeSession | null>(null);
  const xrActiveRef = useRef<boolean>(false);
  const xrNeedsPlaceRef = useRef<boolean>(false);
  const xrAnchorPosRef = useRef<THREE.Vector3>(new THREE.Vector3(0, 0, -1.8));
  const xrAnchorRotYRef = useRef<number>(0);
  const onXrActiveChangeRef = useRef(onXrActiveChange);
  const proceduralRigRef = useRef<AnimeCompanionRig | null>(null);
  const vrmCtrlRef = useRef<VRMAvatarController | null>(null);
  const clipCacheRef = useRef<Map<string, THREE.AnimationClip>>(new Map());
  const [vrmReadyTick, setVrmReadyTick] = React.useState(0);

  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const raycasterRef = useRef<THREE.Raycaster>(new THREE.Raycaster());
  const handTrackerRef = useRef<LocalHandPresenceTracker | null>(null);
  const lastHandInspectAtRef = useRef<number>(0);
  const lightSampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastLightSampleAtRef = useRef<number>(0);
  const lastTransformEmitAtRef = useRef<number>(0);
  const pointerRectRef = useRef<DOMRect | null>(null);
  const ambientEstimateRef = useRef({
    luma: 0.56,
    r: 1.0,
    g: 0.98,
    b: 0.95,
    smoothLuma: 0.56,
    smoothR: 1.0,
    smoothG: 0.98,
    smoothB: 0.95,
  });
  const cheekToggleRef = useRef<'surprised' | 'angry'>('surprised');
  const gyroRef = useRef<{
    hasReading: boolean;
    needsCalibrate: boolean;
    alpha: number;
    beta: number;
    gamma: number;
    screenOrient: number;
    baseYaw: number;
    baseCalPitch: number;
    baseCamY: number;
    baseAlpha: number;
    baseBeta: number;
    smoothQuat: THREE.Quaternion;
    hasSmoothQuat: boolean;
    manualOrbitYaw: number;
    manualOrbitPitch: number;
    offsetYaw: number;
    offsetPitch: number;
    targetDist: number;
    currentDist: number;
  }>({
    hasReading: false,
    needsCalibrate: true,
    alpha: 0,
    beta: 80,
    gamma: 0,
    screenOrient: 0,
    baseYaw: 0,
    baseCalPitch: -0.18,
    baseCamY: AR_CAM_HEIGHT,
    baseAlpha: 0,
    baseBeta: 80,
    smoothQuat: new THREE.Quaternion(),
    hasSmoothQuat: false,
    manualOrbitYaw: 0,
    manualOrbitPitch: 0.16,
    offsetYaw: 0,
    offsetPitch: 0.16,
    targetDist: AR_DEFAULT_DIST,
    currentDist: AR_DEFAULT_DIST,
  });
  // Inertial translation estimator (meters walked via DeviceMotionEvent + ZUPT drift rejection)
  const motionRef = useRef<{
    walkPos: THREE.Vector3;
    walkVel: THREE.Vector3;
    grav: THREE.Vector3;
    hasGrav: boolean;
    lastAt: number;
    stillMs: number;
  }>({
    walkPos: new THREE.Vector3(),
    walkVel: new THREE.Vector3(),
    grav: new THREE.Vector3(0, -9.81, 0),
    hasGrav: false,
    lastAt: 0,
    stillMs: 0,
  });

  const [touchGlow, setTouchGlow] = useState<{
    x: number;
    y: number;
    kind: 'pat' | 'pinch' | 'tap';
    id: number;
  } | null>(null);
  const touchGlowTimerRef = useRef<number | null>(null);

  const showTouchGlow = (clientX: number, clientY: number, kind: 'pat' | 'pinch' | 'tap') => {
    const rect = mountRef.current?.getBoundingClientRect();
    if (!rect) return;
    setTouchGlow({
      x: clientX - rect.left,
      y: clientY - rect.top,
      kind,
      id: Date.now() + Math.random(),
    });
    if (touchGlowTimerRef.current !== null) {
      window.clearTimeout(touchGlowTimerRef.current);
    }
    touchGlowTimerRef.current = window.setTimeout(() => {
      setTouchGlow(null);
      touchGlowTimerRef.current = null;
    }, kind === 'pat' ? 620 : 520);
  };

  useEffect(() => {
    return () => {
      if (touchGlowTimerRef.current !== null) {
        window.clearTimeout(touchGlowTimerRef.current);
      }
    };
  }, []);

  const stateRef = useRef({
    mood,
    pose,
    transform,
    placementMode,
    worldAnchorEnabled,
    followMode,
    arViewMode,
    cameraActive,
    companionId,
    pointerX: 0,
    pointerY: 0,
  });

  useEffect(() => {
    stateRef.current.mood = mood;
    stateRef.current.pose = pose;
    stateRef.current.transform = transform;
    stateRef.current.placementMode = placementMode;
    stateRef.current.worldAnchorEnabled = worldAnchorEnabled;
    stateRef.current.followMode = followMode;
    stateRef.current.arViewMode = arViewMode;
    stateRef.current.cameraActive = cameraActive;
    stateRef.current.companionId = companionId;
  }, [mood, pose, transform, placementMode, worldAnchorEnabled, followMode, arViewMode, cameraActive, companionId]);

  const onRequestOrbitModeRef = useRef(onRequestOrbitMode);
  useEffect(() => {
    onRequestOrbitModeRef.current = onRequestOrbitMode;
  }, [onRequestOrbitMode]);
  useEffect(() => {
    onXrActiveChangeRef.current = onXrActiveChange;
  }, [onXrActiveChange]);

  // Execute one-shot camera zoom / top-down / reset commands smoothly
  const lastCamCmdNonceRef = useRef<number>(0);
  useEffect(() => {
    if (!cameraCommand || cameraCommand.nonce <= lastCamCmdNonceRef.current) return;
    lastCamCmdNonceRef.current = cameraCommand.nonce;
    const g = gyroRef.current;
    if (cameraCommand.kind === 'zoomIn') {
      g.targetDist = THREE.MathUtils.clamp(g.targetDist * 0.78, 0.88, 4.5);
    } else if (cameraCommand.kind === 'zoomOut') {
      g.targetDist = THREE.MathUtils.clamp(g.targetDist * 1.28, 0.88, 4.5);
    } else if (cameraCommand.kind === 'top') {
      // Smooth bird's-eye overhead camera angle right above her head!
      g.manualOrbitPitch = 1.32;
      g.targetDist = THREE.MathUtils.clamp(g.targetDist, 1.95, 2.95);
    } else if (cameraCommand.kind === 'reset') {
      g.targetDist = AR_DEFAULT_DIST;
      g.manualOrbitYaw = 0;
      g.manualOrbitPitch = 0.16;
      g.offsetYaw = 0;
      g.offsetPitch = 0.16;
      g.needsCalibrate = true;
      g.hasSmoothQuat = false;
      const m = motionRef.current;
      m.walkPos.set(0, 0, 0);
      m.walkVel.set(0, 0, 0);
      m.stillMs = 0;
      m.lastAt = 0;
      if (xrActiveRef.current) {
        xrNeedsPlaceRef.current = true;
      }
    }
  }, [cameraCommand]);

  // Recenter gyroscope anchor heading & reset camera straight in front on Home / Usar este lugar / Centrar giro
  // Note: intentionally NOT depending on arViewMode so switching AR Fija <-> Órbita never snaps her spot!
  useEffect(() => {
    const g = gyroRef.current;
    g.needsCalibrate = true;
    g.offsetYaw = 0;
    g.offsetPitch = 0.16;
    g.manualOrbitYaw = 0;
    g.manualOrbitPitch = 0.16;
    g.hasSmoothQuat = false;
    const m = motionRef.current;
    m.walkPos.set(0, 0, 0);
    m.walkVel.set(0, 0, 0);
    m.stillMs = 0;
    m.lastAt = 0;
    if (xrActiveRef.current) {
      xrNeedsPlaceRef.current = true;
    }
    handTrackerRef.current?.reset();
  }, [recenterNonce, worldAnchorEnabled]);

  useEffect(() => {
    if (!worldAnchorEnabled || typeof window === 'undefined') return;
    // Use smooth relative gyroscope `deviceorientation` ONLY (avoid `deviceorientationabsolute`,
    // which switches coordinate frames mid-session and jumps wildly near indoor metal/appliances!).
    const onOrientation = (e: DeviceOrientationEvent) => {
      if (xrActiveRef.current) return;
      if (e.alpha === null || !Number.isFinite(e.alpha)) return;
      const g = gyroRef.current;
      g.alpha = e.alpha;
      g.beta = e.beta !== null && Number.isFinite(e.beta) ? e.beta : 80;
      g.gamma = e.gamma !== null && Number.isFinite(e.gamma) ? e.gamma : 0;
      g.screenOrient = getScreenOrientationRad();
      g.hasReading = true;
      if (g.needsCalibrate) {
        computeDeviceQuaternion(g.alpha, g.beta, g.gamma, g.screenOrient, _qDevice);
        _forwardVec.set(0, 0, -1).applyQuaternion(_qDevice);
        g.baseYaw = Math.atan2(_forwardVec.x, -_forwardVec.z);
        const calPitch = Math.asin(THREE.MathUtils.clamp(_forwardVec.y, -0.82, 0.55));
        g.baseCalPitch = calPitch;
        const placedDist = Math.max(1.2, g.targetDist - (stateRef.current.transform.z ?? 0));
        g.baseCamY = THREE.MathUtils.clamp(0.76 - Math.tan(calPitch) * placedDist, 0.78, 3.8);
        g.baseAlpha = g.alpha;
        g.baseBeta = g.beta;
        g.needsCalibrate = false;
      }
    };
    const onMotion = (e: DeviceMotionEvent) => {
      if (xrActiveRef.current || stateRef.current.placementMode) return;
      const g = gyroRef.current;
      if (!g.hasReading) return;
      const m = motionRef.current;
      const now = performance.now();
      if (m.lastAt === 0) {
        m.lastAt = now;
        return;
      }
      const dt = Math.min(0.08, Math.max(0.004, (now - m.lastAt) / 1000));
      m.lastAt = now;

      const acc = e.acceleration;
      const inc = e.accelerationIncludingGravity;
      let ax = 0;
      let ay = 0;
      let az = 0;
      if (
        acc &&
        acc.x !== null &&
        acc.y !== null &&
        acc.z !== null &&
        Number.isFinite(acc.x) &&
        Number.isFinite(acc.y) &&
        Number.isFinite(acc.z) &&
        (Math.abs(acc.x) + Math.abs(acc.y) + Math.abs(acc.z) > 0.001)
      ) {
        ax = acc.x;
        ay = acc.y;
        az = acc.z;
      } else if (
        inc &&
        inc.x !== null &&
        inc.y !== null &&
        inc.z !== null &&
        Number.isFinite(inc.x) &&
        Number.isFinite(inc.y) &&
        Number.isFinite(inc.z)
      ) {
        if (!m.hasGrav) {
          m.grav.set(inc.x, inc.y, inc.z);
          m.hasGrav = true;
          return;
        }
        const alphaG = 0.86;
        m.grav.x = alphaG * m.grav.x + (1 - alphaG) * inc.x;
        m.grav.y = alphaG * m.grav.y + (1 - alphaG) * inc.y;
        m.grav.z = alphaG * m.grav.z + (1 - alphaG) * inc.z;
        ax = inc.x - m.grav.x;
        ay = inc.y - m.grav.y;
        az = inc.z - m.grav.z;
      } else {
        return;
      }

      // Reject wrist rotation/tilt spikes so bending down or panning never injects fake meters
      const rr = e.rotationRate;
      const rotSpeed = rr
        ? Math.abs(rr.alpha ?? 0) + Math.abs(rr.beta ?? 0) + Math.abs(rr.gamma ?? 0)
        : 0;
      if (rotSpeed > 28) {
        m.stillMs = 0;
        m.walkVel.multiplyScalar(Math.exp(-8 * dt));
        return;
      }

      // Dead-zone + spike rejection so hand tremor or standing still never drifts
      const mag = Math.hypot(ax, ay, az);
      if (mag < 0.42) {
        m.stillMs += dt * 1000;
        const damp = Math.exp(-6.5 * dt);
        m.walkVel.multiplyScalar(damp);
        if (m.stillMs > 120) {
          m.walkVel.set(0, 0, 0);
        }
      } else {
        m.stillMs = 0;
        _linAcc.set(
          THREE.MathUtils.clamp(ax, -5.0, 5.0),
          THREE.MathUtils.clamp(ay, -5.0, 5.0),
          THREE.MathUtils.clamp(az, -5.0, 5.0),
        );
        // Project device linear acceleration strictly onto horizontal calibrated floor plane (XZ)
        // Locking Y=0 prevents tilting down at tables/chairs from shooting her off-screen vertically
        computeDeviceQuaternion(g.alpha, g.beta, g.gamma, g.screenOrient, _qDevice);
        _qYawCal.setFromAxisAngle(_worldUp, g.baseYaw);
        _qDevice.premultiply(_qYawCal);
        _worldAcc.copy(_linAcc).applyQuaternion(_qDevice);
        _worldAcc.y = 0;

        // W3C DeviceMotion acceleration points in direction of physical motion in device frame
        // (walking forward along camera -Z gives negative world Z, reducing camZ -> real zoom IN)
        m.walkVel.x += _worldAcc.x * dt * 1.15;
        m.walkVel.z += _worldAcc.z * dt * 1.15;
        const damp = Math.exp(-4.2 * dt);
        m.walkVel.x *= damp;
        m.walkVel.y = 0;
        m.walkVel.z *= damp;
        m.walkVel.x = THREE.MathUtils.clamp(m.walkVel.x, -1.25, 1.25);
        m.walkVel.z = THREE.MathUtils.clamp(m.walkVel.z, -1.25, 1.25);
      }

      // Clamp horizontal displacement inside safe room bounds so fallback mode never jumps behind her back
      m.walkPos.x = THREE.MathUtils.clamp(m.walkPos.x + m.walkVel.x * dt, -2.4, 2.4);
      m.walkPos.y = 0;
      m.walkPos.z = THREE.MathUtils.clamp(m.walkPos.z + m.walkVel.z * dt, -1.65, 2.1);
    };
    const onScreenOrient = () => {
      gyroRef.current.screenOrient = getScreenOrientationRad();
    };
    window.addEventListener('deviceorientation', onOrientation, true);
    window.addEventListener('devicemotion', onMotion, true);
    window.addEventListener('orientationchange', onScreenOrient);
    return () => {
      window.removeEventListener('deviceorientation', onOrientation, true);
      window.removeEventListener('devicemotion', onMotion, true);
      window.removeEventListener('orientationchange', onScreenOrient);
    };
  }, [worldAnchorEnabled]);

  useEffect(() => {
    if (proceduralRigRef.current) {
      proceduralRigRef.current.setCompanion(companionId);
    }
  }, [companionId]);

  const onChangeRef = useRef(onChangeTransform);
  const onTapRef = useRef(onTapAvatar);
  const onTouchInteractRef = useRef(onTouchInteract);
  const onVrmLoadingRef = useRef(onVrmLoadingChange);
  const onVrmErrorRef = useRef(onVrmError);
  useEffect(() => {
    onChangeRef.current = onChangeTransform;
    onTapRef.current = onTapAvatar;
    onTouchInteractRef.current = onTouchInteract;
    onVrmLoadingRef.current = onVrmLoadingChange;
    onVrmErrorRef.current = onVrmError;
  }, [onChangeTransform, onTapAvatar, onTouchInteract, onVrmLoadingChange, onVrmError]);

  // Swap between procedural anime companion and custom uploaded .vrm avatar cleanly
  useEffect(() => {
    const group = avatarGroupRef.current;
    const procedural = proceduralRigRef.current;
    if (!group || !procedural) return;

    let cancelled = false;

    const clearActiveVRM = () => {
      clipCacheRef.current.clear();
      if (vrmCtrlRef.current) {
        group.remove(vrmCtrlRef.current.root);
        vrmCtrlRef.current.dispose();
        vrmCtrlRef.current = null;
      }
    };

    if (!vrmBlob) {
      clearActiveVRM();
      setVrmReadyTick((t) => t + 1);
      procedural.root.visible = true;
      onVrmErrorRef.current?.(null);
      onVrmLoadingRef.current?.(false);
      return;
    }

    onVrmLoadingRef.current?.(true);
    onVrmErrorRef.current?.(null);

    void loadVRMAvatar(vrmBlob)
      .then((ctrl) => {
        if (cancelled) {
          ctrl.dispose();
          return;
        }
        clearActiveVRM();
        procedural.root.visible = false;
        vrmCtrlRef.current = ctrl;
        setVrmReadyTick((t) => t + 1);
        group.add(ctrl.root);
        onVrmLoadingRef.current?.(false);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('VRM load error:', err);
        clearActiveVRM();
        setVrmReadyTick((t) => t + 1);
        procedural.root.visible = true;
        onVrmErrorRef.current?.(
          err instanceof Error
            ? err.message
            : 'No se pudo cargar el archivo VRM. Verifica que sea un modelo válido.',
        );
        onVrmLoadingRef.current?.(false);
      });

    return () => {
      cancelled = true;
    };
  }, [vrmBlob]);

  const loadingClipsRef = useRef<Map<string, Promise<THREE.AnimationClip | null>>>(new Map());
  const lastHandledNonceRef = useRef<number>(0);
  const actionLoadingRef = useRef<boolean>(false);

  // Preload idle, talking, and gently warm action clips onto the active VRM so actions start instantaneously
  useEffect(() => {
    const ctrl = vrmCtrlRef.current;
    if (!ctrl || !vrmBlob) return;
    let cancelled = false;
    let bgTimer: number | null = null;
    loadingClipsRef.current.clear();

    const loadCachedClip = (meta: StoredAnimationMeta): Promise<THREE.AnimationClip | null> => {
      const existing = clipCacheRef.current.get(meta.id);
      if (existing) return Promise.resolve(existing);
      const inFlight = loadingClipsRef.current.get(meta.id);
      if (inFlight) return inFlight;

      const task = (async () => {
        const blob = await getAnimationBlob(meta.id);
        if (!blob || cancelled || vrmCtrlRef.current !== ctrl) return null;
        try {
          const clip = await loadVRMAnimationClip(blob, meta.format, ctrl.vrm, meta.id);
          if (cancelled || vrmCtrlRef.current !== ctrl) return null;
          if (clip.tracks.length === 0) return null;
          clipCacheRef.current.set(meta.id, clip);
          return clip;
        } catch (err) {
          console.warn('No se pudo cargar animación:', meta.fileName, err);
          return null;
        } finally {
          loadingClipsRef.current.delete(meta.id);
        }
      })();
      loadingClipsRef.current.set(meta.id, task);
      return task;
    };

    void (async () => {
      const idleMetas = animations.filter((a) => a.category === 'idle').slice(0, 6);
      const idleLoaded: Array<{
        id: string;
        clip: THREE.AnimationClip;
        fadeSec?: number;
        seamlessLoopScore?: number;
      }> = [];
      for (const meta of idleMetas) {
        const clip = await loadCachedClip(meta);
        if (clip) {
          idleLoaded.push({
            id: meta.id,
            clip,
            fadeSec: meta.fadeSec,
            seamlessLoopScore: meta.seamlessLoopScore,
          });
        }
      }
      if (!cancelled && vrmCtrlRef.current === ctrl) {
        ctrl.setIdleClips(idleLoaded);
      }

      const talkingMetas = animations.filter((a) => a.category === 'talking').slice(0, 4);
      const talkingLoaded: Array<{
        id: string;
        clip: THREE.AnimationClip;
        fadeSec?: number;
        seamlessLoopScore?: number;
      }> = [];
      for (const meta of talkingMetas) {
        const clip = await loadCachedClip(meta);
        if (clip) {
          talkingLoaded.push({
            id: meta.id,
            clip,
            fadeSec: meta.fadeSec,
            seamlessLoopScore: meta.seamlessLoopScore,
          });
        }
      }
      if (!cancelled && vrmCtrlRef.current === ctrl) {
        ctrl.setTalkingClips(talkingLoaded);
      }

      // Gently warm remaining posture/greeting/action clips one at a time ONLY during calm idle pauses
      // so background parsing never competes with active speech or requested actions on Android!
      const alreadyQueued = new Set([
        ...idleMetas.map((m) => m.id),
        ...talkingMetas.map((m) => m.id),
      ]);
      const isMobile =
        typeof window !== 'undefined' &&
        window.matchMedia('(pointer: coarse)').matches;
      const maxWarmBytes = isMobile ? 4 * 1024 * 1024 : 8 * 1024 * 1024;
      const priorityRank = (cat: string) =>
        cat === 'sit' ? 0 : cat === 'walk' ? 1 : cat === 'greeting' ? 2 : cat === 'gesture' ? 3 : 4;
      const actionQueue = animations
        .filter((a) => !alreadyQueued.has(a.id) && !clipCacheRef.current.has(a.id) && a.sizeBytes <= maxWarmBytes)
        .sort((a, b) => priorityRank(a.category) - priorityRank(b.category))
        .slice(0, isMobile ? 12 : 20);

      let idx = 0;
      const warmNext = () => {
        if (cancelled || vrmCtrlRef.current !== ctrl || idx >= actionQueue.length) return;
        const busyNow =
          document.hidden ||
          actionLoadingRef.current ||
          speakingLevelRef.current > 0.03 ||
          Boolean(vrmCtrlRef.current?.isHighActivity());
        if (busyNow) {
          bgTimer = window.setTimeout(warmNext, 900);
          return;
        }
        const nextMeta = actionQueue[idx++];
        void loadCachedClip(nextMeta).then(() => {
          if (!cancelled && vrmCtrlRef.current === ctrl) {
            bgTimer = window.setTimeout(warmNext, isMobile ? 950 : 350);
          }
        });
      };
      if (actionQueue.length > 0 && !cancelled) {
        bgTimer = window.setTimeout(warmNext, isMobile ? 1200 : 500);
      }
    })();

    return () => {
      cancelled = true;
      if (bgTimer !== null) window.clearTimeout(bgTimer);
    };
  }, [animations, vrmBlob, vrmReadyTick]);

  // Execute AI-selected or user-previewed animations (including smooth multi-step sequences like walk -> sit)
  useEffect(() => {
    const ctrl = vrmCtrlRef.current;
    if (!ctrl || !animationCommand) return;
    // Guard against re-running an old animationCommand when animations metadata updates
    if (animationCommand.nonce <= lastHandledNonceRef.current) return;

    const steps = [
      { id: animationCommand.id, isLoop: animationCommand.isLoop, holdMs: undefined as number | undefined },
      ...(animationCommand.queue ?? []),
    ].filter((step) => animations.some((a) => a.id === step.id));
    if (steps.length === 0) return;
    lastHandledNonceRef.current = animationCommand.nonce;

    let cancelled = false;
    let seqTimer: number | null = null;

    const loadClipByMeta = async (meta: StoredAnimationMeta): Promise<THREE.AnimationClip | null> => {
      const existing = clipCacheRef.current.get(meta.id);
      if (existing) return existing;
      const pending = loadingClipsRef.current.get(meta.id);
      if (pending) return pending;
      const blob = await getAnimationBlob(meta.id);
      if (!blob || cancelled || vrmCtrlRef.current !== ctrl) return null;
      const loadTask = loadVRMAnimationClip(blob, meta.format, ctrl.vrm, meta.id)
        .then((parsed) => {
          if (parsed.tracks.length === 0) return null;
          if (vrmCtrlRef.current === ctrl) {
            clipCacheRef.current.set(meta.id, parsed);
          }
          return parsed;
        })
        .catch((err) => {
          console.warn('Error reproduciendo animación:', meta.fileName, err);
          return null;
        })
        .finally(() => {
          loadingClipsRef.current.delete(meta.id);
        });
      loadingClipsRef.current.set(meta.id, loadTask);
      return loadTask;
    };

    const runStep = async (stepIndex: number) => {
      if (cancelled || vrmCtrlRef.current !== ctrl || stepIndex >= steps.length) return;
      const step = steps[stepIndex];
      const meta = animations.find((a) => a.id === step.id);
      if (!meta) return;

      actionLoadingRef.current = true;
      let clip: THREE.AnimationClip | null = null;
      try {
        clip = await loadClipByMeta(meta);
      } finally {
        actionLoadingRef.current = false;
      }
      if (cancelled || vrmCtrlRef.current !== ctrl || !clip || clip.tracks.length === 0) {
        if (stepIndex + 1 < steps.length) {
          void runStep(stepIndex + 1);
        }
        return;
      }

      const isLast = stepIndex === steps.length - 1;
      const isPosture = meta.category === 'sit' || meta.category === 'walk';
      const isSitTransition = meta.category === 'sit' && meta.seamlessLoopScore < 0.8;
      const effectiveLoop = isSitTransition ? false : (step.isLoop ?? meta.isLoop);
      ctrl.playClip(meta.id, clip, {
        isLoop: isLast ? effectiveLoop : meta.category === 'walk' ? true : false,
        isIdle: meta.category === 'idle',
        isTalking: meta.category === 'talking',
        isPosture,
        holdWhenFinished:
          isLast && (isSitTransition || (meta.category === 'sit' && !effectiveLoop)),
        fadeDuration:
          meta.category === 'sit'
            ? Math.min(meta.fadeSec ?? 0.36, 0.36)
            : (meta.fadeSec ?? 0.7),
        seamlessLoopScore: meta.seamlessLoopScore,
      });

      if (!isLast) {
        // Preload the next step in the sequence quietly while the current step plays
        const nextMeta = animations.find((a) => a.id === steps[stepIndex + 1].id);
        if (nextMeta && !clipCacheRef.current.has(nextMeta.id)) {
          void loadClipByMeta(nextMeta);
        }
        const defaultHoldMs =
          meta.category === 'walk'
            ? 2800
            : Math.max(1200, Math.min(4200, Math.round((clip.duration || 2.2) * 1000) - 550));
        const holdMs = step.holdMs ?? defaultHoldMs;
        seqTimer = window.setTimeout(() => {
          void runStep(stepIndex + 1);
        }, holdMs);
      }
    };

    void runStep(0);

    return () => {
      cancelled = true;
      if (seqTimer !== null) window.clearTimeout(seqTimer);
    };
  }, [animationCommand, animations]);

  // Initialize stable WebGL renderer & animation loop once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();

    // Smartphone wide-angle FOV (~58°) so floor perspective matches real camera lenses with clean headroom
    const camera = new THREE.PerspectiveCamera(58, width / Math.max(1, height), 0.08, 45);
    camera.position.set(0, AR_CAM_HEIGHT, AR_DEFAULT_DIST);
    camera.lookAt(0, 0.78, 0);
    cameraRef.current = camera;

    const isMobileTouch =
      typeof window !== 'undefined' &&
      window.matchMedia('(pointer: coarse)').matches;
    const deviceMem =
      typeof navigator !== 'undefined'
        ? ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8)
        : 8;
    const isLowMemoryMobile = isMobileTouch && deviceMem <= 4;
    // Mobile GPUs double vertex/skinning cost when rendering a real-time shadow pass on animated VRMs.
    // Keep crisp contact shadow disc on mobile for smooth 60fps; enable full cast silhouette shadow on desktop!
    const enableDynamicShadows = !isSoftwareGl && !isMobileTouch;

    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: !isSoftwareGl && !isLowMemoryMobile,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = enableDynamicShadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const maxDpr = isSoftwareGl ? 1 : isLowMemoryMobile ? 1 : isMobileTouch ? 1.2 : 2;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    rendererRef.current = renderer;
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    // Raised cool-neutral ground bounce replaces a heavy extra 4th light on mobile while sculpting dark dresses
    const hemiLight = new THREE.HemisphereLight(0xf6f7ff, 0x908996, isMobileTouch ? 1.68 : 1.38);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e4, 1.72);
    keyLight.position.set(2.2, 4.4, 2.8);
    keyLight.castShadow = enableDynamicShadows;
    if (enableDynamicShadows) {
      keyLight.shadow.mapSize.width = 1024;
      keyLight.shadow.mapSize.height = 1024;
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 14;
      keyLight.shadow.camera.left = -2.2;
      keyLight.shadow.camera.right = 2.2;
      keyLight.shadow.camera.top = 2.4;
      keyLight.shadow.camera.bottom = -2.2;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.025;
      keyLight.shadow.radius = 3.5;
    }
    scene.add(keyLight);
    scene.add(keyLight.target);

    // Extra soft front bounce fill only on desktop (zero mobile shader cost)
    const fillLight = !isMobileTouch ? new THREE.DirectionalLight(0xeef2ff, 0.65) : null;
    if (fillLight) {
      fillLight.position.set(-0.6, 1.45, 3.4);
      scene.add(fillLight);
    }

    const rimLight = new THREE.DirectionalLight(0xcbe0ff, 1.08);
    rimLight.position.set(-2.4, 2.2, -2.5);
    scene.add(rimLight);

    // Unified transform group shared by both built-in companion and custom VRM
    const avatarGroup = new THREE.Group();
    avatarGroupRef.current = avatarGroup;
    scene.add(avatarGroup);

    const rig = buildAnimeCompanion(stateRef.current.companionId);
    if (enableDynamicShadows) {
      rig.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          const mat = obj.material as THREE.Material | undefined;
          if (
            mat?.side !== THREE.BackSide &&
            !(obj.geometry instanceof THREE.PlaneGeometry) &&
            !(obj.geometry instanceof THREE.CircleGeometry)
          ) {
            obj.castShadow = true;
            obj.receiveShadow = false;
          }
        }
      });
    }
    proceduralRigRef.current = rig;
    avatarGroup.add(rig.root);

    // Transparent real-world floor shadow catcher (desktop GPUs only; mobile uses crisp zero-cost contact disc)
    const floorShadowGeo = new THREE.PlaneGeometry(5.5, 5.5);
    const floorShadowMat = new THREE.ShadowMaterial({
      color: 0x05060b,
      opacity: 0.36,
      transparent: true,
      depthWrite: false,
    });
    const floorShadowMesh = new THREE.Mesh(floorShadowGeo, floorShadowMat);
    floorShadowMesh.rotation.x = -Math.PI / 2;
    floorShadowMesh.position.y = 0.001;
    floorShadowMesh.receiveShadow = enableDynamicShadows;
    floorShadowMesh.visible = enableDynamicShadows;
    floorShadowMesh.renderOrder = -2;
    scene.add(floorShadowMesh);

    // Perspective AR ground placement grid & reticle (shows true horizontal floor plane in placement mode)
    const floorGridTex = createFloorGridTexture(renderer);
    const floorGridGeo = new THREE.PlaneGeometry(2.35, 2.35);
    const floorGridMat = new THREE.MeshBasicMaterial({
      map: floorGridTex,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const placementRing = new THREE.Mesh(floorGridGeo, floorGridMat);
    placementRing.rotation.x = -Math.PI / 2;
    placementRing.position.y = 0.008;
    placementRing.visible = stateRef.current.placementMode;
    avatarGroup.add(placementRing);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    let contextLost = false;
    const onContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
    };
    const onContextRestored = () => {
      contextLost = false;
      lastTime = performance.now();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    const startTime = lastTime;

    const onVisibilityChange = () => {
      if (!document.hidden && !disposed) {
        lastTime = performance.now();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl.fenceSync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    let xrHitTestSource: { cancel: () => void } | null = null;
    let xrWaitHitFrames = 0;

    let lastRenderAt = 0;
    const tick = (_ts?: number, xrFrameRaw?: unknown) => {
      if (disposed) return;
      if (!xrActiveRef.current && (document.hidden || contextLost)) {
        frameId = window.setTimeout(tick, 220);
        return;
      }
      const now = performance.now();
      const s = stateRef.current;

      // On Android touch devices, pace calm idle rendering to ~30fps to save battery and prevent thermal throttling,
      // while ramping immediately to full 60fps when speaking, gesturing, walking, or dragging.
      const highActivity =
        xrActiveRef.current ||
        s.placementMode ||
        dragRef.current.active ||
        speakingLevelRef.current > 0.03 ||
        s.pose === 'waving' ||
        s.pose === 'walking' ||
        Boolean(vrmCtrlRef.current?.isHighActivity());
      if (!xrActiveRef.current && isMobileTouch && !isSoftwareGl && !highActivity && now - lastRenderAt < 32) {
        frameId = window.requestAnimationFrame(tick);
        return;
      }
      lastRenderAt = now;

      const rawDt = Math.max(0, Math.min(0.5, (now - lastTime) / 1000));
      const dt = Math.min(0.05, rawDt);
      const elapsed = (now - startTime) / 1000;
      lastTime = now;

      // Offline real-time ambient light estimation (ultra-tiny 8x6 readback every 750ms to prevent GPU stalls)
      const amb = ambientEstimateRef.current;
      if (s.cameraActive && cameraVideoRef?.current && now - lastLightSampleAtRef.current > 750) {
        lastLightSampleAtRef.current = now;
        const vid = cameraVideoRef.current;
        if (vid.readyState >= 2 && vid.videoWidth > 0 && vid.videoHeight > 0) {
          if (!lightSampleCanvasRef.current) {
            const c = document.createElement('canvas');
            c.width = 8;
            c.height = 6;
            lightSampleCanvasRef.current = c;
          }
          const ctx = lightSampleCanvasRef.current.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            try {
              ctx.drawImage(vid, 0, 0, 8, 6);
              const px = ctx.getImageData(0, 0, 8, 6).data;
              let sr = 0;
              let sg = 0;
              let sb = 0;
              const n = px.length / 4;
              for (let i = 0; i < px.length; i += 4) {
                sr += px[i];
                sg += px[i + 1];
                sb += px[i + 2];
              }
              const mr = sr / n / 255;
              const mg = sg / n / 255;
              const mb = sb / n / 255;
              const luma = THREE.MathUtils.clamp(0.299 * mr + 0.587 * mg + 0.114 * mb, 0.16, 0.92);
              const maxC = Math.max(0.08, mr, mg, mb);
              amb.luma = luma;
              amb.r = THREE.MathUtils.lerp(1.0, mr / maxC, 0.28);
              amb.g = THREE.MathUtils.lerp(1.0, mg / maxC, 0.28);
              amb.b = THREE.MathUtils.lerp(1.0, mb / maxC, 0.28);
            } catch {
              // ignore transient video frame errors
            }
          }
        }
      } else if (!s.cameraActive) {
        amb.luma = 0.56;
        amb.r = 1.0;
        amb.g = 0.98;
        amb.b = 0.95;
      }
      amb.smoothLuma = THREE.MathUtils.damp(amb.smoothLuma, amb.luma, 3.2, dt);
      amb.smoothR = THREE.MathUtils.damp(amb.smoothR, amb.r, 3.2, dt);
      amb.smoothG = THREE.MathUtils.damp(amb.smoothG, amb.g, 3.2, dt);
      amb.smoothB = THREE.MathUtils.damp(amb.smoothB, amb.b, 3.2, dt);

      // Keep minimum illumination healthy so dark outfits retain folds and never crush into flat black silhouettes
      const lightMult = THREE.MathUtils.clamp(0.88 + amb.smoothLuma * 0.48, 0.94, 1.32);
      hemiLight.intensity = (isMobileTouch ? 1.68 : 1.38) * lightMult;
      keyLight.intensity = 1.72 * lightMult;
      if (fillLight) {
        fillLight.intensity = 0.65 * THREE.MathUtils.clamp(0.9 + amb.smoothLuma * 0.25, 0.92, 1.18);
      }
      rimLight.intensity = 1.08 * THREE.MathUtils.clamp(0.92 + amb.smoothLuma * 0.35, 0.95, 1.32);
      _targetColor.setRGB(amb.smoothR, amb.smoothG, amb.smoothB);
      hemiLight.color.copy(_hemiSkyBase).lerp(_targetColor, 0.28);
      keyLight.color.copy(_keyBaseColor).lerp(_targetColor, 0.22);
      renderer.toneMappingExposure = THREE.MathUtils.clamp(1.04 + amb.smoothLuma * 0.2, 1.05, 1.22);
      if (enableDynamicShadows) {
        floorShadowMat.opacity = THREE.MathUtils.clamp(0.36 + amb.smoothLuma * 0.2, 0.36, 0.54);
      }

      const nextScale = THREE.MathUtils.damp(avatarGroup.scale.x, s.transform.scale, 9, dt);
      avatarGroup.scale.setScalar(nextScale);

      if (xrActiveRef.current) {
        // Real WebXR 6DoF ARCore mode: camera position & orientation are driven directly in real physical meters!
        const xrCam = renderer.xr.getCamera();
        if (xrNeedsPlaceRef.current && xrCam) {
          let placedByHit = false;
          // Prefer genuine ARCore floor hit-test pose when available so feet lock millimeter-tight on the real floor
          if (xrHitTestSource && xrFrameRaw) {
            const refSpace = renderer.xr.getReferenceSpace();
            const frameObj = xrFrameRaw as {
              getHitTestResults?: (src: unknown) => Array<{
                getPose: (space: unknown) => { transform: { position: { x: number; y: number; z: number } } } | null;
              }>;
            };
            if (refSpace && typeof frameObj.getHitTestResults === 'function') {
              try {
                const hits = frameObj.getHitTestResults(xrHitTestSource);
                if (hits && hits.length > 0) {
                  const pose = hits[0].getPose(refSpace);
                  if (pose?.transform?.position) {
                    const p = pose.transform.position;
                    const dist = Math.hypot(p.x, p.z);
                    if (dist >= 0.65 && dist <= 5.5) {
                      xrCam.getWorldPosition(_xrCamPos);
                      xrAnchorPosRef.current.set(p.x, p.y, p.z);
                      xrAnchorRotYRef.current = Math.atan2(
                        _xrCamPos.x - p.x,
                        _xrCamPos.z - p.z,
                      );
                      xrNeedsPlaceRef.current = false;
                      placedByHit = true;
                    }
                  }
                }
              } catch {
                // ignore transient hit-test read failure and fall back to local-floor
              }
            }
          }
          if (!placedByHit) {
            xrWaitHitFrames += 1;
            // Give ARCore hit-test ~12 frames (~200ms) before falling back cleanly to local-floor placement
            if (!xrHitTestSource || xrWaitHitFrames >= 12) {
              xrCam.getWorldPosition(_xrCamPos);
              xrCam.getWorldDirection(_xrCamDir);
              _xrCamDir.y = 0;
              if (_xrCamDir.lengthSq() < 0.0001) {
                _xrCamDir.set(0, 0, -1);
              } else {
                _xrCamDir.normalize();
              }
              const placeDist = 2.05;
              xrAnchorPosRef.current.set(
                _xrCamPos.x + _xrCamDir.x * placeDist,
                0,
                _xrCamPos.z + _xrCamDir.z * placeDist,
              );
              xrAnchorRotYRef.current = Math.atan2(
                _xrCamPos.x - xrAnchorPosRef.current.x,
                _xrCamPos.z - xrAnchorPosRef.current.z,
              );
              xrNeedsPlaceRef.current = false;
            }
          }
        }
        avatarGroup.position.copy(xrAnchorPosRef.current);
        avatarGroup.rotation.y = xrAnchorRotYRef.current + (s.transform.rotY ?? 0);
        if (enableDynamicShadows) {
          floorShadowMesh.position.set(avatarGroup.position.x, avatarGroup.position.y + 0.001, avatarGroup.position.z);
          keyLight.target.position.set(avatarGroup.position.x, avatarGroup.position.y + 0.72, avatarGroup.position.z);
          keyLight.position.set(avatarGroup.position.x + 2.2, avatarGroup.position.y + 4.4, avatarGroup.position.z + 2.8);
        }
      } else {
        avatarGroup.position.x = THREE.MathUtils.damp(avatarGroup.position.x, s.transform.x, 9, dt);
        avatarGroup.position.y = THREE.MathUtils.damp(avatarGroup.position.y, s.transform.y, 9, dt);
        const targetZ = s.transform.z ?? 0;
        avatarGroup.position.z = THREE.MathUtils.damp(avatarGroup.position.z, targetZ, 9, dt);
        const targetRotY = s.transform.rotY ?? 0;
        avatarGroup.rotation.y = THREE.MathUtils.damp(avatarGroup.rotation.y, targetRotY, 10, dt);

        // Keep real cast shadow plane & directional light target locked to avatar's feet (desktop shadows only)
        if (enableDynamicShadows) {
          floorShadowMesh.position.set(avatarGroup.position.x, avatarGroup.position.y + 0.001, avatarGroup.position.z);
          keyLight.target.position.set(avatarGroup.position.x, avatarGroup.position.y + 0.72, avatarGroup.position.z);
          keyLight.position.set(avatarGroup.position.x + 2.2, avatarGroup.position.y + 4.4, avatarGroup.position.z + 2.8);
        }

        const pivotX = avatarGroup.position.x;
        const pivotY = avatarGroup.position.y;
        const pivotZ = avatarGroup.position.z;
        const g = gyroRef.current;
        const m = motionRef.current;

        // Smooth camera dolly zoom (1.15m close-up portrait -> 4.6m wide shot)
        g.currentDist = THREE.MathUtils.damp(g.currentDist, g.targetDist, 9, dt);
        const closeT = THREE.MathUtils.clamp((2.2 - g.currentDist) / 1.15, 0, 1);

        // TRUE AR WORLD-LOCKED WINDOW vs. 360° ORBIT & OVERHEAD CAMERA
        // Keep the reticle and avatar framed during placement, then lock to real world (turns + horizontal meters walked!)
        const useWorldLock =
          !s.placementMode &&
          s.worldAnchorEnabled &&
          g.hasReading &&
          s.arViewMode === 'world' &&
          !s.followMode;
        if (useWorldLock) {
          // Pure relative gyro quaternion locks her angular direction smoothly without compass jumps
          computeDeviceQuaternion(g.alpha, g.beta, g.gamma, g.screenOrient, _qDevice);
          _qYawCal.setFromAxisAngle(_worldUp, g.baseYaw);
          _qDevice.premultiply(_qYawCal);
          if (Math.abs(g.manualOrbitYaw) > 0.001) {
            _qOrbitOffset.setFromAxisAngle(_worldUp, g.manualOrbitYaw);
            _qDevice.premultiply(_qOrbitOffset);
          }
          if (!g.hasSmoothQuat) {
            g.smoothQuat.copy(_qDevice);
            g.hasSmoothQuat = true;
          } else {
            g.smoothQuat.slerp(_qDevice, 1 - Math.exp(-18 * dt));
          }
          // Frame full body with generous headroom below the title bar; apply horizontal floor-locked walk offset
          const lookY = pivotY + THREE.MathUtils.lerp(0.88, 1.2, closeT) * nextScale;
          const safeCalPitch = THREE.MathUtils.clamp(g.baseCalPitch, -0.34, 0.2);
          const cosP = Math.cos(safeCalPitch);
          const sinP = Math.sin(safeCalPitch);
          const camX = pivotX + Math.sin(g.manualOrbitYaw) * cosP * g.currentDist + m.walkPos.x;
          const camY = Math.max(pivotY + 0.32, lookY - sinP * g.currentDist);
          // Stay cleanly in front of pivotZ (>= +1.05m) in sensor fallback mode so she never flips behind camera
          const camZ = Math.max(
            pivotZ + 1.05,
            pivotZ + Math.cos(g.manualOrbitYaw) * cosP * g.currentDist + m.walkPos.z,
          );
          camera.position.set(camX, camY, camZ);
          camera.quaternion.copy(g.smoothQuat);
        } else {
          // True 360° Ground-Anchored Orbit + Overhead Top-Down View (up to ~82.5° above her head!)
          let targetYaw = g.manualOrbitYaw;
          let targetPitch = g.manualOrbitPitch;
          let walkDistBias = 0;
          let walkLatYaw = 0;
          if (s.worldAnchorEnabled && g.hasReading) {
            let dAlpha = g.alpha - g.baseAlpha;
            while (dAlpha > 180) dAlpha -= 360;
            while (dAlpha < -180) dAlpha += 360;
            const dBeta = g.beta - g.baseBeta;
            if (s.followMode && Math.abs(dAlpha) > 36) {
              const catchup = (dAlpha > 0 ? 1 : -1) * (Math.abs(dAlpha) - 26) * Math.min(1, dt * 1.35);
              g.baseAlpha += catchup;
              dAlpha -= catchup;
            }
            // Add real walked lateral & depth meters to orbit distance/angle
            walkDistBias = m.walkPos.z;
            walkLatYaw = Math.atan2(m.walkPos.x, Math.max(1.2, g.currentDist + m.walkPos.z));
            targetYaw += -THREE.MathUtils.degToRad(dAlpha) + walkLatYaw;
            targetPitch = THREE.MathUtils.clamp(
              g.manualOrbitPitch - THREE.MathUtils.degToRad(dBeta) * 0.72,
              -0.22,
              1.44,
            );
          }
          // Shortest-angle wrap across ±180° so orbiting 360° behind her never snaps
          let yawDelta = targetYaw - g.offsetYaw;
          while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
          while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
          g.offsetYaw += yawDelta * (1 - Math.exp(-9 * dt));
          g.offsetPitch = THREE.MathUtils.damp(g.offsetPitch, targetPitch, 8, dt);

          // Shift look target smoothly: waist at normal view, face when zoomed close, center-top when overhead
          const orbitDist = THREE.MathUtils.clamp(g.currentDist + walkDistBias, 0.55, 5.2);
          const orbitCloseT = THREE.MathUtils.clamp((2.05 - orbitDist) / 1.15, 0, 1);
          const topT = THREE.MathUtils.clamp((g.offsetPitch - 0.65) / 0.75, 0, 1);
          const baseLookY = THREE.MathUtils.lerp(0.78, 1.18, orbitCloseT);
          const targetHeight = pivotY + THREE.MathUtils.lerp(baseLookY, 0.56, topT) * nextScale;
          const horizDist = orbitDist * Math.cos(g.offsetPitch);
          camera.position.set(
            pivotX + Math.sin(g.offsetYaw) * horizDist,
            Math.max(pivotY + 0.22, targetHeight + Math.sin(g.offsetPitch) * orbitDist),
            pivotZ + Math.cos(g.offsetYaw) * horizDist,
          );
          camera.lookAt(pivotX, targetHeight, pivotZ);
        }
      }

      // Fast 100% offline camera hand-presence detection (throttled to ~220ms & paused during drag/speaking for smooth fps)
      if (
        s.cameraActive &&
        !s.placementMode &&
        !dragRef.current.active &&
        speakingLevelRef.current <= 0.04 &&
        cameraVideoRef?.current &&
        now - lastHandInspectAtRef.current > 220
      ) {
        lastHandInspectAtRef.current = now;
        if (!handTrackerRef.current) {
          handTrackerRef.current = new LocalHandPresenceTracker();
        }
        const bones = vrmCtrlRef.current
          ? vrmCtrlRef.current.getBoneWorldPositions()
          : proceduralRigRef.current?.getBoneWorldPositions?.() ?? null;
        if (bones) {
          _projVec.copy(bones.head).project(camera);
          const hx = _projVec.x * 0.5 + 0.5;
          const hy = -_projVec.y * 0.5 + 0.5;
          _projVec.copy(bones.hips).project(camera);
          const hipY = -_projVec.y * 0.5 + 0.5;
          const unitN = Math.max(0.08, Math.abs(hipY - hy));
          const r = unitN * 0.36;
          const regions: HandRegionBox[] = [
            { zone: 'head', cx: hx, cy: hy - r * 0.52, rx: r * 1.15, ry: r * 0.72 },
            { zone: 'cheek', cx: hx, cy: hy + r * 0.16, rx: r * 1.05, ry: r * 0.65 },
          ];
          const handHit = handTrackerRef.current.inspect(cameraVideoRef.current, regions, now);
          if (handHit) {
            const rect = container.getBoundingClientRect();
            const sx = rect.left + hx * rect.width;
            const sy = rect.top + (handHit.zone === 'head' ? hy - r * 0.45 : hy + r * 0.16) * rect.height;
            const gesture = handHit.zone === 'head' ? 'pat' : 'pinch';
            let expr: 'happy' | 'surprised' | 'angry' = 'happy';
            if (handHit.zone === 'cheek') {
              expr = cheekToggleRef.current;
              cheekToggleRef.current = cheekToggleRef.current === 'surprised' ? 'angry' : 'surprised';
            }
            showTouchGlow(sx, sy, gesture);
            if (vrmCtrlRef.current) {
              vrmCtrlRef.current.triggerTouchReaction(gesture, handHit.side, expr);
            } else {
              proceduralRigRef.current?.triggerTouchReaction?.(gesture, handHit.side);
            }
            onTouchInteractRef.current?.({
              zone: handHit.zone,
              gesture,
              side: handHit.side,
              expression: expr,
            });
          }
        }
      }

      placementRing.visible = s.placementMode;
      if (s.placementMode) {
        const pulse = 1 + Math.sin(elapsed * 4) * 0.06;
        placementRing.scale.setScalar(pulse);
      }

      if (vrmCtrlRef.current) {
        vrmCtrlRef.current.update({
          dt: rawDt,
          elapsed,
          pose: s.pose,
          mood: s.mood,
          speakingLevel: speakingLevelRef.current,
          pointerX: s.pointerX,
          pointerY: s.pointerY,
        });
      } else {
        rig.update({
          dt,
          elapsed,
          pose: s.pose,
          mood: s.mood,
          speakingLevel: speakingLevelRef.current,
          pointerX: s.pointerX,
          pointerY: s.pointerY,
        });
      }

      renderer.render(scene, camera);

      if (!xrActiveRef.current) {
        if (isSoftwareGl) {
          afterDraw(tick);
        } else {
          frameId = window.requestAnimationFrame(tick);
        }
      }
    };

    // Expose WebXR immersive-ar start/stop controller for user-gesture invocation
    const stopWebXR = () => {
      if (xrHitTestSource) {
        try {
          xrHitTestSource.cancel();
        } catch {
          // ignore
        }
        xrHitTestSource = null;
      }
      const sess = xrSessionRef.current;
      xrSessionRef.current = null;
      if (sess) {
        void sess.end().catch(() => undefined);
      }
      if (xrActiveRef.current) {
        xrActiveRef.current = false;
        renderer.setAnimationLoop(null);
        renderer.xr.enabled = false;
        onXrActiveChangeRef.current?.(false);
        if (!disposed) {
          lastTime = performance.now();
          frameId = window.requestAnimationFrame(tick);
        }
      }
    };

    const startWebXR = async (): Promise<boolean> => {
      const nav = navigator as Navigator & { xr?: XRLikeSystem };
      if (!nav.xr || typeof nav.xr.isSessionSupported !== 'function') return false;
      try {
        const supported = await nav.xr.isSessionSupported('immersive-ar');
        if (!supported || disposed) return false;
        if (xrSessionRef.current) {
          xrNeedsPlaceRef.current = true;
          xrWaitHitFrames = 0;
          return true;
        }
        const overlayRoot = document.getElementById('root') || document.body;
        const session = await nav.xr.requestSession('immersive-ar', {
          requiredFeatures: ['local-floor'],
          optionalFeatures: ['hit-test', 'dom-overlay'],
          domOverlay: { root: overlayRoot },
        });
        if (disposed) {
          await session.end().catch(() => undefined);
          return false;
        }
        xrSessionRef.current = session;
        xrActiveRef.current = true;
        xrNeedsPlaceRef.current = true;
        xrWaitHitFrames = 0;

        // Request optional real floor hit-test source so she snaps directly onto the detected surface
        const sessWithHit = session as XRLikeSession & {
          requestReferenceSpace?: (type: string) => Promise<unknown>;
          requestHitTestSource?: (opts: { space: unknown }) => Promise<{ cancel: () => void }>;
        };
        if (
          typeof sessWithHit.requestReferenceSpace === 'function' &&
          typeof sessWithHit.requestHitTestSource === 'function'
        ) {
          try {
            const viewerSpace = await sessWithHit.requestReferenceSpace('viewer');
            xrHitTestSource = await sessWithHit.requestHitTestSource({ space: viewerSpace });
          } catch {
            xrHitTestSource = null;
          }
        }

        session.addEventListener('end', () => {
          if (xrHitTestSource) {
            try {
              xrHitTestSource.cancel();
            } catch {
              // ignore
            }
            xrHitTestSource = null;
          }
          xrSessionRef.current = null;
          if (xrActiveRef.current) {
            xrActiveRef.current = false;
            renderer.setAnimationLoop(null);
            renderer.xr.enabled = false;
            onXrActiveChangeRef.current?.(false);
            if (!disposed) {
              lastTime = performance.now();
              frameId = window.requestAnimationFrame(tick);
            }
          }
        });
        window.cancelAnimationFrame(frameId);
        window.clearTimeout(frameId);
        renderer.xr.enabled = true;
        renderer.xr.setReferenceSpaceType('local-floor');
        await renderer.xr.setSession(session as unknown as XRSession);
        lastTime = performance.now();
        onXrActiveChangeRef.current?.(true);
        renderer.setAnimationLoop(tick);
        return true;
      } catch {
        stopWebXR();
        return false;
      }
    };

    if (xrControllerRef) {
      xrControllerRef.current = { start: startWebXR, stop: stopWebXR };
    }

    tick();

    return () => {
      disposed = true;
      if (xrControllerRef) {
        xrControllerRef.current = null;
      }
      if (xrHitTestSource) {
        try {
          xrHitTestSource.cancel();
        } catch {
          // ignore
        }
        xrHitTestSource = null;
      }
      if (xrSessionRef.current) {
        const sess = xrSessionRef.current;
        xrSessionRef.current = null;
        void sess.end().catch(() => undefined);
      }
      renderer.setAnimationLoop(null);
      xrActiveRef.current = false;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      if (vrmCtrlRef.current) {
        vrmCtrlRef.current.dispose();
        vrmCtrlRef.current = null;
      }
      floorShadowGeo.dispose();
      floorShadowMat.dispose();
      floorGridTex.dispose();
      floorGridGeo.dispose();
      floorGridMat.dispose();
      envTex.dispose();
      rig.dispose();
      proceduralRigRef.current = null;
      avatarGroupRef.current = null;
      rendererRef.current = null;
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    originX: number;
    originY: number;
    originZ: number;
    originOrbitYaw: number;
    originOrbitPitch: number;
    pinchStartDist: number | null;
    originScale: number;
    rotStartAngle: number | null;
    originRotY: number;
    downZone: 'head' | 'cheek' | 'hand' | 'body' | null;
    downSide: 'left' | 'right';
    strokeAccum: number;
    lastStrokeFireAt: number;
    lastTapAt: number;
    lastTapZone: 'head' | 'cheek' | 'hand' | 'body' | null;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    originX: 0,
    originY: 0,
    originZ: 0,
    originOrbitYaw: 0,
    originOrbitPitch: 0.16,
    pinchStartDist: null,
    originScale: 1,
    rotStartAngle: null,
    originRotY: 0,
    downZone: null,
    downSide: 'right',
    strokeAccum: 0,
    lastStrokeFireAt: 0,
    lastTapAt: 0,
    lastTapZone: null,
  });

  const detectTouchZone = (
    clientX: number,
    clientY: number,
  ): { zone: 'head' | 'cheek' | 'hand' | 'body' | null; side: 'left' | 'right' } => {
    const container = mountRef.current;
    const activeRenderer = rendererRef.current;
    const camera =
      xrActiveRef.current && activeRenderer?.xr?.isPresenting
        ? activeRenderer.xr.getCamera()
        : cameraRef.current;
    if (!container || !camera) return { zone: null, side: 'right' };
    const rect = container.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;

    // Normalized device coordinates for Three.js Raycaster (reuses module-scope helpers)
    _rayNdc.set(
      ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
    );
    const raycaster = raycasterRef.current;
    raycaster.setFromCamera(_rayNdc, camera);

    const bones = vrmCtrlRef.current
      ? vrmCtrlRef.current.getBoneWorldPositions()
      : proceduralRigRef.current?.getBoneWorldPositions?.() ?? null;

    const targetRoot = vrmCtrlRef.current
      ? vrmCtrlRef.current.vrm.scene
      : proceduralRigRef.current?.root ?? null;

    const project = (worldPos: THREE.Vector3) => {
      _projVec.copy(worldPos).project(camera);
      return {
        x: (_projVec.x * 0.5 + 0.5) * rect.width,
        y: (-_projVec.y * 0.5 + 0.5) * rect.height,
      };
    };

    const headScreen = bones ? project(bones.head) : null;
    const side: 'left' | 'right' = headScreen && px < headScreen.x ? 'left' : 'right';

    // 1. Primary hit detection: genuine Three.js Raycaster on the active VRM / companion meshes
    if (targetRoot) {
      targetRoot.updateMatrixWorld(true);
      const intersects = raycaster.intersectObject(targetRoot, true);
      const meshHit = intersects.find(
        (hit) =>
          hit.object instanceof THREE.Mesh &&
          hit.object.visible &&
          // Ignore ground contact shadow planes/circles
          !(hit.object.geometry instanceof THREE.PlaneGeometry) &&
          !(hit.object.geometry instanceof THREE.CircleGeometry),
      );
      if (meshHit && bones) {
        const hitPt = meshHit.point;
        const unitY = Math.max(0.28, Math.abs(bones.head.y - bones.hips.y));
        const headRadius = unitY * 0.31;

        // Check exact hand proximity in 3D space
        if (bones.leftHand && hitPt.distanceTo(bones.leftHand) <= unitY * 0.22) {
          return { zone: 'hand', side: 'left' };
        }
        if (bones.rightHand && hitPt.distanceTo(bones.rightHand) <= unitY * 0.22) {
          return { zone: 'hand', side: 'right' };
        }

        // Check head/face height & radial distance in 3D world space
        const distHead = hitPt.distanceTo(bones.head);
        if (distHead <= headRadius * 1.15 || hitPt.y >= bones.head.y - unitY * 0.14) {
          // Crown / upper head / ears -> 'head' (happy + joy animation!)
          if (hitPt.y >= bones.head.y + unitY * 0.03) {
            return { zone: 'head', side };
          }
          // Face / cheeks zone -> 'cheek' (surprised or angry puchero!)
          return { zone: 'cheek', side };
        }

        return { zone: 'body', side };
      }
      if (meshHit && !bones) {
        return { zone: 'body', side };
      }
    }

    // 2. Fallback: ray-distance check against live 3D head/hips bones (covers rare SkinnedMesh edge cases)
    if (!bones) {
      return { zone: null, side: 'right' };
    }
    const hipsScreen = project(bones.hips);
    const unitPx = Math.max(48, Math.abs(hipsScreen.y - (headScreen?.y ?? hipsScreen.y)));
    const headRadiusPx = unitPx * 0.28;
    if (headScreen) {
      if (Math.hypot(px - headScreen.x, py - (headScreen.y - headRadiusPx * 0.45)) <= headRadiusPx * 0.92) {
        return { zone: 'head', side };
      }
      if (Math.hypot(px - headScreen.x, py - (headScreen.y + headRadiusPx * 0.16)) <= headRadiusPx * 0.85) {
        return { zone: 'cheek', side };
      }
    }
    const bodyTop = (headScreen?.y ?? hipsScreen.y - unitPx) - headRadiusPx * 0.8;
    const bodyBottom = hipsScreen.y + unitPx * 1.15;
    if (py >= bodyTop && py <= bodyBottom && Math.abs(px - hipsScreen.x) <= unitPx * 0.5) {
      return { zone: 'body', side };
    }
    return { zone: null, side };
  };

  const triggerLocalReaction = (
    zone: 'head' | 'cheek' | 'hand' | 'body',
    gesture: 'pat' | 'pinch' | 'tap',
    side: 'left' | 'right',
    clientX: number,
    clientY: number,
  ) => {
    let expression: 'happy' | 'surprised' | 'angry' = 'happy';
    if (zone === 'cheek') {
      // Alternate naturally between surprised and angry (puchero!)
      expression = cheekToggleRef.current;
      cheekToggleRef.current = cheekToggleRef.current === 'surprised' ? 'angry' : 'surprised';
    }
    showTouchGlow(clientX, clientY, gesture);
    if (vrmCtrlRef.current) {
      vrmCtrlRef.current.triggerTouchReaction(gesture, side, expression);
    } else {
      proceduralRigRef.current?.triggerTouchReaction?.(gesture, side);
    }
    if (onTouchInteractRef.current) {
      onTouchInteractRef.current({ zone, gesture, side, expression });
    } else {
      onTapRef.current?.();
    }
  };

  const emitTransformThrottled = (next: ARTransform, force = false) => {
    stateRef.current.transform = next;
    const now = performance.now();
    if (force || now - lastTransformEmitAtRef.current >= 80) {
      lastTransformEmitAtRef.current = now;
      onChangeRef.current(next);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    pointerRectRef.current = e.currentTarget.getBoundingClientRect();
    dragRef.current.active = true;
    dragRef.current.moved = false;
    dragRef.current.startX = e.clientX;
    dragRef.current.startY = e.clientY;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;
    dragRef.current.originX = stateRef.current.transform.x;
    dragRef.current.originY = stateRef.current.transform.y;
    dragRef.current.originZ = stateRef.current.transform.z ?? 0;
    dragRef.current.originOrbitYaw = gyroRef.current.manualOrbitYaw;
    dragRef.current.originOrbitPitch = gyroRef.current.manualOrbitPitch;
    dragRef.current.originScale = stateRef.current.transform.scale;
    dragRef.current.strokeAccum = 0;

    if (!stateRef.current.placementMode) {
      const hit = detectTouchZone(e.clientX, e.clientY);
      dragRef.current.downZone = hit.zone;
      dragRef.current.downSide = hit.side;
      if (hit.zone === 'head' || hit.zone === 'cheek') {
        showTouchGlow(e.clientX, e.clientY, hit.zone === 'head' ? 'pat' : 'pinch');
      }
    } else {
      dragRef.current.downZone = null;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = pointerRectRef.current ?? e.currentTarget.getBoundingClientRect();
    stateRef.current.pointerX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    stateRef.current.pointerY = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;

    if (!dragRef.current.active || dragRef.current.pinchStartDist !== null) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    const stepDist = Math.hypot(e.clientX - dragRef.current.lastX, e.clientY - dragRef.current.lastY);
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;

    // Head Pat / Cheek Pinch ultra-responsive gesture interaction when NOT in placement mode
    if (!stateRef.current.placementMode && (dragRef.current.downZone === 'head' || dragRef.current.downZone === 'cheek')) {
      dragRef.current.strokeAccum += stepDist;
      const now = performance.now();
      if (dragRef.current.strokeAccum > 18 && now - dragRef.current.lastStrokeFireAt > 650) {
        dragRef.current.lastStrokeFireAt = now;
        dragRef.current.strokeAccum = 0;
        dragRef.current.moved = true;
        const zone = dragRef.current.downZone;
        const gesture = zone === 'head' ? 'pat' : 'pinch';
        triggerLocalReaction(zone, gesture, dragRef.current.downSide, e.clientX, e.clientY);
      } else if (stepDist > 3) {
        showTouchGlow(e.clientX, e.clientY, dragRef.current.downZone === 'head' ? 'pat' : 'pinch');
      }
      return;
    }

    if (Math.hypot(dx, dy) > 8) {
      dragRef.current.moved = true;
    }
    if (!dragRef.current.moved && !stateRef.current.placementMode) return;

    // Outside placement mode: dragging empty space smoothly orbits 360° AND overhead (up to ~82.5°)!
    if (!stateRef.current.placementMode && dragRef.current.downZone === null) {
      gyroRef.current.manualOrbitYaw =
        dragRef.current.originOrbitYaw - (dx / Math.max(170, rect.width)) * Math.PI * 1.65;
      gyroRef.current.manualOrbitPitch = THREE.MathUtils.clamp(
        dragRef.current.originOrbitPitch + (dy / Math.max(220, rect.height)) * 1.55,
        -0.22,
        1.44,
      );
      if (stateRef.current.arViewMode === 'world' && Math.hypot(dx, dy) > 22) {
        onRequestOrbitModeRef.current?.();
      }
      return;
    }

    if (stateRef.current.placementMode || dragRef.current.moved) {
      const worldX = THREE.MathUtils.clamp(
        dragRef.current.originX + dx / Math.max(200, rect.width * 0.4),
        -1.35,
        1.35,
      );
      // In live AR camera placement mode, drag UP/DOWN pushes her deeper/closer along the real floor plane
      // so her feet never float off the surface!
      if (stateRef.current.placementMode && stateRef.current.cameraActive) {
        const worldZ = THREE.MathUtils.clamp(
          dragRef.current.originZ + dy / Math.max(160, rect.height * 0.28),
          -2.2,
          1.1,
        );
        emitTransformThrottled({
          ...stateRef.current.transform,
          x: worldX,
          y: 0,
          z: worldZ,
        });
      } else {
        const worldY = THREE.MathUtils.clamp(
          dragRef.current.originY - dy / Math.max(260, rect.height * 0.48),
          -0.55,
          0.38,
        );
        emitTransformThrottled({
          ...stateRef.current.transform,
          x: worldX,
          y: worldY,
        });
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current.moved) {
      emitTransformThrottled(stateRef.current.transform, true);
    }
    if (dragRef.current.active && !dragRef.current.moved && !stateRef.current.placementMode) {
      const zone = dragRef.current.downZone;
      const now = performance.now();
      if (zone) {
        // Double-tap on cheek triggers playful cheek pinch just like Video 1!
        const isDoubleCheek =
          zone === 'cheek' &&
          dragRef.current.lastTapZone === 'cheek' &&
          now - dragRef.current.lastTapAt < 450;
        const gesture: 'pat' | 'pinch' | 'tap' =
          zone === 'head' ? 'pat' : isDoubleCheek ? 'pinch' : 'tap';
        dragRef.current.lastTapAt = now;
        dragRef.current.lastTapZone = zone;
        triggerLocalReaction(zone, gesture, dragRef.current.downSide, e.clientX, e.clientY);
      }
    }
    pointerRectRef.current = null;
    dragRef.current.active = false;
    dragRef.current.downZone = null;
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const a = e.touches[0];
      const b = e.touches[1];
      const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      const angle = Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX);
      if (dragRef.current.pinchStartDist === null) {
        dragRef.current.pinchStartDist = Math.max(1, dist);
        dragRef.current.originScale = stateRef.current.placementMode
          ? stateRef.current.transform.scale
          : gyroRef.current.targetDist;
        dragRef.current.rotStartAngle = angle;
        dragRef.current.originRotY = stateRef.current.placementMode
          ? (stateRef.current.transform.rotY ?? 0)
          : gyroRef.current.manualOrbitYaw;
      } else if (dragRef.current.pinchStartDist > 0) {
        if (stateRef.current.placementMode) {
          // Inside placement mode: pinch scales the model size & twists her facing angle
          const nextScale = THREE.MathUtils.clamp(
            dragRef.current.originScale * (dist / dragRef.current.pinchStartDist),
            0.55,
            1.75,
          );
          let nextRotY = stateRef.current.transform.rotY ?? 0;
          if (dragRef.current.rotStartAngle !== null) {
            let delta = angle - dragRef.current.rotStartAngle;
            while (delta > Math.PI) delta -= Math.PI * 2;
            while (delta < -Math.PI) delta += Math.PI * 2;
            nextRotY = dragRef.current.originRotY + delta * 1.4;
          }
          emitTransformThrottled({
            ...stateRef.current.transform,
            scale: nextScale,
            rotY: nextRotY,
          });
        } else {
          // Outside placement mode: pinch dollies the 3D CAMERA IN/OUT (real close-up <-> wide shot!)
          // and two-finger twist orbits around her 360°!
          const ratio = dragRef.current.pinchStartDist / Math.max(1, dist);
          gyroRef.current.targetDist = THREE.MathUtils.clamp(
            dragRef.current.originScale * ratio,
            0.88,
            4.5,
          );
          if (dragRef.current.rotStartAngle !== null) {
            let delta = angle - dragRef.current.rotStartAngle;
            while (delta > Math.PI) delta -= Math.PI * 2;
            while (delta < -Math.PI) delta += Math.PI * 2;
            gyroRef.current.manualOrbitYaw = dragRef.current.originRotY - delta * 1.4;
          }
        }
      }
    }
  };

  const handleTouchEnd = () => {
    if (dragRef.current.pinchStartDist !== null && stateRef.current.placementMode) {
      emitTransformThrottled(stateRef.current.transform, true);
    }
    dragRef.current.pinchStartDist = null;
    dragRef.current.rotStartAngle = null;
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (stateRef.current.placementMode) {
      const nextScale = THREE.MathUtils.clamp(
        stateRef.current.transform.scale - e.deltaY * 0.0009,
        0.55,
        1.75,
      );
      onChangeRef.current({
        ...stateRef.current.transform,
        scale: nextScale,
      });
    } else {
      gyroRef.current.targetDist = THREE.MathUtils.clamp(
        gyroRef.current.targetDist + e.deltaY * 0.0022,
        0.88,
        4.5,
      );
    }
  };

  return (
    <div
      className={`absolute inset-0 z-10 touch-none ${
        placementMode ? 'cursor-move' : 'cursor-grab active:cursor-grabbing'
      }`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onWheel={handleWheel}
    >
      <div ref={mountRef} className="w-full h-full pointer-events-none" />
      {touchGlow && (
        <div
          key={touchGlow.id}
          style={{ left: touchGlow.x, top: touchGlow.y }}
          className={`pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full transition-opacity duration-300 ${
            touchGlow.kind === 'pat'
              ? 'w-20 h-20 bg-white/45 ring-2 ring-[#FFE6EE]/75 shadow-[0_0_28px_rgba(255,220,235,0.85)] animate-ping'
              : touchGlow.kind === 'pinch'
                ? 'w-14 h-14 border-2 border-[#FFD2E2] bg-white/35 shadow-[0_0_24px_rgba(255,140,185,0.85)] animate-ping'
                : 'w-12 h-12 bg-white/35 shadow-[0_0_18px_rgba(255,255,255,0.65)] animate-ping'
          }`}
        />
      )}
    </div>
  );
};
