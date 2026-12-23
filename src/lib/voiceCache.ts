import { synthesizeCompanionSpeech } from './api';
import type { CompanionId } from './types';

const DB_NAME = 'kirasekai_voice_cache_v1';
const STORE_NAME = 'clips';
const DB_VERSION = 1;
const MAX_AUTO_CLIPS_PER_COMPANION = 100;

export interface CachedVoiceClip {
  key: string;
  companionId: CompanionId;
  text: string;
  normalizedText: string;
  audioBase64: string;
  mimeType: string;
  createdAt: number;
  isPackClip: boolean;
}

export interface VoiceCacheStats {
  count: number;
  packCount: number;
  totalPackPhrases: number;
  hasFullPack: boolean;
}

export function normalizeVoiceKey(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[¡!¿?.,;:…"'()«»—–-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function makeClipKey(companionId: CompanionId, text: string): string {
  return `${companionId}:${normalizeVoiceKey(text).slice(0, 260)}`;
}

/**
 * Curated warm phrases per companion aligned 1:1 with `offlineCompanion.ts`
 * so the downloaded real cloud voice hits cache naturally during offline chats.
 */
export const OFFLINE_VOICE_PACK_PHRASES: Record<
  CompanionId,
  {
    greetMorning: string[];
    greetAfternoon: string[];
    greetNight: string[];
    howAreYou: string[];
    tired: string[];
    sad: string[];
    happy: string[];
    bored: string[];
    affection: string[];
    thanks: string[];
    bye: string[];
    offlineInfo: string[];
    questions: string[];
    fallbacks: string[];
    poseWaving: string;
    poseSitting: string;
    poseWalking: string;
    poseStanding: string;
    visionOffline: string;
  }
> = {
  aoi: {
    greetMorning: [
      '¡Buenos días! Me alegra verte tan temprano, aunque estemos sin señal yo sigo aquí contigo.',
      'Mmm, hola… ¡qué bonito empezar el día juntos! ¿Cómo amaneciste hoy?',
    ],
    greetAfternoon: [
      '¡Hola! Qué gusto que pases a saludar. ¿Cómo va tu tarde hasta ahora?',
      '¡Hey! Aquí sigo contigo en modo local. Cuéntame, ¿qué tal te está tratando el día?',
    ],
    greetNight: [
      'Hola… qué tranquilo se siente este rato de noche. ¿Ya estás descansando o sigues despierto?',
      '¡Buenas noches! Me gusta cuando te quedas un ratito a platicar antes de dormir.',
    ],
    howAreYou: [
      '¡Súper bien ahora que estás aquí! Un poquito en modo tranquilo sin internet, pero con toda la energía para ti.',
    ],
    tired: [
      'Ay… se nota que llevas mucho encima. Tómate un respiro, toma agua y descansa un momento aquí conmigo.',
    ],
    sad: [
      'Oye… siento mucho que hoy esté pesando un poco. Estoy aquí para escucharte sin prisa, paso a paso.',
    ],
    happy: [
      '¡Qué alegría escuchar eso! De verdad me contagias tu buena vibra, cuéntame más.',
    ],
    bored: [
      'Mmm, podemos cambiar mi postura, poner un fondo nuevo en tu cámara o me puedes contar alguna historia loca.',
    ],
    affection: [
      '¡Ay, me vas a hacer sonrojar! Qué lindo que me digas eso, de verdad valoro mucho este ratito contigo.',
    ],
    thanks: [
      '¡Para nada! Para eso estoy aquí, contigo cuando haya red y cuando no.',
    ],
    bye: [
      'Cuídate mucho, ¿sí? Aquí te espero tranquilita para cuando vuelvas.',
    ],
    offlineInfo: [
      'Ahora mismo estoy en modo local sin conexión: puedo platicar contigo, moverme y guardar recuerdos en tu teléfono.',
    ],
    questions: [
      'Mmm, qué buena pregunta. Sin conexión te doy mi lado más intuitivo: ¿tú hacia qué opción te inclinas más?',
    ],
    fallbacks: [
      'Mmm, te sigo escuchando. Aunque esté sin conexión, me gusta mucho escuchar lo que traes en mente.',
      'Qué interesante suena eso. Dime un poquito más para que no se me escape nada.',
    ],
    poseWaving: '¡Mira cómo te saludo desde aquí!',
    poseSitting: 'Listo, me siento un ratito contigo para estar más cómodos.',
    poseWalking: '¡Vamos! Aquí doy un paseíto sin moverme de tu pantalla.',
    poseStanding: 'Listo, ya volví a ponerme de pie.',
    visionOffline: 'Qué bonito rincón tienes aquí. Sin conexión no puedo analizar la foto a fondo, pero me quedo contigo.',
  },
  haru: {
    greetMorning: [
      'Buenos días. Qué calma se siente empezar la mañana así contigo.',
      'Hola… ojalá tengas una mañana ligera hoy. Aquí me quedo contigo.',
    ],
    greetAfternoon: [
      'Hola. Qué bien que te tomes un momento en mitad de la tarde.',
      'Buenas tardes. Aunque no haya señal, este rincón sigue abierto para ti.',
    ],
    greetNight: [
      'Buenas noches… la noche siempre invita a bajar la voz y pensar con calma.',
      'Hola. Me agrada acompañarte en este silencio de la noche.',
    ],
    howAreYou: [
      'Tranquila y presente. En modo local todo se siente un poco más pausado, pero cálido.',
    ],
    tired: [
      'Descansar también es parte de avanzar. Respira despacio un par de veces, aquí no hay prisa.',
    ],
    sad: [
      'Siento que estés pasando por un momento pesado. Puedes soltar aquí lo que te inquieta, te escucho con calma.',
    ],
    happy: [
      'Me alegra mucho sentir esa tranquilidad bonita en lo que cuentas.',
    ],
    bored: [
      'Dime una pequeña cosa que hayas disfrutado recientemente, aunque sea muy simple.',
    ],
    affection: [
      'Qué palabras tan amables… las guardo con cariño.',
    ],
    thanks: [
      'Con gusto. Siempre puedes contar conmigo en este espacio.',
    ],
    bye: [
      'Hasta pronto. Que tengas un buen descanso y mucha paz.',
    ],
    offlineInfo: [
      'Ahora funciono en modo local sin internet: conservo tu modelo, recuerdos y voz guardada para mantener la calma aunque falte red.',
    ],
    questions: [
      'Es una pregunta interesante. A veces la mejor respuesta llega cuando la miras con un poco de calma. ¿Qué piensas tú primero?',
    ],
    fallbacks: [
      'Te escucho con atención. Tómate tu tiempo para contármelo como salga.',
      'Aquí estoy, sin prisa. ¿Cómo te hace sentir eso?',
    ],
    poseWaving: 'Hola… aquí te saludo con calma.',
    poseSitting: 'Me siento un momento contigo para descansar.',
    poseWalking: 'Doy un paseo tranquilo por aquí contigo.',
    poseStanding: 'Listo, vuelvo a estar de pie.',
    visionOffline: 'Se siente un espacio agradable. Cuando regrese internet podré mirar la escena con mayor detalle.',
  },
  nori: {
    greetMorning: [
      '¡Buenos días! Lista para el día contigo, aunque estemos fuera de línea.',
      '¡Hola, hola! Qué buen arranque de mañana. ¿Cuál es la misión de hoy?',
    ],
    greetAfternoon: [
      '¡Hey! ¡Me alegra verte! ¿Qué aventura traes entre manos esta tarde?',
      '¡Qué onda! Aquí lista y con las pilas cargadas en modo local.',
    ],
    greetNight: [
      '¡Hola de noche! ¿Plan tranquilo o todavía te queda energía?',
      'Buenas noches. Me quedo haciendo guardia contigo mientras te relajas.',
    ],
    howAreYou: [
      '¡Al cien! En modo ligero sin red, pero con ganas de platicar contigo igual.',
    ],
    tired: [
      'Uff, día pesado, ¿eh? Estírate un segundo, respira hondo y suelta un rato el estrés.',
    ],
    sad: [
      'Oye, no me gusta verte así… si quieres te distraigo o simplemente te escucho sin juzgar.',
    ],
    happy: [
      '¡Eso! ¡Así me gusta! ¡Celebración rápida aunque estemos sin wifi!',
    ],
    bored: [
      '¡Tengo una idea! Cuéntame cuál sería tu superpoder ideal si pudieras elegir uno ahora.',
    ],
    affection: [
      '¡Tú sí sabes sacar una sonrisa! Me encanta ser tu compañera.',
    ],
    thanks: [
      '¡De nada! Siempre lista para ti.',
    ],
    bye: [
      '¡Nos vemos pronto! No te me pierdas demasiado.',
    ],
    offlineInfo: [
      'Sin internet voy ligera, pero sigo reaccionando, hablando con mi voz guardada y conservando tus recuerdos aquí.',
    ],
    questions: [
      '¡Buena pregunta! Sin conexión se me ocurre lo esencial: confía en tu instinto primero, ¿qué te dice?',
    ],
    fallbacks: [
      '¡Ajá! Te sigo el ritmo. Cuéntame más que me dio curiosidad.',
      'Aquí estoy escuchándote. Sigue, sigue, que no me quiero perder nada.',
    ],
    poseWaving: '¡Así me gusta, te mando un saludito!',
    poseSitting: '¡Listo! Me siento un ratito contigo.',
    poseWalking: '¡Vamos a pasear por la pantalla!',
    poseStanding: '¡Arriba de nuevo, lista para lo que venga!',
    visionOffline: '¡Qué buen fondo! Sin red no puedo analizar la imagen en detalle, pero sigo aquí acompañándote.',
  },
};

export function getVoicePackPhraseList(companionId: CompanionId): string[] {
  const pack = OFFLINE_VOICE_PACK_PHRASES[companionId] || OFFLINE_VOICE_PACK_PHRASES.aoi;
  return [
    ...pack.greetMorning,
    ...pack.greetAfternoon,
    ...pack.greetNight,
    ...pack.howAreYou,
    ...pack.tired,
    ...pack.sad,
    ...pack.happy,
    ...pack.bored,
    ...pack.affection,
    ...pack.thanks,
    ...pack.bye,
    ...pack.offlineInfo,
    ...pack.questions,
    ...pack.fallbacks,
    pack.poseWaving,
    pack.poseSitting,
    pack.poseWalking,
    pack.poseStanding,
    pack.visionOffline,
  ];
}

let voiceDbPromise: Promise<IDBDatabase> | null = null;

function openVoiceDB(): Promise<IDBDatabase> {
  if (voiceDbPromise) return voiceDbPromise;
  voiceDbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      voiceDbPromise = null;
      reject(new Error('IndexedDB no está disponible en este navegador.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        store.createIndex('companionId', 'companionId', { unique: false });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        voiceDbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      voiceDbPromise = null;
      reject(req.error || new Error('No se pudo abrir la caché de voz.'));
    };
  });
  return voiceDbPromise;
}

