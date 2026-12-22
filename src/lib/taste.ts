/**
 * Wave 4 — Taste learning (0 AI tokens, pure + localStorage).
 *
 * The user's taste is a 7-axis weight vector over the Shot Report scores
 * (exposure, dynamicRange, whiteBalance, sharpness, noise, color, composition).
 * A "Train your taste" session shows a handful of similar-scoring pairs; each tap
 * (or ←/→ key) is one logistic-regression step on the feature difference:
 *
 *   d = xA − xB;  p = σ(w·d);  w += lr · (y − p) · d / 100;   y = 1 when A was preferred
 *
 * The /100 turns the 0..100 sub-score difference into a fraction of full scale, which
 * keeps the step sized for weights that live on the simplex (sum = 1); without it a
 * single confident-but-wrong tap overshoots and slams weights into the zero clamp.
 * Weights are clamped ≥ 0 after every step and renormalized to sum 1 at the end of
 * each session. Persisted at localStorage `sightline.taste.v1`.
 */
import type { PhotoProject } from '../types';
import { SCORE_AXES, compositeScore, hasReport, normalizeWeights, scoreVector } from './culling';

export const TASTE_STORAGE_KEY = 'sightline.taste.v1';
export const TASTE_LR = 0.15;
export const SESSION_SIZE = 5;

export interface TasteModel {
  w: Float64Array; // length 7, non-negative
  sessions: number;
  comparisons: number;
  updatedAt: number;
}

interface MinimalStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function browserStorage(): MinimalStorage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function createTasteModel(): TasteModel {
  const w = new Float64Array(SCORE_AXES.length);
  w.fill(1 / SCORE_AXES.length);
  return { w, sessions: 0, comparisons: 0, updatedAt: 0 };
}

export function cloneTasteModel(m: TasteModel): TasteModel {
  return { w: new Float64Array(m.w), sessions: m.sessions, comparisons: m.comparisons, updatedAt: m.updatedAt };
}

/** True once at least one training session has finished (weights are meaningful). */
export function isTasteTrained(m: TasteModel): boolean {
  return m.sessions > 0;
}

/** Parse a persisted taste model; anything malformed returns a fresh model. */
export function parseTaste(raw: string | null): TasteModel {
  if (!raw) return createTasteModel();
  try {
    const obj = JSON.parse(raw) as { w?: unknown; sessions?: unknown; comparisons?: unknown; updatedAt?: unknown };
    if (!obj || !Array.isArray(obj.w) || obj.w.length !== SCORE_AXES.length) return createTasteModel();
    // normalizeWeights clamps negatives / non-finite values and forces sum = 1.
    const w = normalizeWeights(obj.w as number[]);
    const sessions = Math.max(0, Math.floor(Number(obj.sessions) || 0));
    const comparisons = Math.max(0, Math.floor(Number(obj.comparisons) || 0));
    const updatedAt = Number(obj.updatedAt) || 0;
    return { w, sessions, comparisons, updatedAt };
  } catch {
    return createTasteModel();
  }
}

export function serializeTaste(m: TasteModel): string {
  return JSON.stringify({
    w: Array.from(m.w),
    sessions: m.sessions,
    comparisons: m.comparisons,
    updatedAt: m.updatedAt,
  });
}

export function loadTaste(storage: MinimalStorage | null = browserStorage()): TasteModel {
  if (!storage) return createTasteModel();
  try {
    return parseTaste(storage.getItem(TASTE_STORAGE_KEY));
  } catch {
    return createTasteModel();
  }
}

export function saveTaste(m: TasteModel, storage: MinimalStorage | null = browserStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(TASTE_STORAGE_KEY, serializeTaste(m));
  } catch {
    // storage full / disabled — taste simply stays in memory for this session
  }
}

