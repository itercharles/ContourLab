import { useEffect, useMemo, useRef } from 'react';
import type { RtPlanBeam, RtPlanSummary } from '@contourlab/shared-types';
import { beamAxes } from '../../core/dose/beamGeometry';
import { ABSENT, deliveryBadge, energyLabel, formatAngle, fractionGroupLabel, gantryLabel } from '../../core/dose/rtplanSummary';
import { useVolumeStore } from '../../core/store/volumeStore';
import { useBeamView } from './useBeamView';

const HEADING = 'px-2 py-1 text-[10px] font-semibold uppercase tracking-widest text-[var(--color-text-sec)]';
const HEAD_ROW = 'sticky top-0 z-10 bg-[var(--color-header)] py-1 text-[var(--color-text-muted)]';
const ROW = 'w-full hover:bg-[var(--color-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500';
const BEAM_COLUMNS = 'grid grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_minmax(0,1.2fr)_minmax(0,2fr)_4rem_4rem_4rem] gap-2 px-2';
const STEP_COLUMNS = 'grid grid-cols-[2.5rem_1fr_1fr_1fr] gap-1 px-2 text-right';

const text = (value: string) => value || ABSENT;
const formatMU = (mu: number | null) => (mu === null ? ABSENT : mu.toFixed(1));

function BeamRow({ beam, mu, notDrawn, isChosen, onChoose }: { beam: RtPlanBeam; mu: number | null; notDrawn: string | undefined; isChosen: boolean; onChoose: () => void }) {
  const badge = deliveryBadge(beam);
  return (
    <li className="border-t border-[var(--color-border)]" data-testid="plan-beam" data-beam={beam.name}>
      <button
        type="button"
        aria-pressed={isChosen}
        title="Show this beam in the BEV and 3D views"
        onClick={onChoose}
        className={`${ROW} block py-1 text-left ${isChosen ? 'bg-blue-900/40 text-[var(--color-text)]' : 'text-[var(--color-text-sec)]'}`}
      >
        <span className={BEAM_COLUMNS}>
          <span className="flex min-w-0 items-center gap-1 text-[var(--color-text)]">
            <span className="truncate" title={beam.name}>{text(beam.name)}</span>
            {badge ? <span className="shrink-0 border border-yellow-600 px-1 text-[10px] text-yellow-400" data-testid="plan-beam-badge">{badge}</span> : null}
          </span>
          <span className="truncate">{text(beam.radiationType)} {energyLabel(beam)}</span>
          <span className="truncate" title={beam.machine}>{text(beam.machine)}</span>
          <span className="truncate font-mono">{gantryLabel(beam)}</span>
          <span className="text-right font-mono">{formatAngle(beam.collimator)}</span>
          <span className="text-right font-mono">{formatAngle(beam.couch)}</span>
          <span className="text-right font-mono">{formatMU(mu)}</span>
        </span>
        {notDrawn ? <span className="block px-2 text-yellow-400" data-testid="plan-beam-not-drawn">Not drawn: {notDrawn}</span> : null}
      </button>
    </li>
  );
}

/** The beams of the plan by fraction group; choosing one shows it in the BEV and 3D views (SRS-065, SRS-077). */
function BeamTable({ plan }: { plan: RtPlanSummary }) {
  const view = useBeamView();
  const imagePatientPosition = useVolumeStore(
    (s) => s.loadedSeries.find((series) => series.seriesUID === s.activeSeriesUID)?.series.patientPosition ?? ''
  );
  // Why each treatment beam is not drawn on the views, by beam name (SRS-066 T5).
  const notDrawn = useMemo(
    () => new Map(beamAxes(plan, imagePatientPosition).notDrawn.map((entry) => [entry.beamName, entry.reason])),
    [plan, imagePatientPosition]
  );
  if (plan.beams.length === 0) return <p className="px-2 py-1 text-[var(--color-text-muted)]">No beams.</p>;

  const isIn = (group: RtPlanSummary['fractionGroups'][number], beam: RtPlanBeam) => beam.number !== null && group.beams.some((ref) => ref.beamNumber === beam.number);
  const ungrouped = plan.beams.filter((beam) => !plan.fractionGroups.some((group) => isIn(group, beam)));
  const sections = plan.fractionGroups.map((group) => ({
    heading: fractionGroupLabel(group),
    beams: plan.beams.filter((beam) => isIn(group, beam)),
    muOf: (beam: RtPlanBeam) => group.beams.find((ref) => ref.beamNumber === beam.number)?.metersetMU ?? null,
  }));
  if (ungrouped.length > 0) sections.push({ heading: sections.length > 0 ? 'Beams in no fraction group' : 'Beams', beams: ungrouped, muOf: () => null });

  return (
    <>
      <div className={`${BEAM_COLUMNS} ${HEAD_ROW}`}>
        <span>Beam</span><span>Energy</span><span>Machine</span><span>Gantry</span><span className="text-right">Collimator</span><span className="text-right">Couch</span><span className="text-right">MU/fx</span>
      </div>
      {sections.map(({ heading, beams, muOf }, index) => (
        <div key={index} data-testid="plan-fraction-group">
          <div className={HEADING}>{heading}</div>
          <ul>
            {beams.map((beam) => (
              <BeamRow key={plan.beams.indexOf(beam)} beam={beam} mu={muOf(beam)} notDrawn={notDrawn.get(beam.name)} isChosen={view?.beam === beam} onChoose={() => view?.chooseBeam(plan.beams.indexOf(beam))} />
            ))}
          </ul>
        </div>
      ))}
    </>
  );
}

/** The segments or control points of the beam chosen; choosing one shows it in the BEV and 3D views (SRS-077). */
function BeamStepsTable() {
  const view = useBeamView();
  const listRef = useRef<HTMLDivElement>(null);
  const step = view?.step;
  useEffect(() => {
    listRef.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [step, view?.beam]);
  if (!view || view.steps.length === 0) return <p className="px-2 py-1 text-[var(--color-text-muted)]">The plan holds no control points of this beam.</p>;
  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="beam-steps">
      <div className={`${HEADING} shrink-0 truncate`}>{view.kind === 'segment' ? 'Segments' : 'Control points'} · {text(view.beam.name)}</div>
      <div className={`${STEP_COLUMNS} shrink-0 text-[var(--color-text-muted)]`}>
        <span>No.</span><span>Gantry</span><span>MU</span><span>Total MU</span>
      </div>
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto border-t border-[var(--color-border)] font-mono">
        {view.steps.map(({ point, mu, totalMU }, index) => (
          <button
            key={point}
            type="button"
            aria-pressed={index === step}
            onClick={() => view.chooseStep(index)}
            className={`${STEP_COLUMNS} ${ROW} ${index === step ? 'bg-blue-900/40 text-[var(--color-text)]' : 'text-[var(--color-text-sec)]'}`}
          >
            <span>{index + 1}</span><span>{formatAngle(view.beam.controlPoints[point].gantry)}</span><span>{formatMU(mu)}</span><span>{formatMU(totalMU)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** The Beams tab of the Plan stage: the beam table beside the steps of the beam chosen (SRS-078). */
export default function PlanBeams({ plan }: { plan: RtPlanSummary }) {
  return (
    <div className="flex h-full min-h-0 text-[11px]" data-testid="plan-beams">
      <div className="min-w-0 flex-1 overflow-y-auto">
        <BeamTable plan={plan} />
      </div>
      <div className="w-[32%] min-w-[240px] shrink-0 border-l border-[var(--color-border)]">
        <BeamStepsTable />
      </div>
    </div>
  );
}
