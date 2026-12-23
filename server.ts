import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { COMPANIONS } from './src/lib/companions.ts';
import type { CompanionId, CompanionMood, MemoryCategory } from './src/lib/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const apiKey = process.env.GEMINI_API_KEY;

const ai = new GoogleGenAI({
  apiKey,
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

// Audio transcription and TTS models require v1beta.
const audioAi = new GoogleGenAI({
  apiKey,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

const MEMORY_EXTRACT_SCHEMA = {
  type: 'object',
  properties: {
    newMemories: {
      type: 'array',
      description: 'Lista de 0 a 2 hechos nuevos, concretos y duraderos sobre el usuario.',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          detail: { type: 'string' },
          category: {
            type: 'string',
            enum: ['gusto', 'rutina', 'momento', 'persona', 'entorno'],
          },
        },
        required: ['title', 'detail', 'category'],
      },
    },
  },
  required: ['newMemories'],
} as const;

const VALID_COMPANIONS: CompanionId[] = ['aoi', 'haru', 'nori'];
const VALID_MOODS: CompanionMood[] = [
  'neutral',
  'happy',
  'shy',
  'curious',
  'thoughtful',
  'teasing',
];
const VALID_MEMORY_CATEGORIES: MemoryCategory[] = [
  'gusto',
  'rutina',
  'momento',
  'persona',
  'entorno',
];
const ALLOWED_IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp'];
const ALLOWED_AUDIO_MIMES = ['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg', 'audio/wav', 'audio/mp3'];
const VALID_ANIMATION_CATEGORIES = [
  'idle',
  'talking',
  'greeting',
  'gesture',
  'happy',
  'shy',
  'curious',
  'thoughtful',
  'teasing',
  'walk',
  'sit',
  'dance',
] as const;
type AnimationCategoryServer = (typeof VALID_ANIMATION_CATEGORIES)[number];

const VALID_ANIMATION_MOMENTS = [
  'saludo',
  'reposo',
  'hablando',
  'alegria',
  'carino',
  'curiosidad',
  'juego',
  'accion',
] as const;
type AnimationMomentServer = (typeof VALID_ANIMATION_MOMENTS)[number];

interface IncomingAnimationCatalogItem {
  id: string;
  label: string;
  category: AnimationCategoryServer;
  moment: AnimationMomentServer;
  triggerWhen: string;
  mood: CompanionMood;
  isLoop: boolean;
}

function categoryToMomentServer(category: AnimationCategoryServer): AnimationMomentServer {
  switch (category) {
    case 'greeting':
      return 'saludo';
    case 'idle':
      return 'reposo';
    case 'talking':
      return 'hablando';
    case 'happy':
      return 'alegria';
    case 'shy':
      return 'carino';
    case 'curious':
    case 'thoughtful':
      return 'curiosidad';
    case 'teasing':
      return 'juego';
    default:
      return 'accion';
  }
}

const ANIMATION_ANALYZE_SCHEMA = {
  type: 'object',
  properties: {
    results: {
      type: 'array',
      description: 'Clasificación natural en español organizada por momento exacto de uso.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          label: { type: 'string', description: 'Nombre corto y claro en español (2 a 4 palabras).' },
          category: { type: 'string', enum: [...VALID_ANIMATION_CATEGORIES] },
          moment: {
            type: 'string',
            enum: [...VALID_ANIMATION_MOMENTS],
            description: 'Momento conversacional exacto en que se usa la animación.',
          },
          triggerWhen: {
            type: 'string',
            description: 'Frase corta en español (max 10 palabras) indicando exactamente cuándo activarla.',
          },
          mood: { type: 'string', enum: VALID_MOODS },
          isLoop: { type: 'boolean' },
          keywords: {
            type: 'array',
            items: { type: 'string' },
            description: '3 a 6 palabras clave en español en minúsculas para activar la animación.',
          },
          description: { type: 'string', description: 'Breve descripción de 1 línea en español.' },
        },
        required: [
          'id',
          'label',
          'category',
          'moment',
          'triggerWhen',
          'mood',
          'isLoop',
          'keywords',
          'description',
        ],
      },
    },
  },
  required: ['results'],
} as const;

function sanitizeAnimationsCatalog(raw: unknown): IncomingAnimationCatalogItem[] {
  if (!Array.isArray(raw)) return [];
  const out: IncomingAnimationCatalogItem[] = [];
  for (const item of raw.slice(0, 32)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 80) : '';
    const label = typeof obj.label === 'string' ? obj.label.trim().slice(0, 60) : '';
    if (!id || !label) continue;
    const rawCat = typeof obj.category === 'string' ? obj.category.trim().toLowerCase() : 'gesture';
    const category: AnimationCategoryServer = VALID_ANIMATION_CATEGORIES.includes(
      rawCat as AnimationCategoryServer,
    )
      ? (rawCat as AnimationCategoryServer)
      : 'gesture';
    const rawMoment = typeof obj.moment === 'string' ? obj.moment.trim().toLowerCase() : '';
    const moment: AnimationMomentServer = VALID_ANIMATION_MOMENTS.includes(
      rawMoment as AnimationMomentServer,
    )
      ? (rawMoment as AnimationMomentServer)
      : categoryToMomentServer(category);
    const triggerWhen =
      typeof obj.triggerWhen === 'string' ? obj.triggerWhen.trim().slice(0, 90) : '';
    const rawMood = typeof obj.mood === 'string' ? obj.mood.trim().toLowerCase() : 'neutral';
    const mood: CompanionMood = VALID_MOODS.includes(rawMood as CompanionMood)
      ? (rawMood as CompanionMood)
      : 'neutral';
    out.push({
      id,
      label,
      category,
      moment,
      triggerWhen,
      mood,
      isLoop: Boolean(obj.isLoop),
    });
  }
  return out;
}

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    reply: {
      type: 'string',
      description: 'Respuesta natural de la compañera en español (1 a 3 frases cortas).',
    },
    mood: {
      type: 'string',
      enum: VALID_MOODS,
      description: 'Estado emocional predominante de la compañera tras responder.',
    },
    newMemories: {
      type: 'array',
      description:
        'Lista de 0 a 2 recuerdos nuevos y concretos sobre el usuario o lo que acaba de compartir/mostrar. Vacía si no hay datos nuevos relevantes.',
      items: {
        type: 'object',
        properties: {
          title: {
            type: 'string',
            description: 'Título breve del recuerdo (máximo 5 palabras).',
          },
          detail: {
            type: 'string',
            description: 'Frase concisa describiendo el dato recordado en tercera o segunda persona.',
          },
          category: {
            type: 'string',
            enum: VALID_MEMORY_CATEGORIES,
          },
        },
        required: ['title', 'detail', 'category'],
      },
    },
  },
  required: ['reply', 'mood', 'newMemories'],
} as const;