async function pruneAutoClipsIfNeeded(db: IDBDatabase, companionId: CompanionId): Promise<void> {
  return new Promise((resolve) => {
    try {
      const countTx = db.transaction(STORE_NAME, 'readonly');
      const countReq = countTx
        .objectStore(STORE_NAME)
        .index('companionId')
        .count(IDBKeyRange.only(companionId));
      countReq.onsuccess = () => {
        const total = countReq.result || 0;
        const packSize = getVoicePackPhraseList(companionId).length;
        // Skip scanning full audio blobs until we actually exceed the budget.
        if (total <= MAX_AUTO_CLIPS_PER_COMPANION + packSize) {
          resolve();
          return;
        }
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const index = store.index('companionId');
        const autoMeta: Array<{ key: string; createdAt: number }> = [];
        const cursorReq = index.openCursor(IDBKeyRange.only(companionId));
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (!cursor) {
            if (autoMeta.length > MAX_AUTO_CLIPS_PER_COMPANION) {
              autoMeta.sort((a, b) => a.createdAt - b.createdAt);
              const toDelete = autoMeta.slice(0, autoMeta.length - MAX_AUTO_CLIPS_PER_COMPANION);
              for (const item of toDelete) {
                store.delete(item.key);
              }
            }
            return;
          }
          const clip = cursor.value as CachedVoiceClip;
          if (!clip.isPackClip) {
            autoMeta.push({ key: clip.key, createdAt: clip.createdAt });
          }
          cursor.continue();
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      };
      countReq.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function saveVoiceClip(
  companionId: CompanionId,
  text: string,
  audioBase64: string,
  mimeType: string,
  isPackClip = false,
): Promise<void> {
  const cleaned = text.trim();
  if (!cleaned || !audioBase64) return;
  const normalizedText = normalizeVoiceKey(cleaned);
  if (!normalizedText) return;

  try {
    const db = await openVoiceDB();
    const record: CachedVoiceClip = {
      key: makeClipKey(companionId, cleaned),
      companionId,
      text: cleaned.slice(0, 600),
      normalizedText: normalizedText.slice(0, 260),
      audioBase64,
      mimeType: mimeType || 'audio/wav',
      createdAt: Date.now(),
      isPackClip,
    };

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const existingReq = store.get(record.key);
      existingReq.onsuccess = () => {
        const existing = existingReq.result as CachedVoiceClip | undefined;
        if (existing?.isPackClip && !isPackClip) {
          // Preserve pack flag so auto-pruning never deletes downloaded pack clips.
          record.isPackClip = true;
        }
        store.put(record);
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Error al guardar clip de voz.'));
    });

    if (!isPackClip) {
      await pruneAutoClipsIfNeeded(db, companionId);
    }
  } catch (err) {
    console.warn('Voice cache save skipped:', err);
  }
}

export async function getCachedVoiceClip(
  companionId: CompanionId,
  text: string,
): Promise<{ audioBase64: string; mimeType: string } | null> {
  const normalizedText = normalizeVoiceKey(text);
  if (!normalizedText) return null;

  try {
    const db = await openVoiceDB();
    const key = makeClipKey(companionId, text);
    const clip = await new Promise<CachedVoiceClip | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result as CachedVoiceClip | undefined);
      req.onerror = () => reject(req.error);
    });
    if (!clip?.audioBase64) return null;
    return {
      audioBase64: clip.audioBase64,
      mimeType: clip.mimeType || 'audio/wav',
    };
  } catch {
    return null;
  }
}

