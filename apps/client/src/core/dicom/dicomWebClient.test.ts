import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __testables__,
  findRtplanMetadata,
  queryRtplanInstancesForStudy,
  getDefaultDicomWebBaseUrl,
  getDicomWebBaseUrl,
  getOrthancUiUrl,
  resetDicomWebBaseUrl,
  setDicomWebBaseUrl,
  uploadDicomBlobToRepository,
} from './dicomWebClient';

beforeEach(() => {
  resetDicomWebBaseUrl();
});

describe('getOrthancUiUrl', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('derives the Orthanc Explorer URL from the same host on port 8042 @links:SRS-049 @testing:T2', () => {
    setDicomWebBaseUrl('http://10.140.115.109:3000/dicom-web');

    expect(getOrthancUiUrl()).toBe('http://10.140.115.109:8042/ui/app/index.html');
  });

  it('derives an absolute Orthanc URL even when the configured base is relative @links:SRS-049 @testing:T2', () => {
    resetDicomWebBaseUrl();

    const url = getOrthancUiUrl();

    // window.location.origin is http://localhost:3000 in the test env;
    // the helper swaps to port 8042 and the Orthanc Explorer 2 path.
    expect(url).toMatch(/^https?:\/\/[^/]+:8042\/ui\/app\/index\.html$/);
  });

  it('honours VITE_ORTHANC_UI_URL when set to an http(s) URL @links:SRS-049 @testing:T2', () => {
    vi.stubEnv('VITE_ORTHANC_UI_URL', 'https://orthanc.example.com/orthanc/ui/app/index.html');

    expect(getOrthancUiUrl()).toBe('https://orthanc.example.com/orthanc/ui/app/index.html');
  });

  it('rejects non-http(s) override schemes and falls back to the derived URL @links:SRS-049 @testing:T2', () => {
    vi.stubEnv('VITE_ORTHANC_UI_URL', 'javascript:alert(1)');
    setDicomWebBaseUrl('http://10.140.115.109:3000/dicom-web');

    expect(getOrthancUiUrl()).toBe('http://10.140.115.109:8042/ui/app/index.html');
  });
});

