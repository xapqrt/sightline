/**
 * Verification harness for the Sightline Filmic v2 develop engine.
 * Run:  npx esbuild scripts/verify_develop.ts --bundle --format=esm --platform=node --outfile=scripts/_verify/verify.mjs && node scripts/_verify/verify.mjs
 *
 * Reads 24-bit BMP dumps of the sample photos (made with `sips -s format bmp`), runs the
 * pure colour math, the scene analyser and the full filmic pipeline, and writes result
 * BMPs so the output can be inspected visually.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SRGB_TO_LINEAR,
  applyLinearDenoise,
  applyOutputSharpen,
  filmicTone,
  gainsToWarmthTint,
  linearRgbToOklab,
  oklabToLinearRgb,
  oklabToSrgb,
  processFilmicPixels,
  srgbToOklab,
  wbGains,
} from '../src/lib/develop';
import { analyzeScenePixels, planAutoDevelop } from '../src/lib/autoDevelop';
import { FILM_LOOKS, resolveAdjustments } from '../src/lib/looks';
import type { EditState } from '../src/types';

void fileURLToPath;
void dirname;
const DIR = join(process.cwd(), 'scripts', '_verify');

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (!cond) failures++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? `  [${detail}]` : ''}`);
}
function approx(a: number, b: number, eps: number) {
  return Math.abs(a - b) <= eps;
}

/* ---------------- 1. colour math ---------------- */
{
  let maxErr = 0;
  for (let i = 0; i < 256; i++) {
    const lin = SRGB_TO_LINEAR[i];
    const back = lin <= 0.0031308 ? 12.92 * lin : 1.055 * Math.pow(lin, 1 / 2.4) - 0.055;
    maxErr = Math.max(maxErr, Math.abs(back * 255 - i));
  }
  check('sRGB→linear→sRGB round trip < 0.01/255', maxErr < 0.01, `maxErr=${maxErr.toFixed(5)}`);

  let rtErr = 0;
  const probe: [number, number, number][] = [
    [0.5, 0.2, 0.1],
    [0.1, 0.7, 0.3],
    [0.2, 0.3, 0.9],
    [0.95, 0.9, 0.8],
    [0.03, 0.04, 0.05],
  ];
  for (const [r, g, b] of probe) {
    const [L, a, bb] = srgbToOklab(r, g, b);
    const [r2, g2, b2] = oklabToSrgb(L, a, bb);
    rtErr = Math.max(rtErr, Math.abs(r2 - r), Math.abs(g2 - g), Math.abs(b2 - b));
  }
  check('OKLab round trip < 1e-6', rtErr < 1e-6, `err=${rtErr.toExponential(2)}`);

  // Linear RGB → OKLab → linear RGB
  const [L, a, bb] = linearRgbToOklab(0.3, 0.2, 0.1);
  const [r3, g3, b3] = oklabToLinearRgb(L, a, bb);
  check(
    'OKLab linear round trip',
    approx(r3, 0.3, 1e-6) && approx(g3, 0.2, 1e-6) && approx(b3, 0.1, 1e-6)
  );

  // Filmic anchors
  const mid = filmicTone(0.18, 0.55);
  const hi1 = filmicTone(1.0, 0.55);
  const hi4 = filmicTone(4.0, 0.55);
  const hi16 = filmicTone(16, 0.55);
  check('filmicTone(0) === 0', filmicTone(0, 0.5) === 0);
  check('mid-grey anchor ≈ 0.18', approx(mid, 0.18, 0.004), `0.18→${mid.toFixed(4)}`);
  check('monotonic, soft shoulder, asymptote 1', hi1 < hi4 && hi4 < hi16 && hi16 <= 1 && hi1 > 0.85 && hi4 > 0.99, `1→${hi1.toFixed(3)} 4→${hi4.toFixed(4)} 16→${hi16.toFixed(6)}`);
  check('mid slope ≈ 1 (contrast preserved)', approx((filmicTone(0.2, 0.55) - filmicTone(0.16, 0.55)) / 0.04, 1.0, 0.06), `slope=${((filmicTone(0.2, 0.55) - filmicTone(0.16, 0.55)) / 0.04).toFixed(3)}`);

  // WB inverse
  const [w, t] = gainsToWarmthTint(wbGains(22, -9));
  check('wbGains ↔ gainsToWarmthTint inverse', approx(w, 22, 1e-6) && approx(t, -9, 1e-6), `w=${w.toFixed(3)} t=${t.toFixed(3)}`);
  // Warmth sign: positive warmth must raise red gain and lower blue gain
  const [wr, , wbk] = wbGains(30, 0);
  check('warmth + raises R, lowers B', wr > 1 && wbk < 1, `R=${wr.toFixed(3)} B=${wbk.toFixed(3)}`);
  // Positive tint raises green (legacy convention)
  const [, tg] = wbGains(0, 30);
  check('tint + raises G', tg > 1, `G=${tg.toFixed(3)}`);
}

