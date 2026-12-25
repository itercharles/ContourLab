import { useState } from 'react';
import { ISODOSE_COLOURS } from '../../core/dose/doseSampling';
import type { CTSurface } from '../../core/rendering/threeDScene';
import { VIEW_DIRECTIONS, type ViewDirection } from '../../core/rendering/viewDirections';

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500';
const BUTTON = `h-5 min-w-5 border border-[var(--color-border)] px-1 hover:bg-[var(--color-hover)] disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`;

const ROTATIONS = [
  { name: 'Rotate left', symbol: '←', azimuth: -15, elevation: 0 },
  { name: 'Rotate right', symbol: '→', azimuth: 15, elevation: 0 },
  { name: 'Rotate up', symbol: '↑', azimuth: 0, elevation: 10 },
  { name: 'Rotate down', symbol: '↓', azimuth: 0, elevation: -10 },
];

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

interface ThreeDToolbarProps {
  hasSeries: boolean;
  hasFailed: boolean;
  ctReady: boolean;
  ctSurface: CTSurface;
  isodoses: IsodoseChoice[];
  isodose: IsodoseChoice | null;
  onView: (direction: ViewDirection) => void;
  onReset: () => void;
  onRotate: (azimuth: number, elevation: number) => void;
  onCTSurface: (surface: CTSurface) => void;
  onIsodose: (level: number | null) => void;
  onRefresh: () => void;
}

/** The controls of the 3D view, in one row above the picture (SRS-028). */
export default function ThreeDToolbar({
  hasSeries, hasFailed, ctReady, ctSurface, isodoses, isodose, onView, onReset, onRotate, onCTSurface, onIsodose, onRefresh,
}: ThreeDToolbarProps) {
  // Bone is built when it is first asked for, which can take a moment: show the press at once.
  const [pending, setPending] = useState<CTSurface | null>(null);
  const chooseSurface = (surface: CTSurface) => {
    setPending(surface);
    window.setTimeout(() => {
      onCTSurface(surface);
      setPending(null);
    }, 0);
  };
  const shown = pending ?? ctSurface;

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1 text-[11px] text-[var(--color-text-sec)]">
      <div role="group" aria-label="View from" className="flex font-mono">
        {VIEW_DIRECTIONS.map(({ direction, name }) => (
          <button key={direction} type="button" disabled={hasFailed || !hasSeries} onClick={() => onView(direction)} className={BUTTON} aria-label={`View from ${name}`} title={`View from ${name}`}>
            {direction}
          </button>
        ))}
      </div>
      <div role="group" aria-label="Rotate" className="flex">
        {ROTATIONS.map(({ name, symbol, azimuth, elevation }) => (
          <button key={name} type="button" disabled={hasFailed} onClick={() => onRotate(azimuth, elevation)} className={BUTTON} aria-label={name} title={`${name} (or drag the picture)`}>
            {symbol}
          </button>
        ))}
      </div>
      <button type="button" disabled={hasFailed} onClick={onReset} className={BUTTON} title="Frame the patient, seen from above the head">Reset</button>
      <div role="group" aria-label="CT surface" className="flex items-center gap-1">
        <span>CT</span>
        <div className="flex">
          {SURFACES.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              aria-pressed={shown === value}
              disabled={hasFailed || !ctReady}
              onClick={() => chooseSurface(value)}
              className={`${BUTTON} ${shown === value ? 'bg-blue-600 text-white hover:bg-blue-600' : ''}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {isodoses.length > 0 ? (
        <label className="flex items-center gap-1">
          <span>Isodose</span>
          {isodose ? (
            <svg width={10} height={10} aria-hidden="true"><rect width={10} height={10} fill={ISODOSE_COLOURS[isodose.index % ISODOSE_COLOURS.length]} /></svg>
          ) : null}
          <select
            aria-label="3D isodose surface"
            value={isodose ? String(isodose.level) : ''}
            disabled={hasFailed}
            onChange={(event) => onIsodose(event.target.value === '' ? null : Number(event.target.value))}
            className={`h-5 border border-[var(--color-border)] bg-[var(--color-base)] ${FOCUS}`}
          >
            <option value="">Off</option>
            {isodoses.map(({ level, gy }) => (
              <option key={level} value={String(level)}>{`${level}% · ${gy.toFixed(2)} Gy`}</option>
            ))}
          </select>
        </label>
      ) : null}
      <button type="button" onClick={onRefresh} className={`${BUTTON} ml-auto`} aria-label="Refresh 3D" title="Build the 3D view again">↻</button>
    </div>
  );
}
