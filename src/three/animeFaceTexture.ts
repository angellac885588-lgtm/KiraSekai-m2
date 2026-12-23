import * as THREE from 'three';
import type { CompanionId, CompanionMood } from '../lib/types';

export type MouthShape = 'closed' | 'smile' | 'talkA' | 'talkO' | 'pout' | 'tease';

export interface FaceStyle {
  skinBase: string;
  skinShadow: string;
  irisTop: string;
  irisMid: string;
  irisBottom: string;
  pupilColor: string;
  lashColor: string;
  browColor: string;
  blushColor: string;
}

export const FACE_STYLES: Record<CompanionId, FaceStyle> = {
  aoi: {
    skinBase: '#FFEBE2',
    skinShadow: '#F6CFC2',
    irisTop: '#5E3818',
    irisMid: '#C9852E',
    irisBottom: '#FFE082',
    pupilColor: '#2B170A',
    lashColor: '#2B2330',
    browColor: '#4E4652',
    blushColor: 'rgba(232, 122, 144, 0.55)',
  },
  haru: {
    skinBase: '#FDECE8',
    skinShadow: '#EFCFD0',
    irisTop: '#312E59',
    irisMid: '#7D74B8',
    irisBottom: '#D6CEFF',
    pupilColor: '#1E1A38',
    lashColor: '#242236',
    browColor: '#3B3754',
    blushColor: 'rgba(218, 130, 165, 0.45)',
  },
  nori: {
    skinBase: '#FFE7D8',
    skinShadow: '#F2C5AE',
    irisTop: '#4A3114',
    irisMid: '#B88424',
    irisBottom: '#FFE67A',
    pupilColor: '#291808',
    lashColor: '#342218',
    browColor: '#5B3926',
    blushColor: 'rgba(238, 136, 114, 0.52)',
  },
};

export interface FaceDrawState {
  blink: number; // 0 = open, 1 = closed
  mood: CompanionMood;
  mouth: MouthShape;
  lookX: number; // -1..1
  lookY: number; // -1..1
}

export interface AnimeFaceController {
  texture: THREE.CanvasTexture;
  update: (state: FaceDrawState) => void;
  setCompanion: (id: CompanionId) => void;
  dispose: () => void;
}

