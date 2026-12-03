import { beforeEach, describe, expect, it } from 'vitest';
import type { MeasurementAnnotation } from '@contourlab/shared-types';
import { useMeasurementStore } from './measurementStore';

const distance = (id: string, label = '10.0 mm'): MeasurementAnnotation => ({
  id,
  kind: 'distance',
  points: [[0, 0, 0], [10, 0, 0]],
  label,
});

beforeEach(() => {
  useMeasurementStore.setState({ bySeries: {}, notice: null });
});

describe('measurementStore @links:SRS-041', () => {
  it('@testing:T3 removes one annotation and leaves the others', () => {
    const store = useMeasurementStore.getState();
    store.add('s1', 'axial', distance('a'));
    store.add('s1', 'axial', distance('b'));

    useMeasurementStore.getState().remove('s1', 'axial', 'a');

    expect(useMeasurementStore.getState().bySeries.s1.axial.map((entry) => entry.id)).toEqual(['b']);
  });

  it('@testing:T4 keeps the annotations of each series apart', () => {
    const store = useMeasurementStore.getState();
    store.add('s1', 'axial', distance('a'));

    expect(useMeasurementStore.getState().bySeries.s2).toBeUndefined();
    store.add('s2', 'axial', distance('b'));
    expect(useMeasurementStore.getState().bySeries.s1.axial.map((entry) => entry.id)).toEqual(['a']);
    expect(useMeasurementStore.getState().bySeries.s2.axial.map((entry) => entry.id)).toEqual(['b']);
  });

  it('@testing:T5 keeps the annotations of each viewport apart', () => {
    const store = useMeasurementStore.getState();
    store.add('s1', 'axial', distance('a'));
    store.add('s1', 'coronal', distance('c'));

    const byViewport = useMeasurementStore.getState().bySeries.s1;
    expect(byViewport.axial.map((entry) => entry.id)).toEqual(['a']);
    expect(byViewport.coronal.map((entry) => entry.id)).toEqual(['c']);
    expect(byViewport.sagittal).toBeUndefined();
  });

  it('@testing:T6 hydrate merges stored annotations with those already in memory, by id', () => {
    useMeasurementStore.getState().add('s1', 'axial', distance('new'));

    useMeasurementStore.getState().hydrate('s1', {
      axial: [distance('old'), distance('new', 'stale text')],
      coronal: [distance('c')],
    });

    const byViewport = useMeasurementStore.getState().bySeries.s1;
    expect(byViewport.axial.map((entry) => entry.id)).toEqual(['old', 'new']);
    expect(byViewport.axial[1].label).toBe('10.0 mm');
    expect(byViewport.coronal.map((entry) => entry.id)).toEqual(['c']);
  });
});
