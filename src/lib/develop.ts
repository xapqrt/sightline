/**
 * Sightline Filmic v2 — the scene-linear develop engine (0 AI tokens, 100% local).
 *
 * What makes this different from the classic 8-bit pipeline:
 *  1. sRGB is decoded to LINEAR light before anything touches the pixels, so exposure,
 *     white balance, dehaze and tone mapping are physically meaningful.
 *  2. Tone mapping is LUMINANCE-preserving (one scalar filmic curve on luminance), then
 *     chroma is gamut-compressed toward that luminance so saturated highlights roll off
 *     smoothly instead of inverting or clipping one channel (ACES 2.0 / JMH-style
 *     volumetric gamut mapping in spirit, O(n) and LUT-accelerated in the browser).
 *  3. Highlights gently desaturate toward white as they approach the shoulder — the
 *     "expensive film" look — while midtone contrast stays controlled.
 *  4. White balance (warmth/tint) is applied as linear-light channel gains.
 *  5. Highlights/shadows are exposure offsets in STOPS in the scene-linear domain,
 *     evaluated through per-render lookup tables (no pow() in the inner loop).
 *  6. Clarity is a real local-contrast layer (source luminance − wide Gaussian blur),
 *     not a midtone punch.
 *  7. The 8-band HSL mixer runs in OKLCh (perceptual lightness/chroma/hue).
 *  8. Dehaze is a per-pixel dark-channel-prior inversion (no patch halos), denoise is an
 *     edge-preserving bilateral pass in linear light, sharpening is a 1 px luminance
 *     unsharp mask.
 *
 * Only `import type` is used here on purpose: the pure functions in this module can be
 * imported directly in Node (type stripping) for verification.
 */
import type { Adjustments, EditState, HSLMixer } from '../types';

export type RGB = [number, number, number];

/* -------------------------------------------------------------------------- */
/*  sRGB transfer function (LUT accelerated)                                   */
/* -------------------------------------------------------------------------- */

