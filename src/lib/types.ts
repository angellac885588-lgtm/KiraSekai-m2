export type CompanionId = 'aoi' | 'haru' | 'nori';

export type CompanionMood =
  | 'neutral'
  | 'happy'
  | 'shy'
  | 'curious'
  | 'thoughtful'
  | 'teasing';

export type MemoryCategory = 'gusto' | 'rutina' | 'momento' | 'persona' | 'entorno';

export type BondTierName = 'Conocidos' | 'Cómplices' | 'Cercanos' | 'Inseparables';

export interface CompanionPersona {
  id: CompanionId;
  name: string;
  archetype: string;
  tagline: string;
  description: string;
  portraitUrl: string;
  backdropUrl: string;
  voiceName: 'Kore' | 'Zephyr' | 'Puck';
  voiceStyle: string;
  accentHex: string;
  greeting: string;
  traits: string[];
  systemPrompt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  companionId: CompanionId;
  mood?: CompanionMood;
  source?: 'text' | 'voice' | 'camera';
  imagePreviewUrl?: string;
  createdAt: number;
}

export interface MemoryItem {
  id: string;
  title: string;
  detail: string;
  category: MemoryCategory;
  companionId: CompanionId;
  source: 'chat' | 'camera' | 'manual';
  createdAt: number;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  activeCompanionId: CompanionId;
  bondXp: number;
  autoSpeak: boolean;
  theme: 'dark' | 'light';
  createdAt: number;
  updatedAt: number;
}

export const MOOD_LABELS: Record<CompanionMood, string> = {
  neutral: 'Serena',
  happy: 'Contenta',
  shy: 'Sonrojada',
  curious: 'Curiosa',
  thoughtful: 'Pensativa',
  teasing: 'Pícara',
};

export const MEMORY_CATEGORY_LABELS: Record<MemoryCategory, string> = {
  gusto: 'Gustos',
  rutina: 'Rutina',
  momento: 'Momentos',
  persona: 'Sobre ti',
  entorno: 'Explorador',
};

export function getBondProgress(xp: number): {
  level: number;
  tierName: BondTierName;
  currentLevelXp: number;
  nextLevelXp: number;
  percent: number;
} {
  const safeXp = Math.max(0, Math.floor(xp));
  const tiers: Array<{ min: number; max: number; name: BondTierName }> = [
    { min: 0, max: 120, name: 'Conocidos' },
    { min: 120, max: 320, name: 'Cómplices' },
    { min: 320, max: 650, name: 'Cercanos' },
    { min: 650, max: 1200, name: 'Inseparables' },
  ];
  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i];
    if (safeXp < t.max || i === tiers.length - 1) {
      const span = t.max - t.min;
      const current = Math.min(span, Math.max(0, safeXp - t.min));
      return {
        level: i + 1,
        tierName: t.name,
        currentLevelXp: current,
        nextLevelXp: span,
        percent: Math.min(100, Math.round((current / span) * 100)),
      };
    }
  }
  return {
    level: 4,
    tierName: 'Inseparables',
    currentLevelXp: 550,
    nextLevelXp: 550,
    percent: 100,
  };
}
