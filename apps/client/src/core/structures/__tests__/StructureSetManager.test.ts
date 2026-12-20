import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Structure, StructureSet } from '@contourlab/shared-types';

const mockStore = {
  structureSets: [] as StructureSet[],
  activeStructureSetId: null as string | null,
  activeStructureId: null as string | null,
  addStructureSet: vi.fn(),
  setActiveStructureSet: vi.fn((id: string | null) => {
    mockStore.activeStructureSetId = id;
  }),
  setActiveStructure: vi.fn((id: string | null) => {
    mockStore.activeStructureId = id;
  }),
  addStructure: vi.fn(),
  updateStructure: vi.fn((setId: string, structureId: string, patch: Partial<Structure>) => {
    const ss = mockStore.structureSets.find((structureSet) => structureSet.id === setId);
    const structure = ss?.structures.find((item) => item.id === structureId);
    if (structure) {
      Object.assign(structure, patch);
    }
  }),
};

vi.mock('../../store/structureStore', () => ({
  useStructureStore: {
    getState: vi.fn(() => mockStore),
  },
}));

import { StructureSetManager, nextUniqueName } from '../StructureSetManager';

function makeStructure(id: string): Structure {
  return {
    id,
    name: id,
    type: 'OAR',
    color: [255, 0, 0],
    contours: [],
    isVisible: true,
    isLocked: false,
    volume_cc: 0,
  };
}

function makeStructureSet(
  id: string,
  referencedSeriesUID: string,
  structures: Structure[]
): StructureSet {
  return {
    id,
    label: id,
    referencedSeriesUID,
    structures,
    version: 1,
  };
}

beforeEach(() => {
  mockStore.structureSets = [];
  mockStore.activeStructureSetId = null;
  mockStore.activeStructureId = null;
  vi.clearAllMocks();
});

describe('StructureSetManager.syncSelectionToSeries', () => {
  it('clears active selection when no series is active', () => {
    StructureSetManager.syncSelectionToSeries(null);

    expect(mockStore.setActiveStructureSet).toHaveBeenCalledWith(null);
    expect(mockStore.setActiveStructure).toHaveBeenCalledWith(null);
  });

  it('does not implicitly activate the first matching structure set', () => {
    mockStore.structureSets = [
      makeStructureSet('ss-1', 'series-a', [makeStructure('heart'), makeStructure('lung')]),
    ];

    StructureSetManager.syncSelectionToSeries('series-a');

    expect(mockStore.setActiveStructureSet).toHaveBeenCalledWith(null);
    expect(mockStore.setActiveStructure).toHaveBeenCalledWith(null);
  });

  it('preserves the active structure when it still belongs to the active series', () => {
    mockStore.structureSets = [
      makeStructureSet('ss-1', 'series-a', [makeStructure('heart'), makeStructure('lung')]),
    ];
    mockStore.activeStructureSetId = 'ss-1';
    mockStore.activeStructureId = 'lung';

    StructureSetManager.syncSelectionToSeries('series-a');

    expect(mockStore.setActiveStructureSet).toHaveBeenCalledWith('ss-1');
    expect(mockStore.setActiveStructure).not.toHaveBeenCalled();
  });

  it('preserves the active structure set when multiple sets belong to the active series', () => {
    mockStore.structureSets = [
      makeStructureSet('ss-original', 'series-a', [makeStructure('heart')]),
      makeStructureSet('ss-imported', 'series-a', [makeStructure('brainstem')]),
    ];
    mockStore.activeStructureSetId = 'ss-imported';
    mockStore.activeStructureId = 'brainstem';

    StructureSetManager.syncSelectionToSeries('series-a');

    expect(mockStore.setActiveStructureSet).toHaveBeenCalledWith('ss-imported');
    expect(mockStore.setActiveStructure).not.toHaveBeenCalled();
  });

  it('clears active selection when the series has no structure set', () => {
    mockStore.structureSets = [
      makeStructureSet('ss-1', 'series-a', [makeStructure('heart')]),
    ];
    mockStore.activeStructureSetId = 'ss-1';
    mockStore.activeStructureId = 'heart';

    StructureSetManager.syncSelectionToSeries('series-b');

    expect(mockStore.setActiveStructureSet).toHaveBeenCalledWith(null);
    expect(mockStore.setActiveStructure).toHaveBeenCalledWith(null);
  });

  it('clears active selection when a different image series becomes active', () => {
    mockStore.structureSets = [
      makeStructureSet('ss-a', 'series-a', [makeStructure('heart')]),
      makeStructureSet('ss-b', 'series-b', [makeStructure('brain')]),
    ];
    mockStore.activeStructureSetId = 'ss-a';
    mockStore.activeStructureId = 'heart';

    StructureSetManager.syncSelectionToSeries('series-b');

    expect(mockStore.setActiveStructureSet).toHaveBeenCalledWith(null);
    expect(mockStore.setActiveStructure).toHaveBeenCalledWith(null);
  });
});

