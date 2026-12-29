import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import RepoPatientTree from './RepoPatientTree';
import type { RtstructComparisonState } from './RtstructCompareSummary';
import {
  queryDicomWebSeries,
  getOrthancUiUrl,
  loadSeriesFromDicomWeb,
  queryRtstructInstancesForStudy,
  retrieveDicomWebInstance,
  type DicomWebRtstructInstance,
  type DicomWebSeriesSummary,
} from '../../core/dicom/dicomWebClient';
import { useVolumeStore } from '../../core/store/volumeStore';
import { useStructureStore } from '../../core/store/structureStore';
import { useUIStore } from '../../core/store/uiStore';
import { addUserActivity } from '../../core/store/activityStore';
import { importRtstructArrayBuffer } from '../../core/structures/rtstructImport';
import { otherContentNotices } from '../../core/structures/rtstructOtherContent';
import { replaceStructureSetsForSeries } from '../../core/structures/structurePersistence';
import { applyDraft, resolveDraft, type DraftDecision } from '../../core/structures/draftFreshnessDecision';
import { deleteStructureDraftForSeries, loadStructureDraftForSeries } from '../../core/structures/structureDraftStore';
import {
  compareStructureSets,
  type StructureComparisonRow,
} from '../../core/structures/structureSetCompare';
import { withVolumes } from '../../core/structures/volumeRefresh';
import {
  buildRtstructHistoryGroups,
  compareRtstructVersions,
  findRtstructPredecessor,
  type RtstructHistoryGroup,
} from '../../core/dicom/rtstructHistory';
import { useRtstructHistoryStore } from '../../core/store/rtstructHistoryStore';
import { resolveScrollDeltaToSlice } from '../../core/structures/contourReview';
import { ViewportManager } from '../../core/rendering/ViewportManager';
import { VIEWPORT_IDS } from '../../core/rendering/MPRController';
import { logClientDebug } from '../../core/debug/clientDebugLog';

const WORKLIST_POLL_INTERVAL_MS = 60_000;
const SELECTED_PATIENT_IMAGE_SET_POLL_INTERVAL_MS = 30_000;
const RTSTRUCT_POLL_INTERVAL_MS = 15_000;

interface RepoStatus {
  tone: 'muted' | 'error';
  message: string;
}

interface StudyGroup {
  studyInstanceUID: string;
  studyDate: string;
  studyDescription: string;
  series: DicomWebSeriesSummary[];
}

interface PatientGroup {
  patientKey: string;
  patientName: string;
  patientId: string;
  studies: StudyGroup[];
}

type PatientBrowserFilter = 'all' | 'new' | 'in-progress' | 'awaiting-review' | 'approved';

const PATIENT_FILTERS: Array<{ id: PatientBrowserFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'new', label: 'New' },
  { id: 'in-progress', label: 'In progress' },
  { id: 'awaiting-review', label: 'Awaiting review' },
  { id: 'approved', label: 'Approved' },
];

const PATIENT_STATUS_LABEL: Record<PatientBrowserFilter, string> = {
  all: 'All',
  new: 'New',
  'in-progress': 'In progress',
  'awaiting-review': 'Awaiting review',
  approved: 'Approved',
};

const PATIENT_STATUS_COLOR: Record<PatientBrowserFilter, string> = {
  all: '#6b7280',
  new: '#3b82f6',
  'in-progress': '#f59e0b',
  'awaiting-review': '#8b5cf6',
  approved: '#22c55e',
};

interface RepoRefreshState {
  hasUpdates: boolean;
  isRefreshing: boolean;
}


interface AxialViewportLike {
  getCamera?: () => { focalPoint?: [number, number, number] };
  scroll?: (delta: number) => void;
  render?: () => void;
}

interface DicomRepoPanelProps {
  refreshRequestToken?: number;
  onRefreshStateChange?: (state: RepoRefreshState) => void;
}

function formatDicomDate(date: string): string {
  return date.length === 8 ? `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}` : 'unknown date';
}

function getRtstructSignature(instances: DicomWebRtstructInstance[]): string {
  return instances
    .map((instance) => `${instance.sopInstanceUID}:${instance.seriesDate}:${instance.seriesTime}`)
    .sort()
    .join('|');
}

function compareSeriesByRecency(a: DicomWebSeriesSummary, b: DicomWebSeriesSummary): number {
  const dateCompare = b.studyDate.localeCompare(a.studyDate);
  if (dateCompare !== 0) return dateCompare;

  return b.seriesInstanceUID.localeCompare(a.seriesInstanceUID);
}

function formatPatientName(name: string, patientId: string): string {
  if (!name) return patientId || 'Unknown patient';
  const [family, given] = name.split('^');
  const displayName = [given, family].filter(Boolean).join(' ').trim();
  return displayName || name.replaceAll('^', ' ').trim() || patientId || 'Unknown patient';
}

function getPatientInitials(patientName: string): string {
  const words = patientName.trim().split(/\s+/);
  return ((words[0]?.[0] ?? '') + (words[1]?.[0] ?? '')).toUpperCase() || '?';
}

function getPatientSite(patient: PatientGroup): string {
  return patient.studies[0]?.studyDescription || 'Planning';
}

function getPatientLastActivity(patient: PatientGroup): string {
  const latestStudyDate = patient.studies
    .map((study) => study.studyDate)
    .sort((a, b) => b.localeCompare(a))[0];
  return latestStudyDate ? formatDicomDate(latestStudyDate) : 'unknown';
}

function getLatestImageSeries(patient: PatientGroup): DicomWebSeriesSummary | null {
  return patient.studies
    .flatMap((study) => study.series)
    .sort(compareSeriesByRecency)[0] ?? null;
}

function getLatestRtstructForSeries(
  imageSeries: DicomWebSeriesSummary,
  studySeriesCount: number,
  rtstructs: DicomWebRtstructInstance[]
): DicomWebRtstructInstance | null {
  const matching = rtstructs.filter((instance) => (
    instance.referencedSeriesInstanceUIDs.length > 0
      ? instance.referencedSeriesInstanceUIDs.includes(imageSeries.seriesInstanceUID)
      : studySeriesCount === 1
  ));
  // By version history, not by time: two versions can carry the same second, or clocks that disagree (SRS-033 T6).
  return buildRtstructHistoryGroups(matching)[0]?.latest ?? null;
}

function groupSeriesByPatient(series: DicomWebSeriesSummary[]): PatientGroup[] {
  const patientMap = new Map<string, PatientGroup>();

  for (const entry of series) {
    const patientKey = entry.patientId || entry.patientName || 'unknown-patient';
    let patient = patientMap.get(patientKey);
    if (!patient) {
      patient = {
        patientKey,
        patientName: formatPatientName(entry.patientName, entry.patientId),
        patientId: entry.patientId,
        studies: [],
      };
      patientMap.set(patientKey, patient);
    }

    let study = patient.studies.find((item) => item.studyInstanceUID === entry.studyInstanceUID);
    if (!study) {
      study = {
        studyInstanceUID: entry.studyInstanceUID,
        studyDate: entry.studyDate,
        studyDescription: entry.studyDescription,
        series: [],
      };
      patient.studies.push(study);
    }

    study.series.push(entry);
  }

  return Array.from(patientMap.values())
    .map((patient) => ({
      ...patient,
      studies: patient.studies
        .map((study) => ({
          ...study,
          series: study.series.sort((a, b) => a.seriesDescription.localeCompare(b.seriesDescription)),
        }))
        .sort((a, b) => b.studyDate.localeCompare(a.studyDate)),
    }))
    .sort((a, b) => a.patientName.localeCompare(b.patientName));
}

