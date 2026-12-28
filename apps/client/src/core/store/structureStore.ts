import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { Structure, StructureSet, ContourSlice } from '@contourlab/shared-types';

/** What an edit of a structure can change; showing and hiding it is no edit (setStructureVisible). */
export type StructurePatch = Partial<Omit<Structure, 'isVisible'>>;

interface StructureState {
  structureSets: StructureSet[];
  activeStructureSetId: string | null;
  activeStructureId: string | null;
  dirtySeriesUIDs: string[];
  repositoryDirtySeriesUIDs: string[];
  /** The loads under way: a structure set being fetched, or a local draft looked up. The structures of those series cannot be edited. */
  structureLoads: StructureLoad[];
  /** How often each series was edited; a load compares it to know whether structures changed since it began. */
  editRevisions: Record<string, number>;
  /** Returns the token that ends this load and no other. */
  beginStructureLoad: (seriesUID: string, kind: StructureLoad['kind']) => number;
  endStructureLoad: (token: number) => void;
  addStructureSet: (ss: StructureSet) => void;
  replaceStructureSets: (structureSets: StructureSet[]) => void;
  replaceStructureSetForSeries: (structureSet: StructureSet) => void;
  setActiveStructureSet: (id: string | null) => void;
  setActiveStructure: (id: string | null) => void;
  markSeriesDirty: (seriesUID: string) => void;
  markSeriesClean: (seriesUID: string) => void;
  markSeriesRepositoryClean: (seriesUID: string) => void;
  addStructure: (setId: string, s: Structure) => void;
  updateStructure: (setId: string, structureId: string, patch: StructurePatch) => void;
  /** Shows or hides a structure. It is a view setting, not an edit, so it does not mark the series unsaved. */
  setStructureVisible: (setId: string, structureId: string, isVisible: boolean) => void;
  deleteStructure: (setId: string, structureId: string) => void;
  /** Records a volume derived from the contours. It is not an edit, so it does not mark the series unsaved. */
  setStructureVolume: (setId: string, structureId: string, volume_cc: number, seriesUID?: string) => void;
  addContourSlice: (setId: string, structureId: string, slice: ContourSlice) => void;
  updateContourSlice: (
    setId: string,
    structureId: string,
    slicePos: number,
    slice: ContourSlice
  ) => void;
}

export interface StructureLoad {
  token: number;
  seriesUID: string;
  kind: 'repository' | 'draft';
}

let lastLoadToken = 0;

function findStructure(state: StructureState, setId: string, structureId: string) {
  const ss = state.structureSets.find((s) => s.id === setId);
  if (!ss) return null;
  return ss.structures.find((s) => s.id === structureId) ?? null;
}

function markSeriesDirty(state: StructureState, seriesUID: string) {
  state.editRevisions[seriesUID] = (state.editRevisions[seriesUID] ?? 0) + 1;
  if (!state.dirtySeriesUIDs.includes(seriesUID)) {
    state.dirtySeriesUIDs.push(seriesUID);
  }
  if (!state.repositoryDirtySeriesUIDs.includes(seriesUID)) {
    state.repositoryDirtySeriesUIDs.push(seriesUID);
  }
}