describe('StructureSetManager structure naming', () => {
  it('rejects duplicate structure names in a structure set', () => {
    mockStore.structureSets = [
      makeStructureSet('ss-1', 'series-a', [
        {
          ...makeStructure('ptv-1'),
          name: 'PTV',
        },
      ]),
    ];

    expect(() => StructureSetManager.createStructure('ss-1', 'ptv')).toThrow(
      'already exists'
    );
  });

  it('renames a structure without changing its type @links:SRS-040 @testing:T1', () => {
    mockStore.structureSets = [
      makeStructureSet('ss-1', 'series-a', [
        {
          ...makeStructure('zone-1'),
          name: 'Zone',
          type: 'AVOIDANCE',
        },
      ]),
    ];

    StructureSetManager.renameStructure('ss-1', 'zone-1', '  PTV_High ');

    expect(mockStore.updateStructure).toHaveBeenCalledWith('ss-1', 'zone-1', { name: 'PTV_High' });
    const patch = mockStore.updateStructure.mock.calls.at(-1)?.[2] as Partial<Structure>;
    expect('type' in patch).toBe(false);
    expect(mockStore.structureSets[0].structures[0].type).toBe('AVOIDANCE');
  });

  it('rejects duplicate names during rename @links:SRS-040 @testing:T2', () => {
    mockStore.structureSets = [
      makeStructureSet('ss-1', 'series-a', [
        {
          ...makeStructure('ptv-1'),
          name: 'PTV',
        },
        {
          ...makeStructure('ctv-1'),
          name: 'CTV',
        },
      ]),
    ];

    expect(() => StructureSetManager.renameStructure('ss-1', 'ctv-1', 'ptv')).toThrow(
      'already exists'
    );
  });
  it('rejects names that differ only by case or spacing, and blank names, during rename @links:SRS-040 @testing:T2', () => {
    mockStore.structureSets = [
      makeStructureSet('ss-1', 'series-a', [
        { ...makeStructure('ctv-1'), name: 'CTV' },
        { ...makeStructure('oar-1'), name: 'Liver' },
      ]),
    ];
    mockStore.updateStructure.mockClear();

    expect(() => StructureSetManager.renameStructure('ss-1', 'oar-1', 'ctv')).toThrow('already exists');
    expect(() => StructureSetManager.renameStructure('ss-1', 'oar-1', ' CTV  ')).toThrow('already exists');
    expect(() => StructureSetManager.renameStructure('ss-1', 'oar-1', '   ')).toThrow('required');
    expect(mockStore.updateStructure).not.toHaveBeenCalled();
  });

  it('renames a locked structure and keeps it locked @links:SRS-040 @testing:T3', () => {
    mockStore.structureSets = [
      makeStructureSet('ss-1', 'series-a', [
        { ...makeStructure('ptv-1'), name: 'PTV', type: 'PTV', isLocked: true },
      ]),
    ];

    StructureSetManager.renameStructure('ss-1', 'ptv-1', 'PTV_Boost');

    const structure = mockStore.structureSets[0].structures[0];
    expect(structure.name).toBe('PTV_Boost');
    expect(structure.isLocked).toBe(true);
    expect(structure.type).toBe('PTV');
  });
});

