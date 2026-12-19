import { useCallback, useEffect, useState } from 'react';
import { queryRtdoseInstancesForStudy, type DicomWebRtdoseInstance } from '../../core/dicom/dicomWebClient';

export interface StudyRtdose {
  /** null while the first query runs. */
  instances: DicomWebRtdoseInstance[] | null;
  queryError: string | null;
  refresh: () => Promise<void>;
}

/** The RT Dose objects of a study, from series metadata only (SRS-059). */
export function useStudyRtdose(studyInstanceUID: string | null): StudyRtdose {
  const [instances, setInstances] = useState<DicomWebRtdoseInstance[] | null>(null);
  const [queryError, setQueryError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (studyInstanceUID === null) return;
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

  return { instances, queryError, refresh };
}