const VOICE_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    transcript: {
      type: 'string',
      description:
        'Transcripción fiel en español de lo que dijo la persona en el audio. Cadena vacía si solo hay silencio o ruido ininteligible.',
    },
    reply: {
      type: 'string',
      description:
        'Respuesta espontánea y natural hablada en español (1 a 2 frases breves, sin markdown ni emojis). Cadena vacía si no se entendió voz.',
    },
    mood: {
      type: 'string',
      enum: VALID_MOODS,
      description: 'Estado emocional predominante de la compañera al escuchar y responder.',
    },
    newMemories: {
      type: 'array',
      description:
        'Lista de 0 a 2 recuerdos nuevos y concretos sobre el usuario. Vacía si no hay datos nuevos relevantes.',
      items: {
        type: 'object',
        properties: {
          title: {
            type: 'string',
            description: 'Título breve del recuerdo (máximo 5 palabras).',
          },
          detail: {
            type: 'string',
            description: 'Frase concisa describiendo el dato recordado.',
          },
          category: {
            type: 'string',
            enum: VALID_MEMORY_CATEGORIES,
          },
        },
        required: ['title', 'detail', 'category'],
      },
    },
  },
  required: ['transcript', 'reply', 'mood', 'newMemories'],
} as const;

interface IncomingHistoryItem {
  role: 'user' | 'assistant';
  text: string;
}

interface IncomingMemoryItem {
  title: string;
  detail: string;
  category: string;
}

function getCompanion(id: unknown) {
  if (typeof id === 'string' && VALID_COMPANIONS.includes(id as CompanionId)) {
    return COMPANIONS[id as CompanionId];
  }
  return COMPANIONS.aoi;
}

function buildSystemInstruction(
  companionId: CompanionId,
  userName: string,
  memories: IncomingMemoryItem[],
  mode: 'chat' | 'explorer' | 'voice',
): string {
  const persona = COMPANIONS[companionId];
  const safeName = userName.trim().slice(0, 40) || 'tú';
  const memoryLimit = mode === 'voice' ? 12 : 20;
  const memoryBlock =
    memories.length > 0
      ? memories
          .slice(0, memoryLimit)
          .map((m) => `- [${m.category}] ${m.title}: ${m.detail}`)
          .join('\n')
      : 'Aún no tienes recuerdos guardados sobre esta persona.';

  let modeNote = 'Están conversando en el espacio habitual de KiraSekai.';
  if (mode === 'explorer') {
    modeNote =
      'Están en Modo Explorador: el usuario acaba de mostrarte una foto/captura de su cámara del mundo real. Comenta con naturalidad lo que ves (colores, objetos, ambiente, expresión o luz) y conéctalo con la conversación.';
  } else if (mode === 'voice') {
    modeNote =
      'Están hablando en vivo por micrófono. Escuchas directamente su voz: transcribe exactamente lo que dijo en "transcript" y responde en "reply" como en una charla real y espontánea (1 a 2 frases cortas, cálidas y naturales en español). Reacciona tanto a sus palabras como al tono, energía, risa, duda o calma de su voz. Puedes abrir con una muletilla breve y natural cuando encaje ("Mmm…", "¡Ay!", "Oye…", "¡Anda!") sin abusar. No uses markdown, listas, asteriscos ni emojis para que suene completamente natural al decirlo en voz alta.';
  }

  return `${persona.systemPrompt}

Nombre del usuario: ${safeName}
Contexto: ${modeNote}

Recuerdos que conservas sobre ${safeName}:
${memoryBlock}

Reglas para "newMemories":
- Extrae SOLO hechos nuevos, concretos y duraderos (gustos, rutinas, planes, mascotas, objetos de su entorno en fotos, detalles personales).
- No repitas recuerdos que ya estén en la lista anterior.
- Si no hay nada nuevo que valga la pena recordar, devuelve [].
- Nunca rompas el personaje ni menciones que eres un modelo de lenguaje o IA.`;
}

function safeParseCompanionJson(raw: string | undefined) {
  if (!raw) {
    throw new Error('La respuesta del modelo llegó vacía.');
  }
  const cleaned = raw.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(cleaned) as {
    reply?: unknown;
    mood?: unknown;
    newMemories?: unknown;
  };
  const reply =
    typeof parsed.reply === 'string' && parsed.reply.trim()
      ? parsed.reply.trim().slice(0, 800)
      : '';
  if (!reply) {
    throw new Error('No se pudo leer el texto de respuesta.');
  }
  const mood: CompanionMood =
    typeof parsed.mood === 'string' && VALID_MOODS.includes(parsed.mood as CompanionMood)
      ? (parsed.mood as CompanionMood)
      : 'neutral';
  const rawMemories = Array.isArray(parsed.newMemories) ? parsed.newMemories : [];
  const newMemories = rawMemories
    .slice(0, 2)
    .filter(
      (item): item is { title: string; detail: string; category: string } =>
        !!item &&
        typeof item === 'object' &&
        typeof (item as Record<string, unknown>).title === 'string' &&
        typeof (item as Record<string, unknown>).detail === 'string',
    )
    .map((m) => ({
      title: m.title.trim().slice(0, 60),
      detail: m.detail.trim().slice(0, 200),
      category: VALID_MEMORY_CATEGORIES.includes(m.category as MemoryCategory)
        ? (m.category as MemoryCategory)
        : 'momento',
    }))
    .filter((m) => m.title.length > 0 && m.detail.length > 0);

  return { reply, mood, newMemories };
}

