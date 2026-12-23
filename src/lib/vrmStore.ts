export interface StoredVRMMeta {
  id: string;
  name: string;
  sizeBytes: number;
  addedAt: number;
}

const DB_NAME = 'kirasekai_vrm_db_v1';
const STORE_NAME = 'models';
const ACTIVE_KEY = 'kirasekai_active_vrm_id_v1';
const META_CACHE_KEY = 'kirasekai_vrm_meta_v1';

interface StoredVRMRecord extends StoredVRMMeta {
  blob: Blob;
}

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
      reject(req.error || new Error('No se pudo abrir el almacenamiento local.'));
    };
  });
  return dbPromise;
}

function readMetaCache(): StoredVRMMeta[] | null {
  try {
    const raw = localStorage.getItem(META_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;
    return parsed
      .filter(
        (m): m is StoredVRMMeta =>
          !!m &&
          typeof m === 'object' &&
          typeof (m as StoredVRMMeta).id === 'string' &&
          typeof (m as StoredVRMMeta).name === 'string' &&
          typeof (m as StoredVRMMeta).sizeBytes === 'number' &&
          typeof (m as StoredVRMMeta).addedAt === 'number',
      )
      .sort((a, b) => b.addedAt - a.addedAt);
  } catch {
    return null;
  }
}

function writeMetaCache(metas: StoredVRMMeta[]): void {
  try {
    localStorage.setItem(META_CACHE_KEY, JSON.stringify(metas));
  } catch {
    // Ignore storage quota errors
  }
}

export function getActiveVRMId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_KEY);
  } catch {
    return null;
  }
}

export function setActiveVRMId(id: string | null): void {
  try {
    if (id) {
      localStorage.setItem(ACTIVE_KEY, id);
    } else {
      localStorage.removeItem(ACTIVE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Lists stored VRM metadata WITHOUT loading multi-megabyte .vrm blobs into RAM on boot.
 */
export async function listStoredVRMs(): Promise<StoredVRMMeta[]> {
  const cached = readMetaCache();
  if (cached) return cached;

  try {
    const db = await openDb();
    const metas = await new Promise<StoredVRMMeta[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const out: StoredVRMMeta[] = [];
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          out.sort((a, b) => b.addedAt - a.addedAt);
          resolve(out);
          return;
        }
        const rec = cursor.value as StoredVRMRecord;
        out.push({
          id: rec.id,
          name: rec.name,
          sizeBytes: rec.sizeBytes,
          addedAt: rec.addedAt,
        });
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

export async function saveVRMFile(file: File): Promise<StoredVRMMeta> {
  const db = await openDb();
  const cleanName =
    file.name.replace(/\.vrm$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 48) ||
    'Modelo VRM';
  const record: StoredVRMRecord = {
    id: `vrm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    name: cleanName,
    sizeBytes: file.size,
    addedAt: Date.now(),
    blob: file,
  };
  const meta = await new Promise<StoredVRMMeta>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(record);
    req.onsuccess = () =>
      resolve({
        id: record.id,
        name: record.name,
        sizeBytes: record.sizeBytes,
        addedAt: record.addedAt,
      });
    req.onerror = () =>
      reject(req.error || new Error('No se pudo guardar el modelo en el dispositivo.'));
  });
  const current = readMetaCache() ?? [];
  writeMetaCache([meta, ...current.filter((m) => m.id !== meta.id)]);
  return meta;
}

export async function getVRMBlob(id: string): Promise<Blob | null> {
  try {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(id);
      req.onsuccess = () => {
        const rec = req.result as StoredVRMRecord | undefined;
        resolve(rec?.blob ?? null);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteStoredVRM(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(id);
    req.onsuccess = () => {
      if (getActiveVRMId() === id) {
        setActiveVRMId(null);
      }
      resolve();
    };
    req.onerror = () => reject(req.error);
  });
  const current = readMetaCache();
  if (current) {
    writeMetaCache(current.filter((m) => m.id !== id));
  }
}
