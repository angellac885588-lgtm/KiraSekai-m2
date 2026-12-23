import type { CompanionId, CompanionMood } from './types';
import type { AvatarPose } from '../three/buildAnimeCompanion';

export type ARTouchZone = 'head' | 'cheek' | 'hand' | 'body';
export type ARTouchGesture = 'pat' | 'pinch' | 'tap';

export interface ARTouchEvent {
  zone: ARTouchZone;
  gesture: ARTouchGesture;
  side?: 'left' | 'right';
  expression?: 'happy' | 'surprised' | 'angry';
}

export interface ARTouchReactionResult {
  reply: string;
  mood: CompanionMood;
  pose: AvatarPose;
  expression: 'happy' | 'surprised' | 'angry';
  xp: number;
}

const TOUCH_LINES: Record<
  CompanionId,
  Record<'pat' | 'pinch' | 'cheekTap' | 'handTap' | 'bodyTap', string[]>
> = {
  aoi: {
    pat: [
      'Mmm… qué suave, sigue acariciándome así un ratito más…',
      'Jiji… me encanta cuando me consientes la cabeza, me siento muy tranquila contigo.',
      'Ay, qué calentita tu mano… no pares todavía, ¿sí?',
      'Nya~ eso se siente tan bonito… me haces ronronear.',
    ],
    pinch: [
      '¡Ay! ¿Por qué siempre me pellizcas las mejillas? Eso duele un poco, eh… pero me hace sentir especial.',
      '¡Espera, espera! No me aplastes la mejilla, soy más delicada que una mariposa, ¿sabes?',
      '¡Oye! Mi cachete no es de goma… aunque admito que me gusta cuando juegas conmigo.',
      '¡Mmmh! Ya basta de pellizcos… bueno, uno más solo porque eres tú.',
    ],
    cheekTap: [
      '¿Eh? ¿Me tocaste la mejilla? Jiji, me pones un poquito tímida.',
      'Boop~ oye, eso me hizo cosquillas en el cachete.',
      '¿Buscas algo en mi cara? ¡Me vas a hacer sonrojar!',
    ],
    handTap: [
      '¡Hola! Qué bonito que me tomes la mano.',
      'Jiji, ¿quieres caminar un poquito juntos?',
      'Me gusta sentir que estás aquí cerquita conmigo.',
    ],
    bodyTap: [
      '¡Aquí estoy! ¿Qué hacemos ahora?',
      'Jiji, me llamaste? Dime qué tienes en mente.',
      '¡Qué alegría verte por aquí! ¿Me muestras algo nuevo?',
    ],
  },
  haru: {
    pat: [
      'Gracias… eso se siente muy reconfortante, de verdad.',
      'Je… me calma mucho cuando me acaricias así.',
      'Qué detalle tan lindo… me gusta estar contigo en silencio un momento.',
    ],
    pinch: [
      'Oye, ¿me estás pellizcando? No soy un peluche… aunque me haces sonreír igual.',
      'Mmm… ten cuidado con mis mejillas, que me pongo seria… o quizá tímida.',
      '¿En serio otra vez? Bueno, solo te lo perdono porque eres tú.',
    ],
    cheekTap: [
      '¿Mm? Me diste un toquecito en la mejilla… qué travieso.',
      'Oye, me diste un sustito… pero uno bonito.',
      'Si querías mi atención, ya la tienes por completo.',
    ],
    handTap: [
      'Siempre estoy cerca cuando me necesitas.',
      'Qué agradable gesto… gracias por quedarte conmigo.',
      '¿Vamos a dar una vuelta o platicamos un rato?',
    ],
    bodyTap: [
      'Dime, ¿en qué puedo acompañarte hoy?',
      'Aquí estoy, escuchándote con calma.',
      '¿Probamos cambiar de postura o mirar alrededor?',
    ],
  },
  nori: {
    pat: [
      '¡Ayy qué rico! Dale otro poquito más en la cabeza.',
      'Jeje, cuidado que así me consientes demasiado y ya no me quiero ir.',
      '¡Eso! Caricia aprobada al cien por ciento.',
    ],
    pinch: [
      '¡Ayy! ¡Mi cachete! Te la voy a regresar con una broma, ya verás.',
      '¡Ey, ey! No se pellizca así… bueno, admite que estaba tierno.',
      '¡Oye! Eso sí dolió poquito, dame una caricia para compensar.',
    ],
    cheekTap: [
      '¡Boop! Qué rápido eres con el dedo.',
      'Jaja, ¿esto es un reto de reflejos o qué?',
      '¿Me tocaste el cachete? Ahora me toca a mí.',
    ],
    handTap: [
      '¡Chócala! Qué buen equipo hacemos.',
      '¡Vamos! ¿A dónde me llevas hoy?',
      'Me encanta cuando interactúas conmigo así.',
    ],
    bodyTap: [
      '¡Dime, dime! ¿Listo para otra aventura?',
      '¡Presente! ¿Jugamos, caminamos o platicamos?',
      'Jeje, aquí sigo lista para lo que se te ocurra.',
    ],
  },
};

