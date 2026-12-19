import { useCallback, useEffect, useState } from 'react';
import { queryRtdoseInstancesForStudy, type DicomWebRtdoseInstance } from '../../core/dicom/dicomWebClient';
import { DicomMetadataStore } from '../../core/dicom/DicomMetadataStore';
import { formatStudyDate } from '../../core/dicom/dicomDate';
import { loadRtdose, loadSecondRtdose } from '../../core/dose/doseReview';
import { useDoseStore } from '../../core/store/doseStore';
import RepoObjectRow from '../dicom/RepoObjectRow';
import type { StudyRtplans } from '../dicom/useStudyRtplans';

interface RtdoseListProps {
  studyInstanceUID: string;
  seriesInstanceUID: string;
  rtplans: StudyRtplans;
}

/** RT Dose objects of the active image set's study, under that image set in the repository panel, each naming its plan (SRS-059). */
export default function RtdoseList({ studyInstanceUID, seriesInstanceUID, rtplans }: RtdoseListProps) {
  const [instances, setInstances] = useState<DicomWebRtdoseInstance[] | null>(null);
  const [queryError, setQueryError] = useState<string | null>(null);
  // The loaded dose is the first dose, not whichever dose is drawn (SWDD-027).
  const loadedSop = useDoseStore((s) => s.first?.sopInstanceUID ?? null);
  const secondSop = useDoseStore((s) => s.second?.sopInstanceUID ?? null);
  const loading = useDoseStore((s) => s.loading);
  const secondLoading = useDoseStore((s) => s.secondLoading);
  const imageFrame = DicomMetadataStore.getFirstImageMetadataForSeries(seriesInstanceUID)?.frameOfReferenceUID ?? '';

  const refresh = useCallback(async () => {
    try {
      setInstances(await queryRtdoseInstancesForStudy(studyInstanceUID));
      setQueryError(null);
    } catch (error) {
      setInstances([]);
      setQueryError(error instanceof Error ? error.message : 'Failed to query RT Dose.');
    }
  }, [studyInstanceUID]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const planLabelBySop = new Map((rtplans.listing?.plans ?? []).map((plan) => [plan.sopInstanceUID, plan.label || plan.sopInstanceUID]));

  return (
    <div data-testid="rtdose-list">
      {instances === null ? <p className="px-3 py-2 text-[11px] text-blue-400">Loading RT Dose...</p> : null}
      {queryError ? <p className="px-3 py-2 text-[11px] text-red-400">{queryError}</p> : null}
      {instances !== null && instances.length === 0 && !queryError ? (
        <p className="px-3 py-2 text-[11px] text-[var(--color-text-muted)]">No RT Dose for this study.</p>
      ) : null}
      {(instances ?? []).map((instance) => {
        const otherFrame = !!imageFrame && !!instance.frameOfReferenceUID && instance.frameOfReferenceUID !== imageFrame;
        const isLoaded = loadedSop === instance.sopInstanceUID;
        const label = instance.description || instance.sopInstanceUID;
        const planLabel = instance.referencedPlanSopInstanceUID
          ? planLabelBySop.get(instance.referencedPlanSopInstanceUID)
          : undefined;
        return (
          <RepoObjectRow
            key={instance.sopInstanceUID}
            testId="rtdose-entry"
            badge="DOSE"
            name={label}
            active={isLoaded}
            meta={
              <>
                <span>{formatStudyDate(instance.date) ?? 'no date'}</span>
                <span>{instance.doseType || 'dose type not given'}</span>
                <span>{instance.summationType || 'summation not given'}</span>
                {planLabel ? <span>Plan: {planLabel}</span> : null}
                {otherFrame ? <span className="text-yellow-400">other frame of reference</span> : null}
              </>
            }
            trailing={
              isLoaded ? (
                <span className="rounded bg-blue-900 px-1.5 py-0.5 text-[10px] font-semibold tracking-widest text-blue-200">LOADED</span>
              ) : (
                <>
                  {loadedSop !== null && secondSop === instance.sopInstanceUID ? (
                    <span className="rounded bg-blue-900 px-1.5 py-0.5 text-[10px] font-semibold tracking-widest text-blue-200">SECOND</span>
                  ) : loadedSop !== null ? (
                    <button
                      type="button"
                      aria-label={`Use dose ${label} as second dose`}
                      disabled={loading || secondLoading}
                      onClick={() => void loadSecondRtdose(instance)}
                      className="rounded border border-[var(--color-border)] px-2 py-0.5 text-[11px] text-[var(--color-text-sec)] hover:bg-[var(--color-hover)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    >
                      Use as second dose
                    </button>
                  ) : null}
                  <button
                    type="button"
                    aria-label={`Load dose ${label}`}
                    disabled={loading}
                    onClick={() => void loadRtdose(instance)}
                    className="rounded border border-[var(--color-border)] px-2 py-0.5 text-[11px] text-[var(--color-text-sec)] hover:bg-[var(--color-hover)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  >
                    Load
                  </button>
                </>
              )
            }
          />
        );
      })}
    </div>
  );
}
