import { useCallback, useEffect, useRef, useState } from 'react';
import { queryRtplanInstancesForStudy, type DicomWebRtplanListing } from '../../core/dicom/dicomWebClient';

export interface StudyRtplans {
  /** null while the first query runs. */
  listing: DicomWebRtplanListing | null;
  queryError: string | null;
  refresh: () => Promise<void>;
}

/** The RT Plans of a study, read from series metadata only; shared by the plan rows and the dose rows (SRS-070, SRS-059). */
export function useStudyRtplans(studyInstanceUID: string | null): StudyRtplans {
  const [answer, setAnswer] = useState<{ study: string; listing: DicomWebRtplanListing; queryError: string | null } | null>(null);
  const shownStudy = useRef(studyInstanceUID);

  const refresh = useCallback(async () => {
    if (studyInstanceUID === null) return;
    let next;
    try {
      next = { study: studyInstanceUID, listing: await queryRtplanInstancesForStudy(studyInstanceUID), queryError: null };
    } catch (error) {
      next = { study: studyInstanceUID, listing: { plans: [], failures: [] }, queryError: error instanceof Error ? error.message : 'Failed to query RT Plan.' };
    }
    // Another study may be shown by now; its answer must stay.
    if (shownStudy.current === studyInstanceUID) setAnswer(next);
  }, [studyInstanceUID]);

  useEffect(() => {
    shownStudy.current = studyInstanceUID;
    void refresh();
  }, [refresh, studyInstanceUID]);

  const own = answer?.study === studyInstanceUID ? answer : null;
  return { listing: own?.listing ?? null, queryError: own?.queryError ?? null, refresh };
}
