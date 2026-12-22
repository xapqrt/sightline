/// <reference lib="webworker" />
/**
 * Dedicated Web Worker for Sightline Filmic v2 full-res pixel processing.
 * Receives a transferable RGBA8 ArrayBuffer, runs `processFilmicBuffer`, and
 * transfers the buffer back with zero copy.
 */

import { processFilmicBuffer, type FilmicJobPayload, type FilmicJobResult } from './renderCore';

const workerScope = self as unknown as DedicatedWorkerGlobalScope;

workerScope.onmessage = (event: MessageEvent<FilmicJobPayload>) => {
  const { id, buffer, width, height, edit, adj, grade, gradeK } = event.data;
  const pixels = new Uint8ClampedArray(buffer);
  processFilmicBuffer(pixels, width, height, edit, adj, grade, gradeK);
  const result: FilmicJobResult = { id, buffer, width, height };
  workerScope.postMessage(result, [buffer]);
};
