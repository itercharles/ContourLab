import type { ReactNode } from 'react';

export interface InspectorField {
  label: string;
  value: ReactNode;
  tone?: 'normal' | 'warn' | 'error';
}

export interface InspectorAction {
  label: string;
  ariaLabel?: string;
  title?: string;
  primary?: boolean;
  quiet?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

export interface InspectorModel {
  tag: string;
  title: string;
  fields: InspectorField[];
  /** Extra content between the fields and the actions: versions, the compare result. */
  body?: ReactNode;
  actions: InspectorAction[];
}

const TONE = { normal: 'text-[var(--color-text)]', warn: 'text-yellow-400', error: 'text-red-400' } as const;

/** Details and every action of the selected object, fixed at the bottom of the repository panel (CR-084). */
export default function RepoInspector({ model, onClose }: { model: InspectorModel; onClose: () => void }) {
  return (
    <section
      aria-label={`${model.tag} ${model.title} details`}
      data-testid="repo-inspector"
      className="max-h-[40%] shrink-0 space-y-2 overflow-y-auto border-t border-[var(--color-border)] bg-[var(--color-base)] px-2.5 py-2 text-[11px]"
    >
      <div className="flex items-center gap-1.5">
        <span className="font-mono text-[10px] font-semibold text-[var(--color-text-muted)]">{model.tag}</span>
        <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[var(--color-text-bright)]" title={model.title}>{model.title}</span>
        <button
          type="button"
          aria-label="Clear selection"
          onClick={onClose}
          className="rounded border border-[var(--color-border)] px-1 font-mono text-[10px] text-[var(--color-text-muted)] hover:text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          Esc
        </button>
      </div>
      {model.fields.length > 0 ? (
        <dl className="grid grid-cols-[92px_minmax(0,1fr)] gap-x-2 gap-y-1">
          {model.fields.map((field) => (
            <div key={field.label} className="contents">
              <dt className="text-[var(--color-text-muted)]">{field.label}</dt>
              <dd className={`truncate ${TONE[field.tone ?? 'normal']}`}>{field.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {model.body}
      {model.actions.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {model.actions.map((action) => (
            <button
              key={action.label}
              type="button"
              aria-label={action.ariaLabel}
              title={action.title}
              disabled={action.disabled}
              onClick={action.onClick}
              className={`h-[22px] rounded border px-2 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                action.primary
                  ? 'border-blue-600 bg-blue-600 text-white hover:bg-blue-500'
                  : action.quiet
                    ? 'border-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                    : 'border-[var(--color-border)] text-[var(--color-text)] hover:bg-[var(--color-hover)]'
              }`}
            >
              {action.label}
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
