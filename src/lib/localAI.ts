import type { VoiceId } from '@diffusionstudio/vits-web';
import { COMPANIONS } from './companions';
import type { ChatMessage, CompanionId, CompanionMood, MemoryCategory, MemoryItem } from './types';

export type LocalVoiceOptionId =
  | 'es_MX-claude-high'
  | 'es_ES-mls_9972-low'
  | 'es_ES-sharvard-medium';

export interface LocalVoiceOption {
  id: LocalVoiceOptionId;
  label: string;
  region: string;
  sizeLabel: string;
  description: string;
}

export const LOCAL_VOICE_OPTIONS: LocalVoiceOption[] = [
  {
    id: 'es_MX-claude-high',
    label: 'Claude (Español MX)',
    region: 'Alta calidad',
    sizeLabel: '~63 MB',
    description: 'Voz femenina clara y cálida; con tono juvenil suena muy cercana al estilo anime.',
  },
  {
    id: 'es_ES-mls_9972-low',
    label: 'MLS Femenina (Español ES)',
    region: 'Ligera',
    sizeLabel: '~28 MB',
    description: 'Descarga más rápida y menor consumo en teléfonos con poca memoria.',
  },
  {
    id: 'es_ES-sharvard-medium',
    label: 'Sharvard (Español ES)',
    region: 'Media',
    sizeLabel: '~60 MB',
    description: 'Buena claridad y ritmo natural para respuestas cotidianas.',
  },
];

const LOCAL_PREFS_KEY = 'kirasekai_local_ai_prefs_v1';

export interface LocalAIPrefs {
  voiceId: LocalVoiceOptionId;
  /** 0.96–1.18 playback pitch/formant lift. 1.09 gives a sweeter, younger anime feel. */
  voicePitch: number;
  /** 0–1 gentle high-frequency softness/warmth shaping. */
  voiceSoftness: number;
  llmCachedHint: boolean;
  sttCachedHint: boolean;
}

const DEFAULT_PREFS: LocalAIPrefs = {
  voiceId: 'es_MX-claude-high',
  voicePitch: 1.02,
  voiceSoftness: 0.6,
  llmCachedHint: false,
  sttCachedHint: false,
};

