/**
 * Verification harness for Wave 4 — Roll Report, culling and taste learning.
 * Pure logic, no DOM.
 * Run: npx rolldown scripts/verify_roll.ts -f esm -p node -o scripts/_verify/verify_roll.mjs && node scripts/_verify/verify_roll.mjs
 */
import type { PhotoProject, ShotReport, ShotReportScores } from '../src/types';
import {
  AXIS_LABELS,
  DEFAULT_WEIGHTS,
  SCORE_AXES,
  bestToday,
  clusterDuplicates,
  compositeScore,
  dHash64,
  hamming64,
  normalizeWeights,
  rankProjects,
  sameLocalDay,
  triage,
  type ScoreAxis,
} from '../src/lib/culling';
import {
  TASTE_STORAGE_KEY,
  applyComparison,
  applySession,
  createTasteModel,
  isTasteTrained,
  loadTaste,
  mulberry32,
  parseTaste,
  pickPairs,
  projectVector,
  rankedAxes,
  resetTaste,
  saveTaste,
  tasteProbability,
} from '../src/lib/taste';
import {
  ROLL_WINDOW,
  WEAKNESS_DRILLS,
  buildRollReport,
  classifyWeakness,
} from '../src/lib/rollReport';

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (!cond) failures++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? `  [${detail}]` : ''}`);
}
const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) <= eps;

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */
const FIX_TEXT: Record<ScoreAxis, string> = {
  exposure: 'Protect the highlights: 5.0% of pixels are blown out. Tap-meter the brightest important area.',
  dynamicRange: 'The light is flat (tonal spread 30%). Flat light is the #1 reason photos look ordinary.',
  whiteBalance: 'Colour cast detected — the scene needs a warmer balance (warmth +18, tint +3).',
  sharpness: 'Soft frame (acutance 1.4). Lock focus on the eye or the nearest strong edge.',
  noise: 'Visible noise (estimated σ 4.2%). Lower the ISO or add light.',
  color: 'Colour is muted (chroma 2.1). Look for a colour accent.',
  composition: 'Framing is the weak link (composition 42/100). Put the subject on a third.',
};

const BASE_SCORES: ShotReportScores = {
  exposure: 70,
  dynamicRange: 70,
  whiteBalance: 70,
  sharpness: 70,
  noise: 70,
  color: 70,
  composition: 70,
};

function weightedOverall(scores: ShotReportScores, weights: ArrayLike<number> = DEFAULT_WEIGHTS): number {
  let s = 0;
  let w = 0;
  SCORE_AXES.forEach((axis, i) => {
    if (axis === 'composition' && scores.composition <= 0) return;
    s += scores[axis] * weights[i];
    w += weights[i];
  });
  return Math.round(s / w);
}

let uid = 0;
function mk(
  id: string,
  createdAt: number,
  opts: { scores?: Partial<ShotReportScores> | null; fix?: string; name?: string } = {}
): PhotoProject {
  const scores: ShotReportScores = { ...BASE_SCORES, ...(opts.scores ?? {}) };
  const report: ShotReport | null =
    opts.scores === null
      ? null
      : {
          generatedAt: createdAt,
          overall: weightedOverall(scores),
          scores,
          metrics: {
            medianLuma: 0.46,
            p99Luma: 0.9,
            highlightClipPct: 0,
            shadowCrushPct: 0,
            haze: 0.1,
            noiseSigma: 0.01,
            sharpnessGrad: 0.04,
            wbShift: [1, 1, 1],
            width: 1024,
            height: 683,
          },
          headline: 'headline',
          biggestFix: opts.fix ?? '',
          strengths: [],
          drill: '',
        };
  return {
    id: `${id}-${uid++}`,
    createdAt,
    name: opts.name ?? id,
    sourceDataUrl: '',
    thumbDataUrl: '',
    width: 1024,
    height: 683,
    specs: { camera: '', lens: '', focalLength: '', aperture: '', shutter: '', iso: '', date: '' },
    edit: {} as PhotoProject['edit'],
    suggestedFrames: [],
    activeFrameId: null,
    report,
  } as PhotoProject;
}

const DAY = 86_400_000;
const T0 = new Date(2026, 11, 10, 9, 0, 0).getTime(); // local time, 10 Dec 2026

/* ================================================================== */
/* 4.1 Composite score                                                 */
/* ================================================================== */
{
  check('SCORE_AXES has the 7 Shot Report axes in order', SCORE_AXES.join(',') === 'exposure,dynamicRange,whiteBalance,sharpness,noise,color,composition');
  check('DEFAULT_WEIGHTS sum to 1', near(Array.from(DEFAULT_WEIGHTS).reduce((a, b) => a + b, 0), 1, 1e-12));

  const samples: Partial<ShotReportScores>[] = [
    {},
    { exposure: 91, sharpness: 55, composition: 44, dynamicRange: 63 },
    { exposure: 50, noise: 30, color: 88, whiteBalance: 61 },
    { exposure: 100, dynamicRange: 0, whiteBalance: 33, sharpness: 12, noise: 99, color: 47, composition: 81 },
  ];
  let allMatch = true;
  for (const s of samples) {
    const p = mk('c', T0, { scores: s });
    if (compositeScore(p) !== p.report!.overall) allMatch = false;
  }
  check('default compositeScore equals the stored Shot Report overall', allMatch);

  // Composition unknown (0) → skipped and remaining weights renormalized like autoDevelop.
  const noComp = mk('nc', T0, { scores: { composition: 0, exposure: 80, sharpness: 60 } });
  check(
    'composition ≤ 0 is excluded and remaining weights renormalized',
    compositeScore(noComp) === noComp.report!.overall && compositeScore(noComp) !== Math.round((80 * 0.22 + 60 * 0.17 + 70 * 0.46) / 1.0),
    `composite=${compositeScore(noComp)} overall=${noComp.report!.overall}`
  );

  check('no Shot Report → null composite', compositeScore(mk('none', T0, { scores: null })) === null);

  // Custom weight vector: only sharpness.
  const onlySharp = new Float64Array([0, 0, 0, 1, 0, 0, 0]);
  const pSharp = mk('s', T0, { scores: { sharpness: 37 } });
  check('weights override: sharpness-only weights return the sharpness score', compositeScore(pSharp, onlySharp) === 37);

  // Unnormalized weights are fine (weighted average), negative weights respected as 0.
  const raw = [3, 3, 3, 3, 3, 3, 3];
  check('unnormalized uniform weights give the plain mean', compositeScore(mk('m', T0, { scores: { exposure: 90, dynamicRange: 60 } }), raw) === Math.round((90 + 60 + 70 * 5) / 7));
  check('negative weights are treated as zero', compositeScore(mk('neg', T0, { scores: { exposure: 100, sharpness: 20, composition: 40 } }), [-5, 0, 0, 1, 0, 0, 0]) === 20);

  // normalizeWeights.
  const unif = normalizeWeights(null);
  check('normalizeWeights(null) → uniform 1/7', Array.from(unif).every((v) => near(v, 1 / 7, 1e-12)));
  const z = normalizeWeights([0, 0, 0, 0, 0, 0, 0]);
  check('normalizeWeights(all zero) → uniform', Array.from(z).every((v) => near(v, 1 / 7, 1e-12)));
  const mixed = normalizeWeights([2, -1, 2, Number.NaN, 0, 0, 0]);
  check(
    'normalizeWeights clamps negatives/NaN and forces sum 1',
    Array.from(mixed).reduce((a, b) => a + b, 0) === 1 || near(Array.from(mixed).reduce((a, b) => a + b, 0), 1, 1e-12),
    Array.from(mixed).map((v) => v.toFixed(3)).join(',')
  );
  check('normalizeWeights([2,-1,2,NaN,0,0,0]) → [.5,0,.5,0,0,0,0]', near(mixed[0], 0.5) && mixed[1] === 0 && near(mixed[2], 0.5) && mixed[3] === 0);
}

/* ================================================================== */
/* 4.1 Triage                                                          */
/* ================================================================== */
{
  const roster = (n: number, scored = n): PhotoProject[] => {
    const out: PhotoProject[] = [];
    for (let i = 0; i < n; i++) {
      const iso = i < scored; // scores descending with index
      out.push(
        mk(`p${i}`, T0 + i * DAY, {
          scores: iso ? { exposure: 96 - i * 4, dynamicRange: 96 - i * 4, whiteBalance: 96 - i * 4, sharpness: 96 - i * 4, noise: 96 - i * 4, color: 96 - i * 4, composition: 96 - i * 4 } : null,
        })
      );
    }
    return out;
  };
  const countTiers = (m: Record<string, string>) => {
    const c = { hero: 0, keep: 0, review: 0 };
    for (const v of Object.values(m)) c[v as keyof typeof c]++;
    return c;
  };

  check('triage: 0 projects → empty map', Object.keys(triage([])).length === 0);
  const four = roster(4);
  check('triage: 4 scored projects → empty map (below the 5 threshold)', Object.keys(triage(four)).length === 0);
  const five = roster(5);
  check('triage: 5 unscored projects → empty map', Object.keys(triage(roster(5, 0))).length === 0);
  const t5 = triage(five);
  const c5 = countTiers(t5);
  check('triage: 5 scored → 1 hero / 3 keep / 1 review', c5.hero === 1 && c5.keep === 3 && c5.review === 1, JSON.stringify(c5));
  check('triage: best score is hero, worst is review', t5[five[0].id] === 'hero' && t5[five[4].id] === 'review' && t5[five[2].id] === 'keep');
  check('triage: result is a plain id→tier map, not stored on projects', !('tier' in (five[0] as object)) && typeof t5[five[0].id] === 'string');

  const t10 = triage(roster(10));
  const c10 = countTiers(t10);
  check('triage: 10 scored → 2 hero / 5 keep / 3 review', c10.hero === 2 && c10.keep === 5 && c10.review === 3, JSON.stringify(c10));
  const t7 = triage(roster(7));
  const c7 = countTiers(t7);
  check('triage: 7 scored → 1 hero / 4 keep / 2 review (floor boundaries)', c7.hero === 1 && c7.keep === 4 && c7.review === 2, JSON.stringify(c7));

  // Ties broken by date (newest first).
  const topTie = { exposure: 99, dynamicRange: 99, whiteBalance: 99, sharpness: 99, noise: 99, color: 99, composition: 99 };
  const tie = [
    mk('old', T0, { scores: topTie }),
    mk('new', T0 + 5 * DAY, { scores: topTie }),
    ...roster(4),
  ];
  const ranked = rankProjects(tie);
  check('ties broken by capture date (newest first) and input order after that', ranked[0].id === tie[1].id && ranked[1].id === tie[0].id, ranked.map((r) => r.id.slice(0, 3)).join(','));
  const tTie = triage(tie);
  check('tie at the top → newer frame gets hero, older stays keep', tTie[tie[1].id] === 'hero' && tTie[tie[0].id] === 'keep', `${tTie[tie[1].id]}/${tTie[tie[0].id]}`);
  // Two tied best frames both become heroes when the hero quota is 2 (10 scored → 2 heroes).
  const tie10 = [mk('older', T0, { scores: topTie }), mk('newer', T0 + 5 * DAY, { scores: topTie }), ...roster(8)];
  const tTie10 = triage(tie10);
  check('tie at the top with 2 hero slots → both tied frames are heroes', tTie10[tie10[1].id] === 'hero' && tTie10[tie10[0].id] === 'hero', `${tTie10[tie10[1].id]}/${tTie10[tie10[0].id]}`);

  // Unscored projects are excluded gracefully.
  const mixed = [...roster(3, 3), mk('u1', T0 + 9 * DAY, { scores: null }), mk('u2', T0 + 10 * DAY, { scores: null }), mk('u3', T0 + 11 * DAY, { scores: null })];
  check('3 scored + 3 unscored → no triage', Object.keys(triage(mixed)).length === 0);
  const mixed5 = [...roster(5, 5), mk('u1', T0 + 9 * DAY, { scores: null })];
  const tMixed = triage(mixed5);
  check('unscored project has no tier and does not change counts', !(mixed5[5].id in tMixed) && countTiers(tMixed).hero === 1 && countTiers(tMixed).review === 1);

  // All-equal scores still produce deterministic tiers.
  const equal = Array.from({ length: 10 }, (_, i) => mk(`e${i}`, T0 + i * DAY, { scores: {} }));
  const tEq = triage(equal);
  const cEq = countTiers(tEq);
  check('all-equal scores: tiers still assigned by the date tie-break', cEq.hero === 2 && cEq.keep === 5 && cEq.review === 3 && tEq[equal[9].id] === 'hero' && tEq[equal[0].id] === 'review');

  // Taste weights change ranking.
  const tasteWeights = new Float64Array([0, 0, 0, 1, 0, 0, 0]); // sharpness only
  const two = [
    mk('exp', T0, { scores: { exposure: 95, sharpness: 30 } }),
    mk('shp', T0 + DAY, { scores: { exposure: 40, sharpness: 92 } }),
  ];
  const fourMore = roster(4).map((p, i) => mk(`x${i}`, T0 + (i + 2) * DAY, { scores: null }));
  const rk = rankProjects([...two, ...fourMore], tasteWeights);
  check('taste weights override the ranking (sharp frame wins)', rk[0].id === two[1].id && rk[0].composite === 92 && rk[1].composite === 30);
}

/* ================================================================== */
/* 4.2 Duplicate clustering                                            */
/* ================================================================== */
{
  // dHash64 sanity on synthetic luma.
  const grad = (w: number, h: number, f: (x: number, y: number) => number) => {
    const l = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) l[y * w + x] = f(x, y);
    return l;
  };
  const leftBright = dHash64(grad(32, 32, (x) => (x < 16 ? 200 : 50)), 32, 32);
  const rightBright = dHash64(grad(32, 32, (x) => (x < 16 ? 50 : 200)), 32, 32);
  const leftBright2 = dHash64(grad(24, 24, (x) => (x < 12 ? 190 : 40)), 24, 24);
  check('dHash64 produces a 64-bit string', leftBright.length === 64 && /^[01]+$/.test(leftBright));
  check('dHash64: identical structure at another resolution → distance 0', hamming64(leftBright, leftBright2) === 0);
  // A mirrored step edge moves the single left>right transition from column 3 to column 4 in each row → 2 bits/row × 8 rows.
  check('dHash64: mirrored step edge differs on every row (distance 16)', hamming64(leftBright, rightBright) === 16, `d=${hamming64(leftBright, rightBright)}`);

  // Hamming helper: construct synthetic hashes.
  const h = (bits: number) => '1'.repeat(bits) + '0'.repeat(64 - bits);
  const A = h(0), A2 = h(3), B = h(20), B2 = h(24), C = h(40);
  // distances: A-A2=3, A-B=20, A2-B=17, B-B2=4, others > 6
  const items = [
    { id: 'A', hash: A, score: 71, createdAt: 1 },
    { id: 'A2', hash: A2, score: 88, createdAt: 2 },
    { id: 'B', hash: B, score: 80, createdAt: 3 },
    { id: 'B2', hash: B2, score: 65, createdAt: 4 },
    { id: 'C', hash: C, score: 99, createdAt: 5 },
    { id: 'A3', hash: '0'.repeat(64), score: 60, createdAt: 0 }, // same as A
  ];
  // A3 has distance 0 from A, 3 from A2 → joins A cluster.
  const clusters = clusterDuplicates(items);
  const byMember = (id: string) => clusters.find((c) => c.members.includes(id));
  const cA = byMember('A')!;
  const cB = byMember('B')!;
  check('planted duplicates: A/A2/A3 form one cluster, B/B2 another, C singleton', !!cA && !!cB && cA.members.length === 3 && cB.members.length === 2 && !byMember('C'), JSON.stringify(clusters));
  check('suggested keeper = highest composite in the cluster', cA.keeperId === 'A2' && cB.keeperId === 'B');
  check('members sorted best composite first', cA.members.join(',') === 'A2,A,A3' && cB.members.join(',') === 'B,B2');
  const strict = clusterDuplicates(items, 2);
  check('maxHamming=2: only A/A3 (dist 0) cluster; B/B2 (dist 4) split; A2 singleton', strict.length === 1 && strict[0].members.sort().join(',') === 'A,A3');

  // Transitive chain via union-find.
  const chain = [
    { id: 'X', hash: h(0), score: 60 },
    { id: 'Y', hash: h(5), score: 70 },
    { id: 'Z', hash: h(10), score: 80 },
  ];
  const cc = clusterDuplicates(chain);
  check('union-find is transitive: X~Y (5) and Y~Z (5) merge X,Y,Z though X~Z is 10', cc.length === 1 && cc[0].members.length === 3 && cc[0].keeperId === 'Z');
  check('no duplicates → empty cluster list', clusterDuplicates([{ id: 'a', hash: h(0), score: 1 }, { id: 'b', hash: h(40), score: 2 }]).length === 0);
  check('empty input → no clusters', clusterDuplicates([]).length === 0);
}

/* ================================================================== */
/* 4.3 Today's Best 3                                                  */
/* ================================================================== */
{
  const now = new Date(2026, 11, 20, 15, 30, 0).getTime();
  const today = (h: number) => new Date(2026, 11, 20, h, 0, 0).getTime();
  const yesterday = new Date(2026, 11, 19, 23, 59, 0).getTime();
  const tomorrow = new Date(2026, 11, 21, 0, 1, 0).getTime();
  const mkScore = (id: string, ts: number, v: number, scored = true) =>
    mk(id, ts, { scores: scored ? { exposure: v, dynamicRange: v, whiteBalance: v, sharpness: v, noise: v, color: v, composition: v } : null });

  check('sameLocalDay: 00:01 and 23:59 same day, adjacent days differ', sameLocalDay(today(0) + 60_000, today(23) + 59 * 60_000) && !sameLocalDay(yesterday, today(0)) && !sameLocalDay(now, tomorrow));

  const projects = [
    mkScore('y1', yesterday, 99),
    mkScore('t1', today(8), 71),
    mkScore('t2', today(9), 93),
    mkScore('t3', today(10), 80),
    mkScore('t4', today(11), 65),
    mkScore('t5', today(12), 88),
    mkScore('t6', today(13), 90, false), // unscored today — ignored
    mkScore('tm1', tomorrow, 100),
  ];
  const bt = bestToday(projects, now);
  check('bestToday: top 3 of today in descending composite (ignores other days + unscored)', bt.length === 3 && bt[0].id.startsWith('t2-') && bt[1].id.startsWith('t5-') && bt[2].id.startsWith('t3-') && bt.every((b) => !b.id.startsWith('y1') && !b.id.startsWith('tm1') && !b.id.startsWith('t6')), bt.map((b) => `${b.id.split('-')[0]}:${b.composite}`).join(','));
  check('bestToday: fewer than 3 today → returns what exists', bestToday(projects.slice(0, 2), now).length === 1);
  check('bestToday: no shots today → empty', bestToday(projects, new Date(2026, 11, 25).getTime()).length === 0);
  check('bestToday: accepts a Date for `now`', bestToday(projects, new Date(now)).length === 3);
  const tieToday = [mkScore('a', today(8), 80), mkScore('b', today(9), 80), mkScore('c', today(10), 80), mkScore('d', today(11), 80)];
  const btTie = bestToday(tieToday, now);
  check('bestToday: ties broken by newer capture first', btTie.map((b) => b.id.split('-')[0]).join(',') === 'd,c,b');
}

/* ================================================================== */
/* 4.4 Taste learning                                                  */
/* ================================================================== */
{
  const fresh = createTasteModel();
  check('createTasteModel: 7 weights, each 1/7, sum 1, untrained', fresh.w.length === 7 && Array.from(fresh.w).every((v) => near(v, 1 / 7, 1e-12)) && fresh.sessions === 0 && !isTasteTrained(fresh));

  // Storage round-trip on a mock localStorage.
  const mem = new Map<string, string>();
  const mock = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  };
  check('loadTaste with empty storage → fresh model', loadTaste(mock).sessions === 0);
  const trained: ReturnType<typeof createTasteModel> = { w: new Float64Array([0.3, 0.05, 0.05, 0.3, 0.05, 0.05, 0.2]), sessions: 3, comparisons: 15, updatedAt: 123 };
  saveTaste(trained, mock);
  check('saveTaste writes to sightline.taste.v1', mem.has(TASTE_STORAGE_KEY) && JSON.parse(mem.get(TASTE_STORAGE_KEY)!).sessions === 3);
  const loaded = loadTaste(mock);
  check('loadTaste round-trips weights/counters', loaded.sessions === 3 && loaded.comparisons === 15 && loaded.updatedAt === 123 && Array.from(loaded.w).every((v, i) => near(v, trained.w[i], 1e-12)));
  check('parseTaste: malformed JSON → fresh; wrong length → fresh', parseTaste('{oops').sessions === 0 && parseTaste(JSON.stringify({ w: [1, 2], sessions: 9 })).sessions === 0);
  const neg = parseTaste(JSON.stringify({ w: [-1, 2, 0, 0, 0, 0, 0], sessions: 1, comparisons: 5, updatedAt: 5 }));
  check('parseTaste clamps negatives and normalizes', neg.w[0] === 0 && near(neg.w[1], 1, 1e-12));
  saveTaste(trained, mock);
  const reset = resetTaste(mock);
  check('resetTaste clears storage and returns uniform untrained model', !mem.has(TASTE_STORAGE_KEY) && reset.sessions === 0 && Array.from(reset.w).every((v) => near(v, 1 / 7, 1e-12)));

  // Logistic update, hand-computed.
  const w0 = fresh.w;
  const a = new Float64Array([80, 70, 70, 70, 70, 70, 70]);
  const b = new Float64Array([70, 70, 70, 70, 70, 70, 70]);
  const p = tasteProbability(w0, a, b);
  const expectedP = 1 / (1 + Math.exp(-10 / 7));
  check('tasteProbability = σ(w·(a−b))', near(p, expectedP, 1e-12), `p=${p.toFixed(6)}`);
  const w1 = applyComparison(w0, a, b, 'a');
  const step = (0.15 * (1 - expectedP) * 10) / 100;
  check('applyComparison: preferred A → weight on the differing axis rises by lr·(1−p)·d/100', near(w1[0], 1 / 7 + step, 1e-12) && near(w1[3], 1 / 7, 1e-12), `w0=${w1[0].toFixed(5)}`);
  const w2 = applyComparison(w0, a, b, 'b');
  check('applyComparison: preferred B → weight on the differing axis falls (and stays positive)', near(w2[0], 1 / 7 - (0.15 * expectedP * 10) / 100, 1e-12) && w2[0] > 0, `w0=${w2[0].toFixed(5)}`);
  // Clamp at zero: a large difference against the preferred frame would push the weight below 0.
  const lowW = new Float64Array([0.001, 1, 0, 0, 0, 0, 0]).map((v) => v / 1.001);
  const wClamp = applyComparison(lowW, new Float64Array([0, 0, 0, 0, 0, 0, 0]), new Float64Array([100, 0, 0, 0, 0, 0, 0]), 'a');
  check('applyComparison clamps weights at 0 (never negative)', wClamp[0] === 0, `raw=${(lowW[0] - (0.15 * 0.5 * 100) / 100).toFixed(4)}`);
  // Non-finite safety.
  check('applyComparison with NaN vector keeps weights finite and ≥ 0', Array.from(applyComparison(w0, new Float64Array([NaN, 0, 0, 0, 0, 0, 0]), b, 'a')).every((v) => Number.isFinite(v) && v >= 0));

  // Session normalization + counters.
  const wPre = new Float64Array([0.9, 0.9, 0.1, 0.1, 0.1, 0.1, 0.1]);
  const s1 = applySession({ w: wPre, sessions: 0, comparisons: 0, updatedAt: 0 }, [{ a, b, winner: 'a' }, { a: b, b: a, winner: 'b' }], 777);
  const s1sum = Array.from(s1.w).reduce((x, y) => x + y, 0);
  check('applySession normalizes to sum 1 and bumps counters/timestamp', near(s1sum, 1, 1e-12) && s1.sessions === 1 && s1.comparisons === 2 && s1.updatedAt === 777 && isTasteTrained(s1), `sum=${s1sum}`);
  const s0 = applySession(fresh, []);
  check('applySession with zero outcomes leaves counters/sessions untouched', s0.sessions === 0 && s0.comparisons === 0 && s0.updatedAt === 0);

  // pickPairs: determinism + distinct pairs + similarity bias.
  const scoredProjects = (n: number, seed: number) => {
    const rng = mulberry32(seed);
    const out: PhotoProject[] = [];
    for (let i = 0; i < n; i++) {
      const v = (lo: number, hi: number) => Math.round(lo + rng() * (hi - lo));
      out.push(
        mk(`q${String(i).padStart(2, '0')}`, T0 + i * DAY, {
          name: `q${i}`,
          scores: {
            exposure: v(40, 100),
            dynamicRange: v(40, 100),
            whiteBalance: v(40, 100),
            sharpness: v(40, 100),
            noise: v(40, 100),
            color: v(40, 100),
            composition: v(40, 100),
          },
        })
      );
    }
    return out;
  };
  const pool = scoredProjects(14, 4242);
  const pairsA = pickPairs(pool, null, 5, 123);
  const pairsB = pickPairs(pool, null, 5, 123);
  check('pickPairs is deterministic for a given seed', JSON.stringify(pairsA) === JSON.stringify(pairsB));
  check('pickPairs returns 5 distinct pairs (no repeated unordered pair)', pairsA.length === 5 && new Set(pairsA.map((p) => [p.aId, p.bId].sort().join('|'))).size === 5 && new Set(pairsA.flatMap((p) => [p.aId, p.bId])).size <= 10);
  const pairsC = pickPairs(pool, null, 5, 999);
  check('pickPairs: a different seed explores a different set of pairs', JSON.stringify(pairsA) !== JSON.stringify(pairsC));
  check('pickPairs: fewer than 2 scored → []', pickPairs([pool[0]], null, 5, 1).length === 0 && pickPairs([mk('u', T0, { scores: null })], null, 5, 1).length === 0);
  check('pickPairs: asks for more pairs than exist → all available pairs once', pickPairs(pool.slice(0, 3), null, 5, 1).length === 3);
  // Similarity bias: far-apart scores draw fewer pairs than near-equal scores.
  const flat = Array.from({ length: 8 }, (_, i) => mk(`f${i}`, T0 + i * DAY, { scores: { exposure: 50 + (i % 2) * 4, dynamicRange: 50 + (i % 2) * 4, whiteBalance: 50 + (i % 2) * 4, sharpness: 50 + (i % 2) * 4, noise: 50 + (i % 2) * 4, color: 50 + (i % 2) * 4, composition: 50 + (i % 2) * 4 } }));
  const wide = Array.from({ length: 8 }, (_, i) => mk(`w${i}`, T0 + i * DAY, { scores: { exposure: 30 + i * 10, dynamicRange: 30 + i * 10, whiteBalance: 30 + i * 10, sharpness: 30 + i * 10, noise: 30 + i * 10, color: 30 + i * 10, composition: 30 + i * 10 } }));
  const meanGap = (projs: PhotoProject[]) => {
    let sum = 0;
    let n = 0;
    for (let s = 1; s <= 300; s++) {
      const pr = pickPairs(projs, null, 1, s)[0];
      sum += Math.abs(pr.compA - pr.compB);
      n++;
    }
    return sum / n;
  };
  const gapFlat = meanGap(flat);
  const gapWide = meanGap(wide);
  // Not a hard threshold — wide pool has larger raw gaps, but the chosen gaps must be far below the pool mean.
  const widePoolMean = (() => {
    const comps = wide.map((p) => compositeScore(p)!);
    let s = 0, n = 0;
    for (let i = 0; i < comps.length; i++) for (let j = i + 1; j < comps.length; j++) { s += Math.abs(comps[i] - comps[j]); n++; }
    return s / n;
  })();
  check('pickPairs favours similar composites over the pool average', gapWide < widePoolMean * 0.75, `wide picked gap ${gapWide.toFixed(1)} vs pool mean ${widePoolMean.toFixed(1)}; flat pool gap ${gapFlat.toFixed(1)}`);

  // Synthetic oracle: always prefers the frame that is sharper + better composed.
  const oracleProjects = (seed: number) => {
    const rng = mulberry32(seed);
    const r = () => Math.round(35 + rng() * 65);
    return Array.from({ length: 16 }, (_, i) =>
      mk(`o${String(i).padStart(2, '0')}`, T0 + i * DAY, {
        scores: { exposure: r(), dynamicRange: r(), whiteBalance: r(), sharpness: r(), noise: r(), color: r(), composition: r() },
      })
    );
  };
  const runOracle = (nSessions: number) => {
    const projs = oracleProjects(20261220);
    let model = createTasteModel();
    for (let s = 0; s < nSessions; s++) {
      const pairs = pickPairs(projs, model.w, 5, 1000 + s);
      const outcomes = pairs.map((pr) => {
        const pa = projs.find((p) => p.id === pr.aId)!;
        const pb = projs.find((p) => p.id === pr.bId)!;
        const va = projectVector(pa);
        const vb = projectVector(pb);
        // Oracle: sharpness (idx 3) + composition (idx 6) decide.
        const da = va[3] + va[6];
        const db = vb[3] + vb[6];
        return { a: va, b: vb, winner: (da >= db ? 'a' : 'b') as 'a' | 'b' };
      });
      model = applySession(model, outcomes, 1000 + s);
    }
    return model;
  };
  const m30 = runOracle(30);
  const m30b = runOracle(30);
  const order = rankedAxes(m30.w);
  const sum30 = Array.from(m30.w).reduce((x, y) => x + y, 0);
  check('oracle after 30 sessions: weights stay non-negative and normalized', Array.from(m30.w).every((v) => v >= 0 && Number.isFinite(v)) && near(sum30, 1, 1e-9), `sum=${sum30.toFixed(12)}`);
  check(
    'oracle after 30 sessions: sharpness + composition are the top two weights and dominate',
    (order[0] === 3 || order[0] === 6) && (order[1] === 3 || order[1] === 6) && m30.w[3] > 0.18 && m30.w[6] > 0.18 && m30.w[3] + m30.w[6] > 0.5,
    `w=[${Array.from(m30.w).map((v) => v.toFixed(3)).join(', ')}] top=${AXIS_LABELS[SCORE_AXES[order[0]]]},${AXIS_LABELS[SCORE_AXES[order[1]]]}`
  );
  check('oracle run is fully deterministic (same seeds → identical weights)', Array.from(m30.w).every((v, i) => near(v, m30b.w[i], 1e-15)) && m30.sessions === 30 && m30.comparisons === 150);
  check('rankedAxes sorts by weight desc', rankedAxes(m30.w).length === 7 && rankedAxes(m30.w).every((v, i, arr) => i === 0 || m30.w[arr[i - 1]] >= m30.w[v]));
  check('mulberry32 deterministic and in [0,1)', (() => { const a = mulberry32(7); const b = mulberry32(7); for (let i = 0; i < 50; i++) { const x = a(); if (x !== b() || x < 0 || x >= 1) return false; } return true; })());
  check('projectVector returns 7 scores; zero vector when unscored', projectVector(pool[0]).length === 7 && Array.from(projectVector(mk('u', T0, { scores: null }))).every((v) => v === 0));
}

/* ================================================================== */
/* 4.5 Roll report                                                     */
/* ================================================================== */
{
  const empty = buildRollReport([]);
  check('roll report: empty roll is fully empty and safe', empty.count === 0 && empty.scoredCount === 0 && empty.avgComposite === null && empty.best === null && empty.worst === null && empty.trendSlopePerDay === 0 && empty.trendDirection === 'flat' && empty.mostCommonWeakness === null && empty.drill === null && empty.longestStreak === 0 && empty.bars.length === 0 && empty.weaknesses.length === 0);

  const single = mk('one', T0, { scores: { exposure: 66, sharpness: 40 }, fix: FIX_TEXT.sharpness });
  const r1 = buildRollReport([single]);
  check('roll report: single project → avg = composite, best = worst, no trend', r1.count === 1 && r1.scoredCount === 1 && r1.avgComposite === single.report!.overall && r1.best?.id === single.id && r1.worst?.id === single.id && r1.trendSlopePerDay === 0 && r1.trendDirection === 'flat');
  check('roll report: single project → weakness + drill mapped', r1.mostCommonWeakness === 'sharpness' && r1.drill === WEAKNESS_DRILLS.sharpness && r1.weaknesses.length === 1 && r1.weaknesses[0].count === 1 && r1.longestStreak === 1);

  // Planted roll: rising scores with mixed weakness texts, including a short dip below 60.
  const vals = [62, 58, 64, 70, 68, 76, 80, 84, 86, 90];
  const fixes: ScoreAxis[] = [
    'composition',
    'composition',
    'whiteBalance',
    'composition',
    'exposure',
    'composition',
    'noise',
    'sharpness',
    'dynamicRange',
    'color',
  ];
  const roll = vals.map((v, i) =>
    mk(`r${i}`, T0 + i * DAY, {
      name: `Roll ${i}`,
      fix: FIX_TEXT[fixes[i]],
      scores: { exposure: v, dynamicRange: v, whiteBalance: v, sharpness: v, noise: v, color: v, composition: v },
    })
  );
  const rr = buildRollReport(roll);
  const avg = Math.round((vals.reduce((x, y) => x + y, 0) / vals.length) * 10) / 10;
  check('roll report: count/scoredCount/avgComposite', rr.count === 10 && rr.scoredCount === 10 && rr.avgComposite === avg, `avg=${rr.avgComposite} expected=${avg}`);
  check('roll report: best and worst identified', rr.best?.id === roll[9].id && rr.best?.composite === 90 && rr.worst?.id === roll[1].id && rr.worst?.composite === 58);
  check('roll report: rising trend has positive slope and direction up', rr.trendSlopePerDay > 0 && rr.trendDirection === 'up', `slope=${rr.trendSlopePerDay} pts/day`);
  // Least-squares closed form check: x = 0..9 days, y = vals.
  const n = 10;
  const sx = 45, sxx = 285, sy = vals.reduce((a, b) => a + b, 0), sxy = vals.reduce((a, b, i) => a + b * i, 0);
  const expectSlope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
  check('roll report: slope matches least-squares to 2 decimals', near(rr.trendSlopePerDay, Math.round(expectSlope * 100) / 100, 1e-9), `${rr.trendSlopePerDay} vs ${expectSlope.toFixed(3)}`);
  check('roll report: weakness histogram counts + sort', rr.weaknesses[0].axis === 'composition' && rr.weaknesses[0].count === 4 && rr.weaknesses.length === 7 && rr.weaknesses.slice(1).every((w) => w.count === 1), rr.weaknesses.map((w) => `${w.axis}:${w.count}`).join(' '));
  check('roll report: most common weakness + drill recommendation', rr.mostCommonWeakness === 'composition' && rr.drillAxis === 'composition' && rr.drill === WEAKNESS_DRILLS.composition);
  // Streak: 62 (1), 58 (0), 64,70,68,76,80,84,86,90 → run of 8.
  check('roll report: longest streak ≥ 60', rr.longestStreak === 8, `streak=${rr.longestStreak}`);
  check('roll report: bars are chronological and match composites', rr.bars.length === 10 && rr.bars[0].id === roll[0].id && rr.bars[9].id === roll[9].id && rr.bars.every((b, i) => b.composite === vals[i]));

  // Falling trend.
  const falling = [...roll].reverse().map((p, i) => ({ ...p, id: `f${i}`, createdAt: T0 + i * DAY }));
  const rf = buildRollReport(falling);
  check('roll report: falling scores → negative slope, direction down', rf.trendSlopePerDay < 0 && rf.trendDirection === 'down', `slope=${rf.trendSlopePerDay}`);

  // Flat scores.
  const flatRoll = Array.from({ length: 6 }, (_, i) => mk(`fl${i}`, T0 + i * DAY, { scores: {} }));
  const rflat = buildRollReport(flatRoll);
  check('roll report: equal scores on different days → slope 0, flat', rflat.trendSlopePerDay === 0 && rflat.trendDirection === 'flat');

  // Below-60 only → streak 0.
  const lowRoll = Array.from({ length: 4 }, (_, i) => mk(`lo${i}`, T0 + i * DAY, { scores: { exposure: 45, dynamicRange: 45, whiteBalance: 45, sharpness: 45, noise: 45, color: 45, composition: 45 }, fix: FIX_TEXT.noise }));
  const rlow = buildRollReport(lowRoll);
  check('roll report: all below 60 → streak 0, drill still given', rlow.longestStreak === 0 && rlow.mostCommonWeakness === 'noise' && rlow.drill === WEAKNESS_DRILLS.noise);

  // Window of 36: 40 projects → newest 36 only.
  const forty = Array.from({ length: 40 }, (_, i) => mk(`w${i}`, T0 + i * DAY, { scores: { exposure: 40 + i, dynamicRange: 40 + i, whiteBalance: 40 + i, sharpness: 40 + i, noise: 40 + i, color: 40 + i, composition: 40 + i }, fix: FIX_TEXT.color }));
  const r40 = buildRollReport(forty.slice().reverse()); // input order must not matter
  check(`roll report: window is the last ${ROLL_WINDOW} projects by date`, r40.count === 36 && r40.totalProjects === 40 && r40.bars.length === 36 && r40.bars[0].id === forty[4].id && r40.bars[35].id === forty[39].id && r40.best?.composite === 79 && r40.worst?.composite === 44, `count=${r40.count} best=${r40.best?.composite} worst=${r40.worst?.composite}`);

  // Missing reports are skipped in stats but counted.
  const mixed = [mk('s1', T0, { scores: { exposure: 82, dynamicRange: 82, whiteBalance: 82, sharpness: 82, noise: 82, color: 82, composition: 82 }, fix: FIX_TEXT.exposure }), mk('u1', T0 + DAY, { scores: null }), mk('u2', T0 + 2 * DAY, { scores: null }), mk('s2', T0 + 3 * DAY, { scores: { exposure: 60, dynamicRange: 60, whiteBalance: 60, sharpness: 60, noise: 60, color: 60, composition: 60 }, fix: FIX_TEXT.exposure })];
  const rm = buildRollReport(mixed);
  check('roll report: unscored projects counted but excluded from stats', rm.count === 4 && rm.scoredCount === 2 && rm.bars.length === 2 && rm.avgComposite === 71 && rm.longestStreak === 2 && rm.mostCommonWeakness === 'exposure');
  check('roll report: unscored only → safe empty stats with count', (() => { const r = buildRollReport([mk('u', T0, { scores: null })]); return r.count === 1 && r.scoredCount === 0 && r.avgComposite === null && r.best === null && r.bars.length === 0; })());

  // Weakness classification: every axis text maps to its axis; fallback = lowest score.
  let mapOk = true;
  for (const axis of SCORE_AXES) {
    const rep = mk('x', T0, { fix: FIX_TEXT[axis] }).report!;
    if (classifyWeakness(rep) !== axis) mapOk = false;
  }
  check('classifyWeakness maps every biggestFix text to its axis', mapOk);
  const fbReport = mk('fb', T0, { scores: { noise: 22 }, fix: '' }).report!;
  check('classifyWeakness fallback: unrecognised text → lowest score axis', classifyWeakness(fbReport) === 'noise' && classifyWeakness(null) === null);
  const fbComp = mk('fc', T0, { scores: { composition: 0, color: 31 }, fix: 'something unknown' }).report!;
  check('classifyWeakness fallback ignores composition when it is 0', classifyWeakness(fbComp) === 'color');
  let drillOk = true;
  for (const axis of SCORE_AXES) {
    const r = buildRollReport([mk('d', T0, { scores: { [axis]: 20 }, fix: FIX_TEXT[axis] })]);
    if (r.mostCommonWeakness !== axis || r.drill !== WEAKNESS_DRILLS[axis]) drillOk = false;
  }
  check('drill lookup covers all 7 axes', drillOk);
  check('AXIS_LABELS covers all 7 axes', SCORE_AXES.every((a) => typeof AXIS_LABELS[a] === 'string' && AXIS_LABELS[a].length > 0));
}

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
if (failures > 0) process.exit(1);
