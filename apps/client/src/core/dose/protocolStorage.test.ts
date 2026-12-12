import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClinicalGoal } from '@contourlab/shared-types';
import { MemoryStorage } from './testMemoryStorage';
import { deleteProtocol, PROTOCOL_STORAGE_KEY, protocolExists, readProtocols, saveProtocol } from './protocolStorage';

const goals: ClinicalGoal[] = [
  { id: 'g1', structureName: 'PTV', kind: 'dose-at-volume', volume: { value: 95, unit: 'percent' }, comparison: 'at-least', limit: { value: 95, unit: 'percent' } },
  { id: 'g2', structureName: 'Cord', kind: 'max', comparison: 'at-most', limit: { value: 0, unit: 'Gy' } },
];

beforeEach(() => vi.stubGlobal('localStorage', new MemoryStorage()));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('protocol storage', () => {
  it('round-trips a protocol, a limit of 0 included, and replaces one of the same name', () => {
    expect(saveProtocol('H&N 70', goals)).toBeNull();
    const [stored] = readProtocols().protocols;
    expect(stored).toEqual({ protocol: { name: 'H&N 70', savedAt: expect.any(String), goals } });
    expect(protocolExists(' h&n 70 ')).toBe(true);
    expect(saveProtocol('h&n 70', [goals[1]])).toBeNull();
    const after = readProtocols().protocols;
    expect(after).toHaveLength(1);
    expect('protocol' in after[0] && after[0].protocol.goals).toEqual([goals[1]]);
    expect(deleteProtocol('h&n 70')).toBeNull();
    expect(readProtocols().protocols).toEqual([]);
  });

  it('refuses a damaged protocol whole and keeps the others usable @links:SRS-064 @testing:T3', () => {
    saveProtocol('Good', goals);
    const store = JSON.parse(localStorage.getItem(PROTOCOL_STORAGE_KEY)!);
    store.protocols.push({ name: 'Bad', savedAt: '2026-12-12T00:00:00Z', goals: [goals[0], { ...goals[1], limit: { value: 5, unit: 'cc' } }] });
    localStorage.setItem(PROTOCOL_STORAGE_KEY, JSON.stringify(store));
    const { protocols } = readProtocols();
    expect(protocols[0]).toEqual({ protocol: expect.objectContaining({ name: 'Good' }) });
    expect(protocols[1]).toEqual({ name: 'Bad', damaged: expect.stringContaining('unit') });

    localStorage.setItem(PROTOCOL_STORAGE_KEY, '{not json');
    const broken = readProtocols();
    expect(broken.protocols).toEqual([]);
    expect(broken.error).toContain('damaged');
    // A store that cannot be read is not overwritten.
    expect(saveProtocol('New', goals)).toContain('damaged');
    expect(localStorage.getItem(PROTOCOL_STORAGE_KEY)).toBe('{not json');
  });

  it('stores structure names, goal forms and limits only, no patient data @links:SRS-064 @testing:T4', () => {
    const withExtra = goals.map((g) => ({ ...g, patientName: 'Doe^Jane', patientId: 'P123', seriesUID: '1.2.840.1.2.3' })) as ClinicalGoal[];
    saveProtocol('Prostate', withExtra);
    const text = localStorage.getItem(PROTOCOL_STORAGE_KEY)!;
    expect(text).not.toMatch(/Doe|P123|1\.2\.840|patient|UID/i);
    const keys = new Set<string>();
    const walk = (value: unknown) => {
      if (value && typeof value === 'object') Object.entries(value).forEach(([k, v]) => { keys.add(k); walk(v); });
    };
    walk(JSON.parse(text));
    expect([...keys].filter((k) => !/^\d+$/.test(k)).sort()).toEqual(
      ['comparison', 'goals', 'id', 'kind', 'limit', 'name', 'protocols', 'savedAt', 'structureName', 'unit', 'value', 'version', 'volume'].sort()
    );
  });

  it('reports a failed write and keeps the previous store', () => {
    saveProtocol('First', goals);
    const before = localStorage.getItem(PROTOCOL_STORAGE_KEY);
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
    expect(saveProtocol('Second', goals)).toContain('could not be saved');
    expect(localStorage.getItem(PROTOCOL_STORAGE_KEY)).toBe(before);
  });
});
