import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import LeftSidebar from './LeftSidebar';

const repoPanel = vi.hoisted(() => ({ hasUpdates: false }));

vi.mock('../dicom/DicomRepoPanel', async () => {
  const { useEffect } = await import('react');
  function FakeRepoPanel({ onRefreshStateChange }: { onRefreshStateChange?: (state: { hasUpdates: boolean; isRefreshing: boolean }) => void }) {
    useEffect(() => {
      onRefreshStateChange?.({ hasUpdates: repoPanel.hasUpdates, isRefreshing: false });
    }, [onRefreshStateChange]);
    return <div data-testid="dicom-repo-panel" />;
  }
  return { default: FakeRepoPanel };
});

vi.mock('../../core/store/uiStore', () => ({
  useUIStore: (selector: (s: { setLeftSidebarOpen: () => void }) => unknown) =>
    selector({ setLeftSidebarOpen: vi.fn() }),
}));

describe('LeftSidebar — Change Requests link', () => {
  it('links to the GitHub new-issue page in a new tab', () => {
    render(<MemoryRouter><LeftSidebar /></MemoryRouter>);

    const link = screen.getByRole('link', { name: 'Change Requests (opens GitHub in a new tab)' }) as HTMLAnchorElement;
    expect(link.href).toBe('https://github.com/itercharles/ContourLab/issues/new/choose');
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
    expect(document.querySelector('a[href$="/issues"]')).toBeNull();
  });
});

describe('LeftSidebar — repository refresh', () => {
  it('shows when background polling detected a changed worklist @links:SRS-049 @testing:T4', () => {
    repoPanel.hasUpdates = true;
    render(<MemoryRouter><LeftSidebar /></MemoryRouter>);

    expect(screen.getByRole('button', { name: 'Refresh DICOM repository worklist' }).getAttribute('title'))
      .toBe('Repository changes detected. Refresh worklist.');

    repoPanel.hasUpdates = false;
    render(<MemoryRouter><LeftSidebar /></MemoryRouter>);

    expect(screen.getAllByRole('button', { name: 'Refresh DICOM repository worklist' })[1].getAttribute('title'))
      .toBe('Refresh DICOM repository worklist');
  });
});
