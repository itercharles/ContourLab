import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ViewportContextMenu from './ViewportContextMenu';

describe('ViewportContextMenu @links:SRS-018', () => {
  const mockOnMaximize = vi.fn();
  const mockOnClose = vi.fn();

  beforeEach(() => {
    mockOnMaximize.mockClear();
    mockOnClose.mockClear();
  });

  it('renders with Maximize View when not maximized @testing:T1', () => {
    render(
      <ViewportContextMenu
        orientation="AXIAL"
        isMaximized={false}
        onMaximize={mockOnMaximize}
        x={100}
        y={100}
        onClose={mockOnClose}
      />
    );

    expect(screen.getByText('Maximize View')).toBeTruthy();
  });

  it('renders with Restore View when maximized @testing:T2', () => {
    render(
      <ViewportContextMenu
        orientation="AXIAL"
        isMaximized={true}
        onMaximize={mockOnMaximize}
        x={100}
        y={100}
        onClose={mockOnClose}
      />
    );

    expect(screen.getByText('Restore View')).toBeTruthy();
  });

  it('calls onMaximize with viewport when Maximize View is clicked @testing:T3', () => {
    render(
      <ViewportContextMenu
        orientation="SAGITTAL"
        isMaximized={false}
        onMaximize={mockOnMaximize}
        x={100}
        y={100}
        onClose={mockOnClose}
      />
    );

    fireEvent.click(screen.getByText('Maximize View'));

    expect(mockOnMaximize).toHaveBeenCalledWith('SAGITTAL');
    expect(mockOnClose).toHaveBeenCalled();
  });

  it('calls onMaximize with null when Restore View is clicked @testing:T4', () => {
    render(
      <ViewportContextMenu
        orientation="CORONAL"
        isMaximized={true}
        onMaximize={mockOnMaximize}
        x={100}
        y={100}
        onClose={mockOnClose}
      />
    );

    fireEvent.click(screen.getByText('Restore View'));

    expect(mockOnMaximize).toHaveBeenCalledWith(null);
    expect(mockOnClose).toHaveBeenCalled();
  });

  it('closes menu when clicked outside @testing:T5', () => {
    const { container } = render(
      <ViewportContextMenu
        orientation="AXIAL"
        isMaximized={false}
        onMaximize={mockOnMaximize}
        x={100}
        y={100}
        onClose={mockOnClose}
      />
    );

    fireEvent.mouseDown(container);

    expect(mockOnClose).toHaveBeenCalled();
  });
});

describe('ViewportContextMenu position @links:SRS-018', () => {
  it('stays inside the window when opened near its right and bottom edges @testing:T8', () => {
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 170, height: 300 } as DOMRect);
    render(<ViewportContextMenu orientation="FOURTH" isMaximized={false} onMaximize={vi.fn()} x={window.innerWidth - 10} y={window.innerHeight - 10} onClose={vi.fn()} />);
    const menu = screen.getByText('Maximize View').parentElement;
    expect(menu?.style.left).toBe(`${window.innerWidth - 170}px`);
    expect(menu?.style.top).toBe(`${window.innerHeight - 300}px`);
    rect.mockRestore();
  });
});

describe('ViewportContextMenu and Escape @links:SRS-018', () => {
  it('closes on Escape, which goes no further, so a maximized view stays @testing:T7', () => {
    const onEscape = vi.fn();
    const onClose = vi.fn();
    document.addEventListener('keydown', onEscape);
    const { unmount } = render(<ViewportContextMenu orientation="FOURTH" isMaximized onMaximize={vi.fn()} x={0} y={0} onClose={onClose} />);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onEscape).not.toHaveBeenCalled();
    unmount();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onEscape).toHaveBeenCalledTimes(1);
    document.removeEventListener('keydown', onEscape);
  });
});
