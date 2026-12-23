export interface HandRegionBox {
  zone: 'head' | 'cheek';
  /** Normalized viewport coordinates 0..1 */
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

export interface HandDetectionHit {
  zone: 'head' | 'cheek';
  side: 'left' | 'right';
  intensity: number; // 0..1
}

/**
 * Lightweight 100% offline real-time hand-presence detector over the live camera feed.
 * Uses a tiny 96x72 sample canvas combining frame-to-frame motion delta with a
 * YCbCr skin-tone heuristic inside the avatar's projected head and cheek regions.
 * Zero external WASM/CDN dependencies (safe inside offline Android APKs).
 */
export class LocalHandPresenceTracker {
  private readonly w = 48;
  private readonly h = 36;
  private readonly total = 48 * 36;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private bufA: Float32Array;
  private bufB: Float32Array;
  private hasPrev = false;
  private headHold = 0;
  private cheekHold = 0;
  private lastTriggerAt = 0;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.w;
    this.canvas.height = this.h;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.bufA = new Float32Array(this.total);
    this.bufB = new Float32Array(this.total);
  }

  public reset(): void {
    this.hasPrev = false;
    this.headHold = 0;
    this.cheekHold = 0;
  }

  public inspect(
    video: HTMLVideoElement | null,
    regions: HandRegionBox[],
    nowMs: number,
  ): HandDetectionHit | null {
    if (!video || !this.ctx || video.readyState < 2 || video.videoWidth < 16 || video.videoHeight < 16) {
      return null;
    }

    const { w, h, ctx, total } = this;
    try {
      ctx.drawImage(video, 0, 0, w, h);
    } catch {
      return null;
    }

    const img = ctx.getImageData(0, 0, w, h).data;
    const curLuma = this.bufA;
    for (let i = 0; i < total; i++) {
      const p = i * 4;
      curLuma[i] = 0.299 * img[p] + 0.587 * img[p + 1] + 0.114 * img[p + 2];
    }

    if (!this.hasPrev) {
      const tmp = this.bufA;
      this.bufA = this.bufB;
      this.bufB = tmp;
      this.hasPrev = true;
      return null;
    }
    const prevLuma = this.bufB;

    // Measure global camera shake so panning the phone doesn't trigger false hand touches
    let globalDiffSum = 0;
    for (let i = 0; i < total; i += 4) {
      globalDiffSum += Math.abs(curLuma[i] - prevLuma[i]);
    }
    const globalDiff = globalDiffSum / (total / 4);
    if (globalDiff > 15) {
      // Camera is actively orbiting/moving -> swap buffers and pause detection briefly
      const tmp = this.bufA;
      this.bufA = this.bufB;
      this.bufB = tmp;
      this.headHold *= 0.25;
      this.cheekHold *= 0.25;
      return null;
    }

    // Evaluate each projected head/cheek region
    let bestHit: HandDetectionHit | null = null;
    let bestScore = 0;

    for (const box of regions) {
      const minX = Math.max(0, Math.floor((box.cx - box.rx) * w));
      const maxX = Math.min(w - 1, Math.ceil((box.cx + box.rx) * w));
      const minY = Math.max(0, Math.floor((box.cy - box.ry) * h));
      const maxY = Math.min(h - 1, Math.ceil((box.cy + box.ry) * h));
      if (maxX <= minX || maxY <= minY) continue;

      let samples = 0;
      let motionSkinHits = 0;
      let skinHits = 0;
      let leftHits = 0;
      let rightHits = 0;
      const midX = (minX + maxX) * 0.5;

      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const idx = y * w + x;
          const p = idx * 4;
          const r = img[p];
          const g = img[p + 1];
          const b = img[p + 2];
          const diff = Math.abs(curLuma[idx] - prevLuma[idx]);
          // Fast YCbCr skin-tone check across diverse lighting/skin tones
          const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
          const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
          const isSkin = cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173 && curLuma[idx] > 48;
          const isMoving = diff > Math.max(14, globalDiff * 2.4);

          samples++;
          if (isSkin) skinHits++;
          if (isMoving && isSkin) {
            motionSkinHits++;
            if (x < midX) leftHits++;
            else rightHits++;
          }
        }
      }

      if (samples < 8) continue;
      const skinRatio = skinHits / samples;
      const activeHandRatio = motionSkinHits / samples;
      // Require BOTH actual skin-tone pixels AND moving hand overlap so fabric/noise never self-triggers
      const detectedNow = skinRatio >= 0.11 && activeHandRatio >= 0.08;
      const score = activeHandRatio * 2.0 + (detectedNow ? skinRatio * 0.8 : 0);

      if (box.zone === 'head') {
        this.headHold = detectedNow ? Math.min(1, this.headHold + 0.52) : Math.max(0, this.headHold - 0.4);
      } else {
        this.cheekHold = detectedNow ? Math.min(1, this.cheekHold + 0.52) : Math.max(0, this.cheekHold - 0.4);
      }

      const hold = box.zone === 'head' ? this.headHold : this.cheekHold;
      // Requires at least 2 consecutive detections before firing
      if (hold >= 0.92 && score > bestScore) {
        bestScore = score;
        bestHit = {
          zone: box.zone,
          side: leftHits >= rightHits ? 'left' : 'right',
          intensity: Math.min(1, score),
        };
      }
    }

    const tmp = this.bufA;
    this.bufA = this.bufB;
    this.bufB = tmp;

    if (bestHit && nowMs - this.lastTriggerAt > 2000) {
      this.lastTriggerAt = nowMs;
      this.headHold = 0;
      this.cheekHold = 0;
      return bestHit;
    }
    return null;
  }
}
