import { Fragment, useMemo, useState } from 'react';
import type { ClinicalGoal, ClinicalGoalKind, GoalEvaluation } from '@contourlab/shared-types';
import { evaluateGoal, formatAchieved, goalLabel, isDoseGoal, validateGoal } from '../../core/dose/clinicalGoals';
import { deleteProtocol, protocolExists, readProtocols, saveProtocol } from '../../core/dose/protocolStorage';
import { useDvhDoses } from '../../core/dose/dvhComparison';
import { useDoseStore } from '../../core/store/doseStore';
import { useDoseStructures } from './useDoseStructures';

const FIELD =
  'border border-[var(--color-border)] bg-[var(--color-elevated)] px-1 py-0.5 text-xs text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500';
const BUTTON =
  'px-1.5 py-0.5 text-[11px] text-[var(--color-text-sec)] hover:bg-[var(--color-hover)] hover:text-[var(--color-text)] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500';
const HEADING = 'text-[10px] font-semibold uppercase tracking-widest text-[var(--color-text-sec)]';

const KIND_LABELS: Record<ClinicalGoalKind, string> = {
  'dose-at-volume': 'Dose to volume (Dx)',
  mean: 'Mean dose',
  max: 'Max dose',
  min: 'Min dose',
  'volume-at-dose': 'Volume at dose (Vd)',
};

interface Draft {
  id: string | null;
  structureName: string;
  kind: ClinicalGoalKind;
  parameter: string;
  parameterUnit: string;
  comparison: ClinicalGoal['comparison'];
  limit: string;
  limitUnit: string;
}

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `goal-${Date.now()}-${Math.random()}`;
}

function emptyDraft(): Draft {
  return { id: null, structureName: '', kind: 'dose-at-volume', parameter: '', parameterUnit: 'percent', comparison: 'at-least', limit: '', limitUnit: 'percent' };
}

function draftFromGoal(goal: ClinicalGoal): Draft {
  return {
    id: goal.id,
    structureName: goal.structureName,
    kind: goal.kind,
    parameter: String(goal.volume?.value ?? goal.dose?.value ?? ''),
    parameterUnit: goal.volume?.unit ?? goal.dose?.unit ?? 'percent',
    comparison: goal.comparison,
    limit: String(goal.limit.value),
    limitUnit: goal.limit.unit,
  };
}

function goalFromDraft(draft: Draft): ClinicalGoal {
  const number = (text: string) => (text.trim() === '' ? Number.NaN : Number(text));
  const goal: ClinicalGoal = {
    id: draft.id ?? newId(),
    structureName: draft.structureName.trim(),
    kind: draft.kind,
    comparison: draft.comparison,
    limit: { value: number(draft.limit), unit: draft.limitUnit as ClinicalGoal['limit']['unit'] },
  };
  if (draft.kind === 'dose-at-volume') goal.volume = { value: number(draft.parameter), unit: draft.parameterUnit as 'percent' | 'cc' };
  if (draft.kind === 'volume-at-dose') goal.dose = { value: number(draft.parameter), unit: draft.parameterUnit as 'Gy' | 'percent' };
  return goal;
}

function Verdict({ evaluation }: { evaluation: GoalEvaluation }) {
  switch (evaluation.status) {
    case 'pass':
      return <span className="text-green-400" data-testid="goal-verdict">Pass</span>;
    case 'fail':
      return <span className="font-semibold text-red-400" data-testid="goal-verdict">Fail</span>;
    case 'evaluating':
      return <span className="text-blue-400" data-testid="goal-verdict">Evaluating…</span>;
    default:
      return <span className="text-yellow-400" data-testid="goal-verdict">Not evaluated: {evaluation.reason}</span>;
  }
}

