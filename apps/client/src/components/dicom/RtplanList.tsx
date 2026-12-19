import type { StudyRtplans } from './useStudyRtplans';
import RepoObjectRow from './RepoObjectRow';

interface RtplanListProps {
  rtplans: StudyRtplans;
  /** Plan named by the loaded dose, if any. */
  loadedPlanSop: string | null;
  imageFrameOfReferenceUID: string;
}

/** RT Plan objects of the active image set's study, read-only (SRS-070). */
export default function RtplanList({ rtplans, loadedPlanSop, imageFrameOfReferenceUID }: RtplanListProps) {
  const { listing, queryError } = rtplans;
  return (
    <div data-testid="rtplan-list">
      {listing === null ? <p className="px-3 py-2 text-[11px] text-blue-400">Loading RT Plans...</p> : null}
      {queryError ? <p className="px-3 py-2 text-[11px] text-red-400">{queryError}</p> : null}
      {listing !== null && listing.plans.length === 0 && listing.failures.length === 0 && !queryError ? (
        <p className="px-3 py-2 text-[11px] text-[var(--color-text-muted)]">No RT Plan for this study.</p>
      ) : null}
      {(listing?.plans ?? []).map((plan) => {
        const otherFrame =
          !!imageFrameOfReferenceUID && !!plan.frameOfReferenceUID && plan.frameOfReferenceUID !== imageFrameOfReferenceUID;
        return (
          <RepoObjectRow
            key={plan.sopInstanceUID}
            testId="rtplan-entry"
            badge="PLAN"
            name={plan.label || plan.sopInstanceUID}
            active={loadedPlanSop === plan.sopInstanceUID}
            meta={
              <>
                {plan.name ? <span>{plan.name}</span> : null}
                <span>{plan.approvalStatus || 'approval status not given'}</span>
                {otherFrame ? <span className="text-yellow-400">other frame of reference</span> : null}
              </>
            }
            trailing={
              loadedPlanSop === plan.sopInstanceUID ? (
                <span className="rounded bg-blue-900 px-1.5 py-0.5 text-[10px] font-semibold tracking-widest text-blue-200">
                  SHOWN
                </span>
              ) : null
            }
          />
        );
      })}
      {(listing?.failures ?? []).map((failure) => (
        <RepoObjectRow
          key={failure.seriesInstanceUID}
          testId="rtplan-failure"
          badge="PLAN"
          name="RT Plan could not be read"
          meta={<span className="text-red-400">{failure.error}</span>}
        />
      ))}
    </div>
  );
}
