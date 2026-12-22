/**
 * Wave 4 — Roll Report (0 AI tokens, pure).
 *
 * Summarises the user's most recent ≤36 shots: count, average composite, score
 * trend (least-squares over capture time), best/worst frame, a weakness histogram
 * from each stored Shot Report's "biggest fix", the longest run of ≥ 60 scores and
 * one drill picked from a weakness → drill lookup table.
 */
import type { PhotoProject, ShotReport } from '../types';
import { AXIS_LABELS, SCORE_AXES, compositeScore, hasReport, type ScoreAxis } from './culling';

export const ROLL_WINDOW = 36;
export const STREAK_MIN_SCORE = 60;
/** Slopes smaller than this (± points per day) are reported as flat. */
export const TREND_FLAT_EPS = 0.05;

/** Weakness → coaching drill lookup (same drills the Shot Report teaches). */
export const WEAKNESS_DRILLS: Record<ScoreAxis, string> = {
  exposure:
    'Exposure ladder: same subject, shoot it at −1, 0, +1 EV, then pick the frame that keeps the most highlight texture.',
  dynamicRange:
    'Side-light hunt: photograph the same subject from 4 compass directions and keep the frame with the strongest light-to-shadow falloff.',
  whiteBalance:
    'White-card drill: put white paper in the frame, shoot, then compare the auto white balance with the paper sampled from the shot.',
  sharpness:
    'Breath-and-brace: feet shoulder-width, elbows tucked, exhale halfway, then shutter — 10 frames on one still subject, keep the sharpest.',
  noise:
    'ISO test: shoot the same dim scene at ISO 400 / 1600 / 6400 and compare the shadows side by side — find your personal ceiling.',
  color:
    'One-colour frame: shoot 5 images where a single saturated colour is the only accent against a neutral background.',
  composition:
    'One-subject rule: 10 frames, one subject each, background clean — no second thing allowed in the frame.',
};

const WEAKNESS_PATTERNS: [ScoreAxis, RegExp][] = [
  ['composition', /framing|composition/i],
  ['noise', /noise/i],
  ['sharpness', /soft frame|out of focus|sharp|focus/i],
  ['whiteBalance', /colour cast|color cast|white balance/i],
  ['dynamicRange', /flat light|light is flat|high-contrast|contrast|tonal range/i],
  ['color', /colour is|color is|chroma|saturat/i],
  ['exposure', /highlight|shadow|brighten|exposure|mid-?tone|\bev\b/i],
];

/**
 * Map a stored Shot Report to its "biggest fix" weakness category. Uses the
 * biggestFix coaching text first (keyword patterns) and falls back to the lowest
 * scored axis when the text is missing or unrecognised (composition ignored when 0).
 */
export function classifyWeakness(report: ShotReport | null | undefined): ScoreAxis | null {
  if (!report) return null;
  const text = report.biggestFix ?? '';
  for (const [axis, re] of WEAKNESS_PATTERNS) {
    if (re.test(text)) return axis;
  }
  // Fallback: lowest score among known axes.
  const scores = report.scores;
  if (!scores) return null;
  let worst: ScoreAxis | null = null;
  let worstVal = Infinity;
  for (const axis of SCORE_AXES) {
    const v = Number(scores[axis]);
    if (!Number.isFinite(v)) continue;
    if (axis === 'composition' && v <= 0) continue;
    if (v < worstVal) {
      worstVal = v;
      worst = axis;
    }
  }
  return worst;
}

export interface RollBar {
  id: string;
  name: string;
  composite: number;
  createdAt: number;
}

export interface RollFrame {
  id: string;
  name: string;
  composite: number;
}

export interface WeaknessCount {
  axis: ScoreAxis;
  label: string;
  count: number;
}

export interface RollReport {
  totalProjects: number;
  count: number; // projects in the window (last ≤ 36 by createdAt)
  scoredCount: number;
  avgComposite: number | null;
  trendSlopePerDay: number; // composite points per day
  trendDirection: 'up' | 'down' | 'flat';
  best: RollFrame | null;
  worst: RollFrame | null;
  weaknesses: WeaknessCount[]; // sorted by count desc, ties in SCORE_AXES order
  mostCommonWeakness: ScoreAxis | null;
  longestStreak: number; // longest run of consecutive scored frames ≥ STREAK_MIN_SCORE
  drillAxis: ScoreAxis | null;
  drill: string | null;
  bars: RollBar[]; // chronological (oldest → newest)
}

