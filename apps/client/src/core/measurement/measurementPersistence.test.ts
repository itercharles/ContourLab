import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MeasurementAnnotation } from '@contourlab/shared-types';
import { useMeasurementStore } from '../store/measurementStore';
import { useVolumeStore } from '../store/volumeStore';
import {
  READ_FAILED_NOTICE,
  SAVE_FAILED_PREFIX,
  installMeasurementPersistence,
  validateEntry,
} from './measurementPersistence';
import { installFakeMeasurementDb, settle } from './measurementTestDb';

type Fake = ReturnType<typeof installFakeMeasurementDb>;
let fake: Fake;
let uninstall: (() => void) | null = null;

const stored = (id: string, label: string, viewportId = 'axial') => ({
  id,
  viewportId,
  kind: 'distance',
  points: [[0, 0, 0], [3, 0, 0]],
  label,
});

const placed = (id: string): MeasurementAnnotation => ({
  id,
  kind: 'hu',
  points: [[1, 2, 3]],
  label: '24 HU',
});

function setRecord(entries: unknown[]) {
  fake.records.set('s1', { seriesUID: 's1', updatedAt: 'then', entries });
}

beforeEach(() => {
  fake = installFakeMeasurementDb();
  useMeasurementStore.setState({ bySeries: {}, notice: null });
  useVolumeStore.setState({ activeSeriesUID: null, loadedSeries: [] });
});

afterEach(() => {
  uninstall?.();
  uninstall = null;
});

describe('measurement persistence @links:SRS-041', () => {
  it('@testing:T1 writes kind, points, value text and viewport under the series UID when one is placed', async () => {
    useVolumeStore.setState({ activeSeriesUID: 's1' });
    uninstall = installMeasurementPersistence();
    await settle();

    useMeasurementStore.getState().add('s1', 'axial', placed('a'));
    await settle();

    expect(fake.records.get('s1')).toMatchObject({
      seriesUID: 's1',
      entries: [{ id: 'a', viewportId: 'axial', kind: 'hu', points: [[1, 2, 3]], label: '24 HU' }],
    });
  });

  it('@testing:T2 restores the stored points and the stored text unchanged, without writing', async () => {
    setRecord([stored('a', '99.9 mm')]);
    uninstall = installMeasurementPersistence();

    useVolumeStore.setState({ activeSeriesUID: 's1' });
    await settle();

    const restored = useMeasurementStore.getState().bySeries.s1.axial;
    expect(restored).toEqual([{ id: 'a', kind: 'distance', points: [[0, 0, 0], [3, 0, 0]], label: '99.9 mm' }]);
    expect(fake.puts).toBe(0);
  });

  it('@testing:T3 a removal reaches storage', async () => {
    setRecord([stored('a', '3.0 mm')]);
    useVolumeStore.setState({ activeSeriesUID: 's1' });
    uninstall = installMeasurementPersistence();
    await settle();

    useMeasurementStore.getState().remove('s1', 'axial', 'a');
    await settle();

    expect((fake.records.get('s1') as { entries: unknown[] }).entries).toEqual([]);
  });

  it('@testing:T4 activating another series restores only that series', async () => {
    setRecord([stored('a', '3.0 mm')]);
    uninstall = installMeasurementPersistence();

    useVolumeStore.setState({ activeSeriesUID: 's2' });
    await settle();

    expect(useMeasurementStore.getState().bySeries.s1).toBeUndefined();
    useVolumeStore.setState({ activeSeriesUID: 's1' });
    await settle();
    expect(useMeasurementStore.getState().bySeries.s1.axial).toHaveLength(1);
  });

  it('@testing:T6 a measurement placed while the record is loading is kept, and both are stored', async () => {
    setRecord([stored('old', '3.0 mm')]);
    useVolumeStore.setState({ activeSeriesUID: 's1' });
    uninstall = installMeasurementPersistence();

    useMeasurementStore.getState().add('s1', 'axial', placed('new'));
    await settle();

    expect(useMeasurementStore.getState().bySeries.s1.axial.map((entry) => entry.id)).toEqual(['old', 'new']);
    expect((fake.records.get('s1') as { entries: { id: string }[] }).entries.map((entry) => entry.id)).toEqual(['old', 'new']);
  });
});

describe('measurement persistence failures @links:SRS-042', () => {
  it('@testing:T1 a failed save is reported and the annotation stays', async () => {
    useVolumeStore.setState({ activeSeriesUID: 's1' });
    uninstall = installMeasurementPersistence();
    await settle();
    fake.failWrites = true;

    useMeasurementStore.getState().add('s1', 'axial', placed('a'));
    await settle();

    expect(useMeasurementStore.getState().notice).toBe(`${SAVE_FAILED_PREFIX}: storage is full`);
    expect(useMeasurementStore.getState().bySeries.s1.axial).toHaveLength(1);
  });

  it('@testing:T2 an unreadable record is reported without throwing', async () => {
    setRecord([stored('a', '3.0 mm')]);
    fake.failReads = true;
    uninstall = installMeasurementPersistence();

    useVolumeStore.setState({ activeSeriesUID: 's1' });
    await settle();

    expect(useMeasurementStore.getState().notice).toBe(READ_FAILED_NOTICE);
    expect(useMeasurementStore.getState().bySeries.s1?.axial ?? []).toEqual([]);
    expect(fake.puts).toBe(0);
  });

  it('@testing:T3 a partly invalid record shows only its valid entries and is reported', async () => {
    setRecord([stored('good', '3.0 mm'), { ...stored('bad', '3.0 mm'), points: [[0, 0], [3, 0]] }]);
    uninstall = installMeasurementPersistence();

    useVolumeStore.setState({ activeSeriesUID: 's1' });
    await settle();

    expect(useMeasurementStore.getState().bySeries.s1.axial.map((entry) => entry.id)).toEqual(['good']);
    expect(useMeasurementStore.getState().notice).toBe(READ_FAILED_NOTICE);
  });

  it('@testing:T3 rejects entries with an unknown kind, a wrong point count, a non-finite point or no text', () => {
    expect(validateEntry(stored('a', '3.0 mm'))).not.toBeNull();
    expect(validateEntry({ ...stored('a', '3.0 mm'), kind: 'volume' })).toBeNull();
    expect(validateEntry({ ...stored('a', '3.0 mm'), points: [[0, 0, 0]] })).toBeNull();
    expect(validateEntry({ ...stored('a', '3.0 mm'), points: [[0, 0, 0], [Number.NaN, 0, 0]] })).toBeNull();
    expect(validateEntry({ ...stored('a', '') })).toBeNull();
    expect(validateEntry(null)).toBeNull();
  });
});
