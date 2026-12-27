import type { RtPlanSummary } from '@contourlab/shared-types';
import { ABSENT, fractionGroupLabel, referenceWithheldReason } from '../../core/dose/rtplanSummary';
import { unloadPlan } from '../../core/dose/doseReview';
import { useDoseStore } from '../../core/store/doseStore';
import { useStructureStore } from '../../core/store/structureStore';
import { useVolumeStore } from '../../core/store/volumeStore';

const HEADING = 'mb-1 text-[10px] font-semibold uppercase tracking-widest text-[var(--color-text-sec)]';
const BUTTON =
  'border border-[var(--color-border)] bg-[var(--color-elevated)] px-1.5 py-0.5 text-[11px] text-[var(--color-text)] hover:bg-[var(--color-hover)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500';

const text = (value: string) => value || ABSENT;

/** True when the plan names a structure set and the one shown is another, or not from the repository (SRS-065 T4). */
function useOtherStructureSet(plan: RtPlanSummary): boolean {
  const activeSeriesUID = useVolumeStore((s) => s.activeSeriesUID);
  const source = useStructureStore((s) => {
    const set = s.structureSets.find((candidate) => candidate.id === s.activeStructureSetId && candidate.referencedSeriesUID === activeSeriesUID);
    return set?.source;
  });
  if (!plan.referencedStructureSetSopInstanceUID) return false;
  return !(source?.type === 'rtstruct' && source.sopInstanceUID === plan.referencedStructureSetSopInstanceUID);
}

function LoadedPlan({ plan }: { plan: RtPlanSummary }) {
  const grid = useDoseStore((s) => s.grid);
  const otherStructureSet = useOtherStructureSet(plan);
  const withheld = grid ? referenceWithheldReason(grid.summationType) : 'No dose is loaded, so no reference dose is taken from the plan.';
  const approved = plan.approvalStatus === 'APPROVED';

  return (
    <div className="space-y-2">
      <div>
        <div className="truncate text-[var(--color-text)]" data-testid="plan-identity">{text(plan.label)} · {text(plan.name)}</div>
        <div className="text-[11px] text-[var(--color-text-muted)]">Intent {text(plan.intent)} · Status {text(plan.approvalStatus)}</div>
        {!approved ? (
          <p className="mt-1 text-yellow-400" data-testid="plan-status-warning">
            {plan.approvalStatus ? `Plan status: ${plan.approvalStatus}, not approved.` : 'Plan status: not stated.'}
          </p>
        ) : null}
        {otherStructureSet ? (
          <p className="mt-1 text-yellow-400" data-testid="plan-structure-set-notice">The plan was made with another structure set than the one shown.</p>
        ) : null}
      </div>

      <div>
        <div className={HEADING}>Prescription</div>
        {plan.targets.length === 0 ? <p className="text-[var(--color-text-muted)]">No target prescription in the plan.</p> : null}
        {plan.targets.map((target, index) => {
          const description = target.description || `Target ${target.doseReferenceNumber ?? index + 1}`;
          const dose = target.prescriptionDoseGy;
          return (
            <div key={`${target.doseReferenceNumber ?? 'x'}-${index}`} className="flex h-6 items-center gap-2" data-testid="plan-target">
              <span className="truncate">{description}</span>
              <span className="font-mono">{dose === null ? ABSENT : `${dose.toFixed(2)} Gy`}</span>
              <button
                type="button"
                className={`${BUTTON} ml-auto`}
                disabled={dose === null || withheld !== null}
                aria-label={`Use ${description} prescription as reference dose`}
                onClick={() => {
                  if (dose !== null) useDoseStore.getState().setReferenceDoseGy(dose, { planLabel: plan.label || plan.name || plan.sopInstanceUID, targetDescription: description });
                }}
              >
                Use as reference
              </button>
            </div>
          );
        })}
        {withheld && plan.targets.length > 0 ? <p className="text-yellow-400" data-testid="plan-reference-withheld">{withheld}</p> : null}
      </div>

      {plan.fractionGroups.map((group, index) => (
        <div key={`${group.number ?? 'x'}-${index}`} data-testid="plan-fractions">{fractionGroupLabel(group)}</div>
      ))}
    </div>
  );
}

/** Hides and shows the plan's beams on the planar views (SYS-028 T5). */
function BeamsToggle() {
  const showBeams = useDoseStore((s) => s.showBeams);
  return (
    <label className="flex items-center gap-1 text-[11px] text-[var(--color-text-sec)]">
      <input type="checkbox" checked={showBeams} onChange={(e) => useDoseStore.getState().setShowBeams(e.target.checked)} aria-label="Show beams on the views" />
      Beams on views
    </label>
  );
}

/** The RT Plan of the loaded dose, read-only (SYS-027, SRS-065). */
export default function PlanSummary() {
  const plan = useDoseStore((s) => s.plan);
  const planAlone = useDoseStore((s) => s.planAlone);
  const hasDose = useDoseStore((s) => s.grid !== null);
  if (!plan) return null;
  return (
    <div className="border-t border-[var(--color-border)] pt-2" data-testid="plan-summary">
      <div className="flex items-center justify-between">
        <div className={HEADING}>Plan</div>
        <div className="flex items-center gap-2">
          {plan.status === 'loaded' ? <BeamsToggle /> : null}
          {planAlone ? (
            <button type="button" onClick={unloadPlan} className="text-[11px] text-[var(--color-text-muted)] hover:text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
              Unload plan
            </button>
          ) : null}
        </div>
      </div>
      {planAlone && !hasDose ? <p className="text-[11px] text-[var(--color-text-muted)]" data-testid="plan-without-dose">Shown without a dose.</p> : null}
      {plan.status === 'loading' ? <p className="text-blue-400">Reading plan…</p> : null}
      {plan.status === 'none' ? <p className="text-[var(--color-text-muted)]" data-testid="plan-none">No plan: {plan.reason}</p> : null}
      {plan.status === 'loaded' ? <LoadedPlan plan={plan.plan} /> : null}
    </div>
  );
}
