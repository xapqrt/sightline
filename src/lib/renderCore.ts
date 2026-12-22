/**
 * DOM-free pixel-processing core shared between the main thread and
 * `renderWorker.ts`. Keeping a single function here guarantees byte-for-byte
 * parity between sync and worker rendering paths.
 */

import type { Adjustments, EditState } from '../types';
import {
  applyLinearDenoise,
  applyOutputSharpen,
  hasAnyHsl,
  processFilmicPixels,
  type FilmicLookGrade,
} from './develop';

export interface FilmicJobPayload {
  id: number;
  buffer: ArrayBuffer;
  width: number;
  height: number;
  edit: EditState;
  adj: Adjustments;
  grade: FilmicLookGrade;
  gradeK: number;
}

export interface FilmicJobResult {
  id: number;
  buffer: ArrayBuffer;
  width: number;
  height: number;
}

/**
 * Process an RGBA8 pixel buffer in place using the Sightline Filmic v2 pipeline.
 * Safe to invoke from a Web Worker, Node verification script, or main thread.
 */
export function processFilmicBuffer(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  edit: EditState,
  adj: Adjustments,
  grade: FilmicLookGrade,
  gradeK: number,
): void {
  const dev = edit.develop;
  const denoise = dev?.denoise ?? 0;
  const sharpen = dev?.sharpen ?? 0;
  if (denoise > 2) applyLinearDenoise(data, w, h, denoise);
  processFilmicPixels(data, {
    width: w,
    height: h,
    adjustments: adj,
    hsl: hasAnyHsl(edit.hsl) ? edit.hsl : null,
    grade,
    gradeK,
    develop: {
      dehaze: dev?.dehaze ?? 0,
      sharpen,
      denoise,
      shoulder: dev?.shoulder ?? 55,
    },
    seed: 17 + (edit.frameNumber || 1) * 131,
  });
  if (sharpen > 2) applyOutputSharpen(data, w, h, sharpen);
}
