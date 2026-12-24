import { useCallback, useEffect, useRef, useState } from 'react';
import { queryRtdoseInstancesForStudy, type DicomWebRtdoseInstance } from '../../core/dicom/dicomWebClient';

export interface StudyRtdose {
  /** null while the first query runs. */
  instances: DicomWebRtdoseInstance[] | null;
  queryError: string | null;
  refresh: () => Promise<void>;
}

/** The RT Dose objects of a study, from series metadata only (SRS-059). */
export function useStudyRtdose(studyInstanceUID: string | null): StudyRtdose {
  const [answer, setAnswer] = useState<{ study: string; instances: DicomWebRtdoseInstance[]; queryError: string | null } | null>(null);
  const shownStudy = useRef(studyInstanceUID);

  const refresh = useCallback(async () => {
    if (studyInstanceUID === null) return;
    let next;
    try {
      next = { study: studyInstanceUID, instances: await queryRtdoseInstancesForStudy(studyInstanceUID), queryError: null };
    } catch (error) {
      next = { study: studyInstanceUID, instances: [], queryError: error instanceof Error ? error.message : 'Failed to query RT Dose.' };
    }
    // Another study may be shown by now; its answer must stay.
    if (shownStudy.current === studyInstanceUID) setAnswer(next);
  }, [studyInstanceUID]);

  useEffect(() => {
    shownStudy.current = studyInstanceUID;
    void refresh();
  }, [refresh, studyInstanceUID]);

  const own = answer?.study === studyInstanceUID ? answer : null;
  return { instances: own?.instances ?? null, queryError: own?.queryError ?? null, refresh };
}
