import { Link } from 'react-router-dom';
import { RELEASE_NOTES } from './releaseNotesData';

function ReleaseNotes() {
  return (
    <div className="min-h-screen bg-[var(--color-base)] text-[var(--color-text)]">
      <header className="border-b border-[var(--color-border)] bg-[var(--color-header)]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 py-3">
          <div>
            <h1 className="text-[13px] font-semibold uppercase tracking-widest text-[var(--color-text-bright)]">Release Notes</h1>
            <p className="mt-0.5 text-[12px] text-[var(--color-text-muted)]">
              What's changed in each version of ContourLab
            </p>
          </div>
          <Link
            to="/workspace"
            reloadDocument
            className="shrink-0 whitespace-nowrap rounded border border-[var(--color-border)] px-2.5 py-1 text-[12px] text-[var(--color-text-sec)] hover:bg-[var(--color-hover)] hover:text-[var(--color-text-bright)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            Back to workspace
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-3 px-4 py-4">
        {RELEASE_NOTES.map((entry) => (
          <div
            key={entry.version}
            className="border border-[var(--color-border)] bg-[var(--color-surface)]"
          >
            <div className="flex items-baseline gap-3 border-b border-[var(--color-border)] px-3 py-2">
              <h2 className="font-mono text-[13px] font-semibold text-[var(--color-text-bright)]">
                v{entry.version}
              </h2>
              <span className="font-mono text-[12px] text-[var(--color-text-muted)]">{entry.date}</span>
            </div>
            <ul className="space-y-1.5 px-3 py-2">
              {entry.changes.map((change) => (
                <li key={change} className="flex gap-2 text-[12px] text-[var(--color-text)]">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[var(--color-text-muted)]" />
                  {change}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </main>
    </div>
  );
}

export default ReleaseNotes;
