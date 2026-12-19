import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { DicomMetadataStore } from '../../core/dicom/DicomMetadataStore';
import { formatStudyDate } from '../../core/dicom/dicomDate';
import type { DicomWebRtdoseInstance, DicomWebRtstructInstance, DicomWebSeriesSummary } from '../../core/dicom/dicomWebClient';
import { buildRtstructHistoryGroups, type RtstructHistoryGroup } from '../../core/dicom/rtstructHistory';
import { loadPlan, loadRtdose, loadSecondRtdose, unloadPlan } from '../../core/dose/doseReview';
import { useDoseStore } from '../../core/store/doseStore';
import type { StructureComparisonRow } from '../../core/structures/structureSetCompare';
import RepoRow, { type RowMark } from './RepoObjectRow';
import RepoInspector, { type InspectorModel } from './RepoInspector';
import RtstructCompareSummary, { type RtstructComparisonState } from './RtstructCompareSummary';
import { doseName } from './doseName';
import { useStudyRtdose } from './useStudyRtdose';
import { useStudyRtplans } from './useStudyRtplans';

export interface TreeStudy {
  studyInstanceUID: string;
  studyDate: string;
  studyDescription: string;
  series: DicomWebSeriesSummary[];
}

interface RepoPatientTreeProps {
  studies: TreeStudy[];
  rtstructByStudy: Record<string, DicomWebRtstructInstance[]>;
  loadingRtstructStudyUIDs: string[];
  activeSeriesUID: string | null;
  loadingSeriesUID: string | null;
  importingRtstructSop: string | null;
  comparingRtstructSop: string | null;
  comparison: RtstructComparisonState | null;
  expandedImageSetUIDs: string[];
  onToggleImageSet: (seriesUID: string, expand: boolean) => void;
  isRtstructActive: (instance: DicomWebRtstructInstance, seriesUID: string) => boolean;
  onLoadSeries: (seriesUID: string) => void;
  onLoadRtstruct: (instance: DicomWebRtstructInstance, series: DicomWebSeriesSummary[]) => void;
  onCompare: (instance: DicomWebRtstructInstance, seriesUID: string) => void;
  onComparePrevious: (instance: DicomWebRtstructInstance, group: RtstructHistoryGroup, seriesUID: string) => void;
  onClearComparison: () => void;
  onSelectComparisonRow: (row: StructureComparisonRow) => void;
}

interface Entry {
  id: string;
  label: string;
  element: ReactNode;
  model: InspectorModel;
  activate: () => void;
  second?: () => void;
}

function formatSopTail(sop: string): string {
  return `…${sop.split('.').at(-1) || sop.slice(-8)}`;
}

function formatDateTime(date: string, time: string): string {
  const d = formatStudyDate(date) ?? 'unknown date';
  return time.length >= 4 ? `${d} ${time.slice(0, 2)}:${time.slice(2, 4)}` : d;
}

function approvalWord(status: string): string {
  if (!status) return 'Approval not given';
  return status.charAt(0) + status.slice(1).toLowerCase();
}