export const SRGB_TO_LINEAR = (() => {
  const t = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    t[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  return t;
})();

const ENC_N = 8192;
const LINEAR_TO_SRGB = (() => {
  const t = new Float32Array(ENC_N + 2);
  for (let i = 0; i <= ENC_N + 1; i++) {
    const c = Math.min(1, i / ENC_N);
    t[i] = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  }
  return t;
})();

export function srgbToLinearValue(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function linearToSrgbValue(c: number): number {
  if (c <= 0) return 0;
  if (c >= 1) return 1;
  if (c <= 0.0031308) return 12.92 * c;
  return 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

/** Fast linear → sRGB-encoded (0..1) using the precomputed 8192-entry table. */
function encodeLinear(v: number): number {
  if (v <= 0) return 0;
  if (v >= 1) return 1;
  const idx = (v * ENC_N) | 0;
  const f = v * ENC_N - idx;
  const a = LINEAR_TO_SRGB[idx];
  return a + (LINEAR_TO_SRGB[idx + 1] - a) * f;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  if (e1 <= e0) return x >= e1 ? 1 : 0;
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

/* -------------------------------------------------------------------------- */
/*  OKLab / OKLCh (Björn Ottosson)                                             */
/* -------------------------------------------------------------------------- */

export function linearRgbToOklab(r: number, g: number, b: number): RGB {
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;
  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);
  return [
    0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  ];
}

export function oklabToLinearRgb(L: number, a: number, b: number): RGB {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.230969929 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

export function srgbToOklab(r: number, g: number, b: number): RGB {
  return linearRgbToOklab(srgbToLinearValue(r), srgbToLinearValue(g), srgbToLinearValue(b));
}

export function oklabToSrgb(L: number, a: number, b: number): RGB {
  const [lr, lg, lb] = oklabToLinearRgb(L, a, b);
  return [linearToSrgbValue(lr), linearToSrgbValue(lg), linearToSrgbValue(lb)];
}

/**
 * OKLCh hue centres for the 8 HSL-mixer bands, measured from each band's swatch colour.
 * (OKLab hue angles are NOT equal to HSL hue angles — using HSL centres here would make
 * the "red" slider move oranges and the "orange" slider move yellows.)
 */
export const OKLCH_BAND_CENTERS: Record<string, number> = {
  red: 23,
  orange: 59.4,
  yellow: 93.6,
  green: 150.8,
  aqua: 212.5,
  blue: 259.8,
  purple: 292.7,
  magenta: 353.7,
};

const OKLCH_BAND_WIDTH = 38;

/** Perceptual HSL mixer: hue rotation / chroma scale / lightness shift in OKLCh. */
export function applyOklchMixer(
  r: number,
  g: number,
  b: number,
  hsl: HSLMixer
): RGB {
  const lr = srgbToLinearValue(clamp01(r));
  const lg = srgbToLinearValue(clamp01(g));
  const lb = srgbToLinearValue(clamp01(b));
  let [L, A, B] = linearRgbToOklab(lr, lg, lb);
  const C = Math.hypot(A, B);
  if (C > 0.008) {
    let h = (Math.atan2(B, A) * 180) / Math.PI;
    if (h < 0) h += 360;
    let hShift = 0;
    let cScale = 0;
    let lShift = 0;
    const ids = Object.keys(OKLCH_BAND_CENTERS) as (keyof typeof OKLCH_BAND_CENTERS)[];
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i] as keyof HSLMixer;
      const adj = hsl[id];
      if (!adj || (adj.hue === 0 && adj.sat === 0 && adj.lum === 0)) continue;
      let dist = Math.abs(h - OKLCH_BAND_CENTERS[id]);
      if (dist > 180) dist = 360 - dist;
      if (dist < OKLCH_BAND_WIDTH) {
        const wgt = Math.cos((dist / OKLCH_BAND_WIDTH) * (Math.PI / 2));
        hShift += (adj.hue / 100) * 30 * wgt;
        cScale += (adj.sat / 100) * 0.55 * wgt; // +sat = up to +55% chroma
        lShift += (adj.lum / 100) * 0.15 * wgt; // +lum = up to +15% OKLab L
      }
    }
    if (hShift !== 0 || cScale !== 0 || lShift !== 0) {
      h = (((h + hShift) % 360) + 360) % 360;
      const C2 = Math.max(0, C * (1 + cScale));
      L = Math.max(0.02, Math.min(0.98, L + lShift * (1 - Math.abs(L - 0.5) * 1.1)));
      const rad = (h * Math.PI) / 180;
      A = C2 * Math.cos(rad);
      B = C2 * Math.sin(rad);
      const [lr2, lg2, lb2] = oklabToLinearRgb(L, A, B);
      // Light gamut fit: keep OKLab lightness, pull chroma toward gray if out of gamut.
      let k = 1;
      if (lr2 > 1) k = Math.min(k, (1 - L) / Math.max(1e-6, lr2 - L));
      if (lg2 > 1) k = Math.min(k, (1 - L) / Math.max(1e-6, lg2 - L));
      if (lb2 > 1) k = Math.min(k, (1 - L) / Math.max(1e-6, lb2 - L));
      if (lr2 < 0) k = Math.min(k, L / Math.max(1e-6, L - lr2));
      if (lg2 < 0) k = Math.min(k, L / Math.max(1e-6, L - lg2));
      if (lb2 < 0) k = Math.min(k, L / Math.max(1e-6, L - lb2));
      k = clamp01(k);
      const rr = linearToSrgbValue(L + (lr2 - L) * k);
      const gg = linearToSrgbValue(L + (lg2 - L) * k);
      const bb = linearToSrgbValue(L + (lb2 - L) * k);
      return [rr, gg, bb];
    }
  }
  return [clamp01(r), clamp01(g), clamp01(b)];
}

/* -------------------------------------------------------------------------- */
/*  Filmic tone curve                                                          */
/* -------------------------------------------------------------------------- */

export const TONE_KNEE_BASE = 0.9;
export const TONE_KNEE_SPAN = 0.28;

/**
 * Scene-linear luminance → display-linear luminance ("soft-knee exponential shoulder").
 *
 * It is the IDENTITY below the knee k0, so a normal SDR photo at exposure 0 passes
 * through untouched (whites stay white, mid-grey stays 0.18, slope = 1). Above k0 the
 * curve joins with matching slope and rolls smoothly to an asymptote of 1.0:
 *
 *     out = 1 − (1−k0)·exp(−(y−k0)/(1−k0))
 *
 * `shoulder01` moves the knee: 0 → 0.90 (almost no roll-off), 1 → 0.62 (strong filmic
 * shoulder that still holds ~2 stops of highlight detail above white).
 */
export function filmicTone(y: number, shoulder01: number): number {
  if (y <= 0) return 0;
  const k0 = TONE_KNEE_BASE - clamp01(shoulder01) * TONE_KNEE_SPAN;
  if (y <= k0) return y;
  const w = 1 - k0;
  const out = 1 - w * Math.exp(-(y - k0) / w);
  return out > 1 ? 1 : out;
}

export const TONE_Y_MAX = 8;
const TONE_LUT_N = 4096;

function buildToneLut(shoulder01: number): Float32Array {
  const lut = new Float32Array(TONE_LUT_N + 2);
  for (let i = 0; i <= TONE_LUT_N + 1; i++) {
    const t = i / TONE_LUT_N;
    const y = t * t * TONE_Y_MAX;
    lut[i] = filmicTone(Math.min(y, TONE_Y_MAX), shoulder01);
  }
  return lut;
}

export const HS_Y_MAX = 48;
const HS_LUT_N = 4096;

/**
 * Scene-linear luminance LUT combining highlight and shadow recovery (in stops).
 * highlights/shadow are slider units -100..100.
 */
function buildHsLut(highlights: number, shadows: number): Float32Array {
  const lut = new Float32Array(HS_LUT_N + 2);
  const hi = highlights / 100;
  const sh = shadows / 100;
  for (let i = 0; i <= HS_LUT_N + 1; i++) {
    const t = i / HS_LUT_N;
    const y = t * t * HS_Y_MAX;
    const mh = smoothstep(0.18, 1.2, y);
    const ms = 1 - smoothstep(0.0, 0.22, y);
    const delta = hi * 2.4 * mh + sh * 2.4 * ms;
    lut[i] = y * Math.pow(2, delta);
  }
  return lut;
}

/* -------------------------------------------------------------------------- */
/*  White balance mapping (shared with auto-develop)                           */
/* -------------------------------------------------------------------------- */

export const WB_WARMTH_R = 0.0045;
export const WB_WARMTH_B = -0.0056;
export const WB_TINT_G = 0.0065;
export const WB_TINT_RB = -0.0016;

/** warmth/tint sliders → linear-light RGB gains. Positive tint = green (matches legacy). */
export function wbGains(warmth: number, tint: number): RGB {
  const r = Math.pow(2, warmth * WB_WARMTH_R + tint * WB_TINT_RB);
  const g = Math.pow(2, tint * WB_TINT_G);
  const b = Math.pow(2, warmth * WB_WARMTH_B + tint * WB_TINT_RB);
  return [r, g, b];
}

/** Inverse of wbGains: linear RGB gains → [warmth, tint] slider units. */
export function gainsToWarmthTint(gains: RGB): [number, number] {
  const A = Math.log2(Math.max(1e-6, gains[0]) / Math.max(1e-6, gains[1]));
  const B = Math.log2(Math.max(1e-6, gains[2]) / Math.max(1e-6, gains[1]));
  // A = w*R - t*0.0081 ; B = w*Bc - t*0.0081  (R=0.0045, Bc=-0.0056)
  const warmth = (A - B) / (WB_WARMTH_R - WB_WARMTH_B);
  const tint = (warmth * WB_WARMTH_R - A) / (WB_TINT_G - WB_TINT_RB);
  return [warmth, tint];
}

/* -------------------------------------------------------------------------- */
/*  Pre/post passes                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Edge-preserving denoise in LINEAR light (bilateral 3×3 on luminance, luma-guided
 * chroma smoothing). `amount` 0..100. Reconstructs and re-encodes 8-bit in place.
 */
export function applyLinearDenoise(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  amount: number
): void {
  const a = Math.max(0, Math.min(1, amount / 100));
  if (a <= 0.02 || w < 3 || h < 3) return;
  const n = w * h;
  const Y = new Float32Array(n);
  const CR = new Float32Array(n);
  const CB = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const r = SRGB_TO_LINEAR[data[o]];
    const g = SRGB_TO_LINEAR[data[o + 1]];
    const b = SRGB_TO_LINEAR[data[o + 2]];
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    Y[i] = y;
    CR[i] = r - y;
    CB[i] = b - y;
  }
  const sigma = 0.006 + 0.085 * a * a;
  const invS2 = 1 / (sigma * sigma);
  const kL = a * 0.92;
  const kC = a;
  const Y2 = new Float32Array(n);
  const CR2 = new Float32Array(n);
  const CB2 = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y < h - 1 ? y + 1 : h - 1;
    for (let x = 0; x < w; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < w - 1 ? x + 1 : w - 1;
      const i = y * w + x;
      const yi = Y[i];
      let sw = 0;
      let sY = 0;
      let sCR = 0;
      let sCB = 0;
      // 3×3 spatial weights: corners 1, edges 2, centre 4 (total 16)
      for (let dy = -1; dy <= 1; dy++) {
        const yy = dy === -1 ? ym : dy === 1 ? yp : y;
        const row = yy * w;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = dx === -1 ? xm : dx === 1 ? xp : x;
          const j = row + xx;
          const d = Y[j] - yi;
          const spatial = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1;
          const wgt = spatial / (1 + d * d * invS2);
          sw += wgt;
          sY += wgt * Y[j];
          sCR += wgt * CR[j];
          sCB += wgt * CB[j];
        }
      }
      Y2[i] = yi + kL * (sY / sw - yi);
      CR2[i] = CR[i] + kC * (sCR / sw - CR[i]);
      CB2[i] = CB[i] + kC * (sCB / sw - CB[i]);
    }
  }
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const y = Y2[i];
    const r = y + CR2[i];
    const b = y + CB2[i];
    const g = (y - 0.2126 * r - 0.0722 * b) / 0.7152;
    data[o] = encodeLinear(r) * 255;
    data[o + 1] = encodeLinear(g) * 255;
    data[o + 2] = encodeLinear(b) * 255;
  }
}

