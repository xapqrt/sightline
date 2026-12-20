/**
 * Zero-token Auto-Develop + Shot Report (pure local math, no network, no AI).
 *
 * Reads a downscaled copy of the frame and computes:
 *  - linear-light luminance percentiles (ETTR headroom, clipping, crush)
 *  - Shades-of-Gray (p = 6) + damped Gray-World illuminant estimate → WB gains
 *  - dark-channel haze estimate            → dehaze suggestion
 *  - Laplacian noise sigma in flat areas   → denoise suggestion + noise score
 *  - mean gradient magnitude               → sharpness score + sharpen suggestion
 *  - OKLab chroma / hue distribution       → vibrance, colour score, look pick
 *  - a ShotReport with per-axis scores, the single biggest fix, strengths and a drill
 *
 * `analyzeScenePixels` and `planAutoDevelop` are pure (safe to run in Node for tests);
 * `runAutoDevelop` is the browser wrapper that draws the source to a small canvas.
 */
import type {
  Adjustments,
  FilmLookId,
  FrameCandidate,
  ShotReport,
  ShotReportScores,
} from '../types';
import {
  SRGB_TO_LINEAR,
  gainsToWarmthTint,
  linearRgbToOklab,
  wbGains,
} from './develop';

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smooth(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

export interface SceneStats {
  pixelCount: number;
  width: number;
  height: number;
  // scene-linear luminance percentiles
  y05: number;
  y50: number;
  y95: number;
  y99: number;
  // display-encoded luminance summary
  d05: number;
  d50: number;
  d95: number;
  d99: number;
  spread: number;
  hiClipFrac: number;
  shCrushFrac: number;
  // white balance
  wbGains: [number, number, number];
  wbWarmth: number;
  wbTint: number;
  wbResidual: number;
  warmFrac: number;
  coolFrac: number;
  // image quality estimators
  haze: number;
  darkP05: number;
  noiseSigma: number;
  sharpnessGrad: number;
  meanChroma: number;
  meanSat: number;
  meanHue: number;
  skinFrac: number;
}

export function analyzeScenePixels(
  data: Uint8ClampedArray,
  w: number,
  h: number
): SceneStats {
  const n = w * h;
  const lumDisp = new Float32Array(n);
  const darkArr = new Float32Array(n);

  let sumR6 = 0;
  let sumG6 = 0;
  let sumB6 = 0;
  let hiClip = 0;
  let shCrush = 0;
  let sumSat = 0;
  let warmCount = 0;
  let coolCount = 0;
  let skinCount = 0;
  let sumChroma = 0;
  let sumHueX = 0;
  let sumHueY = 0;
  let meanLumDisp = 0;

  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const rD = data[o] / 255;
    const gD = data[o + 1] / 255;
    const bD = data[o + 2] / 255;
    const r = SRGB_TO_LINEAR[data[o]];
    const g = SRGB_TO_LINEAR[data[o + 1]];
    const b = SRGB_TO_LINEAR[data[o + 2]];
    const yd = 0.2126 * rD + 0.7152 * gD + 0.0722 * bD;
    lumDisp[i] = yd;
    meanLumDisp += yd;

    sumR6 += r * r * r * r * r * r;
    sumG6 += g * g * g * g * g * g;
    sumB6 += b * b * b * b * b * b;
    if (yd >= 0.985) hiClip++;
    if (yd <= 0.015) shCrush++;

    const mx = Math.max(rD, gD, bD);
    const mn = Math.min(rD, gD, bD);
    sumSat += mx > 1e-4 ? (mx - mn) / mx : 0;
    darkArr[i] = mn;

    if ((i & 1) === 0) {
      const [, a, bb] = linearRgbToOklab(r, g, b);
      const C = Math.hypot(a, bb);
      let hue = (Math.atan2(bb, a) * 180) / Math.PI;
      if (hue < 0) hue += 360;
      sumChroma += C;
      if (C > 0.02) {
        const rad = (hue * Math.PI) / 180;
        sumHueX += Math.cos(rad) * C;
        sumHueY += Math.sin(rad) * C;
        if (C > 0.035 && hue >= 35 && hue <= 105) warmCount++;
        if (C > 0.025 && hue >= 130 && hue <= 270) coolCount++;
        if (C >= 0.035 && C <= 0.17 && hue >= 32 && hue <= 78 && yd > 0.2 && yd < 0.85) {
          skinCount++;
        }
      }
    }
  }
  const sampled = Math.ceil(n / 2);

  // Percentiles
  const sortedDisp = Float32Array.from(lumDisp).sort();
  const pct = (arr: Float32Array, p: number) => arr[Math.min(arr.length - 1, Math.max(0, Math.floor(p * (arr.length - 1))))];
  const d05 = pct(sortedDisp, 0.05);
  const d50 = pct(sortedDisp, 0.5);
  const d95 = pct(sortedDisp, 0.95);
  const d99 = pct(sortedDisp, 0.99);
  const y05 = SRGB_TO_LINEAR[Math.round(d05 * 255)];
  const y50 = SRGB_TO_LINEAR[Math.round(d50 * 255)];
  const y95 = SRGB_TO_LINEAR[Math.round(d95 * 255)];
  const y99 = SRGB_TO_LINEAR[Math.round(d99 * 255)];

  // ---- Shades-of-Gray p=6 illuminant estimate (in linear light) ----
  const eR = Math.pow(sumR6 / n, 1 / 6);
  const eG = Math.pow(sumG6 / n, 1 / 6);
  const eB = Math.pow(sumB6 / n, 1 / 6);
  const geom = Math.cbrt(Math.max(1e-9, eR * eG * eB));
  const warmFrac = warmCount / sampled;
  const coolFrac = coolCount / sampled;

  let strength = 0.36;
  // Golden hour / lantern scenes: a warm cast IS the subject — only nudge it.
  // (Same reason phone cameras use scene detection to keep sunsets warm.)
  if (warmFrac > 0.2) strength *= 0.25;
  // Very dark frames: the WB estimate is noise-dominated — damp it.
  if (meanLumDisp < 0.22) strength *= 0.5;

  const gR = clamp(Math.pow(geom / Math.max(1e-6, eR), strength), 0.75, 1.36);
  const gG = clamp(Math.pow(geom / Math.max(1e-6, eG), strength), 0.75, 1.36);
  const gB = clamp(Math.pow(geom / Math.max(1e-6, eB), strength), 0.75, 1.36);
  const [rawWarmth, rawTint] = gainsToWarmthTint([gR, gG, gB]);
  const wbWarmth = clamp(rawWarmth, -20, 20);
  const wbTint = clamp(rawTint, -9, 9);
  const [ngR, ngG, ngB] = wbGains(wbWarmth, wbTint);
  const wbResidual = Math.max(
    Math.abs(Math.log2(ngR)),
    Math.abs(Math.log2(ngG)),
    Math.abs(Math.log2(ngB))
  );

  // ---- Haze: low percentile of the per-pixel dark channel (encoded) ----
  const dcP05 = pct(darkArr.sort(), 0.05);
  // A hazy frame has a lifted dark channel; a wide tonal spread argues against haze.
  const haze = clamp((dcP05 - 0.035) / 0.3, 0, 1) * clamp(1 - (d95 - d05 - 0.62) / 0.3, 0.2, 1);

  // ---- Noise: Laplacian MAD in flat areas (display luma) ----
  const resp: number[] = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const c = lumDisp[i];
      const l = lumDisp[i - 1];
      const r = lumDisp[i + 1];
      const u = lumDisp[i - w];
      const d = lumDisp[i + w];
      const grad = Math.abs(l - r) + Math.abs(u - d);
      if (grad < 0.045) {
        resp.push(Math.abs(4 * c - l - r - u - d));
      }
    }
  }
  resp.sort((a, b) => a - b);
  const medResp = resp.length > 20 ? resp[Math.floor(resp.length * 0.5)] : 0.004;
  const noiseSigma = medResp / 3.02;

  // ---- Sharpness: mean gradient magnitude on interior pixels ----
  let gradSum = 0;
  let gradCount = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = (lumDisp[i + 1] - lumDisp[i - 1]) * 0.5;
      const gy = (lumDisp[i + w] - lumDisp[i - w]) * 0.5;
      gradSum += Math.hypot(gx, gy);
      gradCount++;
    }
  }
  const sharpnessGrad = gradCount > 0 ? gradSum / gradCount : 0;

  let meanHue = (Math.atan2(sumHueY, sumHueX) * 180) / Math.PI;
  if (meanHue < 0) meanHue += 360;

  return {
    pixelCount: n,
    width: w,
    height: h,
    y05,
    y50,
    y95,
    y99,
    d05,
    d50,
    d95,
    d99,
    spread: d95 - d05,
    hiClipFrac: hiClip / n,
    shCrushFrac: shCrush / n,
    wbGains: [gR, gG, gB],
    wbWarmth,
    wbTint,
    wbResidual,
    warmFrac,
    coolFrac,
    haze,
    darkP05: dcP05,
    noiseSigma,
    sharpnessGrad,
    meanChroma: sumChroma / sampled,
    meanSat: sumSat / n,
    meanHue,
    skinFrac: skinCount / sampled,
  };
}

