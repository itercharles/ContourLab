import { useEffect, useMemo, useRef } from 'react';
import type { RtPlanBeam, RtPlanSummary } from '@contourlab/shared-types';
import { useBeamView } from './useBeamView';
import { beamAxes } from '../../core/dose/beamGeometry';
import {
  ABSENT,
  deliveryBadge,
  energyLabel,
  formatAngle,
  gantryLabel,
  referenceWithheldReason,
} from '../../core/dose/rtplanSummary';
import { unloadPlan } from '../../core/dose/doseReview';
import { useDoseStore } from '../../core/store/doseStore';
import { useStructureStore } from '../../core/store/structureStore';
import { useVolumeStore } from '../../core/store/volumeStore';

const HEADING = 'mb-1 text-[10px] font-semibold uppercase tracking-widest text-[var(--color-text-sec)]';
const BUTTON =
  'border border-[var(--color-border)] bg-[var(--color-elevated)] px-1.5 py-0.5 text-[11px] text-[var(--color-text)] hover:bg-[var(--color-hover)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500';

const text = (value: string) => value || ABSENT;

function formatMU(mu: number | null): string {
  return mu === null ? ABSENT : mu.toFixed(1);
}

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

function BeamRow({ beam, mu, notDrawn, isChosen, onChoose }: { beam: RtPlanBeam; mu: number | null; notDrawn: string | undefined; isChosen: boolean; onChoose: () => void }) {
  const badge = deliveryBadge(beam);
  return (
    <li className="border-t border-[var(--color-border)]" data-testid="plan-beam" data-beam={beam.name}>
      <button
        type="button"
        aria-pressed={isChosen}
        title="Show this beam in the BEV and 3D views"
        onClick={onChoose}
        className={`block w-full border-l-2 py-0.5 pl-1.5 text-left hover:bg-[var(--color-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 ${isChosen ? 'border-blue-500 bg-blue-900/40' : 'border-transparent'}`}
      >
      <div className="flex items-center gap-1">
        <span className="truncate text-[var(--color-text)]">{text(beam.name)}</span>
        {badge ? <span className="shrink-0 border border-yellow-600 px-1 text-[10px] text-yellow-400" data-testid="plan-beam-badge">{badge}</span> : null}
        <span className="ml-auto shrink-0 font-mono">{formatMU(mu)}</span>
      </div>
      <div className="truncate text-[var(--color-text-muted)]">
        {text(beam.radiationType)} {energyLabel(beam)} · {text(beam.machine)}
      </div>
      <div className="font-mono text-[var(--color-text-muted)]">
        G {gantryLabel(beam)} · C {formatAngle(beam.collimator)} · T {formatAngle(beam.couch)}
      </div>
      {notDrawn ? <div className="text-yellow-400" data-testid="plan-beam-not-drawn">Not drawn: {notDrawn}</div> : null}
      </button>
    </li>
  );
}

function BeamTable({ beams, muOf, notDrawn }: { beams: RtPlanBeam[]; muOf: (beam: RtPlanBeam) => number | null; notDrawn: Map<string, string> }) {
  const view = useBeamView();
  if (beams.length === 0) return <p className="text-[var(--color-text-muted)]">No beams.</p>;
  return (
    <div className="text-[11px]">
      <div className="flex text-[var(--color-text-muted)]" title="G gantry · C collimator · T couch (table)">
        <span>Beam · G gantry · C collimator · T couch</span>
        <span className="ml-auto">MU/fx</span>
      </div>
      <ul>
        {beams.map((beam, index) => <BeamRow key={`${beam.number ?? 'x'}-${index}`} beam={beam} mu={muOf(beam)} notDrawn={notDrawn.get(beam.name)} isChosen={view?.beam === beam} onChoose={() => view?.chooseBeam(view.plan.beams.indexOf(beam))} />)}
      </ul>
    </div>
  );
}