/**
 * Output sharpening: 1-pixel-radius luminance unsharp mask on the encoded image.
 * `amount` 0..100. Halos are clamped to ±0.06 display units.
 */
export function applyOutputSharpen(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  amount: number
): void {
  const a = Math.max(0, Math.min(1, amount / 100));
  if (a <= 0.02 || w < 3 || h < 3) return;
  const n = w * h;
  const L = new Float32Array(n);
  const T = new Float32Array(n);
  const B = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    L[i] = (0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2]) / 255;
  }
  // Horizontal [1 2 1]/4
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < w - 1 ? x + 1 : w - 1;
      T[row + x] = 0.25 * L[row + xm] + 0.5 * L[row + x] + 0.25 * L[row + xp];
    }
  }
  // Vertical [1 2 1]/4
  for (let y = 0; y < h; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y < h - 1 ? y + 1 : h - 1;
    for (let x = 0; x < w; x++) {
      B[y * w + x] = 0.25 * T[ym * w + x] + 0.5 * T[y * w + x] + 0.25 * T[yp * w + x];
    }
  }
  const gain = a * 1.35 * 255;
  for (let i = 0; i < n; i++) {
    let hi = L[i] - B[i];
    if (hi > 0.06) hi = 0.06;
    else if (hi < -0.06) hi = -0.06;
    const d = hi * gain;
    const o = i * 4;
    data[o] += d;
    data[o + 1] += d;
    data[o + 2] += d;
  }
}