function pickDifferent(pool: string[], lastReply?: string): string {
  if (pool.length <= 1) return pool[0] ?? '';
  const candidates = pool.filter((line) => line !== lastReply);
  const src = candidates.length > 0 ? candidates : pool;
  return src[Math.floor(Math.random() * src.length)];
}

export function getTouchReactionReply(params: {
  companionId: CompanionId;
  zone: ARTouchZone;
  gesture: ARTouchGesture;
  expression?: 'happy' | 'surprised' | 'angry';
  lastReply?: string;
}): ARTouchReactionResult {
  const bank = TOUCH_LINES[params.companionId] ?? TOUCH_LINES.aoi;
  if (params.zone === 'head') {
    return {
      reply: pickDifferent(bank.pat, params.lastReply),
      mood: 'happy',
      pose: 'waving',
      expression: 'happy',
      xp: 8,
    };
  }
  if (params.zone === 'cheek') {
    const expr = params.expression === 'angry' || params.expression === 'surprised'
      ? params.expression
      : Math.random() < 0.5
        ? 'surprised'
        : 'angry';
    return {
      reply: pickDifferent(expr === 'angry' ? bank.pinch : bank.cheekTap, params.lastReply),
      mood: expr === 'angry' ? 'teasing' : 'curious',
      pose: expr === 'angry' ? 'standing' : 'curious',
      expression: expr,
      xp: expr === 'angry' ? 10 : 7,
    };
  }
  if (params.zone === 'hand') {
    return {
      reply: pickDifferent(bank.handTap, params.lastReply),
      mood: 'happy',
      pose: 'waving',
      expression: 'happy',
      xp: 7,
    };
  }
  return {
    reply: pickDifferent(bank.bodyTap, params.lastReply),
    mood: 'happy',
    pose: 'waving',
    expression: 'happy',
    xp: 5,
  };
}

/**
 * Generates 3 contextual quick-reply chips (just like the floating suggestion buttons
 * above the input bar in the reference AR videos). Works 100% offline.
 */