/** The patient's studies as one quiet tree with a selection inspector (SRS-033, SRS-047, SRS-059, SRS-070, SRS-071). */
export default function RepoPatientTree(props: RepoPatientTreeProps) {
  const { studies, activeSeriesUID } = props;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [collapsedStudies, setCollapsedStudies] = useState<string[]>([]);
  const [pendingPlanSop, setPendingPlanSop] = useState<string | null>(null);
  const treeRef = useRef<HTMLDivElement>(null);
  const focusRequest = useRef<string | null>(null);
  const typeahead = useRef({ text: '', at: 0 });

  const activeStudy = studies.find((study) => study.series.some((entry) => entry.seriesInstanceUID === activeSeriesUID)) ?? null;
  const rtplans = useStudyRtplans(activeStudy?.studyInstanceUID ?? null);
  const rtdoses = useStudyRtdose(activeStudy?.studyInstanceUID ?? null);

  const firstSop = useDoseStore((s) => s.first?.sopInstanceUID ?? null);
  const secondSop = useDoseStore((s) => s.second?.sopInstanceUID ?? null);
  const doseLoading = useDoseStore((s) => s.loading);
  const secondLoading = useDoseStore((s) => s.secondLoading);
  const plan = useDoseStore((s) => s.plan);
  const planAlone = useDoseStore((s) => s.planAlone);

  const shownPlanSop = plan?.status === 'loaded' ? plan.plan.sopInstanceUID : null;
  const imageFrame = activeSeriesUID ? DicomMetadataStore.getFirstImageMetadataForSeries(activeSeriesUID)?.frameOfReferenceUID ?? '' : '';

  const entries: Entry[] = [];
  const select = (id: string) => setSelectedId(id);

  const rowsForStudy = (study: TreeStudy): ReactNode[] => {
    const nodes: ReactNode[] = [];
    const push = (entry: Entry) => {
      entries.push(entry);
      nodes.push(<div key={entry.id}>{entry.element}</div>);
    };
    const studyRtstructs = [...(props.rtstructByStudy[study.studyInstanceUID] ?? [])];
    for (const image of study.series) {
      const isActive = activeSeriesUID === image.seriesInstanceUID;
      const expanded = isActive || props.expandedImageSetUIDs.includes(image.seriesInstanceUID);
      const rtstructs = studyRtstructs.filter((instance) =>
        instance.referencedSeriesInstanceUIDs.length > 0
          ? instance.referencedSeriesInstanceUIDs.includes(image.seriesInstanceUID)
          : study.series.length === 1,
      );
      const groups = buildRtstructHistoryGroups(rtstructs);
      const loadingRtss = props.loadingRtstructStudyUIDs.includes(study.studyInstanceUID);
      const ctName = image.seriesDescription || image.seriesInstanceUID;
      const ctId = `ct:${image.seriesInstanceUID}`;
      const ctLoading = props.loadingSeriesUID === image.seriesInstanceUID;
      const loadCt = () => props.onLoadSeries(image.seriesInstanceUID);
      push({
        id: ctId,
        label: ctName,
        activate: loadCt,
        model: {
          tag: 'CT',
          title: ctName,
          fields: [
            { label: 'Slices', value: String(image.instanceCount) },
            { label: 'Structure sets', value: loadingRtss ? 'loading' : String(groups.length) },
            { label: 'In workspace', value: isActive ? 'Yes' : 'No' },
            { label: 'Series', value: formatSopTail(image.seriesInstanceUID) },
          ],
          actions: isActive ? [] : [{ label: 'Load image set', primary: true, disabled: ctLoading, onClick: loadCt }],
        },
        element: (
          <RepoRow
            rowId={ctId}
            testId="image-set-entry"
            tag="CT"
            level={0}
            name={ctName}
            ariaLabel={`Image set ${ctName}, ${image.instanceCount} slices${isActive ? ', in workspace' : ''}`}
            expanded={expanded}
            loaded={isActive}
            mark={ctLoading ? 'busy' : isActive ? 'loaded' : 'none'}
            fact={ctLoading ? 'Loading…' : `${image.instanceCount} slices${expanded ? '' : ` · ${groups.length} RTSS`}`}
            factTone={ctLoading ? 'busy' : 'muted'}
            selected={selectedId === ctId}
            tabbable={selectedId === ctId || (selectedId === null && entries.length === 0)}
            action={isActive ? undefined : { label: 'Load', ariaLabel: `Load image set ${ctName}`, disabled: ctLoading, onClick: loadCt }}
            onSelect={() => select(ctId)}
            onActivate={loadCt}
          />
        ),
      });
      if (!expanded) continue;

      if (loadingRtss) {
        nodes.push(<p key={`${ctId}-loading-rtss`} className="px-3 text-[11px] text-blue-400">Loading RTSTRUCT objects...</p>);
      }
      for (const group of groups) {
        const instance = group.latest;
        const active = group.versions.some((version) => props.isRtstructActive(version, image.seriesInstanceUID));
        const importing = props.importingRtstructSop !== null && group.versions.some((v) => v.sopInstanceUID === props.importingRtstructSop);
        const name = instance.seriesDescription || 'RTSTRUCT';
        const id = `rtss:${group.id}`;
        const load = () => {
          if (!props.importingRtstructSop) props.onLoadRtstruct(instance, [image]);
        };
        const versionCount = group.versions.length;
        const mark: RowMark = importing ? 'busy' : active ? 'loaded' : group.hasMissingPredecessor ? 'warn' : 'none';
        const fact = importing ? 'Loading…' : group.hasMissingPredecessor ? `v${versionCount} · predecessor missing` : `${versionCount} version${versionCount === 1 ? '' : 's'}`;
        const compared = props.comparison !== null;
        push({
          id,
          label: name,
          activate: load,
          model: {
            tag: 'RTSS',
            title: name,
            fields: [
              { label: 'Latest', value: formatDateTime(instance.structureSetDate || instance.seriesDate, instance.structureSetTime || instance.seriesTime) },
              ...(typeof instance.roiCount === 'number' ? [{ label: 'ROIs', value: String(instance.roiCount) }] : []),
              ...(group.hasMissingPredecessor ? [{ label: 'History', value: 'A previous version is not in the repository', tone: 'warn' as const }] : []),
              { label: 'SOP instance', value: formatSopTail(instance.sopInstanceUID) },
            ],
            body: (
              <div className="space-y-1">
                <ul className="space-y-0.5" aria-label="Versions">
                  {group.versions.map((version, index) => {
                    const inWorkspace = props.isRtstructActive(version, image.seriesInstanceUID);
                    return (
                      <li key={version.sopInstanceUID} className={`flex items-center gap-2 ${inWorkspace ? 'text-[var(--color-text)]' : 'text-[var(--color-text-muted)]'}`}>
                        <span aria-hidden="true" className={inWorkspace ? 'text-blue-500' : ''}>{inWorkspace ? '●' : '○'}</span>
                        <span className="w-6">v{versionCount - index}</span>
                        <span className="font-mono">{formatDateTime(version.structureSetDate || version.seriesDate, version.structureSetTime || version.seriesTime)}</span>
                        <span className="flex-1 truncate">{typeof version.roiCount === 'number' ? `${version.roiCount} ROI` : ''}{inWorkspace ? ' · in workspace' : ''}</span>
                        {inWorkspace ? null : (
                          <button
                            type="button"
                            aria-label={`Load version v${versionCount - index} of ${name}`}
                            disabled={!!props.importingRtstructSop}
                            onClick={() => props.onLoadRtstruct(version, [image])}
                            className="rounded border border-[var(--color-border)] px-1.5 text-[10px] hover:bg-[var(--color-hover)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                          >
                            Load
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {compared && props.comparison ? (
                  <RtstructCompareSummary comparison={props.comparison} onSelectRow={props.onSelectComparisonRow} onClear={props.onClearComparison} />
                ) : null}
              </div>
            ),
            actions: [
              ...(active ? [] : [{ label: 'Load structure set', primary: true, disabled: !!props.importingRtstructSop, onClick: load }]),
              {
                label: 'Compare with workspace',
                title: 'Compare this repository RTSTRUCT with the active workspace RTSTRUCT',
                disabled: !!props.comparingRtstructSop,
                onClick: () => props.onCompare(instance, image.seriesInstanceUID),
              },
              {
                label: 'Compare previous version',
                title: 'Compare this repository RTSTRUCT with its previous version',
                disabled: !!props.comparingRtstructSop,
                onClick: () => props.onComparePrevious(instance, group, image.seriesInstanceUID),
              },
            ],
          },
          element: (
            <RepoRow
              rowId={id}
              testId="rtstruct-entry"
              tag="RTSS"
              level={1}
              name={name}
              ariaLabel={`Structure set ${name}, ${versionCount} version${versionCount === 1 ? '' : 's'}${active ? ', in workspace' : ''}`}
              loaded={active}
              mark={mark}
              fact={fact}
              factTone={importing ? 'busy' : group.hasMissingPredecessor ? 'warn' : 'muted'}
              selected={selectedId === id}
              tabbable={selectedId === id}
              disabled={!!props.importingRtstructSop && !importing}
              action={active ? undefined : { label: 'Load', ariaLabel: `Load structure set ${name}`, onClick: load }}
              onSelect={() => select(id)}
              onActivate={load}
            />
          ),
        });
      }
      if (!loadingRtss && groups.length === 0 && !isActive) {
        nodes.push(<p key={`${ctId}-no-rtss`} className="px-3 py-1 pl-[46px] text-[11px] text-[var(--color-text-muted)]">No RTSTRUCT for this image set.</p>);
      }

      if (!isActive) continue;

      // Plans and doses of the active image set's study.
      const plans = rtplans.listing?.plans ?? [];
      const doses = rtdoses.instances ?? [];
      const planSops = new Set(plans.map((p) => p.sopInstanceUID));
      const planLabelBySop = new Map(plans.map((p) => [p.sopInstanceUID, p.label || p.sopInstanceUID]));

      const doseEntry = (instance: DicomWebRtdoseInstance, level: 1 | 2): Entry => {
        const name = doseName(instance);
        const id = `dose:${instance.sopInstanceUID}`;
        const isFirst = firstSop === instance.sopInstanceUID;
        const isSecond = secondSop === instance.sopInstanceUID;
        const otherFrame = !!imageFrame && !!instance.frameOfReferenceUID && instance.frameOfReferenceUID !== imageFrame;
        const load = () => void loadRtdose(instance);
        const useSecond = () => void loadSecondRtdose(instance);
        const canSecond = firstSop !== null && !isFirst && !isSecond;
        const planLabel = instance.referencedPlanSopInstanceUID ? planLabelBySop.get(instance.referencedPlanSopInstanceUID) : undefined;
        const date = formatStudyDate(instance.date) ?? 'no date';
        return {
          id,
          label: name,
          activate: load,
          second: canSecond ? useSecond : undefined,
          model: {
            tag: 'DOSE',
            title: name,
            fields: [
              { label: 'Description', value: instance.description || '—' },
              { label: 'Date', value: date },
              { label: 'Dose type', value: instance.doseType || 'not given' },
              { label: 'Summation', value: instance.summationType || 'not given', tone: instance.summationType && instance.summationType !== 'PLAN' ? 'warn' : 'normal' },
              { label: 'RT Plan', value: planLabel ?? (instance.referencedPlanSopInstanceUID ? 'not in this study' : 'none named') },
              { label: 'Frame of ref.', value: otherFrame ? 'Differs from the image set' : 'Same as the image set', tone: otherFrame ? 'warn' : 'normal' },
              { label: 'SOP instance', value: formatSopTail(instance.sopInstanceUID) },
            ],
            actions: [
              ...(isFirst ? [] : [{ label: 'Load dose', primary: true, disabled: doseLoading, onClick: load }]),
              ...(canSecond ? [{ label: 'Use as second dose', ariaLabel: `Use dose ${name} as second dose`, disabled: doseLoading || secondLoading, onClick: useSecond }] : []),
            ],
          },
          element: (
            <RepoRow
              rowId={id}
              testId="rtdose-entry"
              tag="DOSE"
              level={level}
              name={name}
              nameTitle={instance.description || instance.sopInstanceUID}
              ariaLabel={`RT Dose ${name}, ${isFirst ? 'loaded' : isSecond ? 'second dose' : 'not loaded'}${planLabel ? `, plan ${planLabel}` : ''}`}
              loaded={isFirst}
              mark={isFirst ? 'loaded' : isSecond ? 'second' : otherFrame ? 'warn' : 'none'}
              fact={isFirst ? 'Loaded' : isSecond ? 'Second dose' : otherFrame ? 'Other frame' : date}
              factTone={otherFrame && !isFirst && !isSecond ? 'warn' : 'muted'}
              selected={selectedId === id}
              tabbable={selectedId === id}
              action={isFirst ? undefined : { label: 'Load', ariaLabel: `Load dose ${name}`, disabled: doseLoading, onClick: load }}
              onSelect={() => select(id)}
              onActivate={load}
            />
          ),
        };
      };

      if (rtplans.listing === null) nodes.push(<p key={`${ctId}-loading-plans`} className="px-3 text-[11px] text-blue-400">Loading RT Plans...</p>);
      if (rtplans.queryError) nodes.push(<p key={`${ctId}-plan-error`} className="px-3 text-[11px] text-red-400">{rtplans.queryError}</p>);

      for (const planInstance of plans) {
        const sop = planInstance.sopInstanceUID;
        const id = `plan:${sop}`;
        const label = planInstance.label || sop;
        const shown = shownPlanSop === sop;
        const loadingThis = plan?.status === 'loading' && pendingPlanSop === sop;
        const failed = planAlone && plan?.status === 'none' && pendingPlanSop === sop ? plan.reason : null;
        const otherFrame = !!imageFrame && !!planInstance.frameOfReferenceUID && planInstance.frameOfReferenceUID !== imageFrame;
        const planDoses = doses.filter((dose) => dose.referencedPlanSopInstanceUID === sop);
        const load = () => {
          setPendingPlanSop(sop);
          void loadPlan({ studyInstanceUID: study.studyInstanceUID, sopInstanceUID: sop });
        };
        const loadBoth = () => {
          load();
          if (planDoses[0]) void loadRtdose(planDoses[0]);
        };
        const withheld = otherFrame ? 'Its frame of reference differs from the image set, so the plan is not shown.' : undefined;
        const fact = shown ? 'Shown' : loadingThis ? 'Loading plan…' : failed ? 'Not shown' : otherFrame ? 'Other frame' : approvalWord(planInstance.approvalStatus);
        const mark: RowMark = shown ? 'loaded' : loadingThis ? 'busy' : failed ? 'error' : otherFrame ? 'warn' : 'none';
        push({
          id,
          label,
          activate: load,
          model: {
            tag: 'PLAN',
            title: label,
            fields: [
              { label: 'Plan name', value: planInstance.name || '—' },
              { label: 'Approval', value: planInstance.approvalStatus || 'not given', tone: planInstance.approvalStatus === 'APPROVED' ? 'normal' : 'warn' },
              { label: 'Frame of ref.', value: otherFrame ? 'Differs from the image set' : 'Same as the image set', tone: otherFrame ? 'warn' : 'normal' },
              { label: 'RT Dose', value: planDoses.length === 0 ? 'none in this study' : `${planDoses.length} · ${doseName(planDoses[0])}` },
              ...(failed ? [{ label: 'Reason', value: failed, tone: 'error' as const }] : []),
              { label: 'SOP instance', value: formatSopTail(sop) },
            ],
            actions: [
              ...(shown ? [] : [{ label: 'Load plan', title: withheld, primary: true, disabled: otherFrame || loadingThis, onClick: load }]),
              ...(!shown && planDoses.length > 0 ? [{ label: 'Load plan + dose', ariaLabel: `Load plan ${label} and its dose`, title: withheld, disabled: otherFrame || loadingThis || doseLoading, onClick: loadBoth }] : []),
              ...(shown && planAlone ? [{ label: 'Unload plan', onClick: unloadPlan }] : []),
            ],
          },
          element: (
            <RepoRow
              rowId={id}
              testId="rtplan-entry"
              tag="PLAN"
              level={1}
              name={label}
              nameSuffix={planInstance.name}
              ariaLabel={`RT Plan ${label}, ${planInstance.name || 'no name'}, ${planInstance.approvalStatus.toLowerCase() || 'approval not given'}, ${shown ? 'shown' : 'not loaded'}`}
              loaded={shown}
              mark={mark}
              fact={fact}
              factTone={loadingThis ? 'busy' : failed ? 'error' : otherFrame ? 'warn' : 'muted'}
              selected={selectedId === id}
              tabbable={selectedId === id}
              title={withheld}
              action={shown ? undefined : { label: 'Load plan', ariaLabel: `Load plan ${label}`, title: withheld, disabled: otherFrame || loadingThis, onClick: load }}
              onSelect={() => select(id)}
              onActivate={otherFrame ? undefined : load}
            />
          ),
        });
        for (const dose of planDoses) push(doseEntry(dose, 2));
      }
      for (const failure of rtplans.listing?.failures ?? []) {
        const id = `planfail:${failure.seriesInstanceUID}`;
        push({
          id,
          label: 'RT Plan could not be read',
          activate: () => undefined,
          model: {
            tag: 'PLAN',
            title: 'RT Plan could not be read',
            fields: [
              { label: 'Reason', value: failure.error, tone: 'error' },
              { label: 'Series', value: formatSopTail(failure.seriesInstanceUID) },
              { label: 'Effect', value: 'Its dose can still be loaded; no plan summary' },
            ],
            actions: [
              { label: 'Retry', onClick: () => void rtplans.refresh() },
              { label: 'Copy details', quiet: true, onClick: () => void navigator.clipboard?.writeText(`${failure.seriesInstanceUID}: ${failure.error}`) },
            ],
          },
          element: (
            <RepoRow
              rowId={id}
              testId="rtplan-failure"
              tag="PLAN"
              level={1}
              name="RT Plan could not be read"
              ariaLabel={`RT Plan could not be read: ${failure.error}`}
              mark="error"
              fact="Unreadable"
              factTone="error"
              selected={selectedId === id}
              tabbable={selectedId === id}
              onSelect={() => select(id)}
            />
          ),
        });
      }
      for (const dose of doses.filter((d) => !d.referencedPlanSopInstanceUID || !planSops.has(d.referencedPlanSopInstanceUID))) push(doseEntry(dose, 1));
      if (rtdoses.queryError) nodes.push(
        <div key={`${ctId}-dose-error`} className="flex items-center gap-2 px-3 py-1 text-[11px] text-red-400">
          <span className="min-w-0 flex-1 truncate">{rtdoses.queryError}</span>
          <button type="button" onClick={() => void rtdoses.refresh()} className="h-[22px] rounded border border-[var(--color-border)] px-2 text-[var(--color-text)] hover:bg-[var(--color-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">Retry</button>
        </div>,
      );
      if (rtdoses.instances === null) nodes.push(<p key={`${ctId}-loading-doses`} className="px-3 text-[11px] text-blue-400">Loading RT Dose...</p>);
      if (!loadingRtss && groups.length === 0 && plans.length === 0 && (rtplans.listing?.failures.length ?? 0) === 0 && rtplans.listing !== null && doses.length === 0 && rtdoses.instances !== null && !rtplans.queryError && !rtdoses.queryError) {
        nodes.push(<p key={`${ctId}-empty`} className="py-1 pl-[46px] pr-3 text-[11px] text-[var(--color-text-muted)]">No structure set, RT Plan or RT Dose for this study.</p>);
      } else if (plans.length === 0 && rtplans.listing !== null && (rtplans.listing.failures.length ?? 0) === 0 && !rtplans.queryError) {
        nodes.push(<p key={`${ctId}-no-plan`} className="py-1 pl-[46px] pr-3 text-[11px] text-[var(--color-text-muted)]">No RT Plan for this study.</p>);
      }
      if (rtdoses.instances !== null && rtdoses.instances.length === 0 && !rtdoses.queryError && plans.length > 0) {
        nodes.push(<p key={`${ctId}-no-dose`} className="py-1 pl-[46px] pr-3 text-[11px] text-[var(--color-text-muted)]">No RT Dose for this study.</p>);
      }
    }
    return nodes;
  };

  const studyNodes = studies.map((study) => {
    const collapsed = collapsedStudies.includes(study.studyInstanceUID);
    return (
      <div key={study.studyInstanceUID} role="presentation" data-testid="study-group">
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-label={`Study ${study.studyDescription || 'Study'}`}
          onClick={() => setCollapsedStudies((current) => (collapsed ? current.filter((uid) => uid !== study.studyInstanceUID) : [...current, study.studyInstanceUID]))}
          className="sticky top-0 z-[1] flex h-[26px] w-full items-center gap-1.5 border-y border-[var(--color-border)] bg-[var(--color-elevated)] px-1.5 text-left text-[11px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
        >
          <span className="w-2 text-[10px] text-[var(--color-text-muted)]" aria-hidden="true">{collapsed ? '▸' : '▾'}</span>
          <span className="min-w-0 truncate font-semibold text-[var(--color-text)]" title={study.studyDescription}>{study.studyDescription || 'Study'}</span>
          <span className="font-mono text-[var(--color-text-muted)]">{formatStudyDate(study.studyDate) ?? 'unknown date'}</span>
          <span className="ml-auto shrink-0 text-[var(--color-text-muted)]">{study.series.length} image set{study.series.length === 1 ? '' : 's'}</span>
        </button>
        {collapsed ? null : rowsForStudy(study)}
      </div>
    );
  });

  const selected = entries.find((entry) => entry.id === selectedId) ?? null;

  useEffect(() => {
    const id = focusRequest.current;
    if (!id) return;
    focusRequest.current = null;
    [...(treeRef.current?.querySelectorAll<HTMLElement>('[data-row-id]') ?? [])].find((element) => element.dataset.rowId === id)?.focus();
  });

  const move = (id: string | undefined) => {
    if (!id) return;
    focusRequest.current = id;
    setSelectedId(id);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (!target.hasAttribute('data-row-id') && target !== event.currentTarget) return;
    const index = entries.findIndex((entry) => entry.id === selectedId);
    switch (event.key) {
      case 'ArrowDown': event.preventDefault(); move(entries[Math.min(entries.length - 1, index + 1)]?.id); return;
      case 'ArrowUp': event.preventDefault(); move(entries[Math.max(0, index - 1)]?.id); return;
      case 'Home': event.preventDefault(); move(entries[0]?.id); return;
      case 'End': event.preventDefault(); move(entries.at(-1)?.id); return;
      case 'ArrowRight':
      case 'ArrowLeft': {
        if (!selectedId?.startsWith('ct:')) return;
        event.preventDefault();
        props.onToggleImageSet(selectedId.slice(3), event.key === 'ArrowRight');
        return;
      }
      case 'Enter': {
        if (!selected || target.tagName === 'BUTTON') return;
        event.preventDefault();
        if (event.shiftKey && selected.second) selected.second();
        else selected.activate();
        return;
      }
      case 'Escape':
        if (plan?.status === 'loading') unloadPlan();
        else setSelectedId(null);
        return;
      default:
        if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
          const now = Date.now();
          const state = typeahead.current;
          state.text = now - state.at > 800 ? event.key.toLowerCase() : state.text + event.key.toLowerCase();
          state.at = now;
          move(entries.find((entry) => entry.label.toLowerCase().startsWith(state.text))?.id);
        }
    }
  };

  const busy = props.loadingSeriesUID !== null || props.importingRtstructSop !== null || doseLoading || secondLoading || plan?.status === 'loading';
  const objectCount = entries.length;

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="repo-tree">
      {busy ? (
        <div className="h-0.5 shrink-0 bg-[var(--color-border)]" role="progressbar" aria-label="Loading">
          <div className="h-0.5 w-2/5 bg-blue-500" />
        </div>
      ) : null}
      <div
        ref={treeRef}
        role="tree"
        aria-label="Repository objects"
        tabIndex={selectedId === null && entries.length === 0 ? 0 : -1}
        onKeyDown={onKeyDown}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        {studyNodes}
      </div>
      {selected ? (
        <RepoInspector model={selected.model} onClose={() => setSelectedId(null)} />
      ) : (
        <div className="flex h-[26px] shrink-0 items-center border-t border-[var(--color-border)] bg-[var(--color-base)] px-2.5 text-[11px] text-[var(--color-text-muted)]">
          {objectCount > 12 ? `${objectCount} objects in ${studies.length} studies · Home/End · type to find` : '↑↓ move · → ← open/close · Enter load'}
        </div>
      )}
    </div>
  );
}