describe('StructureSetManager.duplicateStructure', () => {
  function withContours(structure: Structure): Structure {
    return {
      ...structure,
      contours: [
        {
          referencedSOPInstanceUID: 'sop-1',
          slicePosition: 10,
          points: new Float32Array([0, 0, 10, 10, 0, 10, 10, 10, 10]),
          isClosed: true,
        },
        {
          referencedSOPInstanceUID: 'sop-2',
          slicePosition: 13,
          points: new Float32Array([1, 1, 13, 9, 1, 13, 9, 9, 13]),
          isClosed: true,
        },
      ],
      volume_cc: 1.5,
    };
  }

  function setUp(structures: Structure[]): void {
    mockStore.structureSets = [makeStructureSet('ss-1', 'series-a', structures)];
    mockStore.addStructure.mockImplementation((setId: string, structure: Structure) => {
      mockStore.structureSets.find((set) => set.id === setId)?.structures.push(structure);
    });
  }

  it('adds an independent copy with the same contours and type, a different colour, unlocked, visible and active @links:SRS-039 @testing:T1', () => {
    const source = withContours({ ...makeStructure('ptv-1'), name: 'PTV', type: 'PTV', color: [0, 0, 255] });
    setUp([source]);

    const copy = StructureSetManager.duplicateStructure('ss-1', 'ptv-1');

    expect(mockStore.structureSets[0].structures).toHaveLength(2);
    expect(copy.id).not.toBe(source.id);
    expect(copy.type).toBe('PTV');
    expect(copy.color).not.toEqual(source.color);
    expect(copy.isLocked).toBe(false);
    expect(copy.isVisible).toBe(true);
    expect(mockStore.activeStructureId).toBe(copy.id);
    expect(copy.contours).toHaveLength(2);
    copy.contours.forEach((contour, index) => {
      expect(contour.referencedSOPInstanceUID).toBe(source.contours[index].referencedSOPInstanceUID);
      expect(contour.slicePosition).toBe(source.contours[index].slicePosition);
      expect(Array.from(contour.points)).toEqual(Array.from(source.contours[index].points));
      expect(contour.points).not.toBe(source.contours[index].points);
    });
    copy.contours[0].points[0] = 99;
    expect(source.contours[0].points[0]).toBe(0);
    expect(source.name).toBe('PTV');
    expect(source.color).toEqual([0, 0, 255]);
  });

  it('never gives the copy the source colour, whatever the palette position @links:SRS-039 @testing:T1', () => {
    // Palette index 1 is blue [0, 0, 255]; a set of one structure would pick it for the copy.
    const source = { ...makeStructure('a'), name: 'A', color: [0, 0, 255] as [number, number, number] };
    setUp([source]);

    const copy = StructureSetManager.duplicateStructure('ss-1', 'a');

    expect(copy.color).not.toEqual([0, 0, 255]);
  });

  it('names the copy _copy, then _copy2, and treats case and spacing as taken @links:SRS-039 @testing:T2', () => {
    setUp([
      { ...makeStructure('p'), name: 'PTV' },
      { ...makeStructure('c1'), name: 'PTV_copy' },
    ]);
    expect(StructureSetManager.duplicateStructure('ss-1', 'p').name).toBe('PTV_copy2');

    setUp([
      { ...makeStructure('p'), name: 'PTV' },
      { ...makeStructure('c1'), name: 'ptv_COPY' },
    ]);
    expect(StructureSetManager.duplicateStructure('ss-1', 'p').name).toBe('PTV_copy2');
  });

  it('duplicates a locked structure into an unlocked copy and leaves the source locked @links:SRS-039 @testing:T3', () => {
    const source = withContours({ ...makeStructure('ptv-1'), name: 'PTV', type: 'PTV', isLocked: true });
    setUp([source]);

    const copy = StructureSetManager.duplicateStructure('ss-1', 'ptv-1');

    expect(copy.isLocked).toBe(false);
    expect(source.isLocked).toBe(true);
  });

  it('gives the copy the volume of its source @links:SRS-039 @testing:T5', () => {
    setUp([withContours({ ...makeStructure('ptv-1'), name: 'PTV' })]);

    expect(StructureSetManager.duplicateStructure('ss-1', 'ptv-1').volume_cc).toBe(1.5);
  });

  it('duplicates a structure with no contours into an empty structure under a unique name @links:SRS-039 @testing:T7', () => {
    setUp([{ ...makeStructure('empty'), name: 'Empty' }]);

    const copy = StructureSetManager.duplicateStructure('ss-1', 'empty');

    expect(copy.contours).toEqual([]);
    expect(copy.name).toBe('Empty_copy');
  });

  it('refuses a missing structure set or structure', () => {
    setUp([{ ...makeStructure('a'), name: 'A' }]);

    expect(() => StructureSetManager.duplicateStructure('nope', 'a')).toThrow('Structure set not found');
    expect(() => StructureSetManager.duplicateStructure('ss-1', 'nope')).toThrow('Structure not found');
  });

  it('reports whether a name is free in the set, ignoring case and spacing', () => {
    setUp([{ ...makeStructure('a'), name: 'PTV' }]);

    expect(StructureSetManager.isStructureNameAvailable('ss-1', 'ptv')).toBe(false);
    expect(StructureSetManager.isStructureNameAvailable('ss-1', 'ptv', 'a')).toBe(true);
    expect(StructureSetManager.isStructureNameAvailable('ss-1', 'Liver')).toBe(true);
    expect(StructureSetManager.isStructureNameAvailable('nope', 'Liver')).toBe(false);
  });
});

