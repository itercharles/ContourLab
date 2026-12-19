import { useCallback, useEffect, useState } from 'react';
import { queryRtplanInstancesForStudy, type DicomWebRtplanListing } from '../../core/dicom/dicomWebClient';

export interface StudyRtplans {
  /** null while the first query runs. */
  listing: DicomWebRtplanListing | null;
  queryError: string | null;
  refresh: () => Promise<void>;
}

/** The RT Plans of a study, read from series metadata only; shared by the plan rows and the dose rows (SRS-070, SRS-059). */
export function useStudyRtplans(studyInstanceUID: string | null): StudyRtplans {
  const [listing, setListing] = useState<DicomWebRtplanListing | null>(null);
  const [queryError, setQueryError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (studyInstanceUID === null) return;
    try {
      setListing(await queryRtplanInstancesForStudy(studyInstanceUID));
      setQueryError(null);
    } catch (error) {
      setListing({ plans: [], failures: [] });
      setQueryError(error instanceof Error ? error.message : 'Failed to query RT Plan.');
    }
  }, [studyInstanceUID]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { listing, queryError, refresh };
}
