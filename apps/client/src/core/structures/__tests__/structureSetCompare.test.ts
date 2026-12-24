import { describe, expect, it } from 'vitest';
import type { StructureSet } from '@contourlab/shared-types';
import { compareStructureSets } from '../structureSetCompare';

function structureSet(label: string, structures: StructureSet['structures']): StructureSet {
  return {
    id: label,
    label,
    referencedSeriesUID: 'series-1',
    version: 1,
    structures,
  };
}

describe('compareStructureSets @links:SRS-015,SYS-008,CRS-007', () => {
  it('summarizes added, removed, and changed structures @testing:T1', () => {
    const previous = structureSet('previous', [
      {
        id: 'heart',
        name: 'Heart',
        type: 'OAR',
        color: [255, 0, 0],
        volume_cc: 10,
        contours: [{
          referencedSOPInstanceUID: 'sop-0',
          slicePosition: 0,
          points: new Float32Array([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0]),
          isClosed: true,
        }],
      },
      {
        id: 'lung',
        name: 'Lung_L',
        type: 'OAR',
        color: [0, 255, 0],
        volume_cc: 50,
        contours: [{
          referencedSOPInstanceUID: 'sop-5',
          slicePosition: 5,
          points: new Float32Array([0, 0, 5, 10, 0, 5, 10, 10, 5, 0, 10, 5]),
          isClosed: true,
        }],
      },
    ]);
    const current = structureSet('current', [
      {
        id: 'heart',
        name: 'Heart',
        type: 'OAR',
        color: [255, 0, 0],
        volume_cc: 12,
        contours: [{
          referencedSOPInstanceUID: 'sop-0',
          slicePosition: 0,
          points: new Float32Array([0, 0, 0, 12, 0, 0, 12, 12, 0, 0, 12, 0]),
          isClosed: true,
        }],
      },
      {
        id: 'ptv',
        name: 'PTV',
        type: 'PTV',
        color: [0, 0, 255],
        volume_cc: 22,
        contours: [{
          referencedSOPInstanceUID: 'sop-10',
          slicePosition: 10,
          points: new Float32Array([0, 0, 10, 15, 0, 10, 15, 15, 10, 0, 15, 10]),
          isClosed: true,
        }],
      },
    ]);

    const comparison = compareStructureSets(previous, current);

    expect(comparison.addedCount).toBe(1);
    expect(comparison.removedCount).toBe(1);
    expect(comparison.changedCount).toBe(1);
    expect(comparison.rows.find((row) => row.name === 'Heart')?.volumeDeltaCc).toBe(2);
    expect(comparison.rows.find((row) => row.name === 'Heart')).toEqual(expect.objectContaining({
      currentStructureId: 'heart',
      previousStructureId: 'heart',
      targetSlicePosition: 0,
    }));
    expect(comparison.rows.find((row) => row.name === 'PTV')).toEqual(expect.objectContaining({
      currentStructureId: 'ptv',
      targetSlicePosition: 10,
    }));
  });
});