/** The segments or control points of the beam chosen; choosing one shows it in the BEV and 3D views (SRS-077). */
function BeamStepsTable() {
  const view = useBeamView();
  const listRef = useRef<HTMLDivElement>(null);
  const step = view?.step;
  useEffect(() => {
    // Only the table scrolls, not the panel around it.
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!list || !row) return;
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
  }, [step, view?.beam]);
  if (!view || view.steps.length === 0) return null;
  const columns = 'grid grid-cols-[2.5rem_1fr_1fr_1fr] gap-1 px-1.5 text-right font-mono';
  return (
    <div className="text-[11px]" data-testid="beam-steps">
      <div className={`${HEADING} truncate`}>{view.kind === 'segment' ? 'Segments' : 'Control points'} · {text(view.beam.name)}</div>
      <div className={`${columns} text-[var(--color-text-muted)]`}>
        <span>No.</span><span>Gantry</span><span>MU</span><span>Total MU</span>
      </div>
      <div ref={listRef} className="relative max-h-40 overflow-y-auto border-y border-[var(--color-border)]">
        {view.steps.map(({ point, mu, totalMU }, index) => (
          <button
            key={point}
            type="button"
            aria-pressed={index === step}
            onClick={() => view.chooseStep(index)}
            className={`${columns} w-full hover:bg-[var(--color-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 ${index === step ? 'bg-blue-900/40 text-[var(--color-text)]' : 'text-[var(--color-text-sec)]'}`}
          >
            <span>{index + 1}</span><span>{formatAngle(view.beam.controlPoints[point].gantry)}</span><span>{formatMU(mu)}</span><span>{formatMU(totalMU)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function LoadedPlan({ plan }: { plan: RtPlanSummary }) {
  const grid = useDoseStore((s) => s.grid);
  const otherStructureSet = useOtherStructureSet(plan);
  const imagePatientPosition = useVolumeStore(
    (s) => s.loadedSeries.find((series) => series.seriesUID === s.activeSeriesUID)?.series.patientPosition ?? ''
  );
  // Why each treatment beam is not drawn on the views, by beam name (SRS-066 T5).
  const notDrawn = useMemo(
    () => new Map(beamAxes(plan, imagePatientPosition).notDrawn.map((entry) => [entry.beamName, entry.reason])),
    [plan, imagePatientPosition]
  );
  const withheld = grid ? referenceWithheldReason(grid.summationType) : 'No dose is loaded, so no reference dose is taken from the plan.';
  const approved = plan.approvalStatus === 'APPROVED';
  const groups = plan.fractionGroups;
  const beamsOf = (numbers: (number | null)[]) => plan.beams.filter((beam) => beam.number !== null && numbers.includes(beam.number));
  const ungrouped = plan.beams.filter((beam) => !groups.some((group) => group.beams.some((ref) => ref.beamNumber !== null && ref.beamNumber === beam.number)));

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

      {groups.length === 0 ? (
        <div>
          <div className={HEADING}>Beams</div>
          <BeamTable beams={plan.beams} muOf={() => null} notDrawn={notDrawn} />
        </div>
      ) : (
        groups.map((group, index) => (
          <div key={`${group.number ?? 'x'}-${index}`} data-testid="plan-fraction-group">
            <div className={HEADING}>
              Fraction group {group.number ?? ABSENT}: {group.fractionsPlanned === null ? ABSENT : group.fractionsPlanned} fractions
            </div>
            <BeamTable
              beams={beamsOf(group.beams.map((ref) => ref.beamNumber))}
              muOf={(beam) => group.beams.find((ref) => ref.beamNumber === beam.number)?.metersetMU ?? null}
              notDrawn={notDrawn}
            />
          </div>
        ))
      )}
      {groups.length > 0 && ungrouped.length > 0 ? (
        <div>
          <div className={HEADING}>Beams in no fraction group</div>
          <BeamTable beams={ungrouped} muOf={() => null} notDrawn={notDrawn} />
        </div>
      ) : null}
      <BeamStepsTable />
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