/* -------------------------------------------------------------------------- */
/*  Clarity detail map                                                         */
/* -------------------------------------------------------------------------- */

function boxBlur(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  const r = Math.max(1, Math.min(radius, Math.max(1, Math.floor(Math.min(w, h) / 4))));
  const win = 2 * r + 1;
  const tmp = new Float32Array(w * h);
  const dst = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    for (let k = -r; k <= r; k++) acc += src[row + Math.min(w - 1, Math.max(0, k))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc / win;
      const add = src[row + Math.min(w - 1, x + r + 1)];
      const sub = src[row + Math.max(0, x - r)];
      acc += add - sub;
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let k = -r; k <= r; k++) acc += tmp[Math.min(h - 1, Math.max(0, k)) * w + x];
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = acc / win;
      const add = tmp[Math.min(h - 1, y + r + 1) * w + x];
      const sub = tmp[Math.max(0, y - r) * w + x];
      acc += add - sub;
    }
  }
  return dst;
}

/** detail = source luminance − wide local average (for halo-free clarity). */
export function buildDetailMap(
  data: Uint8ClampedArray,
  w: number,
  h: number
): Float32Array {
  const n = w * h;
  const L = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    L[i] = (0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2]) / 255;
  }
  const r = Math.max(2, Math.round(Math.min(w, h) * 0.011));
  const b1 = boxBlur(L, w, h, r);
  const b2 = boxBlur(b1, w, h, Math.max(1, r >> 1));
  const detail = new Float32Array(n);
  for (let i = 0; i < n; i++) detail[i] = L[i] - b2[i];
  return detail;
}

