import { useState, type ReactNode } from 'react';
import { useDoseStore } from '../../core/store/doseStore';
import DvhPlotTable from '../viewer/DvhPlotTable';
import ClinicalGoalsSection from './ClinicalGoalsSection';
import PlanBeams from './PlanBeams';

type Tab = 'evaluation' | 'beams';
const TABS: { id: Tab; label: string }[] = [{ id: 'evaluation', label: 'Evaluation' }, { id: 'beams', label: 'Beams' }];

const INPUT =
  'w-16 border border-[var(--color-border)] bg-[var(--color-elevated)] px-1 py-0.5 text-xs text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500';

function Missing({ children }: { children: ReactNode }) {
  return <p className="px-2 py-2 text-[var(--color-text-muted)]" data-testid="plan-stage-missing">{children}</p>;
}

function Evaluation() {
  const vdQueryGy = useDoseStore((s) => s.vdQueryGy);
  const percentOfGy = useDoseStore((s) => (s.dvhDoseUnit === 'percent' ? s.referenceDoseGy : null));
  const commit = (value: string) => {
    const gy = Number(value);
    useDoseStore.getState().setVdQueryGy(value.trim() !== '' && Number.isFinite(gy) ? gy : null);
  };
  return (
    <div className="flex h-full min-h-0">
      <div className="min-w-0 flex-1 overflow-auto">
        <div className="flex items-center gap-2 px-2 py-1">
          <label htmlFor="dose-vd" className="text-[var(--color-text-sec)]">V at (Gy)</label>
          <input
            id="dose-vd"
            key={vdQueryGy ?? 'none'}
            className={INPUT}
            inputMode="decimal"
            placeholder="dose"
            defaultValue={vdQueryGy ?? ''}
            onBlur={(e) => commit(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') commit(e.currentTarget.value); }}
          />
          {percentOfGy !== null ? <span className="text-[var(--color-text-muted)]" data-testid="statistics-base">Doses in % of {percentOfGy.toFixed(2)} Gy</span> : null}
        </div>
        <DvhPlotTable />
      </div>
      <div className="w-[38%] min-w-[300px] shrink-0 overflow-y-auto border-l border-[var(--color-border)] px-2 py-1">
        <ClinicalGoalsSection />
      </div>
    </div>
  );
}

/** What a plan is judged by, below the views in the Plan stage: statistics and goals, or beams and their steps (SRS-078). */
export default function PlanStagePanel() {
  const hasDose = useDoseStore((s) => s.grid !== null);
  const isDifference = useDoseStore((s) => s.grid?.derived?.operation === 'difference');
  const plan = useDoseStore((s) => (s.plan?.status === 'loaded' ? s.plan.plan : null));
  const [chosen, setChosen] = useState<Tab | null>(null);
  const tab = chosen ?? (!hasDose && plan ? 'beams' : 'evaluation');

  const content = () => {
    if (tab === 'beams') return plan ? <PlanBeams plan={plan} /> : <Missing>No plan to show. Load a dose with its plan, or an RT Plan, from the repository.</Missing>;
    if (!hasDose) return <Missing>Statistics and goals need a dose. Load one from the DVH view or the repository.</Missing>;
    if (isDifference) return <Missing>Statistics and goals are not available for a difference: it is not a dose.</Missing>;
    return <Evaluation />;
  };

  return (
    <section aria-label="Plan evaluation" data-testid="plan-stage" className="flex h-[30%] min-h-[200px] shrink-0 flex-col border-t border-[var(--color-border)] bg-[var(--color-surface)] text-xs text-[var(--color-text)]">
      <div className="flex h-[22px] shrink-0 border-b border-[var(--color-border)] bg-[var(--color-header)] text-[11px]" role="group" aria-label="Plan evaluation views">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => setChosen(id)}
            className={`px-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 ${tab === id ? 'bg-[var(--color-hover)] text-[var(--color-text)]' : 'text-[var(--color-text-sec)] hover:text-[var(--color-text)]'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1">{content()}</div>
    </section>
  );
}
