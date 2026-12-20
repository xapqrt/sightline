/**
 * Verification harness for the Decisive Moment module (zero-token auto-shutter,
 * burst keeper, readiness gates, dHash guard).
 * Run: npx rolldown scripts/verify_moment.ts -f esm -p node -o scripts/_verify/verify_moment.mjs && node scripts/_verify/verify_moment.mjs
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  MOMENT_LIMITS,
  analyzePixelsQuality,
  computeReadiness,
  createMomentState,
  dHash,
  hamming,
  scoreBurst,
  stepMoment,
  type FrameQuality,
} from '../src/lib/decisiveMoment';

const DIR = join(process.cwd(), 'scripts', '_verify');

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (!cond) failures++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? `  [${detail}]` : ''}`);
}

function readBmp(path: string): { data: Uint8ClampedArray; w: number; h: number } {
  const buf = readFileSync(path);
  const offset = buf.readUInt32LE(10);
  const w = buf.readInt32LE(18);
  const rawH = buf.readInt32LE(22);
  const bpp = buf.readUInt16LE(28);
  const h = Math.abs(rawH);
  const topDown = rawH < 0;
  const bytes = bpp / 8;
  const rowSize = Math.ceil((w * bytes) / 4) * 4;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const srcRow = topDown ? y : h - 1 - y;
    for (let x = 0; x < w; x++) {
      const so = offset + srcRow * rowSize + x * bytes;
      const d = (y * w + x) * 4;
      data[d] = buf[so + 2];
      data[d + 1] = buf[so + 1];
      data[d + 2] = buf[so];
      data[d + 3] = 255;
    }
  }
  return { data, w, h };
}

/** Area-average downscale, mimicking canvas drawImage with high-quality smoothing. */
function downscale(
  src: Uint8ClampedArray,
  sw: number,
  sh: number,
  dw: number,
  dh: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const y0 = Math.floor((y * sh) / dh);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * sh) / dh));
    for (let x = 0; x < dw; x++) {
      const x0 = Math.floor((x * sw) / dw);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * sw) / dw));
      let r = 0;
      let g = 0;
      let b = 0;
      let c = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const o = (yy * sw + xx) * 4;
          r += src[o];
          g += src[o + 1];
          b += src[o + 2];
          c++;
        }
      }
      const d = (y * dw + x) * 4;
      out[d] = Math.round(r / c);
      out[d + 1] = Math.round(g / c);
      out[d + 2] = Math.round(b / c);
      out[d + 3] = 255;
    }
  }
  return out;
}

function boxBlur(data: Uint8ClampedArray, w: number, h: number, radius: number): Uint8ClampedArray {
  const tmp = new Uint8ClampedArray(data.length);
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let ch = 0; ch < 3; ch++) {
        let s = 0;
        let c = 0;
        for (let dx = -radius; dx <= radius; dx++) {
          const xx = Math.min(w - 1, Math.max(0, x + dx));
          s += data[(y * w + xx) * 4 + ch];
          c++;
        }
        tmp[(y * w + x) * 4 + ch] = Math.round(s / c);
      }
      tmp[(y * w + x) * 4 + 3] = 255;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let ch = 0; ch < 3; ch++) {
        let s = 0;
        let c = 0;
        for (let dy = -radius; dy <= radius; dy++) {
          const yy = Math.min(h - 1, Math.max(0, y + dy));
          s += tmp[(yy * w + x) * 4 + ch];
          c++;
        }
        out[(y * w + x) * 4 + ch] = Math.round(s / c);
      }
      out[(y * w + x) * 4 + 3] = 255;
    }
  }
  return out;
}

function scaleLuma(data: Uint8ClampedArray, mul: number, add = 0): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    out[i] = Math.max(0, Math.min(255, Math.round(data[i] * mul + add)));
    out[i + 1] = Math.max(0, Math.min(255, Math.round(data[i + 1] * mul + add)));
    out[i + 2] = Math.max(0, Math.min(255, Math.round(data[i + 2] * mul + add)));
    out[i + 3] = 255;
  }
  return out;
}

function shiftImage(data: Uint8ClampedArray, w: number, h: number, dx: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = Math.min(w - 1, Math.max(0, x + dx));
      const so = (y * w + sx) * 4;
      const d = (y * w + x) * 4;
      out[d] = data[so];
      out[d + 1] = data[so + 1];
      out[d + 2] = data[so + 2];
      out[d + 3] = 255;
    }
  }
  return out;
}

/* ---------------- 1. frame quality calibration on real samples ---------------- */
const samples = ['tokyo-alley', 'sunlit-cafe', 'coastal-cliff'];
const liveWidth = 192;
const measured: Record<string, { q: FrameQuality; luma: Float32Array; w: number; h: number; data: Uint8ClampedArray }> = {};

