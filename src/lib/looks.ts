import type {
  Adjustments,
  BorderStyle,
  EditState,
  FilmLookId,
  HSLBandId,
  LightLeakStyle,
  NormalizedRect,
  PhotoSpecs,
} from '../types';
import { computeStraighten } from './straighten';
import { processFilmicBuffer } from './renderCore';
import { processFilmicAsync } from './renderClient';

export interface FilmLookPreset {
  id: FilmLookId;
  name: string;
  tag: string;
  swatch: string;
  defaults: Partial<Adjustments>;
  colorGrade: {
    r: number;
    g: number;
    b: number;
    shadowTone: [number, number, number];
    highlightTone: [number, number, number];
    bw?: boolean;
  };
}

export const FILM_LOOKS: FilmLookPreset[] = [
  {
    id: 'natural',
    name: 'Natural',
    tag: 'STD',
    swatch: 'linear-gradient(135deg, #d8d5cf 0%, #6d6a63 100%)',
    defaults: {},
    colorGrade: { r: 1, g: 1, b: 1, shadowTone: [0, 0, 0], highlightTone: [0, 0, 0] },
  },
  {
    id: 'portra',
    name: 'Portra 400',
    tag: 'P400',
    swatch: 'linear-gradient(135deg, #f3cfa3 0%, #c88764 55%, #5b6d6b 100%)',
    defaults: { contrast: 8, warmth: 14, saturation: -8, fade: 14, grain: 18, highlights: -14, shadows: 18 },
    colorGrade: { r: 1.04, g: 1.01, b: 0.94, shadowTone: [6, 10, 14], highlightTone: [18, 10, -4] },
  },
  {
    id: 'gold',
    name: 'Gold 200',
    tag: 'G200',
    swatch: 'linear-gradient(135deg, #ffd27d 0%, #d47c2f 55%, #3d2e1e 100%)',
    defaults: { contrast: 14, warmth: 26, saturation: 12, fade: 8, grain: 22, halation: 12 },
    colorGrade: { r: 1.09, g: 1.01, b: 0.87, shadowTone: [10, 4, -8], highlightTone: [24, 14, -12] },
  },
  {
    id: 'cinestill',
    name: 'CineStill',
    tag: '800T',
    swatch: 'linear-gradient(135deg, #3c7ea6 0%, #1c3144 45%, #d94e3b 100%)',
    defaults: { contrast: 18, warmth: -18, tint: 8, saturation: 8, grain: 26, halation: 42, vignette: 20 },
    colorGrade: { r: 0.97, g: 1.0, b: 1.08, shadowTone: [-12, 6, 20], highlightTone: [22, -4, -6] },
  },
  {
    id: 'trix',
    name: 'Tri-X 400',
    tag: 'B&W',
    swatch: 'linear-gradient(135deg, #f2f2f2 0%, #5d5d5d 55%, #111111 100%)',
    defaults: { contrast: 28, clarity: 18, grain: 38, vignette: 18, fade: 8 },
    colorGrade: { r: 1, g: 1, b: 1, shadowTone: [0, 0, 0], highlightTone: [4, 4, 2], bw: true },
  },
  {
    id: 'velvia',
    name: 'Velvia 50',
    tag: 'V50',
    swatch: 'linear-gradient(135deg, #4db380 0%, #245f8f 50%, #cc5449 100%)',
    defaults: { contrast: 22, saturation: 24, vibrance: 18, highlights: -8, shadows: -6, grain: 10, vignette: 14 },
    colorGrade: { r: 1.04, g: 1.02, b: 1.05, shadowTone: [-4, 2, 10], highlightTone: [10, 6, 0] },
  },
  {
    id: 'matte',
    name: 'Mellow Matte',
    tag: 'MTT',
    swatch: 'linear-gradient(135deg, #e5d8c8 0%, #9b8c7c 50%, #4e504c 100%)',
    defaults: { contrast: -10, warmth: 10, saturation: -18, fade: 34, highlights: -22, shadows: 24, softness: 12 },
    colorGrade: { r: 1.02, g: 1.01, b: 0.96, shadowTone: [12, 10, 8], highlightTone: [10, 6, 0] },
  },
  {
    id: 'noir',
    name: 'Noir Press',
    tag: 'NOIR',
    swatch: 'linear-gradient(135deg, #c9c9c9 0%, #2e2e2e 50%, #050505 100%)',
    defaults: { contrast: 42, clarity: 24, exposure: -8, highlights: 12, shadows: -28, grain: 32, vignette: 35 },
    colorGrade: { r: 1, g: 1, b: 1, shadowTone: [-4, -4, 0], highlightTone: [6, 6, 4], bw: true },
  },
];

