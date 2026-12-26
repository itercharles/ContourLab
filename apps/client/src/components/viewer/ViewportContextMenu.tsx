import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { MaximizableView } from '../../core/store/uiStore';

export const MENU_ITEM = 'w-full px-3 py-1 text-left text-xs text-gray-200 hover:bg-gray-700 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500';

interface ViewportContextMenuProps {
  orientation: MaximizableView;
  isMaximized: boolean;
  onMaximize: (viewport: MaximizableView | null) => void;
  x: number;
  y: number;
  onClose: () => void;
  /** Further choices of the view; choosing one closes the menu. */
  children?: ReactNode;
}

export default function ViewportContextMenu({
  orientation,
  isMaximized,
  onMaximize,
  x,
  y,
  onClose,
  children,
}: ViewportContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [adjustedPos, setAdjustedPos] = useState({ x, y });

  // Before the first paint, so the menu is never seen reaching past the window.
  useLayoutEffect(() => {
    if (!menuRef.current) return;
    const { width, height } = menuRef.current.getBoundingClientRect();
    setAdjustedPos({
      x: Math.max(0, Math.min(x, window.innerWidth - width)),
      y: Math.max(0, Math.min(y, window.innerHeight - height)),
    });
  }, [x, y]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    // Escape closes the menu only; without the menu it restores a maximized view.
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEscape, true);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEscape, true);
    };
  }, [onClose]);

  const handleMaximizeClick = () => {
    onMaximize(isMaximized ? null : orientation);
    onClose();
  };

  return (
    <div
      ref={menuRef}
      className="fixed z-50 rounded border border-gray-700 bg-gray-800 text-xs text-gray-200"
      style={{
        left: `${adjustedPos.x}px`,
        top: `${adjustedPos.y}px`,
      }}
    >
      <button type="button" onClick={handleMaximizeClick} className={`${MENU_ITEM} py-1.5`}>
        {isMaximized ? 'Restore View' : 'Maximize View'}
      </button>
      {children ? <div onClick={(e) => { if ((e.target as Element).closest('button')) onClose(); }}>{children}</div> : null}
    </div>
  );
}
