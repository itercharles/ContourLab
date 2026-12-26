import { loadRtdose } from '../../core/dose/doseReview';
import { useDoseStore } from '../../core/store/doseStore';
import { useVolumeStore } from '../../core/store/volumeStore';
import { doseName } from '../dicom/doseName';
import { useStudyRtdose } from '../dicom/useStudyRtdose';

const BUTTON = 'max-w-full truncate border border-[var(--color-border)] px-2 py-0.5 text-[var(--color-text)] hover:bg-[var(--color-hover)] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500';

/** The DVH view without a dose: says that it needs one and loads one of the study's (SRS-062). */
export default function DvhPlotNoDose() {
  const studyUID = useVolumeStore((s) => s.loadedSeries.find((series) => series.seriesUID === s.activeSeriesUID)?.study.studyInstanceUID ?? null);
  const loading = useDoseStore((s) => s.loading);
  const loadError = useDoseStore((s) => s.loadError);
  const { instances, queryError, refresh } = useStudyRtdose(studyUID);

  const message = () => {
    if (studyUID === null) return 'Load an image set and a dose to see the DVH.';
    if (loading) return 'Loading dose…';
    if (queryError) return queryError;
    if (instances === null) return 'Looking for doses of this study…';
    return instances.length === 0 ? 'This study has no RT Dose, so there is no DVH.' : 'The DVH needs a dose. Doses of this study:';
  };

  return (
    <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 overflow-y-auto bg-[var(--color-surface)] px-4 text-center text-xs text-[var(--color-text-sec)]" data-testid="dvh-no-dose">
      <p>{message()}</p>
      {loadError ? <p role="alert" className="text-red-400">{loadError}</p> : null}
      {queryError ? <button type="button" onClick={() => void refresh()} className={BUTTON}>Retry</button> : null}
      {instances?.map((instance) => (
        <button key={instance.sopInstanceUID} type="button" disabled={loading} onClick={() => void loadRtdose(instance)} className={BUTTON}>
          Load dose {doseName(instance)}
        </button>
      ))}
    </div>
  );
}