/** Estimate atmospheric light (linear RGB) from the brightest 0.4% of pixels. */
export function estimateAtmosphericLight(
  data: Uint8ClampedArray,
  w: number,
  h: number
): RGB {
  const n = w * h;
  const step = Math.max(1, Math.floor(n / 12000));
  const samples: { y: number; r: number; g: number; b: number }[] = [];
  for (let i = 0; i < n; i += step) {
    const o = i * 4;
    const r = SRGB_TO_LINEAR[data[o]];
    const g = SRGB_TO_LINEAR[data[o + 1]];
    const b = SRGB_TO_LINEAR[data[o + 2]];
    samples.push({ y: 0.2126 * r + 0.7152 * g + 0.0722 * b, r, g, b });
  }
  samples.sort((a, b) => b.y - a.y);
  const topN = Math.max(1, Math.floor(samples.length * 0.004));
  let sr = 0;
  let sg = 0;
  let sb = 0;
  for (let i = 0; i < topN; i++) {
    sr += samples[i].r;
    sg += samples[i].g;
    sb += samples[i].b;
  }
  const clampA = (v: number) => Math.max(0.45, Math.min(1, v / topN));
  return [clampA(sr), clampA(sg), clampA(sb)];
}

/* -------------------------------------------------------------------------- */
/*  Filmic per-pixel pipeline                                                  */
/* -------------------------------------------------------------------------- */

export interface FilmicLookGrade {
  r: number;
  g: number;
  b: number;
  shadowTone: RGB;
  highlightTone: RGB;
  bw?: boolean;
}

export interface FilmicDevelop {
  dehaze: number; // 0..100
  sharpen: number; // 0..100 (handled by post pass)
  denoise: number; // 0..100 (handled by pre pass)
  shoulder: number; // 0..100
}

export interface FilmicParams {
  width: number;
  height: number;
  adjustments: Adjustments;
  hsl: HSLMixer | null; // null when no band is active
  grade: FilmicLookGrade;
  gradeK: number;
  develop: FilmicDevelop;
  seed: number;
}