describe('dicomWebClient summary parsing', () => {
  it('uses a browser-local DICOMweb endpoint override when configured @links:SRS-002 @links:SRS-049 @testing:T1', () => {
    expect(getDicomWebBaseUrl()).toBe(getDefaultDicomWebBaseUrl());

    setDicomWebBaseUrl('/orthanc/dicom-web/');

    expect(getDicomWebBaseUrl()).toBe('/orthanc/dicom-web');

    resetDicomWebBaseUrl();

    expect(getDicomWebBaseUrl()).toBe(getDefaultDicomWebBaseUrl());
  });

  it('routes the local Orthanc development endpoint through the same-origin proxy @links:SRS-002 @testing:T2', () => {
    setDicomWebBaseUrl('http://localhost:8042/dicom-web/');

    expect(getDicomWebBaseUrl()).toBe('/dicom-web');
  });

  it('extracts patient, study, and series fields from DICOMweb QIDO rows @links:SRS-001 @testing:T1', () => {
    const rows = [
      {
        '00100010': { Value: [{ Alphabetic: 'DOE^JANE' }] },
        '00100020': { Value: ['MRN-1'] },
        '00080020': { Value: ['20260411'] },
        '00081030': { Value: ['Chest CT'] },
        '0008103E': { Value: ['Axial'] },
        '00080060': { Value: ['CT'] },
        '0020000D': { Value: ['study-1'] },
        '0020000E': { Value: ['series-1'] },
        '00201209': { Value: [128] },
      },
    ];

    expect(__testables__.buildSeriesSummaries(rows)).toEqual([
      {
        patientId: 'MRN-1',
        patientName: 'DOE^JANE',
        studyDate: '20260411',
        studyDescription: 'Chest CT',
        studyInstanceUID: 'study-1',
        seriesDescription: 'Axial',
        seriesInstanceUID: 'series-1',
        modality: 'CT',
        instanceCount: 128,
      },
    ]);
  });

  it('keeps planning CT series and excludes non-planning modalities or CBCT-like series @links:SRS-001', () => {
    expect(__testables__.isPlanningCtSeries({
      patientId: 'MRN-1',
      patientName: 'DOE^JANE',
      studyDate: '20260411',
      studyDescription: 'CT Simulation',
      studyInstanceUID: 'study-1',
      seriesDescription: 'CT SIM AXIAL 2.5mm',
      seriesInstanceUID: 'series-1',
      modality: 'CT',
      instanceCount: 128,
    })).toBe(true);

    expect(__testables__.isPlanningCtSeries({
      patientId: 'MRN-1',
      patientName: 'DOE^JANE',
      studyDate: '20260411',
      studyDescription: 'MR Simulation',
      studyInstanceUID: 'study-1',
      seriesDescription: 'MR T2',
      seriesInstanceUID: 'series-2',
      modality: 'MR',
      instanceCount: 64,
    })).toBe(false);

    expect(__testables__.isPlanningCtSeries({
      patientId: 'MRN-1',
      patientName: 'DOE^JANE',
      studyDate: '20260411',
      studyDescription: 'Treatment CBCT',
      studyInstanceUID: 'study-1',
      seriesDescription: 'CBCT Pelvis',
      seriesInstanceUID: 'series-3',
      modality: 'CT',
      instanceCount: 64,
    })).toBe(false);
  });

  it('extracts a DICOM object from a multipart WADO-RS response @links:SRS-002 @testing:T3', () => {
    const encoder = new TextEncoder();
    const payload = new Uint8Array([1, 2, 3, 4]);
    const prefix = encoder.encode(
      '--boundary-1\r\nContent-Type: application/dicom\r\n\r\n'
    );
    const suffix = encoder.encode('\r\n--boundary-1--\r\n');
    const multipart = new Uint8Array(prefix.length + payload.length + suffix.length);
    multipart.set(prefix, 0);
    multipart.set(payload, prefix.length);
    multipart.set(suffix, prefix.length + payload.length);

    const extracted = __testables__.extractDicomPart(
      multipart.buffer,
      'multipart/related; type=application/dicom; boundary=boundary-1'
    );

    expect(Array.from(new Uint8Array(extracted))).toEqual([1, 2, 3, 4]);
  });

  it('extracts referenced image series from RTSTRUCT metadata @links:SRS-001 @testing:T2', () => {
    const metadata = {
      '30060010': {
        Value: [
          {
            '30060012': {
              Value: [
                {
                  '30060014': {
                    Value: [
                      {
                        '0020000E': { Value: ['series-a'] },
                        '30060016': {
                          Value: [
                            { '00081155': { Value: ['image-1'] } },
                          ],
                        },
                      },
                      {
                        '0020000E': { Value: ['series-b'] },
                        '30060016': { Value: [] },
                      },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    };

    expect(__testables__.getRtstructReferencedSeriesInstanceUIDs(metadata)).toEqual([
      'series-a',
      'series-b',
    ]);
  });

  it('extracts the standard RTSTRUCT predecessor reference from metadata @links:SRS-033 @testing:T1', () => {
    const metadata = {
      '30060018': {
        Value: [
          {
            '00081150': { Value: ['1.2.840.10008.5.1.4.1.1.481.3'] },
            '00081155': { Value: ['rtss-previous'] },
          },
        ],
      },
    };

    expect(__testables__.getRtstructPredecessorReference(metadata)).toEqual({
      sopClassUID: '1.2.840.10008.5.1.4.1.1.481.3',
      sopInstanceUID: 'rtss-previous',
    });
  });
});

describe('geometry tags of a DICOMweb instance @links:SRS-001', () => {
  const summary = {
    seriesInstanceUID: 'series-1',
    studyInstanceUID: 'study-1',
    patientName: 'Test',
    patientId: 'p',
    studyDate: '',
    studyDescription: '',
    seriesDescription: 'CT',
    modality: 'CT',
  } as unknown as Parameters<typeof __testables__.parseNormalizedMetadata>[1];

  it('reads position, orientation and pixel spacing as given and reports nothing missing @testing:T4', () => {
    const metadata = __testables__.parseNormalizedMetadata(
      {
        '00200032': { Value: [-90, -90, 12.5] },
        '00200037': { Value: [-1, 0, 0, 0, -1, 0] },
        '00280030': { Value: [0.9, 0.8] },
      },
      summary
    );

    expect(metadata.imagePositionPatient).toEqual([-90, -90, 12.5]);
    expect(metadata.imageOrientationPatient).toEqual([-1, 0, 0, 0, -1, 0]);
    expect(metadata.pixelSpacing).toEqual([0.9, 0.8]);
    expect(metadata.missingGeometryTags).toEqual([]);
  });

  it('reads the patient birth date and sex, and leaves them out when the instance has none @testing:T4', () => {
    const present = __testables__.parseNormalizedMetadata(
      { '00100030': { Value: ['19601231'] }, '00100040': { Value: ['F'] } },
      summary
    );
    expect(present.patientBirthDate).toBe('19601231');
    expect(present.patientSex).toBe('F');

    const absent = __testables__.parseNormalizedMetadata({}, summary);
    expect(absent.patientBirthDate).toBeUndefined();
    expect(absent.patientSex).toBeUndefined();
  });

  it('records which geometry tags the instance did not carry, instead of hiding the defaults @testing:T4', () => {
    const metadata = __testables__.parseNormalizedMetadata({ '00200037': { Value: [1, 0, 0, 0, 1, 0] } }, summary);

    expect(metadata.missingGeometryTags).toEqual(['ImagePositionPatient', 'PixelSpacing']);
  });
});

describe('uploadDicomBlobToRepository @links:SRS-010', () => {
  const stow = (status: number, body: unknown) =>
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body === undefined ? null : JSON.stringify(body), { status })));
  afterEach(() => vi.unstubAllGlobals());

  it('succeeds when the repository accepts the instance @testing:T11', async () => {
    stow(200, { '00081199': { vr: 'SQ', Value: [{ '00081155': { Value: ['sop-1'] } }] } });
    await expect(uploadDicomBlobToRepository(new Blob(['x']))).resolves.toBeUndefined();
  });

  it('succeeds when the response has no body @testing:T11', async () => {
    stow(200, undefined);
    await expect(uploadDicomBlobToRepository(new Blob(['x']))).resolves.toBeUndefined();
  });

  it('fails on an HTTP error status @testing:T11', async () => {
    stow(500, { message: 'boom' });
    await expect(uploadDicomBlobToRepository(new Blob(['x']))).rejects.toThrow('(500)');
  });

  it('fails when a 200 response lists a failed instance in the Failed SOP Sequence @testing:T11', async () => {
    stow(200, {
      '00081198': { vr: 'SQ', Value: [{ '00081197': { vr: 'US', Value: [272] } }] },
    });
    await expect(uploadDicomBlobToRepository(new Blob(['x']))).rejects.toThrow('rejected the structure set (failure reason 272)');
  });
});

describe('findRtplanMetadata', () => {
  const series = (uid: string) => ({ '0020000D': { Value: ['study-1'] }, '0020000E': { Value: [uid] }, '00080060': { Value: ['RTPLAN'] } });
  const instance = (sop: string) => ({ '00080018': { Value: [sop] }, '300A0002': { Value: [`label-${sop}`] } });
  afterEach(() => vi.unstubAllGlobals());

  function serve(routes: Record<string, unknown>, status = 200) {
    const fetchMock = vi.fn(async (url: URL | string) => {
      const text = String(url);
      const key = Object.keys(routes).find((k) => text.includes(k));
      return new Response(JSON.stringify(key ? routes[key] : []), { status });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('finds the plan by its SOP Instance UID across the RT Plan series of the study only', async () => {
    const fetchMock = serve({ '/series?': [series('s1'), series('s2')], '/series/s1/metadata': [instance('other')], '/series/s2/metadata': [instance('plan-1')] });
    const found = await findRtplanMetadata('study-1', 'plan-1');
    expect(found?.['300A0002']?.Value?.[0]).toBe('label-plan-1');
    const query = String(fetchMock.mock.calls[0][0]);
    expect(query).toContain('StudyInstanceUID=study-1');
    expect(query).toContain('Modality=RTPLAN');
  });

  it('returns null when the study holds no plan with that UID, and throws on a failed response', async () => {
    serve({ '/series?': [series('s1')], '/series/s1/metadata': [instance('other')] });
    await expect(findRtplanMetadata('study-1', 'plan-1')).resolves.toBeNull();
    serve({}, 500);
    await expect(findRtplanMetadata('study-1', 'plan-1')).rejects.toThrow('500');
  });
});

describe('queryRtplanInstancesForStudy', () => {
  const series = (uid: string) => ({ '0020000D': { Value: ['study-1'] }, '0020000E': { Value: [uid] }, '00080060': { Value: ['RTPLAN'] } });
  const plan = (sop: string, label: string, name: string, status: string) => ({
    '00080018': { Value: [sop] },
    '300A0002': { Value: [label] },
    '300A0003': { Value: [name] },
    '300E0002': { Value: [status] },
  });
  afterEach(() => vi.unstubAllGlobals());

  function serve(routes: Record<string, { status?: number; body: unknown }>) {
    vi.stubGlobal('fetch', vi.fn(async (url: URL | string) => {
      const text = String(url);
      const key = Object.keys(routes).find((k) => text.includes(k));
      const route = key ? routes[key] : { body: [] };
      return new Response(JSON.stringify(route.body), { status: route.status ?? 200 });
    }));
  }

  it('lists each plan with its label, name and approval status from series metadata @links:SRS-070 @testing:T1', async () => {
    serve({
      '/series?': { body: [series('s1'), series('s2')] },
      '/series/s1/metadata': { body: [plan('plan-b', '02_BOOST', 'Boost', 'APPROVED')] },
      '/series/s2/metadata': { body: [plan('plan-a', '01_ADPEL', 'DPEL', 'UNAPPROVED')] },
    });
    const { plans, failures } = await queryRtplanInstancesForStudy('study-1');
    expect(failures).toEqual([]);
    expect(plans.map((p) => [p.label, p.name, p.approvalStatus])).toEqual([
      ['01_ADPEL', 'DPEL', 'UNAPPROVED'],
      ['02_BOOST', 'Boost', 'APPROVED'],
    ]);
  });

  it('returns no plans for a study that holds none @links:SRS-070 @testing:T2', async () => {
    serve({ '/series?': { body: [] } });
    expect(await queryRtplanInstancesForStudy('study-1')).toEqual({ plans: [], failures: [] });
  });

  it('reports a series whose metadata fails and still lists the others @links:SRS-070 @testing:T4', async () => {
    serve({
      '/series?': { body: [series('bad'), series('good')] },
      '/series/bad/metadata': { status: 500, body: {} },
      '/series/good/metadata': { body: [plan('plan-a', '01_ADPEL', 'DPEL', 'APPROVED')] },
    });
    const { plans, failures } = await queryRtplanInstancesForStudy('study-1');
    expect(plans.map((p) => p.sopInstanceUID)).toEqual(['plan-a']);
    expect(failures).toEqual([{ seriesInstanceUID: 'bad', error: 'metadata request failed (500)' }]);
  });
});
