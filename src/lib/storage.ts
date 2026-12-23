import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  ChatMessage,
  CompanionId,
  CompanionMood,
  MemoryCategory,
  MemoryItem,
  UserProfile,
} from './types';

const LOCAL_PROFILE_KEY = 'kirasekai_profile_v1';
const LOCAL_MESSAGES_KEY = 'kirasekai_messages_v1';
const LOCAL_MEMORIES_KEY = 'kirasekai_memories_v1';

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? Date.now() : parsed;
  }
  return Date.now();
}

export function createId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now()}_${rand}`;
}

export function loadLocalState(): {
  profile: UserProfile;
  messages: ChatMessage[];
  memories: MemoryItem[];
} {
  const now = Date.now();
  const fallbackProfile: UserProfile = {
    uid: 'local',
    displayName: 'Tú',
    activeCompanionId: 'aoi',
    bondXp: 20,
    autoSpeak: true,
    theme: 'dark',
    createdAt: now,
    updatedAt: now,
  };
  try {
    const rawProfile = localStorage.getItem(LOCAL_PROFILE_KEY);
    const rawMessages = localStorage.getItem(LOCAL_MESSAGES_KEY);
    const rawMemories = localStorage.getItem(LOCAL_MEMORIES_KEY);
    const profile = rawProfile
      ? { ...fallbackProfile, ...(JSON.parse(rawProfile) as Partial<UserProfile>) }
      : fallbackProfile;
    const messages = rawMessages ? (JSON.parse(rawMessages) as ChatMessage[]) : [];
    const memories = rawMemories ? (JSON.parse(rawMemories) as MemoryItem[]) : [];
    return {
      profile,
      messages: Array.isArray(messages) ? messages.slice(-80) : [],
      memories: Array.isArray(memories) ? memories.slice(0, 60) : [],
    };
  } catch {
    return { profile: fallbackProfile, messages: [], memories: [] };
  }
}

export function saveLocalProfile(profile: UserProfile): void {
  try {
    localStorage.setItem(LOCAL_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

export function saveLocalMessages(messages: ChatMessage[]): void {
  try {
    const compact = messages.slice(-80).map((m) => ({
      ...m,
      // Avoid persisting large data URLs in localStorage
      imagePreviewUrl: undefined,
    }));
    localStorage.setItem(LOCAL_MESSAGES_KEY, JSON.stringify(compact));
  } catch {
    // Ignore storage quota errors
  }
}

export function saveLocalMemories(memories: MemoryItem[]): void {
  try {
    localStorage.setItem(LOCAL_MEMORIES_KEY, JSON.stringify(memories.slice(0, 80)));
  } catch {
    // Ignore storage quota errors
  }
}

export async function ensureCloudProfile(
  uid: string,
  suggestedName: string,
): Promise<UserProfile> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      return {
        uid,
        displayName: typeof data.displayName === 'string' ? data.displayName : 'Tú',
        activeCompanionId: (['aoi', 'haru', 'nori'].includes(data.activeCompanionId)
          ? data.activeCompanionId
          : 'aoi') as CompanionId,
        bondXp: typeof data.bondXp === 'number' ? data.bondXp : 0,
        autoSpeak: typeof data.autoSpeak === 'boolean' ? data.autoSpeak : true,
        theme: data.theme === 'light' ? 'light' : 'dark',
        createdAt: toMillis(data.createdAt),
        updatedAt: toMillis(data.updatedAt),
      };
    }

    const safeName = (suggestedName.trim().slice(0, 40) || 'Tú');
    await setDoc(ref, {
      uid,
      displayName: safeName,
      activeCompanionId: 'aoi',
      bondXp: 20,
      autoSpeak: true,
      theme: 'dark',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const now = Date.now();
    return {
      uid,
      displayName: safeName,
      activeCompanionId: 'aoi',
      bondXp: 20,
      autoSpeak: true,
      theme: 'dark',
      createdAt: now,
      updatedAt: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateCloudProfileField(
  uid: string,
  field: 'displayName' | 'activeCompanionId' | 'autoSpeak' | 'theme' | 'bondXp',
  value: string | boolean | number,
): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    let sanitizedValue: string | boolean | number = value;
    if (field === 'displayName' && typeof value === 'string') {
      sanitizedValue = value.trim().slice(0, 40) || 'Tú';
    }
    if (field === 'bondXp' && typeof value === 'number') {
      sanitizedValue = Math.max(0, Math.min(1_000_000, Math.round(value)));
    }
    await updateDoc(ref, {
      [field]: sanitizedValue,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchCloudMessages(uid: string): Promise<ChatMessage[]> {
  const path = `users/${uid}/messages`;
  try {
    const q = query(
      collection(db, 'users', uid, 'messages'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'asc'),
      limit(60),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        role: data.role === 'user' ? 'user' : 'assistant',
        text: typeof data.text === 'string' ? data.text : '',
        companionId: (['aoi', 'haru', 'nori'].includes(data.companionId)
          ? data.companionId
          : 'aoi') as CompanionId,
        mood: (['neutral', 'happy', 'shy', 'curious', 'thoughtful', 'teasing'].includes(data.mood)
          ? data.mood
          : 'neutral') as CompanionMood,
        source: (['text', 'voice', 'camera'].includes(data.source)
          ? data.source
          : 'text') as 'text' | 'voice' | 'camera',
        createdAt: toMillis(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudMessage(uid: string, message: ChatMessage): Promise<void> {
  const safeId = message.id.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 128) || createId('msg');
  const path = `users/${uid}/messages/${safeId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'messages', safeId), {
      ownerId: uid,
      role: message.role,
      text: message.text.trim().slice(0, 1200) || '…',
      companionId: message.companionId,
      mood: message.mood ?? 'neutral',
      source: message.source ?? 'text',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchCloudMemories(uid: string): Promise<MemoryItem[]> {
  const path = `users/${uid}/memories`;
  try {
    const q = query(
      collection(db, 'users', uid, 'memories'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(60),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        title: typeof data.title === 'string' ? data.title : '',
        detail: typeof data.detail === 'string' ? data.detail : '',
        category: (['gusto', 'rutina', 'momento', 'persona', 'entorno'].includes(data.category)
          ? data.category
          : 'momento') as MemoryCategory,
        companionId: (['aoi', 'haru', 'nori'].includes(data.companionId)
          ? data.companionId
          : 'aoi') as CompanionId,
        source: (['chat', 'camera', 'manual'].includes(data.source)
          ? data.source
          : 'manual') as 'chat' | 'camera' | 'manual',
        createdAt: toMillis(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudMemory(uid: string, memory: MemoryItem): Promise<void> {
  const safeId = memory.id.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 128) || createId('mem');
  const path = `users/${uid}/memories/${safeId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'memories', safeId), {
      ownerId: uid,
      title: memory.title.trim().slice(0, 60) || 'Recuerdo',
      detail: memory.detail.trim().slice(0, 240) || 'Momento compartido',
      category: memory.category,
      companionId: memory.companionId,
      source: memory.source,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCloudMemory(
  uid: string,
  memoryId: string,
  patch: { title: string; detail: string; category: MemoryCategory },
): Promise<void> {
  const safeId = memoryId.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 128);
  const path = `users/${uid}/memories/${safeId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'memories', safeId), {
      title: patch.title.trim().slice(0, 60) || 'Recuerdo',
      detail: patch.detail.trim().slice(0, 240) || 'Momento compartido',
      category: patch.category,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudMemory(uid: string, memoryId: string): Promise<void> {
  const safeId = memoryId.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 128);
  const path = `users/${uid}/memories/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'memories', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
