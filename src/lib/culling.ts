/**
 * Wave 4 — Roll culling, duplicate clustering and today's best (0 AI tokens, pure).
 *
 * Everything here is ADVISORY and computed: tiers and keeper suggestions are never
 * stored on the project and never hide or delete a photo.
 */
import type { PhotoProject, ShotReportScores } from '../types';
import { dHash, hamming } from './decisiveMoment';

/* ------------------------------------------------------------------ */
/* Composite score                                                     */
/* ------------------------------------------------------------------ */

/** Order of the 7 Shot Report axes = order of the taste weight vector. */
export const SCORE_AXES = [
  'exposure',
  'dynamicRange',
  'whiteBalance',
  'sharpness',
  'noise',
  'color',
  'composition',
] as const;
export type ScoreAxis = (typeof SCORE_AXES)[number];

/** Human labels for each axis (used by the Roll Report + taste trainer). */
export const AXIS_LABELS: Record<ScoreAxis, string> = {
  exposure: 'Exposure',
  dynamicRange: 'Light & contrast',
  whiteBalance: 'White balance',
  sharpness: 'Sharpness',
  noise: 'Noise',
  color: 'Colour',
  composition: 'Composition',
};

/**
 * Default composite weights — identical to the Shot Report `overall` weights in
 * autoDevelop.ts (exposure .22, dynamicRange .13, whiteBalance .12, sharpness .17,
 * noise .11, color .10, composition .15). Sum = 1.
 */
export const DEFAULT_WEIGHTS: Float64Array = new Float64Array([0.22, 0.13, 0.12, 0.17, 0.11, 0.1, 0.15]);

/**
 * Normalize any weight vector over the 7 axes: non-finite → 0, negative → 0,
 * sum forced to 1. All-zero / missing input falls back to the uniform vector.
 */
export function normalizeWeights(weights?: ArrayLike<number> | null): Float64Array {
  const w = new Float64Array(SCORE_AXES.length);
  if (weights && weights.length >= SCORE_AXES.length) {
    let sum = 0;
    for (let i = 0; i < SCORE_AXES.length; i++) {
      const v = Number(weights[i]);
      const c = Number.isFinite(v) && v > 0 ? v : 0;
      w[i] = c;
      sum += c;
    }
    if (sum > 0) {
      for (let i = 0; i < SCORE_AXES.length; i++) w[i] /= sum;
      return w;
    }
  }
  for (let i = 0; i < SCORE_AXES.length; i++) w[i] = 1 / SCORE_AXES.length;
  return w;
}

/** Weight vector from a project's Shot Report scores, in SCORE_AXES order. */
export function scoreVector(scores: ShotReportScores): Float64Array {
  return new Float64Array([
    scores.exposure,
    scores.dynamicRange,
    scores.whiteBalance,
    scores.sharpness,
    scores.noise,
    scores.color,
    scores.composition,
  ]);
}

/** True when the project has a usable Shot Report (scores object with finite numbers). */
export function hasReport(project: Pick<PhotoProject, 'report'>): project is Pick<PhotoProject, 'report'> & {
  report: NonNullable<PhotoProject['report']>;
} {
  const r = project.report;
  if (!r || !r.scores) return false;
  return SCORE_AXES.some((a) => Number.isFinite(r.scores[a]));
}

/**
 * Composite score (0..100) for a project from its stored Shot Report sub-scores.
 * - Returns null when the project has no Shot Report.
 * - `composition` is skipped when unknown (score <= 0), matching how the Shot Report
 *   computes `overall` (the remaining weights are renormalized over active axes).
 * - With no `weights` argument this equals `report.overall` for well-formed reports.
 */
export function compositeScore(
  project: Pick<PhotoProject, 'report'>,
  weights?: ArrayLike<number> | null
): number | null {
  const report = project.report;
  if (!report || !report.scores) return null;
  const base = weights && weights.length >= SCORE_AXES.length ? weights : DEFAULT_WEIGHTS;
  let sum = 0;
  let wSum = 0;
  for (let i = 0; i < SCORE_AXES.length; i++) {
    const axis = SCORE_AXES[i];
    const value = Number(report.scores[axis]);
    if (!Number.isFinite(value)) continue;
    if (axis === 'composition' && value <= 0) continue;
    const w = Math.max(0, Number(base[i]) || 0);
    if (w === 0) continue;
    sum += value * w;
    wSum += w;
  }
  if (wSum <= 0) return null;
  return Math.round(sum / wSum);
}

/* ------------------------------------------------------------------ */
/* Triage                                                              */
/* ------------------------------------------------------------------ */

export type TriageTier = 'hero' | 'review' | 'keep';

/** Triage only switches on once the roll has enough scored frames to be meaningful. */
export const TRIAGE_MIN_SCORED = 5;
/** Top 20% of scored frames (at least 1) are heroes. */
export const HERO_FRACTION = 0.2;
/** Bottom 30% of scored frames are flagged for review. */
export const REVIEW_FRACTION = 0.3;

export interface RankedProject {
  id: string;
  composite: number;
  createdAt: number;
}

