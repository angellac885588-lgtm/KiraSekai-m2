import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  ArrowDownToLine,
  Camera,
  CameraOff,
  Compass,
  Eye,
  Footprints,
  Home,
  ImagePlus,
  MapPin,
  Mic,
  PersonStanding,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Scan,
  Settings,
  Square,
  Volume2,
  Zap,
} from 'lucide-react';
import {
  ARCompanionCanvas,
  type AnimationCommand,
  type ARTransform,
  type ARXRController,
  type CameraCommand,
} from './components/ARCompanionCanvas';
import { ARDrawer } from './components/ARDrawer';
import { MemoriesView } from './components/MemoriesView';
import { OfflineIndicator } from './components/PWAInstallButton';
import { ProfileView } from './components/ProfileView';
import { LocalAISection, type AIMode } from './components/LocalAISection';
import { VRMAnimationsSection } from './components/VRMAnimationsSection';
import { VRMModelSection } from './components/VRMModelSection';
import {
  categoryToMoment,
  clearAllStoredAnimations,
  computeOptimalFadeSec,
  defaultTriggerWhen,
  deleteStoredAnimation,
  detectAnimationFormat,
  listStoredAnimations,
  saveAnimationRecord,
  updateAnimationMetas,
  type AnimationCategory,
  type StoredAnimationMeta,
} from './lib/animationStore';
import {
  analyzeCameraFrameLocally,
  getQuickReplyChips,
  getTouchReactionReply,
  type ARTouchEvent,
} from './lib/arInteractions';
import {
  deleteStoredVRM,
  getActiveVRMId,
  getVRMBlob,
  listStoredVRMs,
  saveVRMFile,
  setActiveVRMId,
  type StoredVRMMeta,
} from './lib/vrmStore';
import {
  analyzeAnimationsWithAI,
  sendChatStream,
  sendExplorerVision,
  sendVoiceTurnStream,
  synthesizeCompanionSpeech,
  type AnimationCatalogItem,
} from './lib/api';
import {
  inferAnimationMetaLocally,
  inspectAnimationFile,
  pickBestLocalAnimation,
} from './three/loadVRMAnimation';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  extractLocalMemories,
  getBestSystemSpanishVoiceName,
  getOfflineCompanionReply,
  getOfflineVisionReply,
  speakOfflineWithWebSpeech,
  startLocalSpeechRecognition,
} from './lib/offlineCompanion';
import {
  abortPiperWorker,
  clearLocalLLMCache,
  clearLocalSTTCache,
  clearPreviewWavCache,
  downloadAndLoadLocalLLM,
  downloadAndLoadLocalSTT,
  downloadLocalVoice,
  generateLocalLLMReply,
  getCachedPreviewWav,
  getLocalLLMDevice,
  getStoredLocalVoices,
  isLocalLLMLoaded,
  isLocalSTTLoaded,
  loadLocalAIPrefs,
  playShapedLocalWav,
  removeLocalVoice,
  saveLocalAIPrefs,
  setCachedPreviewWav,
  synthesizeLocalVoiceWav,
  transcribeLocalAudioBlob,
  type LocalAIPrefs,
  type LocalVoiceOptionId,
  type ProgressState,
} from './lib/localAI';
import {
  clearCachedVoiceClips,
  downloadCompanionVoicePack,
  getCachedVoiceClip,
  getVoicePackPhraseList,
  listCachedVoiceStats,
  saveVoiceClip,
  type VoiceCacheStats,
} from './lib/voiceCache';
import { COMPANIONS, HERO_BACKDROP_URL } from './lib/companions';
import { auth, googleProvider, testConnection } from './lib/firebase';
import {
  createId,
  deleteCloudMemory,
  ensureCloudProfile,
  fetchCloudMemories,
  fetchCloudMessages,
  loadLocalState,
  saveCloudMemory,
  saveCloudMessage,
  saveLocalMemories,
  saveLocalMessages,
  saveLocalProfile,
  updateCloudMemory,
  updateCloudProfileField,
} from './lib/storage';
import {
  getBondProgress,
  type ChatMessage,
  type CompanionId,
  type CompanionMood,
  type MemoryCategory,
  type MemoryItem,
  type UserProfile,
} from './lib/types';
import type { AvatarPose } from './three/buildAnimeCompanion';

const POSE_CYCLE: AvatarPose[] = ['standing', 'sitting', 'walking', 'waving', 'curious'];
const POSE_LABELS: Record<AvatarPose, string> = {
  standing: 'De pie',
  sitting: 'Sentada',
  walking: 'Caminando',
  waving: 'Saludando',
  curious: 'Curiosa',
};

const DEFAULT_TRANSFORM: ARTransform = { x: 0, y: 0, z: 0, scale: 1.0, rotY: 0 };
const MANUAL_OFFLINE_KEY = 'kirasekai_manual_offline_v1';

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('No se pudo leer el audio.'));
      }
    };
    reader.onerror = () => reject(new Error('No se pudo leer el audio.'));
    reader.readAsDataURL(blob);
  });
}

async function imageUrlToDataUrl(url: string): Promise<string> {
  const res = await fetch(url);
  const blob = await res.blob();
  return blobToBase64(blob);
}

