import type { DoseGrid, DvhResult } from '@contourlab/shared-types';
import type { DvhInput } from './dvh';
import type { DvhWorkerRequest, DvhWorkerResponse } from './dvhWorker';

/** The part of a Worker the client uses, so tests can pass a fake (SWDD-023). */
export interface WorkerLike {
  postMessage(message: DvhWorkerRequest, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<DvhWorkerResponse>) => void) | null;
  terminate(): void;
}

export interface DvhClientHandlers {
  onResult: (result: DvhResult) => void;
  onError: (structureId: string, revision: number, message: string) => void;
}

export function createDvhWorker(): WorkerLike {
  return new Worker(new URL('./dvhWorker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;
}

/** Posts the grid once and structures on demand; drops results for a revision that is no longer current. */
export class DvhClient {
  private readonly latest = new Map<string, number>();

  constructor(private readonly worker: WorkerLike, private readonly handlers: DvhClientHandlers) {
    worker.onmessage = (event) => {
      const message = event.data;
      if (message.type === 'result') {
        if (this.latest.get(message.result.structureId) !== message.result.revision) return;
        handlers.onResult(message.result);
      } else {
        if (this.latest.get(message.structureId) !== message.revision) return;
        handlers.onError(message.structureId, message.revision, message.message);
      }
    };
  }

  setGrid(grid: DoseGrid | null): void {
    this.latest.clear();
    // The worker gets its own copy of the dose values; the store keeps the original for drawing.
    if (!grid) {
      this.worker.postMessage({ type: 'grid', grid: null });
      return;
    }
    const copy: DoseGrid = { ...grid, doseGy: new Float32Array(grid.doseGy) };
    this.worker.postMessage({ type: 'grid', grid: copy }, [copy.doseGy.buffer]);
  }

  compute(input: DvhInput): void {
    this.latest.set(input.structureId, input.revision);
    this.worker.postMessage({ type: 'compute', input });
  }

  forget(structureId: string): void {
    this.latest.delete(structureId);
  }

  dispose(): void {
    this.worker.terminate();
  }
}
