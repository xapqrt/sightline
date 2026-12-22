/**
 * Parity harness for Wave 6a: verifies that the shared DOM-free renderCore
 * produces byte-identical output whether run directly or over a transferred
 * ArrayBuffer (matching `renderWorker.ts` serialization).
 */

import { processFilmicBuffer } from '../src/lib/renderCore';
import type { Adjustments, EditState } from '../src/types';

const W = 64;
const H = 48;
const src = new Uint8ClampedArray(W * H * 4);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    src[i] = (x * 4) & 255;
    src[i + 1] = (y * 5) & 255;
    src[i + 2] = ((x + y) * 3) & 255;
    src[i + 3] = 255;
  }
}

const adj: Adjustments = {
  exposure: 18,
  contrast: 12,
  highlights: -15,
  shadows: 20,
  clarity: 10,
  warmth: 12,
  tint: -4,
  saturation: 8,
  vibrance: 10,
  fade: 6,
  grain: 14,
  halation: 0,
  lightLeak: 0,
  vignette: 0,
  softness: 0,
};

const edit: EditState = {
  crop: { x: 0, y: 0, w: 1, h: 1 },
  straighten: 0,
  look: 'portra',
  lookIntensity: 80,
  adjustments: adj,
  develop: { engine: 'filmic', dehaze: 15, denoise: 10, sharpen: 20, shoulder: 55 },
  hsl: {
    red: { hue: 0, sat: 5, lum: 0 },
    orange: { hue: -3, sat: 8, lum: 4 },
    yellow: { hue: 0, sat: 0, lum: 0 },
    green: { hue: 0, sat: -6, lum: 0 },
    aqua: { hue: 0, sat: 0, lum: 0 },
    blue: { hue: 4, sat: 10, lum: -5 },
    purple: { hue: 0, sat: 0, lum: 0 },
    magenta: { hue: 0, sat: 0, lum: 0 },
  },
  border: 'plain',
  lightLeakStyle: 'amber',
  caption: '',
  showDateOnSpecs: false,
  frameNumber: 3,
};

const grade = {
  r: 1.04,
  g: 1.01,
  b: 0.94,
  shadowTone: [6, 10, 14] as [number, number, number],
  highlightTone: [18, 10, -4] as [number, number, number],
};

// Path A: sync direct
const a = new Uint8ClampedArray(src);
processFilmicBuffer(a, W, H, edit, adj, grade, 0.8);

// Path B: worker-style ArrayBuffer clone / transfer round trip
const bCopy = new Uint8ClampedArray(src);
const clonedPayload = structuredClone({
  buffer: bCopy.buffer,
  width: W,
  height: H,
  edit,
  adj,
  grade,
  gradeK: 0.8,
});
const b = new Uint8ClampedArray(clonedPayload.buffer);
processFilmicBuffer(b, clonedPayload.width, clonedPayload.height, clonedPayload.edit, clonedPayload.adj, clonedPayload.grade, clonedPayload.gradeK);

let maxDiff = 0;
let diffCount = 0;
for (let i = 0; i < a.length; i++) {
  const d = Math.abs(a[i] - b[i]);
  if (d > maxDiff) maxDiff = d;
  if (d > 0) diffCount++;
}

if (maxDiff === 0) {
  console.log(`PASS  renderCore sync vs worker-transfer parity: byte-identical (0/${a.length} diffs)`);
  process.exit(0);
} else {
  console.error(`FAIL  renderCore parity: maxDiff=${maxDiff}, diffCount=${diffCount}`);
  process.exit(1);
}
