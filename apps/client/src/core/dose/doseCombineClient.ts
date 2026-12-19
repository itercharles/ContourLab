import type { DoseGrid } from '@contourlab/shared-types';
import type { CombineOperation, CombineResult } from './doseCombine';
import type { DoseCombineRequest, DoseCombineResponse } from './doseCombineWorker';

/** The part of a Worker the client uses, so tests can pass a fake (SWDD-027). */
export interface CombineWorkerLike {
  postMessage(message: DoseCombineRequest): void;
  onmessage: ((event: MessageEvent<DoseCombineResponse>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  terminate(): void;
}

export function createDoseCombineWorker(): CombineWorkerLike {
  return new Worker(new URL('./doseCombineWorker.ts', import.meta.url), { type: 'module' }) as unknown as CombineWorkerLike;
}

/**
 * Combines two doses off the main thread. Each request carries a token; an answer whose token is
 * no longer current is dropped and its promise settles with null (SRS-068 T4).
 */
export class DoseCombineClient {
  private token = 0;
  private pending: ((result: CombineResult | null) => void) | null = null;

  constructor(private readonly worker: CombineWorkerLike) {
    worker.onmessage = (event) => {
      const { token, result } = event.data;
      if (token !== this.token) return;
      this.settle(result);
    };
    worker.onerror = (event) => {
      this.settle({ ok: false, reason: `The doses could not be combined: ${event.message || 'the worker failed'}` });
    };
  }

  combine(first: DoseGrid, second: DoseGrid, operation: CombineOperation): Promise<CombineResult | null> {
    this.cancel();
    this.token += 1;
    const token = this.token;
    return new Promise((resolve) => {
      this.pending = resolve;
      this.worker.postMessage({ token, first, second, operation });
    });
  }

  /** Drops the answer of the request in flight; its promise settles with null. */
  cancel(): void {
    this.token += 1;
    this.settle(null);
  }

  dispose(): void {
    this.cancel();
    this.worker.terminate();
  }

  private settle(result: CombineResult | null): void {
    const resolve = this.pending;
    this.pending = null;
    resolve?.(result);
  }
}