function getSeriesSignature(series: DicomWebSeriesSummary[]): string {
  return series
    .map((entry) => [
      entry.studyInstanceUID,
      entry.seriesInstanceUID,
      entry.instanceCount,
      entry.seriesDescription,
    ].join('|'))
    .sort()
    .join('\n');
}

function RepoSectionHeader({ label, meta }: { label: string; meta?: string }) {
  return (
    <div className="flex items-center justify-between border-b border-[var(--color-border)] bg-[var(--color-header)] px-3 py-1.5">
      <span className="text-[11px] font-semibold uppercase tracking-widest text-[var(--color-text-sec)]">
        {label}
      </span>
      {meta ? (
        <span className="text-[11px] text-[var(--color-text-muted)]">{meta}</span>
      ) : null}
    </div>
  );
}

/** Shows the image set's own structure set and selects its first structure, unless it is shown already (SRS-073 T8). */
function selectOwnStructureSet(seriesUID: string): void {
  const structures = useStructureStore.getState();
  const own = structures.structureSets.filter((set) => set.referencedSeriesUID === seriesUID);
  if (own.length === 0 || own.some((set) => set.id === structures.activeStructureSetId)) return;
  structures.setActiveStructureSet(own[0].id);
  structures.setActiveStructure(own[0].structures[0]?.id ?? null);
}

function reportUnreadableDraft(error: unknown): void {
  const reason = error instanceof Error ? error.message : 'unknown error';
  addUserActivity({
    title: 'Local draft not read',
    message: `The local draft of this image set could not be read (${reason}). It has not been deleted.`,
    tone: 'warning',
  });
}