export const useStructureStore = create<StructureState>()(
  immer((set) => ({
    structureSets: [],
    activeStructureSetId: null,
    activeStructureId: null,
    dirtySeriesUIDs: [],
    repositoryDirtySeriesUIDs: [],
    structureLoads: [],
    editRevisions: {},

    beginStructureLoad: (seriesUID, kind) => {
      lastLoadToken += 1;
      const token = lastLoadToken;
      set((state) => {
        state.structureLoads.push({ token, seriesUID, kind });
      });
      return token;
    },

    endStructureLoad: (token) =>
      set((state) => {
        state.structureLoads = state.structureLoads.filter((load) => load.token !== token);
      }),

    addStructureSet: (ss) =>
      set((state) => {
        state.structureSets.push(ss);
        if (state.activeStructureSetId === null) state.activeStructureSetId = ss.id;
        markSeriesDirty(state, ss.referencedSeriesUID);
      }),

    replaceStructureSets: (structureSets) =>
      set((state) => {
        state.structureSets = structureSets;
      }),

    replaceStructureSetForSeries: (structureSet) =>
      set((state) => {
        state.structureSets = [
          ...state.structureSets.filter(
            (existing) => existing.referencedSeriesUID !== structureSet.referencedSeriesUID
          ),
          structureSet,
        ];
        state.activeStructureSetId = structureSet.id;
        state.activeStructureId = structureSet.structures[0]?.id ?? null;
        markSeriesDirty(state, structureSet.referencedSeriesUID);
      }),

    setActiveStructureSet: (id) =>
      set((state) => {
        state.activeStructureSetId = id;
      }),

    setActiveStructure: (id) =>
      set((state) => {
        state.activeStructureId = id;
      }),

    markSeriesDirty: (seriesUID) =>
      set((state) => {
        markSeriesDirty(state, seriesUID);
      }),

    markSeriesClean: (seriesUID) =>
      set((state) => {
        state.dirtySeriesUIDs = state.dirtySeriesUIDs.filter((uid) => uid !== seriesUID);
      }),

    markSeriesRepositoryClean: (seriesUID) =>
      set((state) => {
        state.repositoryDirtySeriesUIDs = state.repositoryDirtySeriesUIDs.filter((uid) => uid !== seriesUID);
      }),

    addStructure: (setId, s) =>
      set((state) => {
        const ss = state.structureSets.find((x) => x.id === setId);
        if (!ss) return;
        ss.structures.push(s);
        markSeriesDirty(state, ss.referencedSeriesUID);
      }),

    updateStructure: (setId, structureId, patch) =>
      set((state) => {
        const ss = state.structureSets.find((x) => x.id === setId);
        if (!ss) return;
        const idx = ss.structures.findIndex((s) => s.id === structureId);
        if (idx !== -1) {
          // A locked structure keeps its type and contours; the lock can still be released, and
          // colour and name stay editable.
          const releasesLock = patch.isLocked === false;
          const locked = (ss.structures[idx].isLocked ?? false) && !releasesLock;
          const applied = { ...patch };
          if (locked) {
            delete applied.type;
            delete applied.interpretedType;
            delete applied.contours;
          }
          Object.assign(ss.structures[idx], applied);
          markSeriesDirty(state, ss.referencedSeriesUID);
        }
      }),

    setStructureVisible: (setId, structureId, isVisible) =>
      set((state) => {
        const structure = findStructure(state, setId, structureId);
        if (structure) structure.isVisible = isVisible;
      }),

    // The caller names the image set when it knows it, so a volume computed for one never lands on another.
    setStructureVolume: (setId, structureId, volume_cc, seriesUID) =>
      set((state) => {
        const structure = state.structureSets
          .find((x) => x.id === setId && (seriesUID === undefined || x.referencedSeriesUID === seriesUID))
          ?.structures.find((s) => s.id === structureId);
        if (structure) structure.volume_cc = volume_cc;
      }),

    deleteStructure: (setId, structureId) =>
      set((state) => {
        const ss = state.structureSets.find((x) => x.id === setId);
        if (!ss) return;
        // A locked structure cannot be deleted; unlock it first.
        if (ss.structures.find((s) => s.id === structureId)?.isLocked) return;
        ss.structures = ss.structures.filter((s) => s.id !== structureId);
        if (state.activeStructureId === structureId) state.activeStructureId = null;
        markSeriesDirty(state, ss.referencedSeriesUID);
      }),

    addContourSlice: (setId, structureId, slice) =>
      set((state) => {
        const ss = state.structureSets.find((x) => x.id === setId);
        if (!ss) return;
        const structure = ss.structures.find((s) => s.id === structureId);
        if (structure) {
          structure.contours.push(slice);
          markSeriesDirty(state, ss.referencedSeriesUID);
        }
      }),

    updateContourSlice: (setId, structureId, slicePos, slice) =>
      set((state) => {
        const ss = state.structureSets.find((x) => x.id === setId);
        if (!ss) return;
        const structure = ss.structures.find((s) => s.id === structureId);
        if (!structure) return;
        const idx = structure.contours.findIndex((c) => c.slicePosition === slicePos);
        if (idx !== -1) {
          // Replace entirely — do not mutate Float32Array in place through Immer
          structure.contours[idx] = slice;
        } else {
          structure.contours.push(slice);
        }
        markSeriesDirty(state, ss.referencedSeriesUID);
      }),
  }))
);
