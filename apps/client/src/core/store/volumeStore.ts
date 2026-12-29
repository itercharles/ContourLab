import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { Volume, Patient, Study, Series } from '@contourlab/shared-types';

export interface LoadedSeries {
  seriesUID: string;
  cornerstoneVolumeId: string;
  volume: Volume;
  patient: Patient;
  study: Study;
  series: Series;
}

interface VolumeState {
  loadedSeries: LoadedSeries[];
  activeSeriesUID: string | null;
  /** The image set whose images are not on the views yet: set with every change of the active one, cleared by the viewer. */
  imagesPendingSeriesUID: string | null;
  isLoading: boolean;
  loadError: string | null;
  setImagesPending: (uid: string | null) => void;
  addSeries: (s: LoadedSeries) => void;
  /** Takes image sets that are not shown out of the workspace. */
  removeSeries: (uids: string[]) => void;
  setActiveSeries: (uid: string) => void;
  setLoading: (v: boolean) => void;
  setError: (msg: string | null) => void;
  clearAll: () => void;
}

export const useVolumeStore = create<VolumeState>()(
  immer((set) => ({
    loadedSeries: [],
    activeSeriesUID: null,
    imagesPendingSeriesUID: null,
    isLoading: false,
    loadError: null,
    setImagesPending: (uid) =>
      set((state) => {
        state.imagesPendingSeriesUID = uid;
      }),
    addSeries: (s) =>
      set((state) => {
        const existingIndex = state.loadedSeries.findIndex(
          (series) => series.seriesUID === s.seriesUID
        );

        if (existingIndex === -1) {
          state.loadedSeries.push(s);
        } else {
          state.loadedSeries[existingIndex] = s;
        }

        if (state.activeSeriesUID !== s.seriesUID) state.imagesPendingSeriesUID = s.seriesUID;
        state.activeSeriesUID = s.seriesUID;
      }),
    removeSeries: (uids) =>
      set((state) => {
        state.loadedSeries = state.loadedSeries.filter(
          ({ seriesUID }) => seriesUID === state.activeSeriesUID || !uids.includes(seriesUID)
        );
      }),
    setActiveSeries: (uid) =>
      set((state) => {
        if (state.activeSeriesUID !== uid) state.imagesPendingSeriesUID = uid;
        state.activeSeriesUID = uid;
      }),
    setLoading: (v) =>
      set((state) => {
        state.isLoading = v;
      }),
    setError: (msg) =>
      set((state) => {
        state.loadError = msg;
      }),
    clearAll: () =>
      set((state) => {
        state.loadedSeries = [];
        state.activeSeriesUID = null;
        state.imagesPendingSeriesUID = null;
      }),
  }))
);

/** True until the views show the images of the active image set; nothing is drawn or measured before that. */
export function imagesPending(state: Pick<VolumeState, 'activeSeriesUID' | 'imagesPendingSeriesUID'>): boolean {
  return state.activeSeriesUID !== null && state.imagesPendingSeriesUID === state.activeSeriesUID;
}
