import { useMemo } from 'react';
import type { RtPlanBeam, RtPlanSummary } from '@contourlab/shared-types';
import { beamMeterset, beamSteps, type BeamSteps } from '../../core/dose/beamsEyeView';
import { deliveryBadge } from '../../core/dose/rtplanSummary';
import { useDoseStore } from '../../core/store/doseStore';

export interface BeamView extends BeamSteps {
  plan: RtPlanSummary;
  beam: RtPlanBeam;
  beamIndex: number;
  /** Index into steps. */
  step: number;
  chooseBeam: (beam: number) => void;
  chooseStep: (step: number) => void;
}

/** The beam and step the BEV, the 3D view and the plan section share: the first treatment beam until one is chosen (SRS-077). */
export function useBeamView(): BeamView | null {
  const plan = useDoseStore((s) => (s.plan?.status === 'loaded' ? s.plan.plan : null));
  const chosen = useDoseStore((s) => s.beamView);
  return useMemo(() => {
    if (!plan || plan.beams.length === 0) return null;
    const own = chosen?.planUID === plan.sopInstanceUID && plan.beams[chosen.beam] ? chosen : null;
    const beamIndex = own ? own.beam : Math.max(0, plan.beams.findIndex((beam) => deliveryBadge(beam) === null));
    const beam = plan.beams[beamIndex];
    const steps = beamSteps(beam, beamMeterset(plan, beam));
    const last = Math.max(0, steps.steps.length - 1);
    const set = (index: number, step: number) => useDoseStore.getState().setBeamView({ planUID: plan.sopInstanceUID, beam: index, step });
    return {
      ...steps,
      plan,
      beam,
      beamIndex,
      step: Math.min(own?.step ?? 0, last),
      chooseBeam: (index) => set(index, 0),
      chooseStep: (step) => set(beamIndex, Math.min(last, Math.max(0, step))),
    };
  }, [plan, chosen]);
}
