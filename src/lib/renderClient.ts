/**
 * Main-thread client for `renderWorker.ts` with feature detection, transferable
 * zero-copy buffers, latest-wins cancellation for previews, and automatic sync fallback.
 */

import type { Adjustments, EditState } from '../types';
import type { FilmicLookGrade } from './develop';
import { processFilmicBuffer, type FilmicJobPayload, type FilmicJobResult } from './renderCore';

interface PendingJob {
  resolve: (buffer: ArrayBuffer) => void;
  reject: (err: unknown) => void;
}

let cachedWorker: Worker | null | undefined;
let nextJobId = 1;
const pending = new Map<number, PendingJob>();

export function isRenderWorkerSupported(): boolean {
  return typeof Worker !== 'undefined';
}

function getWorker(): Worker | null {
  if (cachedWorker !== undefined) return cachedWorker;
  if (!isRenderWorkerSupported()) {
    cachedWorker = null;
    return null;
  }
  try {
    const worker = new Worker(new URL('./renderWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<FilmicJobResult>) => {
      const { id, buffer } = event.data;
      const entry = pending.get(id);
      if (entry) {
        pending.delete(id);
        entry.resolve(buffer);
      }
    };
    worker.onerror = (err) => {
      for (const [, entry] of pending) entry.reject(err);
      pending.clear();
      cachedWorker = null;
    };
    cachedWorker = worker;
    return worker;
  } catch {
    cachedWorker = null;
    return null;
  }
}

/**
 * Run Filmic v2 pixel processing off the main thread when Workers are available.
 * Always falls back cleanly to the exact same `processFilmicBuffer` on sync paths.
 */
export async function processFilmicAsync(
  imageData: ImageData,
  edit: EditState,
  adj: Adjustments,
  grade: FilmicLookGrade,
  gradeK: number,
  options?: { dropStale?: boolean },
): Promise<ImageData> {
  const worker = getWorker();
  if (!worker) {
    processFilmicBuffer(imageData.data, imageData.width, imageData.height, edit, adj, grade, gradeK);
    return imageData;
  }

  if (options?.dropStale) {
    for (const [staleId, entry] of pending) {
      pending.delete(staleId);
      entry.reject(new DOMException('Superseded by newer render job', 'AbortError'));
    }
  }

  const id = nextJobId++;
  // Copy into a dedicated transferable buffer so callers retain no aliased view.
  const copy = new Uint8ClampedArray(imageData.data);
  const payload: FilmicJobPayload = {
    id,
    buffer: copy.buffer,
    width: imageData.width,
    height: imageData.height,
    edit,
    adj,
    grade,
    gradeK,
  };

  try {
    const outBuffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage(payload, [copy.buffer]);
    });
    return new ImageData(new Uint8ClampedArray(outBuffer), imageData.width, imageData.height);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    processFilmicBuffer(imageData.data, imageData.width, imageData.height, edit, adj, grade, gradeK);
    return imageData;
  }
}
