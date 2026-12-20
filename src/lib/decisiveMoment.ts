/**
 * Decisive Moment — zero-token auto-shutter + burst keeper (pure local math).
 *
 * Three pieces, all deterministic and testable in Node:
 *  1. analyzePixelsQuality  — per-frame quality from a small (≈192 px) live sample:
 *                             median luma, clipping, Laplacian acutance, motion.
 *  2. computeReadiness      — five gates (frame / level / exposure / focus / steady)
 *                             folded into a 0–100 readiness score.
 *  3. stepMoment            — hysteresis state machine: seek → arm (hold) → fire →
 *                             cooldown, with a perceptual dHash duplicate guard.
 *  4. scoreBurst            — scores every frame of a burst, vetoes blurred/clipped
 *                             frames, and picks the keeper.
 *
 * No DOM access here — the viewfinder feeds pixels in from a canvas.
 */

export interface FrameQuality {
  medianLuma: number; // 0..1 display luma
  p95Luma: number; // 0..1
  clipFrac: number; // fraction of pixels at >= 0.985 luma
  crushFrac: number; // fraction of pixels at <= 0.015 luma
  sharpness: number; // mean |Laplacian| of display luma over interior pixels
}

export interface QualitySample {
  quality: FrameQuality;
  luma: Float32Array; // per-pixel display luma (kept for motion / dHash)
  motion: number; // mean |Δluma| vs the previous sample (0 when no previous)
}

/**
 * Measure one frame. `prevLuma` (from the previous call, same dimensions) turns on
 * the motion estimate used by the "steady" gate.
 */
export function analyzePixelsQuality(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  prevLuma?: Float32Array | null
): QualitySample {
  const n = w * h;
  const luma = new Float32Array(n);
  const hist = new Uint32Array(256);
  let clip = 0;
  let crush = 0;

  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const y = (0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2]) / 255;
    luma[i] = y;
    hist[y >= 1 ? 255 : y <= 0 ? 0 : Math.round(y * 255)]++;
    if (y >= 0.985) clip++;
    if (y <= 0.015) crush++;
  }

  // Median + p95 straight from the 256-bin histogram (no sort).
  const half = n >> 1;
  let acc = 0;
  let medianLuma = 0;
  for (let b = 0; b < 256; b++) {
    acc += hist[b];
    if (acc > half) {
      medianLuma = b / 255;
      break;
    }
  }
  const p95Target = Math.floor(n * 0.95);
  acc = 0;
  let p95Luma = 1;
  for (let b = 0; b < 256; b++) {
    acc += hist[b];
    if (acc > p95Target) {
      p95Luma = b / 255;
      break;
    }
  }

  // Acutance: mean |4c − l − r − u − d| over interior pixels.
  let lapSum = 0;
  let cnt = 0;
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      const v = 4 * luma[i] - luma[i - 1] - luma[i + 1] - luma[i - w] - luma[i + w];
      lapSum += v < 0 ? -v : v;
      cnt++;
    }
  }
  const sharpness = cnt > 0 ? lapSum / cnt : 0;

  let motion = 0;
  if (prevLuma && prevLuma.length === n) {
    let s = 0;
    for (let i = 0; i < n; i++) {
      const d = luma[i] - prevLuma[i];
      s += d < 0 ? -d : d;
    }
    motion = s / n;
  }

  return {
    quality: {
      medianLuma,
      p95Luma,
      clipFrac: clip / n,
      crushFrac: crush / n,
      sharpness,
    },
    luma,
    motion,
  };
}