export default function App() {
  const initialLocal = useRef(loadLocalState());

  const [user, setUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [profile, setProfile] = useState<UserProfile>(initialLocal.current.profile);
  const [messages, setMessages] = useState<ChatMessage[]>(initialLocal.current.messages);
  const [memories, setMemories] = useState<MemoryItem[]>(initialLocal.current.memories);
  const [mood, setMood] = useState<CompanionMood>('happy');
  const [pose, setPose] = useState<AvatarPose>('standing');

  // AR Spatial Placement & World Anchoring (Matching Reference Videos!)
  const [transform, setTransform] = useState<ARTransform>(DEFAULT_TRANSFORM);
  const [savedTransform, setSavedTransform] = useState<ARTransform>(DEFAULT_TRANSFORM);
  const [placementMode, setPlacementMode] = useState(false);
  const [worldAnchorEnabled, setWorldAnchorEnabled] = useState(false);
  const [followMode, setFollowMode] = useState(false);
  const [arViewMode, setArViewMode] = useState<'world' | 'orbit'>('world');
  const [cameraCommand, setCameraCommand] = useState<CameraCommand | null>(null);
  const camCmdNonceRef = useRef(0);
  const xrControllerRef = useRef<ARXRController | null>(null);
  const [xrActive, setXrActive] = useState(false);
  const [recenterNonce, setRecenterNonce] = useState(0);
  const [lastTouch, setLastTouch] = useState<ARTouchEvent | null>(null);
  const backdropImgRef = useRef<HTMLImageElement | null>(null);

  // Camera & Background
  const [cameraActive, setCameraActive] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [customBackdropUrl, setCustomBackdropUrl] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Drawers
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [memoryDrawerOpen, setMemoryDrawerOpen] = useState(false);
  const [memoryTab, setMemoryTab] = useState<'memories' | 'history'>('memories');

  // Custom Local VRM Avatar Library
  const [vrmModels, setVrmModels] = useState<StoredVRMMeta[]>([]);
  const [activeVrmId, setActiveVrmIdState] = useState<string | null>(null);
  const [activeVrmBlob, setActiveVrmBlob] = useState<Blob | null>(null);
  const [vrmLoading, setVrmLoading] = useState(false);
  const [vrmError, setVrmError] = useState<string | null>(null);

  // Custom Local 3D Animation Library (.vrma, .fbx, .glb, .gltf)
  const [animations, setAnimations] = useState<StoredAnimationMeta[]>([]);
  const [animationCommand, setAnimationCommand] = useState<AnimationCommand | null>(null);
  const [animUploading, setAnimUploading] = useState(false);
  const [animAnalyzing, setAnimAnalyzing] = useState(false);
  const [animError, setAnimError] = useState<string | null>(null);
  const animNonceRef = useRef(0);

  // Subtitle & Interaction State
  const [draft, setDraft] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [isAnalyzingVision, setIsAnalyzingVision] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [subtitleText, setSubtitleText] = useState<string>(
    COMPANIONS[initialLocal.current.profile.activeCompanionId]?.greeting ||
      COMPANIONS.aoi.greeting,
  );
  const [subtitleSpeaker, setSubtitleSpeaker] = useState<'companion' | 'user'>('companion');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Refs for WebRTC Camera, Recording & Real-Time Audio Lip-Sync
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasCaptureRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const vadRafRef = useRef<number>(0);
  const vadSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const maxRecordTimerRef = useRef<number | null>(null);
  const voiceAbortRef = useRef<AbortController | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioQueueRef = useRef<Array<{ audioBase64: string; mimeType: string; turnId: number }>>([]);
  const activeAudioTurnRef = useRef<number>(0);
  const isPlayingQueuedRef = useRef<boolean>(false);
  const stopOfflineSpeechRef = useRef<(() => void) | null>(null);
  const stopLocalRecRef = useRef<(() => void) | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const speakingLevelRef = useRef<number>(0);
  const lipSyncRafRef = useRef<number>(0);
  const noticeTimerRef = useRef<number | null>(null);
  const poseResetTimerRef = useRef<number | null>(null);
  const voicePackAbortRef = useRef<AbortController | null>(null);
  const profileRef = useRef<UserProfile>(profile);
  const memoriesRef = useRef<MemoryItem[]>(memories);

  const isOnline = useOnlineStatus();
  const [manualOffline, setManualOffline] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(MANUAL_OFFLINE_KEY);
      // Default to 100% local offline AI unless the user explicitly switches back to cloud
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const isOfflineMode = manualOffline || !isOnline;
  const prevOnlineRef = useRef(isOnline);

  // 100% Local On-Device AI State (Piper neural voice + Qwen2.5 LLM + Whisper STT)
  const [localPrefs, setLocalPrefs] = useState<LocalAIPrefs>(() => loadLocalAIPrefs());
  const [storedVoices, setStoredVoices] = useState<LocalVoiceOptionId[]>([]);
  const [llmReady, setLlmReady] = useState<boolean>(() => isLocalLLMLoaded());
  const [llmDevice, setLlmDevice] = useState<'webgpu' | 'wasm' | null>(() => getLocalLLMDevice());
  const [sttReady, setSttReady] = useState<boolean>(() => isLocalSTTLoaded());
  const [voiceProgress, setVoiceProgress] = useState<ProgressState | null>(null);
  const [voicePackProgress, setVoicePackProgress] = useState<ProgressState | null>(null);
  const [llmProgress, setLlmProgress] = useState<ProgressState | null>(null);
  const [sttProgress, setSttProgress] = useState<ProgressState | null>(null);
  const [busyVoiceId, setBusyVoiceId] = useState<LocalVoiceOptionId | null>(null);
  const [testingVoice, setTestingVoice] = useState(false);
  const [testingVoicePhase, setTestingVoicePhase] = useState<'idle' | 'generating' | 'playing'>('idle');
  const [systemVoiceLabel, setSystemVoiceLabel] = useState<string | null>(null);
  const [localAIError, setLocalAIError] = useState<string | null>(null);
  const voiceTestRunIdRef = useRef(0);

  const activeCompanion = COMPANIONS[profile.activeCompanionId] || COMPANIONS.aoi;
  const [voiceCacheStats, setVoiceCacheStats] = useState<VoiceCacheStats>(() => ({
    count: 0,
    packCount: 0,
    totalPackPhrases: getVoicePackPhraseList(activeCompanion.id).length,
    hasFullPack: false,
  }));
  const companionMessages = useMemo(
    () => messages.filter((m) => m.companionId === activeCompanion.id),
    [activeCompanion.id, messages],
  );
  const bond = useMemo(() => getBondProgress(profile.bondXp), [profile.bondXp]);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);
  useEffect(() => {
    memoriesRef.current = memories;
  }, [memories]);

  // Theme sync
  useEffect(() => {
    const isDark = profile.theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', isDark ? '#0E0D14' : '#F6F5F8');
    }
  }, [profile.theme]);

  // Persist local cache (debounce larger arrays so rapid turns never block Android main thread)
  useEffect(() => {
    saveLocalProfile(profile);
  }, [profile]);
  useEffect(() => {
    const id = window.setTimeout(() => saveLocalMessages(messages), 350);
    return () => window.clearTimeout(id);
  }, [messages]);
  useEffect(() => {
    const id = window.setTimeout(() => saveLocalMemories(memories), 350);
    return () => window.clearTimeout(id);
  }, [memories]);

  // Helper transient HUD notice (quiet unboxed toast near top)
  const flashNotice = useCallback((msg: string) => {
    setStatusNotice(msg);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setStatusNotice(null), 2600);
  }, []);

  const clearPoseResetTimer = useCallback(() => {
    if (poseResetTimerRef.current !== null) {
      window.clearTimeout(poseResetTimerRef.current);
      poseResetTimerRef.current = null;
    }
  }, []);

  const schedulePoseReset = useCallback(
    (delayMs: number) => {
      clearPoseResetTimer();
      poseResetTimerRef.current = window.setTimeout(() => {
        setPose('standing');
        poseResetTimerRef.current = null;
      }, delayMs);
    },
    [clearPoseResetTimer],
  );

  // Cleanup media streams & audio on unmount
  const sendCameraCommand = useCallback((kind: CameraCommand['kind']) => {
    camCmdNonceRef.current += 1;
    setCameraCommand({ kind, nonce: camCmdNonceRef.current });
  }, []);

  const stopCamera = useCallback(() => {
    xrControllerRef.current?.stop();
    setXrActive(false);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
    setWorldAnchorEnabled(false);
    setFollowMode(false);
    setArViewMode('world');
    camCmdNonceRef.current += 1;
    setCameraCommand({ kind: 'reset', nonce: camCmdNonceRef.current });
    setRecenterNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
      window.cancelAnimationFrame(lipSyncRafRef.current);
      window.cancelAnimationFrame(vadRafRef.current);
      if (maxRecordTimerRef.current) window.clearTimeout(maxRecordTimerRef.current);
      if (vadSourceRef.current) {
        try {
          vadSourceRef.current.disconnect();
        } catch {
          // ignore
        }
        vadSourceRef.current = null;
      }
      activeAudioTurnRef.current += 1;
      audioQueueRef.current = [];
      isPlayingQueuedRef.current = false;
      if (voiceAbortRef.current) {
        voiceAbortRef.current.abort();
        voiceAbortRef.current = null;
      }
      if (stopOfflineSpeechRef.current) {
        stopOfflineSpeechRef.current();
        stopOfflineSpeechRef.current = null;
      }
      if (stopLocalRecRef.current) {
        stopLocalRecRef.current();
        stopLocalRecRef.current = null;
      }
      if (audioElRef.current) {
        audioElRef.current.onplay = null;
        audioElRef.current.onended = null;
        audioElRef.current.onerror = null;
        audioElRef.current.pause();
        audioElRef.current = null;
      }
      if (voicePackAbortRef.current) {
        voicePackAbortRef.current.abort();
        voicePackAbortRef.current = null;
      }
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => undefined);
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
      if (poseResetTimerRef.current !== null) window.clearTimeout(poseResetTimerRef.current);
    };
  }, [stopCamera]);

  // Subtle notice when network connectivity drops or recovers automatically
  useEffect(() => {
    if (prevOnlineRef.current !== isOnline) {
      prevOnlineRef.current = isOnline;
      if (!manualOffline) {
        flashNotice(
          isOnline
            ? 'Conexión recuperada · calidad completa'
            : 'Sin conexión · modo local activo',
        );
      }
    }
  }, [flashNotice, isOnline, manualOffline]);

  // Boot Firestore connection check & Google auth listener
  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        try {
          const cloudProfile = await ensureCloudProfile(
            nextUser.uid,
            nextUser.displayName?.split(' ')[0] || 'Tú',
          );
          setProfile(cloudProfile);
          const [cloudMessages, cloudMemories] = await Promise.all([
            fetchCloudMessages(nextUser.uid),
            fetchCloudMemories(nextUser.uid),
          ]);
          setMessages(cloudMessages);
          setMemories(cloudMemories);
        } catch (err) {
          console.error('Error syncing cloud state:', err);
        }
      }
    });
    return () => unsub();
  }, []);

  // Load saved local VRM models & active selection from IndexedDB
  useEffect(() => {
    let active = true;
    void (async () => {
      const [list, savedAnims] = await Promise.all([
        listStoredVRMs(),
        listStoredAnimations(),
      ]);
      if (!active) return;
      setVrmModels(list);
      setAnimations(savedAnims);
      const savedId = getActiveVRMId();
      if (savedId && list.some((m) => m.id === savedId)) {
        const blob = await getVRMBlob(savedId);
        if (!active) return;
        if (blob) {
          setActiveVrmIdState(savedId);
          setActiveVrmBlob(blob);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Load list of locally cached neural Spanish voices from OPFS & detect best system voice
  useEffect(() => {
    let active = true;
    void (async () => {
      const voices = await getStoredLocalVoices();
      if (active) setStoredVoices(voices);
    })();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const syncSysVoice = () => {
        if (active) setSystemVoiceLabel(getBestSystemSpanishVoiceName());
      };
      syncSysVoice();
      window.speechSynthesis.addEventListener('voiceschanged', syncSysVoice);
      return () => {
        active = false;
        window.speechSynthesis.removeEventListener('voiceschanged', syncSysVoice);
      };
    }
    return () => {
      active = false;
    };
  }, []);

  const refreshVoiceCacheStats = useCallback(async (companionId: CompanionId) => {
    const stats = await listCachedVoiceStats(companionId);
    setVoiceCacheStats(stats);
  }, []);

  // Refresh real cloud voice cache stats whenever active companion changes or settings open
  useEffect(() => {
    void refreshVoiceCacheStats(activeCompanion.id);
  }, [activeCompanion.id, refreshVoiceCacheStats, settingsOpen]);

  // Cancel active voice pack download when switching companions
  useEffect(() => {
    return () => {
      if (voicePackAbortRef.current) {
        voicePackAbortRef.current.abort();
        voicePackAbortRef.current = null;
      }
    };
  }, [activeCompanion.id]);

  const handleUpdateLocalPrefs = useCallback((patch: Partial<LocalAIPrefs>) => {
    setLocalPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveLocalAIPrefs(next);
      return next;
    });
  }, []);

  const handleDownloadLocalVoice = async (id: LocalVoiceOptionId) => {
    setLocalAIError(null);
    setBusyVoiceId(id);
    try {
      await downloadLocalVoice(id, setVoiceProgress);
      const list = await getStoredLocalVoices();
      setStoredVoices(list);
      handleUpdateLocalPrefs({ voiceId: id });
      flashNotice('Voz neural local descargada');
    } catch (err) {
      setLocalAIError(
        err instanceof Error ? err.message : 'No se pudo descargar la voz local.',
      );
    } finally {
      setBusyVoiceId(null);
      window.setTimeout(() => setVoiceProgress(null), 1200);
    }
  };

  const handleRemoveLocalVoice = async (id: LocalVoiceOptionId) => {
    setLocalAIError(null);
    try {
      await removeLocalVoice(id);
      clearPreviewWavCache(id);
      const list = await getStoredLocalVoices();
      setStoredVoices(list);
      flashNotice('Voz eliminada del almacenamiento');
    } catch {
      setLocalAIError('No se pudo eliminar la voz guardada.');
    }
  };

  const handleSaveLocalSettings = useCallback(() => {
    saveLocalAIPrefs(localPrefs);
    try {
      window.localStorage.setItem(MANUAL_OFFLINE_KEY, manualOffline ? '1' : '0');
    } catch {
      // ignore
    }
    flashNotice('Ajustes locales y voz guardados');
  }, [flashNotice, localPrefs, manualOffline]);

  const handleDownloadVoicePack = async () => {
    if (isOfflineMode) {
      setLocalAIError('Conéctate a internet para descargar la voz real de tu compañera.');
      return;
    }
    setLocalAIError(null);
    voicePackAbortRef.current?.abort();
    const controller = new AbortController();
    voicePackAbortRef.current = controller;
    const targetId = activeCompanion.id;
    const targetName = activeCompanion.name;

    try {
      const result = await downloadCompanionVoicePack({
        companionId: targetId,
        signal: controller.signal,
        onProgress: ({ percent, label }) => {
          setVoicePackProgress({ percent, label });
        },
      });
      await refreshVoiceCacheStats(targetId);
      flashNotice(
        result.downloaded > 0
          ? `Voz de ${targetName} guardada (${result.total} frases)`
          : `Voz de ${targetName} ya estaba guardada`,
      );
    } catch (err) {
      await refreshVoiceCacheStats(targetId);
      if ((err as Error)?.name === 'AbortError') {
        flashNotice('Descarga pausada · lo ya guardado sigue disponible');
      } else {
        setLocalAIError(
          err instanceof Error ? err.message : 'No se pudo descargar el paquete de voz actual.',
        );
      }
    } finally {
      if (voicePackAbortRef.current === controller) {
        voicePackAbortRef.current = null;
      }
      window.setTimeout(() => setVoicePackProgress(null), 1400);
    }
  };

  const handleCancelVoicePack = () => {
    voicePackAbortRef.current?.abort();
    voicePackAbortRef.current = null;
  };

  const handleClearVoicePack = async () => {
    setLocalAIError(null);
    await clearCachedVoiceClips(activeCompanion.id);
    await refreshVoiceCacheStats(activeCompanion.id);
    flashNotice(`Clips de voz de ${activeCompanion.name} eliminados`);
  };

  const handleDownloadLocalLLM = async () => {
    setLocalAIError(null);
    try {
      const device = await downloadAndLoadLocalLLM(setLlmProgress);
      setLlmReady(true);
      setLlmDevice(device);
      handleUpdateLocalPrefs({ llmCachedHint: true });
      flashNotice('Cerebro local listo sin internet');
    } catch (err) {
      setLocalAIError(
        err instanceof Error
          ? err.message
          : 'Tu navegador no pudo cargar el modelo local. Prueba cerrando otras pestañas.',
      );
      setLlmProgress(null);
    }
  };

  const handleClearLocalLLM = async () => {
    setLocalAIError(null);
    await clearLocalLLMCache();
    setLlmReady(false);
    setLlmDevice(null);
    setLlmProgress(null);
    handleUpdateLocalPrefs({ llmCachedHint: false });
    flashNotice('Cerebro local eliminado');
  };

  const handleDownloadLocalSTT = async () => {
    setLocalAIError(null);
    try {
      await downloadAndLoadLocalSTT(setSttProgress);
      setSttReady(true);
      handleUpdateLocalPrefs({ sttCachedHint: true });
      flashNotice('Whisper local listo');
    } catch (err) {
      setLocalAIError(
        err instanceof Error ? err.message : 'No se pudo descargar Whisper local.',
      );
      setSttProgress(null);
    }
  };

  const handleClearLocalSTT = async () => {
    setLocalAIError(null);
    await clearLocalSTTCache();
    setSttReady(false);
    setSttProgress(null);
    handleUpdateLocalPrefs({ sttCachedHint: false });
    flashNotice('Whisper local eliminado');
  };

  const handleUploadVRM = async (file: File) => {
    setVrmError(null);
    setVrmLoading(true);
    try {
      const meta = await saveVRMFile(file);
      setVrmModels((prev) => [meta, ...prev]);
      setActiveVRMId(meta.id);
      setActiveVrmIdState(meta.id);
      setActiveVrmBlob(file);
      flashNotice(`Modelo VRM cargado: ${meta.name}`);
    } catch (err) {
      setVrmError(
        err instanceof Error ? err.message : 'No se pudo guardar el archivo .vrm.',
      );
      setVrmLoading(false);
    }
  };

  const handleSelectVRM = async (id: string | null) => {
    setVrmError(null);
    if (!id) {
      setActiveVRMId(null);
      setActiveVrmIdState(null);
      setActiveVrmBlob(null);
      flashNotice('Avatar integrado activado');
      return;
    }
    const blob = await getVRMBlob(id);
    if (!blob) {
      setVrmError('No se encontró el modelo en el almacenamiento local.');
      return;
    }
    setActiveVRMId(id);
    setActiveVrmIdState(id);
    setActiveVrmBlob(blob);
    const chosen = vrmModels.find((m) => m.id === id);
    if (chosen) flashNotice(`Modelo VRM: ${chosen.name}`);
  };

  const handleDeleteVRM = async (id: string) => {
    await deleteStoredVRM(id);
    setVrmModels((prev) => prev.filter((m) => m.id !== id));
    if (activeVrmId === id) {
      setActiveVrmIdState(null);
      setActiveVrmBlob(null);
      flashNotice('Se volvió al avatar integrado');
    }
  };

  // Compact moment-organized catalog passed to Gemini cloud endpoints for precise animation selection
  const animationsCatalog = useMemo<AnimationCatalogItem[]>(
    () =>
      animations.slice(0, 32).map((a) => ({
        id: a.id,
        label: a.label,
        category: a.category,
        moment: a.moment ?? categoryToMoment(a.category),
        triggerWhen: a.triggerWhen ?? defaultTriggerWhen(a.category),
        mood: a.mood,
        isLoop: a.isLoop,
      })),
    [animations],
  );

  const triggerAnimation = useCallback(
    (
      id: string,
      isLoop?: boolean,
      queue?: Array<{ id: string; isLoop?: boolean; holdMs?: number }>,
    ) => {
      animNonceRef.current += 1;
      setAnimationCommand({ id, nonce: animNonceRef.current, isLoop, queue });
    },
    [],
  );

  // Detects two-step user requests like "camina y siéntate" or "saluda y baila"
  const detectRequestedSequence = useCallback(
    (text: string): StoredAnimationMeta[] => {
      if (animations.length < 2) return [];
      const norm = text
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      const checks: Array<{ cat: StoredAnimationMeta['category']; regex: RegExp }> = [
        { cat: 'greeting', regex: /\b(saluda|saludes|hola)\b/ },
        { cat: 'walk', regex: /\b(camina|camines|caminar|pasea|pasees|acercate|muevete)\b/ },
        { cat: 'dance', regex: /\b(baila|bailes|bailar)\b/ },
        { cat: 'sit', regex: /\b(sientate|sientes|sentada|sentarte|sentar)\b/ },
      ];
      const matches: Array<{ pos: number; anim: StoredAnimationMeta }> = [];
      for (const c of checks) {
        const m = norm.match(c.regex);
        if (!m || m.index === undefined) continue;
        const found = animations.find((a) => a.category === c.cat);
        if (found && !matches.some((x) => x.anim.id === found.id)) {
          matches.push({ pos: m.index, anim: found });
        }
      }
      matches.sort((a, b) => a.pos - b.pos);
      return matches.slice(0, 3).map((m) => m.anim);
    },
    [animations],
  );

  const runCloudAnimationAnalysis = useCallback(
    async (targets: StoredAnimationMeta[]) => {
      if (targets.length === 0 || isOfflineMode) return;
      setAnimAnalyzing(true);
      setAnimError(null);
      try {
        const energyMap = new Map(targets.map((t) => [t.id, t.motionEnergy]));
        const analyzed = await analyzeAnimationsWithAI(
          targets.slice(0, 40).map((item) => ({
            id: item.id,
            name: item.name,
            folderPath: item.folderPath,
            format: item.format,
            durationSec: item.durationSec,
            trackCount: item.trackCount,
            motionEnergy: item.motionEnergy,
            seamlessLoopScore: item.seamlessLoopScore,
          })),
        );
        if (analyzed.length > 0) {
          const updated = await updateAnimationMetas(
            analyzed.map((res) => ({
              id: res.id,
              label: res.label,
              category: res.category,
              moment: res.moment ?? categoryToMoment(res.category),
              triggerWhen: res.triggerWhen || defaultTriggerWhen(res.category),
              fadeSec: computeOptimalFadeSec(res.category, energyMap.get(res.id) ?? 0.3),
              mood: res.mood,
              isLoop: res.isLoop,
              keywords: res.keywords,
              description: res.description,
              aiAnalyzed: true,
            })),
          );
          setAnimations(updated);
          flashNotice(`IA ordenó ${analyzed.length} animaciones por momento`);
        }
      } catch (err) {
        setAnimError(
          err instanceof Error
            ? err.message
            : 'No se pudieron analizar con IA en la nube. Siguen listas localmente.',
        );
      } finally {
        setAnimAnalyzing(false);
      }
    },
    [flashNotice, isOfflineMode],
  );

  const handleUploadAnimations = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      const validFiles = list
        .map((file) => ({
          file,
          format: detectAnimationFormat(file.name),
        }))
        .filter((entry): entry is { file: File; format: NonNullable<typeof entry.format> } =>
          Boolean(entry.format),
        )
        .filter((entry) => entry.file.size <= 25 * 1024 * 1024)
        .slice(0, 40);

      if (validFiles.length === 0) {
        setAnimError('No se encontraron archivos válidos (.vrma, .fbx, .glb, .gltf o .bvh ≤ 25 MB).');
        return;
      }

      setAnimError(null);
      setAnimUploading(true);
      const newlySaved: StoredAnimationMeta[] = [];
      let skipped = 0;

      try {
        for (const { file, format } of validFiles) {
          try {
            const rawPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
            const folderPath = rawPath.includes('/')
              ? rawPath.slice(0, rawPath.lastIndexOf('/'))
              : undefined;
            const metrics = await inspectAnimationFile(file, format);
            const meta = inferAnimationMetaLocally({
              fileName: file.name,
              folderPath,
              format,
              sizeBytes: file.size,
              metrics,
            });
            await saveAnimationRecord(meta, file);
            newlySaved.push(meta);
          } catch {
            skipped += 1;
          }
        }

        const refreshed = await listStoredAnimations();
        setAnimations(refreshed);

        if (newlySaved.length === 0) {
          setAnimError('No se pudieron leer las animaciones seleccionadas.');
          return;
        }

        flashNotice(
          skipped > 0
            ? `${newlySaved.length} importadas (${skipped} omitidas)`
            : `${newlySaved.length} animaciones analizadas localmente`,
        );

        // Automatically refine metadata with cloud AI when connected
        if (!isOfflineMode) {
          void runCloudAnimationAnalysis(newlySaved);
        }
      } finally {
        setAnimUploading(false);
      }
    },
    [flashNotice, isOfflineMode, runCloudAnimationAnalysis],
  );

  const handleAnalyzeAllAnimations = useCallback(() => {
    void runCloudAnimationAnalysis(animations);
  }, [animations, runCloudAnimationAnalysis]);

  const handleUpdateAnimationCategory = useCallback(
    async (id: string, category: AnimationCategory) => {
      const target = animations.find((a) => a.id === id);
      const isLoop = ['idle', 'talking', 'walk', 'sit', 'dance'].includes(category);
      const updated = await updateAnimationMetas([
        {
          id,
          category,
          moment: categoryToMoment(category),
          triggerWhen: defaultTriggerWhen(category),
          fadeSec: computeOptimalFadeSec(category, target?.motionEnergy ?? 0.3),
          isLoop,
        },
      ]);
      setAnimations(updated);
    },
    [animations],
  );

  const handlePreviewAnimation = useCallback(
    (id: string) => {
      const chosen = animations.find((a) => a.id === id);
      if (!chosen) return;
      if (!activeVrmBlob) {
        flashNotice('Sube y activa un modelo .vrm para ver la animación');
        return;
      }
      triggerAnimation(chosen.id, chosen.isLoop);
      flashNotice(`Reproduciendo: ${chosen.label}`);
    },
    [activeVrmBlob, animations, flashNotice, triggerAnimation],
  );

  const handleDeleteAnimation = useCallback(async (id: string) => {
    await deleteStoredAnimation(id);
    setAnimations((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const handleClearAnimations = useCallback(async () => {
    await clearAllStoredAnimations();
    setAnimations([]);
    setAnimationCommand(null);
    flashNotice('Biblioteca de animaciones vaciada');
  }, [flashNotice]);

  // Start / Stop Live AR Camera
  const startCamera = useCallback(
    async (mode: 'environment' | 'user'): Promise<boolean> => {
      stopCamera();
      setCameraError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Tu navegador no permite cámara en vivo. Puedes subir una foto.');
        return false;
      }
      try {
        const isMobile =
          typeof window !== 'undefined' &&
          window.matchMedia('(pointer: coarse)').matches;
        const stream = await navigator.mediaDevices.getUserMedia({
          video: isMobile
            ? {
                facingMode: mode,
                width: { ideal: 640, max: 960 },
                height: { ideal: 960, max: 1280 },
                frameRate: { ideal: 30, max: 30 },
              }
            : { facingMode: mode, width: { ideal: 960 }, height: { ideal: 1280 } },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setCustomBackdropUrl(null);
        setCameraActive(true);
        flashNotice(mode === 'environment' ? 'Cámara trasera activa' : 'Cámara frontal activa');
        return true;
      } catch {
        setCameraError('No se pudo abrir la cámara. Revisa permisos o elige una foto.');
        flashNotice('Permiso de cámara denegado');
        return false;
      }
    },
    [flashNotice, stopCamera],
  );

  const handleToggleCamera = () => {
    if (cameraActive) {
      stopCamera();
      flashNotice('Cámara desactivada');
    } else {
      void startCamera(facingMode);
    }
  };

  const requestGyroPermission = useCallback(async (): Promise<boolean> => {
    try {
      const doe = DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      const dme = DeviceMotionEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      let ok = true;
      if (typeof doe?.requestPermission === 'function') {
        const perm = await doe.requestPermission();
        ok = ok && perm === 'granted';
      }
      if (typeof dme?.requestPermission === 'function') {
        await dme.requestPermission().catch(() => undefined);
      }
      return ok;
    } catch {
      return true;
    }
  }, []);

  // Dedicated left-sidebar 'Modo Cámara Real (AR)' button: always launches rear camera behind transparent Three.js canvas
  const handleToggleRealCameraAR = useCallback(() => {
    if (cameraActive && facingMode === 'environment') {
      stopCamera();
      setPlacementMode(false);
      flashNotice('Modo Cámara Real (AR) desactivado');
      return;
    }
    setFacingMode('environment');
    // Request gyroscope permission inside the user gesture before async camera setup
    const gyroTask = requestGyroPermission();
    void Promise.all([startCamera('environment'), gyroTask]).then(([ok, gyroOk]) => {
      if (!ok) return;
      setTransform((prev) => ({ ...prev, y: 0, z: prev.z ?? 0, rotY: 0 }));
      setPlacementMode(true);
      setArViewMode('world');
      setFollowMode(false);
      if (gyroOk) {
        setWorldAnchorEnabled(true);
      }
      setRecenterNonce((n) => n + 1);
      flashNotice('Apunta al suelo y toca «Usar este lugar»');
    });
  }, [cameraActive, facingMode, flashNotice, requestGyroPermission, startCamera, stopCamera]);

  const handleFlipCamera = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    if (cameraActive) {
      void startCamera(next);
    }
  };

  const handlePickBackdrop = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopCamera();
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCustomBackdropUrl(reader.result);
        flashNotice('Fondo actualizado');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Bond XP helper (uses ref to prevent stale closure overwrites on rapid turns)
  const grantBondXp = useCallback(
    async (delta: number) => {
      const nextXp = Math.min(1_000_000, profileRef.current.bondXp + delta);
      profileRef.current = { ...profileRef.current, bondXp: nextXp, updatedAt: Date.now() };
      setProfile((prev) => ({
        ...prev,
        bondXp: Math.min(1_000_000, prev.bondXp + delta),
        updatedAt: Date.now(),
      }));
      if (user && !isOfflineMode) {
        await updateCloudProfileField(user.uid, 'bondXp', nextXp).catch(console.error);
      }
    },
    [isOfflineMode, user],
  );

  const clearAudioQueue = useCallback(() => {
    activeAudioTurnRef.current += 1;
    audioQueueRef.current = [];
    isPlayingQueuedRef.current = false;
  }, []);

  // Play synthesized audio directly with AnalyserNode lip-sync driving the 3D mouth
  const playAudioBase64 = useCallback(
    async (audioBase64: string, mimeType: string, onFinished?: () => void) => {
      try {
        window.cancelAnimationFrame(lipSyncRafRef.current);
        speakingLevelRef.current = 0;
        if (audioElRef.current) {
          audioElRef.current.onplay = null;
          audioElRef.current.onended = null;
          audioElRef.current.onerror = null;
          audioElRef.current.pause();
          audioElRef.current = null;
        }
        setIsSpeaking(true);

        const audio = new Audio(`data:${mimeType};base64,${audioBase64}`);
        audioElRef.current = audio;

        // Connect Web Audio AnalyserNode for true syllable-synced lip animation
        let analyser: AnalyserNode | null = null;
        let dataArray: Uint8Array<ArrayBuffer> | null = null;
        try {
          if (!audioCtxRef.current) {
            audioCtxRef.current = new AudioContext();
          }
          if (audioCtxRef.current.state === 'suspended') {
            await audioCtxRef.current.resume();
          }
          const src = audioCtxRef.current.createMediaElementSource(audio);
          analyser = audioCtxRef.current.createAnalyser();
          analyser.fftSize = 256;
          dataArray = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
          src.connect(analyser);
          analyser.connect(audioCtxRef.current.destination);
        } catch {
          analyser = null;
        }

        const updateLevel = () => {
          if (!audioElRef.current || audioElRef.current.paused || audioElRef.current.ended) {
            speakingLevelRef.current = 0;
            return;
          }
          if (analyser && dataArray) {
            analyser.getByteFrequencyData(dataArray);
            let sum = 0;
            for (let i = 2; i < Math.min(28, dataArray.length); i++) sum += dataArray[i];
            const avg = sum / 26 / 160;
            speakingLevelRef.current = Math.min(1, Math.max(0, avg));
          } else {
            speakingLevelRef.current = 0.25 + Math.abs(Math.sin(performance.now() * 0.014)) * 0.55;
          }
          lipSyncRafRef.current = window.requestAnimationFrame(updateLevel);
        };

        const finish = () => {
          window.cancelAnimationFrame(lipSyncRafRef.current);
          speakingLevelRef.current = 0;
          if (onFinished) {
            onFinished();
          } else {
            setIsSpeaking(false);
          }
        };

        audio.onplay = () => {
          lipSyncRafRef.current = window.requestAnimationFrame(updateLevel);
        };
        audio.onended = finish;
        audio.onerror = finish;
        await audio.play();
      } catch (err) {
        window.cancelAnimationFrame(lipSyncRafRef.current);
        speakingLevelRef.current = 0;
        if (onFinished) {
          onFinished();
        } else {
          setIsSpeaking(false);
        }
        console.error('Speech playback error:', err);
      }
    },
    [],
  );

  // Gapless playback queue for streamed sentence-1 / sentence-2 MP3 chunks
  const enqueueAudioChunk = useCallback(
    (turnId: number, audioBase64: string, mimeType: string) => {
      if (turnId !== activeAudioTurnRef.current) return;
      audioQueueRef.current.push({ audioBase64, mimeType, turnId });

      const drainNext = () => {
        if (turnId !== activeAudioTurnRef.current) {
          isPlayingQueuedRef.current = false;
          return;
        }
        const next = audioQueueRef.current.shift();
        if (!next) {
          isPlayingQueuedRef.current = false;
          setIsSpeaking(false);
          return;
        }
        isPlayingQueuedRef.current = true;
        void playAudioBase64(next.audioBase64, next.mimeType, drainNext);
      };

      if (!isPlayingQueuedRef.current) {
        drainNext();
      }
    },
    [playAudioBase64],
  );

  // Local voice chain: cached real clip -> instant Web Speech (for live fallback) or off-thread Piper neural voice -> Web Speech
  const speakLocalFallback = useCallback(
    async (
      text: string,
      companionId: CompanionId,
      options?: { preferInstant?: boolean },
    ) => {
      if (!text.trim()) return;
      if (stopOfflineSpeechRef.current) {
        stopOfflineSpeechRef.current();
        stopOfflineSpeechRef.current = null;
      }

      const cached = await getCachedVoiceClip(companionId, text);
      if (cached) {
        await playAudioBase64(cached.audioBase64, cached.mimeType);
        return;
      }

      // On live cloud TTS fallback, start Web Speech immediately (~100ms, zero CPU freeze)
      // instead of waiting for heavy ONNX neural synthesis on Android.
      if (!options?.preferInstant && storedVoices.includes(localPrefs.voiceId)) {
        try {
          if (!audioCtxRef.current) {
            audioCtxRef.current = new AudioContext();
          }
          const wav = await synthesizeLocalVoiceWav(text, localPrefs.voiceId, 24000);
          setIsSpeaking(true);
          const stopFn = await playShapedLocalWav({
            blob: wav,
            audioCtx: audioCtxRef.current,
            pitch: localPrefs.voicePitch,
            softness: localPrefs.voiceSoftness,
            onLevel: (level) => {
              speakingLevelRef.current = level;
            },
            onEnd: () => {
              speakingLevelRef.current = 0;
              setIsSpeaking(false);
              stopOfflineSpeechRef.current = null;
            },
          });
          stopOfflineSpeechRef.current = stopFn;
          return;
        } catch (err) {
          console.warn('Local neural voice fallback to Web Speech:', err);
        }
      }

      stopOfflineSpeechRef.current = speakOfflineWithWebSpeech({
        text,
        companionId,
        pitchOverride: localPrefs.voicePitch,
        onLevel: (level) => {
          speakingLevelRef.current = level;
        },
        onStart: () => setIsSpeaking(true),
        onEnd: () => {
          speakingLevelRef.current = 0;
          setIsSpeaking(false);
          stopOfflineSpeechRef.current = null;
        },
      });
    },
    [localPrefs.voiceId, localPrefs.voicePitch, localPrefs.voiceSoftness, playAudioBase64, storedVoices],
  );

  // Synthesize on demand:
  // - Offline: 1) cached real cloud voice (exact match, instant!) -> 2) Piper neural voice -> 3) Web Speech
  // - Online: cloud TTS (with server model failover) + automatic local voice fallback if unavailable
  const playSpeech = useCallback(
    async (text: string, companionId: CompanionId) => {
      if (!text.trim()) return;
      clearAudioQueue();
      if (stopOfflineSpeechRef.current) {
        stopOfflineSpeechRef.current();
        stopOfflineSpeechRef.current = null;
      }
      if (audioElRef.current) {
        window.cancelAnimationFrame(lipSyncRafRef.current);
        speakingLevelRef.current = 0;
        audioElRef.current.onplay = null;
        audioElRef.current.onended = null;
        audioElRef.current.onerror = null;
        audioElRef.current.pause();
        audioElRef.current = null;
      }

      if (isOfflineMode) {
        await speakLocalFallback(text, companionId);
        return;
      }

      // Check local cache even online for instant replay of previously spoken lines
      const cachedOnline = await getCachedVoiceClip(companionId, text);
      if (cachedOnline) {
        await playAudioBase64(cachedOnline.audioBase64, cachedOnline.mimeType);
        return;
      }

      try {
        setIsSpeaking(true);
        const { audioBase64, mimeType } = await synthesizeCompanionSpeech({
          companionId,
          text,
        });
        void saveVoiceClip(companionId, text, audioBase64, mimeType, false).then(() =>
          refreshVoiceCacheStats(companionId),
        );
        await playAudioBase64(audioBase64, mimeType);
      } catch (err) {
        console.warn('Cloud TTS unavailable, using local voice fallback:', err);
        await speakLocalFallback(text, companionId);
      }
    },
    [
      clearAudioQueue,
      isOfflineMode,
      playAudioBase64,
      refreshVoiceCacheStats,
      speakLocalFallback,
    ],
  );

  const handleStopTestLocalVoice = useCallback(() => {
    voiceTestRunIdRef.current += 1;
    abortPiperWorker();
    clearAudioQueue();
    if (stopOfflineSpeechRef.current) {
      stopOfflineSpeechRef.current();
      stopOfflineSpeechRef.current = null;
    }
    if (audioElRef.current) {
      window.cancelAnimationFrame(lipSyncRafRef.current);
      audioElRef.current.onplay = null;
      audioElRef.current.onended = null;
      audioElRef.current.onerror = null;
      audioElRef.current.pause();
      audioElRef.current = null;
    }
    speakingLevelRef.current = 0;
    setIsSpeaking(false);
    setTestingVoice(false);
    setTestingVoicePhase('idle');
  }, [clearAudioQueue]);

  const handleTestLocalVoice = async () => {
    if (testingVoice) {
      handleStopTestLocalVoice();
      return;
    }
    setLocalAIError(null);
    const runId = ++voiceTestRunIdRef.current;

    // Unlock AudioContext SYNCHRONOUSLY inside user gesture so Android never silences delayed playback
    try {
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioContext();
      }
      if (audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => undefined);
      }
    } catch {
      // Web Speech fallback below still works without AudioContext
    }

    if (stopOfflineSpeechRef.current) {
      stopOfflineSpeechRef.current();
      stopOfflineSpeechRef.current = null;
    }

    const shortSample =
      activeCompanion.id === 'haru'
        ? 'Hola, qué calma hablar contigo hoy.'
        : activeCompanion.id === 'nori'
          ? 'Hola, qué alegría verte por aquí hoy.'
          : 'Hola, qué gusto platicar un ratito contigo.';

    const finishTest = () => {
      if (voiceTestRunIdRef.current !== runId) return;
      speakingLevelRef.current = 0;
      setIsSpeaking(false);
      setTestingVoice(false);
      setTestingVoicePhase('idle');
      stopOfflineSpeechRef.current = null;
    };

    setTestingVoice(true);

    // 1. If a Piper neural voice is downloaded, replay cached preview WAV instantly (0ms) or synthesize cleanly
    if (storedVoices.includes(localPrefs.voiceId)) {
      try {
        let wav = getCachedPreviewWav(localPrefs.voiceId, activeCompanion.id);
        if (!wav) {
          setTestingVoicePhase('generating');
          wav = await synthesizeLocalVoiceWav(shortSample, localPrefs.voiceId, 30000);
          if (voiceTestRunIdRef.current !== runId) return;
          setCachedPreviewWav(localPrefs.voiceId, activeCompanion.id, wav);
        }
        if (voiceTestRunIdRef.current !== runId) return;
        setTestingVoicePhase('playing');
        setIsSpeaking(true);
        if (!audioCtxRef.current) {
          audioCtxRef.current = new AudioContext();
        }
        const stopFn = await playShapedLocalWav({
          blob: wav,
          audioCtx: audioCtxRef.current,
          pitch: localPrefs.voicePitch,
          softness: localPrefs.voiceSoftness,
          onLevel: (level) => {
            speakingLevelRef.current = level;
          },
          onEnd: finishTest,
        });
        if (voiceTestRunIdRef.current !== runId) {
          stopFn();
          return;
        }
        stopOfflineSpeechRef.current = stopFn;
        return;
      } catch (err) {
        if (voiceTestRunIdRef.current !== runId) return;
        console.warn('Preview neural voice fallback:', err);
        setLocalAIError('La voz neural tardó demasiado; reproduciendo muestra rápida del sistema.');
      }
    }

    // 2. Try a real cached cloud voice greeting clip if already downloaded
    try {
      const sampleGreeting = getVoicePackPhraseList(activeCompanion.id)[0];
      if (sampleGreeting) {
        const cached = await getCachedVoiceClip(activeCompanion.id, sampleGreeting);
        if (voiceTestRunIdRef.current !== runId) return;
        if (cached) {
          setTestingVoicePhase('playing');
          await playAudioBase64(cached.audioBase64, cached.mimeType, finishTest);
          return;
        }
      }
    } catch {
      // continue to instant Web Speech preview
    }

    // 3. Instant system Spanish voice preview using the user's live tone slider
    if (voiceTestRunIdRef.current !== runId) return;
    setTestingVoicePhase('playing');
    stopOfflineSpeechRef.current = speakOfflineWithWebSpeech({
      text: shortSample,
      companionId: activeCompanion.id,
      pitchOverride: localPrefs.voicePitch,
      onLevel: (level) => {
        speakingLevelRef.current = level;
      },
      onStart: () => {
        if (voiceTestRunIdRef.current === runId) setIsSpeaking(true);
      },
      onEnd: finishTest,
    });
  };

  // Save extracted memories to state & Firestore (ref-backed to prevent duplicate entries)
  const persistNewMemories = useCallback(
    async (
      candidates: Array<{ title: string; detail: string; category: MemoryCategory }>,
      source: 'chat' | 'camera',
      companionId: CompanionId,
    ) => {
      if (candidates.length === 0) return;
      const existingTitles = new Set(memoriesRef.current.map((m) => m.title.toLowerCase()));
      const created: MemoryItem[] = [];
      for (const c of candidates) {
        const lower = c.title.toLowerCase();
        if (existingTitles.has(lower)) continue;
        existingTitles.add(lower);
        const item: MemoryItem = {
          id: createId('mem'),
          title: c.title,
          detail: c.detail,
          category: c.category,
          companionId,
          source,
          createdAt: Date.now(),
        };
        created.push(item);
        if (user && !isOfflineMode) {
          void saveCloudMemory(user.uid, item).catch(console.error);
        }
      }
      if (created.length > 0) {
        memoriesRef.current = [...created, ...memoriesRef.current];
        setMemories((prev) => [...created, ...prev]);
        flashNotice(`Recuerdo guardado: ${created[0].title}`);
      }
    },
    [flashNotice, isOfflineMode, user],
  );

  // Send text or transcribed voice message
  const handleSendMessage = useCallback(
    async (text: string, source: 'text' | 'voice' = 'text') => {
      const cleaned = text.trim();
      if (!cleaned || isThinking) return;
      setErrorMessage(null);
      setSubtitleSpeaker('user');
      setSubtitleText(cleaned);

      const userMsg: ChatMessage = {
        id: createId('msg'),
        role: 'user',
        text: cleaned,
        companionId: activeCompanion.id,
        source,
        createdAt: Date.now(),
      };
      setMessages((prev) => [...prev, userMsg]);
      if (user && !isOfflineMode) {
        void saveCloudMessage(user.uid, userMsg).catch(console.error);
      }

      setIsThinking(true);
      try {
        if (isOfflineMode) {
          let result: {
            reply: string;
            mood: CompanionMood;
            suggestedPose?: AvatarPose;
            newMemories: Array<{ title: string; detail: string; category: MemoryCategory }>;
          };

          if (llmReady) {
            try {
              const llmOut = await generateLocalLLMReply(
                {
                  companionId: activeCompanion.id,
                  userName: profile.displayName,
                  message: cleaned,
                  history: companionMessages,
                  memories,
                },
                (partialText) => {
                  setIsThinking(false);
                  setSubtitleSpeaker('companion');
                  setSubtitleText(partialText);
                },
              );
              result = {
                ...llmOut,
                newMemories: extractLocalMemories(cleaned, memories),
              };
            } catch (llmErr) {
              console.warn('Local LLM timed out or failed, using instant local reply:', llmErr);
              setLlmReady(false);
              setLlmDevice(null);
              setSttReady(false);
              flashNotice('Cerebro local muy pesado aquí · usando respuesta rápida');
              const lastAssistant = [...companionMessages]
                .reverse()
                .find((m) => m.role === 'assistant')?.text;
              result = getOfflineCompanionReply({
                companionId: activeCompanion.id,
                userName: profile.displayName,
                message: cleaned,
                memories,
                history: companionMessages,
                lastReply: lastAssistant,
              });
            }
          } else {
            await new Promise((resolve) => window.setTimeout(resolve, 220));
            const lastAssistant = [...companionMessages]
              .reverse()
              .find((m) => m.role === 'assistant')?.text;
            result = getOfflineCompanionReply({
              companionId: activeCompanion.id,
              userName: profile.displayName,
              message: cleaned,
              memories,
              history: companionMessages,
              lastReply: lastAssistant,
            });
          }

          setMood(result.mood);
          let chosenLocalAnim: StoredAnimationMeta | null = null;
          if (animations.length > 0) {
            const seq = detectRequestedSequence(cleaned);
            if (seq.length >= 2) {
              chosenLocalAnim = seq[seq.length - 1];
              triggerAnimation(
                seq[0].id,
                seq[0].isLoop,
                seq.slice(1).map((a) => ({ id: a.id, isLoop: a.isLoop })),
              );
            } else {
              chosenLocalAnim =
                seq[0] ??
                pickBestLocalAnimation(animations, {
                  message: cleaned,
                  reply: result.reply,
                  mood: result.mood,
                  suggestedPose: result.suggestedPose,
                });
              if (chosenLocalAnim) {
                triggerAnimation(chosenLocalAnim.id, chosenLocalAnim.isLoop);
              }
            }
          }

          if (chosenLocalAnim?.category === 'sit' || result.suggestedPose === 'sitting') {
            clearPoseResetTimer();
            setPose('sitting');
          } else if (chosenLocalAnim?.category === 'walk' || result.suggestedPose === 'walking') {
            clearPoseResetTimer();
            setPose('walking');
          } else if (result.suggestedPose) {
            clearPoseResetTimer();
            setPose(result.suggestedPose);
            if (result.suggestedPose === 'waving') {
              schedulePoseReset(3000);
            }
          } else if (result.mood === 'happy' && pose === 'standing' && !chosenLocalAnim) {
            setPose('waving');
            schedulePoseReset(3000);
          }

          setSubtitleSpeaker('companion');
          setSubtitleText(result.reply);

          const replyMsg: ChatMessage = {
            id: createId('msg'),
            role: 'assistant',
            text: result.reply,
            companionId: activeCompanion.id,
            mood: result.mood,
            source,
            createdAt: Date.now(),
          };
          setMessages((prev) => [...prev, replyMsg]);

          await persistNewMemories(result.newMemories, 'chat', activeCompanion.id);
          await grantBondXp(source === 'voice' ? 8 : 6);

          if (profile.autoSpeak) {
            void playSpeech(replyMsg.text, activeCompanion.id);
          }
          return;
        }

        clearAudioQueue();
        const turnId = activeAudioTurnRef.current;
        const companionIdSnapshot = activeCompanion.id;
        const poseSnapshot = pose;
        let receivedReply = false;
        let finalReplyText = '';
        const bufferedChunks: Array<{ index: number; audioBase64: string; mimeType: string; fullReply?: boolean }> = [];

        await sendChatStream(
          {
            companionId: companionIdSnapshot,
            userName: profile.displayName,
            message: cleaned,
            includeAudio: profile.autoSpeak,
            history: companionMessages,
            memories,
            animations: animationsCatalog,
          },
          {
            onReplyDelta: ({ mood: nextMood, reply: partial }) => {
              setIsThinking(false);
              setMood(nextMood);
              setSubtitleSpeaker('companion');
              setSubtitleText(partial);
            },
            onReply: (result) => {
              receivedReply = true;
              finalReplyText = result.reply;
              setIsThinking(false);
              setMood(result.mood);
              let chosenAnim: StoredAnimationMeta | null = null;
              if (animations.length > 0) {
                const seq = detectRequestedSequence(cleaned);
                if (seq.length >= 2) {
                  chosenAnim = seq[seq.length - 1];
                  triggerAnimation(
                    seq[0].id,
                    seq[0].isLoop,
                    seq.slice(1).map((a) => ({ id: a.id, isLoop: a.isLoop })),
                  );
                } else {
                  const cloudPick = result.animationId
                    ? animations.find((a) => a.id === result.animationId)
                    : null;
                  chosenAnim =
                    seq[0] ??
                    cloudPick ??
                    pickBestLocalAnimation(animations, {
                      message: cleaned,
                      reply: result.reply,
                      mood: result.mood,
                    });
                  if (chosenAnim) {
                    triggerAnimation(chosenAnim.id, chosenAnim.isLoop);
                  }
                }
                if (chosenAnim?.category === 'sit') {
                  clearPoseResetTimer();
                  setPose('sitting');
                } else if (chosenAnim?.category === 'walk') {
                  clearPoseResetTimer();
                  setPose('walking');
                }
              }
              if (!chosenAnim && result.mood === 'happy' && poseSnapshot === 'standing') {
                setPose('waving');
                schedulePoseReset(3200);
              }
              setSubtitleSpeaker('companion');
              setSubtitleText(result.reply);

              const replyMsg: ChatMessage = {
                id: createId('msg'),
                role: 'assistant',
                text: result.reply,
                companionId: companionIdSnapshot,
                mood: result.mood,
                source,
                createdAt: Date.now(),
              };
              setMessages((prev) => [...prev, replyMsg]);
              if (user) {
                void saveCloudMessage(user.uid, replyMsg).catch(console.error);
              }
              void grantBondXp(source === 'voice' ? 12 : 8);

              // Cache single-chunk clip if audio finished before final reply event
              if (bufferedChunks.length === 1 && bufferedChunks[0].fullReply) {
                const c = bufferedChunks[0];
                void saveVoiceClip(
                  companionIdSnapshot,
                  result.reply,
                  c.audioBase64,
                  c.mimeType,
                  false,
                ).then(() => refreshVoiceCacheStats(companionIdSnapshot));
              }
            },
            onAudioChunk: (chunk) => {
              bufferedChunks.push(chunk);
              if (chunk.fullReply && finalReplyText) {
                void saveVoiceClip(
                  companionIdSnapshot,
                  finalReplyText,
                  chunk.audioBase64,
                  chunk.mimeType,
                  false,
                ).then(() => refreshVoiceCacheStats(companionIdSnapshot));
              }
              if (profile.autoSpeak) {
                enqueueAudioChunk(turnId, chunk.audioBase64, chunk.mimeType);
              }
            },
            onMemories: (newMems) => {
              void persistNewMemories(newMems, 'chat', companionIdSnapshot);
            },
            onAudioError: (msg) => {
              console.warn('Chat TTS warning, using local voice fallback:', msg);
              if (profile.autoSpeak && finalReplyText) {
                flashNotice('Voz de respaldo activa');
                void speakLocalFallback(finalReplyText, companionIdSnapshot, {
                  preferInstant: true,
                });
              }
            },
          },
        );
        if (!receivedReply) {
          throw new Error('No se recibió respuesta.');
        }
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'No se pudo obtener respuesta.',
        );
      } finally {
        setIsThinking(false);
      }
    },
    [
      activeCompanion.id,
      animations,
      animationsCatalog,
      clearAudioQueue,
      clearPoseResetTimer,
      companionMessages,
      detectRequestedSequence,
      enqueueAudioChunk,
      flashNotice,
      grantBondXp,
      isOfflineMode,
      isThinking,
      llmReady,
      memories,
      persistNewMemories,
      playSpeech,
      pose,
      profile.autoSpeak,
      profile.displayName,
      refreshVoiceCacheStats,
      schedulePoseReset,
      speakLocalFallback,
      triggerAnimation,
      user,
    ],
  );

  // Cleanup helper for microphone VAD and max-duration timer
  const cleanupMicVad = useCallback(() => {
    window.cancelAnimationFrame(vadRafRef.current);
    vadRafRef.current = 0;
    if (maxRecordTimerRef.current) {
      window.clearTimeout(maxRecordTimerRef.current);
      maxRecordTimerRef.current = null;
    }
    if (vadSourceRef.current) {
      try {
        vadSourceRef.current.disconnect();
      } catch {
        // ignore
      }
      vadSourceRef.current = null;
    }
  }, []);

  // Fast single-hop voice recording (online) OR on-device SpeechRecognition (offline mode)
  const handleToggleRecord = useCallback(async () => {
    setErrorMessage(null);
    if (isRecording) {
      if (stopLocalRecRef.current) {
        stopLocalRecRef.current();
        stopLocalRecRef.current = null;
      }
      cleanupMicVad();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      setIsRecording(false);
      return;
    }

    // Interrupt any currently playing reply (cloud or local) so talking feels natural
    clearAudioQueue();
    voiceAbortRef.current?.abort();
    voiceAbortRef.current = null;
    if (stopOfflineSpeechRef.current) {
      stopOfflineSpeechRef.current();
      stopOfflineSpeechRef.current = null;
    }
    if (audioElRef.current) {
      window.cancelAnimationFrame(lipSyncRafRef.current);
      speakingLevelRef.current = 0;
      audioElRef.current.onplay = null;
      audioElRef.current.onended = null;
      audioElRef.current.onerror = null;
      audioElRef.current.pause();
      audioElRef.current = null;
      setIsSpeaking(false);
    }

    if (isOfflineMode && !sttReady) {
      setIsRecording(true);
      flashNotice('Escuchando (modo local)…');
      stopLocalRecRef.current = startLocalSpeechRecognition({
        onInterim: (preview) => {
          setSubtitleSpeaker('user');
          setSubtitleText(preview);
        },
        onFinal: (transcript) => {
          setIsRecording(false);
          stopLocalRecRef.current = null;
          void handleSendMessage(transcript, 'voice');
        },
        onError: (msg) => {
          setErrorMessage(msg);
        },
        onEnd: () => {
          setIsRecording(false);
          stopLocalRecRef.current = null;
        },
      });
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMessage('Tu navegador no admite grabación de voz.');
      return;
    }

    // Unlock AudioContext inside the tap gesture so Android allows instant TTS playback later
    try {
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioContext();
      }
      if (audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => undefined);
      }
    } catch {
      // ignore if AudioContext is restricted
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const preferredType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';

      let recorder: MediaRecorder;
      try {
        recorder = preferredType
          ? new MediaRecorder(stream, {
              mimeType: preferredType,
              audioBitsPerSecond: 20000,
            })
          : new MediaRecorder(stream, { audioBitsPerSecond: 20000 });
      } catch {
        recorder = preferredType
          ? new MediaRecorder(stream, { mimeType: preferredType })
          : new MediaRecorder(stream);
      }

      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      const companionIdSnapshot = activeCompanion.id;
      const userNameSnapshot = profile.displayName;
      const historySnapshot = companionMessages;
      const memoriesSnapshot = memories;
      const poseSnapshot = pose;
      const autoSpeakSnapshot = profile.autoSpeak;

      recorder.onstop = async () => {
        cleanupMicVad();
        setIsRecording(false);
        stream.getTracks().forEach((t) => t.stop());

        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        if (blob.size < 400) {
          setErrorMessage('No se detectó audio.');
          return;
        }

        voiceAbortRef.current?.abort();
        const abortController = new AbortController();
        voiceAbortRef.current = abortController;

        setIsTranscribing(true);

        if (isOfflineMode && sttReady) {
          try {
            const transcript = await transcribeLocalAudioBlob(blob);
            setIsTranscribing(false);
            if (!transcript) {
              setErrorMessage('No alcancé a escuchar voz clara.');
              return;
            }
            await handleSendMessage(transcript, 'voice');
          } catch (err) {
            setErrorMessage(
              err instanceof Error ? err.message : 'No se pudo transcribir localmente.',
            );
          } finally {
            setIsTranscribing(false);
          }
          return;
        }

        clearAudioQueue();
        const turnId = activeAudioTurnRef.current;

        // Immediately show a warm attentive reaction cue while streaming starts (like the reference video)
        setSubtitleSpeaker('companion');
        setSubtitleText('Mmm…');

        // If live AR camera is open, grab a lightweight snapshot so she hears AND sees simultaneously!
        let snapshotBase64: string | undefined;
        let snapshotMime: string | undefined;
        if (cameraActive && videoRef.current && canvasCaptureRef.current) {
          try {
            const video = videoRef.current;
            const canvas = canvasCaptureRef.current;
            const vw = video.videoWidth || 640;
            const vh = video.videoHeight || 480;
            const w = Math.min(512, vw);
            const h = Math.round((vh * w) / vw);
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(video, 0, 0, w, h);
              snapshotBase64 = canvas.toDataURL('image/jpeg', 0.65);
              snapshotMime = 'image/jpeg';
            }
          } catch {
            // proceed audio-only if snapshot fails
          }
        }

        let receivedReply = false;
        let lastReplyText = '';
        const pendingSingleChunks: Array<{ audioBase64: string; mimeType: string; fullReply?: boolean }> = [];
        try {
          const base64 = await blobToBase64(blob);
          await sendVoiceTurnStream(
            {
              companionId: companionIdSnapshot,
              userName: userNameSnapshot,
              audioBase64: base64,
              mimeType,
              imageBase64: snapshotBase64,
              imageMimeType: snapshotMime,
              includeAudio: autoSpeakSnapshot,
              history: historySnapshot,
              memories: memoriesSnapshot,
              animations: animationsCatalog,
            },
            {
              signal: abortController.signal,
              onReplyDelta: ({ mood: nextMood, reply: partial }) => {
                setIsTranscribing(false);
                setMood(nextMood);
                setSubtitleSpeaker('companion');
                setSubtitleText(partial);
              },
              onReply: (data) => {
                receivedReply = true;
                setIsTranscribing(false);

                const transcript = data.transcript.trim();
                if (!transcript) {
                  setErrorMessage('No alcancé a entender lo que dijiste.');
                  return;
                }

                const now = Date.now();
                const userMsg: ChatMessage = {
                  id: createId('msg'),
                  role: 'user',
                  text: transcript,
                  companionId: companionIdSnapshot,
                  source: 'voice',
                  createdAt: now,
                };
                const replyMsg: ChatMessage = {
                  id: createId('msg'),
                  role: 'assistant',
                  text: data.reply,
                  companionId: companionIdSnapshot,
                  mood: data.mood,
                  source: snapshotBase64 ? 'camera' : 'voice',
                  createdAt: now + 1,
                };

                setMood(data.mood);
                let chosenAnim: StoredAnimationMeta | null = null;
                if (animations.length > 0) {
                  const seq = detectRequestedSequence(transcript);
                  if (seq.length >= 2) {
                    chosenAnim = seq[seq.length - 1];
                    triggerAnimation(
                      seq[0].id,
                      seq[0].isLoop,
                      seq.slice(1).map((a) => ({ id: a.id, isLoop: a.isLoop })),
                    );
                  } else {
                    const cloudPick = data.animationId
                      ? animations.find((a) => a.id === data.animationId)
                      : null;
                    chosenAnim =
                      seq[0] ??
                      cloudPick ??
                      pickBestLocalAnimation(animations, {
                        message: transcript,
                        reply: data.reply,
                        mood: data.mood,
                      });
                    if (chosenAnim) {
                      triggerAnimation(chosenAnim.id, chosenAnim.isLoop);
                    }
                  }
                  if (chosenAnim?.category === 'sit') {
                    clearPoseResetTimer();
                    setPose('sitting');
                  } else if (chosenAnim?.category === 'walk') {
                    clearPoseResetTimer();
                    setPose('walking');
                  }
                }
                if (!chosenAnim && data.mood === 'happy' && poseSnapshot === 'standing') {
                  setPose('waving');
                  schedulePoseReset(3200);
                }
                lastReplyText = data.reply;
                setSubtitleSpeaker('companion');
                setSubtitleText(data.reply);

                setMessages((prev) => [...prev, userMsg, replyMsg]);
                if (user && !isOfflineMode) {
                  void saveCloudMessage(user.uid, userMsg).catch(console.error);
                  void saveCloudMessage(user.uid, replyMsg).catch(console.error);
                }

                if (data.newMemories.length > 0) {
                  void persistNewMemories(
                    data.newMemories,
                    snapshotBase64 ? 'camera' : 'chat',
                    companionIdSnapshot,
                  );
                }
                void grantBondXp(12);

                if (pendingSingleChunks.length === 1 && pendingSingleChunks[0].fullReply) {
                  const c = pendingSingleChunks[0];
                  void saveVoiceClip(
                    companionIdSnapshot,
                    data.reply,
                    c.audioBase64,
                    c.mimeType,
                    false,
                  ).then(() => refreshVoiceCacheStats(companionIdSnapshot));
                }
              },
              onAudioChunk: (chunk) => {
                pendingSingleChunks.push(chunk);
                if (chunk.fullReply && lastReplyText) {
                  void saveVoiceClip(
                    companionIdSnapshot,
                    lastReplyText,
                    chunk.audioBase64,
                    chunk.mimeType,
                    false,
                  ).then(() => refreshVoiceCacheStats(companionIdSnapshot));
                }
                if (autoSpeakSnapshot && !abortController.signal.aborted) {
                  enqueueAudioChunk(turnId, chunk.audioBase64, chunk.mimeType);
                }
              },
              onAudio: ({ audioBase64, mimeType: audioMime }) => {
                if (lastReplyText) {
                  void saveVoiceClip(
                    companionIdSnapshot,
                    lastReplyText,
                    audioBase64,
                    audioMime,
                    false,
                  ).then(() => refreshVoiceCacheStats(companionIdSnapshot));
                }
                if (autoSpeakSnapshot && !abortController.signal.aborted) {
                  enqueueAudioChunk(turnId, audioBase64, audioMime);
                }
              },
              onMemories: (newMems) => {
                void persistNewMemories(
                  newMems,
                  snapshotBase64 ? 'camera' : 'chat',
                  companionIdSnapshot,
                );
              },
              onAudioError: (msg) => {
                console.warn('Voice TTS warning, using local voice fallback:', msg);
                if (autoSpeakSnapshot && lastReplyText && !abortController.signal.aborted) {
                  flashNotice('Voz de respaldo activa');
                  void speakLocalFallback(lastReplyText, companionIdSnapshot, {
                    preferInstant: true,
                  });
                }
              },
            },
          );
        } catch (err) {
          if ((err as Error)?.name === 'AbortError') return;
          if (!receivedReply) {
            setErrorMessage(
              err instanceof Error ? err.message : 'No se pudo procesar tu audio.',
            );
          }
        } finally {
          setIsTranscribing(false);
          if (voiceAbortRef.current === abortController) {
            voiceAbortRef.current = null;
          }
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(100);
      setIsRecording(true);
      flashNotice(cameraActive ? 'Escuchando y mirando…' : 'Escuchando… habla natural');

      // Responsive silence auto-stop (VAD) matching the spontaneous cadence in the reference video
      if (audioCtxRef.current) {
        try {
          const ctx = audioCtxRef.current;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 512;
          src.connect(analyser);
          vadSourceRef.current = src;

          const samples = new Uint8Array(new ArrayBuffer(analyser.fftSize));
          let speechMs = 0;
          let hasSpoken = false;
          let lastVoiceAt = performance.now();
          let lastFrameAt = performance.now();

          const checkVolume = () => {
            if (!mediaRecorderRef.current || mediaRecorderRef.current.state !== 'recording') {
              return;
            }
            const now = performance.now();
            const dt = now - lastFrameAt;
            lastFrameAt = now;

            analyser.getByteTimeDomainData(samples);
            let sumSq = 0;
            for (let i = 0; i < samples.length; i++) {
              const centered = (samples[i] - 128) / 128;
              sumSq += centered * centered;
            }
            const rms = Math.sqrt(sumSq / samples.length);

            if (rms > 0.032) {
              speechMs += dt;
              lastVoiceAt = now;
              if (speechMs >= 120) hasSpoken = true;
            } else if (hasSpoken && now - lastVoiceAt > 680) {
              cleanupMicVad();
              if (mediaRecorderRef.current.state === 'recording') {
                mediaRecorderRef.current.stop();
              }
              return;
            }

            vadRafRef.current = window.requestAnimationFrame(checkVolume);
          };

          vadRafRef.current = window.requestAnimationFrame(checkVolume);
        } catch {
          // Manual tap-to-stop remains available if Web Audio VAD fails
        }
      }

      // Safety cap at 25 seconds so mobile uploads stay fast and within payload limits
      maxRecordTimerRef.current = window.setTimeout(() => {
        if (mediaRecorderRef.current?.state === 'recording') {
          cleanupMicVad();
          mediaRecorderRef.current.stop();
        }
      }, 25000);
    } catch {
      cleanupMicVad();
      setErrorMessage('No se pudo acceder al micrófono.');
    }
  }, [
    activeCompanion.id,
    animations,
    animationsCatalog,
    cameraActive,
    clearAudioQueue,
    clearPoseResetTimer,
    cleanupMicVad,
    companionMessages,
    detectRequestedSequence,
    enqueueAudioChunk,
    flashNotice,
    grantBondXp,
    handleSendMessage,
    isOfflineMode,
    isRecording,
    memories,
    persistNewMemories,
    pose,
    profile.autoSpeak,
    profile.displayName,
    refreshVoiceCacheStats,
    schedulePoseReset,
    speakLocalFallback,
    sttReady,
    triggerAnimation,
    user,
  ]);

  // Eye Button: Live Explorer Vision reaction (cloud online, or warm local awareness offline)
  const handleLookAround = useCallback(async () => {
    if (isAnalyzingVision || isThinking) return;
    setErrorMessage(null);
    setIsAnalyzingVision(true);
    setPose('curious');
    setMood('curious');
    flashNotice(`${activeCompanion.name} está mirando alrededor…`);

    if (isOfflineMode) {
      await new Promise((resolve) => window.setTimeout(resolve, 260));
      const frameSource = cameraActive ? videoRef.current : backdropImgRef.current;
      const observed = analyzeCameraFrameLocally(frameSource, activeCompanion.id);
      const localVision =
        observed ??
        getOfflineVisionReply({
          companionId: activeCompanion.id,
          cameraActive,
        });
      setLastTouch(null);
      setMood(localVision.mood);
      if (animations.length > 0) {
        const localAnim = pickBestLocalAnimation(animations, {
          reply: localVision.reply,
          mood: localVision.mood,
          suggestedPose: 'curious',
        });
        if (localAnim) triggerAnimation(localAnim.id, localAnim.isLoop);
      }
      setSubtitleSpeaker('companion');
      setSubtitleText(localVision.reply);

      const replyMsg: ChatMessage = {
        id: createId('msg'),
        role: 'assistant',
        text: localVision.reply,
        companionId: activeCompanion.id,
        mood: localVision.mood,
        source: 'camera',
        createdAt: Date.now(),
      };
      setMessages((prev) => [...prev, replyMsg]);
      await grantBondXp(6);
      setIsAnalyzingVision(false);
      if (profile.autoSpeak) {
        void playSpeech(replyMsg.text, activeCompanion.id);
      }
      return;
    }

    try {
      let imageBase64 = '';
      let mimeType = 'image/jpeg';

      if (cameraActive && videoRef.current && canvasCaptureRef.current) {
        const video = videoRef.current;
        const canvas = canvasCaptureRef.current;
        const w = Math.min(720, video.videoWidth || 640);
        const scale = w / (video.videoWidth || 640);
        const h = Math.round((video.videoHeight || 480) * scale);
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, w, h);
          imageBase64 = canvas.toDataURL('image/jpeg', 0.76);
        }
      } else {
        const src = customBackdropUrl || HERO_BACKDROP_URL;
        imageBase64 = src.startsWith('data:') ? src : await imageUrlToDataUrl(src);
        mimeType = imageBase64.includes('image/png') ? 'image/png' : 'image/jpeg';
      }

      const result = await sendExplorerVision({
        companionId: activeCompanion.id,
        userName: profile.displayName,
        imageBase64,
        mimeType,
        prompt: 'Observa este lugar con atención y reacciona con naturalidad a lo que ves.',
        memories,
      });

      setMood(result.mood);
      if (animations.length > 0) {
        const localAnim = pickBestLocalAnimation(animations, {
          reply: result.reply,
          mood: result.mood,
          suggestedPose: 'curious',
        });
        if (localAnim) triggerAnimation(localAnim.id, localAnim.isLoop);
      }
      setSubtitleSpeaker('companion');
      setSubtitleText(result.reply);

      const replyMsg: ChatMessage = {
        id: createId('msg'),
        role: 'assistant',
        text: result.reply,
        companionId: activeCompanion.id,
        mood: result.mood,
        source: 'camera',
        createdAt: Date.now(),
      };
      setMessages((prev) => [...prev, replyMsg]);
      if (user) {
        void saveCloudMessage(user.uid, replyMsg).catch(console.error);
      }

      await persistNewMemories(result.newMemories, 'camera', activeCompanion.id);
      await grantBondXp(16);

      if (profile.autoSpeak) {
        void playSpeech(replyMsg.text, activeCompanion.id);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'No se pudo analizar la vista actual.',
      );
    } finally {
      setIsAnalyzingVision(false);
    }
  }, [
    activeCompanion.id,
    activeCompanion.name,
    animations,
    cameraActive,
    customBackdropUrl,
    flashNotice,
    grantBondXp,
    isAnalyzingVision,
    isOfflineMode,
    isThinking,
    memories,
    persistNewMemories,
    playSpeech,
    profile.autoSpeak,
    profile.displayName,
    triggerAnimation,
    user,
  ]);

  // Left-side AR Controls
  const handleToggleWorldAnchor = useCallback(async () => {
    if (worldAnchorEnabled) {
      setWorldAnchorEnabled(false);
      setFollowMode(false);
      flashNotice('Anclaje espacial desactivado');
      return;
    }
    const ok = await requestGyroPermission();
    if (!ok) {
      flashNotice('Permiso de giroscopio denegado');
      return;
    }
    setWorldAnchorEnabled(true);
    setArViewMode('world');
    setRecenterNonce((n) => n + 1);
    flashNotice('Anclada en el espacio AR');
  }, [flashNotice, requestGyroPermission, worldAnchorEnabled]);

  const handleToggleFollowMode = useCallback(() => {
    if (!worldAnchorEnabled) {
      void handleToggleWorldAnchor().then(() => {
        setFollowMode(true);
      });
      flashNotice('Modo seguimiento activado');
      return;
    }
    setFollowMode((prev) => {
      const next = !prev;
      flashNotice(next ? 'Te sigue al girar la cámara' : 'Se queda en su lugar');
      return next;
    });
  }, [flashNotice, handleToggleWorldAnchor, worldAnchorEnabled]);

  const handleTouchInteract = useCallback(
    (event: ARTouchEvent) => {
      clearPoseResetTimer();
      setLastTouch(event);
      const reaction = getTouchReactionReply({
        companionId: activeCompanion.id,
        zone: event.zone,
        gesture: event.gesture,
        expression: event.expression,
        lastReply: subtitleSpeaker === 'companion' ? subtitleText : undefined,
      });
      setMood(reaction.mood);
      if (pose !== 'sitting') {
        setPose(reaction.pose);
        if (reaction.pose === 'waving' || reaction.pose === 'curious') {
          schedulePoseReset(2600);
        }
      }
      if (animations.length > 0 && pose !== 'sitting') {
        const joyAnim =
          event.zone === 'head'
            ? animations.find((a) => a.category === 'happy') ??
              animations.find((a) => a.category === 'greeting') ??
              animations.find((a) => a.category === 'dance') ??
              null
            : null;
        const anim =
          joyAnim ??
          pickBestLocalAnimation(animations, {
            mood: reaction.mood,
            suggestedPose: reaction.pose,
          });
        if (anim) triggerAnimation(anim.id, anim.isLoop);
      }
      setSubtitleSpeaker('companion');
      setSubtitleText(reaction.reply);

      // Log touch interaction reply directly in chat history (especially cheek surprised/angry puchero & head happy!)
      const touchMsg: ChatMessage = {
        id: createId('msg'),
        role: 'assistant',
        text: reaction.reply,
        companionId: activeCompanion.id,
        mood: reaction.mood,
        source: 'text',
        createdAt: Date.now(),
      };
      setMessages((prev) => [...prev, touchMsg]);
      if (user && !isOfflineMode) {
        void saveCloudMessage(user.uid, touchMsg).catch(console.error);
      }

      void grantBondXp(reaction.xp);
      if (profile.autoSpeak) {
        void playSpeech(reaction.reply, activeCompanion.id);
      }
    },
    [
      activeCompanion.id,
      animations,
      clearPoseResetTimer,
      grantBondXp,
      isOfflineMode,
      playSpeech,
      pose,
      profile.autoSpeak,
      schedulePoseReset,
      subtitleSpeaker,
      subtitleText,
      triggerAnimation,
      user,
    ],
  );

  const quickReplyChips = useMemo(
    () =>
      getQuickReplyChips({
        lastReply: subtitleSpeaker === 'companion' ? subtitleText : '',
        mood,
        pose,
        lastTouch,
        cameraActive,
      }),
    [cameraActive, lastTouch, mood, pose, subtitleSpeaker, subtitleText],
  );

  const handleResetHome = () => {
    clearPoseResetTimer();
    setLastTouch(null);
    setTransform(DEFAULT_TRANSFORM);
    sendCameraCommand('reset');
    setRecenterNonce((n) => n + 1);
    setPlacementMode(false);
    setPose('standing');
    setMood('happy');
    flashNotice('Posición y cámara centradas');
  };

  const handleCyclePose = () => {
    clearPoseResetTimer();
    setLastTouch(null);
    const idx = POSE_CYCLE.indexOf(pose);
    const next = POSE_CYCLE[(idx + 1) % POSE_CYCLE.length];
    setPose(next);
    if (animations.length > 0) {
      const localAnim = pickBestLocalAnimation(animations, {
        mood,
        suggestedPose: next,
      });
      if (localAnim) triggerAnimation(localAnim.id, localAnim.isLoop);
    }
    flashNotice(`Postura: ${POSE_LABELS[next]}`);
  };

  const handleEnterPlacement = () => {
    setSavedTransform(transform);
    setPlacementMode(true);
  };

  const handleConfirmPlacement = () => {
    setPlacementMode(false);
    // Align avatar straight toward the camera on y=0 floor plane and lock gyro baseline to current phone angle
    setTransform((prev) => ({
      ...prev,
      y: cameraActive ? 0 : prev.y,
      rotY: 0,
    }));
    setRecenterNonce((n) => n + 1);
    if (cameraActive) {
      // Request real WebXR 6DoF (meters + turns) directly inside this user gesture;
      // falls back seamlessly to gyroscope + accelerometer inertial tracking if unsupported.
      const xrTask = xrControllerRef.current?.start() ?? Promise.resolve(false);
      void Promise.all([xrTask, requestGyroPermission()]).then(([xrOk, gyroOk]) => {
        if (xrOk) {
          setWorldAnchorEnabled(true);
          setArViewMode('world');
          flashNotice('WebXR real activo · acércate o rodéala caminando');
          return;
        }
        if (gyroOk) {
          setWorldAnchorEnabled(true);
          setArViewMode('world');
          setRecenterNonce((n) => n + 1);
        }
        const inIframe = (() => {
          try {
            return window.self !== window.top;
          } catch {
            return true;
          }
        })();
        flashNotice(
          inIframe
            ? 'Sensores activos · abre la app fuera de la vista previa para WebXR real'
            : 'Anclada con sensores · acércate o rodéala con la cámara',
        );
      });
      return;
    }
    flashNotice('Lugar anclado al suelo · mirando al frente');
  };

  const handleCancelPlacement = () => {
    setTransform(savedTransform);
    setPlacementMode(false);
  };

  // Profile & Memory actions
  const handleSelectCompanion = async (id: CompanionId) => {
    clearPoseResetTimer();
    clearAudioQueue();
    voiceAbortRef.current?.abort();
    voiceAbortRef.current = null;
    if (stopOfflineSpeechRef.current) {
      stopOfflineSpeechRef.current();
      stopOfflineSpeechRef.current = null;
    }
    if (audioElRef.current) {
      window.cancelAnimationFrame(lipSyncRafRef.current);
      speakingLevelRef.current = 0;
      audioElRef.current.onplay = null;
      audioElRef.current.onended = null;
      audioElRef.current.onerror = null;
      audioElRef.current.pause();
      audioElRef.current = null;
    }
    setIsSpeaking(false);
    setProfile((prev) => ({ ...prev, activeCompanionId: id, updatedAt: Date.now() }));
    setMood('happy');
    setSubtitleSpeaker('companion');
    setSubtitleText(COMPANIONS[id].greeting);
    if (user && !isOfflineMode) {
      await updateCloudProfileField(user.uid, 'activeCompanionId', id).catch(console.error);
    }
  };

  const handleUpdateName = async (name: string) => {
    const cleaned = name.trim().slice(0, 40) || 'Tú';
    setProfile((prev) => ({ ...prev, displayName: cleaned, updatedAt: Date.now() }));
    if (user && !isOfflineMode) {
      await updateCloudProfileField(user.uid, 'displayName', cleaned).catch(console.error);
    }
  };

  const handleToggleAutoSpeak = async () => {
    const next = !profile.autoSpeak;
    setProfile((prev) => ({ ...prev, autoSpeak: next, updatedAt: Date.now() }));
    if (user && !isOfflineMode) {
      await updateCloudProfileField(user.uid, 'autoSpeak', next).catch(console.error);
    }
  };

  const handleToggleTheme = async () => {
    const next = profile.theme === 'dark' ? 'light' : 'dark';
    setProfile((prev) => ({ ...prev, theme: next, updatedAt: Date.now() }));
    if (user && !isOfflineMode) {
      await updateCloudProfileField(user.uid, 'theme', next).catch(console.error);
    }
  };

  const handleToggleManualOffline = () => {
    const next = !manualOffline;
    setManualOffline(next);
    try {
      window.localStorage.setItem(MANUAL_OFFLINE_KEY, next ? '1' : '0');
    } catch {
      // ignore
    }
    clearAudioQueue();
    voiceAbortRef.current?.abort();
    voiceAbortRef.current = null;
    if (stopOfflineSpeechRef.current) {
      stopOfflineSpeechRef.current();
      stopOfflineSpeechRef.current = null;
    }
    if (stopLocalRecRef.current) {
      stopLocalRecRef.current();
      stopLocalRecRef.current = null;
    }
    if (audioElRef.current) {
      window.cancelAnimationFrame(lipSyncRafRef.current);
      speakingLevelRef.current = 0;
      audioElRef.current.onplay = null;
      audioElRef.current.onended = null;
      audioElRef.current.onerror = null;
      audioElRef.current.pause();
      audioElRef.current = null;
    }
    setIsSpeaking(false);
    flashNotice(
      next
        ? 'Modo sin conexión activado (puedes probarlo ya)'
        : isOnline
          ? 'Modo en línea restaurado'
          : 'Modo automático (sin red ahora)',
    );
  };

  const handleAddMemory = async (item: {
    title: string;
    detail: string;
    category: MemoryCategory;
  }) => {
    const created: MemoryItem = {
      id: createId('mem'),
      title: item.title.trim().slice(0, 60),
      detail: item.detail.trim().slice(0, 240),
      category: item.category,
      companionId: activeCompanion.id,
      source: 'manual',
      createdAt: Date.now(),
    };
    memoriesRef.current = [created, ...memoriesRef.current];
    setMemories((prev) => [created, ...prev]);
    if (user && !isOfflineMode) await saveCloudMemory(user.uid, created).catch(console.error);
  };

  const handleUpdateMemory = async (
    id: string,
    patch: { title: string; detail: string; category: MemoryCategory },
  ) => {
    memoriesRef.current = memoriesRef.current.map((m) => (m.id === id ? { ...m, ...patch } : m));
    setMemories((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
    if (user && !isOfflineMode) await updateCloudMemory(user.uid, id, patch).catch(console.error);
  };

  const handleDeleteMemory = async (id: string) => {
    memoriesRef.current = memoriesRef.current.filter((m) => m.id !== id);
    setMemories((prev) => prev.filter((m) => m.id !== id));
    if (user && !isOfflineMode) await deleteCloudMemory(user.uid, id).catch(console.error);
  };

  const handleSignIn = async () => {
    setAuthBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch {
      setErrorMessage('No se pudo iniciar sesión con Google.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    try {
      await signOut(auth);
      const local = loadLocalState();
      setProfile(local.profile);
      setMessages(local.messages);
      setMemories(local.memories);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned || isThinking) return;
    setDraft('');
    void handleSendMessage(cleaned, 'text');
  };

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-[#0E0D14] select-none">
      {/* LAYER 0: Full-Screen Live Camera Feed OR Real-World Scenic Backdrop */}
      <video
        ref={videoRef}
        playsInline
        muted
        className={`absolute inset-0 w-full h-full object-cover z-0 ${
          cameraActive && !xrActive ? 'block' : 'hidden'
        }`}
      />
      {!cameraActive && (
        <img
          ref={backdropImgRef}
          src={customBackdropUrl || HERO_BACKDROP_URL}
          alt="Escena de fondo"
          loading="eager"
          decoding="async"
          fetchPriority="high"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover z-0"
        />
      )}
      <div className="pointer-events-none absolute inset-0 z-0 bg-gradient-to-b from-black/25 via-transparent to-black/55" />

      <canvas ref={canvasCaptureRef} className="hidden" />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        onChange={handlePickBackdrop}
        className="hidden"
      />

      {/* LAYER 1: Interactive 3D Anime Companion (Built-in or Custom VRM) */}
      <ARCompanionCanvas
        companionId={activeCompanion.id}
        mood={mood}
        pose={pose}
        speakingLevelRef={speakingLevelRef}
        transform={transform}
        placementMode={placementMode}
        worldAnchorEnabled={worldAnchorEnabled}
        followMode={followMode}
        arViewMode={arViewMode}
        cameraCommand={cameraCommand}
        recenterNonce={recenterNonce}
        cameraVideoRef={videoRef}
        cameraActive={cameraActive}
        xrControllerRef={xrControllerRef}
        onXrActiveChange={setXrActive}
        vrmBlob={activeVrmBlob}
        animations={animations}
        animationCommand={animationCommand}
        onVrmLoadingChange={setVrmLoading}
        onVrmError={setVrmError}
        onChangeTransform={setTransform}
        onRequestOrbitMode={() => {
          setFollowMode(false);
          setArViewMode('orbit');
        }}
        onTouchInteract={handleTouchInteract}
      />

      {/* LAYER 2A: Compact Right-Edge Vertical Camera Control Rail (never collides with title or head!) */}
      <div className="absolute top-4 right-3.5 z-20 flex flex-col items-end gap-2.5 pt-safe">
        <button
          onClick={handleToggleCamera}
          aria-label={cameraActive ? 'Desactivar cámara AR' : 'Activar cámara AR'}
          className={`min-h-[44px] min-w-[44px] rounded-full border flex items-center justify-center active:scale-95 transition cursor-pointer ${
            cameraActive
              ? 'bg-[#6CE588] border-[#6CE588] text-[#101A13]'
              : 'bg-black/55 border-white/25 text-white hover:bg-black/75'
          }`}
        >
          {cameraActive ? <Camera className="w-5 h-5" /> : <CameraOff className="w-5 h-5" />}
        </button>
        {cameraActive && (
          <button
            onClick={handleFlipCamera}
            aria-label="Cambiar cámara frontal o trasera"
            className="min-h-[44px] min-w-[44px] rounded-full bg-black/55 border border-white/25 text-white flex items-center justify-center hover:bg-black/75 active:scale-95 transition cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        )}
        <button
          onClick={() => void handleToggleWorldAnchor()}
          aria-label={worldAnchorEnabled ? 'Desactivar anclaje espacial AR' : 'Anclar en el espacio AR'}
          title="Anclaje espacial AR"
          className={`min-h-[44px] min-w-[44px] rounded-full border flex items-center justify-center active:scale-95 transition cursor-pointer ${
            worldAnchorEnabled
              ? 'bg-[#6CE588] border-[#6CE588] text-[#101A13]'
              : 'bg-black/55 border-white/25 text-white hover:bg-black/75'
          }`}
        >
          <Compass className="w-4 h-4" />
        </button>
        {worldAnchorEnabled && (
          <button
            onClick={() => {
              setFollowMode(false);
              setArViewMode((prev) => {
                const next = prev === 'world' ? 'orbit' : 'world';
                flashNotice(
                  next === 'world'
                    ? 'AR Fijada en el mundo real'
                    : 'Órbita 360° alrededor del avatar',
                );
                return next;
              });
            }}
            aria-label={arViewMode === 'world' ? 'Cambiar a Órbita 360' : 'Cambiar a AR Fijada'}
            className="min-h-[36px] px-2.5 rounded-full bg-black/60 border border-white/25 text-white text-[10px] font-semibold hover:bg-black/75 active:scale-95 transition cursor-pointer whitespace-nowrap"
          >
            {arViewMode === 'world' ? 'AR Fija' : 'Órbita'}
          </button>
        )}
        {worldAnchorEnabled && (
          <button
            onClick={handleToggleFollowMode}
            aria-label={followMode ? 'Desactivar seguimiento al girar' : 'Activar seguimiento al girar'}
            title="Seguir tu mirada"
            className={`min-h-[44px] min-w-[44px] rounded-full border flex items-center justify-center active:scale-95 transition cursor-pointer ${
              followMode
                ? 'bg-[#E87A90] border-[#FFE6EE] text-[#140D14]'
                : 'bg-black/55 border-white/25 text-white hover:bg-black/75'
            }`}
          >
            <Footprints className="w-4 h-4" />
          </button>
        )}
        <button
          onClick={() => fileInputRef.current?.click()}
          aria-label="Elegir foto de fondo"
          className="min-h-[44px] min-w-[44px] rounded-full bg-black/55 border border-white/25 text-white flex items-center justify-center hover:bg-black/75 active:scale-95 transition cursor-pointer"
        >
          <ImagePlus className="w-4 h-4" />
        </button>

        {(cameraActive || worldAnchorEnabled) && !placementMode && (
          <>
            <div className="h-1" aria-hidden="true" />
            <button
              type="button"
              onClick={() => {
                setFollowMode(false);
                setArViewMode('orbit');
                sendCameraCommand('top');
                flashNotice('Vista desde arriba · gira con 1 dedo 360°');
              }}
              aria-label="Ver desde arriba"
              title="Vista desde arriba"
              className="min-h-[40px] min-w-[40px] rounded-full bg-black/55 border border-white/25 text-white flex items-center justify-center hover:bg-black/75 active:scale-95 transition cursor-pointer"
            >
              <ArrowDownToLine className="w-4 h-4" />
            </button>
          </>
        )}
      </div>

      {/* LAYER 2B: Minimalist Left-Side Vertical AR HUD (Matching Reference Videos!) */}
      <nav
        aria-label="Controles AR"
        className="absolute left-3.5 top-4 z-20 flex flex-col gap-3 pt-safe"
      >
        <button
          onClick={() => setSettingsOpen(true)}
          aria-label="Ajustes y compañera"
          className="min-h-[44px] min-w-[44px] rounded-full bg-black/50 border border-white/25 text-white flex items-center justify-center hover:bg-black/70 active:scale-95 transition cursor-pointer"
        >
          <Settings className="w-5 h-5" />
        </button>

        <button
          onClick={() => {
            setMemoryTab('memories');
            setMemoryDrawerOpen(true);
          }}
          aria-label="Vínculo, recuerdos e historial"
          className="min-h-[44px] min-w-[44px] rounded-full bg-black/50 border border-white/25 text-white flex items-center justify-center hover:bg-black/70 active:scale-95 transition cursor-pointer"
        >
          <Zap className="w-5 h-5" />
        </button>

        <div className="h-2" aria-hidden="true" />

        <button
          onClick={handleResetHome}
          aria-label="Centrar compañera"
          className="min-h-[44px] min-w-[44px] rounded-full bg-black/50 border border-white/25 text-white flex items-center justify-center hover:bg-black/70 active:scale-95 transition cursor-pointer"
        >
          <Home className="w-5 h-5" />
        </button>

        <button
          onClick={handleCyclePose}
          aria-label={`Cambiar postura (actual: ${POSE_LABELS[pose]})`}
          className="min-h-[44px] min-w-[44px] rounded-full bg-black/50 border border-white/25 text-white flex items-center justify-center hover:bg-black/70 active:scale-95 transition cursor-pointer"
        >
          <PersonStanding className="w-5 h-5" />
        </button>

        <button
          onClick={() => void handleLookAround()}
          disabled={isAnalyzingVision}
          aria-label="Modo Visión: mirar alrededor"
          className={`min-h-[44px] min-w-[44px] rounded-full border flex items-center justify-center active:scale-95 transition cursor-pointer disabled:opacity-60 ${
            isAnalyzingVision
              ? 'bg-[#E87A90] border-[#E87A90] text-[#140D14]'
              : 'bg-black/50 border-white/25 text-white hover:bg-black/70'
          }`}
        >
          <Eye className="w-5 h-5" />
        </button>

        <button
          onClick={handleEnterPlacement}
          aria-label="Colocar compañera en el escenario"
          className={`min-h-[44px] min-w-[44px] rounded-full border flex items-center justify-center active:scale-95 transition cursor-pointer ${
            placementMode
              ? 'bg-[#6CE588] border-[#6CE588] text-[#101A13]'
              : 'bg-black/50 border-white/25 text-white hover:bg-black/70'
          }`}
        >
          <MapPin className="w-5 h-5" />
        </button>

        <button
          onClick={handleToggleRealCameraAR}
          aria-label={cameraActive ? 'Desactivar Modo Cámara Real (AR)' : 'Activar Modo Cámara Real (AR)'}
          title="Modo Cámara Real (AR)"
          className={`min-h-[44px] min-w-[44px] rounded-full border flex items-center justify-center active:scale-95 transition cursor-pointer ${
            cameraActive && facingMode === 'environment'
              ? 'bg-[#6CE588] border-[#6CE588] text-[#101A13]'
              : 'bg-black/50 border-white/25 text-white hover:bg-black/70'
          }`}
        >
          <Scan className="w-5 h-5" />
        </button>
      </nav>

      {/* Quiet Top-Center Companion Identity / Transient Notice */}
      <div className="pointer-events-none absolute top-5 left-1/2 -translate-x-1/2 z-20 pt-safe text-center max-w-[55vw]">
        <p className="font-display text-sm font-semibold text-white drop-shadow-[0_1px_6px_rgba(0,0,0,0.85)] truncate">
          {vrmLoading
            ? 'Cargando modelo VRM…'
            : statusNotice || `${activeCompanion.name} · Nv. ${bond.level}`}
        </p>
      </div>

      {/* LAYER 3: Placement Confirmation Buttons OR Subtitle + Floating Bottom Bar */}
      {placementMode ? (
        <div className="absolute inset-x-0 bottom-10 z-20 flex flex-col items-center gap-3 px-6 pb-safe">
          <p className="text-xs font-medium text-white text-center drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
            {cameraActive
              ? 'Apunta al suelo · Arrastra para mover o alejar · Pellizca para escalar'
              : 'Arrastra para mover · Pellizca para escalar · Gira con 2 dedos para rotar'}
          </p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() =>
                setTransform((prev) => ({ ...prev, rotY: (prev.rotY ?? 0) - Math.PI / 8 }))
              }
              aria-label="Rotar a la izquierda"
              className="min-h-[44px] min-w-[44px] rounded-full bg-black/60 border border-white/25 text-white flex items-center justify-center hover:bg-black/75 active:scale-95 transition cursor-pointer"
            >
              <RotateCcw className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setTransform((prev) => ({ ...prev, rotY: 0 }));
                setRecenterNonce((n) => n + 1);
              }}
              className="min-h-[40px] px-3.5 rounded-full bg-black/60 border border-white/25 text-white text-xs font-medium hover:bg-black/75 active:scale-95 transition cursor-pointer"
            >
              Centrar giro
            </button>
            <button
              type="button"
              onClick={() =>
                setTransform((prev) => ({ ...prev, rotY: (prev.rotY ?? 0) + Math.PI / 8 }))
              }
              aria-label="Rotar a la derecha"
              className="min-h-[44px] min-w-[44px] rounded-full bg-black/60 border border-white/25 text-white flex items-center justify-center hover:bg-black/75 active:scale-95 transition cursor-pointer"
            >
              <RotateCw className="w-5 h-5" />
            </button>
          </div>
          <button
            onClick={handleConfirmPlacement}
            className="min-h-[48px] w-full max-w-[240px] rounded-xl bg-[#6CE588] text-[#0E1A11] text-sm font-semibold hover:brightness-105 active:scale-[0.98] transition cursor-pointer"
          >
            Usar este lugar
          </button>
          <button
            onClick={handleCancelPlacement}
            className="min-h-[44px] w-full max-w-[240px] rounded-xl bg-black/60 border border-white/25 text-white text-sm font-medium hover:bg-black/75 active:scale-[0.98] transition cursor-pointer"
          >
            Cancelar
          </button>
        </div>
      ) : (
        <div className="absolute inset-x-0 bottom-0 z-20 px-4 pb-4 pb-safe flex flex-col items-center gap-3">
          {/* Expressive Centered Subtitle */}
          <div className="max-w-lg w-full text-center px-2 space-y-1.5">
            {isSpeaking && (
              <div className="flex items-center justify-center gap-1 h-4" aria-hidden="true">
                {[0, 110, 220, 90, 180].map((delay, idx) => (
                  <span
                    key={idx}
                    style={{ animationDelay: `${delay}ms` }}
                    className="w-1 h-3.5 rounded-full bg-[#F5C6D0] animate-voice-bar"
                  />
                ))}
              </div>
            )}

            <p
              className={`text-[15px] sm:text-base leading-snug font-bold text-balance ${
                subtitleSpeaker === 'user' ? 'text-white/95' : 'text-white'
              }`}
              style={{
                textShadow:
                  subtitleSpeaker === 'companion'
                    ? '-1px -1px 0 #C82A7E, 1px -1px 0 #C82A7E, -1px 1px 0 #C82A7E, 1px 1px 0 #C82A7E, 0 0 12px rgba(232,68,148,0.85), 0 2px 6px rgba(0,0,0,0.9)'
                    : '0 1px 4px rgba(0,0,0,0.95)',
              }}
            >
              {isThinking || isAnalyzingVision
                ? `${activeCompanion.name} está pensando…`
                : isTranscribing
                  ? 'Respondiendo…'
                  : subtitleText}
            </p>

            {(errorMessage || cameraError) && (
              <p className="text-xs font-medium text-[#FFD0D9] drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]">
                {errorMessage || cameraError}
              </p>
            )}
          </div>

          {/* Contextual 3 Quick-Reply Chips (Exact Reference Video 2 UX!) */}
          {!isThinking && !isAnalyzingVision && !isRecording && !draft.trim() && quickReplyChips.length > 0 && (
            <div className="w-full max-w-lg grid grid-cols-3 gap-2">
              {quickReplyChips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => {
                    setLastTouch(null);
                    void handleSendMessage(chip, 'text');
                  }}
                  className="min-h-[42px] px-2.5 py-1.5 rounded-xl bg-black/70 border border-white/22 text-white text-[11px] leading-tight font-medium text-center hover:bg-black/85 active:scale-[0.97] transition cursor-pointer line-clamp-2"
                >
                  {chip}
                </button>
              ))}
            </div>
          )}

          {/* Bottom Input Bar + Circular Mic Button (Exact AnataSekai Ergonomics!) */}
          <div className="w-full max-w-lg flex items-center gap-2.5">
            <form
              onSubmit={handleSubmitForm}
              className="flex-1 min-w-0 min-h-[50px] pl-4 pr-1.5 rounded-full bg-black/58 border border-white/25 flex items-center gap-2"
            >
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={500}
                placeholder="Pregunta algo…"
                disabled={isThinking || isRecording}
                className="flex-1 min-w-0 bg-transparent text-[15px] text-white placeholder:text-white/65 focus:outline-none"
              />
              {draft.trim() ? (
                <button
                  type="submit"
                  disabled={isThinking || isRecording}
                  className="min-h-[38px] px-4 rounded-full bg-white/18 hover:bg-white/28 text-white text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
                >
                  Enviar
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void playSpeech(subtitleText, activeCompanion.id)}
                  disabled={isSpeaking || !subtitleText}
                  aria-label="Escuchar respuesta en voz alta"
                  className="min-h-[38px] min-w-[38px] rounded-full text-white/85 hover:text-white hover:bg-white/15 flex items-center justify-center transition shrink-0 cursor-pointer disabled:opacity-40"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
              )}
            </form>

            <button
              type="button"
              onClick={() => void handleToggleRecord()}
              disabled={isThinking || isTranscribing}
              aria-label={isRecording ? 'Detener y enviar voz' : 'Hablar por micrófono'}
              className={`min-h-[54px] min-w-[54px] shrink-0 rounded-full border-2 flex items-center justify-center active:scale-95 transition cursor-pointer disabled:opacity-50 ${
                isRecording
                  ? 'bg-[#E87A90] border-[#FFE6EE] text-[#140D14]'
                  : 'bg-black/62 border-[#6CE588] text-white hover:bg-black/78'
              }`}
            >
              {isRecording ? <Square className="w-5 h-5 fill-current" /> : <Mic className="w-6 h-6" />}
            </button>
          </div>
        </div>
      )}

      {/* SETTINGS & COMPANION DRAWER */}
      <ARDrawer
        open={settingsOpen}
        title="Ajustes y Compañera"
        onClose={() => setSettingsOpen(false)}
      >
        <LocalAISection
          activeCompanionName={activeCompanion.name}
          isOfflineMode={isOfflineMode}
          aiMode={manualOffline ? 'local' : 'auto'}
          onChangeAIMode={(mode: AIMode) => {
            const next = mode === 'local';
            if (next !== manualOffline) handleToggleManualOffline();
          }}
          prefs={localPrefs}
          onUpdatePrefs={handleUpdateLocalPrefs}
          storedVoices={storedVoices}
          voiceCacheStats={voiceCacheStats}
          voicePackProgress={voicePackProgress}
          onDownloadVoicePack={() => void handleDownloadVoicePack()}
          onCancelVoicePack={handleCancelVoicePack}
          onClearVoicePack={() => void handleClearVoicePack()}
          llmReady={llmReady}
          llmDevice={llmDevice}
          sttReady={sttReady}
          voiceProgress={voiceProgress}
          llmProgress={llmProgress}
          sttProgress={sttProgress}
          busyVoiceId={busyVoiceId}
          testingVoice={testingVoice}
          testingVoicePhase={testingVoicePhase}
          systemVoiceLabel={systemVoiceLabel}
          localError={localAIError}
          onDownloadVoice={(id) => void handleDownloadLocalVoice(id)}
          onRemoveVoice={(id) => void handleRemoveLocalVoice(id)}
          onTestVoice={() => void handleTestLocalVoice()}
          onStopTestVoice={handleStopTestLocalVoice}
          onSaveLocalSettings={handleSaveLocalSettings}
          onDownloadLLM={() => void handleDownloadLocalLLM()}
          onClearLLM={() => void handleClearLocalLLM()}
          onDownloadSTT={() => void handleDownloadLocalSTT()}
          onClearSTT={() => void handleClearLocalSTT()}
        />
        <VRMModelSection
          models={vrmModels}
          activeVrmId={activeVrmId}
          loadingVrm={vrmLoading}
          vrmError={vrmError}
          onUploadVRM={(file) => void handleUploadVRM(file)}
          onSelectVRM={(id) => void handleSelectVRM(id)}
          onDeleteVRM={(id) => void handleDeleteVRM(id)}
        />
        <VRMAnimationsSection
          animations={animations}
          hasActiveVrm={Boolean(activeVrmBlob)}
          uploading={animUploading}
          analyzing={animAnalyzing}
          isOffline={isOfflineMode}
          error={animError}
          onUploadFiles={(files) => void handleUploadAnimations(files)}
          onAnalyzeWithAI={handleAnalyzeAllAnimations}
          onUpdateCategory={(id, category) => void handleUpdateAnimationCategory(id, category)}
          onPreview={handlePreviewAnimation}
          onDelete={(id) => void handleDeleteAnimation(id)}
          onClearAll={() => void handleClearAnimations()}
        />
        <ProfileView
          profile={profile}
          isSignedIn={Boolean(user)}
          userEmail={user?.email ?? null}
          authBusy={authBusy}
          onSelectCompanion={(id) => void handleSelectCompanion(id)}
          onUpdateName={(name) => void handleUpdateName(name)}
          onToggleAutoSpeak={() => void handleToggleAutoSpeak()}
          onToggleTheme={() => void handleToggleTheme()}
          manualOffline={manualOffline}
          onToggleManualOffline={handleToggleManualOffline}
          onSignIn={() => void handleSignIn()}
          onSignOut={() => void handleSignOut()}
        />
      </ARDrawer>

      {/* BOND, MEMORIES & HISTORY DRAWER */}
      <ARDrawer
        open={memoryDrawerOpen}
        title="Vínculo y Recuerdos"
        onClose={() => setMemoryDrawerOpen(false)}
      >
        <div className="px-4 sm:px-6 pt-3 pb-1 flex items-center gap-2 border-b border-black/[0.06] dark:border-white/[0.06]">
          <button
            onClick={() => setMemoryTab('memories')}
            className={`min-h-[38px] px-4 rounded-lg text-xs font-semibold transition cursor-pointer ${
              memoryTab === 'memories'
                ? 'bg-[#E87A90] text-[#140D14]'
                : 'text-[#6E6A7C] dark:text-[#A9A3B8] hover:bg-black/5 dark:hover:bg-white/5'
            }`}
          >
            Recuerdos ({memories.length})
          </button>
          <button
            onClick={() => setMemoryTab('history')}
            className={`min-h-[38px] px-4 rounded-lg text-xs font-semibold transition cursor-pointer ${
              memoryTab === 'history'
                ? 'bg-[#E87A90] text-[#140D14]'
                : 'text-[#6E6A7C] dark:text-[#A9A3B8] hover:bg-black/5 dark:hover:bg-white/5'
            }`}
          >
            Historial ({companionMessages.length})
          </button>
        </div>

        {memoryTab === 'memories' ? (
          <MemoriesView
            memories={memories}
            activeCompanionId={activeCompanion.id}
            onAddMemory={(item) => void handleAddMemory(item)}
            onUpdateMemory={(id, patch) => void handleUpdateMemory(id, patch)}
            onDeleteMemory={(id) => void handleDeleteMemory(id)}
          />
        ) : (
          <div className="px-4 sm:px-6 py-4 space-y-3">
            {companionMessages.length === 0 ? (
              <p className="text-sm text-[#6E6A7C] dark:text-[#A9A3B8] text-center py-8">
                Aún no hay mensajes con {activeCompanion.name}.
              </p>
            ) : (
              companionMessages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'} space-y-1`}
                >
                  <span className="text-[11px] text-[#6E6A7C] dark:text-[#A9A3B8] px-1">
                    {m.role === 'user' ? 'Tú' : activeCompanion.name}
                    {m.source === 'camera' ? ' · Visión' : m.source === 'voice' ? ' · Voz' : ''}
                  </span>
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-[#E87A90] text-[#140D14] font-medium'
                        : 'bg-white dark:bg-[#1E1B2A] border border-black/[0.06] dark:border-white/[0.07]'
                    }`}
                  >
                    {m.text}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </ARDrawer>

      <OfflineIndicator manualOffline={manualOffline} />
    </div>
  );
}