/** Deterministic hash noise in [-1, 1] (sum of two hashes for a triangular PDF). */
function grainNoise(idx: number, seed: number): number {
  let x = (idx * 374761393 + seed * 668265263) | 0;
  x = (x ^ (x >> 13)) * 1274126177;
  x = x ^ (x >> 16);
  let y = (idx * 668265263 + seed * 374761393 + 0x9e3779b9) | 0;
  y = (y ^ (y >> 15)) * 2246822519;
  y = y ^ (y >> 13);
  const a = (x & 0xff) / 255;
  const b = (y & 0xff) / 255;
  return (a + b - 1) * 1.15;
}

/**
 * Core filmic pipeline on an RGBA byte buffer (in place). Pure & synchronous so it can
 * be unit-tested outside the browser.
 */
export function processFilmicPixels(data: Uint8ClampedArray, p: FilmicParams): void {
  const { width: w, height: h, adjustments: adj, grade: cg, gradeK: k } = p;
  const n = w * h;

  const shoulder01 = clamp01((p.develop.shoulder ?? 0) / 100);
  const expMul = Math.pow(2, adj.exposure / 65);
  const [wbR, wbG, wbB] = wbGains(adj.warmth, adj.tint);
  const satMul = Math.max(0, 1 + adj.saturation / 85);
  const vibAmt = adj.vibrance / 100;
  const fadeAmt = Math.max(0, adj.fade / 100);
  const clarityK = adj.clarity / 100;
  const grainAmt = Math.max(0, adj.grain / 100);
  const bwMix = cg.bw ? k : 0;
  const rMul = 1 + (cg.r - 1) * k;
  const gMul = 1 + (cg.g - 1) * k;
  const bMul = 1 + (cg.b - 1) * k;
  const shR = cg.shadowTone[0] * k;
  const shG = cg.shadowTone[1] * k;
  const shB = cg.shadowTone[2] * k;
  const hlR = cg.highlightTone[0] * k;
  const hlG = cg.highlightTone[1] * k;
  const hlB = cg.highlightTone[2] * k;
  const toe = 0.0024 * shoulder01;

  // Dehaze atmospheric light
  const dehaze01 = clamp01((p.develop.dehaze ?? 0) / 100);
  const useDehaze = dehaze01 > 0.01;
  let A: RGB = [1, 1, 1];
  let dehazeOmega = 0;
  let invAr = 1;
  let invAg = 1;
  let invAb = 1;
  if (useDehaze) {
    A = estimateAtmosphericLight(data, w, h);
    dehazeOmega = dehaze01 * 0.8;
    invAr = 1 / A[0];
    invAg = 1 / A[1];
    invAb = 1 / A[2];
  }

  const toneLut = buildToneLut(shoulder01);
  const hsLut = buildHsLut(adj.highlights, adj.shadows);
  const detail = clarityK !== 0 ? buildDetailMap(data, w, h) : null;

  const desatBase = 0.1 + 0.45 * shoulder01;

  for (let i = 0; i < n; i++) {
    const o = i * 4;
    let r = SRGB_TO_LINEAR[data[o]];
    let g = SRGB_TO_LINEAR[data[o + 1]];
    let b = SRGB_TO_LINEAR[data[o + 2]];

    // 1) Dark-channel-prior dehaze in linear light (per-pixel → no patch halos)
    if (useDehaze) {
      const nr = r * invAr;
      const ng = g * invAg;
      const nb = b * invAb;
      const dark = Math.min(nr, ng, nb);
      const t = Math.max(0.25, 1 - dehazeOmega * dark);
      const invT = 1 / t;
      const at = 1 - t;
      r = Math.max(0, (r - A[0] * at) * invT);
      g = Math.max(0, (g - A[1] * at) * invT);
      b = Math.max(0, (b - A[2] * at) * invT);
    }

    // 2) Exposure (EV) + white balance — linear channel gains
    r *= expMul * wbR;
    g *= expMul * wbG;
    b *= expMul * wbB;

    // 3) Luminance-preserving filmic tone map
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    let z = y;
    if (y > 1e-6) {
      const tHs = Math.sqrt(y * (1 / HS_Y_MAX)) * HS_LUT_N;
      if (tHs >= HS_LUT_N) {
        z = hsLut[HS_LUT_N] * (y / HS_Y_MAX);
        if (y > HS_Y_MAX) z = hsLut[HS_LUT_N] * (y / HS_Y_MAX);
      } else {
        const i0 = tHs | 0;
        const f = tHs - i0;
        z = hsLut[i0] + (hsLut[i0 + 1] - hsLut[i0]) * f;
      }
    }
    let yt: number;
    if (z >= TONE_Y_MAX) {
      yt = 0.9995;
    } else {
      const tT = Math.sqrt(z * (1 / TONE_Y_MAX)) * TONE_LUT_N;
      const j0 = tT | 0;
      const f = tT - j0;
      yt = toneLut[j0] + (toneLut[j0 + 1] - toneLut[j0]) * f;
    }
    if (yt > 0.9995) yt = 0.9995;

    const ratio = y > 1e-7 ? yt / y : 0;
    let rt = r * ratio;
    let gt = g * ratio;
    let bt = b * ratio;

    // 4) Highlight desaturation + volumetric gamut fit toward display luminance yt
    const desat = smoothstep(0.7, 1.0, yt) * desatBase;
    if (desat > 0) {
      const inv = 1 - desat;
      rt = yt + (rt - yt) * inv;
      gt = yt + (gt - yt) * inv;
      bt = yt + (bt - yt) * inv;
    }
    let kFit = 1;
    if (rt > 1) kFit = Math.min(kFit, (1 - yt) / Math.max(1e-6, rt - yt));
    if (gt > 1) kFit = Math.min(kFit, (1 - yt) / Math.max(1e-6, gt - yt));
    if (bt > 1) kFit = Math.min(kFit, (1 - yt) / Math.max(1e-6, bt - yt));
    if (rt < 0) kFit = Math.min(kFit, yt / Math.max(1e-6, yt - rt));
    if (gt < 0) kFit = Math.min(kFit, yt / Math.max(1e-6, yt - gt));
    if (bt < 0) kFit = Math.min(kFit, yt / Math.max(1e-6, yt - bt));
    if (kFit < 1) {
      kFit = Math.max(0, kFit);
      rt = yt + (rt - yt) * kFit;
      gt = yt + (gt - yt) * kFit;
      bt = yt + (bt - yt) * kFit;
    }
    if (toe > 0) {
      rt = rt * (1 - toe) + toe;
      gt = gt * (1 - toe) + toe;
      bt = bt * (1 - toe) + toe;
    }

    // 5) Encode to display gamma
    r = encodeLinear(rt);
    g = encodeLinear(gt);
    b = encodeLinear(bt);
    const srcLum = 0.2126 * r + 0.7152 * g + 0.0722 * b;

    // 6) Film look grade (channel multipliers, shadow/highlight tone wash)
    r *= rMul;
    g *= gMul;
    b *= bMul;
    let lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const sW = Math.max(0, 1 - lum * 1.45) * k;
    const hW = Math.max(0, (lum - 0.35) / 0.65) * k;
    if (sW > 0 || hW > 0) {
      r += (shR * sW + hlR * hW) / 255;
      g += (shG * sW + hlG * hW) / 255;
      b += (shB * sW + hlB * hW) / 255;
      lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }

    // 7) Clarity — local contrast from the pre-tone source detail layer
    if (detail) {
      const midMask = Math.max(0, 1 - Math.abs(lum - 0.5) * 1.5);
      const d = detail[i] * clarityK * 0.95 * midMask;
      r += d;
      g += d;
      b += d;
      lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }

    // 8) Saturation + vibrance (luma-preserving chroma scaling)
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    const curSat = mx > 1e-4 ? (mx - mn) / mx : 0;
    const vibFactor = vibAmt !== 0 ? 1 + vibAmt * (1 - curSat * 0.72) : 1;
    const totalSat = Math.max(0, satMul * vibFactor);
    if (totalSat !== 1) {
      r = lum + (r - lum) * totalSat;
      g = lum + (g - lum) * totalSat;
      b = lum + (b - lum) * totalSat;
    }

    // 9) Perceptual HSL mixer (OKLCh) — only when a band is active
    if (p.hsl) {
      const mixed = applyOklchMixer(r, g, b, p.hsl);
      r = mixed[0];
      g = mixed[1];
      b = mixed[2];
      lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }

    // 10) Monochrome conversion (B&W film looks)
    if (bwMix > 0) {
      const mono = 0.33 * r + 0.52 * g + 0.15 * b;
      r = r * (1 - bwMix) + mono * bwMix;
      g = g * (1 - bwMix) + mono * bwMix;
      b = b * (1 - bwMix) + mono * bwMix;
    }

    // 11) Fade (film base lift + compression)
    if (fadeAmt > 0) {
      const lift = fadeAmt * 0.11;
      const compress = 1 - fadeAmt * 0.12;
      r = r * compress + lift;
      g = g * compress + lift * 0.98;
      b = b * compress + lift * 0.94;
    }

    // 12) Luminance-enveloped film grain
    if (grainAmt > 0.005) {
      const nz = grainNoise(i, p.seed);
      const midWeight = 0.35 + 0.65 * Math.max(0, 1 - Math.abs(srcLum - 0.5) * 1.5);
      const gv = nz * grainAmt * 0.11 * midWeight;
      r += gv;
      g += gv;
      b += gv;
    }

    data[o] = r * 255;
    data[o + 1] = g * 255;
    data[o + 2] = b * 255;
  }
}