export default function DicomRepoPanel({ refreshRequestToken = 0, onRefreshStateChange }: DicomRepoPanelProps) {
  const lastRefreshRequestTokenRef = useRef(refreshRequestToken);
  const lastSeriesSignatureRef = useRef('');
  // The patient, image set or structure set last asked for; an image set that loads later than it is not shown.
  const openRequestRef = useRef(0);
  // The image set that request opens together with its structure set, until both are there.
  const openingRef = useRef<{ request: number; seriesUID: string } | null>(null);
  const addSeries = useVolumeStore((s) => s.addSeries);
  const loadedSeries = useVolumeStore((s) => s.loadedSeries);
  const activeSeriesUID = useVolumeStore((s) => s.activeSeriesUID);
  const setActiveSeries = useVolumeStore((s) => s.setActiveSeries);
  const setLoading = useVolumeStore((s) => s.setLoading);
  const setError = useVolumeStore((s) => s.setError);
  const structureSets = useStructureStore((s) => s.structureSets);
  const activeStructureSetId = useStructureStore((s) => s.activeStructureSetId);
  const replaceStructureSets = useStructureStore((s) => s.replaceStructureSets);
  const setActiveStructureSet = useStructureStore((s) => s.setActiveStructureSet);
  const setActiveStructure = useStructureStore((s) => s.setActiveStructure);
  const beginStructureLoad = useStructureStore((s) => s.beginStructureLoad);
  const endStructureLoad = useStructureStore((s) => s.endStructureLoad);
  const repositoryDirtySeriesUIDs = useStructureStore((s) => s.repositoryDirtySeriesUIDs);
  const setLeftSidebarOpen = useUIStore((s) => s.setLeftSidebarOpen);
  const setRtstructHistoryInstances = useRtstructHistoryStore((s) => s.setInstances);
  const setLoadRtstructVersion = useRtstructHistoryStore((s) => s.setLoadRtstructVersion);

  const [series, setSeries] = useState<DicomWebSeriesSummary[]>([]);
  const [rtstructByStudy, setRtstructByStudy] = useState<Record<string, DicomWebRtstructInstance[]>>({});
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasRepositoryUpdates, setHasRepositoryUpdates] = useState(false);
  const [loadingRtstructStudyUIDs, setLoadingRtstructStudyUIDs] = useState<string[]>([]);
  const [loadingSeriesUID, setLoadingSeriesUID] = useState<string | null>(null);
  const [importingRtstructSop, setImportingRtstructSop] = useState<string | null>(null);
  const [status, setStatus] = useState<RepoStatus | null>(null);
  const [patientQuery, setPatientQuery] = useState('');
  const [patientBrowserFilter, setPatientBrowserFilter] = useState<PatientBrowserFilter>('all');
  const [selectedPatientKey, setSelectedPatientKey] = useState<string | null>(null);
  const [isPatientSelectorOpen, setIsPatientSelectorOpen] = useState(false);
  const [expandedImageSetUIDs, setExpandedImageSetUIDs] = useState<string[]>([]);
  const [comparingRtstructSop, setComparingRtstructSop] = useState<string | null>(null);
  const [rtstructComparison, setRtstructComparison] = useState<RtstructComparisonState | null>(null);

  const activeLoadedSeries = activeSeriesUID
    ? loadedSeries.find((entry) => entry.seriesUID === activeSeriesUID)
    : undefined;
  const activePatientKey = activeLoadedSeries?.patient.mrn || activeLoadedSeries?.patient.id || null;
  const activeStructureSetById = structureSets.find(
    (structureSet) => structureSet.id === activeStructureSetId
  );
  const activeSeriesStructureSet = activeSeriesUID
    ? (
        activeStructureSetById?.referencedSeriesUID === activeSeriesUID
          ? activeStructureSetById
          : undefined
      )
    : undefined;
  // The rows of a comparison with the workspace select structures by id, which mean others in another set.
  const activeSetKey = activeSeriesStructureSet?.id ?? null;
  useEffect(() => {
    setRtstructComparison((current) => (current?.workspaceRows ? null : current));
  }, [activeSetKey]);
  useEffect(() => {
    setRtstructComparison(null);
  }, [activeSeriesUID]);
  const confirmUnsyncedWorkspaceChange = useCallback((target: string) => {
    if (!activeSeriesUID || !repositoryDirtySeriesUIDs.includes(activeSeriesUID)) return true;

    const activeLabel =
      activeSeriesStructureSet?.source?.label ||
      activeSeriesStructureSet?.label ||
      activeLoadedSeries?.series.seriesDescription ||
      activeSeriesUID;

    return window.confirm(
      `The active structure set has local changes that have not been pushed to the DICOM repository.\n\n` +
      `Active: ${activeLabel}\n` +
      `Continue to ${target}?`
    );
  }, [activeLoadedSeries, activeSeriesStructureSet, activeSeriesUID, repositoryDirtySeriesUIDs]);
  const patientGroups = useMemo(() => groupSeriesByPatient(series), [series]);
  const getPatientStatus = useCallback((patient: PatientGroup): PatientBrowserFilter => {
    if (patient.patientKey === activePatientKey) return 'in-progress';
    const rtstructCount = patient.studies.reduce(
      (count, study) => count + (rtstructByStudy[study.studyInstanceUID]?.length ?? 0),
      0
    );
    if (rtstructCount > 0) return 'awaiting-review';
    return 'new';
  }, [activePatientKey, rtstructByStudy]);
  const patientFilterCounts = useMemo(() => {
    const counts = {
      all: patientGroups.length,
      new: 0,
      'in-progress': 0,
      'awaiting-review': 0,
      approved: 0,
    } satisfies Record<PatientBrowserFilter, number>;
    for (const patient of patientGroups) {
      counts[getPatientStatus(patient)] += 1;
    }
    return counts;
  }, [getPatientStatus, patientGroups]);
  const filteredPatientGroups = useMemo(() => {
    const query = patientQuery.trim().toLowerCase();
    return patientGroups.filter((patient) =>
      (patientBrowserFilter === 'all' || getPatientStatus(patient) === patientBrowserFilter) &&
      (!query ||
      [
        patient.patientName,
        patient.patientId,
        getPatientSite(patient),
        ...patient.studies.map((study) => study.studyDescription),
        ...patient.studies.flatMap((study) => study.series.map((entry) => entry.seriesDescription)),
      ].some((value) => value.toLowerCase().includes(query)))
    );
  }, [getPatientStatus, patientBrowserFilter, patientGroups, patientQuery]);
  const selectedPatient = useMemo(() => {
    if (selectedPatientKey) {
      const selected = patientGroups.find((patient) => patient.patientKey === selectedPatientKey);
      if (selected) return selected;
    }

    if (!selectedPatientKey && activePatientKey) {
      const activePatient = patientGroups.find((patient) => patient.patientKey === activePatientKey);
      if (activePatient) return activePatient;
    }

    if (!selectedPatientKey && patientGroups.length === 1) {
      return patientGroups[0];
    }

    return null;
  }, [activePatientKey, patientGroups, selectedPatientKey]);
  const selectedPatientRef = useRef<PatientGroup | null>(null);
  // eslint-disable-next-line react-hooks/refs
  selectedPatientRef.current = selectedPatient;
  const shownPatients = filteredPatientGroups.slice(0, 12);
  const selectedPatientStudyUIDs = useMemo(
    () => selectedPatient?.studies.map((study) => study.studyInstanceUID) ?? [],
    [selectedPatient]
  );
  const selectedPatientRtstructs = useMemo(
    () => selectedPatient?.studies.flatMap((study) => rtstructByStudy[study.studyInstanceUID] ?? []) ?? [],
    [rtstructByStudy, selectedPatient]
  );
  useEffect(() => {
    if (selectedPatientKey && !patientGroups.some((patient) => patient.patientKey === selectedPatientKey)) {
      setSelectedPatientKey(null);
    }
  }, [patientGroups, selectedPatientKey]);

  useEffect(() => {
    if (!activeSeriesUID) return;

    setExpandedImageSetUIDs((current) =>
      current.includes(activeSeriesUID) ? current : [...current, activeSeriesUID]
    );
  }, [activeSeriesUID]);

  const queryRtstructForStudies = useCallback(async (studyUIDs: string[], options?: { force?: boolean }) => {
    const targetStudyUIDs = options?.force
      ? studyUIDs
      : studyUIDs.filter((studyUID) => !(studyUID in rtstructByStudy));
    if (targetStudyUIDs.length === 0) return;

    setLoadingRtstructStudyUIDs((current) => Array.from(new Set([...current, ...targetStudyUIDs])));

    await Promise.all(
      targetStudyUIDs.map(async (studyUID) => {
        try {
          const instances = await queryRtstructInstancesForStudy(studyUID);
          const previousInstances = rtstructByStudy[studyUID] ?? [];
          const previousSignature = getRtstructSignature(previousInstances);
          const nextSignature = getRtstructSignature(instances);
          const hasKnownRtstructs = previousInstances.length > 0;
          const hasRtstructUpdate =
            options?.force &&
            hasKnownRtstructs &&
            previousSignature !== nextSignature;
          setRtstructByStudy((current) => ({
            ...current,
            [studyUID]: [
              ...instances,
              ...(current[studyUID] ?? []).filter(
                (currentInstance) => !instances.some(
                  (instance) => instance.sopInstanceUID === currentInstance.sopInstanceUID
                )
              ),
            ].sort(compareRtstructVersions),
          }));
          if (hasRtstructUpdate) {
            addUserActivity({
              title: 'Structure set updated',
              message: `A new or updated RTSTRUCT is available for ${selectedPatient?.patientName ?? 'the current patient'}.`,
              detail: instances[0]?.seriesDescription || `Study ${studyUID}`,
              tone: 'info',
            });
          }
          logClientDebug('DicomRepoPanel', `query:rtstruct:auto study=${studyUID} count=${instances.length}`);
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Failed to query RTSTRUCT.';
          setRtstructByStudy((current) => ({
            ...current,
            [studyUID]: [],
          }));
          setStatus({ tone: 'error', message });
          logClientDebug('DicomRepoPanel', `query:rtstruct:auto:error ${message}`);
        } finally {
          setLoadingRtstructStudyUIDs((current) =>
            current.filter((studyUIDInFlight) => studyUIDInFlight !== studyUID)
          );
        }
      })
    );
  }, [rtstructByStudy, selectedPatient?.patientName]);

  useEffect(() => {
    if (selectedPatientStudyUIDs.length === 0) return;

    void queryRtstructForStudies(selectedPatientStudyUIDs);
  }, [queryRtstructForStudies, selectedPatientStudyUIDs]);

  useEffect(() => {
    if (selectedPatientStudyUIDs.length === 0) return;

    const intervalId = window.setInterval(() => {
      void queryRtstructForStudies(selectedPatientStudyUIDs, { force: true });
    }, RTSTRUCT_POLL_INTERVAL_MS);

    return () => window.clearInterval(intervalId);
  }, [queryRtstructForStudies, selectedPatientStudyUIDs]);

  const refreshRepository = useCallback(async (options?: { silent?: boolean }) => {
    if (!options?.silent) {
      setIsRefreshing(true);
      setStatus(null);
    }

    try {
      const next = await queryDicomWebSeries();
      const nextSignature = getSeriesSignature(next);
      const hasKnownSignature = lastSeriesSignatureRef.current.length > 0;
      const hasChanged = hasKnownSignature && lastSeriesSignatureRef.current !== nextSignature;
      setSeries(next);
      lastSeriesSignatureRef.current = nextSignature;
      if (!options?.silent) {
        setHasRepositoryUpdates(false);
        setRtstructByStudy({});
        setStatus({
          tone: 'muted',
          message: next.length > 0 ? `${next.length} planning CT image series available in repository.` : 'No planning CT image series available.',
        });
      } else if (hasChanged) {
        setHasRepositoryUpdates(true);
        const currentPatient = selectedPatientRef.current;
        if (currentPatient) {
          addUserActivity({
            title: 'Patient images updated',
            message: `New repository image data is available for ${currentPatient.patientName}.`,
            detail: getPatientSite(currentPatient),
            tone: 'info',
          });
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to query repository.';
      if (!options?.silent) {
        setStatus({ tone: 'error', message });
      }
    } finally {
      if (!options?.silent) {
        setIsRefreshing(false);
      }
    }
  }, []);

  const onOpenOrthancUi = useCallback(() => {
    const url = getOrthancUiUrl();
    window.open(url, '_blank', 'noopener,noreferrer');
    logClientDebug('DicomRepoPanel', `import:open-orthanc-ui url=${url}`);
  }, []);

  useEffect(() => {
    const onFocus = () => { void refreshRepository({ silent: true }); };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshRepository]);

  useEffect(() => {
    onRefreshStateChange?.({ hasUpdates: hasRepositoryUpdates, isRefreshing });
  }, [hasRepositoryUpdates, isRefreshing, onRefreshStateChange]);

  useEffect(() => {
    void refreshRepository();
  }, [refreshRepository]);

  useEffect(() => {
    const openPatientSelector = () => setIsPatientSelectorOpen(true);
    window.addEventListener('contourlab:open-patient-selector', openPatientSelector);
    return () => window.removeEventListener('contourlab:open-patient-selector', openPatientSelector);
  }, []);

  // A layout effect, because the browser opens from a window event: React would run a passive effect
  // only after paint, and Escape would do nothing while the browser is already visible.
  useLayoutEffect(() => {
    if (!isPatientSelectorOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsPatientSelectorOpen(false);
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isPatientSelectorOpen]);

  useEffect(() => {
    if (lastRefreshRequestTokenRef.current === refreshRequestToken) return;
    lastRefreshRequestTokenRef.current = refreshRequestToken;
    void refreshRepository();
  }, [refreshRepository, refreshRequestToken]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      void refreshRepository({ silent: true });
    }, WORKLIST_POLL_INTERVAL_MS);

    return () => window.clearInterval(intervalId);
  }, [refreshRepository]);

  useEffect(() => {
    if (!selectedPatient) return;

    const intervalId = window.setInterval(() => {
      void refreshRepository({ silent: true });
    }, SELECTED_PATIENT_IMAGE_SET_POLL_INTERVAL_MS);

    return () => window.clearInterval(intervalId);
  }, [refreshRepository, selectedPatient]);

  const onLoadSeries = useCallback(
    async (seriesUID: string, options?: { skipUnsyncedConfirm?: boolean; request?: number }) => {
      if (options?.request !== undefined && options.request !== openRequestRef.current) return false;
      // Already on its way with its structure set: starting again would lose that one. The second click of a
      // double click on a patient lands here.
      const opening = openingRef.current;
      if (options?.request === undefined && opening?.request === openRequestRef.current && opening.seriesUID === seriesUID) return false;
      if (
        !options?.skipUnsyncedConfirm &&
        activeSeriesUID !== seriesUID &&
        !confirmUnsyncedWorkspaceChange('load another image set')
      ) {
        setStatus({ tone: 'muted', message: 'Kept the current workspace active. Push changes before switching image sets.' });
        return false;
      }

      const request = options?.request ?? (openRequestRef.current += 1);
      const target = series.find((entry) => entry.seriesInstanceUID === seriesUID);
      if (target) {
        setSelectedPatientKey(target.patientId || target.patientName || 'unknown-patient');
      }

      // Read now: the image set may have been released since this was rendered.
      const existing = useVolumeStore.getState().loadedSeries.find((entry) => entry.seriesUID === seriesUID);

      if (existing) {
        setActiveSeries(seriesUID);
        selectOwnStructureSet(seriesUID);
        setExpandedImageSetUIDs((current) =>
          current.includes(seriesUID) ? current : [...current, seriesUID]
        );
        setStatus({
          tone: 'muted',
          message: 'Series already loaded. Activated existing viewport volume.',
        });
        setLeftSidebarOpen(false);
        return true;
      }

      if (!target) {
        return false;
      }

      setLoading(true);
      setError(null);
      setLoadingSeriesUID(seriesUID);
      setStatus({
        tone: 'muted',
        message: `Loading ${target.seriesDescription || target.seriesInstanceUID} from repository...`,
      });

      try {
        const loaded = await loadSeriesFromDicomWeb(target);
        if (request !== openRequestRef.current) return false;
        addSeries(loaded);
        selectOwnStructureSet(seriesUID);
        setExpandedImageSetUIDs((current) =>
          current.includes(seriesUID) ? current : [...current, seriesUID]
        );
        setStatus({
          tone: 'muted',
          message: `Loaded ${target.seriesDescription || target.seriesInstanceUID}.`,
        });
        setLeftSidebarOpen(false);
        return true;
      } catch (error) {
        if (request !== openRequestRef.current) return false;
        const message = error instanceof Error ? error.message : 'Failed to load series from repository.';
        setError(message);
        setStatus({ tone: 'error', message });
        return false;
      } finally {
        if (request === openRequestRef.current) {
          setLoading(false);
          setLoadingSeriesUID(null);
        }
      }
    },
    [
      activeSeriesUID,
      addSeries,
      confirmUnsyncedWorkspaceChange,
      series,
      setActiveSeries,
      setError,
      setLeftSidebarOpen,
      setLoading,
    ]
  );

  const onLoadRtstruct = useCallback(
    async (
      instance: DicomWebRtstructInstance,
      imageSeries: DicomWebSeriesSummary[],
      options?: { skipUnsyncedConfirm?: boolean; draftResolved?: boolean; request?: number }
    ) => {
      const activeSeriesInStudy = activeSeriesUID
        ? imageSeries.some((entry) => entry.seriesInstanceUID === activeSeriesUID)
        : false;
      const targetSeriesUID = activeSeriesInStudy
        ? activeSeriesUID
        : imageSeries[0]?.seriesInstanceUID;

      if (!targetSeriesUID) {
        setStatus({ tone: 'error', message: 'No planning CT image set is available for this RTSTRUCT.' });
        return;
      }

      if (!options?.skipUnsyncedConfirm && !confirmUnsyncedWorkspaceChange('load another RTSTRUCT')) {
        setStatus({ tone: 'muted', message: 'Kept the current structure set active. Push changes before loading another RTSTRUCT.' });
        return;
      }

      const request = options?.request ?? (openRequestRef.current += 1);
      if (request !== openRequestRef.current) return;
      const before = useStructureStore.getState();
      const revisionBefore = before.editRevisions[targetSeriesUID] ?? 0;
      const hadChanges = before.repositoryDirtySeriesUIDs.includes(targetSeriesUID);
      // The question above is about the image set shown; the target may be another one in the workspace.
      const askedAboutTarget = targetSeriesUID === activeSeriesUID;
      const inWorkspace = useVolumeStore.getState().loadedSeries.some((entry) => entry.seriesUID === targetSeriesUID);
      // The structure panel was still looking for the draft; this load interrupts it.
      const draftPending = before.structureLoads.some(
        (entry) => entry.seriesUID === targetSeriesUID && entry.kind === 'draft'
      );
      const label = instance.seriesDescription || 'RTSTRUCT';
      const load = beginStructureLoad(targetSeriesUID, 'repository');
      openingRef.current = { request, seriesUID: targetSeriesUID };

      try {
        setImportingRtstructSop(instance.sopInstanceUID);
        if ((!inWorkspace || draftPending) && !options?.draftResolved) {
          const draft = await loadStructureDraftForSeries(targetSeriesUID).catch((error: unknown) => {
            reportUnreadableDraft(error);
            return null;
          });
          if (
            draft && draft.structureSets.length > 0 &&
            !window.confirm(
              `This image set has a local draft from ${new Date(draft.exportedAt).toLocaleString()} with changes that have not been pushed to the DICOM repository.\n\n` +
              `Load "${label}" from the repository instead of the draft?`
            )
          ) {
            addUserActivity({
              title: 'Structure set not loaded',
              message: 'Load the image set to restore its local draft.',
              tone: 'info',
            });
            return;
          }
        }
        setStatus({ tone: 'muted', message: `Loading image set and structures from RTSTRUCT ${instance.sopInstanceUID}...` });
        const imageSetLoaded = await onLoadSeries(targetSeriesUID, {
          skipUnsyncedConfirm: true,
          request,
        });
        if (!imageSetLoaded) return;

        const buffer = await retrieveDicomWebInstance(instance);
        const sliceThickness = useVolumeStore
          .getState()
          .loadedSeries.find((entry) => entry.seriesUID === targetSeriesUID)
          ?.volume.spacing[2];
        const importedStructureSet = await importRtstructArrayBuffer(
          buffer,
          targetSeriesUID,
          sliceThickness
        );
        const sourcedStructureSet = {
          ...importedStructureSet,
          source: {
            type: 'rtstruct' as const,
            label: instance.seriesDescription || importedStructureSet.label || 'RTSTRUCT',
            sopClassUID: instance.sopClassUID,
            sopInstanceUID: instance.sopInstanceUID,
            studyInstanceUID: instance.studyInstanceUID,
            seriesInstanceUID: instance.seriesInstanceUID,
            predecessorSopClassUID: instance.predecessorSopClassUID,
            predecessorSopInstanceUID: instance.predecessorSopInstanceUID,
            approvalStatus: instance.approvalStatus,
            reviewerName: instance.reviewerName,
            reviewDate: instance.reviewDate,
            reviewTime: instance.reviewTime,
            importedAt: new Date().toISOString(),
          },
        };
        // The structures are locked during the load; this check does not rely on that lock.
        const changedSince = (useStructureStore.getState().editRevisions[targetSeriesUID] ?? 0) !== revisionBefore;
        if (
          (changedSince || (hadChanges && !askedAboutTarget)) &&
          !window.confirm(
            'The structures of this image set have changes that have not been pushed to the DICOM repository.\n\n' +
            `Replace them with "${label}" from the repository?`
          )
        ) {
          addUserActivity({ title: 'Local changes kept', message: `"${label}" was not loaded.`, tone: 'info' });
          return;
        }
        // Read the store now: `structureSets` is from before the download.
        replaceStructureSets(
          replaceStructureSetsForSeries(
            useStructureStore.getState().structureSets,
            [sourcedStructureSet],
            targetSeriesUID
          )
        );
        const store = useStructureStore.getState();
        if (useVolumeStore.getState().activeSeriesUID === targetSeriesUID) {
          store.setActiveStructureSet(sourcedStructureSet.id);
          store.setActiveStructure(sourcedStructureSet.structures[0]?.id ?? null);
        }
        store.markSeriesClean(targetSeriesUID);
        store.markSeriesRepositoryClean(targetSeriesUID);
        if (hadChanges || changedSince) {
          // The user agreed to give these changes up, so their draft must not come back later.
          void deleteStructureDraftForSeries(targetSeriesUID).catch((error: unknown) => {
            logClientDebug('DicomRepoPanel', `draft:delete:error ${error instanceof Error ? error.message : String(error)}`);
          });
        }
        for (const notice of otherContentNotices(sourcedStructureSet)) {
          addUserActivity({ ...notice, tone: 'warning' });
        }
        setStatus({
          tone: 'muted',
          message: `Loaded ${sourcedStructureSet.label} into the active image set.`,
        });
        logClientDebug(
          'DicomRepoPanel',
          `import:rtstruct mode=replace series=${targetSeriesUID} sop=${instance.sopInstanceUID} structures=${sourcedStructureSet.structures.length}`
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to load RTSTRUCT.';
        setStatus({ tone: 'error', message });
        // The selector is closed by now, so its status line alone would not be seen.
        addUserActivity({ title: 'Structure set not loaded', message, tone: 'error' });
        logClientDebug('DicomRepoPanel', `import:rtstruct:error ${message}`);
      } finally {
        endStructureLoad(load);
        if (openingRef.current?.request === request) openingRef.current = null;
        setImportingRtstructSop(null);
      }
    },
    [
      activeSeriesUID,
      beginStructureLoad,
      confirmUnsyncedWorkspaceChange,
      endStructureLoad,
      onLoadSeries,
      replaceStructureSets,
    ]
  );

  useEffect(() => {
    setRtstructHistoryInstances(selectedPatientRtstructs);
  }, [selectedPatientRtstructs, setRtstructHistoryInstances]);

  useEffect(() => {
    setLoadRtstructVersion((sopInstanceUID: string) => {
      const instance = Object.values(rtstructByStudy)
        .flat()
        .find((item) => item.sopInstanceUID === sopInstanceUID);
      if (!instance) return;

      const study = selectedPatient?.studies.find(
        (patientStudy) => patientStudy.studyInstanceUID === instance.studyInstanceUID
      ) ?? patientGroups
        .flatMap((patient) => patient.studies)
        .find((patientStudy) => patientStudy.studyInstanceUID === instance.studyInstanceUID);
      const imageSeries = study?.series.filter((entry) => (
        instance.referencedSeriesInstanceUIDs.length > 0
          ? instance.referencedSeriesInstanceUIDs.includes(entry.seriesInstanceUID)
          : true
      )) ?? [];

      void onLoadRtstruct(instance, imageSeries.length > 0 ? imageSeries : study?.series ?? []);
    });

    return () => setLoadRtstructVersion(null);
  }, [onLoadRtstruct, patientGroups, rtstructByStudy, selectedPatient, setLoadRtstructVersion]);

  const fetchRtstructsForPatient = useCallback(async (patient: PatientGroup) => {
    const studyUIDs = patient.studies.map((study) => study.studyInstanceUID);
    if (studyUIDs.length === 0) return [] as DicomWebRtstructInstance[];

    setLoadingRtstructStudyUIDs((current) => Array.from(new Set([...current, ...studyUIDs])));

    const results = await Promise.all(
      patient.studies.map(async (study) => {
        try {
          const instances = await queryRtstructInstancesForStudy(study.studyInstanceUID);
          setRtstructByStudy((current) => ({
            ...current,
            [study.studyInstanceUID]: [
              ...instances,
              ...(current[study.studyInstanceUID] ?? []).filter(
                (currentInstance) => !instances.some(
                  (instance) => instance.sopInstanceUID === currentInstance.sopInstanceUID
                )
              ),
            ].sort(compareRtstructVersions),
          }));
          return instances;
        } finally {
          setLoadingRtstructStudyUIDs((current) =>
            current.filter((studyUIDInFlight) => studyUIDInFlight !== study.studyInstanceUID)
          );
        }
      })
    );

    return results.flat();
  }, []);

  const openPatientWorkspace = useCallback(async (patient: PatientGroup) => {
    if (
      patient.patientKey !== activePatientKey &&
      !confirmUnsyncedWorkspaceChange('select another patient')
    ) {
      setStatus({
        tone: 'muted',
        message: 'Kept the current patient active. Push changes before switching patients.',
      });
      return;
    }

    const request = (openRequestRef.current += 1);
    const superseded = () => request !== openRequestRef.current;
    setSelectedPatientKey(patient.patientKey);
    setIsPatientSelectorOpen(false);

    const latestImageSeries = getLatestImageSeries(patient);
    if (!latestImageSeries) {
      setStatus({ tone: 'error', message: 'No planning CT image set is available for this patient.' });
      return;
    }

    const seriesUID = latestImageSeries.seriesInstanceUID;
    const inWorkspace = useVolumeStore.getState().loadedSeries.some((entry) => entry.seriesUID === seriesUID);
    if (inWorkspace && useStructureStore.getState().repositoryDirtySeriesUIDs.includes(seriesUID)) {
      await onLoadSeries(seriesUID, { skipUnsyncedConfirm: true, request });
      addUserActivity({
        title: 'Local changes kept',
        message: 'The structures of this image set have changes that are not pushed, so the repository version was not loaded over them.',
        tone: 'info',
      });
      return;
    }

    const load = beginStructureLoad(seriesUID, 'repository');
    openingRef.current = { request, seriesUID };
    try {
      setStatus({
        tone: 'muted',
        message: `Opening ${patient.patientName}: loading latest image set and RTSS...`,
      });
      const patientRtstructs = await fetchRtstructsForPatient(patient);
      if (superseded()) return;
      const latestImageStudy = patient.studies.find(
        (study) => study.studyInstanceUID === latestImageSeries.studyInstanceUID
      );
      const latestRtstruct = getLatestRtstructForSeries(
        latestImageSeries,
        latestImageStudy?.series.length ?? 0,
        patientRtstructs
      );

      const hasStructures = useStructureStore.getState().structureSets.some(
        (structureSet) => structureSet.referencedSeriesUID === seriesUID
      );
      const decision: DraftDecision = hasStructures
        ? { status: 'none' }
        : await resolveDraft(seriesUID, latestImageSeries.studyInstanceUID, superseded).catch((error: unknown) => {
            reportUnreadableDraft(error);
            return { status: 'none' as const };
          });
      if (superseded()) return;
      if (decision.status === 'restore') {
        if (!(await onLoadSeries(seriesUID, { skipUnsyncedConfirm: true, request }))) return;
        applyDraft(seriesUID, decision.draft);
        const message = `Restored the local draft from ${new Date(decision.draft.exportedAt).toLocaleString()}. Its changes have not been pushed.`;
        setStatus({ tone: 'muted', message });
        addUserActivity({ title: 'Local draft restored', message, tone: 'info' });
        return;
      }

      if (latestRtstruct) {
        await onLoadRtstruct(latestRtstruct, [latestImageSeries], { skipUnsyncedConfirm: true, draftResolved: true, request });
        return;
      }

      await onLoadSeries(seriesUID, { skipUnsyncedConfirm: true, request });
    } catch (error) {
      if (superseded()) return;
      const message = error instanceof Error ? error.message : 'Failed to open patient workspace.';
      setStatus({ tone: 'error', message });
      addUserActivity({ title: 'Patient not opened', message, tone: 'error' });
      logClientDebug('DicomRepoPanel', `open:patient:error ${message}`);
    } finally {
      endStructureLoad(load);
      if (openingRef.current?.request === request) openingRef.current = null;
    }
  }, [
    activePatientKey,
    beginStructureLoad,
    confirmUnsyncedWorkspaceChange,
    endStructureLoad,
    fetchRtstructsForPatient,
    onLoadRtstruct,
    onLoadSeries,
  ]);

  const onCompareRtstruct = useCallback(
    async (instance: DicomWebRtstructInstance, targetSeriesUID: string) => {
      if (!activeSeriesStructureSet || activeSeriesStructureSet.referencedSeriesUID !== targetSeriesUID) {
        setStatus({ tone: 'error', message: 'Load an active RTSTRUCT for this image set before comparing versions.' });
        return;
      }

      try {
        setComparingRtstructSop(instance.sopInstanceUID);
        const buffer = await retrieveDicomWebInstance(instance);
        const repositoryStructureSet = await importRtstructArrayBuffer(buffer, targetSeriesUID);
        const now = useStructureStore.getState();
        if (useVolumeStore.getState().activeSeriesUID !== targetSeriesUID || now.activeStructureSetId !== activeSeriesStructureSet.id) {
          setStatus({ tone: 'muted', message: 'Comparison dropped: another structure set was opened.' });
          return;
        }
        const summary = compareStructureSets(
          withVolumes(repositoryStructureSet, targetSeriesUID),
          withVolumes(activeSeriesStructureSet, targetSeriesUID)
        );
        setRtstructComparison({
          label: `${instance.seriesDescription || 'RTSTRUCT'} vs active workspace`,
          summary,
          workspaceRows: true,
        });
        setStatus({
          tone: 'muted',
          message: `Compared ${instance.seriesDescription || 'RTSTRUCT'} with active workspace structures.`,
        });
        logClientDebug(
          'DicomRepoPanel',
          `compare:rtstruct series=${targetSeriesUID} sop=${instance.sopInstanceUID} added=${summary.addedCount} removed=${summary.removedCount} changed=${summary.changedCount}`
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to compare RTSTRUCT.';
        setStatus({ tone: 'error', message });
        logClientDebug('DicomRepoPanel', `compare:rtstruct:error ${message}`);
      } finally {
        setComparingRtstructSop(null);
      }
    },
    [activeSeriesStructureSet]
  );

  const onComparePreviousRtstruct = useCallback(
    async (
      instance: DicomWebRtstructInstance,
      group: RtstructHistoryGroup,
      targetSeriesUID: string
    ) => {
      const description = instance.seriesDescription || 'RTSTRUCT';
      const lookup = findRtstructPredecessor(instance, group);
      if ('reason' in lookup) {
        setRtstructComparison(null);
        setStatus({
          tone: 'error',
          message: lookup.reason === 'none'
            ? `${description} has no previous version.`
            : 'The previous version is unavailable in the repository.',
        });
        return;
      }

      const shownSeriesUID = useVolumeStore.getState().activeSeriesUID;
      try {
        setComparingRtstructSop(instance.sopInstanceUID);
        const [previousBuffer, currentBuffer] = await Promise.all([
          retrieveDicomWebInstance(lookup.predecessor),
          retrieveDicomWebInstance(instance),
        ]);
        const previousStructureSet = await importRtstructArrayBuffer(previousBuffer, targetSeriesUID);
        const currentStructureSet = await importRtstructArrayBuffer(currentBuffer, targetSeriesUID);
        if (useVolumeStore.getState().activeSeriesUID !== shownSeriesUID) return;
        const summary = compareStructureSets(
          withVolumes(previousStructureSet, targetSeriesUID),
          withVolumes(currentStructureSet, targetSeriesUID)
        );
        setRtstructComparison({
          label: `${description} vs previous version`,
          summary,
          workspaceRows: false,
        });
        setStatus({ tone: 'muted', message: `Compared ${description} with its previous version.` });
        logClientDebug(
          'DicomRepoPanel',
          `compare:previous series=${targetSeriesUID} sop=${instance.sopInstanceUID} added=${summary.addedCount} removed=${summary.removedCount} changed=${summary.changedCount}`
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to compare with the previous version.';
        setRtstructComparison(null);
        setStatus({ tone: 'error', message });
        logClientDebug('DicomRepoPanel', `compare:previous:error ${message}`);
      } finally {
        setComparingRtstructSop(null);
      }
    },
    []
  );

  const onSelectComparisonRow = useCallback((row: StructureComparisonRow) => {
    if (!activeSeriesStructureSet || !row.currentStructureId) {
      setStatus({ tone: 'muted', message: `${row.name} is not present in the active workspace.` });
      return;
    }

    setActiveStructureSet(activeSeriesStructureSet.id);
    setActiveStructure(row.currentStructureId);

    const targetSlicePosition = row.targetSlicePosition;
    if (!Number.isFinite(targetSlicePosition) || !activeLoadedSeries) {
      setStatus({ tone: 'muted', message: `Opened ${row.name} in the active workspace.` });
      return;
    }
    const resolvedTargetSlicePosition = targetSlicePosition as number;

    const viewport = ViewportManager
      .getRenderingEngine()
      ?.getViewport(VIEWPORT_IDS.AXIAL) as AxialViewportLike | undefined;
    const frames = activeLoadedSeries.series.instances
      .map((instance, index) => ({
        index,
        sliceLocation: instance.sliceLocation,
      }))
      .filter((frame): frame is { index: number; sliceLocation: number } =>
        Number.isFinite(frame.sliceLocation)
      );

    const currentSlicePosition = viewport?.getCamera?.().focalPoint?.[2]
      ?? activeSeriesStructureSet.structures.find((structure) => structure.id === row.currentStructureId)?.contours[0]?.slicePosition
      ?? 0;
    const scrollDelta = resolveScrollDeltaToSlice(frames, currentSlicePosition, resolvedTargetSlicePosition);

    if (viewport?.scroll && scrollDelta !== null && scrollDelta !== 0) {
      viewport.scroll(scrollDelta);
    }
    viewport?.render?.();

    setStatus({
      tone: 'muted',
      message: `Opened ${row.name} at z=${resolvedTargetSlicePosition.toFixed(1)} mm for review.`,
    });
  }, [activeLoadedSeries, activeSeriesStructureSet, setActiveStructure, setActiveStructureSet]);

  const isRepositoryRtstructActive = useCallback(
    (
      instance: DicomWebRtstructInstance,
      imageSeriesUID: string
    ) => {
      if (!activeSeriesStructureSet || activeSeriesStructureSet.referencedSeriesUID !== imageSeriesUID) {
        return false;
      }

      const source = activeSeriesStructureSet.source;
      if (source?.type === 'rtstruct') {
        return source.sopInstanceUID === instance.sopInstanceUID;
      }

      return false;
    },
    [activeSeriesStructureSet]
  );

  return (
    <div className="relative flex h-full flex-col">
      {isPatientSelectorOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/65"
          onClick={(e) => { if (e.target === e.currentTarget) setIsPatientSelectorOpen(false); }}
        >
          <div className="flex h-full max-h-[720px] w-full max-w-[1100px] flex-col overflow-hidden rounded border border-[var(--color-border)] bg-[var(--color-surface-alt)]">
            {/* Modal header */}
            <div className="flex h-10 flex-none items-center gap-2 border-b border-[var(--color-border)] px-4">
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6b7280" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
              </svg>
              <span className="text-[13px] font-semibold text-[var(--color-text-bright)]">Patient browser</span>
              <span className="text-[12px] text-[var(--color-text-muted)]">·  Orthanc · local repository</span>
              <div className="ml-auto" />
              <button
                type="button"
                onClick={onOpenOrthancUi}
                title="Open Orthanc to import local DICOM files"
                className="flex h-6 items-center gap-1.5 rounded bg-[var(--color-elevated)] px-2 text-[12px] text-[var(--color-text-sec)] hover:bg-blue-900/40 hover:text-blue-200"
              >
                <span aria-hidden="true">+</span>
                Import DICOM
                <svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                  <polyline points="15 3 21 3 21 9" />
                  <line x1="10" y1="14" x2="21" y2="3" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => setIsPatientSelectorOpen(false)}
                aria-label="Close patient browser"
                className="flex h-6 w-6 items-center justify-center rounded text-[var(--color-text-muted)] hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-bright)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            {/* Search toolbar */}
            <div className="flex flex-none items-center gap-4 border-b border-[var(--color-border)] bg-[var(--color-surface-alt)] px-4 py-2">
              <div className="flex h-7 w-[360px] items-center gap-1.5 rounded border border-[var(--color-border-input)] bg-[var(--color-surface-alt)] px-2 focus-within:border-blue-500 focus-within:ring-1 focus-within:ring-blue-500">
                <svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#6b7280" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  type="search"
                  value={patientQuery}
                  onChange={(event) => setPatientQuery(event.target.value)}
                  placeholder="Search patient, MRN, study, series…"
                  className="min-w-0 flex-1 bg-transparent text-[12px] text-[var(--color-text)] placeholder:text-[var(--color-text-muted)] focus:outline-none"
                />
                {patientQuery && (
                  <button
                    type="button"
                    onClick={() => setPatientQuery('')}
                    aria-label="Clear search"
                    className="flex h-4 w-4 items-center justify-center rounded text-[var(--color-text-muted)] hover:text-[var(--color-text-bright)]"
                  >
                    <svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                      <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button>
                )}
              </div>
              <div className="flex min-w-0 flex-1 items-center gap-1" role="tablist" aria-label="Patient browser filters">
                {PATIENT_FILTERS.map((filter) => (
                  <button
                    key={filter.id}
                    type="button"
                    role="tab"
                    aria-selected={patientBrowserFilter === filter.id}
                    onClick={() => setPatientBrowserFilter(filter.id)}
                    className={`flex h-7 items-center gap-1.5 rounded border px-2 text-[12px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                      patientBrowserFilter === filter.id
                        ? 'border-blue-500/40 bg-blue-900/30 text-[var(--color-text-bright)]'
                        : 'border-transparent text-[var(--color-text-sec)] hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-bright)]'
                    }`}
                  >
                    {filter.label}
                    <span className="rounded bg-[var(--color-surface-alt)] px-1.5 font-mono text-[11px] text-[var(--color-text-muted)]">
                      {patientFilterCounts[filter.id]}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Column headers */}
            <div className="grid flex-none grid-cols-[2fr_1fr_1.2fr_1.8fr_1fr_0.7fr_0.9fr] gap-3 border-b border-[var(--color-border)] bg-[var(--color-surface-alt)] px-4 py-1.5">
              {['Patient', 'MRN', 'Treatment site', 'Studies', 'Status', 'Assignee', 'Last activity'].map((col) => (
                <span key={col} className="text-[11px] font-semibold uppercase tracking-widest text-[var(--color-text-muted)]">{col}</span>
              ))}
            </div>

            {/* Patient rows */}
            <div className="min-h-0 flex-1 overflow-y-auto">
              {shownPatients.length === 0 ? (
                <p className="px-4 py-4 text-[12px] text-[var(--color-text-muted)]">No matching patients.</p>
              ) : (
                shownPatients.map((patient) => {
                  const isActivePatient = activePatientKey === patient.patientKey;
                  const initials = getPatientInitials(patient.patientName);
                  const patientStatus = getPatientStatus(patient);
                  const statusColor = PATIENT_STATUS_COLOR[patientStatus];

                  return (
                    <button
                      key={patient.patientKey}
                      type="button"
                      onClick={() => void openPatientWorkspace(patient)}
                      className={`grid w-full grid-cols-[2fr_1fr_1.2fr_1.8fr_1fr_0.7fr_0.9fr] items-center gap-3 border-b px-4 py-2 text-left last:border-b-0 hover:bg-[var(--color-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 ${
                        isActivePatient
                          ? 'border-[var(--color-border)] border-l-2 border-l-blue-500 bg-blue-900/10'
                          : 'border-[var(--color-border)] border-l-2 border-l-transparent'
                      }`}
                    >
                      {/* Patient name + avatar */}
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div
                          className="grid h-7 w-7 flex-none place-items-center rounded-full text-[11px] font-bold text-white"
                          style={{ background: isActivePatient ? '#3b82f6' : '#374151' }}
                        >
                          {initials}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[13px] font-semibold text-[var(--color-text-bright)]">{patient.patientName}</span>
                            {isActivePatient && (
                              <span className="rounded bg-blue-900/60 px-1 py-0.5 text-[10px] font-semibold tracking-widest text-blue-300">open</span>
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--color-text-muted)]">MRN {patient.patientId || 'unknown'}</div>
                        </div>
                      </div>

                      {/* MRN */}
                      <span className="truncate font-mono text-[12px] text-[var(--color-text-muted)]">{patient.patientId || '—'}</span>

                      <span className="truncate text-[12px] text-[var(--color-text-sec)]" title={getPatientSite(patient)}>
                        {getPatientSite(patient)}
                      </span>

                      {/* Studies */}
                      <div className="flex flex-wrap gap-1">
                        {patient.studies.map((study) => {
                          const modalities = [...new Set(study.series.map((s) => s.modality))];
                          return modalities.map((mod) => (
                            <span
                              key={`${study.studyInstanceUID}-${mod}`}
                              className="rounded bg-[var(--color-elevated)] px-1.5 py-0.5 text-[11px] text-[var(--color-text-sec)]"
                            >
                              {mod} {formatDicomDate(study.studyDate)}
                            </span>
                          ));
                        })}
                      </div>

                      <span className="inline-flex min-w-0 items-center gap-1.5 truncate text-[12px] text-[var(--color-text-sec)]">
                        <span className="h-1.5 w-1.5 flex-none rounded-full" style={{ background: statusColor }} />
                        {PATIENT_STATUS_LABEL[patientStatus]}
                      </span>
                      <span className="grid h-5 w-5 place-items-center rounded-full text-[10px] font-semibold text-white" style={{ background: statusColor }}>
                        {isActivePatient ? 'ME' : '—'}
                      </span>
                      <span className="truncate text-[12px] text-[var(--color-text-muted)]">{getPatientLastActivity(patient)}</span>
                    </button>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <div className="flex h-7 flex-none items-center justify-between border-t border-[var(--color-border)] px-4">
              <span className="text-[11px] text-[var(--color-text-muted)]">
                {filteredPatientGroups.length > shownPatients.length
                  ? `${shownPatients.length} of ${filteredPatientGroups.length} patients shown — narrow search to see more`
                  : `${filteredPatientGroups.length} patient${filteredPatientGroups.length !== 1 ? 's' : ''}`}
              </span>
              <span className="text-[11px] text-[var(--color-text-muted)]">↵ open · esc close</span>
            </div>
          </div>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {status && status.tone === 'error' && (
          <p className="border-b border-[var(--color-border)] px-3 py-1 text-[12px] text-red-400">
            {status.message}
          </p>
        )}
        {patientGroups.length === 0 ? (
          <p className="px-3 py-2 text-[12px] text-[var(--color-text-muted)]">No planning CT image series available.</p>
        ) : !selectedPatient ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="border-b border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-3">
              <p className="text-[12px] text-[var(--color-text-sec)]">Select a patient to begin.</p>
              <button
                type="button"
                onClick={() => setIsPatientSelectorOpen(true)}
                className="mt-3 h-7 rounded bg-blue-700 px-2 text-[12px] font-semibold text-white hover:bg-blue-600 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
              >
                Select Patient
              </button>
            </div>
            <RepoSectionHeader label="Image Sets" meta="choose patient first" />
            <p className="border-b border-[var(--color-border)] px-3 py-2 text-[12px] text-[var(--color-text-muted)]">
              Image sets appear after patient selection.
            </p>
            <p className="px-3 py-2 text-[12px] text-[var(--color-text-muted)]">
              Structure sets appear under an active or expanded image set.
            </p>
          </div>
        ) : (
          <RepoPatientTree
            studies={selectedPatient.studies}
            rtstructByStudy={rtstructByStudy}
            loadingRtstructStudyUIDs={loadingRtstructStudyUIDs}
            activeSeriesUID={activeSeriesUID}
            loadingSeriesUID={loadingSeriesUID}
            importingRtstructSop={importingRtstructSop}
            comparingRtstructSop={comparingRtstructSop}
            comparison={rtstructComparison}
            expandedImageSetUIDs={expandedImageSetUIDs}
            onToggleImageSet={(seriesUID, expand) =>
              setExpandedImageSetUIDs((current) => (expand ? [...new Set([...current, seriesUID])] : current.filter((uid) => uid !== seriesUID)))
            }
            isRtstructActive={isRepositoryRtstructActive}
            onLoadSeries={(seriesUID) => void onLoadSeries(seriesUID)}
            onLoadRtstruct={(instance, imageSeries) => void onLoadRtstruct(instance, imageSeries)}
            onCompare={(instance, seriesUID) => void onCompareRtstruct(instance, seriesUID)}
            onComparePrevious={(instance, group, seriesUID) => void onComparePreviousRtstruct(instance, group, seriesUID)}
            onClearComparison={() => setRtstructComparison(null)}
            onSelectComparisonRow={onSelectComparisonRow}
          />
        )}
      </div>
    </div>
  );
}