function safeParseVoiceJson(raw: string | undefined) {
  if (!raw) {
    throw new Error('La respuesta del modelo llegó vacía.');
  }
  const cleaned = raw.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(cleaned) as {
    transcript?: unknown;
    reply?: unknown;
    mood?: unknown;
    newMemories?: unknown;
  };
  const transcript = typeof parsed.transcript === 'string' ? parsed.transcript.trim().slice(0, 800) : '';
  const reply = typeof parsed.reply === 'string' ? parsed.reply.trim().slice(0, 600) : '';
  const mood: CompanionMood =
    typeof parsed.mood === 'string' && VALID_MOODS.includes(parsed.mood as CompanionMood)
      ? (parsed.mood as CompanionMood)
      : 'neutral';
  const rawMemories = Array.isArray(parsed.newMemories) ? parsed.newMemories : [];
  const newMemories = rawMemories
    .slice(0, 2)
    .filter(
      (item): item is { title: string; detail: string; category: string } =>
        !!item &&
        typeof item === 'object' &&
        typeof (item as Record<string, unknown>).title === 'string' &&
        typeof (item as Record<string, unknown>).detail === 'string',
    )
    .map((m) => ({
      title: m.title.trim().slice(0, 60),
      detail: m.detail.trim().slice(0, 200),
      category: VALID_MEMORY_CATEGORIES.includes(m.category as MemoryCategory)
        ? (m.category as MemoryCategory)
        : 'momento',
    }))
    .filter((m) => m.title.length > 0 && m.detail.length > 0);

  return { transcript, reply, mood, newMemories };
}

let mp3FormatSupported: boolean | null = null;

const TTS_MODELS = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'] as const;
const ttsCooldownUntil: Record<string, number> = {};
const serverTtsCache = new Map<string, { audioBase64: string; mimeType: string }>();
const SERVER_TTS_CACHE_LIMIT = 60;

class TtsCooldownError extends Error {
  retryAfterSec: number;
  constructor(retryAfterSec: number) {
    super(`Límite temporal de voz en la nube. Reintenta en ${retryAfterSec}s.`);
    this.name = 'TtsCooldownError';
    this.retryAfterSec = retryAfterSec;
  }
}

function getTtsCacheKey(companionId: CompanionId, text: string): string {
  return `${companionId}:${text.trim().toLowerCase().replace(/\s+/g, ' ')}`;
}

function rememberTtsClip(key: string, clip: { audioBase64: string; mimeType: string }) {
  if (serverTtsCache.has(key)) serverTtsCache.delete(key);
  serverTtsCache.set(key, clip);
  if (serverTtsCache.size > SERVER_TTS_CACHE_LIMIT) {
    const oldestKey = serverTtsCache.keys().next().value;
    if (oldestKey !== undefined) serverTtsCache.delete(oldestKey);
  }
}

function isRateLimitError(err: unknown): boolean {
  const raw = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return raw.includes('429') || raw.includes('rate limit') || raw.includes('resource_exhausted') || raw.includes('quota') || raw.includes('too_many_requests');
}

function parseRetryCooldownMs(err: unknown): number {
  const raw = (err instanceof Error ? err.message : String(err)).toLowerCase();
  const secMatch = raw.match(/retry in\s+(\d+(?:\.\d+)?)\s*s/);
  if (secMatch) {
    return Math.min(30 * 60 * 1000, Math.max(5_000, Math.ceil((parseFloat(secMatch[1]) + 1) * 1000)));
  }
  if (raw.includes('per day')) return 30 * 60 * 1000;
  return 60 * 1000;
}

function isUnsupportedMimeError(err: unknown): boolean {
  const raw = (err instanceof Error ? err.message : String(err)).toLowerCase();
  if (isRateLimitError(err) || raw.includes('403')) {
    return false;
  }
  return raw.includes('mime') || raw.includes('format') || raw.includes('mp3') || raw.includes('400');
}

async function synthesizeSpeechBase64(companionId: CompanionId, text: string) {
  const companion = COMPANIONS[companionId];
  const cleanText = text.trim().slice(0, 600);
  const cacheKey = getTtsCacheKey(companionId, cleanText);
  const cached = serverTtsCache.get(cacheKey);
  if (cached) {
    // Refresh LRU order
    rememberTtsClip(cacheKey, cached);
    return cached;
  }

  const now = Date.now();
  const candidates = TTS_MODELS.filter((m) => (ttsCooldownUntil[m] ?? 0) <= now);
  if (candidates.length === 0) {
    const soonest = Math.min(...TTS_MODELS.map((m) => ttsCooldownUntil[m] ?? now + 15_000));
    const retryAfterSec = Math.max(1, Math.ceil((soonest - now) / 1000));
    throw new TtsCooldownError(retryAfterSec);
  }

  const run = async (model: string, useMp3: boolean) =>
    audioAi.interactions.create(
      {
        model,
        input: [
          {
            type: 'text',
            text: cleanText,
            annotations: [
              {
                type: 'speech_metadata',
                style: companion.voiceStyle,
              },
            ],
          },
        ],
        response_format: useMp3 ? { type: 'audio', mime_type: 'audio/mp3' } : { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language: 'es-ES',
              voice: companion.voiceName,
            },
          ],
        },
        store: false,
      },
      { maxRetries: 0, timeout: 14000 },
    );

  let lastError: unknown;
  for (const model of candidates) {
    try {
      let interaction;
      if (mp3FormatSupported === false) {
        interaction = await run(model, false);
      } else {
        try {
          interaction = await run(model, true);
          mp3FormatSupported = true;
        } catch (err) {
          if (!isUnsupportedMimeError(err)) throw err;
          mp3FormatSupported = false;
          interaction = await run(model, false);
        }
      }

      const audio = interaction.output_audio;
      if (!audio?.data) {
        throw new Error('No se pudo generar el audio de voz.');
      }
      const clip = {
        audioBase64: audio.data,
        mimeType: audio.mime_type || (mp3FormatSupported ? 'audio/mp3' : 'audio/wav'),
      };
      rememberTtsClip(cacheKey, clip);
      return clip;
    } catch (err) {
      lastError = err;
      if (isRateLimitError(err)) {
        const cooldownMs = parseRetryCooldownMs(err);
        ttsCooldownUntil[model] = Date.now() + cooldownMs;
        console.warn(`[TTS failover] ${model} in cooldown for ${Math.ceil(cooldownMs / 1000)}s`);
        continue;
      }
      throw err;
    }
  }

  const retryAfterSec = Math.max(
    1,
    Math.ceil(
      (Math.min(...TTS_MODELS.map((m) => ttsCooldownUntil[m] ?? Date.now() + 15_000)) - Date.now()) /
        1000,
    ),
  );
  if (lastError && isRateLimitError(lastError)) {
    throw new TtsCooldownError(retryAfterSec);
  }
  throw lastError ?? new Error('No se pudo generar el audio de voz.');
}