/** Convert a 0..1 packed display value into an 8-bit index safely. */
export function isIdentityGrade(cg: FilmicLookGrade): boolean {
  return (
    cg.r === 1 &&
    cg.g === 1 &&
    cg.b === 1 &&
    !cg.bw &&
    cg.shadowTone[0] === 0 &&
    cg.shadowTone[1] === 0 &&
    cg.shadowTone[2] === 0 &&
    cg.highlightTone[0] === 0 &&
    cg.highlightTone[1] === 0 &&
    cg.highlightTone[2] === 0
  );
}

/** Unused helper kept for API symmetry: true when no HSL band is active. */
export function hasAnyHsl(hsl: HSLMixer | null | undefined): boolean {
  if (!hsl) return false;
  for (const key of Object.keys(hsl)) {
    const v = hsl[key as keyof HSLMixer];
    if (v && (v.hue !== 0 || v.sat !== 0 || v.lum !== 0)) return true;
  }
  return false;
}

/**
 * Browser-side filmic render: takes the already-drawn inner canvas, runs optional
 * denoise (linear), the per-pixel filmic pipeline, and optional output sharpening.
 */
export function renderFilmicCanvas(
  ictx: CanvasRenderingContext2D,
  w: number,
  h: number,
  edit: EditState,
  adj: Adjustments,
  grade: FilmicLookGrade,
  gradeK: number
): void {
  const imageData = ictx.getImageData(0, 0, w, h);
  const data = imageData.data;
  const dev = edit.develop;
  const denoise = dev?.denoise ?? 0;
  const sharpen = dev?.sharpen ?? 0;
  if (denoise > 2) applyLinearDenoise(data, w, h, denoise);
  processFilmicPixels(data, {
    width: w,
    height: h,
    adjustments: adj,
    hsl: hasAnyHsl(edit.hsl) ? edit.hsl : null,
    grade,
    gradeK,
    develop: {
      dehaze: dev?.dehaze ?? 0,
      sharpen,
      denoise,
      shoulder: dev?.shoulder ?? 55,
    },
    seed: 17 + (edit.frameNumber || 1) * 131,
  });
  if (sharpen > 2) applyOutputSharpen(data, w, h, sharpen);
  ictx.putImageData(imageData, 0, 0);
}
