import type { Adjustments } from '../types';

/**
 * Pure deterministic ETTR (Expose To The Right) Auto-Fix engine (0 AI tokens!).
 * Places p99 highlight headroom safely at 242/255 (~0.949), blends with midtone
 * p50 target, computes highlight/shadow clipping recovery, damped Gray-World WB,
 * and saturation headroom in <8ms on-device.
 */
export function computeScriptAutoFix(
  source: HTMLImageElement | HTMLCanvasElement
): Partial<Adjustments> {
  const sw = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const sh = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
  if (!sw || !sh) return {};

  const maxEdge = 160;
  const scale = Math.min(1, maxEdge / Math.max(sw, sh));
  const w = Math.max(16, Math.round(sw * scale));
  const h = Math.max(16, Math.round(sh * scale));

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  const count = w * h;
  const hist = new Uint32Array(256);
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumSat = 0;
  let hiClip = 0;
  let shClip = 0;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    sumR += r;
    sumG += g;
    sumB += b;

    const l = Math.min(255, Math.max(0, Math.round(0.299 * r + 0.587 * g + 0.114 * b)));
    hist[l]++;
    if (l >= 245) hiClip++;
    if (l <= 12) shClip++;

    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    if (mx > 0) sumSat += (mx - mn) / mx;
  }

  const percentile = (p: number) => {
    const target = count * p;
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc >= target) return i;
    }
    return 128;
  };

  const p05 = percentile(0.05);
  const p50 = percentile(0.5);
  const p95 = percentile(0.95);
  const p99 = percentile(0.99);
  const spread = p95 - p05;

  const meanR = sumR / count;
  const meanG = sumG / count;
  const meanB = sumB / count;
  const meanSat = sumSat / count;

  // ETTR headroom calculation in EV stops (keep p99 near 0.949 without clipping)
  const evEttr = Math.max(-1.5, Math.min(1.5, Math.log2(0.949 / Math.max(p99 / 255, 0.05))));
  const evMid = Math.max(-1.2, Math.min(1.2, Math.log2(0.486 / Math.max(p50 / 255, 0.05))));
  const evTarget = 0.6 * evEttr + 0.4 * evMid;
  // Map EV stops to looks.ts exposure slider (expMul = 2^(exposure / 65))
  const exposure = Math.max(-35, Math.min(35, Math.round(evTarget * 65)));

  // Contrast expands flat scenes, eases harsh high-DR scenes
  const contrast = Math.max(-18, Math.min(26, Math.round(((185 - spread) / 185) * 32)));

  // Clipping-aware highlight/shadow recovery
  const hiFrac = hiClip / count;
  const shFrac = shClip / count;
  const highlights = hiFrac > 0.025 ? -Math.min(42, Math.round(hiFrac * 260 + 10)) : -8;
  const shadows = shFrac > 0.04 ? Math.min(40, Math.round(shFrac * 190 + 12)) : 12;

  // Damped Gray-World white balance (keeps golden hours & lantern scenes warm)
  const wbDiff = meanB - meanR;
  const warmth = Math.max(-22, Math.min(22, Math.round(wbDiff * 0.22)));
  const tint = Math.max(-14, Math.min(14, Math.round(((meanR + meanB) / 2 - meanG) * 0.14)));

  const vibrance = meanSat < 0.28 ? Math.min(24, Math.round((0.32 - meanSat) * 80)) : 6;
  const clarity = spread < 155 ? 12 : 6;

  return {
    exposure,
    contrast,
    highlights,
    shadows,
    clarity,
    warmth,
    tint,
    vibrance,
  };
}
