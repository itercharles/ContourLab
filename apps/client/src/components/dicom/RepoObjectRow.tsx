import { useEffect, useRef, useState, type KeyboardEventHandler, type MouseEventHandler, type ReactNode } from 'react';

interface RepoObjectRowProps {
  /** Short type label: RTSS, PLAN, DOSE. */
  badge: string;
  name: string;
  nameTitle?: string;
  /** Muted second line: date, status, identifiers. */
  meta?: ReactNode;
  /** Right-hand state or action: ACTIVE mark, Load button, menu. */
  trailing?: ReactNode;
  active?: boolean;
  disabled?: boolean;
  onDoubleClick?: MouseEventHandler<HTMLDivElement>;
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
  title?: string;
  testId?: string;
}

/** One object of the patient in the repository panel: the same form for RTSTRUCT, RT Plan and RT Dose (CR-081). */
export default function RepoObjectRow({
  badge,
  name,
  nameTitle,
  meta,
  trailing,
  active = false,
  disabled = false,
  onDoubleClick,
  onKeyDown,
  title,
  testId,
}: RepoObjectRowProps) {
  const interactive = !!onDoubleClick;
  return (
    <div
      role={interactive ? 'button' : undefined}
      tabIndex={interactive && !disabled ? 0 : undefined}
      aria-disabled={interactive ? disabled : undefined}
      onDoubleClick={onDoubleClick}
      onKeyDown={onKeyDown}
      title={title}
      data-testid={testId}
      className={`flex items-center gap-2 border-t border-[var(--color-border)] py-1.5 pl-7 pr-2 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none ${
        active ? 'border-l-4 border-l-blue-500 bg-blue-950/20' : 'border-l-4 border-l-transparent bg-[var(--color-surface)]'
      } ${interactive ? (disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-blue-950/20') : ''}`}
    >
      <span className="inline-flex min-w-9 justify-center rounded bg-[var(--color-elevated)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--color-text-sec)]">
        {badge}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs text-[var(--color-text)]" title={nameTitle ?? name}>
          {name}
        </p>
        {meta ? <div className="flex flex-wrap gap-x-2 text-[11px] text-[var(--color-text-muted)]">{meta}</div> : null}
      </div>
      {trailing ? <div className="flex shrink-0 items-center gap-1">{trailing}</div> : null}
    </div>
  );
}

export interface RowMenuItem {
  label: string;
  title?: string;
  disabled?: boolean;
  onSelect: () => void;
}

/** The row's "more actions" menu: a button that opens a short list, closed by Escape, a choice or a click outside. */
export function RowMenu({ label, items }: { label: string; items: RowMenuItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  return (
    <div
      ref={ref}
      className="relative"
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="h-5 rounded border border-[var(--color-border-input)] px-1.5 text-[11px] text-[var(--color-text-sec)] hover:bg-[var(--color-hover)] hover:text-[var(--color-text)] focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
      >
        ⋯
      </button>
      {open ? (
        <div
          role="menu"
          className="absolute right-0 z-10 mt-0.5 w-40 border border-[var(--color-border)] bg-[var(--color-elevated)]"
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              title={item.title}
              disabled={item.disabled}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
              className="block w-full px-2 py-1 text-left text-[11px] text-[var(--color-text-sec)] hover:bg-[var(--color-hover)] hover:text-[var(--color-text)] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
