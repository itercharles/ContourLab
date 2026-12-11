import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import ToolOptions from './ToolOptions';
import { useUIStore } from '../../core/store/uiStore';

beforeEach(() => {
  useUIStore.setState({
    activeTool: 'windowLevel',
    windowLevelPreset: 'softTissue',
    brushRadius: 10,
  });
});

describe('ToolOptions', () => {
  it('shows window level presets and updates the active preset @links:SYS-002 @testing:T3', () => {
    render(<ToolOptions />);

    expect(screen.getByRole('toolbar', { name: 'Window level options' })).toBeTruthy();
    expect(screen.getByText('W 400 · L 40')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Lung' }));

    expect(useUIStore.getState().windowLevelPreset).toBe('lung');
    expect(screen.getByText('W 1500 · L -600')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Abdomen' }));

    expect(useUIStore.getState().windowLevelPreset).toBe('abdomen');
    expect(screen.getByText('W 400 · L 60')).toBeTruthy();
  });

  it('shows no panel for contour tools; their options live in the contour bar @links:SRS-014 @testing:T9', () => {
    for (const tool of ['brush', 'eraser', 'freehand', 'polygon'] as const) {
      useUIStore.setState({ activeTool: tool });
      const { container, unmount } = render(<ToolOptions />);
      expect(container.firstChild).toBeNull();
      unmount();
    }
  });
});
