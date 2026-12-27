import { useMemo } from 'react';
import type { DoseGrid } from '@contourlab/shared-types';
import { useDoseStore, type DoseView, type DvhEntry } from '../store/doseStore';
import { alikeRefusal, doseLabel } from './doseCombine';

interface LoadedDoses {
  first: DoseGrid | null;
  second: DoseGrid | null;
  view: DoseView;
}

/** Why the DVHs of the two loaded doses are not shown together, or null when they are or there is nothing to compare (SRS-079 T5). */
export function comparisonRefusal({ first, second, view }: LoadedDoses): string | null {
  if (!first || !second || (view !== 'first' && view !== 'second')) return null;
  return alikeRefusal(first, second, 'compared');
}

/** The loaded dose compared with the one shown; null for a sum, a difference and doses that are not alike (SWDD-027). */
export function comparedGrid(doses: LoadedDoses): DoseGrid | null {
  if (!doses.first || !doses.second || comparisonRefusal(doses) !== null) return null;
  return doses.view === 'first' ? doses.second : doses.view === 'second' ? doses.first : null;
}

export interface DvhDose {
  /** Null when only one dose is plotted, which then needs no name. */
  name: 'First' | 'Second' | null;
  label: string;
  /** Whether it is the dose shown on the images, whose verdicts the goal marks on the plot carry. */
  isShown: boolean;
  dvh: Record<string, DvhEntry>;
}

/** The doses whose DVHs are plotted and listed: the first and the second in this order, or the dose shown alone. */
export function useDvhDoses(): DvhDose[] {
  const dvh = useDoseStore((s) => s.dvh);
  const comparedDvh = useDoseStore((s) => s.comparedDvh);
  const first = useDoseStore((s) => s.first);
  const second = useDoseStore((s) => s.second);
  const view = useDoseStore((s) => s.view);
  return useMemo(() => {
    if (!first || !second || !comparedGrid({ first, second, view })) return [{ name: null, label: '', isShown: true, dvh }];
    const isFirstShown = view === 'first';
    return [
      { name: 'First', label: doseLabel(first), isShown: isFirstShown, dvh: isFirstShown ? dvh : comparedDvh },
      { name: 'Second', label: doseLabel(second), isShown: !isFirstShown, dvh: isFirstShown ? comparedDvh : dvh },
    ];
  }, [dvh, comparedDvh, first, second, view]);
}

/** Line style of a curve: dotted for the second dose, with dashes where the structure is incomplete (SRS-079). */
export function curveDash(isSecond: boolean, isIncomplete: boolean): string | undefined {
  if (isSecond) return isIncomplete ? '5 3 1.5 3' : '1.5 3';
  return isIncomplete ? '5 3' : undefined;
}