/**
 * Build the Roll Report from the user's projects.
 * - Window: the last ROLL_WINDOW (36) projects sorted by createdAt ascending.
 * - Stats (avg, trend, best/worst, weakness, streak, bars) use scored projects only;
 *   unscored projects (no Shot Report) are counted in `count` but skipped.
 * - `weights` optionally overrides the composite weights (taste model).
 */
export function buildRollReport(
  projects: PhotoProject[],
  weights?: ArrayLike<number> | null
): RollReport {
  // Stable chronological sort (oldest → newest); ties keep input order.
  const sorted = projects
    .map((p, i) => ({ p, i }))
    .sort((a, b) => a.p.createdAt - b.p.createdAt || a.i - b.i)
    .map((x) => x.p);
  const window = sorted.slice(-ROLL_WINDOW);

  const scored: { project: PhotoProject; composite: number }[] = [];
  for (const p of window) {
    if (!hasReport(p)) continue;
    const c = compositeScore(p, weights);
    if (c !== null) scored.push({ project: p, composite: c });
  }

  const report: RollReport = {
    totalProjects: projects.length,
    count: window.length,
    scoredCount: scored.length,
    avgComposite: null,
    trendSlopePerDay: 0,
    trendDirection: 'flat',
    best: null,
    worst: null,
    weaknesses: [],
    mostCommonWeakness: null,
    longestStreak: 0,
    drillAxis: null,
    drill: null,
    bars: [],
  };
  if (scored.length === 0) return report;

  // Average + best/worst.
  let sum = 0;
  let best = scored[0];
  let worst = scored[0];
  for (const s of scored) {
    sum += s.composite;
    if (s.composite > best.composite) best = s;
    if (s.composite < worst.composite) worst = s;
  }
  report.avgComposite = Math.round((sum / scored.length) * 10) / 10;
  report.best = { id: best.project.id, name: best.project.name, composite: best.composite };
  report.worst = { id: worst.project.id, name: worst.project.name, composite: worst.composite };

  // Least-squares trend over capture time (x in days since the earliest scored frame).
  if (scored.length >= 2) {
    const t0 = scored[0].project.createdAt;
    let sx = 0;
    let sy = 0;
    let sxx = 0;
    let sxy = 0;
    for (const s of scored) {
      const x = (s.project.createdAt - t0) / 86_400_000;
      const y = s.composite;
      sx += x;
      sy += y;
      sxx += x * x;
      sxy += x * y;
    }
    const n = scored.length;
    const denom = n * sxx - sx * sx;
    const slope = denom > 1e-12 ? (n * sxy - sx * sy) / denom : 0;
    report.trendSlopePerDay = Math.round(slope * 100) / 100;
    report.trendDirection =
      Math.abs(slope) < TREND_FLAT_EPS ? 'flat' : slope > 0 ? 'up' : 'down';
  }

  // Weakness histogram from stored "biggest fix" categories.
  const counts = new Map<ScoreAxis, number>();
  for (const s of scored) {
    const axis = classifyWeakness(s.project.report);
    if (!axis) continue;
    counts.set(axis, (counts.get(axis) ?? 0) + 1);
  }
  const weaknesses: WeaknessCount[] = [];
  for (const axis of SCORE_AXES) {
    const c = counts.get(axis) ?? 0;
    if (c > 0) weaknesses.push({ axis, label: AXIS_LABELS[axis], count: c });
  }
  weaknesses.sort((a, b) => b.count - a.count || SCORE_AXES.indexOf(a.axis) - SCORE_AXES.indexOf(b.axis));
  report.weaknesses = weaknesses;
  if (weaknesses.length > 0) {
    report.mostCommonWeakness = weaknesses[0].axis;
    report.drillAxis = weaknesses[0].axis;
    report.drill = WEAKNESS_DRILLS[weaknesses[0].axis];
  }

  // Longest streak of consecutive scored frames ≥ STREAK_MIN_SCORE (chronological).
  let run = 0;
  let longest = 0;
  for (const s of scored) {
    if (s.composite >= STREAK_MIN_SCORE) {
      run++;
      if (run > longest) longest = run;
    } else {
      run = 0;
    }
  }
  report.longestStreak = longest;

  report.bars = scored.map((s) => ({
    id: s.project.id,
    name: s.project.name,
    composite: s.composite,
    createdAt: s.project.createdAt,
  }));

  return report;
}