/* ---------------- BMP helpers ---------------- */
function readBmp(path: string): { data: Uint8ClampedArray; w: number; h: number } {
  const buf = readFileSync(path);
  const offset = buf.readUInt32LE(10);
  const w = buf.readInt32LE(18);
  const rawH = buf.readInt32LE(22);
  const bpp = buf.readUInt16LE(28);
  if (bpp !== 24 && bpp !== 32) throw new Error(`Unsupported BMP bpp ${bpp}`);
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

function writeBmp(path: string, data: Uint8ClampedArray, w: number, h: number): void {
  const rowSize = Math.ceil((w * 3) / 4) * 4;
  const size = 54 + rowSize * h;
  const buf = Buffer.alloc(size);
  buf.write('BM', 0, 'ascii');
  buf.writeUInt32LE(size, 2);
  buf.writeUInt32LE(54, 10);
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(w, 18);
  buf.writeInt32LE(h, 22);
  buf.writeUInt16LE(1, 26);
  buf.writeUInt16LE(24, 28);
  buf.writeUInt32LE(rowSize * h, 34);
  for (let y = 0; y < h; y++) {
    const dstRow = h - 1 - y;
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4;
      const d = 54 + dstRow * rowSize + x * 3;
      buf[d] = data[s + 2];
      buf[d + 1] = data[s + 1];
      buf[d + 2] = data[s];
    }
  }
  writeFileSync(path, buf);
}

/* ---------------- 2. full pipeline on samples ---------------- */
const samples = ['tokyo-alley', 'sunlit-cafe', 'coastal-cliff'];

