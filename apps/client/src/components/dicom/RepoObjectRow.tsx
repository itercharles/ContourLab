import type { MouseEventHandler, ReactNode } from 'react';

export type RowMark = 'none' | 'loaded' | 'second' | 'busy' | 'warn' | 'error';
export type FactTone = 'muted' | 'warn' | 'error' | 'busy';

const FACT_COLOR: Record<FactTone, string> = {
  muted: 'text-[var(--color-text-muted)]',
  warn: 'text-yellow-400',
  error: 'text-red-400',
  busy: 'text-blue-400',
};

/** The state mark of a row; a shape, always with a word beside it (never colour alone). */
function Mark({ mark }: { mark: RowMark }) {
  const common = { width: 12, height: 12, viewBox: '0 0 12 12', 'aria-hidden': true, className: 'shrink-0' } as const;
  if (mark === 'loaded') return <svg {...common}><circle cx="6" cy="6" r="4" fill="#3b82f6" /></svg>;
  if (mark === 'second') return <svg {...common}><circle cx="6" cy="6" r="3.5" fill="none" stroke="#3b82f6" strokeWidth="1.5" /></svg>;
  if (mark === 'busy') return <svg {...common}><path d="M6 1.5a4.5 4.5 0 1 1-4.5 4.5" fill="none" stroke="#3b82f6" strokeWidth="1.5" strokeLinecap="round" /></svg>;
  if (mark === 'warn') {
    return <svg {...common}><path d="M6 1.5 11 10.5H1Z" fill="none" stroke="#eab308" strokeWidth="1.3" strokeLinejoin="round" /><path d="M6 5v2.5" stroke="#eab308" strokeWidth="1.3" /></svg>;
  }
  if (mark === 'error') {
    return <svg {...common}><circle cx="6" cy="6" r="4.5" fill="none" stroke="#f87171" strokeWidth="1.3" /><path d="M4.3 4.3l3.4 3.4M7.7 4.3 4.3 7.7" stroke="#f87171" strokeWidth="1.3" /></svg>;
  }
  return <span className="inline-block w-3 shrink-0" aria-hidden="true" />;
}

export interface RowAction {
  label: string;
  ariaLabel: string;
  title?: string;
  disabled?: boolean;
  onClick: () => void;
}

interface RepoRowProps {
  /** Short type tag: CT, RTSS, PLAN, DOSE. */
  tag: string;
  /** 0 = image set, 1 = RTSS and PLAN, 2 = a dose under its plan. */
  level: 0 | 1 | 2;
  name: string;
  nameTitle?: string;
  /** Dimmed text after the name, such as the plan's name. */
  nameSuffix?: string;
  fact?: ReactNode;
  factTone?: FactTone;
  mark?: RowMark;
  /** In the workspace: the blue bar and background. */
  loaded?: boolean;
  selected?: boolean;
  /** The one row in the tab order; the selected row, else the first. */
  tabbable?: boolean;
  disabled?: boolean;
  /** For an image set: whether its objects are shown. */
  expanded?: boolean;
  ariaLabel: string;
  title?: string;
  testId?: string;
  rowId: string;
  /** The one action of the selected row. */
  action?: RowAction;
  onSelect: () => void;
  onActivate?: () => void;
}

const INDENT = { 0: 'pl-1.5', 1: 'pl-5', 2: 'pl-[34px]' } as const;

/** One object of the patient in the repository panel: a single 28 px line (CR-084). */
export default function RepoRow({
  tag,
  level,
  name,
  nameTitle,
  nameSuffix,
  fact,
  factTone = 'muted',
  mark = 'none',
  loaded = false,
  selected = false,
  tabbable = selected,
  disabled = false,
  expanded,
  ariaLabel,
  title,
  testId,
  rowId,
  action,
  onSelect,
  onActivate,
}: RepoRowProps) {
  const onDoubleClick: MouseEventHandler<HTMLDivElement> = () => {
    if (!disabled) onActivate?.();
  };
  return (
    <div
      role="treeitem"
      tabIndex={tabbable ? 0 : -1}
      aria-level={level + 1}
      aria-selected={selected}
      aria-expanded={expanded}
      aria-disabled={disabled || undefined}
      aria-label={ariaLabel}
      title={title}
      data-row-id={rowId}
      data-testid={testId}
      onClick={onSelect}
      onDoubleClick={onDoubleClick}
      className={`flex h-7 cursor-pointer items-center gap-1.5 border-l-2 pr-2 text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-blue-500 ${INDENT[level]} ${
        loaded ? 'border-l-blue-500 bg-blue-500/10' : 'border-l-transparent hover:bg-[var(--color-hover)]'
      } ${selected ? 'bg-[var(--color-header)] outline outline-1 -outline-offset-1 outline-blue-500' : ''} ${disabled ? 'opacity-60' : ''}`}
    >
      {expanded === undefined ? null : (
        <span className="w-2 shrink-0 text-[10px] text-[var(--color-text-muted)]" aria-hidden="true">{expanded ? '▾' : '▸'}</span>
      )}
      <Mark mark={mark} />
      <span className="w-[34px] shrink-0 font-mono text-[10px] font-semibold tracking-wide text-[var(--color-text-muted)]">{tag}</span>
      <span className={`min-w-0 flex-1 truncate ${loaded ? 'font-medium text-[var(--color-text-bright)]' : 'text-[var(--color-text)]'}`} title={nameTitle ?? name}>
        {name}
        {nameSuffix ? <span className="font-normal text-[var(--color-text-muted)]"> {nameSuffix}</span> : null}
      </span>
      {selected && action ? (
        <button
          type="button"
          aria-label={action.ariaLabel}
          title={action.title}
          disabled={action.disabled}
          onClick={(event) => {
            event.stopPropagation();
            action.onClick();
          }}
          onDoubleClick={(event) => event.stopPropagation()}
          className="h-[22px] shrink-0 rounded border border-blue-600 bg-blue-600 px-2 text-[11px] font-medium text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          {action.label}
        </button>
      ) : fact ? (
        <span className={`shrink-0 whitespace-nowrap text-[11px] ${FACT_COLOR[factTone]}`}>{fact}</span>
      ) : null}
    </div>
  );
}
