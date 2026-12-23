import type {
  ChatMessage,
  CompanionId,
  CompanionMood,
  MemoryCategory,
  MemoryItem,
} from './types';

import type { AnimationCategory, AnimationMoment } from './animationStore';

export interface CompanionAIResponse {
  reply: string;
  mood: CompanionMood;
  animationId?: string | null;
  newMemories: Array<{
    title: string;
    detail: string;
    category: MemoryCategory;
  }>;
}

export interface AnimationCatalogItem {
  id: string;
  label: string;
  category: AnimationCategory;
  moment?: AnimationMoment;
  triggerWhen?: string;
  mood: CompanionMood;
  isLoop: boolean;
}

export interface AnimationAnalyzeInputItem {
  id: string;
  name: string;
  folderPath?: string;
  format: string;
  durationSec: number;
  trackCount: number;
  motionEnergy: number;
  seamlessLoopScore: number;
}

export interface AnalyzedAnimationResult {
  id: string;
  label: string;
  category: AnimationCategory;
  moment?: AnimationMoment;
  triggerWhen?: string;
  mood: CompanionMood;
  isLoop: boolean;
  keywords: string[];
  description: string;
}

async function parseJsonOrThrow<T>(response: Response): Promise<T> {
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) {
    throw new Error(data.error || 'No se pudo completar la solicitud.');
  }
  return data;
}

export async function sendCompanionChat(params: {
  companionId: CompanionId;
  userName: string;
  message: string;
  history: ChatMessage[];
  memories: MemoryItem[];
}): Promise<CompanionAIResponse> {
  const response = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      companionId: params.companionId,
      userName: params.userName,
      message: params.message,
      history: params.history.slice(-12).map((m) => ({
        role: m.role,
        text: m.text,
      })),
      memories: params.memories.slice(0, 20).map((m) => ({
        title: m.title,
        detail: m.detail,
        category: m.category,
      })),
    }),
  });
  return parseJsonOrThrow<CompanionAIResponse>(response);
}

export async function sendExplorerVision(params: {
  companionId: CompanionId;
  userName: string;
  imageBase64: string;
  mimeType: string;
  prompt: string;
  memories: MemoryItem[];
}): Promise<CompanionAIResponse> {
  const response = await fetch('/api/ai/explore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      companionId: params.companionId,
      userName: params.userName,
      imageBase64: params.imageBase64,
      mimeType: params.mimeType,
      prompt: params.prompt,
      memories: params.memories.slice(0, 20).map((m) => ({
        title: m.title,
        detail: m.detail,
        category: m.category,
      })),
    }),
  });
  return parseJsonOrThrow<CompanionAIResponse>(response);
}

export async function transcribeVoiceClip(params: {
  audioBase64: string;
  mimeType: string;
}): Promise<string> {
  const response = await fetch('/api/ai/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parseJsonOrThrow<{ transcript: string }>(response);
  return data.transcript || '';
}

export async function synthesizeCompanionSpeech(params: {
  companionId: CompanionId;
  text: string;
}): Promise<{ audioBase64: string; mimeType: string }> {
  const response = await fetch('/api/ai/speak', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonOrThrow<{ audioBase64: string; mimeType: string }>(response);
}

export async function analyzeAnimationsWithAI(
  items: AnimationAnalyzeInputItem[],
): Promise<AnalyzedAnimationResult[]> {
  const response = await fetch('/api/ai/analyze-animations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: items.slice(0, 40) }),
  });
  const data = await parseJsonOrThrow<{ results?: AnalyzedAnimationResult[] }>(response);
  return Array.isArray(data.results) ? data.results : [];
}

export interface VoiceTurnReply extends CompanionAIResponse {
  transcript: string;
}

export interface AudioChunkPayload {
  index: number;
  fullReply?: boolean;
  audioBase64: string;
  mimeType: string;
}

async function consumeSSEStream(
  response: Response,
  handlers: {
    onReplyDelta?: (data: { mood: CompanionMood; reply: string; transcript?: string }) => void;
    onReply: (data: VoiceTurnReply) => void;
    onAudioChunk?: (data: AudioChunkPayload) => void;
    onAudio?: (data: { audioBase64: string; mimeType: string }) => void;
    onMemories?: (memories: CompanionAIResponse['newMemories']) => void;
    onAudioError?: (message: string) => void;
  },
): Promise<void> {
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'No se pudo procesar la respuesta.');
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('No se pudo recibir la respuesta en tiempo real.');
  }

  const decoder = new TextDecoder();
  let buffer = '';

  const dispatchFrame = (frame: string) => {
    const lines = frame.split('\n');
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const rawLine of lines) {
      const line = rawLine.trimEnd();
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;
    const payload = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;

    if (eventName === 'reply_delta') {
      handlers.onReplyDelta?.(
        payload as unknown as { mood: CompanionMood; reply: string; transcript?: string },
      );
    } else if (eventName === 'reply') {
      handlers.onReply(payload as unknown as VoiceTurnReply);
    } else if (eventName === 'audio_chunk') {
      handlers.onAudioChunk?.(payload as unknown as AudioChunkPayload);
    } else if (eventName === 'audio') {
      handlers.onAudio?.(payload as unknown as { audioBase64: string; mimeType: string });
    } else if (eventName === 'memories') {
      const list = Array.isArray(payload.newMemories)
        ? (payload.newMemories as CompanionAIResponse['newMemories'])
        : [];
      if (list.length > 0) handlers.onMemories?.(list);
    } else if (eventName === 'audio_error') {
      handlers.onAudioError?.(String(payload.error || 'No se pudo reproducir la voz.'));
    } else if (eventName === 'error') {
      throw new Error(String(payload.error || 'Error al procesar la respuesta.'));
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (value) {
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let sepIndex = buffer.indexOf('\n\n');
      while (sepIndex !== -1) {
        const frame = buffer.slice(0, sepIndex).trim();
        buffer = buffer.slice(sepIndex + 2);
        if (frame) dispatchFrame(frame);
        sepIndex = buffer.indexOf('\n\n');
      }
    }
    if (done) break;
  }

  const tail = buffer.trim();
  if (tail) dispatchFrame(tail);
}

