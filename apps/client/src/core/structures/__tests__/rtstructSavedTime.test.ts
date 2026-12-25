// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StructureSet } from '@contourlab/shared-types';
import { DicomMetadataStore } from '../../dicom/DicomMetadataStore';
import { queryRtstructInstancesForStudy } from '../../dicom/dicomWebClient';
import type { LoadedSeries } from '../../store/volumeStore';
import { exportRtstructObject } from '../rtstructExport';

vi.mock('@cornerstonejs/dicom-image-loader', () => ({ wadors: {} }));
vi.mock('../../dicom/VolumeBuilder', () => ({ buildVolume: vi.fn() }));

type Tags = Record<string, string>;

/** The structure set list of a repository that holds one file with these tags. */
async function readBack(tags: Tags) {
  const json = (dataset: Tags) =>
    Response.json([Object.fromEntries(Object.entries(dataset).map(([tag, value]) => [tag, { Value: [value] }]))]);
  vi.stubGlobal('window', { location: { origin: 'http://localhost' } });
  vi.stubGlobal('fetch', vi.fn(async (url: URL | string) =>
    String(url).endsWith('/metadata')
      ? json({ '00080018': 'sop', ...tags })
      : json({ '0020000D': 'study', '0020000E': 'rt', '00080060': 'RTSTRUCT' })
  ));
  const [instance] = await queryRtstructInstancesForStudy('study');
  return [instance.structureSetDate, instance.structureSetTime, instance.seriesDate, instance.seriesTime];
}

async function saveAt(instant: string): Promise<Tags> {
  vi.useFakeTimers({ now: new Date(instant), toFake: ['Date'] });
  vi.spyOn(DicomMetadataStore, 'getFirstImageMetadataForSeries').mockReturnValue(
    { frameOfReferenceUID: '1.2.3' } as unknown as ReturnType<typeof DicomMetadataStore.getFirstImageMetadataForSeries>
  );
  const series = {
    seriesUID: '1.2.4', patient: { mrn: 'P', name: { family: 'A', given: '' } }, study: { studyInstanceUID: '1.2.5' },
    series: { modality: 'CT', instances: [] }, volume: { spacing: [1, 1, 1] },
  } as unknown as LoadedSeries;
  const set: StructureSet = { id: 's', label: 'S', referencedSeriesUID: '1.2.4', structures: [], version: 1 };
  const { blob } = await exportRtstructObject(series, set);
  const { DicomMessage } = (await import('dcmjs')).data;
  const { dict } = DicomMessage.readFile(await blob.arrayBuffer()) as { dict: Record<string, { Value?: unknown[] }> };
  return Object.fromEntries(
    ['00080021', '00080031', '00080070', '00080201', '30060008', '30060009'].map((tag) => [tag, String(dict[tag]?.Value?.[0] ?? '')])
  );
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the time a structure set was saved @links:SRS-010 @testing:T21', () => {
  it.each([
    ['Asia/Shanghai', '20261002', '073015', '+0800'],
    ['America/New_York', '20261001', '193015', '-0400'],
    ['Asia/Kolkata', '20261002', '050015', '+0530'],
  ])('is written in local time with its offset, and read back in %s', async (zone, date, time, offset) => {
    vi.stubEnv('TZ', zone);
    const tags = await saveAt('2026-10-01T23:30:15Z');
    expect(tags).toMatchObject({ '30060008': date, '30060009': time, '00080021': date, '00080031': time, '00080201': offset });
    expect(await readBack(tags)).toEqual([date, time, date, time]);
  });

  it('is shown in local time when it was saved in another zone', async () => {
    vi.stubEnv('TZ', 'America/New_York');
    const tags = await saveAt('2026-10-01T23:30:15Z');
    vi.stubEnv('TZ', 'Asia/Shanghai');
    expect(await readBack(tags)).toEqual(['20261002', '073015', '20261002', '073015']);
  });

  it('is read as UTC from files this software wrote before it gave the offset', async () => {
    vi.stubEnv('TZ', 'Europe/Helsinki');
    expect(await readBack({ '00080070': 'ContourLab', '30060008': '20261212', '30060009': '225551', '00080021': '20261212', '00080031': '225551' }))
      .toEqual(['20261213', '005551', '20261213', '005551']);
  });

  it('is read as given from another system, and when it is not complete', async () => {
    vi.stubEnv('TZ', 'Europe/Helsinki');
    expect(await readBack({ '00080070': 'Other', '30060008': '20261212', '30060009': '225551.123' })).toEqual(['20261212', '225551.123', '', '']);
    expect(await readBack({ '00080070': 'ContourLab', '30060008': '20261212' })).toEqual(['20261212', '', '', '']);
  });
});
