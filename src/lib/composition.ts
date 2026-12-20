import type { AspectRatioKey, FrameCandidate, NormalizedRect } from '../types';
import trainedWeights from './trainedWeights.json';

const ANALYSIS_MAX_EDGE = 128;
const PRIME_STOPS_MM = [24, 28, 35, 50, 85];
const BASE_FOCAL_MM = 24;

interface IntegralGrid {
  w: number;
  h: number;
  data: Float64Array;
}

function buildIntegral(src: Float32Array, w: number, h: number): IntegralGrid {
  const stride = w + 1;
  const data = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    const srcRow = y * w;
    const dstRow = (y + 1) * stride;
    const prevRow = y * stride;
    for (let x = 0; x < w; x++) {
      rowSum += src[srcRow + x];
      data[dstRow + x + 1] = data[prevRow + x + 1] + rowSum;
    }
  }
  return { w, h, data };
}

function rectSum(ig: IntegralGrid, x0: number, y0: number, x1: number, y1: number): number {
  const stride = ig.w + 1;
  return (
    ig.data[y1 * stride + x1] -
    ig.data[y0 * stride + x1] -
    ig.data[y1 * stride + x0] +
    ig.data[y0 * stride + x0]
  );
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function iou(a: NormalizedRect, b: NormalizedRect): number {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const inter = ix * iy;
  const union = a.w * a.h + b.w * b.h - inter;
  return union <= 0 ? 0 : inter / union;
}

/** Snap raw crop zoom factor to classic prime stops (24, 28, 35, 50, 85mm). */
export function snapPrimeFocalLength(rect: NormalizedRect, maxZoom = 3.6): {
  focalMm: number;
  zoom: number;
} {
  const rawZoom = Math.min(maxZoom, Math.max(1.0, 1.0 / Math.max(rect.w, rect.h)));
  const eqMm = BASE_FOCAL_MM * rawZoom;
  let best = PRIME_STOPS_MM[0];
  let bestDiff = Infinity;
  for (const mm of PRIME_STOPS_MM) {
    if (mm / BASE_FOCAL_MM > maxZoom) continue;
    const d = Math.abs(mm - eqMm);
    if (d < bestDiff) {
      bestDiff = d;
      best = mm;
    }
  }
  return { focalMm: best, zoom: Math.round((best / BASE_FOCAL_MM) * 100) / 100 };
}

const ASPECT_RATIO_DEFS: { key: Exclude<AspectRatioKey, 'auto'>; ratio: number; label: string }[] = [
  { key: '3:2', ratio: 3 / 2, label: '3:2' },
  { key: '4:5', ratio: 4 / 5, label: '4:5' },
  { key: '1:1', ratio: 1, label: '1:1' },
  { key: '16:9', ratio: 16 / 9, label: '16:9' },
  { key: '9:16', ratio: 9 / 16, label: '9:16' },
];

const THIRDS_POINTS = [
  { x: 1 / 3, y: 1 / 3, name: 'upper-left third' },
  { x: 2 / 3, y: 1 / 3, name: 'upper-right third' },
  { x: 1 / 3, y: 2 / 3, name: 'lower-left third' },
  { x: 2 / 3, y: 2 / 3, name: 'lower-right third' },
];

const GOLDEN_POINTS = [
  { x: 0.382, y: 0.382 },
  { x: 0.618, y: 0.382 },
  { x: 0.382, y: 0.618 },
  { x: 0.618, y: 0.618 },
];

export interface CompositionResult {
  frames: FrameCandidate[];
  analysisMs: number;
  sceneBrightness: number; // 0..1
  sceneSharpness: number; // 0..100
  tiltDeg: number; // detected horizon tilt in degrees (0 = level)
  horizonLevel: number; // 0..100
}

/**
 * Pure on-device mathematical composition analyzer (0 AI tokens):
 * - Sobel gradient magnitude + orientation histogram (horizon/tilt detection)
 * - Integral-image saliency, sharpness, saturation, warmth, clipping
 * - Visual weight & LR/diagonal balance + symmetry torque
 * - Leading-line tangent convergence (|t · v_hat|^2) toward focus point
 * - Upper-third portrait/headroom heuristic
 * - Coarse-to-fine salCapture pruning + Aspect-Aware Soft-NMS
 * - Scored by 12-feature trained linear weights (trainedWeights.json)
 */
export function analyzeComposition(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  aspectFilter: AspectRatioKey = 'auto',
  maxFrames = 6
): CompositionResult {
  const t0 = performance.now();

  const srcW =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth || source.width
        : source.width;
  const srcH =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight || source.height
        : source.height;

  if (!srcW || !srcH) {
    return {
      frames: [],
      analysisMs: 0,
      sceneBrightness: 0.5,
      sceneSharpness: 50,
      tiltDeg: 0,
      horizonLevel: 100,
    };
  }

  const scale = Math.min(1, ANALYSIS_MAX_EDGE / Math.max(srcW, srcH));
  const w = Math.max(32, Math.round(srcW * scale));
  const h = Math.max(32, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  const count = w * h;
  const lum = new Float32Array(count);
  const sat = new Float32Array(count);
  const warmth = new Float32Array(count);
  const clipMask = new Float32Array(count);
  const edge = new Float32Array(count);
  const gxBuf = new Float32Array(count);
  const gyBuf = new Float32Array(count);
  const lap = new Float32Array(count);
  const sal = new Float32Array(count);
  const visualWeight = new Float32Array(count);

  let meanR = 0;
  let meanG = 0;
  let meanB = 0;
  let lumSum = 0;

  for (let i = 0; i < count; i++) {
    const p = i * 4;
    const r = data[p] / 255;
    const g = data[p + 1] / 255;
    const b = data[p + 2] / 255;
    meanR += r;
    meanG += g;
    meanB += b;
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    lum[i] = l;
    lumSum += l;
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    sat[i] = mx > 0.001 ? (mx - mn) / mx : 0;
    warmth[i] = clamp(0.5 + (r - b) * 0.65, 0, 1);
    if (l > 0.96 || l < 0.03) clipMask[i] = 1;
  }

  meanR /= count;
  meanG /= count;
  meanB /= count;
  const meanLum = lumSum / count;

  const colorDiff = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const p = i * 4;
    const dr = data[p] / 255 - meanR;
    const dg = data[p + 1] / 255 - meanG;
    const db = data[p + 2] / 255 - meanB;
    colorDiff[i] = Math.min(1, Math.hypot(dr, dg, db) * 1.45);
  }

  // Sobel edges + gradient orientation histogram for horizon/tilt detection
  // 41 bins covering [-20 deg .. +20 deg] around true horizontal (gy dominant => atan2(gy,gx) near +-90 deg)
  const hBins = new Float32Array(41);
  let totalNearHorizMass = 0;
  let lapSum = 0;
  let maxSal = 0.001;

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const gx =
        -lum[idx - w - 1] + lum[idx - w + 1] -
        2 * lum[idx - 1] + 2 * lum[idx + 1] -
        lum[idx + w - 1] + lum[idx + w + 1];
      const gy =
        -lum[idx - w - 1] - 2 * lum[idx - w] - lum[idx - w + 1] +
        lum[idx + w - 1] + 2 * lum[idx + w] + lum[idx + w + 1];
      gxBuf[idx] = gx;
      gyBuf[idx] = gy;
      const e = Math.min(1, Math.hypot(gx, gy) * 0.65);
      edge[idx] = e;

      // Horizontal line tilt: tangent angle = atan2(gx, -gy)
      if (e > 0.22 && Math.abs(gy) > Math.abs(gx) * 1.4) {
        const tiltRad = Math.atan2(gx, Math.abs(gy));
        const tiltDegPix = (tiltRad * 180) / Math.PI;
        if (Math.abs(tiltDegPix) <= 20) {
          const bin = Math.round(tiltDegPix + 20);
          if (bin >= 0 && bin <= 40) {
            hBins[bin] += e;
            totalNearHorizMass += e;
          }
        }
      }

      const lv = Math.abs(
        4 * lum[idx] - lum[idx - 1] - lum[idx + 1] - lum[idx - w] - lum[idx + w]
      );
      lap[idx] = lv;
      lapSum += lv;

      const lc = Math.abs(lum[idx] - meanLum);
      const s = e * 0.42 + colorDiff[idx] * 0.28 + sat[idx] * 0.16 + lc * 0.14;
      sal[idx] = s;
      if (s > maxSal) maxSal = s;
    }
  }

  for (let i = 0; i < count; i++) {
    const ns = sal[i] / maxSal;
    sal[i] = ns;
    // Visual weight: salient + dark tones + rich saturation feel visually heavier
    visualWeight[i] = 0.55 * ns + 0.25 * (1 - lum[i]) + 0.20 * sat[i];
  }

  // Peak horizon tilt angle from orientation histogram
  let peakIdx = 20;
  let peakVal = 0;
  for (let b = 0; b <= 40; b++) {
    const smoothed = hBins[b] + 0.5 * (hBins[b - 1] ?? 0) + 0.5 * (hBins[b + 1] ?? 0);
    if (smoothed > peakVal) {
      peakVal = smoothed;
      peakIdx = b;
    }
  }
  const hasStrongHorizon = totalNearHorizMass > 2.5;
  const detectedTilt = hasStrongHorizon ? peakIdx - 20 : 0;
  const horizonLevel01 = hasStrongHorizon ? clamp(1 - Math.abs(detectedTilt) / 8.0, 0, 1) : 0.88;

  // Build integral images
  const igSal = buildIntegral(sal, w, h);
  const igWt = buildIntegral(visualWeight, w, h);
  const igLum = buildIntegral(lum, w, h);
  const igEdge = buildIntegral(edge, w, h);
  const igSat = buildIntegral(sat, w, h);
  const igWarm = buildIntegral(warmth, w, h);
  const igClip = buildIntegral(clipMask, w, h);
  const igLap = buildIntegral(lap, w, h);

  const aspectChoices =
    aspectFilter === 'auto'
      ? ASPECT_RATIO_DEFS
      : ASPECT_RATIO_DEFS.filter((d) => d.key === aspectFilter);
  const scales = aspectFilter === 'auto' ? [0.56, 0.72, 0.88] : [0.52, 0.66, 0.8, 0.94];
  const totalSal = Math.max(0.001, rectSum(igSal, 0, 0, w, h));
  const tw = trainedWeights.weights;

  const rawCandidates: (FrameCandidate & { rawRank: number })[] = [];

  for (const ar of aspectChoices) {
    const srcRatio = srcW / srcH;
    for (const sc of scales) {
      let cw: number;
      let ch: number;
      if (ar.ratio >= srcRatio) {
        cw = sc;
        ch = (sc * srcRatio) / ar.ratio;
      } else {
        ch = sc;
        cw = (sc * ar.ratio) / srcRatio;
      }
      if (cw < 0.28 || ch < 0.28 || cw > 1 || ch > 1) continue;

      const winW = Math.max(10, Math.round(cw * w));
      const winH = Math.max(10, Math.round(ch * h));
      const stepX = Math.max(3, Math.round((w - winW) / 6));
      const stepY = Math.max(3, Math.round((h - winH) / 6));
      const xMax = w - winW;
      const yMax = h - winH;

      const xPositions: number[] = [];
      for (let x = 0; x <= xMax; x += stepX) xPositions.push(x);
      if (xPositions[xPositions.length - 1] !== xMax) xPositions.push(xMax);

      const yPositions: number[] = [];
      for (let y = 0; y <= yMax; y += stepY) yPositions.push(y);
      if (yPositions[yPositions.length - 1] !== yMax) yPositions.push(yMax);

      for (const y0 of yPositions) {
        for (const x0 of xPositions) {
          const x1 = x0 + winW;
          const y1 = y0 + winH;
          const area = winW * winH;

          // Coarse-to-fine pruning: skip low-saliency empty crops early
          const winSal = rectSum(igSal, x0, y0, x1, y1);
          const salCapture = winSal / totalSal;
          if (salCapture < 0.28) continue;

          const salDensity = winSal / area;

          // 6x6 grid for centroid, border cleanliness, and visual balance
          const gxCount = 6;
          const gyCount = 6;
          let mass = 0;
          let cxSum = 0;
          let cySum = 0;
          let borderSal = 0;
          let innerSal = 0;
          let wtTotal = 0;
          let wtLeft = 0;
          let wtRight = 0;
          let wtDiagA = 0; // TL + BR
          let wtDiagB = 0; // TR + BL
          let wtCxSum = 0;

          for (let gy = 0; gy < gyCount; gy++) {
            const ry0 = y0 + Math.floor((gy * winH) / gyCount);
            const ry1 = y0 + Math.floor(((gy + 1) * winH) / gyCount);
            const ny = (gy + 0.5) / gyCount;
            for (let gx = 0; gx < gxCount; gx++) {
              const rx0 = x0 + Math.floor((gx * winW) / gxCount);
              const rx1 = x0 + Math.floor(((gx + 1) * winW) / gxCount);
              const nx = (gx + 0.5) / gxCount;

              const cell = rectSum(igSal, rx0, ry0, rx1, ry1);
              mass += cell;
              cxSum += nx * cell;
              cySum += ny * cell;

              const isBorder = gx === 0 || gy === 0 || gx === gxCount - 1 || gy === gyCount - 1;
              if (isBorder) borderSal += cell;
              else innerSal += cell;

              const wCell = rectSum(igWt, rx0, ry0, rx1, ry1);
              wtTotal += wCell;
              wtCxSum += nx * wCell;
              if (nx < 0.5) wtLeft += wCell;
              else wtRight += wCell;
              if ((nx < 0.5 && ny < 0.5) || (nx >= 0.5 && ny >= 0.5)) wtDiagA += wCell;
              else wtDiagB += wCell;
            }
          }

          const focusLocalX = mass > 0 ? cxSum / mass : 0.5;
          const focusLocalY = mass > 0 ? cySum / mass : 0.5;

          // Visual Balance (LR + diagonal + symmetry center-of-mass)
          const eps = 1e-5;
          const lrBal = 1 - Math.abs(wtLeft - wtRight) / (wtTotal + eps);
          const diagBal = 1 - Math.abs(wtDiagA - wtDiagB) / (wtTotal + eps);
          const symBal = 1 - 2 * Math.abs((wtCxSum / (wtTotal + eps)) - 0.5);
          const visualBal01 = clamp(0.6 * lrBal + 0.4 * Math.max(symBal, diagBal), 0, 1);

          // Leading-line convergence toward focus point (sampled stride 2)
          const fx = x0 + focusLocalX * winW;
          const fy = y0 + focusLocalY * winH;
          let leadNum = 0;
          let leadDen = 0;
          for (let yy = y0 + 2; yy < y1 - 2; yy += 2) {
            for (let xx = x0 + 2; xx < x1 - 2; xx += 2) {
              const p = yy * w + xx;
              const em = edge[p];
              if (em < 0.34) continue;
              const gxv = gxBuf[p];
              const gyv = gyBuf[p];
              const gLen = Math.hypot(gxv, gyv);
              if (gLen < 0.01) continue;
              const vx = fx - xx;
              const vy = fy - yy;
              const vLen = Math.hypot(vx, vy);
              if (vLen < 4) continue;
              // Tangent unit vector perpendicular to gradient
              const dot = Math.abs((-gyv * vx + gxv * vy) / (gLen * vLen));
              leadNum += em * dot * dot;
              leadDen += em;
            }
          }
          const leading01 = leadDen > 0.2 ? clamp(leadNum / leadDen, 0, 1) : 0.52;

          // Portrait / upper-third eye-line proxy from saliency centroid
          const eyeScore = clamp(1 - Math.abs(focusLocalY - 0.36) / 0.28, 0, 1);
          const headroomOk = focusLocalY >= 0.16 && focusLocalY <= 0.62 ? 1.0 : 0.55;
          const portraitGeom01 = 0.6 * eyeScore + 0.4 * headroomOk;

          // Rule of Thirds / Golden Ratio alignment
          let bestThirdDist = 1;
          let bestThirdName = 'upper-right third';
          for (const pt of THIRDS_POINTS) {
            const d = Math.hypot(focusLocalX - pt.x, focusLocalY - pt.y);
            if (d < bestThirdDist) {
              bestThirdDist = d;
              bestThirdName = pt.name;
            }
          }
          let bestGoldenDist = 1;
          for (const pt of GOLDEN_POINTS) {
            const d = Math.hypot(focusLocalX - pt.x, focusLocalY - pt.y);
            if (d < bestGoldenDist) bestGoldenDist = d;
          }
          const thirdScore = clamp(1 - Math.min(bestThirdDist, bestGoldenDist) * 2.1, 0, 1);

          // Edge cleanliness & isolation
          const borderRatio = mass > 0 ? borderSal / mass : 0.5;
          const cleanBorder = clamp(1 - Math.max(0, borderRatio - 0.34) * 2.2, 0, 1);
          const subjectIsolation = clamp((innerSal / Math.max(0.001, mass)) * 1.45, 0, 1);
          const captureScore = clamp(salCapture * 1.25 + salDensity * 1.2, 0, 1);

          // Lighting
          const avgLum = rectSum(igLum, x0, y0, x1, y1) / area;
          const clipFrac = rectSum(igClip, x0, y0, x1, y1) / area;
          const exposureScore = clamp(1 - Math.abs(avgLum - 0.48) * 1.9, 0, 1);
          const lightingNum = clamp((exposureScore * 0.65 + (1 - clipFrac * 2.8) * 0.35) * 100, 32, 99);

          // Sharpness
          const avgLap = rectSum(igLap, x0, y0, x1, y1) / area;
          const avgEdge = rectSum(igEdge, x0, y0, x1, y1) / area;
          const sharpNum = clamp((avgLap * 7.8 + avgEdge * 1.35) * 100, 36, 99);

          // Color harmony
          const avgSat = rectSum(igSat, x0, y0, x1, y1) / area;
          const avgWarm = rectSum(igWarm, x0, y0, x1, y1) / area;
          const warmContrast = Math.abs(avgWarm - 0.5) * 2;
          const satHarmony = 1 - Math.abs(avgSat - 0.34) * 1.45;
          const colorNum = clamp((satHarmony * 0.72 + warmContrast * 0.28) * 100, 42, 98);

          const fillEff = clamp(1 - Math.abs(sc - 0.72) * 1.4, 0, 1);

          // 12-feature trained linear composition model
          const modelPred =
            trainedWeights.bias +
            tw.thirdAlignment * thirdScore +
            tw.edgeCleanliness * cleanBorder +
            tw.subjectIsolation * subjectIsolation +
            tw.captureRatio * captureScore +
            tw.exposureBalance * (lightingNum / 100) +
            tw.sharpness * (sharpNum / 100) +
            tw.colorHarmony * (colorNum / 100) +
            tw.fillEfficiency * fillEff +
            tw.horizonLevel * horizonLevel01 +
            tw.visualBalance * visualBal01 +
            tw.leadingLines * leading01 +
            tw.portraitGeom * portraitGeom01;

          const totalScore = clamp(Math.round(modelPred * 100), 40, 99);
          const compNum = clamp(
            Math.round((thirdScore * 0.34 + visualBal01 * 0.26 + leading01 * 0.22 + cleanBorder * 0.18) * 100 + 18),
            42,
            99
          );

          const rect: NormalizedRect = {
            x: x0 / w,
            y: y0 / h,
            w: winW / w,
            h: winH / h,
          };
          const { focalMm, zoom } = snapPrimeFocalLength(rect);

          let tip: string;
          if (hasStrongHorizon && Math.abs(detectedTilt) >= 2.5) {
            tip = `Tilt ${detectedTilt > 0 ? '+' : ''}${detectedTilt}° · straighten horizon (${focalMm}mm)`;
          } else if (leading01 > 0.68 && thirdScore > 0.62) {
            tip = `Leading lines pull to ${bestThirdName} · ${focalMm}mm`;
          } else if (visualBal01 < 0.56) {
            tip = wtLeft > wtRight ? 'Left-heavy weight · shift slightly right' : 'Right-heavy weight · shift slightly left';
          } else if (thirdScore > 0.72 && cleanBorder > 0.68) {
            tip = `Subject locks on ${bestThirdName} · ${focalMm}mm`;
          } else {
            tip = `Balanced ${ar.label} framing · ${focalMm}mm equiv.`;
          }

          rawCandidates.push({
            id: `${ar.key}-${Math.round(x0)}-${Math.round(y0)}-${Math.round(winW)}`,
            rect,
            aspectLabel: ar.label,
            score: totalScore,
            composition: compNum,
            lighting: Math.round(lightingNum),
            sharpness: Math.round(sharpNum),
            color: Math.round(colorNum),
            horizonLevel: Math.round(horizonLevel01 * 100),
            visualBalance: Math.round(visualBal01 * 100),
            leadingLines: Math.round(leading01 * 100),
            tiltDeg: -detectedTilt,
            recommendedFocalMm: focalMm,
            recommendedZoom: zoom,
            tip,
            label: `${ar.label} · ${totalScore}`,
            focusPoint: {
              x: rect.x + focusLocalX * rect.w,
              y: rect.y + focusLocalY * rect.h,
            },
            rawRank: totalScore - (sc > 0.92 ? 1.5 : 0),
          });
        }
      }
    }
  }

  rawCandidates.sort((a, b) => b.rawRank - a.rawRank);

  // Aspect-Aware Soft-NMS: pick top diverse candidate per aspect ratio first, then fill remainder
  const picked: FrameCandidate[] = [];
  const usedAspects = new Set<string>();

  for (const cand of rawCandidates) {
    if (picked.length >= maxFrames) break;
    if (aspectFilter === 'auto' && usedAspects.has(cand.aspectLabel)) continue;
    const tooClose = picked.some((p) => iou(p.rect, cand.rect) > 0.68);
    if (!tooClose) {
      usedAspects.add(cand.aspectLabel);
      const { rawRank: _, ...clean } = cand;
      picked.push(clean);
    }
  }

  if (picked.length < maxFrames) {
    for (const cand of rawCandidates) {
      if (picked.length >= maxFrames) break;
      if (picked.some((p) => p.id === cand.id)) continue;
      const tooClose = picked.some((p) => iou(p.rect, cand.rect) > 0.52);
      if (!tooClose) {
        const { rawRank: _, ...clean } = cand;
        picked.push(clean);
      }
    }
  }

  const roles = ['Hero Frame', 'Alt Crop', 'Tight Study', 'Wide View', 'Story Crop', 'Detail'];
  picked.forEach((f, idx) => {
    f.label = roles[idx] ?? `Frame ${idx + 1}`;
  });

  if (picked.length === 0) {
    picked.push({
      id: 'full-frame',
      rect: { x: 0, y: 0, w: 1, h: 1 },
      aspectLabel: srcW > srcH ? '3:2' : '4:5',
      score: 76,
      composition: 75,
      lighting: 78,
      sharpness: 76,
      color: 75,
      horizonLevel: Math.round(horizonLevel01 * 100),
      visualBalance: 78,
      leadingLines: 52,
      tiltDeg: -detectedTilt,
      recommendedFocalMm: 24,
      recommendedZoom: 1.0,
      tip: 'Full sensor framing · adjust crop manually',
      label: 'Full Frame',
      focusPoint: { x: 0.5, y: 0.5 },
    });
  }

  return {
    frames: picked,
    analysisMs: Math.round(performance.now() - t0),
    sceneBrightness: meanLum,
    sceneSharpness: Math.round(clamp((lapSum / count) * 1400, 18, 99)),
    tiltDeg: -detectedTilt,
    horizonLevel: Math.round(horizonLevel01 * 100),
  };
}

export function computeAlignmentLock(rect: NormalizedRect): number {
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const centerDist = Math.hypot(cx - 0.5, cy - 0.5);
  const fillScore = Math.min(1, (rect.w * rect.h) / 0.58);
  const align = clamp(1 - centerDist * 2.4, 0, 1);
  return clamp(align * 0.65 + fillScore * 0.35, 0, 1);
}
