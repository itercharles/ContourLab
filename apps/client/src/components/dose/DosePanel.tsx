import { useState } from 'react';
import { partialSummationWarning } from '../../core/dose/rtdoseImport';
import { doseLabel, doubleCountingWarning } from '../../core/dose/doseCombine';
import { chooseView, removeSecondDose, unloadDose } from '../../core/dose/doseReview';
import { volumeAtLeast } from '../../core/dose/dvh';
import { formatDifference, formatDose, isDvhResult, useDoseStore, type DoseView } from '../../core/store/doseStore';
import ClinicalGoalsSection from './ClinicalGoalsSection';
import PlanSummary from './PlanSummary';
import { rgb, useDoseStructures } from './useDoseStructures';

const INPUT =
  'w-16 border border-[var(--color-border)] bg-[var(--color-elevated)] px-1 py-0.5 text-xs text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500';

const HEADING = 'text-[10px] font-semibold uppercase tracking-widest text-[var(--color-text-sec)]';
const VIEW_CHOICES: { view: DoseView; label: string }[] = [
  { view: 'first', label: 'First' },
  { view: 'second', label: 'Second' },
  { view: 'sum', label: 'Sum' },
  { view: 'difference', label: 'Second − first' },
];

function parseOptional(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

/** Settings of the loaded dose, the DVH statistics of the selected structures and the clinical goals (SRS-060, SRS-061, SRS-063). */
export default function DosePanel() {
  const grid = useDoseStore((s) => s.grid);
  const first = useDoseStore((s) => s.first);
  const second = useDoseStore((s) => s.second);
  const secondLoading = useDoseStore((s) => s.secondLoading);
  const secondError = useDoseStore((s) => s.secondError);
  const view = useDoseStore((s) => s.view);
  const combination = useDoseStore((s) => s.combination);
  const loading = useDoseStore((s) => s.loading);
  const loadError = useDoseStore((s) => s.loadError);
  const referenceDoseGy = useDoseStore((s) => s.referenceDoseGy);
  const referenceSource = useDoseStore((s) => s.referenceSource);
  const opacity = useDoseStore((s) => s.opacity);
  const thresholdFraction = useDoseStore((s) => s.thresholdFraction);
  const isodoseLevels = useDoseStore((s) => s.isodoseLevels);
  const selected = useDoseStore((s) => s.selectedStructureIds);
  const dvh = useDoseStore((s) => s.dvh);
  const vdQueryGy = useDoseStore((s) => s.vdQueryGy);
  const hasPlan = useDoseStore((s) => s.plan !== null);
  const store = useDoseStore.getState();
  const structures = useDoseStructures();
  const [levelsText, setLevelsText] = useState<string | null>(null);

  if (!grid && !loading && !loadError && !hasPlan) return null;

  const isDifference = grid?.derived?.operation === 'difference';
  // A combination carries its own label, not the warning of one of its doses; a sum of two doses of one plan counts it twice.
  const warning = !grid ? null : grid.derived ? null : partialSummationWarning(grid.summationType);
  const doubleCounting = grid?.derived?.operation === 'sum' && first && second ? doubleCountingWarning(first, second) : null;
  // The dose being asked for while a combination is made; the name and the image stay those of the dose drawn.
  const chosen: DoseView = combination.status === 'combining' ? combination.view : view;
  // Typing a reference replaces one taken from the plan; leaving the field unchanged keeps its source (SYS-027 T3).
  const commitReference = (value: string) => {
    const gy = parseOptional(value);
    if (gy !== referenceDoseGy) store.setReferenceDoseGy(gy);
  };
  const show = (gy: number) => formatDose(gy, referenceDoseGy);

  return (
    <section className="max-h-[55%] shrink-0 overflow-y-auto border-t border-[var(--color-border)] text-xs" aria-label="Dose" data-testid="dose-panel">
      <div className="flex items-center justify-between border-b border-[var(--color-border)] bg-[var(--color-header)] px-3 py-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-widest text-[var(--color-text-sec)]">{grid || loading || loadError ? 'Dose' : 'Plan'}</span>
        {grid ? (
          <button type="button" onClick={unloadDose} className="text-[11px] text-[var(--color-text-muted)] hover:text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
            Unload
          </button>
        ) : null}
      </div>
      {loading ? <p className="px-3 py-2 text-blue-400">Loading dose…</p> : null}
      {loadError ? <p role="alert" className="px-3 py-2 text-red-400" data-testid="dose-load-error">{loadError}</p> : null}
      {!grid && hasPlan ? <div className="px-3 py-2"><PlanSummary /></div> : null}
      {grid ? (
        <div className="space-y-2 px-3 py-2">
          <div>
            <div className="truncate text-[var(--color-text)]" data-testid="dose-name" title={grid.description || grid.sopInstanceUID}>{grid.description || grid.sopInstanceUID}</div>
            <div className="text-[11px] text-[var(--color-text-muted)]" data-testid="dose-summary">
              {isDifference
                ? `Gy · ${formatDifference(grid.minDoseGy)} to ${formatDifference(grid.maxDoseGy)} · ${grid.doseType} · ${grid.summationType}`
                : `Gy · max ${grid.maxDoseGy.toFixed(2)} Gy · ${grid.doseType} · ${grid.summationType || 'summation not given'}`}
            </div>
            {doubleCounting ? <p className="mt-1 text-yellow-400" data-testid="dose-double-count-warning">{doubleCounting}</p> : null}
            {warning ? <p className="mt-1 text-yellow-400" data-testid="dose-summation-warning">{warning}</p> : null}
          </div>

          {first ? (
            <div className="border-t border-[var(--color-border)] pt-2" data-testid="dose-compare">
              <div className={HEADING}>Compare</div>
              {second ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate" data-testid="second-dose-name">Second: {doseLabel(second)}</span>
                  <button type="button" onClick={removeSecondDose} className="text-[11px] text-[var(--color-text-muted)] hover:text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
                    Remove
                  </button>
                </div>
              ) : (
                <p className="text-[var(--color-text-muted)]">Choose a second dose with &quot;Use as second dose&quot; in the RT Dose list.</p>
              )}
              {secondLoading ? <p className="text-blue-400">Loading second dose…</p> : null}
              {secondError ? <p role="alert" className="text-red-400" data-testid="second-dose-error">{secondError}</p> : null}
              <div className="mt-1 flex" role="group" aria-label="Dose shown">
                {VIEW_CHOICES.map((choice) => (
                  <button
                    key={choice.view}
                    type="button"
                    aria-pressed={chosen === choice.view}
                    disabled={choice.view !== 'first' && !second}
                    onClick={() => void chooseView(choice.view)}
                    className={`border border-[var(--color-border)] px-1.5 py-0.5 text-[11px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-40 ${chosen === choice.view ? 'bg-blue-600 text-white' : 'bg-[var(--color-elevated)] text-[var(--color-text-sec)] hover:bg-[var(--color-hover)]'}`}
                  >
                    {choice.label}
                  </button>
                ))}
              </div>
              {combination.status === 'combining' ? <p className="text-blue-400" data-testid="dose-combining">Combining the doses…</p> : null}
              {combination.status === 'failed' ? <p role="alert" className="text-red-400" data-testid="dose-combination-error">{combination.reason}</p> : null}
            </div>
          ) : null}

          <PlanSummary />

          <div className="grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-1">
            {isDifference ? null : (<>
            <label htmlFor="dose-reference" className="text-[var(--color-text-sec)]">Reference (Gy)</label>
            <input
              id="dose-reference"
              className={INPUT}
              inputMode="decimal"
              placeholder="none"
              defaultValue={referenceDoseGy ?? ''}
              key={`ref-${grid.sopInstanceUID}-${referenceDoseGy ?? ''}`}
              onBlur={(e) => commitReference(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') commitReference(e.currentTarget.value); }}
            />
            {referenceSource ? (
              <span className="col-start-2 truncate text-[11px] text-[var(--color-text-muted)]" data-testid="reference-source">
                from {referenceSource.planLabel}, {referenceSource.targetDescription}
              </span>
            ) : null}
            </>)}
            <label htmlFor="dose-opacity" className="text-[var(--color-text-sec)]">Opacity</label>
            <input id="dose-opacity" type="range" min={0} max={100} value={Math.round(opacity * 100)} onChange={(e) => store.setOpacity(Number(e.target.value) / 100)} aria-valuetext={`${Math.round(opacity * 100)}%`} />
            <label htmlFor="dose-threshold" className="text-[var(--color-text-sec)]">{isDifference ? 'Threshold (% of largest)' : 'Threshold (% max)'}</label>
            <input
              id="dose-threshold"
              className={INPUT}
              inputMode="decimal"
              defaultValue={Math.round(thresholdFraction * 100)}
              key={`thr-${grid.sopInstanceUID}`}
              onBlur={(e) => { const v = parseOptional(e.target.value); if (v !== null) store.setThresholdFraction(v / 100); }}
            />
            {isDifference ? null : (<>
            <label htmlFor="dose-levels" className="text-[var(--color-text-sec)]">Isodose levels (%)</label>
            <input
              id="dose-levels"
              className={`${INPUT} w-full`}
              value={levelsText ?? isodoseLevels.join(', ')}
              onChange={(e) => setLevelsText(e.target.value)}
              onBlur={() => {
                if (levelsText !== null) store.setIsodoseLevels(levelsText.split(/[,\s]+/).map(Number));
                setLevelsText(null);
              }}
            />
            </>)}
          </div>

          {isDifference ? (
            <p className="text-[var(--color-text-muted)]" data-testid="difference-not-available">
              DVH, dose statistics and clinical goals are not available for a difference: it is not a dose.
            </p>
          ) : (<>

          <div>
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-widest text-[var(--color-text-sec)]">DVH structures</div>
            {structures.length === 0 ? <p className="text-[var(--color-text-muted)]">No structures on this image set.</p> : null}
            <div className="max-h-32 overflow-y-auto">
              {structures.map((structure) => (
                <label key={structure.id} className="flex h-6 items-center gap-2 hover:bg-[var(--color-hover)]">
                  <input type="checkbox" checked={selected.includes(structure.id)} onChange={() => store.toggleStructure(structure.id)} aria-label={`DVH for ${structure.name}`} />
                  <span className="h-2.5 w-2.5 flex-shrink-0 rounded-sm" style={{ backgroundColor: rgb(structure.color) }} />
                  <span className="truncate">{structure.name}</span>
                </label>
              ))}
            </div>
          </div>

          {selected.length > 0 ? (
            <div>
              <div className="mb-1 flex items-center gap-2">
                <label htmlFor="dose-vd" className="text-[var(--color-text-sec)]">V at (Gy)</label>
                <input id="dose-vd" className={INPUT} inputMode="decimal" placeholder="dose" defaultValue={vdQueryGy ?? ''} onBlur={(e) => store.setVdQueryGy(parseOptional(e.target.value))} onKeyDown={(e) => { if (e.key === 'Enter') store.setVdQueryGy(parseOptional(e.currentTarget.value)); }} />
              </div>
              <table className="w-full table-fixed text-[11px]" data-testid="dvh-table">
                <thead className="text-[var(--color-text-muted)]">
                  <tr><th className="w-20 text-left font-normal">Structure</th><th className="text-left font-normal">Statistics</th></tr>
                </thead>
                <tbody>
                  {selected.map((id) => {
                    const structure = structures.find((s) => s.id === id);
                    const entry = dvh[id];
                    return (
                      <tr key={id} className="border-t border-[var(--color-border)] align-top" data-testid="dvh-row" data-structure={structure?.name ?? id}>
                        <td className="truncate py-1 pr-1">{structure?.name ?? id}</td>
                        <td className="py-1">
                          {!entry || ('status' in entry && entry.status === 'recomputing') ? (
                            <span className="text-blue-400" data-testid="dvh-recomputing">Recomputing…</span>
                          ) : 'status' in entry ? (
                            <span className="text-red-400">{entry.message}</span>
                          ) : isDvhResult(entry) && entry.stats ? (
                            <div className="space-y-0.5 font-mono">
                              <div>{entry.insideVolumeCc.toFixed(2)} cm³</div>
                              <div>Min {show(entry.stats.min)}</div>
                              <div>Max {show(entry.stats.max)}</div>
                              <div>Mean {show(entry.stats.mean)}</div>
                              <div>D98 {show(entry.stats.d98)}</div>
                              <div>D95 {show(entry.stats.d95)}</div>
                              <div>D50 {show(entry.stats.d50)}</div>
                              <div>D2 {show(entry.stats.d2)}</div>
                              {vdQueryGy !== null ? (
                                <div data-testid="dvh-vd">V{vdQueryGy}Gy {volumeAtLeast(entry, vdQueryGy).toFixed(2)} cm³ ({((volumeAtLeast(entry, vdQueryGy) / entry.insideVolumeCc) * 100).toFixed(1)}%)</div>
                              ) : null}
                              {!entry.complete ? (
                                <div className="font-sans text-yellow-400" data-testid="dvh-incomplete">
                                  Incomplete: {(entry.outsideFraction * 100).toFixed(1)}% of the structure is outside the dose grid and left out.
                                </div>
                              ) : null}
                            </div>
                          ) : (
                            <span className="text-yellow-400" data-testid="dvh-incomplete">No part of the structure is inside the dose grid.</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}

          <ClinicalGoalsSection />
          </>)}
        </div>
      ) : null}
    </section>
  );
}