for (const name of samples) {
  const small = readBmp(join(DIR, `${name}_small.bmp`));
  const tA = performance.now();
  const stats = analyzeScenePixels(small.data, small.w, small.h);
  const plan = planAutoDevelop(stats, { compositionScore: 78, width: 4000, height: 3000 });
  const tPlan = performance.now() - tA;

  console.log(`\n=== ${name} (${small.w}×${small.h}) analysis ${tPlan.toFixed(1)} ms ===`);
  console.log(
    `stats: d05=${stats.d05.toFixed(3)} d50=${stats.d50.toFixed(3)} d95=${stats.d95.toFixed(3)} d99=${stats.d99.toFixed(3)} spread=${stats.spread.toFixed(3)} hiClip=${(stats.hiClipFrac * 100).toFixed(2)}% crush=${(stats.shCrushFrac * 100).toFixed(2)}%`
  );
  console.log(
    `stats: wbWarmth=${stats.wbWarmth.toFixed(1)} wbTint=${stats.wbTint.toFixed(1)} residual=${stats.wbResidual.toFixed(3)} warmFrac=${stats.warmFrac.toFixed(2)} coolFrac=${stats.coolFrac.toFixed(2)} haze=${stats.haze.toFixed(2)} dcP05=${stats.darkP05.toFixed(3)}`
  );
  console.log(
    `stats: noiseSigma=${stats.noiseSigma.toFixed(4)} sharpGrad=${stats.sharpnessGrad.toFixed(4)} chroma=${stats.meanChroma.toFixed(3)} sat=${stats.meanSat.toFixed(3)} hue=${stats.meanHue.toFixed(0)} skin=${stats.skinFrac.toFixed(3)}`
  );
  console.log(
    `plan: look=${plan.look}@${plan.lookIntensity} adj=${JSON.stringify(plan.adjustments)}`
  );
  console.log(`plan: develop=${JSON.stringify(plan.develop)}`);
  console.log(
    `report: overall=${plan.report.overall} scores=${JSON.stringify(plan.report.scores)}`
  );
  console.log(`report: biggestFix=${plan.report.biggestFix}`);

  // Render the auto-developed frame (filmic) at 1024 max edge
  const full = readBmp(join(DIR, `${name}.bmp`));
  const look = FILM_LOOKS.find((l) => l.id === plan.look) ?? FILM_LOOKS[0];
  const edit: EditState = {
    look: look.id,
    lookIntensity: plan.lookIntensity,
    adjustments: { ...(plan.adjustments as EditState['adjustments']) },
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
    lightLeakStyle: 'amber',
    crop: { x: 0, y: 0, w: 1, h: 1 },
    border: 'plain',
    caption: '',
    showDateOnSpecs: true,
    frameNumber: 1,
    develop: { engine: 'filmic', ...plan.develop },
  };
  const adj = resolveAdjustments(edit);
  const data = new Uint8ClampedArray(full.data);
  const k = edit.lookIntensity / 100;

  let t0 = performance.now();
  if (edit.develop.denoise > 2) applyLinearDenoise(data, full.w, full.h, edit.develop.denoise);
  const tDenoise = performance.now() - t0;

  t0 = performance.now();
  processFilmicPixels(data, {
    width: full.w,
    height: full.h,
    adjustments: adj,
    hsl: null,
    grade: look.colorGrade,
    gradeK: k,
    develop: edit.develop,
    seed: 17 + 131,
  });
  const tFilmic = performance.now() - t0;

  t0 = performance.now();
  if (edit.develop.sharpen > 2) applyOutputSharpen(data, full.w, full.h, edit.develop.sharpen);
  const tSharpen = performance.now() - t0;

  const mp = (full.w * full.h) / 1e6;
  console.log(
    `timing @ ${full.w}×${full.h} (${mp.toFixed(2)} MP): denoise=${tDenoise.toFixed(0)}ms filmic=${tFilmic.toFixed(0)}ms sharpen=${tSharpen.toFixed(0)}ms  → ${(tFilmic / mp).toFixed(0)} ms/MP`
  );
  check(`${name}: filmic render < 250 ms/MP (desktop preview budget)`, tFilmic / mp < 250, `${(tFilmic / mp).toFixed(0)} ms/MP`);
  writeBmp(join(DIR, `out-${name}-auto.bmp`), data, full.w, full.h);

  // Neutral "Natural" render to inspect the base filmic transform
  const editN: EditState = {
    ...edit,
    look: 'natural',
    lookIntensity: 100,
    adjustments: { ...edit.adjustments, exposure: 0, contrast: 0, highlights: 0, shadows: 0, clarity: 0, warmth: 0, tint: 0, saturation: 0, vibrance: 0, fade: 0, grain: 0, halation: 0, lightLeak: 0, vignette: 0, softness: 0 },
    develop: { engine: 'filmic', dehaze: 0, sharpen: 0, denoise: 0, shoulder: 55 },
  };
  const dataN = new Uint8ClampedArray(full.data);
  processFilmicPixels(dataN, {
    width: full.w,
    height: full.h,
    adjustments: resolveAdjustments(editN),
    hsl: null,
    grade: FILM_LOOKS[0].colorGrade,
    gradeK: 1,
    develop: editN.develop,
    seed: 17 + 131,
  });
  writeBmp(join(DIR, `out-${name}-neutral.bmp`), dataN, full.w, full.h);

  // HSL mixer smoke test (orange band hue shift)
  const dataH = new Uint8ClampedArray(full.data);
  processFilmicPixels(dataH, {
    width: full.w,
    height: full.h,
    adjustments: { ...resolveAdjustments(editN), exposure: 0 },
    hsl: { ...editN.hsl, orange: { hue: 40, sat: 30, lum: 0 } },
    grade: FILM_LOOKS[0].colorGrade,
    gradeK: 1,
    develop: editN.develop,
    seed: 17,
  });
  let diff = 0;
  for (let i = 0; i < dataN.length; i += 4000) diff += Math.abs(dataH[i] - dataN[i]);
  check(`${name}: OKLCh mixer changes output`, diff > 50, `Σ|Δ| sample=${diff}`);
}

/* ---------------- 3. synthetic edge cases ---------------- */
{
  // Pure white and pure black frames must not produce NaN / negative values
  const w = 8;
  const h = 8;
  const white = new Uint8ClampedArray(w * h * 4).fill(255);
  const black = new Uint8ClampedArray(w * h * 4);
  for (let i = 3; i < black.length; i += 4) black[i] = 255;
  const baseParams = {
    width: w,
    height: h,
    grade: { r: 1, g: 1, b: 1, shadowTone: [0, 0, 0] as [number, number, number], highlightTone: [0, 0, 0] as [number, number, number] },
    gradeK: 1,
    hsl: null,
    seed: 1,
  };
  const adj = {
    exposure: 0, contrast: 0, highlights: 0, shadows: 0, clarity: 12, warmth: 0, tint: 0, saturation: 0, vibrance: 0, fade: 0, grain: 20, halation: 0, lightLeak: 0, vignette: 0, softness: 0,
  };
  processFilmicPixels(white, { ...baseParams, adjustments: adj, develop: { dehaze: 50, sharpen: 0, denoise: 0, shoulder: 55 } });
  processFilmicPixels(black, { ...baseParams, adjustments: { ...adj, shadows: 30 }, develop: { dehaze: 50, sharpen: 0, denoise: 0, shoulder: 55 } });
  check('white frame stays bright (soft shoulder, no clip)', white[0] >= 230 && white[0] <= 255, `white[0]=${white[0]}`);
  check('black frame stays dark', black[0] <= 14, `black[0]=${black[0]}`);
  let nan = false;
  for (let i = 0; i < white.length; i++) if (Number.isNaN(white[i])) nan = true;
  check('no NaN in output', !nan);
}

console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
