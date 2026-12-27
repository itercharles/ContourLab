import type { ReactNode } from 'react';
import { ISODOSE_COLOURS } from '../../core/dose/doseSampling';
import type { CTSurface } from '../../core/rendering/threeDScene';
import { VIEW_DIRECTIONS, type ViewDirection } from '../../core/rendering/viewDirections';
import { MENU_ITEM } from './ViewportContextMenu';

export const CHOICE = 'h-6 min-w-6 flex-1 whitespace-nowrap border border-gray-600 px-1.5 hover:bg-gray-700 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500';
export const CHOSEN = 'bg-blue-600 text-white hover:bg-blue-600';

const SURFACES: { value: CTSurface; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'skin', label: 'Skin' },
  { value: 'bone', label: 'Bone' },
];

export interface IsodoseChoice {
  /** Percent of the reference dose, or of the maximum when none is set. */
  level: number;
  gy: number;
  index: number;
}

interface ThreeDMenuProps {
  hasSeries: boolean;
  hasFailed: boolean;
  ctReady: boolean;
  ctSurface: CTSurface;
  isodoses: IsodoseChoice[];
  isodose: IsodoseChoice | null;
  onView: (direction: ViewDirection) => void;
  onReset: () => void;
  onCTSurface: (surface: CTSurface) => void;
  onIsodose: (level: number | null) => void;
  onRefresh: () => void;
}

export function MenuRow({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="border-t border-gray-700 px-3 py-1.5">
      <div className="mb-1 text-[11px] text-gray-400">{name}</div>
      <div role="group" aria-label={name} className="flex">{children}</div>
    </div>
  );
}

export function IsodoseSwatch({ index }: { index: number }) {
  return <svg width={10} height={10} aria-hidden="true" className="inline-block shrink-0"><rect width={10} height={10} fill={ISODOSE_COLOURS[index % ISODOSE_COLOURS.length]} /></svg>;
}

/** The settings of the 3D view, part of its right-click menu: nothing stands over or above the picture (SRS-028). */
export default function ThreeDMenu({
  hasSeries, hasFailed, ctReady, ctSurface, isodoses, isodose, onView, onReset, onCTSurface, onIsodose, onRefresh,
}: ThreeDMenuProps) {
  return (
    <>
      <MenuRow name="View from">
        {VIEW_DIRECTIONS.map(({ direction, name }) => (
          <button key={direction} type="button" disabled={hasFailed || !hasSeries} onClick={() => onView(direction)} className={`${CHOICE} font-mono`} aria-label={`View from ${name}`} title={`View from ${name}`}>
            {direction}
          </button>
        ))}
      </MenuRow>
      <MenuRow name="CT surface">
        {SURFACES.map(({ value, label }) => (
          <button key={value} type="button" aria-pressed={ctSurface === value} disabled={hasFailed || !ctReady} onClick={() => onCTSurface(value)} className={`${CHOICE} ${ctSurface === value ? CHOSEN : ''}`}>
            {label}
          </button>
        ))}
      </MenuRow>
      {isodoses.length > 0 ? (
        <div role="group" aria-label="Isodose surface" className="border-t border-gray-700 py-1">
          <div className="px-3 text-[11px] text-gray-400">Isodose surface</div>
          {[null, ...isodoses].map((choice) => {
            const isChosen = (isodose?.level ?? null) === (choice?.level ?? null);
            return (
              <button key={choice?.level ?? 'none'} type="button" aria-pressed={isChosen} disabled={hasFailed} onClick={() => onIsodose(choice?.level ?? null)} className={`${MENU_ITEM} flex items-center gap-2`}>
                <span className="w-3" aria-hidden="true">{isChosen ? '✓' : ''}</span>
                {choice ? <IsodoseSwatch index={choice.index} /> : null}
                {choice ? `${choice.level}% · ${choice.gy.toFixed(2)} Gy` : 'None'}
              </button>
            );
          })}
        </div>
      ) : null}
      <div className="border-t border-gray-700 py-1">
        <button type="button" disabled={hasFailed} onClick={onReset} className={MENU_ITEM} title="Frame the patient, seen from the front">Reset view</button>
        <button type="button" onClick={onRefresh} className={MENU_ITEM} title="Build the 3D view again from the images and contours">Refresh 3D</button>
      </div>
    </>
  );
}
