import type { ClinicalGoal, ClinicalProtocol } from '@contourlab/shared-types';
import { validateGoal } from './clinicalGoals';

export const PROTOCOL_STORAGE_KEY = 'contourlab.dose.protocols';

export type StoredProtocol = { protocol: ClinicalProtocol } | { name: string; damaged: string };

export interface ProtocolList {
  protocols: StoredProtocol[];
  /** Set when the store as a whole cannot be read. */
  error?: string;
}

interface StoreShape {
  version: 1;
  protocols: unknown[];
}

function readRaw(): { store: StoreShape } | { error: string } {
  let text: string | null;
  try {
    text = localStorage.getItem(PROTOCOL_STORAGE_KEY);
  } catch {
    return { error: 'Saved protocols cannot be read from browser storage.' };
  }
  if (text === null) return { store: { version: 1, protocols: [] } };
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && (parsed as StoreShape).version === 1 && Array.isArray((parsed as StoreShape).protocols)) {
      return { store: parsed as StoreShape };
    }
  } catch {
    // falls through to the error below
  }
  return { error: 'Saved protocols are damaged and cannot be read.' };
}

/** Checks one stored protocol in full; a protocol with any invalid goal is damaged as a whole (SRS-064 T3). */
function checkProtocol(raw: unknown): StoredProtocol {
  const candidate = raw as Partial<ClinicalProtocol> | null;
  const name = candidate && typeof candidate.name === 'string' && candidate.name.trim() !== '' ? candidate.name : null;
  if (!name) return { name: '(unnamed)', damaged: 'The protocol has no name.' };
  if (typeof candidate?.savedAt !== 'string') return { name, damaged: 'The protocol has no save date.' };
  if (!Array.isArray(candidate.goals)) return { name, damaged: 'The protocol has no goals.' };
  for (const goal of candidate.goals) {
    const problem = validateGoal(goal);
    if (problem) return { name, damaged: `A goal is invalid: ${problem}.` };
  }
  return { protocol: { name, savedAt: candidate.savedAt, goals: candidate.goals.map(copyGoal) } };
}

// Only the goal's own fields are kept, so nothing else (no patient data) passes through storage.
function copyGoal(goal: ClinicalGoal): ClinicalGoal {
  return {
    id: goal.id,
    structureName: goal.structureName,
    kind: goal.kind,
    ...(goal.volume ? { volume: { value: goal.volume.value, unit: goal.volume.unit } } : {}),
    ...(goal.dose ? { dose: { value: goal.dose.value, unit: goal.dose.unit } } : {}),
    comparison: goal.comparison,
    limit: { value: goal.limit.value, unit: goal.limit.unit },
  };
}

export function readProtocols(): ProtocolList {
  const raw = readRaw();
  if ('error' in raw) return { protocols: [], error: raw.error };
  return { protocols: raw.store.protocols.map(checkProtocol) };
}

function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function storedName(raw: unknown): string | null {
  const name = (raw as { name?: unknown } | null)?.name;
  return typeof name === 'string' ? name : null;
}

function write(store: StoreShape): string | null {
  try {
    localStorage.setItem(PROTOCOL_STORAGE_KEY, JSON.stringify(store));
    return null;
  } catch {
    return 'The protocol could not be saved to browser storage.';
  }
}

/** Saves goals under a name, replacing a protocol of the same name (the caller confirms first). Returns an error or null. */
export function saveProtocol(name: string, goals: ClinicalGoal[], now: Date = new Date()): string | null {
  const trimmed = name.trim();
  if (trimmed === '') return 'Enter a protocol name.';
  for (const goal of goals) {
    const problem = validateGoal(goal);
    if (problem) return `A goal is invalid: ${problem}.`;
  }
  const raw = readRaw();
  // A store that cannot be read is not overwritten: that would lose the protocols in it.
  if ('error' in raw) return raw.error;
  const protocol: ClinicalProtocol = { name: trimmed, savedAt: now.toISOString(), goals: goals.map(copyGoal) };
  const others = raw.store.protocols.filter((p) => {
    const existing = storedName(p);
    return existing === null || !sameName(existing, trimmed);
  });
  return write({ version: 1, protocols: [...others, protocol] });
}

export function deleteProtocol(name: string): string | null {
  const raw = readRaw();
  if ('error' in raw) return raw.error;
  return write({ version: 1, protocols: raw.store.protocols.filter((p) => storedName(p) !== name) });
}

export function protocolExists(name: string): boolean {
  return readProtocols().protocols.some((p) => sameName('protocol' in p ? p.protocol.name : p.name, name));
}