console.log('\n--- frame quality at live-sample size (192 px wide) ---');
for (const name of samples) {
  const full = readBmp(join(DIR, `${name}.bmp`));
  const lw = liveWidth;
  const lh = Math.round((full.h * lw) / full.w);
  const data = downscale(full.data, full.w, full.h, lw, lh);
  const s = analyzePixelsQuality(data, lw, lh);
  measured[name] = { q: s.quality, luma: s.luma, w: lw, h: lh, data };
  console.log(
    `${name.padEnd(14)} sharp=${s.quality.sharpness.toFixed(4)} median=${s.quality.medianLuma.toFixed(3)} p95=${s.quality.p95Luma.toFixed(3)} clip=${(s.quality.clipFrac * 100).toFixed(2)}% crush=${(s.quality.crushFrac * 100).toFixed(2)}%`
  );
}

{
  const base = measured['coastal-cliff'];
  const { data, w, h } = base;
  const blur3 = analyzePixelsQuality(boxBlur(data, w, h, 1), w, h);
  const blur8 = analyzePixelsQuality(boxBlur(data, w, h, 3), w, h);
  const dark = analyzePixelsQuality(scaleLuma(data, 0.3), w, h);
  const blown = analyzePixelsQuality(scaleLuma(data, 2.6, 20), w, h);
  console.log(
    `coastal blur r1 sharp=${blur3.quality.sharpness.toFixed(4)}  blur r3 sharp=${blur8.quality.sharpness.toFixed(4)}  dark med=${dark.quality.medianLuma.toFixed(3)}  blown clip=${(blown.quality.clipFrac * 100).toFixed(1)}% med=${blown.quality.medianLuma.toFixed(3)}`
  );
  check('sharpness ranks: sharp > light blur > heavy blur', base.q.sharpness > blur3.quality.sharpness && blur3.quality.sharpness > blur8.quality.sharpness);
  check('heavy blur drops below 55% of sharp (blur veto catches it)', blur8.quality.sharpness < base.q.sharpness * 0.55, `${(blur8.quality.sharpness / base.q.sharpness).toFixed(2)}`);
  check('darkened frame reports low median', dark.quality.medianLuma < MOMENT_LIMITS.medianMin, dark.quality.medianLuma.toFixed(3));
  check('over-exposed frame reports clipping', blown.quality.clipFrac > MOMENT_LIMITS.clipMax * 3, `${(blown.quality.clipFrac * 100).toFixed(1)}%`);

  // motion between two shifted frames
  const shifted = shiftImage(data, w, h, 6);
  const s2 = analyzePixelsQuality(shifted, w, h, base.luma);
  console.log(`motion (6px shift) = ${s2.motion.toFixed(4)}  vs limit ${MOMENT_LIMITS.motionMax}`);
  check('shifted frame produces motion above the steady limit', s2.motion > MOMENT_LIMITS.motionMax, s2.motion.toFixed(4));
  const still = analyzePixelsQuality(data, w, h, base.luma);
  check('identical frame has zero motion', still.motion === 0);
  check('calibrated sharpMin sits above heavy-blur and below sharp sample', blur8.quality.sharpness < MOMENT_LIMITS.sharpMin && base.q.sharpness > MOMENT_LIMITS.sharpMin, `blur8=${blur8.quality.sharpness.toFixed(4)} min=${MOMENT_LIMITS.sharpMin} sharp=${base.q.sharpness.toFixed(4)}`);
  for (const name of samples) {
    const m = measured[name];
    check(`${name}: native sharpness passes the focus gate`, m.q.sharpness >= MOMENT_LIMITS.sharpMin, m.q.sharpness.toFixed(4));
    const ownBlur = analyzePixelsQuality(boxBlur(m.data, m.w, m.h, 1), m.w, m.h);
    check(`${name}: light blur softens and fails the focus gate`, ownBlur.quality.sharpness < m.q.sharpness && ownBlur.quality.sharpness < MOMENT_LIMITS.sharpMin, `sharp=${m.q.sharpness.toFixed(4)} blur=${ownBlur.quality.sharpness.toFixed(4)}`);
  }
}

/* ---------------- 2. dHash ---------------- */
{
  const a = measured['coastal-cliff'];
  const b = measured['tokyo-alley'];
  const ha = dHash(a.luma, a.w, a.h);
  const hb = dHash(b.luma, b.w, b.h);
  check('dHash identical frames → distance 0', hamming(ha, ha) === 0);
  check('dHash different scenes → large distance', hamming(ha, hb) > 12, `dist=${hamming(ha, hb)}`);
  const shifted = shiftImage(a.data, a.w, a.h, 3);
  const s = analyzePixelsQuality(shifted, a.w, a.h);
  console.log(`dHash distance after 3px shift = ${hamming(ha, dHash(s.luma, a.w, a.h))}`);
}