export function resetTaste(storage: MinimalStorage | null = browserStorage()): TasteModel {
  const fresh = createTasteModel();
  if (storage) {
    try {
      storage.removeItem(TASTE_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  return fresh;
}

/* ------------------------------------------------------------------ */
/* Logistic update                                                     */
/* ------------------------------------------------------------------ */

export function sigmoid(z: number): number {
  if (z >= 0) return 1 / (1 + Math.exp(-z));
  const e = Math.exp(z);
  return e / (1 + e);
}

/**
 * Preference probability p = σ(w·(a − b)) that the user prefers A over B.
 * `a` and `b` are 7-axis score vectors in SCORE_AXES order.
 */
export function tasteProbability(w: ArrayLike<number>, a: ArrayLike<number>, b: ArrayLike<number>): number {
  let z = 0;
  for (let i = 0; i < SCORE_AXES.length; i++) z += (w[i] || 0) * ((a[i] || 0) - (b[i] || 0));
  return sigmoid(Math.max(-30, Math.min(30, z)));
}

/** Sub-scores are 0..100; dividing the gradient by this keeps each step stable. */
export const TASTE_SCORE_SCALE = 100;

/**
 * One logistic-regression step: d = a − b; p = σ(w·d); y = 1 if A was preferred;
 * w' = clamp(w + lr·(y − p)·d / 100, 0, ∞). NOT renormalized (normalize at session end).
 */
export function applyComparison(
  w: ArrayLike<number>,
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  winner: 'a' | 'b',
  lr = TASTE_LR
): Float64Array {
  const p = tasteProbability(w, a, b);
  const y = winner === 'a' ? 1 : 0;
  const next = new Float64Array(SCORE_AXES.length);
  const step = (lr * (y - p)) / TASTE_SCORE_SCALE;
  for (let i = 0; i < SCORE_AXES.length; i++) {
    const wi = Number(w[i]) || 0;
    const di = (Number(a[i]) || 0) - (Number(b[i]) || 0);
    next[i] = Math.max(0, wi + step * di);
  }
  return next;
}

export interface TasteOutcome {
  a: Float64Array; // 7-axis vector of the left image
  b: Float64Array; // 7-axis vector of the right image
  winner: 'a' | 'b';
}

/** Apply every comparison in a session, then normalize w to sum 1 and bump counters. */
export function applySession(model: TasteModel, outcomes: TasteOutcome[], now = Date.now()): TasteModel {
  let w: Float64Array = new Float64Array(model.w);
  for (const o of outcomes) w = applyComparison(w, o.a, o.b, o.winner);
  w = normalizeWeights(w);
  return {
    w,
    sessions: model.sessions + (outcomes.length > 0 ? 1 : 0),
    comparisons: model.comparisons + outcomes.length,
    updatedAt: outcomes.length > 0 ? now : model.updatedAt,
  };
}

/* ------------------------------------------------------------------ */
/* Pair selection                                                      */
/* ------------------------------------------------------------------ */

/** Small deterministic PRNG (mulberry32) so pair selection is reproducible per seed. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface TastePair {
  aId: string;
  bId: string;
  compA: number;
  compB: number;
}

/** Difficulty scale (points): pairs within ~12 composite points keep ≥ half weight. */
export const PAIR_DIFF_SCALE = 12;

/**
 * Pick up to `count` distinct pairs from scored projects, biased toward pairs with
 * similar composite scores (near-ties are the most informative comparisons).
 * Weighted sampling without replacement; left/right side is randomized per pair.
 * Deterministic for a given `seed`.
 */
export function pickPairs(
  projects: PhotoProject[],
  weights?: ArrayLike<number> | null,
  count = SESSION_SIZE,
  seed = 1
): TastePair[] {
  const rng = mulberry32(seed);
  const scored = projects
    .filter(hasReport)
    .map((p) => ({ id: p.id, comp: compositeScore(p, weights) }))
    .filter((x): x is { id: string; comp: number } => x.comp !== null);
  // Stable order so the result depends only on the project set + seed.
  scored.sort((a, b) => a.id.localeCompare(b.id));
  const pool: { a: number; b: number; w: number }[] = [];
  for (let i = 0; i < scored.length; i++) {
    for (let j = i + 1; j < scored.length; j++) {
      const diff = Math.abs(scored[i].comp - scored[j].comp);
      const k = diff / PAIR_DIFF_SCALE;
      pool.push({ a: i, b: j, w: 1 / (1 + k * k) });
    }
  }
  const picked: TastePair[] = [];
  const n = Math.min(Math.max(0, Math.floor(count)), pool.length);
  for (let p = 0; p < n; p++) {
    let total = 0;
    for (const c of pool) total += c.w;
    if (total <= 0) break;
    let r = rng() * total;
    let idx = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      r -= pool[i].w;
      if (r <= 0) {
        idx = i;
        break;
      }
    }
    const chosen = pool.splice(idx, 1)[0];
    let left = scored[chosen.a];
    let right = scored[chosen.b];
    if (rng() < 0.5) [left, right] = [right, left];
    picked.push({ aId: left.id, bId: right.id, compA: left.comp, compB: right.comp });
  }
  return picked;
}

/** 7-axis vector for a scored project (zeros if missing). */
export function projectVector(project: PhotoProject): Float64Array {
  if (!project.report) return new Float64Array(SCORE_AXES.length);
  return scoreVector(project.report.scores);
}

/** Axis indices sorted by weight desc (ties keep SCORE_AXES order). */
export function rankedAxes(w: ArrayLike<number>): number[] {
  return SCORE_AXES.map((_, i) => i).sort((i, j) => (w[j] || 0) - (w[i] || 0) || i - j);
}