export interface AutoDevelopPlan {
  adjustments: Partial<Adjustments>;
  develop: {
    dehaze: number;
    sharpen: number;
    denoise: number;
    shoulder: number;
  };
  look: FilmLookId;
  lookIntensity: number;
  report: ShotReport;
  stats: SceneStats;
}

const clampRound = (v: number, lo: number, hi: number) => Math.round(clamp(v, lo, hi));

/** Pure decision layer: scene stats → slider values, look pick, and Shot Report. */
export function planAutoDevelop(
  stats: SceneStats,
  opts: { compositionScore?: number; width?: number; height?: number } = {}
): AutoDevelopPlan {
  const s = stats;
  const compScore = opts.compositionScore && opts.compositionScore > 0 ? opts.compositionScore : 0;

  // ---- Exposure (ETTR in EV stops, anchored on the filmic curve) ----
  const evMid = clamp(Math.log2(0.18 / Math.max(0.004, s.y50)), -1.5, 1.5);
  const hiProtected = smooth(0.004, 0.05, s.hiClipFrac); // clipped frames: no highlight push
  const targetHigh = 1.55 - 0.65 * hiProtected;
  const evHigh = clamp(Math.log2(targetHigh / Math.max(0.03, s.y99)), -1.8, 1.5);
  const evTarget = 0.55 * evMid + 0.45 * evHigh;
  const exposure = clampRound(evTarget * 65, -45, 45);

  // ---- Tone ----
  const contrast = clampRound((0.8 - s.spread) * 52 - s.haze * 14, -14, 26);
  const highlights = clampRound(-(2 + s.hiClipFrac * 330), -42, 0);
  const shadows = clampRound(4 + s.shCrushFrac * 260, 0, 32);
  const clarity = clampRound(2 + (s.spread < 0.62 ? (0.62 - s.spread) * 34 : 0) + s.haze * 14, 0, 16);

  // ---- Colour ----
  const vibrance = clampRound(s.meanSat < 0.3 ? (0.33 - s.meanSat) * 86 : 4, -6, 24);
  const saturation = s.meanSat > 0.62 ? -6 : 0;

  // ---- Develop extras ----
  const dehaze = s.haze > 0.12 ? clampRound((s.haze - 0.08) * 72, 0, 52) : 0;
  const denoise = clampRound(((s.noiseSigma - 0.006) / 0.03) * 72, 0, 62);
  const sharpen = clampRound((0.052 - s.sharpnessGrad) / 0.052 * 70, 0, 42) * (s.noiseSigma > 0.02 ? 0.6 : 1);
  const shoulder = s.hiClipFrac > 0.02 || s.y99 - s.y50 > 0.7 ? 72 : 50;

  // ---- Look pick (pure heuristics, zero tokens) ----
  let look: FilmLookId = 'portra';
  const isNight = s.d50 < 0.34 && s.d05 < 0.06 && (s.warmFrac > 0.08 || s.coolFrac > 0.08);
  if (isNight) look = 'cinestill';
  else if (s.warmFrac > 0.26 && s.coolFrac > 0.08 && s.haze < 0.35) look = 'gold'; // golden hour
  else if (s.coolFrac > 0.3 && s.meanSat > 0.28 && s.spread > 0.45) look = 'velvia';
  else if (s.meanChroma < 0.024 && s.skinFrac < 0.08) look = 'matte';
  else if (s.warmFrac > 0.3 && s.d50 > 0.42) look = 'portra'; // warm interior → skin-safe film
  else if (s.spread < 0.42 && s.meanSat < 0.22) look = 'natural';
  const lookIntensity = look === 'portra' ? 80 : look === 'natural' ? 70 : 75;

  // ---- Scorecard ----
  const exposureScore = clamp(
    100 - Math.abs(s.d50 - 0.46) * 150 - s.hiClipFrac * 100 * 1.6 - s.shCrushFrac * 100 * 1.1,
    0,
    100
  );
  const drScore = clamp(
    Math.pow(clamp(s.spread / 0.78, 0, 1), 0.8) * 100 - s.hiClipFrac * 260 - s.shCrushFrac * 160,
    0,
    100
  );
  const wbScore = clamp(100 - clamp(s.wbResidual / 0.32, 0, 1) * 82, 0, 100);
  const sharpScore = clamp(Math.pow(clamp(s.sharpnessGrad / 0.052, 0, 1.25) / 1.0, 0.62) * 100, 0, 100);
  const noiseScore = clamp(100 - clamp((s.noiseSigma - 0.004) / 0.03, 0, 1) * 88, 0, 100);
  // OKLab chroma averaged over a normal photo measures ~0.03–0.05; muted < 0.022, heavy > 0.085.
  const colorScore = clamp(
    100 - Math.abs(s.meanChroma - 0.048) * 640 - Math.max(0, s.meanSat - 0.62) * 110,
    25,
    100
  );

  const scores: ShotReportScores = {
    exposure: Math.round(exposureScore),
    dynamicRange: Math.round(drScore),
    whiteBalance: Math.round(wbScore),
    sharpness: Math.round(sharpScore),
    noise: Math.round(noiseScore),
    color: Math.round(colorScore),
    composition: compScore > 0 ? Math.round(compScore) : 0,
  };

  const weights: [keyof ShotReportScores, number][] = [
    ['exposure', 0.22],
    ['dynamicRange', 0.13],
    ['whiteBalance', 0.12],
    ['sharpness', 0.17],
    ['noise', 0.11],
    ['color', 0.1],
    ['composition', 0.15],
  ];
  let overallW = 0;
  let overallSum = 0;
  for (const [key, wt] of weights) {
    if (key === 'composition' && compScore <= 0) continue;
    overallSum += scores[key] * wt;
    overallW += wt;
  }
  const overall = Math.round(overallSum / Math.max(1e-6, overallW));

  const headline =
    overall >= 85
      ? 'Technically excellent — this frame is doing the work.'
      : overall >= 70
        ? 'Strong frame. One small adjustment from great.'
        : overall >= 55
          ? 'Solid capture with one clear fix.'
          : 'Rescue frame — Auto-Develop has real work to do.';

  // ---- The single biggest fix: lowest-scoring axis with a coaching line ----
  const fixes: { key: keyof ShotReportScores; score: number; text: string; drill: string }[] = [
    {
      key: 'exposure',
      score: exposureScore,
      text:
        s.hiClipFrac > 0.03
          ? `Protect the highlights: ${(s.hiClipFrac * 100).toFixed(1)}% of pixels are blown out. Tap-meter the brightest important area and pull exposure down ~0.7 EV so lights and sky keep texture.`
          : s.shCrushFrac > 0.04
            ? `Lift the shadows: ${(s.shCrushFrac * 100).toFixed(1)}% of pixels are crushed to black. Meter the midtones and add about +0.5 EV.`
            : s.d50 < 0.4
              ? `Brighten: the frame sits at ${(s.d50 * 100).toFixed(0)}% average brightness. Expose so the midtone lands near 46% — right now it reads dark and flat.`
              : `Ease off the exposure a touch: the midtones sit at ${(s.d50 * 100).toFixed(0)}%. Aim for ~46% and let the filmic shoulder keep the highlights alive.`,
      drill: 'Exposure ladder: same subject, shoot it at −1, 0, +1 EV, then pick the frame that keeps the most highlight texture.',
    },
    {
      key: 'dynamicRange',
      score: drScore,
      text:
        s.spread < 0.42
          ? `The light is flat (tonal spread ${(s.spread * 100).toFixed(0)}%). Flat light is the #1 reason photos look ordinary — turn until the light rakes across the subject from the side, or wait for the golden hour.`
          : `High-contrast scene: highlights and shadows are fighting. Bracket or lower the highlights, or shoot when the sun is lower so the sensor can hold both ends.`,
      drill: 'Side-light hunt: photograph the same subject from 4 compass directions and keep the frame with the strongest light-to-shadow falloff.',
    },
    {
      key: 'whiteBalance',
      score: wbScore,
      text: `Colour cast detected — the scene needs a ${s.wbWarmth > 0 ? 'warmer' : 'cooler'} balance (warmth ${s.wbWarmth > 0 ? '+' : ''}${Math.round(s.wbWarmth)}, tint ${s.wbTint > 0 ? '+' : ''}${Math.round(s.wbTint)}). Auto-Develop has applied a damped Shades-of-Gray correction; find a neutral reference (grey pavement, white paper) to anchor it.`,
      drill: 'White-card drill: put white paper in the frame, shoot, then compare the auto white balance with the paper sampled from the shot.',
    },
    {
      key: 'sharpness',
      score: sharpScore,
      text: `Soft frame (acutance ${(s.sharpnessGrad * 100).toFixed(1)}). Lock focus on the eye or the nearest strong edge, brace your elbows, and keep the shutter at 1/125s or faster (1/focal length).`,
      drill: 'Breath-and-brace: feet shoulder-width, elbows tucked, exhale halfway, then shutter — 10 frames on one still subject, keep the sharpest.',
    },
    {
      key: 'noise',
      score: noiseScore,
      text: `Visible noise (estimated σ ${(s.noiseSigma * 100).toFixed(1)}%). Lower the ISO or add light. Linear-light denoise and grain control are already available in the Develop tab.`,
      drill: 'ISO test: shoot the same dim scene at ISO 400 / 1600 / 6400 and compare the shadows side by side — find your personal ceiling.',
    },
    {
      key: 'color',
      score: colorScore,
      text:
        s.meanChroma < 0.022
          ? `Colour is muted (chroma ${(s.meanChroma * 100).toFixed(1)}). Look for a colour accent — a complementary object, warmer light — or add vibrance in Develop.`
          : s.meanChroma > 0.085
            ? `Colour is heavy-handed (chroma ${(s.meanChroma * 100).toFixed(1)}, saturation ${(s.meanSat * 100).toFixed(0)}%). Pull saturation back so one colour can lead instead of competing.`
            : `Colour is present but not doing much work (chroma ${(s.meanChroma * 100).toFixed(1)}). Give one hue the lead — a warmer light source, a complementary accent, or a nudge in the HSL mixer.`,
      drill: 'One-colour frame: shoot 5 images where a single saturated colour is the only accent against a neutral background.',
    },
  ];
  if (compScore > 0) {
    fixes.push({
      key: 'composition',
      score: compScore,
      text: `Framing is the weak link (composition ${Math.round(compScore)}/100). Put the subject on a third, level the horizon, and cut anything that is not earning its place at the edge of the frame.`,
      drill: 'One-subject rule: 10 frames, one subject each, background clean — no second thing allowed in the frame.',
    });
  }
  fixes.sort((a, b) => a.score - b.score);
  const worst = fixes[0];

  const strengths: string[] = [];
  if (exposureScore >= 82) strengths.push('Exposure is dialled in — midtones bright, highlights intact.');
  if (drScore >= 82) strengths.push('Rich tonal range — deep shadows and clean highlights.');
  if (wbScore >= 85) strengths.push('Colour balance is neutral and clean.');
  if (sharpScore >= 82) strengths.push('Sharp where it counts.');
  if (noiseScore >= 85) strengths.push('Very clean signal — low noise.');
  if (colorScore >= 82) strengths.push('Colour saturation sits in the sweet spot.');
  if (compScore >= 82) strengths.push('Composition is strong — subject placement and balance work.');
  if (strengths.length === 0) strengths.push('Every frame is data — this one tells you exactly what to change next.');

  const report: ShotReport = {
    generatedAt: Date.now(),
    overall,
    scores,
    metrics: {
      medianLuma: s.d50,
      p99Luma: s.d99,
      highlightClipPct: s.hiClipFrac * 100,
      shadowCrushPct: s.shCrushFrac * 100,
      haze: s.haze,
      noiseSigma: s.noiseSigma,
      sharpnessGrad: s.sharpnessGrad,
      wbShift: s.wbGains,
      width: opts.width ?? s.width,
      height: opts.height ?? s.height,
    },
    headline,
    biggestFix: worst.text,
    strengths: strengths.slice(0, 3),
    drill: worst.drill,
  };

  return {
    adjustments: {
      exposure,
      contrast,
      highlights,
      shadows,
      clarity,
      warmth: Math.round(s.wbWarmth),
      tint: Math.round(s.wbTint),
      saturation,
      vibrance,
      fade: 0,
      grain: 0,
      halation: 0,
      lightLeak: 0,
      vignette: 0,
      softness: 0,
    },
    develop: { dehaze, sharpen, denoise, shoulder },
    look,
    lookIntensity,
    report,
    stats: s,
  };
}

