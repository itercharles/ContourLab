import { vi } from 'vitest';

// One control object for the whole test file: measurementPersistence caches the database it
// opened first, so every later test has to see the same records and flags.
const records = new Map<string, unknown>();
const control = { records, failReads: false, failWrites: false, puts: 0 };

/** An in-memory IndexedDB stand-in for the measurement store's tests: records survive "reloads". */
export function installFakeMeasurementDb() {
  records.clear();
  control.failReads = false;
  control.failWrites = false;
  control.puts = 0;

  const db = {
    objectStoreNames: { contains: () => true },
    createObjectStore: () => ({}),
    transaction(_name: string, mode: string) {
      const transaction: {
        error: Error | null;
        oncomplete: (() => void) | null;
        onerror: (() => void) | null;
        onabort: (() => void) | null;
        objectStore: () => unknown;
      } = {
        error: null,
        oncomplete: null,
        onerror: null,
        onabort: null,
        objectStore: () => ({
          put(record: { seriesUID: string }) {
            control.puts += 1;
            if (!control.failWrites) records.set(record.seriesUID, structuredClone(record));
          },
          get(seriesUID: string) {
            const request: { result: unknown; error: Error | null; onsuccess: (() => void) | null; onerror: (() => void) | null } = {
              result: undefined,
              error: null,
              onsuccess: null,
              onerror: null,
            };
            queueMicrotask(() => {
              if (control.failReads) {
                request.error = new Error('read refused');
                request.onerror?.();
              } else {
                request.result = records.get(seriesUID);
                request.onsuccess?.();
              }
            });
            return request;
          },
        }),
      };
      if (mode === 'readwrite') {
        queueMicrotask(() => {
          if (control.failWrites) {
            transaction.error = new Error('storage is full');
            transaction.onerror?.();
          } else {
            transaction.oncomplete?.();
          }
        });
      }
      return transaction;
    },
  };

  vi.stubGlobal('indexedDB', {
    open: () => {
      const request: { result: unknown; error: Error | null; onsuccess: (() => void) | null; onerror: (() => void) | null; onupgradeneeded: (() => void) | null } = {
        result: db,
        error: null,
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
      };
      queueMicrotask(() => request.onsuccess?.());
      return request;
    },
  });

  return control;
}

export const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