/** 64-bit difference hash (9×8 luminance gradient) used to recognise a static scene. */
export function dHash(luma: Float32Array, w: number, h: number): string {
  const cols = 9;
  const rows = 8;
  const cell = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    const y0 = Math.min(h - 1, Math.floor((r * h) / rows));
    const y1 = Math.max(y0 + 1, Math.floor(((r + 1) * h) / rows));
    for (let c = 0; c < cols; c++) {
      const x0 = Math.min(w - 1, Math.floor((c * w) / cols));
      const x1 = Math.max(x0 + 1, Math.floor(((c + 1) * w) / cols));
      let s = 0;
      let cnt = 0;
      for (let y = y0; y < y1 && y < h; y++) {
        for (let x = x0; x < x1 && x < w; x++) {
          s += luma[y * w + x];
          cnt++;
        }
      }
      cell[r * cols + c] = cnt > 0 ? s / cnt : 0;
    }
  }
  let bits = '';
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols - 1; c++) {
      bits += cell[r * cols + c] > cell[r * cols + c + 1] ? '1' : '0';
    }
  }
  return bits;
}

export function hamming(a: string, b: string): number {
  let d = Math.abs(a.length - b.length);
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) d++;
  return d;
}

/* ------------------------------------------------------------------ */
/* Readiness gates                                                     */
/* ------------------------------------------------------------------ */

/**
 * Thresholds. Acutance (mean |Laplacian| on a ~192 px sample) is resolution
 * dependent — the viewfinder always samples at the same width, and the values
 * below were calibrated on the bundled sample scenes at 192 px.
 */
export const MOMENT_LIMITS = {
  lockMin: 0.72,
  compMin: 55,
  tiltMaxDeg: 1.8,
  horizonMin: 78, // 0..100 (≈ |tilt| ≤ 1.8°)
  clipMax: 0.035,
  crushMax: 0.08,
  medianMin: 0.1,
  medianMax: 0.82,
  sharpMin: 0.035, // 192 px sample: sharp scenes ≈ 0.08–0.10, light blur ≈ 0.028, heavy blur ≈ 0.010
  motionMax: 0.012,
  holdMs: 240, // must stay ready this long before the shutter fires
  cooldownMs: 1400,
  minDHash: 4, // static-scene guard: skip firing if the frame barely changed
} as const;

export type GateKey = 'frame' | 'level' | 'exposure' | 'focus' | 'steady';

export interface ReadinessGate {
  key: GateKey;
  label: string; // short HUD label
  pass: boolean;
  subscore: number; // 0..1
  hint: string; // actionable coach line (or "ok" text when passing)
}

export interface Readiness {
  score: number; // 0..100
  ready: boolean; // every gate passes
  gates: ReadinessGate[];
}

