import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { MeasurementAnnotation } from '@contourlab/shared-types';

export type MeasurementsByViewport = Record<string, MeasurementAnnotation[]>;

export const NO_MEASUREMENTS: MeasurementAnnotation[] = [];

interface MeasurementState {
  bySeries: Record<string, MeasurementsByViewport>;
  notice: string | null;
  add: (seriesUID: string, viewportId: string, annotation: MeasurementAnnotation) => void;
  remove: (seriesUID: string, viewportId: string, id: string) => void;
  /** Merges stored annotations into memory by id: what is already in memory is kept. */
  hydrate: (seriesUID: string, stored: MeasurementsByViewport) => void;
  setNotice: (notice: string | null) => void;
}

export const useMeasurementStore = create<MeasurementState>()(
  immer((set) => ({
    bySeries: {},
    notice: null,
    add: (seriesUID, viewportId, annotation) =>
      set((state) => {
        const byViewport = (state.bySeries[seriesUID] ??= {});
        (byViewport[viewportId] ??= []).push(annotation);
      }),
    remove: (seriesUID, viewportId, id) =>
      set((state) => {
        const list = state.bySeries[seriesUID]?.[viewportId];
        if (!list) return;
        state.bySeries[seriesUID][viewportId] = list.filter((entry) => entry.id !== id);
      }),
    hydrate: (seriesUID, stored) =>
      set((state) => {
        const byViewport = (state.bySeries[seriesUID] ??= {});
        for (const [viewportId, entries] of Object.entries(stored)) {
          const inMemory = byViewport[viewportId] ?? [];
          const known = new Set(inMemory.map((entry) => entry.id));
          byViewport[viewportId] = [...entries.filter((entry) => !known.has(entry.id)), ...inMemory];
        }
      }),
    setNotice: (notice) =>
      set((state) => {
        state.notice = notice;
      }),
  }))
);