export function loadLocalAIPrefs(): LocalAIPrefs {
  try {
    const raw = window.localStorage.getItem(LOCAL_PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<LocalAIPrefs>;
    const validVoice = LOCAL_VOICE_OPTIONS.some((v) => v.id === parsed.voiceId)
      ? (parsed.voiceId as LocalVoiceOptionId)
      : DEFAULT_PREFS.voiceId;
    const voicePitch =
      typeof parsed.voicePitch === 'number' && Number.isFinite(parsed.voicePitch)
        ? Math.min(1.14, Math.max(0.94, parsed.voicePitch))
        : DEFAULT_PREFS.voicePitch;
    const voiceSoftness =
      typeof parsed.voiceSoftness === 'number' && Number.isFinite(parsed.voiceSoftness)
        ? Math.min(1, Math.max(0, parsed.voiceSoftness))
        : DEFAULT_PREFS.voiceSoftness;
    return {
      voiceId: validVoice,
      voicePitch,
      voiceSoftness,
      llmCachedHint: Boolean(parsed.llmCachedHint),
      sttCachedHint: Boolean(parsed.sttCachedHint),
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveLocalAIPrefs(prefs: LocalAIPrefs): void {
  try {
    window.localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

export interface ProgressState {
  percent: number;
  label: string;
}

// ---------- BACKGROUND WEB WORKER CLIENT (Prevents UI freeze on Android!) ----------

interface PendingCall {
  resolve: (value: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  onProgress?: (p: ProgressState) => void;
  onToken?: (text: string) => void;
}

let workerInstance: Worker | null = null;
let nextCallId = 1;
const pendingCalls = new Map<number, PendingCall>();

let llmLoadedFlag = false;
let llmDeviceUsed: 'webgpu' | 'wasm' | null = null;
let sttLoadedFlag = false;

function getAIWorker(): Worker {
  if (!workerInstance) {
    workerInstance = new Worker(new URL('../workers/localAIWorker.ts', import.meta.url), {
      type: 'module',
    });
    workerInstance.onmessage = (event: MessageEvent) => {
      const data = event.data as {
        id: number;
        type: 'progress' | 'token' | 'done' | 'error';
        percent?: number;
        label?: string;
        text?: string;
        result?: Record<string, unknown>;
        error?: string;
      };
      const entry = pendingCalls.get(data.id);
      if (!entry) return;

      if (data.type === 'progress') {
        entry.onProgress?.({
          percent: data.percent ?? 0,
          label: data.label ?? 'Procesando…',
        });
      } else if (data.type === 'token') {
        if (data.text) entry.onToken?.(data.text);
      } else if (data.type === 'done') {
        pendingCalls.delete(data.id);
        entry.resolve(data.result ?? {});
      } else if (data.type === 'error') {
        pendingCalls.delete(data.id);
        entry.reject(new Error(data.error || 'Error en el motor local.'));
      }
    };
    workerInstance.onerror = (ev) => {
      const message = ev.message || 'El motor local dejó de responder.';
      for (const [, entry] of pendingCalls) {
        entry.reject(new Error(message));
      }
      pendingCalls.clear();
      llmLoadedFlag = false;
      sttLoadedFlag = false;
      workerInstance = null;
    };
  }
  return workerInstance;
}

export function abortAndResetLocalWorker(): void {
  if (workerInstance) {
    try {
      workerInstance.terminate();
    } catch {
      // ignore
    }
    workerInstance = null;
  }
  for (const [, entry] of pendingCalls) {
    entry.reject(new Error('Generación local cancelada para evitar bloqueo.'));
  }
  pendingCalls.clear();
  llmLoadedFlag = false;
  llmDeviceUsed = null;
  sttLoadedFlag = false;
}

function callWorker(
  payload: Record<string, unknown>,
  callbacks?: {
    onProgress?: (p: ProgressState) => void;
    onToken?: (text: string) => void;
    transfer?: Transferable[];
    firstTokenTimeoutMs?: number;
    totalTimeoutMs?: number;
  },
): Promise<Record<string, unknown>> {
  const worker = getAIWorker();
  const id = nextCallId++;
  return new Promise((resolve, reject) => {
    let settled = false;
    let firstTokenSeen = false;
    let firstTokenTimer: number | null = null;
    let totalTimer: number | null = null;

    const clearTimers = () => {
      if (firstTokenTimer !== null) {
        window.clearTimeout(firstTokenTimer);
        firstTokenTimer = null;
      }
      if (totalTimer !== null) {
        window.clearTimeout(totalTimer);
        totalTimer = null;
      }
    };

    const triggerTimeout = (reason: string) => {
      if (settled) return;
      settled = true;
      clearTimers();
      pendingCalls.delete(id);
      // Terminate busy WASM worker immediately so Android CPU & VRM avatar recover right away.
      abortAndResetLocalWorker();
      reject(new Error(reason));
    };

    if (callbacks?.firstTokenTimeoutMs && callbacks.firstTokenTimeoutMs > 0) {
      firstTokenTimer = window.setTimeout(() => {
        if (!settled && !firstTokenSeen) {
          triggerTimeout('TIMEOUT_LOCAL_LLM');
        }
      }, callbacks.firstTokenTimeoutMs);
    }

    if (callbacks?.totalTimeoutMs && callbacks.totalTimeoutMs > 0) {
      totalTimer = window.setTimeout(() => {
        if (!settled) {
          triggerTimeout('TIMEOUT_LOCAL_TOTAL');
        }
      }, callbacks.totalTimeoutMs);
    }

    pendingCalls.set(id, {
      resolve: (val) => {
        if (settled) return;
        settled = true;
        clearTimers();
        resolve(val);
      },
      reject: (err) => {
        if (settled) return;
        settled = true;
        clearTimers();
        reject(err);
      },
      onProgress: callbacks?.onProgress,
      onToken: (text) => {
        if (!firstTokenSeen) {
          firstTokenSeen = true;
          if (firstTokenTimer !== null) {
            window.clearTimeout(firstTokenTimer);
            firstTokenTimer = null;
          }
        }
        callbacks?.onToken?.(text);
      },
    });

    try {
      worker.postMessage({ ...payload, id }, callbacks?.transfer ?? []);
    } catch (err) {
      settled = true;
      clearTimers();
      pendingCalls.delete(id);
      reject(err instanceof Error ? err : new Error('No se pudo enviar datos al motor local.'));
    }
  });
}

export function isLocalLLMLoaded(): boolean {
  return llmLoadedFlag;
}

export function getLocalLLMDevice(): 'webgpu' | 'wasm' | null {
  return llmDeviceUsed;
}

export function isLocalSTTLoaded(): boolean {
  return sttLoadedFlag;
}

// ---------- LOCAL NEURAL SPANISH VOICE (Piper / VITS-Web via OPFS + Worker) ----------

let vitsModulePromise: Promise<typeof import('@diffusionstudio/vits-web')> | null = null;

async function getVits() {
  if (!vitsModulePromise) {
    vitsModulePromise = import('@diffusionstudio/vits-web');
  }
  return vitsModulePromise;
}

export async function getStoredLocalVoices(): Promise<LocalVoiceOptionId[]> {
  try {
    const tts = await getVits();
    const list = await tts.stored();
    const allowed = new Set<string>(LOCAL_VOICE_OPTIONS.map((v) => v.id));
    return list.filter((id): id is LocalVoiceOptionId => allowed.has(id));
  } catch {
    return [];
  }
}

export async function downloadLocalVoice(
  voiceId: LocalVoiceOptionId,
  onProgress: (p: ProgressState) => void,
): Promise<void> {
  const tts = await getVits();
  onProgress({ percent: 2, label: 'Conectando con el repositorio de voz…' });
  await tts.download(voiceId as VoiceId, (progress) => {
    const pct =
      progress.total > 0
        ? Math.max(0, Math.min(100, Math.round((progress.loaded / progress.total) * 100)))
        : 10;
    const mb = (progress.loaded / (1024 * 1024)).toFixed(1);
    const totalMb = progress.total > 0 ? ` / ${(progress.total / (1024 * 1024)).toFixed(0)} MB` : '';
    onProgress({ percent: pct, label: `Descargando voz · ${mb}${totalMb}` });
  });
  onProgress({ percent: 100, label: 'Voz guardada en tu teléfono' });
}

export async function removeLocalVoice(voiceId: LocalVoiceOptionId): Promise<void> {
  const tts = await getVits();
  await tts.remove(voiceId as VoiceId);
}

let piperWorker: Worker | null = null;
let piperNextId = 1;
const piperPending = new Map<
  number,
  { resolve: (blob: Blob) => void; reject: (err: Error) => void; timer: number }
>();

export function abortPiperWorker(): void {
  if (piperWorker) {
    try {
      piperWorker.terminate();
    } catch {
      // ignore
    }
    piperWorker = null;
  }
  for (const [, entry] of piperPending) {
    window.clearTimeout(entry.timer);
    entry.reject(new Error('Voz neural cancelada.'));
  }
  piperPending.clear();
}

function getPiperWorker(): Worker {
  if (!piperWorker) {
    piperWorker = new Worker(new URL('../workers/piperWorker.ts', import.meta.url), {
      type: 'module',
    });
    piperWorker.onmessage = (event: MessageEvent) => {
      const data = event.data as {
        id: number;
        ok: boolean;
        buffer?: ArrayBuffer;
        type?: string;
        error?: string;
      };
      const entry = piperPending.get(data.id);
      if (!entry) return;
      piperPending.delete(data.id);
      window.clearTimeout(entry.timer);
      if (data.ok && data.buffer) {
        entry.resolve(new Blob([data.buffer], { type: data.type || 'audio/x-wav' }));
      } else {
        entry.reject(new Error(data.error || 'No se pudo sintetizar la voz neural local.'));
      }
    };
    piperWorker.onerror = (ev) => {
      const msg = ev.message || 'El sintetizador local dejó de responder.';
      for (const [, entry] of piperPending) {
        window.clearTimeout(entry.timer);
        entry.reject(new Error(msg));
      }
      piperPending.clear();
      piperWorker = null;
    };
  }
  return piperWorker;
}

const previewWavCache = new Map<string, Blob>();

export function getCachedPreviewWav(voiceId: LocalVoiceOptionId, companionId: CompanionId): Blob | null {
  return previewWavCache.get(`${voiceId}:${companionId}`) ?? null;
}

export function setCachedPreviewWav(voiceId: LocalVoiceOptionId, companionId: CompanionId, blob: Blob): void {
  if (previewWavCache.size > 6) {
    const firstKey = previewWavCache.keys().next().value;
    if (firstKey) previewWavCache.delete(firstKey);
  }
  previewWavCache.set(`${voiceId}:${companionId}`, blob);
}

export function clearPreviewWavCache(voiceId?: LocalVoiceOptionId): void {
  if (!voiceId) {
    previewWavCache.clear();
    return;
  }
  for (const key of Array.from(previewWavCache.keys())) {
    if (key.startsWith(`${voiceId}:`)) previewWavCache.delete(key);
  }
}

export async function synthesizeLocalVoiceWav(
  text: string,
  voiceId: LocalVoiceOptionId,
  timeoutMs = 22000,
): Promise<Blob> {
  const cleanText = text
    .replace(/[*_~`#]/g, '')
    .replace(/…+/g, ', ')
    .replace(/\.{2,}/g, ', ')
    .replace(/\s+[—–-]\s+/g, ', ')
    .replace(/[¡¿]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 260);
  if (!cleanText) {
    throw new Error('Texto vacío para voz local.');
  }

  if (typeof Worker === 'undefined') {
    const tts = await getVits();
    return tts.predict({ text: cleanText, voiceId: voiceId as VoiceId });
  }

  const worker = getPiperWorker();
  const id = piperNextId++;
  return new Promise<Blob>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      if (!piperPending.has(id)) return;
      piperPending.delete(id);
      // Terminate stuck ONNX worker immediately so Android CPU & VRM rendering recover cleanly.
      abortPiperWorker();
      reject(new Error('TIMEOUT_PIPER_TTS'));
    }, timeoutMs);

    piperPending.set(id, { resolve, reject, timer });
    try {
      worker.postMessage({ id, text: cleanText, voiceId });
    } catch (err) {
      window.clearTimeout(timer);
      piperPending.delete(id);
      reject(err instanceof Error ? err : new Error('No se pudo iniciar la voz local.'));
    }
  });
}

/**
 * Plays a Piper WAV blob through Web Audio with warm, natural human timbre shaping
 * (removes metallic harshness while keeping chest warmth) and drives real-time lip-sync.
 */
export async function playShapedLocalWav(params: {
  blob: Blob;
  audioCtx: AudioContext;
  pitch: number;
  softness: number;
  onLevel: (level: number) => void;
  onEnd: () => void;
}): Promise<() => void> {
  const { blob, audioCtx, pitch, softness, onLevel, onEnd } = params;
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume().catch(() => undefined);
  }
  const arrayBuffer = await blob.arrayBuffer();
  const decoded = await audioCtx.decodeAudioData(arrayBuffer.slice(0));

  const clampedSoftness = Math.min(1, Math.max(0, softness));
  const source = audioCtx.createBufferSource();
  source.buffer = decoded;
  source.playbackRate.value = Math.min(1.16, Math.max(0.92, pitch));

  // Keep natural chest warmth instead of thinning voice into a tinny robot
  const highpass = audioCtx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 85;
  highpass.Q.value = 0.6;

  // Subtle low-mid body warmth scaled by softness slider
  const warmth = audioCtx.createBiquadFilter();
  warmth.type = 'lowshelf';
  warmth.frequency.value = 230;
  warmth.gain.value = 0.5 + clampedSoftness * 2.4;

  // Very gentle vocal clarity without harsh synthetic peak
  const presence = audioCtx.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.value = 2400;
  presence.Q.value = 0.9;
  presence.gain.value = 0.8 - clampedSoftness * 0.6;

  // Tame metallic high-frequency sibilance common in compact ONNX voices
  const shelf = audioCtx.createBiquadFilter();
  shelf.type = 'highshelf';
  shelf.frequency.value = 3600;
  shelf.gain.value = (0.35 - clampedSoftness) * 5.8;

  const compressor = audioCtx.createDynamicsCompressor();
  compressor.threshold.value = -18;
  compressor.knee.value = 18;
  compressor.ratio.value = 3;
  compressor.attack.value = 0.01;
  compressor.release.value = 0.16;

  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 256;
  const freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

  source.connect(highpass);
  highpass.connect(warmth);
  warmth.connect(presence);
  presence.connect(shelf);
  shelf.connect(compressor);
  compressor.connect(analyser);
  analyser.connect(audioCtx.destination);

  let stopped = false;
  let rafId = 0;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    window.cancelAnimationFrame(rafId);
    onLevel(0);
    try {
      source.stop();
    } catch {
      // already ended
    }
    try {
      source.disconnect();
      highpass.disconnect();
      warmth.disconnect();
      presence.disconnect();
      shelf.disconnect();
      compressor.disconnect();
      analyser.disconnect();
    } catch {
      // ignore
    }
  };

  const pumpLevel = () => {
    if (stopped) return;
    analyser.getByteFrequencyData(freqData);
    let sum = 0;
    for (let i = 2; i < Math.min(30, freqData.length); i++) sum += freqData[i];
    const level = Math.min(1, Math.max(0, sum / 28 / 140));
    onLevel(level);
    rafId = window.requestAnimationFrame(pumpLevel);
  };

  source.onended = () => {
    if (stopped) return;
    stop();
    onEnd();
  };

  source.start();
  rafId = window.requestAnimationFrame(pumpLevel);
  return stop;
}

// ---------- LOCAL ON-DEVICE LLM (Off-thread in Web Worker + Live Token Streaming) ----------

export async function downloadAndLoadLocalLLM(
  onProgress: (p: ProgressState) => void,
): Promise<'webgpu' | 'wasm'> {
  if (llmLoadedFlag && llmDeviceUsed) {
    onProgress({ percent: 100, label: 'Cerebro local listo en memoria' });
    return llmDeviceUsed;
  }
  const result = await callWorker({ type: 'load_llm' }, { onProgress });
  llmDeviceUsed = result.device === 'webgpu' ? 'webgpu' : 'wasm';
  llmLoadedFlag = true;
  return llmDeviceUsed;
}

export async function unloadLocalLLM(): Promise<void> {
  if (workerInstance && llmLoadedFlag) {
    await callWorker({ type: 'unload_llm' }).catch(() => undefined);
  }
  llmLoadedFlag = false;
  llmDeviceUsed = null;
}

export async function clearLocalLLMCache(): Promise<void> {
  await unloadLocalLLM();
  if ('caches' in window) {
    const names = await caches.keys();
    for (const name of names) {
      const cache = await caches.open(name);
      const reqs = await cache.keys();
      for (const req of reqs) {
        if (req.url.includes('Qwen2.5-0.5B-Instruct')) {
          await cache.delete(req);
        }
      }
    }
  }
}

function inferMoodFromReply(text: string): CompanionMood {
  const lower = text.toLowerCase();
  if (/\b(jaja|jeje|genial|encanta|feliz|alegr|bien|qué bien|que bien|super|súper|vamos)\b/.test(lower)) {
    return 'happy';
  }
  if (/\b(sonroj|tonto|boba|ay\b|verguenza|vergüenza|lindo|linda|cariño|tiern)\b/.test(lower)) {
    return 'shy';
  }
  if (/\b(broma|picar|pícar|guiñ|molest)\b/.test(lower)) {
    return 'teasing';
  }
  if (/\b(mmm|curios|enserio|en serio|seguro|a ver|\?)\b/.test(lower)) {
    return 'curious';
  }
  if (/\b(siento|tranquil|descansa|calma|pesado|triste|respir)\b/.test(lower)) {
    return 'thoughtful';
  }
  return 'neutral';
}

function inferPoseFromConversation(
  userMessage: string,
  reply: string,
): 'standing' | 'sitting' | 'walking' | 'waving' | 'curious' | undefined {
  const norm = userMessage
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (/\b(sientate|sentada|sentarte|silla|descansa un rato)\b/.test(norm)) return 'sitting';
  if (/\b(camina|caminando|pasea|paseo|da una vuelta|acercate)\b/.test(norm)) return 'walking';
  if (/\b(saluda|hola|buenos dias|buenas tardes|adios|nos vemos|chao)\b/.test(norm)) return 'waving';
  if (/\b(de pie|levantate|parate|vuelve normal)\b/.test(norm)) return 'standing';
  if (/\b(mira|curios|que ves|ves esto)\b/.test(norm)) return 'curious';

  const replyNorm = reply
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (/\b(te saludo|saludito|hola)\b/.test(replyNorm)) return 'waving';
  if (/\b(me siento)\b/.test(replyNorm)) return 'sitting';
  return undefined;
}

export async function generateLocalLLMReply(
  params: {
    companionId: CompanionId;
    userName: string;
    message: string;
    history: ChatMessage[];
    memories: MemoryItem[];
  },
  onToken?: (partialText: string) => void,
): Promise<{
  reply: string;
  mood: CompanionMood;
  suggestedPose?: 'standing' | 'sitting' | 'walking' | 'waving' | 'curious';
  newMemories: Array<{ title: string; detail: string; category: MemoryCategory }>;
}> {
  if (!llmLoadedFlag) {
    throw new Error('El cerebro local no está cargado todavía.');
  }

  const persona = COMPANIONS[params.companionId] || COMPANIONS.aoi;
  const safeName = params.userName.trim() || 'tú';

  const shortPersona =
    params.companionId === 'haru'
      ? `Eres Haru, una amiga anime serena, cálida y muy humana.`
      : params.companionId === 'nori'
        ? `Eres Nori, una amiga anime alegre, curiosa y espontánea.`
        : `Eres Aoi, una amiga anime dulce, ingeniosa y algo traviesa, siempre cariñosa.`;
  const topMemories = params.memories
    .slice(0, 2)
    .map((m) => m.title.slice(0, 42))
    .join('; ');
  const memoryHint = topMemories ? ` Recuerdas sobre ${safeName}: ${topMemories}.` : '';
  const systemContent = `${shortPersona} Conversas con ${safeName}.${memoryHint} Responde siempre en español natural y cercano (tuteando), sin listas ni tono de asistente, en 1 o 2 frases breves y cálidas.`;

  // Include last 2 exchanges so Qwen2.5 follows the conversation naturally
  const recentTurns = params.history
    .slice(-4)
    .filter((m) => m.text && m.text.trim().length > 0)
    .map((m) => ({
      role: m.role === 'user' ? 'user' : 'assistant',
      content: m.text.trim().slice(0, 120),
    }));

  const messages: Array<{ role: string; content: string }> = [
    { role: 'system', content: systemContent },
    ...recentTurns,
    { role: 'user', content: params.message.slice(0, 180) },
  ];

  const historyText = recentTurns
    .map((t) => `${t.role === 'user' ? safeName : persona.name}: ${t.content}`)
    .join('\n');
  const fallbackPrompt = `${systemContent}\n${historyText ? `${historyText}\n` : ''}${safeName}: ${params.message.slice(0, 180)}\n${persona.name}:`;

  const result = await callWorker(
    {
      type: 'generate_llm',
      messages,
      fallbackPrompt,
      maxNewTokens: 64,
      temperature: 0.72,
      topP: 0.9,
      repetitionPenalty: 1.14,
      doSample: true,
    },
    {
      onToken,
      // Give mobile CPU a comfortable window for richer natural sentences
      firstTokenTimeoutMs: 18000,
      totalTimeoutMs: 36000,
    },
  );

  const cleaned = String(result.text || '').trim();
  if (!cleaned) {
    throw new Error('No se generó respuesta local.');
  }

  return {
    reply: cleaned,
    mood: inferMoodFromReply(cleaned),
    suggestedPose: inferPoseFromConversation(params.message, cleaned),
    newMemories: [],
  };
}

// ---------- LOCAL ON-DEVICE STT (Off-thread in Web Worker) ----------

export async function downloadAndLoadLocalSTT(
  onProgress: (p: ProgressState) => void,
): Promise<void> {
  if (sttLoadedFlag) {
    onProgress({ percent: 100, label: 'Whisper local listo' });
    return;
  }
  await callWorker({ type: 'load_stt' }, { onProgress });
  sttLoadedFlag = true;
}

export async function clearLocalSTTCache(): Promise<void> {
  if (workerInstance && sttLoadedFlag) {
    await callWorker({ type: 'unload_stt' }).catch(() => undefined);
  }
  sttLoadedFlag = false;
  if ('caches' in window) {
    const names = await caches.keys();
    for (const name of names) {
      const cache = await caches.open(name);
      const reqs = await cache.keys();
      for (const req of reqs) {
        if (req.url.includes('whisper-tiny')) {
          await cache.delete(req);
        }
      }
    }
  }
}

async function decodeBlobTo16kMono(blob: Blob): Promise<Float32Array> {
  const arrBuf = await blob.arrayBuffer();
  const tempCtx = new AudioContext();
  try {
    const decoded = await tempCtx.decodeAudioData(arrBuf.slice(0));
    const targetRate = 16000;
    const frameCount = Math.max(1, Math.ceil(decoded.duration * targetRate));
    const offline = new OfflineAudioContext(1, frameCount, targetRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    return rendered.getChannelData(0);
  } finally {
    await tempCtx.close().catch(() => undefined);
  }
}

export async function transcribeLocalAudioBlob(blob: Blob): Promise<string> {
  if (!sttLoadedFlag) {
    throw new Error('Whisper local no está cargado todavía.');
  }
  const pcm = await decodeBlobTo16kMono(blob);
  const transferCopy = new Float32Array(pcm);
  const result = await callWorker(
    { type: 'transcribe_stt', audio: transferCopy },
    { transfer: [transferCopy.buffer], totalTimeoutMs: 22000 },
  );
  return String(result.text || '').trim();
}