function GoalForm({ initial, names, onSave, onCancel }: { initial: Draft; names: string[]; onSave: (goal: ClinicalGoal) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const change = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const setKind = (kind: ClinicalGoalKind) => {
    const doseGoal = kind !== 'volume-at-dose';
    change({
      kind,
      parameterUnit: kind === 'volume-at-dose' ? 'Gy' : 'percent',
      limitUnit: doseGoal === (draft.kind !== 'volume-at-dose') ? draft.limitUnit : doseGoal ? 'Gy' : 'percent',
    });
  };
  const submit = () => {
    const goal = goalFromDraft(draft);
    const problem = validateGoal(goal);
    if (problem) {
      setError(problem);
      return;
    }
    onSave(goal);
  };
  const hasParameter = draft.kind === 'dose-at-volume' || draft.kind === 'volume-at-dose';

  return (
    <div className="space-y-1 border border-[var(--color-border)] p-1.5" data-testid="goal-form">
      <div className="flex flex-wrap items-center gap-1">
        <input className={`${FIELD} w-24`} list="goal-structure-names" placeholder="Structure" aria-label="Goal structure" value={draft.structureName} onChange={(e) => change({ structureName: e.target.value })} />
        <datalist id="goal-structure-names">
          {names.map((name) => <option key={name} value={name} />)}
        </datalist>
        <select className={FIELD} aria-label="Goal type" value={draft.kind} onChange={(e) => setKind(e.target.value as ClinicalGoalKind)}>
          {(Object.keys(KIND_LABELS) as ClinicalGoalKind[]).map((kind) => <option key={kind} value={kind}>{KIND_LABELS[kind]}</option>)}
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {hasParameter ? (
          <>
            <span className="text-[var(--color-text-muted)]">{draft.kind === 'dose-at-volume' ? 'D' : 'V'}</span>
            <input className={`${FIELD} w-12`} inputMode="decimal" aria-label={draft.kind === 'dose-at-volume' ? 'Goal volume' : 'Goal dose'} value={draft.parameter} onChange={(e) => change({ parameter: e.target.value })} />
            <select className={FIELD} aria-label={draft.kind === 'dose-at-volume' ? 'Goal volume unit' : 'Goal dose unit'} value={draft.parameterUnit} onChange={(e) => change({ parameterUnit: e.target.value })}>
              {draft.kind === 'dose-at-volume'
                ? [<option key="percent" value="percent">%</option>, <option key="cc" value="cc">cm³</option>]
                : [<option key="Gy" value="Gy">Gy</option>, <option key="percent" value="percent">% ref</option>]}
            </select>
          </>
        ) : null}
        <select className={FIELD} aria-label="Goal comparison" value={draft.comparison} onChange={(e) => change({ comparison: e.target.value as ClinicalGoal['comparison'] })}>
          <option value="at-least">≥</option>
          <option value="at-most">≤</option>
        </select>
        <input className={`${FIELD} w-14`} inputMode="decimal" aria-label="Goal limit" value={draft.limit} onChange={(e) => change({ limit: e.target.value })} />
        <select className={FIELD} aria-label="Goal limit unit" value={draft.limitUnit} onChange={(e) => change({ limitUnit: e.target.value })}>
          {draft.kind === 'volume-at-dose'
            ? [<option key="percent" value="percent">%</option>, <option key="cc" value="cc">cm³</option>]
            : [<option key="Gy" value="Gy">Gy</option>, <option key="percent" value="percent">% ref</option>]}
        </select>
      </div>
      {error ? <p className="text-red-400" role="alert" data-testid="goal-form-error">{error}</p> : null}
      <div className="flex gap-1">
        <button type="button" className={BUTTON} onClick={submit}>Save goal</button>
        <button type="button" className={BUTTON} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

type Confirm = { action: 'replace' | 'delete'; name: string } | null;

/** Clinical goals of the loaded dose and their protocols (SRS-063, SRS-064), with a row for each dose while two are compared (SRS-079). */
export default function ClinicalGoalsSection() {
  const goals = useDoseStore((s) => s.goals);
  const doses = useDvhDoses();
  const isComparison = doses.length > 1;
  const referenceDoseGy = useDoseStore((s) => s.referenceDoseGy);
  const structures = useDoseStructures();
  const [editing, setEditing] = useState<Draft | null>(null);
  const [protocols, setProtocols] = useState(() => readProtocols());
  const [chosen, setChosen] = useState('');
  const [saveName, setSaveName] = useState('');
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [message, setMessage] = useState<string | null>(null);

  const evaluations = useMemo(
    () => goals.map((goal) => ({ goal, results: doses.map(({ name, dvh }) => ({ name, evaluation: evaluateGoal(goal, structures, dvh, referenceDoseGy) })) })),
    [goals, structures, doses, referenceDoseGy]
  );
  const names = useMemo(() => structures.map((s) => s.name), [structures]);
  const store = useDoseStore.getState();

  const refresh = () => setProtocols(readProtocols());
  const chosenEntry = protocols.protocols.find((p) => ('protocol' in p ? p.protocol.name : p.name) === chosen);

  const apply = () => {
    if (!chosenEntry) return;
    if ('damaged' in chosenEntry) {
      setMessage(`Protocol "${chosenEntry.name}" cannot be applied: ${chosenEntry.damaged}`);
      return;
    }
    store.replaceGoals(chosenEntry.protocol.goals.map((goal) => ({ ...goal, id: newId() })));
    setMessage(`Applied protocol "${chosenEntry.protocol.name}".`);
  };

  const doSave = (name: string) => {
    const error = saveProtocol(name, goals);
    setConfirm(null);
    if (error) {
      setMessage(error);
      return;
    }
    refresh();
    setChosen(name.trim());
    setSaveName('');
    setMessage(`Saved protocol "${name.trim()}".`);
  };

  const requestSave = () => {
    if (saveName.trim() === '') {
      setMessage('Enter a protocol name.');
      return;
    }
    if (protocolExists(saveName)) setConfirm({ action: 'replace', name: saveName.trim() });
    else doSave(saveName);
  };

  const doDelete = (name: string) => {
    const error = deleteProtocol(name);
    setConfirm(null);
    if (error) {
      setMessage(error);
      return;
    }
    refresh();
    setChosen('');
    setMessage(`Deleted protocol "${name}".`);
  };

  return (
    <div data-testid="clinical-goals">
      <div className={`mb-1 ${HEADING}`}>Clinical goals</div>

      <div className="mb-1 flex flex-wrap items-center gap-1">
        <select className={`${FIELD} min-w-0 flex-1`} aria-label="Protocol" value={chosen} onChange={(e) => setChosen(e.target.value)}>
          <option value="">Protocol…</option>
          {protocols.protocols.map((p) =>
            'protocol' in p ? (
              <option key={p.protocol.name} value={p.protocol.name}>{p.protocol.name}</option>
            ) : (
              <option key={p.name} value={p.name}>{p.name} (damaged)</option>
            )
          )}
        </select>
        <button type="button" className={BUTTON} disabled={!chosenEntry} onClick={apply}>Apply</button>
        <button type="button" className={BUTTON} disabled={!chosenEntry} onClick={() => setConfirm({ action: 'delete', name: chosen })}>Delete</button>
      </div>
      <div className="mb-1 flex items-center gap-1">
        <input className={`${FIELD} min-w-0 flex-1`} placeholder="Protocol name" aria-label="Protocol name" value={saveName} onChange={(e) => setSaveName(e.target.value)} />
        <button type="button" className={BUTTON} disabled={goals.length === 0} onClick={requestSave}>Save as</button>
      </div>
      {confirm ? (
        <div className="mb-1 flex items-center gap-1 border border-yellow-700 px-1.5 py-1 text-yellow-400" role="alertdialog" data-testid="protocol-confirm">
          <span className="flex-1">{confirm.action === 'replace' ? `Replace protocol "${confirm.name}"?` : `Delete protocol "${confirm.name}"?`}</span>
          <button type="button" className={BUTTON} onClick={() => (confirm.action === 'replace' ? doSave(confirm.name) : doDelete(confirm.name))}>Confirm</button>
          <button type="button" className={BUTTON} onClick={() => setConfirm(null)}>Cancel</button>
        </div>
      ) : null}
      {protocols.error ? <p className="mb-1 text-red-400" role="alert" data-testid="protocol-error">{protocols.error}</p> : null}
      {message ? <p className="mb-1 text-[var(--color-text-muted)]" data-testid="protocol-message">{message}</p> : null}

      {goals.length === 0 && !editing ? <p className="text-[var(--color-text-muted)]">No goals. Add one or apply a protocol.</p> : null}
      {goals.length > 0 ? (
        <table className="w-full table-fixed text-[11px]" data-testid="goal-table">
          <thead className="text-[var(--color-text-muted)]">
            <tr>
              <th className={`${isComparison ? 'w-[18%]' : 'w-[22%]'} text-left font-normal`}>Structure</th>
              <th className={`${isComparison ? 'w-[23%]' : 'w-[26%]'} text-left font-normal`}>Goal</th>
              {isComparison ? <th className="w-12 text-left font-normal">Dose</th> : null}
              <th className="w-[20%] text-left font-normal">Achieved</th>
              <th className="text-left font-normal">Result</th>
              <th className="w-12" />
            </tr>
          </thead>
          <tbody>
            {evaluations.map(({ goal, results }) => (
              <Fragment key={goal.id}>
                {results.map(({ name, evaluation }, index) => (
                  <tr
                    key={name}
                    className={`align-top ${index === 0 ? 'border-t border-[var(--color-border)]' : ''}`}
                    data-testid="goal-row"
                    data-goal={goalLabel(goal)}
                    data-structure={goal.structureName}
                    data-dose={name ?? undefined}
                  >
                    {index === 0 ? (
                      <>
                        <td rowSpan={results.length} className="truncate py-1 pr-1" title={goal.structureName}>{goal.structureName}</td>
                        <td rowSpan={results.length} className="py-1 pr-1 font-mono">{goalLabel(goal)}</td>
                      </>
                    ) : null}
                    {name ? <td className="py-1 pr-1">{name}</td> : null}
                    {evaluation.achieved ? (
                      <td className="py-1 pr-1 font-mono">
                        <span data-testid="goal-achieved">{formatAchieved(evaluation.achieved)}{isDoseGoal(goal) && goal.limit.unit === 'percent' && referenceDoseGy !== null ? ` of ${referenceDoseGy.toFixed(2)} Gy` : ''}</span>
                      </td>
                    ) : null}
                    <td colSpan={evaluation.achieved ? 1 : 2} className="py-1 pr-1"><Verdict evaluation={evaluation} /></td>
                    {index === 0 ? (
                      <td rowSpan={results.length} className="whitespace-nowrap py-1 text-right">
                        <button type="button" className={BUTTON} aria-label={`Edit goal ${goalLabel(goal)} for ${goal.structureName}`} onClick={() => setEditing(draftFromGoal(goal))}>✎</button>
                        <button type="button" className={BUTTON} aria-label={`Remove goal ${goalLabel(goal)} for ${goal.structureName}`} onClick={() => store.removeGoal(goal.id)}>×</button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      ) : null}

      {editing ? (
        <GoalForm
          key={editing.id ?? 'new'}
          initial={editing}
          names={names}
          onCancel={() => setEditing(null)}
          onSave={(goal) => {
            if (editing.id) store.updateGoal(goal);
            else store.addGoal(goal);
            setEditing(null);
          }}
        />
      ) : (
        <button type="button" className={`${BUTTON} mt-1`} onClick={() => setEditing(emptyDraft())}>+ Add goal</button>
      )}
    </div>
  );
}