export function createAnimeFaceController(initialId: CompanionId): AnimeFaceController {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  let currentId: CompanionId = initialId;
  let lastKey = '';

  const drawEye = (
    cx: number,
    cy: number,
    isLeft: boolean,
    style: FaceStyle,
    state: FaceDrawState,
  ) => {
    const eyeW = 68;
    const eyeH = 74;
    const happyClosed = state.mood === 'happy' && state.blink > 0.3;

    ctx.save();
    ctx.translate(cx, cy);

    if (happyClosed || (state.mood === 'happy' && state.mouth === 'smile' && state.blink > 0.15)) {
      // Cute ^_^ smiling eye arc
      ctx.strokeStyle = style.lashColor;
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-eyeW * 0.65, 10);
      ctx.quadraticCurveTo(0, -34, eyeW * 0.65, 10);
      ctx.stroke();
      ctx.restore();
      return;
    }

    const openness = Math.max(0.08, 1 - state.blink);

    if (openness < 0.22) {
      // Closed blink lash curve
      ctx.strokeStyle = style.lashColor;
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-eyeW * 0.62, 6);
      ctx.quadraticCurveTo(0, 18, eyeW * 0.62, 4);
      ctx.stroke();
      ctx.restore();
      return;
    }

    // Sclera mask
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, 0, eyeW * 0.62, eyeH * 0.56 * openness, 0, 0, Math.PI * 2);
    ctx.clip();

    // Soft white sclera
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-eyeW, -eyeH, eyeW * 2, eyeH * 2);

    // Subtle top eyelid shadow
    const scleraGrad = ctx.createLinearGradient(0, -eyeH * 0.55, 0, eyeH * 0.5);
    scleraGrad.addColorStop(0, 'rgba(130, 110, 130, 0.28)');
    scleraGrad.addColorStop(0.38, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = scleraGrad;
    ctx.fillRect(-eyeW, -eyeH, eyeW * 2, eyeH * 2);

    // Iris position tracking
    const ox = state.lookX * 10;
    const oy = state.lookY * 8;
    const irisR = 36;

    const irisGrad = ctx.createLinearGradient(ox, oy - irisR, ox, oy + irisR);
    irisGrad.addColorStop(0, style.irisTop);
    irisGrad.addColorStop(0.55, style.irisMid);
    irisGrad.addColorStop(1, style.irisBottom);

    ctx.fillStyle = irisGrad;
    ctx.beginPath();
    ctx.ellipse(ox, oy + 4, irisR * 0.88, irisR * 1.06, 0, 0, Math.PI * 2);
    ctx.fill();

    // Iris lower glow crescent
    ctx.fillStyle = 'rgba(255, 250, 210, 0.48)';
    ctx.beginPath();
    ctx.ellipse(ox, oy + 22, irisR * 0.54, irisR * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();

    // Pupil
    ctx.fillStyle = style.pupilColor;
    ctx.beginPath();
    ctx.ellipse(ox, oy + 2, 13, 18, 0, 0, Math.PI * 2);
    ctx.fill();

    // Upper rim darkening inside iris
    ctx.strokeStyle = style.irisTop;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(ox, oy + 4, irisR * 0.86, irisR * 1.04, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Crisp dual anime specular highlights
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.ellipse(ox - 13, oy - 13, 10, 12, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ox + 13, oy + 11, 5.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // Thick expressive upper eyelash
    ctx.strokeStyle = style.lashColor;
    ctx.lineWidth = 10.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    const tilt = isLeft ? -1 : 1;
    ctx.moveTo(-eyeW * 0.64, -eyeH * 0.06 * openness + (state.mood === 'teasing' ? 6 : 0));
    ctx.quadraticCurveTo(
      0,
      -eyeH * 0.68 * openness + (state.mood === 'teasing' ? 4 : 0),
      eyeW * 0.66,
      -eyeH * 0.06 * openness,
    );
    ctx.stroke();

    // Subtle outer lash flick
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(tilt * eyeW * 0.56, -eyeH * 0.14 * openness);
    ctx.lineTo(tilt * eyeW * 0.72, -eyeH * 0.28 * openness);
    ctx.stroke();

    // Delicate lower lash mark
    ctx.strokeStyle = 'rgba(70, 50, 60, 0.35)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-eyeW * 0.28, eyeH * 0.56 * openness);
    ctx.quadraticCurveTo(0, eyeH * 0.62 * openness, eyeW * 0.28, eyeH * 0.56 * openness);
    ctx.stroke();

    ctx.restore();
  };

  const drawBrow = (cx: number, cy: number, isLeft: boolean, style: FaceStyle, mood: CompanionMood) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = style.browColor;
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    const dir = isLeft ? 1 : -1;

    let innerY = 0;
    let outerY = 0;
    let curveY = -10;

    if (mood === 'shy' || mood === 'thoughtful') {
      innerY = -8;
      outerY = 4;
      curveY = -4;
    } else if (mood === 'curious') {
      innerY = -6;
      outerY = -10;
      curveY = -16;
    } else if (mood === 'teasing') {
      innerY = 6;
      outerY = -4;
      curveY = -6;
    }

    ctx.beginPath();
    ctx.moveTo(-dir * 32, outerY);
    ctx.quadraticCurveTo(0, curveY, dir * 28, innerY);
    ctx.stroke();
    ctx.restore();
  };

  const drawMouth = (cx: number, cy: number, shape: MouthShape, mood: CompanionMood) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = '#9C5C5E';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (shape === 'talkA') {
      ctx.fillStyle = '#C65E6E';
      ctx.beginPath();
      ctx.ellipse(0, 6, 20, 17, 0, 0, Math.PI * 2);
      ctx.fill();
      // Tongue highlight
      ctx.fillStyle = '#F295A3';
      ctx.beginPath();
      ctx.ellipse(0, 14, 12, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (shape === 'talkO') {
      ctx.fillStyle = '#C65E6E';
      ctx.beginPath();
      ctx.ellipse(0, 5, 12, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (shape === 'smile' || mood === 'happy') {
      ctx.beginPath();
      ctx.moveTo(-22, -2);
      ctx.quadraticCurveTo(0, 17, 22, -2);
      ctx.stroke();
    } else if (shape === 'pout' || mood === 'thoughtful') {
      ctx.beginPath();
      ctx.moveTo(-13, 4);
      ctx.quadraticCurveTo(0, -3, 13, 4);
      ctx.stroke();
    } else if (shape === 'tease' || mood === 'teasing') {
      // Cute cat-like smirk
      ctx.beginPath();
      ctx.moveTo(-20, 3);
      ctx.quadraticCurveTo(-8, 12, 0, 2);
      ctx.quadraticCurveTo(10, 14, 22, -2);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(-15, 1);
      ctx.quadraticCurveTo(0, 9, 15, 1);
      ctx.stroke();
    }
    ctx.restore();
  };

  const render = (state: FaceDrawState) => {
    const key = `${currentId}_${Math.round(state.blink * 10)}_${state.mood}_${state.mouth}_${Math.round(state.lookX * 5)}_${Math.round(state.lookY * 5)}`;
    if (key === lastKey) return;
    lastKey = key;

    const style = FACE_STYLES[currentId];

    // Base warm anime skin
    ctx.fillStyle = style.skinBase;
    ctx.fillRect(0, 0, size, size);

    // Subtle soft radial skin warmth on forehead & cheeks
    const faceGrad = ctx.createRadialGradient(256, 280, 40, 256, 256, 260);
    faceGrad.addColorStop(0, 'rgba(255, 255, 255, 0.25)');
    faceGrad.addColorStop(0.75, 'rgba(246, 207, 194, 0)');
    faceGrad.addColorStop(1, style.skinShadow);
    ctx.fillStyle = faceGrad;
    ctx.fillRect(0, 0, size, size);

    // Blush intensity depends on mood
    const blushAlpha =
      state.mood === 'shy' ? 1.0 : state.mood === 'happy' || state.mood === 'teasing' ? 0.72 : 0.42;
    ctx.save();
    ctx.globalAlpha = blushAlpha;
    for (const bx of [146, 366]) {
      const bg = ctx.createRadialGradient(bx, 316, 4, bx, 316, 46);
      bg.addColorStop(0, style.blushColor);
      bg.addColorStop(1, 'rgba(232, 122, 144, 0)');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.ellipse(bx, 316, 48, 28, 0, 0, Math.PI * 2);
      ctx.fill();

      // Tiny diagonal anime blush strokes on shy/happy
      if (state.mood === 'shy' || state.mood === 'happy') {
        ctx.strokeStyle = 'rgba(225, 95, 120, 0.45)';
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        for (const dx of [-12, 0, 12]) {
          ctx.beginPath();
          ctx.moveTo(bx + dx - 3, 322);
          ctx.lineTo(bx + dx + 3, 310);
          ctx.stroke();
        }
      }
    }
    ctx.restore();

    // Eyes & eyebrows
    drawBrow(170, 200, true, style, state.mood);
    drawBrow(342, 200, false, style, state.mood);
    drawEye(170, 260, true, style, state);
    drawEye(342, 260, false, style, state);

    // Cute tiny anime nose dot/shadow
    ctx.fillStyle = 'rgba(182, 126, 114, 0.55)';
    ctx.beginPath();
    ctx.ellipse(256, 324, 4, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Expressive mouth
    drawMouth(256, 366, state.mouth, state.mood);

    texture.needsUpdate = true;
  };

  render({ blink: 0, mood: 'neutral', mouth: 'smile', lookX: 0, lookY: 0 });

  return {
    texture,
    update: render,
    setCompanion: (id: CompanionId) => {
      currentId = id;
      lastKey = '';
      render({ blink: 0, mood: 'neutral', mouth: 'smile', lookX: 0, lookY: 0 });
    },
    dispose: () => {
      texture.dispose();
    },
  };
}
