import { useUIStore } from '../../core/store/uiStore';
import StructurePanel from '../structures/StructurePanel';
import DosePanel from '../dose/DosePanel';

export default function RightSidebar() {
  const rightSidebarOpen = useUIStore((s) => s.rightSidebarOpen);

  return (
    <div className="flex h-full min-w-0 flex-col bg-[var(--color-surface)]">
      {rightSidebarOpen && <StructurePanel />}
      {rightSidebarOpen && <DosePanel />}
    </div>
  );
}
