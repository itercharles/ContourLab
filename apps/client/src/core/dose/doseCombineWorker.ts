/// <reference lib="webworker" />
import type { DoseGrid } from '@contourlab/shared-types';
import { combineDoses, type CombineOperation, type CombineResult } from './doseCombine';

export interface DoseCombineRequest {
  token: number;
  first: DoseGrid;
  second: DoseGrid;
  operation: CombineOperation;
}
export interface DoseCombineResponse {
  token: number;
  result: CombineResult;
}

self.onmessage = (event: MessageEvent<DoseCombineRequest>) => {
  const { token, first, second, operation } = event.data;
  let result: CombineResult;
  try {
    result = combineDoses(first, second, operation);
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    result = { ok: false, reason: `The doses could not be combined: ${text}` };
  }
  const transfer = result.ok ? [result.grid.doseGy.buffer] : [];
  self.postMessage({ token, result } satisfies DoseCombineResponse, transfer);
};