export const BORDER_STYLES: { id: BorderStyle; label: string; desc: string }[] = [
  { id: 'plain', label: 'Plain', desc: 'Edge to edge' },
  { id: 'white', label: 'White', desc: 'Gallery mat' },
  { id: 'paper', label: 'Paper', desc: 'Warm cotton' },
  { id: 'black', label: 'Black', desc: 'Darkroom' },
  { id: 'negative', label: 'Negative', desc: '35mm strip' },
  { id: 'specs', label: 'Specs', desc: 'EXIF card' },
];

export const HSL_BANDS: { id: HSLBandId; label: string; color: string; centerHue: number }[] = [
  { id: 'red', label: 'Red', color: '#e5484d', centerHue: 0 },
  { id: 'orange', label: 'Orange', color: '#f08c28', centerHue: 30 },
  { id: 'yellow', label: 'Yellow', color: '#f2cb30', centerHue: 60 },
  { id: 'green', label: 'Green', color: '#46b368', centerHue: 120 },
  { id: 'aqua', label: 'Aqua', color: '#3cb3c9', centerHue: 180 },
  { id: 'blue', label: 'Blue', color: '#3b82f6', centerHue: 230 },
  { id: 'purple', label: 'Purple', color: '#8b5cf6', centerHue: 275 },
  { id: 'magenta', label: 'Magenta', color: '#d9468f', centerHue: 320 },
];

export const LIGHT_LEAK_STYLES: { id: LightLeakStyle; label: string; swatch: string }[] = [
  { id: 'amber', label: 'Amber', swatch: 'linear-gradient(120deg, #ff7a18 0%, #ffd479 60%, transparent 100%)' },
  { id: 'rose', label: 'Rose', swatch: 'linear-gradient(120deg, #e11d48 0%, #fb7185 55%, transparent 100%)' },
  { id: 'cinema', label: 'Cinema', swatch: 'linear-gradient(120deg, #ef4444 0%, #0ea5e9 70%, transparent 100%)' },
  { id: 'prism', label: 'Prism', swatch: 'linear-gradient(120deg, #f59e0b 0%, #ec4899 45%, #38bdf8 85%, transparent 100%)' },
];

