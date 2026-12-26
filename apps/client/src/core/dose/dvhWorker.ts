/// <reference lib="webworker" />
import type { DoseGrid } from '@contourlab/shared-types';
import { computeDvh, type DvhInput } from './dvh';

export type DvhWorkerRequest = { type: 'grid'; grid: DoseGrid | null } | { type: 'compute'; input: DvhInput };
export type DvhWorkerResponse =
  | { type: 'result'; result: ReturnType<typeof computeDvh> }
  | { type: 'error'; structureId: string; revision: number; message: string };

let grid: DoseGrid | null = null;

self.onmessage = (event: MessageEvent<DvhWorkerRequest>) => {
  const message = event.data;
  if (message.type === 'grid') {
    grid = message.grid;
    return;
  }
  const { input } = message;
  if (!grid) {
    self.postMessage({ type: 'error', structureId: input.structureId, revision: input.revision, message: 'No dose is loaded.' } satisfies DvhWorkerResponse);
    return;
  }
  try {
    const result = computeDvh(grid, input);
    // Handed over, not copied: the samples of a body outline are millions, and copying them holds up the page.
    self.postMessage({ type: 'result', result } satisfies DvhWorkerResponse, [result.sortedDoseGy.buffer, result.cumulativeVolumeCc.buffer]);
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    self.postMessage({ type: 'error', structureId: input.structureId, revision: input.revision, message: text } satisfies DvhWorkerResponse);
  }
};
