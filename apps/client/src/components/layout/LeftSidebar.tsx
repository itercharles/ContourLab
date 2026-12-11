import { useState } from 'react';
import DicomRepoPanel from '../dicom/DicomRepoPanel';
import { useUIStore } from '../../core/store/uiStore';

export default function LeftSidebar() {
  const [refreshRequestToken, setRefreshRequestToken] = useState(0);
  const [repoRefreshState, setRepoRefreshState] = useState({
    hasUpdates: false,
    isRefreshing: false,
  });
  const setLeftSidebarOpen = useUIStore((s) => s.setLeftSidebarOpen);

  return (
    <div className="flex flex-col h-full bg-[var(--color-surface)]">
      <div className="border-b border-[var(--color-border)] bg-[var(--color-header)] px-3 py-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-[var(--color-text-muted)]">
              Workspace Selector
            </p>
            <p className="mt-0.5 truncate text-[11px] text-[var(--color-text-sec)]">
              Select patient, image, and RTSS
            </p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setRefreshRequestToken((value) => value + 1)}
              disabled={repoRefreshState.isRefreshing}
              className={`flex h-6 w-6 items-center justify-center rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                repoRefreshState.hasUpdates
                  ? 'bg-blue-700 text-white hover:bg-blue-600'
                  : 'bg-[var(--color-elevated)] text-[var(--color-text-sec)] hover:bg-[var(--color-hover)] hover:text-[var(--color-text)]'
              } disabled:cursor-not-allowed disabled:opacity-50`}
              title={
                repoRefreshState.hasUpdates
                  ? 'Repository changes detected. Refresh worklist.'
                  : 'Refresh DICOM repository worklist'
              }
              aria-label="Refresh DICOM repository worklist"
            >
              <svg
                className={repoRefreshState.isRefreshing ? 'animate-spin' : ''}
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 12a9 9 0 0 1-15.5 6.2" />
                <path d="M3 12A9 9 0 0 1 18.5 5.8" />
                <polyline points="18 2 18.5 5.8 22 5" />
                <polyline points="6 22 5.5 18.2 2 19" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => setLeftSidebarOpen(false)}
              className="flex h-6 w-6 items-center justify-center rounded bg-[var(--color-elevated)] text-[var(--color-text-sec)] hover:bg-[var(--color-hover)] hover:text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              title="Close selector"
              aria-label="Close selector"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      {/* Repository worklist */}
      <div className="flex min-h-0 flex-1 flex-col border-b border-[var(--color-border)]">
        <DicomRepoPanel
          refreshRequestToken={refreshRequestToken}
          onRefreshStateChange={setRepoRefreshState}
        />
      </div>
    </div>
  );
}