export interface ReadinessInput {
  lock: number; // 0..1 alignment lock (subject centred + filling)
  tiltDeg: number; // detected horizon tilt (signed)
  horizonLevel: number; // 0..100
  compositionScore: number; // 0..100 from the active frame candidate
  quality: FrameQuality;
  motion: number; // 0..1 mean |Δluma| between live samples
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export function computeReadiness(input: ReadinessInput): Readiness {
  const L = MOMENT_LIMITS;
  const q = input.quality;

  // 1) FRAME — subject centred & filling, composition candidate strong
  const framePass = input.lock >= L.lockMin && input.compositionScore >= L.compMin;
  const frameSub = clamp01(Math.min(input.lock / L.lockMin, input.compositionScore / L.compMin));
  const frameHint = framePass
    ? `Frame locked · comp ${Math.round(input.compositionScore)}`
    : input.lock < L.lockMin
      ? 'Move closer / centre the subject in the frame box'
      : 'Reframe — weak composition, try another frame candidate';

  // 2) LEVEL — horizon tilt
  const absTilt = Math.abs(input.tiltDeg);
  const levelPass = absTilt <= L.tiltMaxDeg && input.horizonLevel >= L.horizonMin;
  const levelSub = clamp01(input.horizonLevel / 100);
  const levelHint = levelPass
    ? 'Level'
    : `Tilt ${input.tiltDeg > 0 ? '+' : ''}${input.tiltDeg.toFixed(1)}° — straighten the horizon`;

  // 3) EXPOSURE — clipping, crush, midtone placement
  const clipOver = Math.max(0, q.clipFrac - L.clipMax) / 0.08;
  const crushOver = Math.max(0, q.crushFrac - L.crushMax) / 0.12;
  const medPen =
    q.medianLuma < L.medianMin
      ? (L.medianMin - q.medianLuma) / L.medianMin
      : q.medianLuma > L.medianMax
        ? (q.medianLuma - L.medianMax) / (1 - L.medianMax)
        : 0;
  const exposurePass =
    q.clipFrac <= L.clipMax && q.crushFrac <= L.crushMax && q.medianLuma >= L.medianMin && q.medianLuma <= L.medianMax;
  const exposureSub = clamp01(1 - clipOver * 0.9 - crushOver * 0.7 - medPen * 0.8);
  const exposureHint = exposurePass
    ? 'Exposure balanced'
    : q.clipFrac > L.clipMax
      ? 'Highlights clipping — pull exposure down'
      : q.crushFrac > L.crushMax
        ? 'Shadows crushed — add light'
        : q.medianLuma < L.medianMin
          ? 'Too dark — add light or raise exposure'
          : 'Too bright — pull exposure down';

  // 4) FOCUS — acutance
  const focusPass = q.sharpness >= L.sharpMin;
  const focusSub = clamp01(q.sharpness / (L.sharpMin * 1.5));
  const focusHint = focusPass ? 'Sharp' : 'Soft frame — hold still or tap to focus';

  // 5) STEADY — camera motion between live samples
  const steadyPass = input.motion <= L.motionMax;
  const steadySub = clamp01(1 - input.motion / (L.motionMax * 2.5));
  const steadyHint = steadyPass ? 'Steady' : 'Hold steady…';

  const gates: ReadinessGate[] = [
    { key: 'frame', label: 'FRAME', pass: framePass, subscore: frameSub, hint: frameHint },
    { key: 'level', label: 'LEVEL', pass: levelPass, subscore: levelSub, hint: levelHint },
    { key: 'exposure', label: 'EXPO', pass: exposurePass, subscore: exposureSub, hint: exposureHint },
    { key: 'focus', label: 'FOCUS', pass: focusPass, subscore: focusSub, hint: focusHint },
    { key: 'steady', label: 'STEADY', pass: steadyPass, subscore: steadySub, hint: steadyHint },
  ];

  const score = Math.round(
    100 *
      (0.26 * frameSub + 0.16 * levelSub + 0.2 * exposureSub + 0.2 * focusSub + 0.18 * steadySub)
  );
  const ready = gates.every((g) => g.pass);
  return { score: clamp(score, 0, 100), ready, gates };
}

/* ------------------------------------------------------------------ */
/* Fire state machine                                                  */
/* ------------------------------------------------------------------ */

export type MomentPhase = 'seeking' | 'armed' | 'cooldown';

export interface MomentState {
  phase: MomentPhase;
  holdSince: number | null; // timestamp when the frame first became ready
  cooldownUntil: number;
}

export interface MomentStep {
  state: MomentState;
  fire: boolean;
  phase: MomentPhase;
  progress: number; // 0..1 hold progress (ring fill)
  blocked: boolean; // ready, but the scene is too similar to the last auto shot
}

export function createMomentState(): MomentState {
  return { phase: 'seeking', holdSince: null, cooldownUntil: 0 };
}

/**
 * One tick of the decisive-moment FSM.
 *  - while cooling down → phase 'cooldown'
 *  - ready → arm; once held for `holdMs` → fire (unless the dHash says the scene
 *    has not changed since the last auto shot), then cool down
 *  - not ready → drop back to 'seeking'
 */
export function stepMoment(
  state: MomentState,
  input: { ready: boolean; now: number; dhash?: string | null; lastFireHash?: string | null }
): MomentStep {
  const L = MOMENT_LIMITS;
  const { ready, now } = input;

  if (now < state.cooldownUntil) {
    const progress = clamp01(1 - (state.cooldownUntil - now) / L.cooldownMs);
    return {
      state: { phase: 'cooldown', holdSince: null, cooldownUntil: state.cooldownUntil },
      fire: false,
      phase: 'cooldown',
      progress,
      blocked: false,
    };
  }

  if (!ready) {
    return {
      state: { phase: 'seeking', holdSince: null, cooldownUntil: state.cooldownUntil },
      fire: false,
      phase: 'seeking',
      progress: 0,
      blocked: false,
    };
  }

  const holdSince = state.holdSince ?? now;
  const held = now - holdSince;
  const progress = clamp01(held / L.holdMs);

  if (held >= L.holdMs) {
    const duplicate =
      !!input.dhash &&
      !!input.lastFireHash &&
      hamming(input.dhash, input.lastFireHash) < L.minDHash;
    if (duplicate) {
      // Scene is effectively unchanged since the last auto capture: stay armed, don't fire.
      return {
        state: { phase: 'armed', holdSince, cooldownUntil: state.cooldownUntil },
        fire: false,
        phase: 'armed',
        progress: 1,
        blocked: true,
      };
    }
    return {
      state: { phase: 'cooldown', holdSince: null, cooldownUntil: now + L.cooldownMs },
      fire: true,
      phase: 'cooldown',
      progress: 1,
      blocked: false,
    };
  }

  return {
    state: { phase: 'armed', holdSince, cooldownUntil: state.cooldownUntil },
    fire: false,
    phase: 'armed',
    progress,
    blocked: false,
  };
}

/* ------------------------------------------------------------------ */
/* Burst keeper                                                        */
/* ------------------------------------------------------------------ */

export interface BurstFrameInput {
  quality: FrameQuality;
  offsetMs: number; // ms since shutter press (0 = first frame)
}

export interface BurstScoreResult {
  scores: number[]; // 0..100 composite per frame
  vetoes: (string | null)[]; // 'blur' | 'clipped' | null
  winnerIndex: number;
}

/**
 * Score every frame of a burst independently and pick the keeper.
 *  - 64 % sharpness relative to the sharpest frame in the burst (motion blur kills)
 *  - 36 % exposure (clipping, crush, midtone placement)
 *  - small +2.5 pt tie-break bias toward frames closest to the shutter press
 *  - vetoes: sharpness < 55 % of the burst max → 'blur'; clip > 12 % → 'clipped'
 *  - if every frame is vetoed the highest score still wins (never leaves the user empty-handed)
 */
export function scoreBurst(frames: BurstFrameInput[]): BurstScoreResult {
  const n = frames.length;
  if (n === 0) return { scores: [], vetoes: [], winnerIndex: 0 };

  const maxSharp = Math.max(...frames.map((f) => f.quality.sharpness), 1e-6);
  const scores: number[] = [];
  const vetoes: (string | null)[] = [];

  for (const f of frames) {
    const q = f.quality;
    const sharpScore = clamp01(q.sharpness / (maxSharp * 0.96)) * 100;
    const exposureScore = clamp(
      100 - q.clipFrac * 100 * 3.2 - q.crushFrac * 100 * 1.8 - Math.abs(q.medianLuma - 0.46) * 70,
      0,
      100
    );
    const pressBias = 2.5 * (1 - Math.min(1, Math.abs(f.offsetMs) / 500));
    // base tops out at 97.5 so the press bias still breaks near-ties at the ceiling
    const base = 0.625 * sharpScore + 0.35 * exposureScore;
    scores.push(Math.round(clamp(base + pressBias, 0, 100)));

    const veto = q.sharpness < maxSharp * 0.55 ? 'blur' : q.clipFrac > 0.12 ? 'clipped' : null;
    vetoes.push(veto);
  }

  let winnerIndex = -1;
  let best = -1;
  for (let i = 0; i < n; i++) {
    if (vetoes[i] !== null) continue;
    if (scores[i] > best) {
      best = scores[i];
      winnerIndex = i;
    }
  }
  if (winnerIndex < 0) {
    winnerIndex = 0;
    best = -1;
    for (let i = 0; i < n; i++) {
      if (scores[i] > best) {
        best = scores[i];
        winnerIndex = i;
      }
    }
  }
  return { scores, vetoes, winnerIndex };
}