function normalizeMoodToken(raw: string): CompanionMood {
  const lower = raw.trim().toLowerCase();
  if (VALID_MOODS.includes(lower as CompanionMood)) return lower as CompanionMood;
  if (lower.includes('feliz') || lower.includes('happy') || lower.includes('alegre')) return 'happy';
  if (lower.includes('shy') || lower.includes('timid') || lower.includes('sonroj')) return 'shy';
  if (lower.includes('curios')) return 'curious';
  if (lower.includes('thought') || lower.includes('pens') || lower.includes('seren')) return 'thoughtful';
  if (lower.includes('teas') || lower.includes('brom')) return 'teasing';
  return 'neutral';
}

function parseStreamingHeader(buffer: string, expectUserLine: boolean): {
  mood: CompanionMood;
  animationId: string | null;
  transcript: string;
  reply: string;
  hasReplyStarted: boolean;
} {
  let mood: CompanionMood = 'neutral';
  let animationId: string | null = null;
  let transcript = '';
  let reply = '';
  let hasReplyStarted = false;

  const replyIdx = buffer.search(/(?:^|\n)\s*REPLY\s*:/i);
  const headerSlice = replyIdx !== -1 ? buffer.slice(0, replyIdx) : buffer;

  const moodMatch = headerSlice.match(/MOOD\s*:\s*([a-zA-Z]+)/i);
  if (moodMatch) mood = normalizeMoodToken(moodMatch[1]);

  const animMatch = headerSlice.match(/ANIM\s*:\s*([a-zA-Z0-9_-]+)/i);
  if (animMatch) {
    const token = animMatch[1].trim();
    if (token && !/^(none|ninguna|null|nada)$/i.test(token)) {
      animationId = token;
    }
  }

  if (expectUserLine) {
    const userMatch = headerSlice.match(/USER\s*:\s*([^\n]*)/i);
    if (userMatch) transcript = userMatch[1].trim();
  }

  if (replyIdx !== -1) {
    hasReplyStarted = true;
    const afterReply = buffer.slice(replyIdx).replace(/^\s*\n?\s*REPLY\s*:\s*/i, '');
    reply = afterReply.replace(/[*_`#]/g, '').trimStart();
  }

  return { mood, animationId, transcript, reply, hasReplyStarted };
}

async function extractMemoriesLight(params: {
  userName: string;
  userText: string;
  reply: string;
  existingMemories: IncomingMemoryItem[];
}): Promise<Array<{ title: string; detail: string; category: MemoryCategory }>> {
  const cleanedUser = params.userText.trim();
  if (cleanedUser.length < 22) return [];
  if (/^(hola|hey|holi|buenos dias|buenas tardes|buenas noches|buenas|gracias|ok|vale|si|no|adios|bye|que tal|como estas)[!?.,\s]*$/i.test(cleanedUser)) {
    return [];
  }

  const existingList =
    params.existingMemories.length > 0
      ? params.existingMemories.slice(0, 12).map((m) => `- ${m.title}`).join('\n')
      : 'Ninguno';

  try {
    const task = ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      input: `Ya guardados:\n${existingList}\n\nUsuario (${params.userName.slice(0, 24)}): "${cleanedUser.slice(0, 320)}"\nRespuesta: "${params.reply.slice(0, 260)}"\n\nExtrae SOLO 0 a 2 hechos personales nuevos, concretos y duraderos. Si no hay nada nuevo, devuelve [].`,
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: MEMORY_EXTRACT_SCHEMA,
      },
      store: false,
    });
    const interaction = await Promise.race([
      task,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('memory timeout')), 5000),
      ),
    ]);
    const raw = (interaction.output_text ?? '').trim();
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { newMemories?: unknown };
    const arr = Array.isArray(parsed.newMemories) ? parsed.newMemories : [];
    return arr
      .slice(0, 2)
      .filter(
        (item): item is { title: string; detail: string; category: string } =>
          !!item &&
          typeof item === 'object' &&
          typeof (item as Record<string, unknown>).title === 'string' &&
          typeof (item as Record<string, unknown>).detail === 'string',
      )
      .map((m) => ({
        title: m.title.trim().slice(0, 60),
        detail: m.detail.trim().slice(0, 200),
        category: VALID_MEMORY_CATEGORIES.includes(m.category as MemoryCategory)
          ? (m.category as MemoryCategory)
          : 'momento',
      }))
      .filter((m) => m.title.length > 0 && m.detail.length > 0);
  } catch {
    return [];
  }
}

function buildFastStreamSystemInstruction(
  companionId: CompanionId,
  userName: string,
  memories: IncomingMemoryItem[],
  mode: 'voice' | 'chat',
  hasImage: boolean,
  animationsCatalog: IncomingAnimationCatalogItem[] = [],
): string {
  const persona = COMPANIONS[companionId];
  const safeName = userName.trim().slice(0, 32) || 'tú';
  const memoryBlock =
    memories.length > 0
      ? memories
          .slice(0, 10)
          .map((m) => `- ${m.title}: ${m.detail}`)
          .join('\n')
      : 'Aún no hay recuerdos.';

  const visionNote = hasImage
    ? ' Además ves una foto en vivo de su cámara: reacciona con emoción y naturalidad a lo que aparece en ella conectándolo con lo que dijo.'
    : '';

  const selectableAnims = animationsCatalog.filter(
    (a) => a.category !== 'idle' && a.category !== 'talking',
  );
  const hasAnims = selectableAnims.length > 0;
  let animBlock = '';
  if (hasAnims) {
    const grouped = new Map<AnimationMomentServer, IncomingAnimationCatalogItem[]>();
    for (const a of selectableAnims.slice(0, 28)) {
      const list = grouped.get(a.moment) ?? [];
      list.push(a);
      grouped.set(a.moment, list);
    }
    const groupLines: string[] = [];
    for (const [momentKey, items] of grouped.entries()) {
      groupLines.push(`[${momentKey}]`);
      for (const a of items) {
        const whenNote = a.triggerWhen ? ` — cuándo: ${a.triggerWhen}` : '';
        groupLines.push(`- ${a.id}: ${a.label} (${a.mood})${whenNote}`);
      }
    }
    animBlock = `\nAnimaciones VRM organizadas por momento (elige UNA solo si encaja de forma natural en este momento exacto, si no usa "none" para mantener el reposo fluido):\n${groupLines.join('\n')}\n`;
  }

  if (mode === 'voice') {
    const animLine = hasAnims ? '\nANIM:<id exacto o none>' : '';
    const lineCount = hasAnims ? '4 líneas' : '3 líneas';
    return `${persona.systemPrompt}
Hablas en vivo con ${safeName}.${visionNote}
Recuerdos breves:
${memoryBlock}${animBlock}
Responde al instante con calidez y espontaneidad en 1 o 2 frases cortas (máximo 28 palabras en total), sin emojis ni markdown. Si solo escuchas silencio o ruido, deja USER vacío y REPLY vacío.
FORMATO EXACTO (${lineCount}, nada más):
MOOD:<neutral|happy|shy|curious|thoughtful|teasing>${animLine}
USER:<transcripción exacta de lo que dijo>
REPLY:<tu respuesta hablada natural>`;
  }

  const animLine = hasAnims ? '\nANIM:<id exacto o none>' : '';
  const lineCount = hasAnims ? '3 líneas' : '2 líneas';
  return `${persona.systemPrompt}
Conversas con ${safeName}.
Recuerdos breves:
${memoryBlock}${animBlock}
Responde en español natural, cálido y vivo en 1 o 2 frases cortas (máximo 35 palabras), sin emojis ni markdown.
FORMATO EXACTO (${lineCount}, nada más):
MOOD:<neutral|happy|shy|curious|thoughtful|teasing>${animLine}
REPLY:<tu respuesta natural>`;
}

function mapGeminiError(error: unknown): { status: number; message: string } {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();
  if (lower.includes('api_key') || lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 500,
      message: 'No se pudo autenticar con el servicio de IA. Revisa la clave en Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message: 'Se alcanzó el límite temporal de solicitudes. Intenta de nuevo en unos segundos.',
    };
  }
  return {
    status: 502,
    message: 'Hubo un problema al conectar con tu compañera. Intenta de nuevo.',
  };
}

function sanitizeHistory(raw: unknown): IncomingHistoryItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(-14)
    .filter(
      (m): m is IncomingHistoryItem =>
        !!m &&
        typeof m === 'object' &&
        ((m as Record<string, unknown>).role === 'user' ||
          (m as Record<string, unknown>).role === 'assistant') &&
        typeof (m as Record<string, unknown>).text === 'string',
    )
    .map((m) => ({
      role: m.role,
      text: m.text.trim().slice(0, 600),
    }))
    .filter((m) => m.text.length > 0);
}

function sanitizeMemories(raw: unknown): IncomingMemoryItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 25)
    .filter(
      (m): m is IncomingMemoryItem =>
        !!m &&
        typeof m === 'object' &&
        typeof (m as Record<string, unknown>).title === 'string' &&
        typeof (m as Record<string, unknown>).detail === 'string',
    )
    .map((m) => ({
      title: m.title.trim().slice(0, 60),
      detail: m.detail.trim().slice(0, 200),
      category:
        typeof m.category === 'string' ? m.category.trim().slice(0, 24) : 'momento',
    }));
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, hasKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  app.post('/api/ai/chat', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: 'Falta configurar GEMINI_API_KEY en Settings > Secrets.',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const message = typeof body?.message === 'string' ? body.message.trim().slice(0, 1200) : '';
    if (!message) {
      res.status(400).json({ error: 'Escribe o di un mensaje primero.' });
      return;
    }

    const companion = getCompanion(body?.companionId);
    const userName = typeof body?.userName === 'string' ? body.userName : 'tú';
    const history = sanitizeHistory(body?.history);
    const memories = sanitizeMemories(body?.memories);

    const historyTranscript =
      history.length > 0
        ? history
            .slice(-8)
            .map((h) => `${h.role === 'user' ? userName.slice(0, 30) : companion.name}: ${h.text}`)
            .join('\n')
        : '';

    const prompt = historyTranscript
      ? `Conversación reciente:\n${historyTranscript}\n\nNuevo mensaje de ${userName.slice(0, 30)}: ${message}`
      : `Mensaje de ${userName.slice(0, 30)}: ${message}`;

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        system_instruction: buildSystemInstruction(companion.id, userName, memories, 'chat'),
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: RESPONSE_SCHEMA,
        },
        store: false,
      });
      const result = safeParseCompanionJson(interaction.output_text);
      res.json(result);
    } catch (error) {
      console.error('[chat error]', error);
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/ai/explore', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: 'Falta configurar GEMINI_API_KEY en Settings > Secrets.',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const rawImage = typeof body?.imageBase64 === 'string' ? body.imageBase64 : '';
    const mimeType = typeof body?.mimeType === 'string' ? body.mimeType.toLowerCase() : 'image/jpeg';
    const note = typeof body?.prompt === 'string' ? body.prompt.trim().slice(0, 500) : '';

    if (!rawImage || rawImage.length > 6_500_000) {
      res.status(400).json({ error: 'La imagen es inválida o demasiado pesada.' });
      return;
    }
    if (!ALLOWED_IMAGE_MIMES.includes(mimeType)) {
      res.status(400).json({ error: 'Formato de imagen no soportado.' });
      return;
    }

    const cleanBase64 = rawImage.includes(',') ? rawImage.split(',')[1] : rawImage;
    const companion = getCompanion(body?.companionId);
    const userName = typeof body?.userName === 'string' ? body.userName : 'tú';
    const memories = sanitizeMemories(body?.memories);

    const promptText = note
      ? `${userName.slice(0, 30)} te muestra esta imagen y dice: "${note}". Reacciona de forma natural y fiel a tu personalidad.`
      : `${userName.slice(0, 30)} te está mostrando esto con la cámara en Modo Explorador. Reacciona de forma espontánea a lo que ves.`;

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: [
          {
            type: 'image',
            mime_type: mimeType,
            data: cleanBase64,
          },
          {
            type: 'text',
            text: promptText,
          },
        ],
        system_instruction: buildSystemInstruction(companion.id, userName, memories, 'explorer'),
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: RESPONSE_SCHEMA,
        },
        store: false,
      });
      const result = safeParseCompanionJson(interaction.output_text);
      res.json(result);
    } catch (error) {
      console.error('[explore error]', error);
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/ai/transcribe', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: 'Falta configurar GEMINI_API_KEY en Settings > Secrets.',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const rawAudio = typeof body?.audioBase64 === 'string' ? body.audioBase64 : '';
    const rawMime = typeof body?.mimeType === 'string' ? body.mimeType.split(';')[0].trim().toLowerCase() : 'audio/webm';

    if (!rawAudio || rawAudio.length > 7_000_000) {
      res.status(400).json({ error: 'El audio es demasiado largo o está vacío.' });
      return;
    }
    const mimeType = ALLOWED_AUDIO_MIMES.includes(rawMime) ? rawMime : 'audio/webm';
    const cleanBase64 = rawAudio.includes(',') ? rawAudio.split(',')[1] : rawAudio;

    try {
      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'audio',
            mime_type: mimeType,
            data: cleanBase64,
          },
          {
            type: 'text',
            text: 'Transcribe exactamente lo que dice la persona en español, sin agregar comentarios ni comillas.',
          },
        ],
        store: false,
      });
      const transcript = (interaction.output_text ?? '').trim();
      res.json({ transcript });
    } catch (error) {
      console.error('[transcribe error]', error);
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/ai/speak', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: 'Falta configurar GEMINI_API_KEY en Settings > Secrets.',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 600) : '';
    if (!text) {
      res.status(400).json({ error: 'Texto vacío para sintetizar voz.' });
      return;
    }
    const companion = getCompanion(body?.companionId);

    try {
      const audio = await synthesizeSpeechBase64(companion.id, text);
      res.json(audio);
    } catch (error) {
      if (error instanceof TtsCooldownError || isRateLimitError(error)) {
        const retryAfterSec = error instanceof TtsCooldownError ? error.retryAfterSec : 15;
        res.setHeader('Retry-After', String(retryAfterSec));
        res.status(429).json({
          error: 'La voz en la nube está en pausa breve por límite de uso.',
          retryAfterSec,
          fallbackToLocal: true,
        });
        return;
      }
      console.error('[speak error]', error);
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Fast streaming text chat with live deltas, parallel sentence-1 MP3 TTS, and background memories
  app.post('/api/ai/chat-stream', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: 'Falta configurar GEMINI_API_KEY en Settings > Secrets.',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const message = typeof body?.message === 'string' ? body.message.trim().slice(0, 1200) : '';
    if (!message) {
      res.status(400).json({ error: 'Escribe o di un mensaje primero.' });
      return;
    }

    const includeAudio = body?.includeAudio !== false;
    const companion = getCompanion(body?.companionId);
    const userName = typeof body?.userName === 'string' ? body.userName : 'tú';
    const history = sanitizeHistory(body?.history);
    const memories = sanitizeMemories(body?.memories);
    const animationsCatalog = sanitizeAnimationsCatalog(body?.animations);
    const validAnimIds = new Set(animationsCatalog.map((a) => a.id));

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) clientClosed = true;
    });

    const emit = (event: string, data: unknown) => {
      if (clientClosed || res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const historyTranscript =
      history.length > 0
        ? history
            .slice(-6)
            .map((h) => `${h.role === 'user' ? userName.slice(0, 30) : companion.name}: ${h.text}`)
            .join('\n')
        : '';

    const prompt = historyTranscript
      ? `Historial reciente:\n${historyTranscript}\n\n${userName.slice(0, 30)}: ${message}`
      : `${userName.slice(0, 30)}: ${message}`;

    try {
      const stream = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: prompt,
        system_instruction: buildFastStreamSystemInstruction(
          companion.id,
          userName,
          memories,
          'chat',
          false,
          animationsCatalog,
        ),
        generation_config: { thinking_level: 'minimal' },
        stream: true,
        store: false,
      });

      let rawBuffer = '';
      let lastSentReply = '';

      for await (const event of stream) {
        if (clientClosed) break;
        if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
          rawBuffer += event.delta.text;
          const parsed = parseStreamingHeader(rawBuffer, false);
          if (parsed.hasReplyStarted && parsed.reply !== lastSentReply) {
            lastSentReply = parsed.reply;
            emit('reply_delta', {
              mood: parsed.mood,
              reply: parsed.reply,
            });
          }
        }
      }

      if (clientClosed) return;

      const finalParsed = parseStreamingHeader(rawBuffer, false);
      const finalReply = (
        finalParsed.reply ||
        rawBuffer.replace(/^(MOOD|ANIM|REPLY)\s*:.*$/gim, '').trim()
      )
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 600);

      if (!finalReply) {
        throw new Error('No se pudo leer la respuesta.');
      }

      const chosenAnimationId =
        finalParsed.animationId && validAnimIds.has(finalParsed.animationId)
          ? finalParsed.animationId
          : null;

      emit('reply', {
        reply: finalReply,
        mood: finalParsed.mood,
        animationId: chosenAnimationId,
        newMemories: [],
      });

      if (includeAudio && !clientClosed) {
        try {
          // Single compressed MP3 request avoids inter-sentence gaps and halves TTS latency/quota usage.
          const fullAudio = await synthesizeSpeechBase64(companion.id, finalReply);
          emit('audio_chunk', { index: 0, fullReply: true, ...fullAudio });
        } catch (ttsErr) {
          if (ttsErr instanceof TtsCooldownError || isRateLimitError(ttsErr)) {
            emit('audio_error', {
              error: 'Voz en la nube en pausa breve · usando voz local.',
              fallbackToLocal: true,
            });
          } else {
            console.error('[chat-stream tts error]', ttsErr);
            const mapped = mapGeminiError(ttsErr);
            emit('audio_error', { error: mapped.message });
          }
        }
      }

      // Extract memories AFTER voice/text already reached the user (0ms added latency!)
      const newMemories = await extractMemoriesLight({
        userName,
        userText: message,
        reply: finalReply,
        existingMemories: memories,
      });
      if (newMemories.length > 0 && !clientClosed) {
        emit('memories', { newMemories });
      }

      emit('done', {});
      res.end();
    } catch (error) {
      console.error('[chat-stream error]', error);
      const mapped = mapGeminiError(error);
      emit('error', { error: mapped.message });
      if (!res.writableEnded) res.end();
    }
  });

  // Ultra-fast single-hop streaming voice (+ optional live camera image) turn:
  // streams text deltas live, synthesizes sentence #1 MP3 in parallel, extracts memories AFTER audio!
  app.post('/api/ai/voice-turn', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: 'Falta configurar GEMINI_API_KEY en Settings > Secrets.',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const rawAudio = typeof body?.audioBase64 === 'string' ? body.audioBase64 : '';
    const rawMime =
      typeof body?.mimeType === 'string'
        ? body.mimeType.split(';')[0].trim().toLowerCase()
        : 'audio/webm';
    const includeAudio = body?.includeAudio !== false;

    const rawImage = typeof body?.imageBase64 === 'string' ? body.imageBase64 : '';
    const rawImageMime =
      typeof body?.imageMimeType === 'string' ? body.imageMimeType.toLowerCase() : 'image/jpeg';
    const hasImage =
      Boolean(rawImage) &&
      rawImage.length <= 2_500_000 &&
      ALLOWED_IMAGE_MIMES.includes(rawImageMime);

    if (!rawAudio || rawAudio.length > 7_000_000) {
      res.status(400).json({ error: 'El audio es demasiado largo o está vacío.' });
      return;
    }
    const mimeType = ALLOWED_AUDIO_MIMES.includes(rawMime) ? rawMime : 'audio/webm';
    const cleanBase64 = rawAudio.includes(',') ? rawAudio.split(',')[1] : rawAudio;
    const cleanImageBase64 = hasImage
      ? rawImage.includes(',')
        ? rawImage.split(',')[1]
        : rawImage
      : '';

    const companion = getCompanion(body?.companionId);
    const userName = typeof body?.userName === 'string' ? body.userName : 'tú';
    const history = sanitizeHistory(body?.history);
    const memories = sanitizeMemories(body?.memories);
    const animationsCatalog = sanitizeAnimationsCatalog(body?.animations);
    const validAnimIds = new Set(animationsCatalog.map((a) => a.id));

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) clientClosed = true;
    });

    const emit = (event: string, data: unknown) => {
      if (clientClosed || res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const historyTranscript =
      history.length > 0
        ? history
            .slice(-6)
            .map((h) => `${h.role === 'user' ? userName.slice(0, 30) : companion.name}: ${h.text}`)
            .join('\n')
        : '';

    const formatLabel = animationsCatalog.some((a) => a.category !== 'idle') ? '4 líneas' : '3 líneas';
    const promptText = historyTranscript
      ? `Historial reciente:\n${historyTranscript}\n\nEscucha este nuevo audio de ${userName.slice(0, 30)}${hasImage ? ' y mira la foto de su cámara' : ''}. Sigue el formato exacto de ${formatLabel}.`
      : `Escucha este audio de ${userName.slice(0, 30)}${hasImage ? ' y mira la foto de su cámara' : ''}. Sigue el formato exacto de ${formatLabel}.`;

    const inputParts: Array<
      | { type: 'audio'; mime_type: string; data: string }
      | { type: 'image'; mime_type: string; data: string }
      | { type: 'text'; text: string }
    > = [
      {
        type: 'audio',
        mime_type: mimeType,
        data: cleanBase64,
      },
    ];
    if (hasImage && cleanImageBase64) {
      inputParts.push({
        type: 'image',
        mime_type: rawImageMime,
        data: cleanImageBase64,
      });
    }
    inputParts.push({
      type: 'text',
      text: promptText,
    });

    try {
      const stream = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: inputParts,
        system_instruction: buildFastStreamSystemInstruction(
          companion.id,
          userName,
          memories,
          'voice',
          hasImage,
          animationsCatalog,
        ),
        generation_config: { thinking_level: 'minimal' },
        stream: true,
        store: false,
      });

      let rawBuffer = '';
      let lastSentReply = '';
      let lastSentTranscript = '';

      for await (const event of stream) {
        if (clientClosed) break;
        if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
          rawBuffer += event.delta.text;
          const parsed = parseStreamingHeader(rawBuffer, true);
          if (
            (parsed.hasReplyStarted && parsed.reply !== lastSentReply) ||
            (parsed.transcript && parsed.transcript !== lastSentTranscript)
          ) {
            lastSentReply = parsed.reply;
            lastSentTranscript = parsed.transcript;
            if (parsed.hasReplyStarted && parsed.reply) {
              emit('reply_delta', {
                mood: parsed.mood,
                transcript: parsed.transcript,
                reply: parsed.reply,
              });
            }
          }
        }
      }

      if (clientClosed) return;

      const parsed = parseStreamingHeader(rawBuffer, true);
      const transcript = parsed.transcript.trim().slice(0, 800);
      if (!transcript) {
        emit('reply', { transcript: '', reply: '', mood: 'curious', animationId: null, newMemories: [] });
        emit('done', {});
        res.end();
        return;
      }

      const finalReply = (parsed.reply || 'Mmm, cuéntame un poquito más sobre eso.')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 600);

      const chosenAnimationId =
        parsed.animationId && validAnimIds.has(parsed.animationId)
          ? parsed.animationId
          : null;

      emit('reply', {
        transcript,
        reply: finalReply,
        mood: parsed.mood,
        animationId: chosenAnimationId,
        newMemories: [],
      });

      if (includeAudio && !clientClosed) {
        try {
          // Single compressed MP3 request avoids inter-sentence gaps and halves TTS latency/quota usage.
          const fullAudio = await synthesizeSpeechBase64(companion.id, finalReply);
          emit('audio_chunk', { index: 0, fullReply: true, ...fullAudio });
        } catch (ttsErr) {
          if (ttsErr instanceof TtsCooldownError || isRateLimitError(ttsErr)) {
            emit('audio_error', {
              error: 'Voz en la nube en pausa breve · usando voz local.',
              fallbackToLocal: true,
            });
          } else {
            console.error('[voice-turn tts error]', ttsErr);
            const mapped = mapGeminiError(ttsErr);
            emit('audio_error', { error: mapped.message });
          }
        }
      }

      // Extract new memories AFTER audio is already delivered so latency stays minimal!
      const newMemories = await extractMemoriesLight({
        userName,
        userText: transcript,
        reply: finalReply,
        existingMemories: memories,
      });
      if (newMemories.length > 0 && !clientClosed) {
        emit('memories', { newMemories });
      }

      emit('done', {});
      res.end();
    } catch (error) {
      console.error('[voice-turn error]', error);
      const mapped = mapGeminiError(error);
      emit('error', { error: mapped.message });
      if (!res.writableEnded) res.end();
    }
  });

  // Batched AI analyzer for uploaded 3D avatar animation folders (.vrma, .fbx, .glb, .gltf)
  app.post('/api/ai/analyze-animations', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: 'Falta configurar GEMINI_API_KEY en Settings > Secrets.',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const rawItems = Array.isArray(body?.items) ? body.items : [];
    const items = rawItems
      .slice(0, 40)
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map((item) => ({
        id: typeof item.id === 'string' ? item.id.trim().slice(0, 80) : '',
        name: typeof item.name === 'string' ? item.name.trim().slice(0, 100) : '',
        folderPath: typeof item.folderPath === 'string' ? item.folderPath.trim().slice(0, 120) : '',
        format: typeof item.format === 'string' ? item.format.trim().slice(0, 10) : 'vrma',
        durationSec:
          typeof item.durationSec === 'number' && Number.isFinite(item.durationSec)
            ? Number(item.durationSec.toFixed(2))
            : 2.0,
        trackCount:
          typeof item.trackCount === 'number' && Number.isFinite(item.trackCount)
            ? Math.max(0, Math.round(item.trackCount))
            : 0,
        motionEnergy:
          typeof item.motionEnergy === 'number' && Number.isFinite(item.motionEnergy)
            ? Number(Math.max(0, Math.min(1, item.motionEnergy)).toFixed(2))
            : 0.3,
        seamlessLoopScore:
          typeof item.seamlessLoopScore === 'number' && Number.isFinite(item.seamlessLoopScore)
            ? Number(Math.max(0, Math.min(1, item.seamlessLoopScore)).toFixed(2))
            : 0.5,
      }))
      .filter((item) => item.id && item.name);

    if (items.length === 0) {
      res.status(400).json({ error: 'No se recibieron animaciones válidas para analizar.' });
      return;
    }

    const validIds = new Set(items.map((i) => i.id));
    const prompt = `Analiza y ORGANIZA esta lista de animaciones 3D para un avatar VRM femenino de compañía en español.
Usa el nombre del archivo, su subcarpeta, duración, cantidad de tracks, energía de movimiento (0=quieto, 1=muy dinámico) y similitud de bucle (0..1) para asignar cada una al MOMENTO EXACTO en que la IA debe usarla.
Reglas:
- moment: elige uno de saludo, reposo, hablando, alegria, carino, curiosidad, juego, accion.
- triggerWhen: frase breve y clara (máx 10 palabras) indicando exactamente en qué momento usarla (ejemplo: "Al saludar o tocar al avatar", "Cuando recibes un halago o te sonrojas").
- Si seamlessLoopScore >= 0.72 y es reposo, caminar, sentada, baile o hablar continuo, marca isLoop=true.
- Los saludos o gestos breves normalmente son isLoop=false.
- label debe ser natural y corto en español (ejemplo: "Saludo alegre", "Respiración serena").
- keywords: 3 a 6 palabras en español en minúsculas sin acentos raros que activen la animación.

Animaciones:
${JSON.stringify(items)}`;

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: prompt,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: ANIMATION_ANALYZE_SCHEMA,
        },
        store: false,
      });

      const raw = (interaction.output_text ?? '').trim();
      const parsed = JSON.parse(raw) as { results?: unknown };
      const list = Array.isArray(parsed.results) ? parsed.results : [];
      const sanitized = list
        .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
        .map((r) => {
          const id = typeof r.id === 'string' ? r.id.trim() : '';
          const categoryRaw = typeof r.category === 'string' ? r.category.trim().toLowerCase() : 'gesture';
          const category: AnimationCategoryServer = VALID_ANIMATION_CATEGORIES.includes(
            categoryRaw as AnimationCategoryServer,
          )
            ? (categoryRaw as AnimationCategoryServer)
            : 'gesture';
          const momentRaw = typeof r.moment === 'string' ? r.moment.trim().toLowerCase() : '';
          const moment: AnimationMomentServer = VALID_ANIMATION_MOMENTS.includes(
            momentRaw as AnimationMomentServer,
          )
            ? (momentRaw as AnimationMomentServer)
            : categoryToMomentServer(category);
          const moodRaw = typeof r.mood === 'string' ? r.mood.trim().toLowerCase() : 'neutral';
          const keywords = Array.isArray(r.keywords)
            ? r.keywords
                .filter((k): k is string => typeof k === 'string')
                .map((k) => k.trim().toLowerCase().slice(0, 28))
                .filter(Boolean)
                .slice(0, 6)
            : [];
          return {
            id,
            label: typeof r.label === 'string' ? r.label.trim().slice(0, 50) : 'Gesto VRM',
            category,
            moment,
            triggerWhen:
              typeof r.triggerWhen === 'string' ? r.triggerWhen.trim().slice(0, 90) : '',
            mood: VALID_MOODS.includes(moodRaw as CompanionMood)
              ? (moodRaw as CompanionMood)
              : 'neutral',
            isLoop: Boolean(r.isLoop),
            keywords,
            description:
              typeof r.description === 'string' ? r.description.trim().slice(0, 140) : '',
          };
        })
        .filter((r) => validIds.has(r.id));

      res.json({ results: sanitized });
    } catch (error) {
      console.error('[analyze-animations error]', error);
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`KiraSekai server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