describe('StructureSetManager.createStructureFromContours', () => {
  const contours = [
    {
      referencedSOPInstanceUID: 'sop-1',
      slicePosition: 10,
      points: new Float32Array([0, 0, 10, 10, 0, 10, 10, 10, 10]),
      isClosed: true,
    },
  ];

  function setUp(structures: Structure[]): void {
    mockStore.structureSets = [makeStructureSet('ss-1', 'series-a', structures)];
    mockStore.addStructure.mockImplementation((setId: string, structure: Structure) => {
      mockStore.structureSets.find((set) => set.id === setId)?.structures.push(structure);
    });
  }

  it('adds an unlocked, visible structure of the source type with a new colour, copied points and no volume @links:SRS-014 @testing:T12', () => {
    const source = { ...makeStructure('a'), name: 'PTV', type: 'PTV' as const, color: [0, 0, 255] as [number, number, number], volume_cc: 7 };
    setUp([source]);

    const created = StructureSetManager.createStructureFromContours('ss-1', 'a', contours, 'PTV +5mm');

    expect(mockStore.structureSets[0].structures).toHaveLength(2);
    expect(created.name).toBe('PTV +5mm');
    expect(created.type).toBe('PTV');
    expect(created.color).not.toEqual(source.color);
    expect(created.isLocked).toBe(false);
    expect(created.isVisible).toBe(true);
    expect(created.volume_cc).toBe(0);
    expect(created.contours[0].points).not.toBe(contours[0].points);
    expect(created.contours[0].points).toEqual(contours[0].points);
    expect(mockStore.setActiveStructure).toHaveBeenCalledWith(created.id);
  });

  it('numbers the name when taken, ignoring case and spacing @links:SRS-014 @testing:T12', () => {
    setUp([
      { ...makeStructure('a'), name: 'PTV' },
      { ...makeStructure('b'), name: 'ptv  +5mm' },
    ]);

    expect(StructureSetManager.createStructureFromContours('ss-1', 'a', contours, 'PTV +5mm').name).toBe('PTV +5mm 2');
    expect(nextUniqueName(mockStore.structureSets[0], 'PTV +5mm')).toBe('PTV +5mm 3');
    expect(nextUniqueName(mockStore.structureSets[0], 'Liver')).toBe('Liver');
  });

  it('refuses a missing structure set or source', () => {
    setUp([makeStructure('a')]);

    expect(() => StructureSetManager.createStructureFromContours('nope', 'a', contours, 'x')).toThrow('Structure set not found');
    expect(() => StructureSetManager.createStructureFromContours('ss-1', 'nope', contours, 'x')).toThrow('Structure not found');
  });
});
