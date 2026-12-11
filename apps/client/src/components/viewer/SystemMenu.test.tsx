import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SystemMenu from './SystemMenu';
import { useUIStore } from '../../core/store/uiStore';

function renderMenu(onOpenAbout = vi.fn()) {
  render(
    <MemoryRouter>
      <SystemMenu onOpenAbout={onOpenAbout} />
      <button type="button">elsewhere</button>
    </MemoryRouter>
  );
  return { onOpenAbout, button: screen.getByRole('button', { name: 'System menu' }) };
}

beforeEach(() => {
  useUIStore.setState({ theme: 'dark' });
});

describe('System menu @links:SRS-031', () => {
  it('@testing:T6 offers Settings, Release notes, About and the theme', () => {
    const { button } = renderMenu();
    expect(button.getAttribute('aria-haspopup')).toBe('menu');
    expect(button.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(button);

    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('menuitem', { name: 'Settings' }).getAttribute('href')).toBe('/settings');
    expect(screen.getByRole('menuitem', { name: 'Release notes' }).getAttribute('href')).toBe('/release-notes');
    expect(screen.getByRole('menuitem', { name: 'About this prototype' })).toBeTruthy();
    expect(screen.getByRole('menuitemradio', { name: 'Dark' }).getAttribute('aria-checked')).toBe('true');
  });

  it('opens About and closes', () => {
    const { button, onOpenAbout } = renderMenu();
    fireEvent.click(button);
    fireEvent.click(screen.getByRole('menuitem', { name: 'About this prototype' }));

    expect(onOpenAbout).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('sets the theme', () => {
    const { button } = renderMenu();
    fireEvent.click(button);
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Light' }));

    expect(useUIStore.getState().theme).toBe('light');
    expect(screen.getByRole('menuitemradio', { name: 'Light' }).getAttribute('aria-checked')).toBe('true');
  });

  it('opens with ArrowDown on the first item, moves with the arrows, and Escape returns focus', () => {
    const { button } = renderMenu();
    button.focus();
    fireEvent.keyDown(button, { key: 'ArrowDown' });

    const settings = screen.getByRole('menuitem', { name: 'Settings' });
    expect(document.activeElement).toBe(settings);

    fireEvent.keyDown(settings, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Release notes' }));
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(settings);
    fireEvent.keyDown(settings, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'Light' }));

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('closes on a click outside', () => {
    const { button } = renderMenu();
    fireEvent.click(button);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'elsewhere' }));

    expect(screen.queryByRole('menu')).toBeNull();
  });
});