/* ---------------- 3. readiness gates ---------------- */
{
  const q = measured['coastal-cliff'].q;
  const good = computeReadiness({ lock: 0.9, tiltDeg: 0.4, horizonLevel: 94, compositionScore: 86, quality: q, motion: 0.002 });
  console.log(`\ngood input → ready=${good.ready} score=${good.score}  gates=${good.gates.map((g) => `${g.key}:${g.pass ? 'ok' : 'NO'}`).join(' ')}`);
  check('good input is ready', good.ready && good.score >= 80, `score=${good.score}`);
  for (const g of good.gates) check(`gate ${g.key} passes on good input`, g.pass, g.hint);

  const tilted = computeReadiness({ lock: 0.9, tiltDeg: -4.2, horizonLevel: 47, compositionScore: 86, quality: q, motion: 0.002 });
  check('tilt blocks LEVEL only', !tilted.ready && !tilted.gates.find((g) => g.key === 'level')!.pass && tilted.gates.filter((g) => !g.pass).length === 1, tilted.gates.find((g) => g.key === 'level')!.hint);

  const blown = computeReadiness({ lock: 0.9, tiltDeg: 0.4, horizonLevel: 94, compositionScore: 86, quality: { ...q, clipFrac: 0.09, medianLuma: 0.55 }, motion: 0.002 });
  check('clipping blocks EXPOSURE only', !blown.ready && !blown.gates.find((g) => g.key === 'exposure')!.pass && blown.gates.filter((g) => !g.pass).length === 1);

  const soft = computeReadiness({ lock: 0.9, tiltDeg: 0.4, horizonLevel: 94, compositionScore: 86, quality: { ...q, sharpness: 0.002 }, motion: 0.002 });
  check('soft frame blocks FOCUS only', !soft.ready && !soft.gates.find((g) => g.key === 'focus')!.pass && soft.gates.filter((g) => !g.pass).length === 1);

  const shaky = computeReadiness({ lock: 0.9, tiltDeg: 0.4, horizonLevel: 94, compositionScore: 86, quality: q, motion: 0.03 });
  check('camera shake blocks STEADY only', !shaky.ready && !shaky.gates.find((g) => g.key === 'steady')!.pass && shaky.gates.filter((g) => !g.pass).length === 1, shaky.gates.find((g) => g.key === 'steady')!.hint);

  const offCenter = computeReadiness({ lock: 0.4, tiltDeg: 0.4, horizonLevel: 94, compositionScore: 86, quality: q, motion: 0.002 });
  check('subject off-centre blocks FRAME', !offCenter.ready && !offCenter.gates.find((g) => g.key === 'frame')!.pass);

  const dark = computeReadiness({ lock: 0.9, tiltDeg: 0.4, horizonLevel: 94, compositionScore: 86, quality: { ...q, medianLuma: 0.05, crushFrac: 0.22 }, motion: 0.002 });
  check('dark frame blocks EXPOSURE', !dark.ready && !dark.gates.find((g) => g.key === 'exposure')!.pass, dark.gates.find((g) => g.key === 'exposure')!.hint);
}

/* ---------------- 4. fire state machine ---------------- */
{
  const L = MOMENT_LIMITS;
  let state = createMomentState();
  // not ready for a while
  let r = stepMoment(state, { ready: false, now: 100 });
  state = r.state;
  check('not ready → seeking, no fire', r.phase === 'seeking' && !r.fire && r.progress === 0);

  // becomes ready at t=1000
  r = stepMoment(state, { ready: true, now: 1000 });
  state = r.state;
  check('ready → armed, no fire yet', r.phase === 'armed' && !r.fire && r.progress === 0);
  r = stepMoment(state, { ready: true, now: 1000 + L.holdMs / 2 });
  state = r.state;
  check('halfway through hold → progress ≈ 0.5, no fire', !r.fire && Math.abs(r.progress - 0.5) < 0.01, r.progress.toFixed(3));
  r = stepMoment(state, { ready: true, now: 1000 + L.holdMs });
  state = r.state;
  check('held for holdMs → FIRE', r.fire && r.phase === 'cooldown', `holdMs=${L.holdMs}`);

  // cooldown blocks an immediate second fire
  r = stepMoment(state, { ready: true, now: 1000 + L.holdMs + 100, dhash: 'bbbbbbbb', lastFireHash: 'aaaaaaaa' });
  state = r.state;
  check('cooldown suppresses re-fire', !r.fire && r.phase === 'cooldown');
  r = stepMoment(state, { ready: true, now: 1000 + L.holdMs + L.cooldownMs - 1 });
  state = r.state;
  check('still cooling just before cooldown ends', !r.fire && r.phase === 'cooldown');

  // after cooldown, same scene → blocked by dHash duplicate guard
  const t2 = 1000 + L.holdMs + L.cooldownMs + 10;
  r = stepMoment(state, { ready: true, now: t2, dhash: '00000000', lastFireHash: '00000000' });
  state = r.state;
  check('armed after cooldown (no fire yet)', r.phase === 'armed' && !r.fire);
  r = stepMoment(state, { ready: true, now: t2 + L.holdMs, dhash: '00000000', lastFireHash: '00000000' });
  state = r.state;
  check('static scene is blocked by the dHash duplicate guard', !r.fire && r.blocked && r.phase === 'armed');

  // scene changes → fires after the hold
  const changed = '1'.repeat(40) + '0'.repeat(24);
  r = stepMoment(state, { ready: true, now: t2 + L.holdMs + 60, dhash: changed, lastFireHash: '0'.repeat(64) });
  state = r.state;
  check('changed scene fires immediately once held', r.fire && r.phase === 'cooldown', `t=${t2 + L.holdMs + 60}`);

  // readiness drop resets the hold
  let s2 = createMomentState();
  r = stepMoment(s2, { ready: true, now: 0 });
  s2 = r.state;
  r = stepMoment(s2, { ready: false, now: 150 });
  s2 = r.state;
  check('readiness drop resets hold', s2.holdSince === null && r.phase === 'seeking');
  r = stepMoment(s2, { ready: true, now: 200 });
  s2 = r.state;
  r = stepMoment(s2, { ready: true, now: 200 + L.holdMs });
  check('fresh hold fires after a drop', r.fire);
}

