import type { CompanionMood } from './types';

export type AnimationCategory =
  | 'idle'
  | 'talking'
  | 'greeting'
  | 'gesture'
  | 'happy'
  | 'shy'
  | 'curious'
  | 'thoughtful'
  | 'teasing'
  | 'walk'
  | 'sit'
  | 'dance';

export type AnimationFormat = 'vrma' | 'fbx' | 'glb' | 'gltf' | 'bvh';

export type AnimationMoment =
  | 'saludo'
  | 'reposo'
  | 'hablando'
  | 'alegria'
  | 'carino'
  | 'curiosidad'
  | 'juego'
  | 'accion';

export const ANIMATION_MOMENT_ORDER: AnimationMoment[] = [
  'saludo',
  'hablando',
  'alegria',
  'carino',
  'curiosidad',
  'juego',
  'accion',
  'reposo',
];

export const ANIMATION_MOMENT_LABELS: Record<AnimationMoment, string> = {
  saludo: 'Saludos y despedidas',
  reposo: 'Reposo natural',
  hablando: 'Al hablar',
  alegria: 'Alegría y celebración',
  carino: 'Timidez y cercanía',
  curiosidad: 'Curiosidad y reflexión',
  juego: 'Broma y picardía',
  accion: 'Posturas y acción',
};

export const ANIMATION_CATEGORY_LABELS: Record<AnimationCategory, string> = {
  idle: 'Reposo',
  talking: 'Hablando',
  greeting: 'Saludo',
  gesture: 'Gesto',
  happy: 'Feliz',
  shy: 'Tímida',
  curious: 'Curiosa',
  thoughtful: 'Pensativa',
  teasing: 'Pícara',
  walk: 'Caminar',
  sit: 'Sentada',
  dance: 'Baile',
};

export function categoryToMoment(category: AnimationCategory): AnimationMoment {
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
    case 'walk':
    case 'sit':
    case 'dance':
    case 'gesture':
    default:
      return 'accion';
  }
}

export function defaultTriggerWhen(category: AnimationCategory): string {
  switch (category) {
    case 'greeting':
      return 'Al saludar, despedirse o tocar al avatar';
    case 'idle':
      return 'Mientras espera en silencio (rotación continua)';
    case 'talking':
      return 'Mientras habla contigo en voz alta';
    case 'happy':
      return 'Con buenas noticias, risas o entusiasmo';
    case 'shy':
      return 'Ante cumplidos, cariño o halagos';
    case 'curious':
      return 'Al hacer preguntas o mirar con la cámara AR';
    case 'thoughtful':
      return 'Al reflexionar, escuchar dudas o dar consejos';
    case 'teasing':
      return 'En bromas, juego o respuestas pícaras';
    case 'walk':
      return 'Cuando le pides caminar o dar un paseo';
    case 'sit':
      return 'Cuando le pides sentarse o descansar';
    case 'dance':
      return 'Cuando hablas de música o le pides bailar';
    case 'gesture':
    default:
      return 'Al agradecer o acompañar un gesto puntual';
  }
}

export function computeOptimalFadeSec(category: AnimationCategory, motionEnergy: number): number {
  const energy = Number.isFinite(motionEnergy) ? Math.max(0, Math.min(1, motionEnergy)) : 0.3;
  if (category === 'idle') return 0.98;
  if (category === 'sit') return 0.36;
  if (category === 'talking') return 0.58;
  if (category === 'greeting') return 0.62;
  if (category === 'dance' || category === 'walk') return 0.72;
  return Number((0.82 - energy * 0.22).toFixed(2));
}

export interface StoredAnimationMeta {
  id: string;
  name: string;
  label: string;
  fileName: string;
  folderPath?: string;
  format: AnimationFormat;
  sizeBytes: number;
  durationSec: number;
  trackCount: number;
  motionEnergy: number; // 0..1
  seamlessLoopScore: number; // 0..1
  category: AnimationCategory;
  moment?: AnimationMoment;
  triggerWhen?: string;
  fadeSec?: number;
  mood: CompanionMood;
  keywords: string[];
  isLoop: boolean;
  aiAnalyzed: boolean;
  description?: string;
  addedAt: number;
}

export function hydrateAnimationMeta(meta: StoredAnimationMeta): StoredAnimationMeta {
  const moment = meta.moment ?? categoryToMoment(meta.category);
  const triggerWhen =
    meta.triggerWhen && meta.triggerWhen.trim().length > 0
      ? meta.triggerWhen.trim()
      : defaultTriggerWhen(meta.category);
  const fadeSec =
    typeof meta.fadeSec === 'number' && Number.isFinite(meta.fadeSec)
      ? Math.max(0.32, Math.min(1.25, meta.fadeSec))
      : computeOptimalFadeSec(meta.category, meta.motionEnergy);
  return {
    ...meta,
    moment,
    triggerWhen,
    fadeSec,
  };
}