describe('what counts as a changed structure @links:SRS-015', () => {
  const SLICES = [0, 3, 6];
  type XY = [number, number];
  const square: XY[] = [[0, 0], [20, 0], [20, 20], [0, 20]];
  const hole: XY[] = [[5, 5], [10, 5], [10, 10], [5, 10]];
  const contour = (outline: XY[], z: number) => ({
    referencedSOPInstanceUID: `sop-${z}`,
    slicePosition: z,
    points: new Float32Array(outline.flatMap(([x, y]) => [x, y, z])),
    isClosed: true,
  });
  const roi = (contours: ReturnType<typeof contour>[], id = 'ptv', name = 'PTV'): StructureSet['structures'][number] =>
    ({ id, name, type: 'PTV', color: [0, 0, 255], volume_cc: 4, contours });
  const only = (before: ReturnType<typeof contour>[], after: ReturnType<typeof contour>[]) =>
    compareStructureSets(structureSet('a', [roi(before)]), structureSet('b', [roi(after)])).rows[0];
  const everySlice = (outline: XY[]) => SLICES.map((z) => contour(outline, z));
  const moved = (outline: XY[], dx: number): XY[] => outline.map(([x, y]) => [x + dx, y]);

  it('reports a structure that was moved with the same volume and slices @testing:T3', () => {
    const row = only(everySlice(square), everySlice(moved(square, 15)));
    expect(row).toMatchObject({ status: 'changed', volumeDeltaCc: 0, sliceDelta: 0 });
    expect(row.outlineDistanceMm).toBeCloseTo(15, 5);
  });

  it('reports a reshaped structure and points at the slice that differs most @testing:T3', () => {
    const after = [contour(square, 0), contour(moved(square, 2), 3), contour([[0, 0], [40, 0], [40, 10], [0, 10]], 6)];
    const row = only(everySlice(square), after);
    expect(row).toMatchObject({ status: 'changed', targetSlicePosition: 6 });
    expect(row.outlineDistanceMm).toBeCloseTo(20, 5);
  });

  it('reports a moved hole inside an unchanged outline @testing:T3', () => {
    const before = SLICES.flatMap((z) => [contour(square, z), contour(hole, z)]);
    const after = SLICES.flatMap((z) => [contour(square, z), contour(moved(hole, 4), z)]);
    expect(only(before, after)).toMatchObject({ status: 'changed', outlineDistanceMm: 4 });
  });

  it('reads the same outline stored in another way as unchanged @testing:T4', () => {
    const before = SLICES.flatMap((z) => [contour(square, z), contour(hole, z)]);
    const rewritten: XY[] = [[20, 20], [20, 7], [20, 0], [0, 0], [0, 20]];
    const after = SLICES.flatMap((z) => [contour(hole, z), contour(rewritten, z)]);
    expect(only(before, after)).toMatchObject({ status: 'unchanged', outlineDistanceMm: 0 });
  });

  it('takes 0.1 mm as the limit for a changed outline @testing:T4', () => {
    expect(only(everySlice(square), everySlice(moved(square, 0.09))).status).toBe('unchanged');
    expect(only(everySlice(square), everySlice(moved(square, 0.11))).status).toBe('changed');
  });

  it('reports a structure on as many slices, but other ones @testing:T5', () => {
    const row = only(everySlice(square), [3, 6, 9].map((z) => contour(square, z)));
    expect(row).toMatchObject({ status: 'changed', sliceDelta: 0, targetSlicePosition: 9 });
  });

  it.each([[0], [1]])('compares each of two ROIs with the same name (change in number %i) @testing:T6', (index) => {
    const pair = () => [roi(everySlice(square), 'one'), roi(everySlice(moved(square, 50)), 'two')];
    const after = pair();
    after[index] = roi(everySlice(moved(square, 90)), after[index].id);
    const comparison = compareStructureSets(structureSet('a', pair()), structureSet('b', after));
    expect(comparison.changedCount).toBe(1);
    expect(comparison.rows[index].status).toBe('changed');
    expect(new Set(comparison.rows.map((row) => row.key)).size).toBe(2);
  });

  it('reports a point that was moved, removed or added @testing:T8', () => {
    const marker = (...xs: number[]) => ({
      ...roi([]),
      ...(xs.length > 0
        ? { otherContours: xs.map((x) => ({ geometricType: 'POINT', points: [x, 0, 3], referencedSOPInstanceUID: '' })) }
        : {}),
    });
    const row = (before: number[], after: number[]) =>
      compareStructureSets(structureSet('a', [marker(...before)]), structureSet('b', [marker(...after)])).rows[0];

    expect(row([5], [5.09])).toMatchObject({ status: 'unchanged', otherContoursDiffer: false });
    expect(row([5], [5.2])).toMatchObject({ status: 'changed', otherContoursDiffer: true });
    expect(row([5], [])).toMatchObject({ status: 'changed', otherContoursDiffer: true });
    expect(row([5], [5, 6])).toMatchObject({ status: 'changed', otherContoursDiffer: true });
  });

  it('reports an outline off the axial slices that was moved @testing:T8', () => {
    const withSagittal = (y: number) => ({
      ...roi(everySlice(square)),
      otherContours: [{
        geometricType: 'CLOSED_PLANAR',
        points: [5, y, 0, 5, y + 20, 0, 5, y + 20, 30, 5, y, 30],
        referencedSOPInstanceUID: '',
      }],
    });
    const row = (y: number) =>
      compareStructureSets(structureSet('a', [withSagittal(0)]), structureSet('b', [withSagittal(y)])).rows[0];

    expect(row(0)).toMatchObject({ status: 'unchanged', otherContoursDiffer: false });
    expect(row(4)).toMatchObject({ status: 'changed', otherContoursDiffer: true });
  });

  it('leaves an unknown volume difference unknown @testing:T7', () => {
    const unknown = { ...roi(everySlice(square)), volume_cc: undefined };
    const comparison = compareStructureSets(structureSet('a', [unknown]), structureSet('b', [unknown]));
    expect(comparison.rows[0]).toMatchObject({ status: 'unchanged', volumeDeltaCc: undefined });
  });
});
