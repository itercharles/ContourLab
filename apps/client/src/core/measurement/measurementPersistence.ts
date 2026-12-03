import type { MeasurementAnnotation, MeasurementKind } from '@contourlab/shared-types';
import { useMeasurementStore, type MeasurementsByViewport } from '../store/measurementStore';
import { useVolumeStore } from '../store/volumeStore';

const DB_NAME = 'contourlab-measurements';
const DB_VERSION = 1;
const STORE_NAME = 'measurements';

interface StoredEntry extends MeasurementAnnotation {
  viewportId: string;
}

interface MeasurementRecord {
  seriesUID: string;
  updatedAt: string;
  entries: StoredEntry[];
}

export const SAVE_FAILED_PREFIX = 'Measurements could not be saved';
export const READ_FAILED_NOTICE = 'Saved measurements could not be read';

const KINDS: readonly MeasurementKind[] = ['distance', 'angle', 'area', 'hu'];

function pointCountFits(kind: MeasurementKind, count: number): boolean {
  if (kind === 'distance') return count === 2;
  if (kind === 'angle') return count === 3;
  if (kind === 'area') return count >= 3;
  return count === 1;
}

export function validateEntry(value: unknown): StoredEntry | null {
  if (typeof value !== 'object' || value === null) return null;
  const entry = value as Partial<StoredEntry>;
  if (typeof entry.id !== 'string' || entry.id === '') return null;
  if (typeof entry.viewportId !== 'string' || entry.viewportId === '') return null;
  if (typeof entry.label !== 'string' || entry.label === '') return null;
  if (!KINDS.includes(entry.kind as MeasurementKind)) return null;
  if (!Array.isArray(entry.points) || !pointCountFits(entry.kind as MeasurementKind, entry.points.length)) return null;
  const pointsOk = entry.points.every(
    (point) => Array.isArray(point) && point.length === 3 && point.every((n) => typeof n === 'number' && Number.isFinite(n))
  );
  if (!pointsOk) return null;
  return {
    id: entry.id,
    viewportId: entry.viewportId,
    kind: entry.kind as MeasurementKind,
    points: entry.points as StoredEntry['points'],
    label: entry.label,
  };
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME, { keyPath: 'seriesUID' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open measurement database.'));
  }).catch((error: unknown) => {
    dbPromise = null;
    throw error;
  });
  return dbPromise;
}

export async function saveMeasurementsForSeries(seriesUID: string, byViewport: MeasurementsByViewport): Promise<void> {
  const record: MeasurementRecord = {
    seriesUID,
    updatedAt: new Date().toISOString(),
    entries: Object.entries(byViewport).flatMap(([viewportId, list]) =>
      list.map((annotation) => ({ viewportId, ...annotation }))
    ),
  };
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('Measurement transaction failed.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('Measurement transaction aborted.'));
    transaction.objectStore(STORE_NAME).put(record);
  });
}

export async function loadMeasurementsForSeries(
  seriesUID: string
): Promise<{ byViewport: MeasurementsByViewport; invalidCount: number }> {
  const db = await openDb();
  const record = await new Promise<MeasurementRecord | undefined>((resolve, reject) => {
    const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(seriesUID);
    request.onsuccess = () => resolve(request.result as MeasurementRecord | undefined);
    request.onerror = () => reject(request.error ?? new Error('Failed to load measurements.'));
  });

  const byViewport: MeasurementsByViewport = {};
  if (!record) return { byViewport, invalidCount: 0 };
  const rawEntries: unknown[] = Array.isArray(record.entries) ? record.entries : [];
  let invalidCount = Array.isArray(record.entries) ? 0 : 1;
  for (const raw of rawEntries) {
    const entry = validateEntry(raw);
    if (!entry) {
      invalidCount += 1;
      continue;
    }
    const { viewportId, ...annotation } = entry;
    (byViewport[viewportId] ??= []).push(annotation);
  }
  return { byViewport, invalidCount };
}

function describe(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'unknown error';
}

/**
 * Keeps each series' measurement annotations in browser-local storage: writes a series' record on
 * every change (no debounce) and reads it back when the series becomes active. Reading merges
 * into memory without writing, and writing waits for the read, so neither can overwrite the other.
 * Call once at startup.
 */
export function installMeasurementPersistence(): () => void {
  const hydrated = new Set<string>();
  const loading = new Set<string>();
  let silent = 0;

  const save = (seriesUID: string) => {
    const byViewport = useMeasurementStore.getState().bySeries[seriesUID] ?? {};
    saveMeasurementsForSeries(seriesUID, byViewport).catch((error: unknown) => {
      useMeasurementStore.getState().setNotice(`${SAVE_FAILED_PREFIX}: ${describe(error)}`);
    });
  };

  const load = (seriesUID: string) => {
    if (hydrated.has(seriesUID) || loading.has(seriesUID)) return;
    loading.add(seriesUID);

    const finish = (stored: MeasurementsByViewport, problem: boolean) => {
      const hadLocal = Boolean(useMeasurementStore.getState().bySeries[seriesUID]);
      silent += 1;
      try {
        useMeasurementStore.getState().hydrate(seriesUID, stored);
      } finally {
        silent -= 1;
      }
      loading.delete(seriesUID);
      hydrated.add(seriesUID);
      if (problem) useMeasurementStore.getState().setNotice(READ_FAILED_NOTICE);
      if (hadLocal) save(seriesUID);
    };

    loadMeasurementsForSeries(seriesUID).then(
      ({ byViewport, invalidCount }) => finish(byViewport, invalidCount > 0),
      () => finish({}, true)
    );
  };

  const unsubscribeStore = useMeasurementStore.subscribe((state, previous) => {
    if (silent > 0 || state.bySeries === previous.bySeries) return;
    for (const seriesUID of Object.keys(state.bySeries)) {
      if (state.bySeries[seriesUID] === previous.bySeries[seriesUID]) continue;
      if (hydrated.has(seriesUID)) save(seriesUID);
      else load(seriesUID);
    }
  });

  const unsubscribeVolume = useVolumeStore.subscribe((state, previous) => {
    if (state.activeSeriesUID && state.activeSeriesUID !== previous.activeSeriesUID) load(state.activeSeriesUID);
  });

  const active = useVolumeStore.getState().activeSeriesUID;
  if (active) load(active);

  return () => {
    unsubscribeStore();
    unsubscribeVolume();
  };
}
