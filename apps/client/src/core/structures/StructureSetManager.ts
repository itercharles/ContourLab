import { v4 as uuidv4 } from 'uuid';
import type { ContourSlice, Structure, StructureSet, StructureType } from '@contourlab/shared-types';
import {
  DEFAULT_COLORS_BY_TYPE,
  getSequentialColor,
  inferTypeFromName,
} from './NamingConventions';
import { computeVolume } from './VolumeCalculator';
import { useStructureStore } from '../store/structureStore';
import { useVolumeStore } from '../store/volumeStore';
import { structureVolumeOn } from './volumeRefresh';

export const StructureSetManager = {
  createStructureSet(referencedSeriesUID: string): StructureSet {
    const ss: StructureSet = {
      id: uuidv4(),
      label: 'Structure Set',
      referencedSeriesUID,
      structures: [],
      version: 1,
    };
    useStructureStore.getState().addStructureSet(ss);
    return ss;
  },

  syncSelectionToSeries(referencedSeriesUID: string | null): void {
    const store = useStructureStore.getState();

    if (!referencedSeriesUID) {
      store.setActiveStructureSet(null);
      store.setActiveStructure(null);
      return;
    }

    const activeSet = store.structureSets.find(
      (structureSet) =>
        structureSet.id === store.activeStructureSetId &&
        structureSet.referencedSeriesUID === referencedSeriesUID
    );

    if (!activeSet) {
      store.setActiveStructureSet(null);
      store.setActiveStructure(null);
      return;
    }

    const activeStructureStillValid =
      !!activeSet.structures.find((structure) => structure.id === store.activeStructureId);

    store.setActiveStructureSet(activeSet.id);
    if (activeStructureStillValid) {
      return;
    }

    store.setActiveStructure(activeSet.structures[0]?.id ?? null);
  },

  createStructure(
    setId: string,
    name: string,
    type?: StructureType,
    color?: [number, number, number]
  ): Structure {
    const store = useStructureStore.getState();
    const ss = store.structureSets.find((s) => s.id === setId);
    if (!ss) {
      throw new Error('Structure set not found.');
    }
    if (!isUniqueStructureName(ss, name)) {
      throw new Error(`Structure "${name.trim()}" already exists in this structure set.`);
    }
    const index = ss?.structures.length ?? 0;

    const resolvedType = type ?? inferTypeFromName(name);
    const resolvedColor =
      color ?? DEFAULT_COLORS_BY_TYPE[resolvedType] ?? getSequentialColor(index);

    const structure: Structure = {
      id: uuidv4(),
      name,
      type: resolvedType,
      color: resolvedColor,
      contours: [],
      isVisible: true,
      isLocked: false,
      volume_cc: 0,
    };

    store.addStructure(setId, structure);
    store.setActiveStructure(structure.id);
    return structure;
  },

  renameStructure(setId: string, structureId: string, name: string): void {
    const normalizedName = name.trim();
    if (!normalizedName) {
      throw new Error('Structure name is required.');
    }

    const store = useStructureStore.getState();
    const ss = store.structureSets.find((s) => s.id === setId);
    if (!ss) {
      throw new Error('Structure set not found.');
    }

    if (!isUniqueStructureName(ss, normalizedName, structureId)) {
      throw new Error(`Structure "${normalizedName}" already exists in this structure set.`);
    }

    // The type is the user's to set (SYS-003); it is inferred from a name only when a structure is created.
    store.updateStructure(setId, structureId, { name: normalizedName });
    store.setActiveStructure(structureId);
  },

  duplicateStructure(setId: string, structureId: string): Structure {
    const store = useStructureStore.getState();
    const ss = store.structureSets.find((s) => s.id === setId);
    if (!ss) {
      throw new Error('Structure set not found.');
    }
    const source = ss.structures.find((s) => s.id === structureId);
    if (!source) {
      throw new Error('Structure not found.');
    }

    const structure: Structure = {
      id: uuidv4(),
      name: nextCopyName(ss, source.name),
      type: source.type,
      color: nextColorDifferentFrom(source.color, ss.structures.length),
      contours: source.contours.map((contour) => ({
        ...contour,
        points: new Float32Array(contour.points),
      })),
      isVisible: true,
      isLocked: false,
      // Same contours on the same image set; installVolumeRefresh confirms it from the contours.
      volume_cc: source.volume_cc ?? 0,
      ...(source.otherContours
        ? { otherContours: source.otherContours.map((contour) => ({ ...contour, points: [...contour.points] })) }
        : {}),
      ...(source.interpretedType === undefined ? {} : { interpretedType: source.interpretedType }),
    };

    store.addStructure(setId, structure);
    store.setActiveStructure(structure.id);
    return structure;
  },

  // A new structure holding `contours` (e.g. a margin result), typed like its source. The volume is left at 0
  // for installVolumeRefresh to compute from the new contours.
  createStructureFromContours(
    setId: string,
    sourceId: string,
    contours: ContourSlice[],
    nameBase: string
  ): Structure {
    const store = useStructureStore.getState();
    const ss = store.structureSets.find((s) => s.id === setId);
    if (!ss) {
      throw new Error('Structure set not found.');
    }
    const source = ss.structures.find((s) => s.id === sourceId);
    if (!source) {
      throw new Error('Structure not found.');
    }

    const structure: Structure = {
      id: uuidv4(),
      name: nextUniqueName(ss, nameBase),
      type: source.type,
      color: nextColorDifferentFrom(source.color, ss.structures.length),
      contours: contours.map((contour) => ({
        ...contour,
        points: new Float32Array(contour.points),
      })),
      isVisible: true,
      isLocked: false,
      volume_cc: 0,
    };

    store.addStructure(setId, structure);
    store.setActiveStructure(structure.id);
    return structure;
  },

  isStructureNameAvailable(setId: string, name: string, exceptStructureId?: string): boolean {
    const ss = useStructureStore.getState().structureSets.find((s) => s.id === setId);
    return !!ss && isUniqueStructureName(ss, name, exceptStructureId);
  },

  refreshVolume(
    setId: string,
    structureId: string,
    sliceThickness_mm: number
  ): void {
    const store = useStructureStore.getState();
    const ss = store.structureSets.find((s) => s.id === setId);
    const structure = ss?.structures.find((s) => s.id === structureId);
    if (!structure) return;

    // Use the image set's own slice positions when it is loaded, so this agrees with the automatic
    // refresh (installVolumeRefresh); the thickness is only the fallback.
    const series = useVolumeStore.getState().loadedSeries.find((s) => s.seriesUID === ss?.referencedSeriesUID);
    const volume_cc = series
      ? structureVolumeOn(structure, series, sliceThickness_mm)
      : computeVolume(structure, sliceThickness_mm);
    store.setStructureVolume(setId, structureId, volume_cc);
  },
};