export function getLookPreset(id: FilmLookId): FilmLookPreset {
  return FILM_LOOKS.find((l) => l.id === id) ?? FILM_LOOKS[0];
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

export function resolveAdjustments(edit: EditState): Adjustments {
  const preset = getLookPreset(edit.look);
  const k = edit.lookIntensity / 100;
  const d = preset.defaults;
  const a = edit.adjustments;
  return {
    exposure: (d.exposure ?? 0) * k + a.exposure,
    contrast: (d.contrast ?? 0) * k + a.contrast,
    highlights: (d.highlights ?? 0) * k + a.highlights,
    shadows: (d.shadows ?? 0) * k + a.shadows,
    clarity: (d.clarity ?? 0) * k + a.clarity,
    warmth: (d.warmth ?? 0) * k + a.warmth,
    tint: (d.tint ?? 0) * k + a.tint,
    saturation: (d.saturation ?? 0) * k + a.saturation,
    vibrance: (d.vibrance ?? 0) * k + a.vibrance,
    fade: Math.min(100, (d.fade ?? 0) * k + a.fade),
    grain: Math.min(100, (d.grain ?? 0) * k + a.grain),
    halation: Math.min(100, (d.halation ?? 0) * k + a.halation),
    lightLeak: Math.min(100, (d.lightLeak ?? 0) * k + a.lightLeak),
    vignette: Math.min(100, (d.vignette ?? 0) * k + a.vignette),
    softness: Math.min(100, (d.softness ?? 0) * k + a.softness),
  };
}

function grainNoise(idx: number, seed: number): number {
  let x = (idx * 374761393 + seed * 668265263) | 0;
  x = (x ^ (x >> 13)) * 1274126177;
  x = x ^ (x >> 16);
  return ((x & 0xff) / 255) - 0.5;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return [h * 360, s, l];
}

function hue2rgb(p: number, q: number, t: number): number {
  let tt = t;
  if (tt < 0) tt += 1;
  if (tt > 1) tt -= 1;
  if (tt < 1 / 6) return p + (q - p) * 6 * tt;
  if (tt < 1 / 2) return q;
  if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
  return p;
}

function hslToRgb(hDeg: number, s: number, l: number): [number, number, number] {
  const h = (((hDeg % 360) + 360) % 360) / 360;
  if (s === 0) {
    const v = l * 255;
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    hue2rgb(p, q, h + 1 / 3) * 255,
    hue2rgb(p, q, h) * 255,
    hue2rgb(p, q, h - 1 / 3) * 255,
  ];
}

function hasActiveHsl(edit: EditState): boolean {
  if (!edit.hsl) return false;
  for (const band of HSL_BANDS) {
    const v = edit.hsl[band.id];
    if (v && (v.hue !== 0 || v.sat !== 0 || v.lum !== 0)) return true;
  }
  return false;
}

function applyLightLeak(ctx: CanvasRenderingContext2D, w: number, h: number, style: LightLeakStyle, strength: number) {
  const alpha = (strength / 100) * 0.68;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = alpha;

  if (style === 'amber') {
    const g1 = ctx.createRadialGradient(w * 0.04, h * 0.35, 0, w * 0.04, h * 0.35, Math.max(w, h) * 0.62);
    g1.addColorStop(0, 'rgba(255, 196, 102, 0.92)');
    g1.addColorStop(0.35, 'rgba(255, 102, 32, 0.55)');
    g1.addColorStop(1, 'rgba(255, 60, 0, 0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, w, h);

    const g2 = ctx.createLinearGradient(w * 0.85, 0, w, h * 0.7);
    g2.addColorStop(0, 'rgba(255, 140, 48, 0.42)');
    g2.addColorStop(1, 'rgba(255, 140, 48, 0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, w, h);
  } else if (style === 'rose') {
    const g1 = ctx.createRadialGradient(w * 0.92, h * 0.22, 0, w * 0.92, h * 0.22, Math.max(w, h) * 0.66);
    g1.addColorStop(0, 'rgba(255, 160, 180, 0.88)');
    g1.addColorStop(0.4, 'rgba(225, 45, 92, 0.52)');
    g1.addColorStop(1, 'rgba(225, 45, 92, 0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, w, h);
  } else if (style === 'cinema') {
    const g1 = ctx.createRadialGradient(w * 0.02, h * 0.8, 0, w * 0.02, h * 0.8, Math.max(w, h) * 0.55);
    g1.addColorStop(0, 'rgba(255, 78, 52, 0.88)');
    g1.addColorStop(0.5, 'rgba(210, 40, 40, 0.3)');
    g1.addColorStop(1, 'rgba(210, 40, 40, 0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, w, h);

    const g2 = ctx.createRadialGradient(w * 0.98, h * 0.15, 0, w * 0.98, h * 0.15, Math.max(w, h) * 0.52);
    g2.addColorStop(0, 'rgba(60, 185, 255, 0.7)');
    g2.addColorStop(1, 'rgba(60, 185, 255, 0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, w, h);
  } else {
    // prism
    const g = ctx.createLinearGradient(0, 0, w * 0.65, h);
    g.addColorStop(0, 'rgba(255, 180, 50, 0.72)');
    g.addColorStop(0.28, 'rgba(244, 63, 142, 0.5)');
    g.addColorStop(0.58, 'rgba(56, 189, 248, 0.36)');
    g.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  ctx.restore();
}

export function renderEditedPhoto(
  source: HTMLImageElement | HTMLCanvasElement,
  edit: EditState,
  specs: PhotoSpecs,
  options: {
    maxEdge?: number;
    bypassEdits?: boolean;
    includeBorder?: boolean;
    cropOverride?: NormalizedRect;
  } = {}
): HTMLCanvasElement {
  const maxEdge = options.maxEdge ?? 1600;
  const includeBorder = options.includeBorder ?? true;
  const bypass = options.bypassEdits ?? false;

  const srcW = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const srcH = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;

  const crop = options.cropOverride ?? edit.crop;
  const cx = Math.max(0, Math.min(srcW - 1, Math.round(crop.x * srcW)));
  const cy = Math.max(0, Math.min(srcH - 1, Math.round(crop.y * srcH)));
  const cw = Math.max(16, Math.min(srcW - cx, Math.round(crop.w * srcW)));
  const ch = Math.max(16, Math.min(srcH - cy, Math.round(crop.h * srcH)));

  const scale = Math.min(1, maxEdge / Math.max(cw, ch));
  const imgW = Math.max(16, Math.round(cw * scale));
  const imgH = Math.max(16, Math.round(ch * scale));

  const inner = document.createElement('canvas');
  inner.width = imgW;
  inner.height = imgH;
  const ictx = inner.getContext('2d', { willReadFrequently: true })!;
  ictx.imageSmoothingEnabled = true;
  ictx.imageSmoothingQuality = 'high';

  // Horizon straighten: rotate the crop about its centre and zoom in just enough
  // that the rotated crop still fills the output (so no blank corners ever show).
  // "Show original" (bypass) skips it along with every other edit.
  const st = computeStraighten(cw, ch, imgW, imgH, bypass ? 0 : edit.straighten ?? 0);
  if (st.active) {
    ictx.save();
    ictx.translate(imgW / 2, imgH / 2);
    ictx.rotate(st.rad);
    ictx.scale(st.scaleX, st.scaleY);
    ictx.translate(-(cx + cw / 2), -(cy + ch / 2));
    ictx.drawImage(source, 0, 0, srcW, srcH, 0, 0, srcW, srcH);
    ictx.restore();
  } else {
    ictx.drawImage(source, cx, cy, cw, ch, 0, 0, imgW, imgH);
  }

  if (!bypass) {
    const preset = getLookPreset(edit.look);
    const k = edit.lookIntensity / 100;
    const adj = resolveAdjustments(edit);
    const useHsl = hasActiveHsl(edit);

    if (adj.softness > 2) {
      const blurCanvas = document.createElement('canvas');
      blurCanvas.width = imgW;
      blurCanvas.height = imgH;
      const bctx = blurCanvas.getContext('2d')!;
      bctx.filter = `blur(${(adj.softness / 100) * Math.max(2, imgW * 0.008)}px)`;
      bctx.drawImage(inner, 0, 0);
      ictx.save();
      ictx.globalAlpha = (adj.softness / 100) * 0.4;
      ictx.globalCompositeOperation = 'screen';
      ictx.drawImage(blurCanvas, 0, 0);
      ictx.restore();
    }

    const engine = edit.develop?.engine ?? 'filmic';
    if (engine === 'filmic') {
      const imageData = ictx.getImageData(0, 0, imgW, imgH);
      processFilmicBuffer(imageData.data, imgW, imgH, edit, adj, preset.colorGrade, k);
      ictx.putImageData(imageData, 0, 0);
    } else {
    const imageData = ictx.getImageData(0, 0, imgW, imgH);
    const data = imageData.data;

    const expMul = Math.pow(2, adj.exposure / 65);
    const contrastFactor = ((adj.contrast + adj.clarity * 0.35) / 100) * 0.75 + 1;
    const satMul = Math.max(0, 1 + adj.saturation / 85);
    const vibAmt = adj.vibrance / 100;
    const warmthShift = adj.warmth * 0.55;
    const tintShift = adj.tint * 0.45;
    const fadeAmt = adj.fade / 100;
    const hiShift = adj.highlights / 100;
    const shShift = adj.shadows / 100;
    const grainAmt = (adj.grain / 100) * 34;

    const cg = preset.colorGrade;
    const rMul = 1 + (cg.r - 1) * k;
    const gMul = 1 + (cg.g - 1) * k;
    const bMul = 1 + (cg.b - 1) * k;
    const bwMix = cg.bw ? k : 0;

    for (let i = 0; i < data.length; i += 4) {
      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];

      r *= expMul;
      g *= expMul;
      b *= expMul;

      // Soft-shoulder tanh highlight rolloff knee (preserves specular & sky texture during ETTR pushes)
      const knee = 0.80;
      const rolloff = (v: number) => {
        const x = v / 255;
        if (x <= knee) return v;
        return (knee + (1 - knee) * Math.tanh((x - knee) / (1 - knee))) * 255;
      };
      if (r > knee * 255) r = rolloff(r);
      if (g > knee * 255) g = rolloff(g);
      if (b > knee * 255) b = rolloff(b);

      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

      if (shShift !== 0) {
        const shMask = Math.pow(Math.max(0, 1 - lum), 1.8);
        const delta = shShift * 56 * shMask;
        r += delta;
        g += delta;
        b += delta;
      }
      if (hiShift !== 0) {
        const hiMask = Math.pow(Math.max(0, lum), 1.8);
        const delta = hiShift * 56 * hiMask;
        r += delta;
        g += delta;
        b += delta;
      }

      r *= rMul;
      g *= gMul;
      b *= bMul;

      const sW = Math.max(0, 1 - lum * 1.45) * k;
      const hW = Math.max(0, (lum - 0.35) / 0.65) * k;
      r += cg.shadowTone[0] * sW + cg.highlightTone[0] * hW;
      g += cg.shadowTone[1] * sW + cg.highlightTone[1] * hW;
      b += cg.shadowTone[2] * sW + cg.highlightTone[2] * hW;

      r += warmthShift;
      b -= warmthShift * 0.9;
      g += tintShift * 0.7;
      r -= tintShift * 0.25;
      b -= tintShift * 0.25;

      // Midtone clarity punch
      if (adj.clarity !== 0) {
        const midMask = 1 - Math.abs(lum - 0.5) * 1.8;
        if (midMask > 0) {
          const punch = (adj.clarity / 100) * 18 * midMask;
          const sign = lum >= 0.5 ? 1 : -1;
          r += punch * sign;
          g += punch * sign;
          b += punch * sign;
        }
      }

      r = (r - 128) * contrastFactor + 128;
      g = (g - 128) * contrastFactor + 128;
      b = (b - 128) * contrastFactor + 128;

      // 8-band HSL Color Mixer
      if (useHsl) {
        let [hue, sat, lightness] = rgbToHsl(clamp255(r), clamp255(g), clamp255(b));
        if (sat > 0.03) {
          let hShift = 0;
          let sShift = 0;
          let lShift = 0;
          for (const band of HSL_BANDS) {
            const adjBand = edit.hsl[band.id];
            if (!adjBand || (adjBand.hue === 0 && adjBand.sat === 0 && adjBand.lum === 0)) continue;
            let dist = Math.abs(hue - band.centerHue);
            if (dist > 180) dist = 360 - dist;
            if (dist < 44) {
              const weight = Math.cos((dist / 44) * (Math.PI / 2));
              hShift += (adjBand.hue / 100) * 28 * weight;
              sShift += (adjBand.sat / 100) * 0.55 * weight;
              lShift += (adjBand.lum / 100) * 0.22 * weight;
            }
          }
          hue += hShift;
          sat = Math.max(0, Math.min(1, sat * (1 + sShift)));
          lightness = Math.max(0, Math.min(1, lightness + lShift * (1 - Math.abs(lightness - 0.5) * 0.8)));
          [r, g, b] = hslToRgb(hue, sat, lightness);
        }
      }

      // Vibrance (boost muted colors gently more than saturated ones)
      const l2 = 0.299 * r + 0.587 * g + 0.114 * b;
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      const curSat = mx > 1 ? (mx - mn) / mx : 0;
      const vibFactor = vibAmt !== 0 ? 1 + vibAmt * (1 - curSat * 0.72) : 1;
      const totalSatMul = Math.max(0, satMul * vibFactor);
      r = l2 + (r - l2) * totalSatMul;
      g = l2 + (g - l2) * totalSatMul;
      b = l2 + (b - l2) * totalSatMul;

      if (bwMix > 0) {
        const mono = 0.33 * r + 0.52 * g + 0.15 * b;
        r = r * (1 - bwMix) + mono * bwMix;
        g = g * (1 - bwMix) + mono * bwMix;
        b = b * (1 - bwMix) + mono * bwMix;
      }

      if (fadeAmt > 0) {
        const lift = fadeAmt * 28;
        const compress = 1 - fadeAmt * 0.12;
        r = r * compress + lift;
        g = g * compress + lift * 0.98;
        b = b * compress + lift * 0.94;
      }

      if (grainAmt > 0.5) {
        const n = grainNoise(i >> 2, 17);
        const midWeight = 0.45 + 0.55 * (1 - Math.abs(lum - 0.5) * 1.6);
        const gVal = n * grainAmt * midWeight;
        r += gVal;
        g += gVal;
        b += gVal;
      }

      data[i] = clamp255(r);
      data[i + 1] = clamp255(g);
      data[i + 2] = clamp255(b);
    }

    ictx.putImageData(imageData, 0, 0);
    }

    // Halation glow — dual-radius: tight bright core + wide red-orange bloom behind it
    if (adj.halation > 4) {
      const hCanvas = document.createElement('canvas');
      hCanvas.width = Math.max(32, Math.round(imgW / 3));
      hCanvas.height = Math.max(32, Math.round(imgH / 3));
      const hctx = hCanvas.getContext('2d')!;
      hctx.drawImage(inner, 0, 0, hCanvas.width, hCanvas.height);
      const hd = hctx.getImageData(0, 0, hCanvas.width, hCanvas.height);
      const p = hd.data;
      for (let i = 0; i < p.length; i += 4) {
        const lum = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
        if (lum > 178) {
          const strength = Math.pow((lum - 178) / 77, 1.35);
          p[i] = 255 * strength;
          p[i + 1] = 82 * strength;
          p[i + 2] = 34 * strength;
        } else {
          p[i] = 0;
          p[i + 1] = 0;
          p[i + 2] = 0;
        }
      }
      hctx.putImageData(hd, 0, 0);
      const hAmt = adj.halation / 100;
      ictx.save();
      ictx.globalCompositeOperation = 'screen';
      // Wide, deep red-orange bloom
      ictx.globalAlpha = hAmt * 0.36;
      ictx.filter = `blur(${Math.max(6, imgW * 0.03)}px)`;
      ictx.drawImage(hCanvas, 0, 0, imgW, imgH);
      // Tight bright core
      ictx.globalAlpha = hAmt * 0.5;
      ictx.filter = `blur(${Math.max(2.5, imgW * 0.007)}px)`;
      ictx.drawImage(hCanvas, 0, 0, imgW, imgH);
      ictx.restore();
    }

    // Light leaks
    if (adj.lightLeak > 2) {
      applyLightLeak(ictx, imgW, imgH, edit.lightLeakStyle || 'amber', adj.lightLeak);
    }

    // Vignette
    if (adj.vignette > 2) {
      const rad = Math.hypot(imgW, imgH) * 0.62;
      const grad = ictx.createRadialGradient(imgW / 2, imgH / 2, rad * 0.38, imgW / 2, imgH / 2, rad);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, `rgba(0,0,0,${(adj.vignette / 100) * 0.62})`);
      ictx.fillStyle = grad;
      ictx.fillRect(0, 0, imgW, imgH);
    }
  }

  const border = includeBorder ? edit.border : 'plain';
  if (border === 'plain') {
    return inner;
  }

  const base = Math.min(imgW, imgH);
  const out = document.createElement('canvas');

  if (border === 'white' || border === 'paper' || border === 'black') {
    const pad = Math.round(base * 0.065);
    const bottomExtra = border === 'paper' ? Math.round(base * 0.03) : 0;
    out.width = imgW + pad * 2;
    out.height = imgH + pad * 2 + bottomExtra;
    const octx = out.getContext('2d')!;
    octx.fillStyle = border === 'white' ? '#fbfbf9' : border === 'paper' ? '#f2ede3' : '#0d0d0e';
    octx.fillRect(0, 0, out.width, out.height);

    if (border === 'paper') {
      octx.fillStyle = 'rgba(120, 102, 78, 0.035)';
      for (let i = 0; i < 650; i++) {
        octx.fillRect((i * 9719) % out.width, (i * 6133) % out.height, 2, 1);
      }
    }

    octx.drawImage(inner, pad, pad);
    octx.strokeStyle = border === 'black' ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)';
    octx.lineWidth = Math.max(1, Math.round(base * 0.002));
    octx.strokeRect(pad, pad, imgW, imgH);
    return out;
  }

  if (border === 'negative') {
    const sidePad = Math.round(base * 0.045);
    const railH = Math.round(base * 0.115);
    out.width = imgW + sidePad * 2;
    out.height = imgH + railH * 2;
    const octx = out.getContext('2d')!;
    octx.fillStyle = '#0c0c0b';
    octx.fillRect(0, 0, out.width, out.height);

    const holeW = Math.round(railH * 0.34);
    const holeH = Math.round(railH * 0.44);
    const holeGap = Math.round(holeW * 1.9);
    const holeR = Math.round(holeW * 0.18);
    octx.fillStyle = '#1f1e1c';
    for (let x = sidePad * 0.6; x < out.width - sidePad * 0.4; x += holeGap) {
      roundRect(octx, x, Math.round((railH - holeH) * 0.45), holeW, holeH, holeR);
      octx.fill();
      roundRect(octx, x, out.height - railH + Math.round((railH - holeH) * 0.55), holeW, holeH, holeR);
      octx.fill();
    }

    const look = getLookPreset(edit.look);
    const fontSize = Math.max(9, Math.round(railH * 0.24));
    octx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    octx.fillStyle = 'rgba(232, 168, 56, 0.85)';
    octx.textBaseline = 'middle';
    const frameStr = String(edit.frameNumber).padStart(2, '0');
    octx.fillText(`SIGHTLINE ${look.tag} · 35MM`, sidePad, Math.round(railH * 0.84));
    const rightTxt = `▸ ${frameStr}A`;
    octx.fillText(rightTxt, out.width - sidePad - octx.measureText(rightTxt).width, Math.round(railH * 0.84));

    octx.fillStyle = 'rgba(232, 168, 56, 0.68)';
    octx.fillText(`${specs.focalLength}  ${specs.aperture}  ${specs.shutter}`, sidePad, out.height - Math.round(railH * 0.84));
    octx.fillText(specs.iso, out.width - sidePad - octx.measureText(specs.iso).width, out.height - Math.round(railH * 0.84));

    octx.drawImage(inner, sidePad, railH);
    return out;
  }

  // 'specs' gallery card border
  const pad = Math.round(base * 0.055);
  const footerH = Math.round(base * 0.165);
  out.width = imgW + pad * 2;
  out.height = imgH + pad + footerH;
  const octx = out.getContext('2d')!;
  octx.fillStyle = '#faf8f4';
  octx.fillRect(0, 0, out.width, out.height);

  octx.drawImage(inner, pad, pad);
  octx.strokeStyle = 'rgba(0,0,0,0.06)';
  octx.lineWidth = Math.max(1, Math.round(base * 0.002));
  octx.strokeRect(pad, pad, imgW, imgH);

  const midY = pad + imgH + Math.round(footerH * 0.5);
  const look = getLookPreset(edit.look);
  const titleSize = Math.max(11, Math.round(footerH * 0.2));
  const subSize = Math.max(9, Math.round(footerH * 0.145));

  octx.textBaseline = 'middle';
  octx.fillStyle = '#181715';
  octx.font = `600 ${titleSize}px -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif`;
  octx.fillText(edit.caption.trim() || specs.camera, pad, midY - Math.round(footerH * 0.11));

  octx.fillStyle = '#756f65';
  octx.font = `500 ${subSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  octx.fillText(
    edit.caption.trim() ? `${specs.camera} · ${look.name}` : `${specs.lens} · ${look.name}`,
    pad,
    midY + Math.round(footerH * 0.14)
  );

  octx.textAlign = 'right';
  octx.fillStyle = '#181715';
  octx.font = `600 ${subSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  octx.fillText(`${specs.focalLength}  ${specs.aperture}  ${specs.shutter}  ${specs.iso}`, out.width - pad, midY - Math.round(footerH * 0.11));

  octx.fillStyle = '#8d867b';
  octx.font = `500 ${Math.max(8, Math.round(subSize * 0.92))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  octx.fillText(
    edit.showDateOnSpecs ? specs.date : `FRAME ${String(edit.frameNumber).padStart(2, '0')}`,
    out.width - pad,
    midY + Math.round(footerH * 0.14)
  );
  octx.textAlign = 'left';

  return out;
}

/**
 * Off-main-thread variant of `renderEditedPhoto` for full-res export.
 * Runs the Filmic v2 pixel pass inside `renderWorker.ts` when Web Workers are
 * available, falling back seamlessly to `processFilmicBuffer` on the main thread.
 * Classic engine delegates straight to `renderEditedPhoto`.
 */
export async function renderEditedPhotoAsync(
  source: HTMLImageElement | HTMLCanvasElement,
  edit: EditState,
  specs: PhotoSpecs,
  options: {
    maxEdge?: number;
    bypassEdits?: boolean;
    includeBorder?: boolean;
    cropOverride?: NormalizedRect;
    dropStale?: boolean;
  } = {}
): Promise<HTMLCanvasElement> {
  const bypass = options.bypassEdits ?? false;
  const engine = edit.develop?.engine ?? 'filmic';
  if (bypass || engine !== 'filmic') {
    return renderEditedPhoto(source, edit, specs, options);
  }

  const maxEdge = options.maxEdge ?? 1600;
  const includeBorder = options.includeBorder ?? true;

  const srcW = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const srcH = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;

  const crop = options.cropOverride ?? edit.crop;
  const cx = Math.max(0, Math.min(srcW - 1, Math.round(crop.x * srcW)));
  const cy = Math.max(0, Math.min(srcH - 1, Math.round(crop.y * srcH)));
  const cw = Math.max(16, Math.min(srcW - cx, Math.round(crop.w * srcW)));
  const ch = Math.max(16, Math.min(srcH - cy, Math.round(crop.h * srcH)));

  const scale = Math.min(1, maxEdge / Math.max(cw, ch));
  const imgW = Math.max(16, Math.round(cw * scale));
  const imgH = Math.max(16, Math.round(ch * scale));

  const inner = document.createElement('canvas');
  inner.width = imgW;
  inner.height = imgH;
  const ictx = inner.getContext('2d', { willReadFrequently: true })!;
  ictx.imageSmoothingEnabled = true;
  ictx.imageSmoothingQuality = 'high';

  const st = computeStraighten(cw, ch, imgW, imgH, edit.straighten ?? 0);
  if (st.active) {
    ictx.save();
    ictx.translate(imgW / 2, imgH / 2);
    ictx.rotate(st.rad);
    ictx.scale(st.scaleX, st.scaleY);
    ictx.translate(-(cx + cw / 2), -(cy + ch / 2));
    ictx.drawImage(source, 0, 0, srcW, srcH, 0, 0, srcW, srcH);
    ictx.restore();
  } else {
    ictx.drawImage(source, cx, cy, cw, ch, 0, 0, imgW, imgH);
  }

  const preset = getLookPreset(edit.look);
  const k = edit.lookIntensity / 100;
  const adj = resolveAdjustments(edit);

  if (adj.softness > 2) {
    const blurCanvas = document.createElement('canvas');
    blurCanvas.width = imgW;
    blurCanvas.height = imgH;
    const bctx = blurCanvas.getContext('2d')!;
    bctx.filter = `blur(${(adj.softness / 100) * Math.max(2, imgW * 0.008)}px)`;
    bctx.drawImage(inner, 0, 0);
    ictx.save();
    ictx.globalAlpha = (adj.softness / 100) * 0.4;
    ictx.globalCompositeOperation = 'screen';
    ictx.drawImage(blurCanvas, 0, 0);
    ictx.restore();
  }

  const imageData = ictx.getImageData(0, 0, imgW, imgH);
  const processed = await processFilmicAsync(imageData, edit, adj, preset.colorGrade, k, {
    dropStale: options.dropStale,
  });
  ictx.putImageData(processed, 0, 0);

  if (adj.halation > 4) {
    const hCanvas = document.createElement('canvas');
    hCanvas.width = Math.max(32, Math.round(imgW / 3));
    hCanvas.height = Math.max(32, Math.round(imgH / 3));
    const hctx = hCanvas.getContext('2d')!;
    hctx.drawImage(inner, 0, 0, hCanvas.width, hCanvas.height);
    const hd = hctx.getImageData(0, 0, hCanvas.width, hCanvas.height);
    const p = hd.data;
    for (let i = 0; i < p.length; i += 4) {
      const lum = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
      if (lum > 178) {
        const strength = Math.pow((lum - 178) / 77, 1.35);
        p[i] = 255 * strength;
        p[i + 1] = 82 * strength;
        p[i + 2] = 34 * strength;
      } else {
        p[i] = 0;
        p[i + 1] = 0;
        p[i + 2] = 0;
      }
    }
    hctx.putImageData(hd, 0, 0);
    const hAmt = adj.halation / 100;
    ictx.save();
    ictx.globalCompositeOperation = 'screen';
    ictx.globalAlpha = hAmt * 0.36;
    ictx.filter = `blur(${Math.max(6, imgW * 0.03)}px)`;
    ictx.drawImage(hCanvas, 0, 0, imgW, imgH);
    ictx.globalAlpha = hAmt * 0.5;
    ictx.filter = `blur(${Math.max(2.5, imgW * 0.007)}px)`;
    ictx.drawImage(hCanvas, 0, 0, imgW, imgH);
    ictx.restore();
  }

  if (adj.lightLeak > 2) {
    applyLightLeak(ictx, imgW, imgH, edit.lightLeakStyle || 'amber', adj.lightLeak);
  }

  if (adj.vignette > 2) {
    const rad = Math.hypot(imgW, imgH) * 0.62;
    const grad = ictx.createRadialGradient(imgW / 2, imgH / 2, rad * 0.38, imgW / 2, imgH / 2, rad);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(0,0,0,${(adj.vignette / 100) * 0.62})`);
    ictx.fillStyle = grad;
    ictx.fillRect(0, 0, imgW, imgH);
  }

  if (!includeBorder || edit.border === 'plain') {
    return inner;
  }

  const borderOnlyEdit: EditState = {
    ...edit,
    crop: { x: 0, y: 0, w: 1, h: 1 },
    straighten: 0,
    look: 'natural',
    lookIntensity: 0,
    adjustments: {
      exposure: 0, contrast: 0, highlights: 0, shadows: 0, clarity: 0,
      warmth: 0, tint: 0, saturation: 0, vibrance: 0, fade: 0,
      grain: 0, halation: 0, lightLeak: 0, vignette: 0, softness: 0,
    },
    develop: { engine: 'classic', dehaze: 0, denoise: 0, sharpen: 0, shoulder: 55 },
    hsl: {
      red: { hue: 0, sat: 0, lum: 0 },
      orange: { hue: 0, sat: 0, lum: 0 },
      yellow: { hue: 0, sat: 0, lum: 0 },
      green: { hue: 0, sat: 0, lum: 0 },
      aqua: { hue: 0, sat: 0, lum: 0 },
      blue: { hue: 0, sat: 0, lum: 0 },
      purple: { hue: 0, sat: 0, lum: 0 },
      magenta: { hue: 0, sat: 0, lum: 0 },
    },
  };
  return renderEditedPhoto(inner, borderOnlyEdit, specs, {
    maxEdge: Math.max(imgW, imgH),
    includeBorder: true,
    bypassEdits: false,
  });
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