export async function sendChatStream(
  params: {
    companionId: CompanionId;
    userName: string;
    message: string;
    includeAudio: boolean;
    history: ChatMessage[];
    memories: MemoryItem[];
    animations?: AnimationCatalogItem[];
  },
  handlers: {
    onReplyDelta?: (data: { mood: CompanionMood; reply: string }) => void;
    onReply: (data: CompanionAIResponse) => void;
    onAudioChunk?: (data: AudioChunkPayload) => void;
    onMemories?: (memories: CompanionAIResponse['newMemories']) => void;
    onAudioError?: (message: string) => void;
    signal?: AbortSignal;
  },
): Promise<void> {
  const response = await fetch('/api/ai/chat-stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: handlers.signal,
    body: JSON.stringify({
      companionId: params.companionId,
      userName: params.userName,
      message: params.message,
      includeAudio: params.includeAudio,
      history: params.history.slice(-6).map((m) => ({
        role: m.role,
        text: m.text,
      })),
      memories: params.memories.slice(0, 12).map((m) => ({
        title: m.title,
        detail: m.detail,
        category: m.category,
      })),
      animations: params.animations ? params.animations.slice(0, 32) : [],
    }),
  });

  await consumeSSEStream(response, {
    onReplyDelta: handlers.onReplyDelta,
    onReply: (data) => handlers.onReply(data),
    onAudioChunk: handlers.onAudioChunk,
    onMemories: handlers.onMemories,
    onAudioError: handlers.onAudioError,
  });
}

export async function sendVoiceTurnStream(
  params: {
    companionId: CompanionId;
    userName: string;
    audioBase64: string;
    mimeType: string;
    imageBase64?: string;
    imageMimeType?: string;
    includeAudio: boolean;
    history: ChatMessage[];
    memories: MemoryItem[];
    animations?: AnimationCatalogItem[];
  },
  handlers: {
    onReplyDelta?: (data: { mood: CompanionMood; reply: string; transcript?: string }) => void;
    onReply: (data: VoiceTurnReply) => void;
    onAudioChunk?: (data: AudioChunkPayload) => void;
    onAudio?: (data: { audioBase64: string; mimeType: string }) => void;
    onMemories?: (memories: CompanionAIResponse['newMemories']) => void;
    onAudioError?: (message: string) => void;
    signal?: AbortSignal;
  },
): Promise<void> {
  const response = await fetch('/api/ai/voice-turn', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: handlers.signal,
    body: JSON.stringify({
      companionId: params.companionId,
      userName: params.userName,
      audioBase64: params.audioBase64,
      mimeType: params.mimeType,
      imageBase64: params.imageBase64,
      imageMimeType: params.imageMimeType,
      includeAudio: params.includeAudio,
      history: params.history.slice(-6).map((m) => ({
        role: m.role,
        text: m.text,
      })),
      memories: params.memories.slice(0, 12).map((m) => ({
        title: m.title,
        detail: m.detail,
        category: m.category,
      })),
      animations: params.animations ? params.animations.slice(0, 32) : [],
    }),
  });

  await consumeSSEStream(response, handlers);
}