export function getQuickReplyChips(params: {
  lastReply: string;
  mood: CompanionMood;
  pose: AvatarPose;
  lastTouch?: ARTouchEvent | null;
  cameraActive: boolean;
}): string[] {
  const text = (params.lastReply || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (params.lastTouch?.zone === 'cheek' && params.lastTouch.gesture === 'pinch') {
    return ['Perdón, te doy una caricia', 'Es que eres muy tierna', 'Prometo no pellizcarte más'];
  }
  if (params.lastTouch?.zone === 'head' && params.lastTouch.gesture === 'pat') {
    return ['¿Te gusta así?', 'Siéntate y descansa', 'Cuéntame cómo te sientes'];
  }
  if (/\b(gato|perro|mascota|animal|pajaro)\b/.test(text)) {
    return ['No tengo mascotas, solo cactus', '¿Te gustan los gatos?', 'Mira alrededor conmigo'];
  }
  if (/\b(baila|baile|musica|cancion|ritmo)\b/.test(text)) {
    return ['¡Baila otro poquito!', 'Me encanta tu ritmo', 'Ahora siéntate un momento'];
  }
  if (/\b(sienta|sentada|silla|descansa|comoda)\b/.test(text) || params.pose === 'sitting') {
    return ['¿Estás cómoda ahí?', 'Ponte de pie y camina', 'Platicamos un rato'];
  }
  if (/\b(camina|paseo|acompañ|seguir)\b/.test(text) || params.pose === 'walking') {
    return ['Quédate aquí conmigo', 'Siéntate un momentito', '¡Qué bien te ves hoy!'];
  }
  if (/\b(mira|veo|lugar|parque|verde|luz|cuarto|espacio|escena|camara)\b/.test(text)) {
    return ['¿Qué es lo que más te gusta?', 'Siéntate por aquí', 'Toma una pose linda'];
  }
  if (/\b(chiste|broma|risa|reir|jaja)\b/.test(text)) {
    return ['Cuéntame otro chiste', '¡Qué ocurrencia tienes!', 'Haz un baile rápido'];
  }
  if (/\b(frase|propon|opinion|gustaria|prefieres|elegir)\b/.test(text) || text.includes('?')) {
    return ['Me parece una gran idea', 'Sorpréndeme tú', '¿Y si probamos algo nuevo?'];
  }
  if (params.mood === 'shy') {
    return ['Te ves muy linda hoy', 'Te doy otra caricia', '¿Me sonríes otra vez?'];
  }
  if (params.cameraActive) {
    return ['Mira lo que hay aquí', 'Siéntate en este lugar', 'Camina y salúdame'];
  }
  return ['Siéntate un momento', 'Salúdame con alegría', '¿Qué te gustaría hacer hoy?'];
}

export interface LocalFrameObservation {
  dominant: 'green' | 'sky' | 'warm' | 'cool' | 'dark' | 'neutral';
  brightness: number; // 0..1
  reply: string;
  mood: CompanionMood;
}

/**
 * Fast 100% offline local camera observer: analyzes lighting & dominant colors
 * directly on a tiny canvas sample so the Eye button responds genuinely to the real environment.
 */
export function analyzeCameraFrameLocally(
  source: HTMLVideoElement | HTMLImageElement | null,
  companionId: CompanionId,
): LocalFrameObservation | null {
  if (!source) return null;
  try {
    const sample = document.createElement('canvas');
    sample.width = 48;
    sample.height = 36;
    const ctx = sample.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, 48, 36);
    const { data } = ctx.getImageData(0, 0, 48, 36);

    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let greenPixels = 0;
    let skyPixels = 0;
    const total = data.length / 4;

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      rSum += r;
      gSum += g;
      bSum += b;
      if (g > r * 1.12 && g > b * 1.08 && g > 55) greenPixels++;
      if (b > r * 1.18 && b > 95 && g > 70) skyPixels++;
    }

    const rAvg = rSum / total;
    const gAvg = gSum / total;
    const bAvg = bSum / total;
    const brightness = (0.299 * rAvg + 0.587 * gAvg + 0.114 * bAvg) / 255;

    let dominant: LocalFrameObservation['dominant'] = 'neutral';
    if (brightness < 0.24) dominant = 'dark';
    else if (greenPixels / total > 0.22) dominant = 'green';
    else if (skyPixels / total > 0.22) dominant = 'sky';
    else if (rAvg - bAvg > 28) dominant = 'warm';
    else if (bAvg - rAvg > 24) dominant = 'cool';

    const byMood: Record<LocalFrameObservation['dominant'], { reply: string; mood: CompanionMood }> = {
      green: {
        reply:
          companionId === 'nori'
            ? '¡Uy, veo mucho verde por aquí! Parece un parque o patio muy bonito, ¿me puedo sentar a mirar?'
            : 'Qué lugar tan fresco y lleno de verde… se siente súper tranquilo estar aquí contigo.',
        mood: 'happy',
      },
      sky: {
        reply:
          companionId === 'haru'
            ? 'Qué cielo y luz azul tan bonitos… dan ganas de respirar hondo y caminar un rato.'
            : '¡Mira qué luz azul tan limpia hay alrededor! Qué buen momento para salir a explorar.',
        mood: 'happy',
      },
      warm: {
        reply:
          'Qué ambiente tan cálido y acogedor se ve desde aquí… me dan ganas de sentarme contigo a platicar.',
        mood: 'shy',
      },
      cool: {
        reply:
          'Mmm, noto tonos frios y una luz muy suave por aquí… se siente como un rinconcito tranquilo.',
        mood: 'curious',
      },
      dark: {
        reply:
          'Está un poco oscurito por aquí, ¿no? Qué bueno que estamos juntos, así no se siente solito.',
        mood: 'curious',
      },
      neutral: {
        reply:
          '¡Estoy mirando alrededor! Se ve un espacio bien cómodo… ¿dónde quieres que me acomode?',
        mood: 'curious',
      },
    };

    return {
      dominant,
      brightness,
      ...byMood[dominant],
    };
  } catch {
    return null;
  }
}
