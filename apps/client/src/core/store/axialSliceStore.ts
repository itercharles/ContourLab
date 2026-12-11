import { create } from 'zustand';
import type { SeriesFrame } from '../contouring/previousContourSlice';

export interface AxialSlice {
  sopInstanceUID: string;
  slicePosition: number;
  tolerance: number;
}

interface AxialSliceState {
  current: AxialSlice | null;
  frames: SeriesFrame[];
  publish: (current: AxialSlice | null, frames: SeriesFrame[]) => void;
}

/** The slice the axial viewport shows, published by its contour overlay for the contour bar's slice actions. */
export const useAxialSliceStore = create<AxialSliceState>((set) => ({
  current: null,
  frames: [],
  publish: (current, frames) => set({ current, frames }),
}));