/** Draw any image-like source to a small analysis canvas and return its pixels. */
function samplePixels(
  source: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement,
  maxEdge = 384
): { data: Uint8ClampedArray; w: number; h: number; fullW: number; fullH: number } | null {
  const isVideo = typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement;
  const fullW = isVideo
    ? (source as HTMLVideoElement).videoWidth
    : source instanceof HTMLImageElement
      ? source.naturalWidth || source.width
      : source.width;
  const fullH = isVideo
    ? (source as HTMLVideoElement).videoHeight
    : source instanceof HTMLImageElement
      ? source.naturalHeight || source.height
      : source.height;
  if (!fullW || !fullH) return null;
  const scale = Math.min(1, maxEdge / Math.max(fullW, fullH));
  const w = Math.max(16, Math.round(fullW * scale));
  const h = Math.max(16, Math.round(fullH * scale));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h);
  return { data: img.data, w, h, fullW, fullH };
}

/**
 * Browser entry point: analyse a photo and return the full Auto-Develop plan
 * (adjustments + develop sliders + look pick + Shot Report). Zero network calls.
 */
export function runAutoDevelop(
  source: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement,
  opts: {
    compositionScore?: number;
    suggestedFrames?: FrameCandidate[];
    activeFrameId?: string | null;
  } = {}
): AutoDevelopPlan | null {
  const sample = samplePixels(source, 384);
  if (!sample) return null;
  const stats = analyzeScenePixels(sample.data, sample.w, sample.h);

  // Composition score: use the active frame if there is one, else the best suggested frame.
  let comp = opts.compositionScore ?? 0;
  if (!comp && opts.suggestedFrames && opts.suggestedFrames.length > 0) {
    const active = opts.activeFrameId
      ? opts.suggestedFrames.find((f) => f.id === opts.activeFrameId)
      : null;
    comp = active?.score ?? opts.suggestedFrames[0].score;
  }
  return planAutoDevelop(stats, { compositionScore: comp, width: sample.fullW, height: sample.fullH });
}

/** The highest-scoring suggested frame id, or null. */
export function pickBestFrameId(frames: FrameCandidate[] | undefined, activeId?: string | null): string | null {
  if (!frames || frames.length === 0) return null;
  if (activeId && frames.some((f) => f.id === activeId)) return activeId;
  return frames[0].id;
}