/**
 * Rank projects by composite (desc). Ties are broken by capture date, newest first;
 * remaining ties keep input order (stable). Unscored projects are dropped.
 */
export function rankProjects(
  projects: PhotoProject[],
  weights?: ArrayLike<number> | null
): RankedProject[] {
  const ranked: (RankedProject & { order: number })[] = [];
  projects.forEach((p, order) => {
    const c = compositeScore(p, weights);
    if (c !== null) ranked.push({ id: p.id, composite: c, createdAt: p.createdAt, order });
  });
  ranked.sort((a, b) => b.composite - a.composite || b.createdAt - a.createdAt || a.order - b.order);
  return ranked.map(({ id, composite, createdAt }) => ({ id, composite, createdAt }));
}

/**
 * Advisory triage tiers for the roll: id → 'hero' | 'keep' | 'review'.
 * Only computed when there are at least TRIAGE_MIN_SCORED (5) scored projects;
 * otherwise returns an empty map. Top 20% (min 1) = hero, bottom 30% = review,
 * the rest are keep. Never stored on the project.
 */
export function triage(
  projects: PhotoProject[],
  weights?: ArrayLike<number> | null
): Record<string, TriageTier> {
  const ranked = rankProjects(projects, weights);
  const n = ranked.length;
  const out: Record<string, TriageTier> = {};
  if (n < TRIAGE_MIN_SCORED) return out;
  const heroCount = Math.max(1, Math.floor(n * HERO_FRACTION));
  const reviewCount = Math.floor(n * REVIEW_FRACTION);
  ranked.forEach((r, i) => {
    out[r.id] = i < heroCount ? 'hero' : i >= n - reviewCount ? 'review' : 'keep';
  });
  return out;
}

/* ------------------------------------------------------------------ */
/* Duplicate clustering                                                */
/* ------------------------------------------------------------------ */

/** 64-bit difference hash of a luma image (9×8 grid of left>right comparisons). */
export function dHash64(luma: Float32Array, w: number, h: number): string {
  return dHash(luma, w, h);
}

/** Hamming distance between two 64-bit dHash strings. */
export function hamming64(a: string, b: string): number {
  return hamming(a, b);
}

export interface DuplicateItem {
  id: string;
  hash: string; // 64-bit dHash string
  score: number; // composite score used to suggest the keeper
  createdAt?: number;
}

export interface DuplicateCluster {
  members: string[]; // ids, best score first
  keeperId: string; // advisory suggestion: highest composite (ties → newest, then first)
}

/**
 * Group near-identical frames (dHash Hamming distance ≤ maxHamming) with union-find.
 * Returns only clusters with 2+ members, sorted by cluster size desc. The suggested
 * keeper is the member with the highest composite. Advisory only.
 */
export function clusterDuplicates(items: DuplicateItem[], maxHamming = 6): DuplicateCluster[] {
  const n = items.length;
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (x: number): number => {
    let r = x;
    while (parent[r] !== r) r = parent[r];
    while (parent[x] !== r) {
      const next = parent[x];
      parent[x] = r;
      x = next;
    }
    return r;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (hamming(items[i].hash, items[j].hash) <= maxHamming) union(i, j);
    }
  }
  const groups = new Map<number, DuplicateItem[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    const g = groups.get(r);
    if (g) g.push(items[i]);
    else groups.set(r, [items[i]]);
  }
  const clusters: DuplicateCluster[] = [];
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    g.sort(
      (a, b) =>
        b.score - a.score ||
        (b.createdAt ?? 0) - (a.createdAt ?? 0) ||
        items.indexOf(a) - items.indexOf(b)
    );
    clusters.push({ members: g.map((x) => x.id), keeperId: g[0].id });
  }
  clusters.sort((a, b) => b.members.length - a.members.length);
  return clusters;
}

/* ------------------------------------------------------------------ */
/* Today's best                                                        */
/* ------------------------------------------------------------------ */

/** True when two timestamps fall on the same local calendar day. */
export function sameLocalDay(a: number, b: number): boolean {
  const da = new Date(a);
  const db = new Date(b);
  return (
    da.getFullYear() === db.getFullYear() && da.getMonth() === db.getMonth() && da.getDate() === db.getDate()
  );
}

export interface BestItem {
  id: string;
  composite: number;
}

/** Top 3 scored projects captured on `now`'s local calendar day, best first. */
export function bestToday(
  projects: PhotoProject[],
  now: number | Date = Date.now(),
  weights?: ArrayLike<number> | null,
  limit = 3
): BestItem[] {
  const nowMs = now instanceof Date ? now.getTime() : now;
  if (!Number.isFinite(nowMs)) return [];
  const out: (BestItem & { createdAt: number })[] = [];
  for (const p of projects) {
    if (!Number.isFinite(p.createdAt) || !sameLocalDay(p.createdAt, nowMs)) continue;
    const c = compositeScore(p, weights);
    if (c === null) continue;
    out.push({ id: p.id, composite: c, createdAt: p.createdAt });
  }
  out.sort((a, b) => b.composite - a.composite || b.createdAt - a.createdAt);
  return out.slice(0, Math.max(0, limit)).map(({ id, composite }) => ({ id, composite }));
}