function isUniqueStructureName(
  structureSet: StructureSet,
  name: string,
  exceptStructureId?: string
): boolean {
  const normalized = normalizeStructureName(name);
  return !structureSet.structures.some(
    (structure) =>
      structure.id !== exceptStructureId &&
      normalizeStructureName(structure.name) === normalized
  );
}

export function nextUniqueName(structureSet: StructureSet, base: string): string {
  const trimmed = base.trim();
  if (isUniqueStructureName(structureSet, trimmed)) return trimmed;
  for (let n = 2; ; n += 1) {
    const candidate = `${trimmed} ${n}`;
    if (isUniqueStructureName(structureSet, candidate)) return candidate;
  }
}

function nextCopyName(structureSet: StructureSet, sourceName: string): string {
  const base = `${sourceName.trim()}_copy`;
  if (isUniqueStructureName(structureSet, base)) return base;
  for (let n = 2; ; n += 1) {
    const candidate = `${base}${n}`;
    if (isUniqueStructureName(structureSet, candidate)) return candidate;
  }
}

function nextColorDifferentFrom(
  source: [number, number, number],
  startIndex: number
): [number, number, number] {
  for (let offset = 0; ; offset += 1) {
    const color = getSequentialColor(startIndex + offset);
    if (color.some((channel, i) => channel !== source[i])) return color;
  }
}

function normalizeStructureName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toUpperCase();
}