/* ---------------- 5. burst scoring ---------------- */
{
  const mk = (sharpness: number, clipFrac = 0, crushFrac = 0.01, medianLuma = 0.45): FrameQuality => ({
    medianLuma,
    p95Luma: 0.9,
    clipFrac,
    crushFrac,
    sharpness,
  });

  // 6-frame burst: #0 soft (motion blur), #1 clipped, #2 good, #3 sharpest, #4 good, #5 ok
  const burst = [
    { quality: mk(0.012), offsetMs: 0 },
    { quality: mk(0.04, 0.2), offsetMs: 64 },
    { quality: mk(0.036), offsetMs: 128 },
    { quality: mk(0.047), offsetMs: 192 },
    { quality: mk(0.035), offsetMs: 256 },
    { quality: mk(0.03), offsetMs: 320 },
  ];
  const res = scoreBurst(burst);
  console.log(`\nburst scores=${JSON.stringify(res.scores)} vetoes=${JSON.stringify(res.vetoes)} winner=#${res.winnerIndex}`);
  check('burst keeper is the sharpest clean frame (#3)', res.winnerIndex === 3, `got #${res.winnerIndex}`);
  check('soft frame vetoed as blur', res.vetoes[0] === 'blur');
  check('clipped frame vetoed as clipped', res.vetoes[1] === 'clipped');
  check('clean frames not vetoed', res.vetoes[2] === null && res.vetoes[3] === null && res.vetoes[4] === null && res.vetoes[5] === null);
  check('winner has the top score among non-vetoed', res.scores[3] >= Math.max(...res.scores.filter((_, i) => res.vetoes[i] === null)));

  // near-identical sharp frames → press bias favours the frame closest to the shutter press
  const tie = scoreBurst([
    { quality: mk(0.04), offsetMs: 380 },
    { quality: mk(0.04), offsetMs: 190 },
    { quality: mk(0.04), offsetMs: 0 },
  ]);
  check('tie-break favours the frame at the shutter press', tie.winnerIndex === 2, `scores=${JSON.stringify(tie.scores)}`);

  // all vetoed → still returns the best-scoring frame
  const allBad = scoreBurst([
    { quality: mk(0.01), offsetMs: 0 },
    { quality: mk(0.008), offsetMs: 60 },
    { quality: mk(0.005), offsetMs: 120 },
  ]);
  check('all-vetoed burst still returns a winner', allBad.winnerIndex === 0, `winner=#${allBad.winnerIndex} vetoes=${JSON.stringify(allBad.vetoes)}`);

  // empty / single
  check('empty burst is safe', scoreBurst([]).winnerIndex === 0);
  const one = scoreBurst([{ quality: mk(0.03), offsetMs: 0 }]);
  check('single-frame burst keeps frame 0 without veto', one.winnerIndex === 0 && one.vetoes[0] === null);

  // exposure matters: two equally sharp frames, one clipped below the veto line
  const expo = scoreBurst([
    { quality: mk(0.04, 0.09, 0.01, 0.7), offsetMs: 0 },
    { quality: mk(0.04, 0.0, 0.01, 0.45), offsetMs: 60 },
  ]);
  check('lower-clipping frame wins between equally sharp frames', expo.winnerIndex === 1, `scores=${JSON.stringify(expo.scores)}`);
}

console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