interface StoredAnimationRecord extends StoredAnimationMeta {
  blob: Blob;
}

const DB_NAME = 'kirasekai_anim_db_v1';
const STORE_NAME = 'animations';
const META_CACHE_KEY = 'kirasekai_anim_meta_v1';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error('No se pudo abrir el almacén de animaciones.'));
    };
  });
  return dbPromise;
}

function readMetaCache(): StoredAnimationMeta[] | null {
  try {
    const raw = localStorage.getItem(META_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;
    return parsed
      .filter(
        (m): m is StoredAnimationMeta =>
          !!m &&
          typeof m === 'object' &&
          typeof (m as StoredAnimationMeta).id === 'string' &&
          typeof (m as StoredAnimationMeta).label === 'string' &&
          typeof (m as StoredAnimationMeta).format === 'string',
      )
      .map(hydrateAnimationMeta)
      .sort((a, b) => b.addedAt - a.addedAt);
  } catch {
    return null;
  }
}

function writeMetaCache(metas: StoredAnimationMeta[]): void {
  try {
    localStorage.setItem(META_CACHE_KEY, JSON.stringify(metas));
  } catch {
    // ignore storage quota errors
  }
}

export function detectAnimationFormat(fileName: string): AnimationFormat | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.vrma')) return 'vrma';
  if (lower.endsWith('.fbx')) return 'fbx';
  if (lower.endsWith('.glb')) return 'glb';
  if (lower.endsWith('.gltf')) return 'gltf';
  if (lower.endsWith('.bvh')) return 'bvh';
  return null;
}

/**
 * Lists animation metadata WITHOUT loading binary animation blobs into Android RAM.
 */
export async function listStoredAnimations(): Promise<StoredAnimationMeta[]> {
  const cached = readMetaCache();
  if (cached) return cached;

  try {
    const db = await openDb();
    const metas = await new Promise<StoredAnimationMeta[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const out: StoredAnimationMeta[] = [];
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          out.sort((a, b) => b.addedAt - a.addedAt);
          resolve(out);
          return;
        }
        const rec = cursor.value as StoredAnimationRecord;
        // Strip heavy blob before caching metadata
        const { blob: _blob, ...meta } = rec;
        void _blob;
        out.push(hydrateAnimationMeta(meta));
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
    });
    writeMetaCache(metas);
    return metas;
  } catch {
    return [];
  }
}

export async function saveAnimationRecord(
  meta: StoredAnimationMeta,
  blob: Blob,
): Promise<StoredAnimationMeta> {
  const db = await openDb();
  const record: StoredAnimationRecord = { ...meta, blob };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(record);
    req.onsuccess = () => resolve();
    req.onerror = () =>
      reject(req.error || new Error('No se pudo guardar la animación en el dispositivo.'));
  });

  const current = (await listStoredAnimations()).filter((m) => m.id !== meta.id);
  const next = [meta, ...current].sort((a, b) => b.addedAt - a.addedAt);
  writeMetaCache(next);
  return meta;
}

export async function updateAnimationMetas(
  patches: Array<{ id: string } & Partial<StoredAnimationMeta>>,
): Promise<StoredAnimationMeta[]> {
  if (patches.length === 0) return listStoredAnimations();
  const patchMap = new Map(patches.map((p) => [p.id, p]));
  const db = await openDb();

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const patch of patches) {
      const getReq = store.get(patch.id);
      getReq.onsuccess = () => {
        const rec = getReq.result as StoredAnimationRecord | undefined;
        if (!rec) return;
        const { id: _id, ...fields } = patch;
        void _id;
        store.put({ ...rec, ...fields, blob: rec.blob });
      };
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('No se pudo actualizar las animaciones.'));
  });

  const current = await listStoredAnimations();
  const next = current.map((item) => {
    const patch = patchMap.get(item.id);
    if (!patch) return item;
    const { id: _id, ...fields } = patch;
    void _id;
    return { ...item, ...fields };
  });
  writeMetaCache(next);
  return next;
}

export async function getAnimationBlob(id: string): Promise<Blob | null> {
  try {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(id);
      req.onsuccess = () => {
        const rec = req.result as StoredAnimationRecord | undefined;
        resolve(rec?.blob ?? null);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteStoredAnimation(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
  const current = readMetaCache();
  if (current) {
    writeMetaCache(current.filter((m) => m.id !== id));
  }
}

export async function clearAllStoredAnimations(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.clear();
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
  writeMetaCache([]);
}