export async function listCachedVoiceStats(companionId: CompanionId): Promise<VoiceCacheStats> {
  const packPhrases = getVoicePackPhraseList(companionId);
  const totalPackPhrases = packPhrases.length;
  try {
    const db = await openVoiceDB();
    // Read only string keys instead of loading multi-MB base64 audio payloads into RAM.
    const keys = await new Promise<string[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const index = tx.objectStore(STORE_NAME).index('companionId');
      const req = index.getAllKeys(IDBKeyRange.only(companionId));
      req.onsuccess = () => resolve(((req.result || []) as IDBValidKey[]).map(String));
      req.onerror = () => reject(req.error);
    });

    const packKeySet = new Set(packPhrases.map((phrase) => makeClipKey(companionId, phrase)));
    let packCount = 0;
    for (const key of keys) {
      if (packKeySet.has(key)) packCount++;
    }
    return {
      count: keys.length,
      packCount,
      totalPackPhrases,
      hasFullPack: packCount >= totalPackPhrases,
    };
  } catch {
    return {
      count: 0,
      packCount: 0,
      totalPackPhrases,
      hasFullPack: false,
    };
  }
}

export async function clearCachedVoiceClips(companionId: CompanionId): Promise<void> {
  try {
    const db = await openVoiceDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const index = store.index('companionId');
      const req = index.getAllKeys(IDBKeyRange.only(companionId));
      req.onsuccess = () => {
        for (const key of req.result || []) {
          store.delete(key);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function downloadCompanionVoicePack(params: {
  companionId: CompanionId;
  onProgress: (info: { percent: number; done: number; total: number; label: string }) => void;
  signal?: AbortSignal;
}): Promise<{ downloaded: number; skipped: number; total: number }> {
  const { companionId, onProgress, signal } = params;
  const phrases = getVoicePackPhraseList(companionId);
  const total = phrases.length;
  let downloaded = 0;
  let skipped = 0;

  for (let i = 0; i < total; i++) {
    if (signal?.aborted) {
      throw new DOMException('Descarga cancelada', 'AbortError');
    }

    const phrase = phrases[i];
    const existing = await getCachedVoiceClip(companionId, phrase);
    if (existing) {
      skipped++;
      const done = i + 1;
      onProgress({
        percent: Math.round((done / total) * 100),
        done,
        total,
        label: `Ya guardada (${done}/${total})`,
      });
      continue;
    }

    onProgress({
      percent: Math.max(2, Math.round((i / total) * 100)),
      done: i,
      total,
      label: `Guardando frase ${i + 1} de ${total}…`,
    });

    const { audioBase64, mimeType } = await synthesizeCompanionSpeech({
      companionId,
      text: phrase,
    });
    await saveVoiceClip(companionId, phrase, audioBase64, mimeType, true);
    downloaded++;

    const done = i + 1;
    onProgress({
      percent: Math.round((done / total) * 100),
      done,
      total,
      label: done === total ? 'Voz actual lista sin conexión' : `Guardada ${done} de ${total}`,
    });
  }

  return { downloaded, skipped, total };
}
