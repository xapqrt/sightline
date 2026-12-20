/**
 * Verification harness for horizon straighten geometry (src/lib/straighten.ts) and
 * the renderer's rotate + corner-safe zoom convention (src/lib/looks.ts).
 *
 * Pure math — no DOM. The "renderer" below is an exact software replica of the canvas
 * transform in renderEditedPhoto():
 *   translate(imgW/2, imgH/2) → rotate(rad) → scale(scaleX, scaleY) → translate(-(cx+cw/2), -(cy+ch/2))
 * so the inverse map below is the true mapping the GPU/canvas samples through.
 *
 * Run: npx rolldown scripts/verify_straighten.ts -f esm -p node -o scripts/_verify/verify_straighten.mjs && node scripts/_verify/verify_straighten.mjs
 */
import {
  STRAIGHTEN_MAX_DEG,
  computeStraighten,
  straightenZoom,
} from '../src/lib/straighten';

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (!cond) failures++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? `  [${detail}]` : ''}`);
}

const deg2rad = (d: number) => (d * Math.PI) / 180;
const rad2deg = (r: number) => (r * 180) / Math.PI;

// ---------------------------------------------------------------------------
// 1. Zoom / clamping / activation properties
// ---------------------------------------------------------------------------
check('STRAIGHTEN_MAX_DEG is 20', STRAIGHTEN_MAX_DEG === 20);
check('zoom(0) = 1', Math.abs(straightenZoom(0, 1600, 1200) - 1) < 1e-12);
check('zoom symmetric in ±deg', Math.abs(straightenZoom(7.5, 1600, 1200) - straightenZoom(-7.5, 1600, 1200)) < 1e-12);
check('zoom is orientation invariant (w/h vs h/w)', Math.abs(straightenZoom(11, 1600, 900) - straightenZoom(11, 900, 1600)) < 1e-12);

let zoomMonotone = true;
for (const [w, h] of [
  [1600, 1067],
  [1200, 1500],
  [1000, 1000],
  [1600, 900],
] as const) {
  let prev = 0;
  for (let d = 0; d <= STRAIGHTEN_MAX_DEG + 1e-9; d += 0.25) {
    const z = straightenZoom(d, w, h);
    if (!(z >= prev - 1e-12)) zoomMonotone = false;
    prev = z;
  }
}
check('zoom is monotone non-decreasing in |deg| (4 aspect ratios)', zoomMonotone);

const z20 = straightenZoom(20, 1600, 1200);
check('zoom(20°) stays sane (1 < z < 3)', z20 > 1 && z20 < 3, `z=${z20.toFixed(4)}`);

{
  const c = computeStraighten(1600, 1200, 1600, 1200, 0);
  check('deg 0 → inactive, identity', !c.active && c.zoom === 1 && c.rad === 0 && c.deg === 0);
  const tiny = computeStraighten(1600, 1200, 1600, 1200, 0.04);
  check('|deg| ≤ 0.05 → inactive, zoom 1', !tiny.active && tiny.zoom === 1);
  const justOn = computeStraighten(1600, 1200, 1600, 1200, 0.06);
  check('|deg| > 0.05 → active', justOn.active && justOn.zoom > 1);
  const clampedHi = computeStraighten(1600, 1200, 1600, 1200, 45);
  check('deg 45 clamps to +20', clampedHi.active && clampedHi.deg === 20 && Math.abs(clampedHi.rad - deg2rad(20)) < 1e-12);
  const clampedLo = computeStraighten(1600, 1200, 1600, 1200, -99);
  check('deg −99 clamps to −20', clampedLo.deg === -20);
  const nan = computeStraighten(1600, 1200, 1600, 1200, Number.NaN);
  check('NaN → inactive 0', !nan.active && nan.deg === 0 && nan.zoom === 1);

  // scaleX/scaleY = (imgW/cropW)·zoom, (imgH/cropH)·zoom
  const s = computeStraighten(800, 600, 400, 300, 10);
  check(
    'scaleX / scaleY include crop → output factor and zoom',
    Math.abs(s.scaleX - (400 / 800) * s.zoom) < 1e-12 && Math.abs(s.scaleY - (300 / 600) * s.zoom) < 1e-12,
    `sx=${s.scaleX.toFixed(4)} sy=${s.scaleY.toFixed(4)}`
  );
}

// ---------------------------------------------------------------------------
// 2. Exact inverse map of the renderer transform
// ---------------------------------------------------------------------------
interface CropRect {
  cx: number;
  cy: number;
  cw: number;
  ch: number;
}

/**
 * Inverse of the renderer's canvas transform: output pixel centre (ox, oy) → source px.
 * Mirrors: translate(imgW/2, imgH/2) · rotate(rad) · scale(scaleX, scaleY) · translate(−srcCentre).
 */
function inverseMap(
  ox: number,
  oy: number,
  crop: CropRect,
  imgW: number,
  imgH: number,
  st: { active: boolean; rad: number; scaleX: number; scaleY: number }
): { sx: number; sy: number } {
  const u = ox - imgW / 2;
  const v = oy - imgH / 2;
  if (!st.active) {
    // identity branch: drawImage(source, cx, cy, cw, ch, 0, 0, imgW, imgH)
    return { sx: crop.cx + (ox * crop.cw) / imgW, sy: crop.cy + (oy * crop.ch) / imgH };
  }
  // R(−rad) · (u, v)   (canvas rotate(rad) is clockwise in y-down coordinates)
  const c = Math.cos(st.rad);
  const s = Math.sin(st.rad);
  const xr = u * c + v * s;
  const yr = -u * s + v * c;
  return {
    sx: crop.cx + crop.cw / 2 + xr / st.scaleX,
    sy: crop.cy + crop.ch / 2 + yr / st.scaleY,
  };
}

// ---------------------------------------------------------------------------
// 3. Corner-coverage invariant: every output corner lands inside the crop rect
// ---------------------------------------------------------------------------
{
  const cases: { crop: CropRect; imgW: number; imgH: number; label: string }[] = [
    { crop: { cx: 0, cy: 0, cw: 1600, ch: 1067 }, imgW: 1600, imgH: 1067, label: '3:2 full' },
    { crop: { cx: 0, cy: 0, cw: 1080, ch: 1350 }, imgW: 1080, imgH: 1350, label: '4:5 portrait' },
    { crop: { cx: 0, cy: 0, cw: 1080, ch: 1920 }, imgW: 1080, imgH: 1920, label: '9:16' },
    { crop: { cx: 0, cy: 0, cw: 1600, ch: 900 }, imgW: 1600, imgH: 900, label: '16:9' },
    { crop: { cx: 240, cy: 180, cw: 820, ch: 610 }, imgW: 820, imgH: 610, label: 'off-centre crop' },
    { crop: { cx: 300, cy: 100, cw: 1400, ch: 1100 }, imgW: 1120, imgH: 880, label: 'downscaled preview' },
    { crop: { cx: 0, cy: 0, cw: 500, ch: 500 }, imgW: 500, imgH: 500, label: '1:1' },
  ];
  let worst = 0;
  let worstLabel = '';
  let ok = true;
  const degs = [-20, -17.3, -12.5, -6, -1.8, -0.06, 0, 0.06, 1.8, 6, 12.5, 17.3, 20];
  for (const cs of cases) {
    for (const deg of degs) {
      const st = computeStraighten(cs.crop.cw, cs.crop.ch, cs.imgW, cs.imgH, deg);
      const eps = 1e-6;
      const pts: [number, number][] = [
        [0, 0],
        [cs.imgW, 0],
        [0, cs.imgH],
        [cs.imgW, cs.imgH],
      ];
      for (const [ox, oy] of pts) {
        const p = inverseMap(ox, oy, cs.crop, cs.imgW, cs.imgH, st);
        const dx = Math.max(cs.crop.cx - p.sx, p.sx - (cs.crop.cx + cs.crop.cw), 0);
        const dy = Math.max(cs.crop.cy - p.sy, p.sy - (cs.crop.cy + cs.crop.ch), 0);
        const over = Math.hypot(dx, dy);
        if (over > worst) {
          worst = over;
          worstLabel = `${cs.label} @ ${deg}°`;
        }
        if (over > eps) ok = false;
      }
    }
  }
  check(
    'all 4 output corners inverse-map inside the crop rect for every deg & aspect',
    ok,
    ok ? `worst overshoot ${worst.toExponential(2)} px` : `worst ${worst.toFixed(4)} px at ${worstLabel}`
  );

  // And the same invariant densely over the whole output edge (not just corners):
  // a rotated crop covers the output only if every boundary point maps inside.
  let edgeOk = true;
  let worstEdge = 0;
  for (const cs of cases) {
    for (const deg of degs) {
      const st = computeStraighten(cs.crop.cw, cs.crop.ch, cs.imgW, cs.imgH, deg);
      for (let i = 0; i <= 40; i++) {
        const tx = (i / 40) * cs.imgW;
        const ty = (i / 40) * cs.imgH;
        for (const [ox, oy] of [
          [tx, 0],
          [tx, cs.imgH],
          [0, ty],
          [cs.imgW, ty],
        ] as const) {
          const p = inverseMap(ox, oy, cs.crop, cs.imgW, cs.imgH, st);
          const over = Math.max(
            cs.crop.cx - p.sx,
            p.sx - (cs.crop.cx + cs.crop.cw),
            cs.crop.cy - p.sy,
            p.sy - (cs.crop.cy + cs.crop.ch),
            0
          );
          if (over > worstEdge) worstEdge = over;
          if (over > 1e-5) edgeOk = false;
        }
      }
    }
  }
  check(
    'dense output-boundary scan stays inside the crop (no blank corners anywhere)',
    edgeOk,
    `worst ${worstEdge.toExponential(2)} px`
  );

  // Sanity: without the zoom (zoom = 1) the corners WOULD fall outside — proves the test bites.
  const unzoomed = computeStraighten(1600, 1067, 1600, 1067, 15);
  const fake = { active: true, rad: unzoomed.rad, scaleX: 1, scaleY: 1 };
  const p = inverseMap(0, 0, cases[0].crop, 1600, 1067, fake);
  check(
    'control: zoom = 1 at 15° leaves the crop (corner coverage is non-trivial)',
    p.sx < 0 || p.sy < 0,
    `corner → (${p.sx.toFixed(1)}, ${p.sy.toFixed(1)})`
  );
}

// ---------------------------------------------------------------------------
// 4. Sign convention + synthetic tilted horizon round-trip
// ---------------------------------------------------------------------------
interface Synth {
  data: Float32Array; // luma 0..1, row-major
  w: number;
  h: number;
}

/** Bright sky over dark ground with a crisp horizon descending to the right at +tiltDeg. */
function makeHorizonImage(w: number, h: number, tiltDeg: number): Synth {
  const data = new Float32Array(w * h);
  const th = deg2rad(tiltDeg);
  const cx = w / 2;
  const cy = h / 2;
  const nx = -Math.sin(th);
  const ny = Math.cos(th);
  const sky = 0.92;
  const ground = 0.2;
  const soft = 1.6; // px antialias band around the horizon
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = (x - cx) * nx + (y - cy) * ny; // < 0 above horizon
      // smooth step from sky (above) to ground (below)
      const t = Math.max(0, Math.min(1, (d + soft / 2) / soft));
      data[y * w + x] = sky + (ground - sky) * t;
    }
  }
  return { data, w, h };
}

/**
 * Measure the horizon tilt the same way composition.ts does: gradient orientation
 * `atan2(gx, |gy|)` over strong, near-horizontal edges, circular-mean average.
 * Positive = horizon descends to the right.
 */
function measureTilt(img: Synth, yMinFrac = 0.12, yMaxFrac = 0.88): number {
  const { data, w, h } = img;
  let sx = 0;
  let sy = 0;
  let mass = 0;
  const y0 = Math.max(2, Math.round(h * yMinFrac));
  const y1 = Math.min(h - 2, Math.round(h * yMaxFrac));
  for (let y = y0; y < y1; y++) {
    for (let x = 2; x < w - 2; x++) {
      const gx =
        -data[(y - 1) * w + (x - 1)] + data[(y - 1) * w + (x + 1)] -
        2 * data[y * w + (x - 1)] + 2 * data[y * w + (x + 1)] -
        data[(y + 1) * w + (x - 1)] + data[(y + 1) * w + (x + 1)];
      const gy =
        -data[(y - 1) * w + (x - 1)] - 2 * data[(y - 1) * w + x] - data[(y - 1) * w + (x + 1)] +
        data[(y + 1) * w + (x - 1)] + 2 * data[(y + 1) * w + x] + data[(y + 1) * w + (x + 1)];
      const mag = Math.hypot(gx, gy);
      if (mag < 0.35 || Math.abs(gy) < Math.abs(gx) * 1.4) continue;
      const tilt = Math.atan2(gx, Math.abs(gy)); // rad, positive = descends right
      sx += Math.cos(tilt) * mag; // wait: average the angle via unit vectors
      sy += Math.sin(tilt) * mag;
      mass += mag;
    }
  }
  return mass > 0 ? rad2deg(Math.atan2(sy / mass, sx / mass)) : 0;
}

/** Bilinear sample of a luma image at continuous pixel coordinates (pixel centres at +0.5). */
function sampleBilinear(img: Synth, sx: number, sy: number): number {
  const px = sx - 0.5;
  const py = sy - 0.5;
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const fx = px - x0;
  const fy = py - y0;
  const { data, w, h } = img;
  const at = (x: number, y: number) => data[Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))];
  const a = at(x0, y0);
  const b = at(x0 + 1, y0);
  const c = at(x0, y0 + 1);
  const d = at(x0 + 1, y0 + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/**
 * Software replica of renderEditedPhoto's crop + straighten branch. Returns the
 * rendered output plus the number of output pixel centres whose inverse-mapped
 * source coordinate fell outside the crop (blank-corner witnesses).
 */
function renderCropStraighten(
  src: Synth,
  crop: CropRect,
  imgW: number,
  imgH: number,
  deg: number
): { out: Synth; outside: number } {
  const st = computeStraighten(crop.cw, crop.ch, imgW, imgH, deg);
  const out = new Float32Array(imgW * imgH);
  let outside = 0;
  for (let y = 0; y < imgH; y++) {
    for (let x = 0; x < imgW; x++) {
      // sample at the pixel centre (ox + 0.5, oy + 0.5) in output space
      const p = inverseMap(x + 0.5, y + 0.5, crop, imgW, imgH, st);
      if (p.sx < crop.cx - 1e-4 || p.sx > crop.cx + crop.cw + 1e-4 || p.sy < crop.cy - 1e-4 || p.sy > crop.cy + crop.ch + 1e-4) {
        outside++;
      }
      out[y * imgW + x] = sampleBilinear(src, p.sx, p.sy);
    }
  }
  return { out: { data: out, w: imgW, h: imgH }, outside };
}

{
  const W = 240;
  const H = 180;
  // --- (a) Horizon descending to the right by +6° (detectedTilt = +6) ---
  const src = makeHorizonImage(W, H, 6);
  const measuredSrc = measureTilt(src);
  check('synthetic horizon measures ≈ +6° (descends right)', Math.abs(measuredSrc - 6) < 0.35, `measured ${measuredSrc.toFixed(3)}°`);

  // Detector sign: tiltDeg = −detectedTilt → −6°. Applying straighten = tiltDeg must level it.
  const tiltDeg = -6;
  const r = renderCropStraighten(src, { cx: 0, cy: 0, cw: W, ch: H }, W, H, tiltDeg);
  const measuredOut = measureTilt(r.out);
  check('straighten = tiltDeg (= −detectedTilt) levels the +6° horizon', Math.abs(measuredOut) < 0.3, `measured ${measuredOut.toFixed(3)}°`);
  check('rendered output has zero blank-corner pixels', r.outside === 0, `outside=${r.outside}`);

  // Control: straighten 0 leaves the tilt untouched.
  const r0 = renderCropStraighten(src, { cx: 0, cy: 0, cw: W, ch: H }, W, H, 0);
  const measured0 = measureTilt(r0.out);
  check('control: straighten 0 leaves +6° horizon unrotated', Math.abs(measured0 - 6) < 0.35, `measured ${measured0.toFixed(3)}°`);

  // Wrong sign makes it worse (~ +12°), matching the "detectedTilt" convention.
  const rWrong = renderCropStraighten(src, { cx: 0, cy: 0, cw: W, ch: H }, W, H, +6);
  const measuredWrong = measureTilt(rWrong.out);
  check('opposite sign doubles the tilt (≈ +12°)', Math.abs(measuredWrong - 12) < 0.45, `measured ${measuredWrong.toFixed(3)}°`);

  // --- (b) Horizon ascending to the right by −8° (detectedTilt = −8 → tiltDeg = +8) ---
  const srcB = makeHorizonImage(W, H, -8);
  const measuredSrcB = measureTilt(srcB);
  check('synthetic horizon measures ≈ −8° (ascends right)', Math.abs(measuredSrcB + 8) < 0.35, `measured ${measuredSrcB.toFixed(3)}°`);
  const rB = renderCropStraighten(srcB, { cx: 0, cy: 0, cw: W, ch: H }, W, H, +8);
  const measuredOutB = measureTilt(rB.out);
  check('straighten = +8 levels the −8° horizon', Math.abs(measuredOutB) < 0.3, `measured ${measuredOutB.toFixed(3)}°`);
  check('rendered output (b) has zero blank-corner pixels', rB.outside === 0, `outside=${rB.outside}`);

  // --- (c) Partial & zoomed-out (preview-scaled) crop of a larger tilted frame ---
  const BIG_W = 480;
  const BIG_H = 320;
  const big = makeHorizonImage(BIG_W, BIG_H, 5);
  // off-centre 4:5 portrait crop rendered at preview scale (imgW=200, imgH=250)
  const crop: CropRect = { cx: 120, cy: 20, cw: 240, ch: 300 };
  const rr = renderCropStraighten(big, crop, 200, 250, -5);
  const measuredRR = measureTilt(rr.out);
  check('off-centre 4:5 crop rendered at preview scale is level after straighten', Math.abs(measuredRR) < 0.35, `measured ${measuredRR.toFixed(3)}°`);
  check('off-centre crop output has zero blank-corner pixels', rr.outside === 0, `outside=${rr.outside}`);

  // --- (d) Moderate ±12° and extreme ±20° level cleanly with no blank pixels ---
  for (const tilt of [-20, -12.5, 12.5, 20]) {
    const s = makeHorizonImage(W, H, tilt);
    const out = renderCropStraighten(s, { cx: 0, cy: 0, cw: W, ch: H }, W, H, -tilt);
    const m = measureTilt(out.out);
    check(
      `tilt ${tilt > 0 ? '+' : ''}${tilt}° → straighten ${tilt > 0 ? '−' : '+'}${Math.abs(tilt)}° levels (and no blanks)`,
      Math.abs(m) < 0.4 && out.outside === 0,
      `measured ${m.toFixed(3)}° outside=${out.outside}`
    );
  }
}

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
if (failures > 0) process.exit(1);
