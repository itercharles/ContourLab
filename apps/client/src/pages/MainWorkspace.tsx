import { useEffect } from 'react';
import { cornerstoneInit } from '../core/rendering/cornerstoneInit';
import { installUndoHistoryReset, installUndoRedoKeyHandler } from '../core/contouring/UndoRedoManager';
import { installViewerShortcutHandler } from '../core/input/viewerShortcuts';
import { installDoseReview } from '../core/dose/doseReview';
import { installVolumeRefresh } from '../core/structures/volumeRefresh';
import { installMeasurementPersistence } from '../core/measurement/measurementPersistence';
import WorkspaceLayout from '../components/layout/WorkspaceLayout';

export default function MainWorkspace() {
  useEffect(() => {
    cornerstoneInit().catch((err) => {
      console.error('Cornerstone3D initialization failed:', err);
    });
  }, []);

  useEffect(() => {
    const cleanup = installUndoRedoKeyHandler();
    return cleanup;
  }, []);

  useEffect(() => installUndoHistoryReset(), []);

  useEffect(() => installVolumeRefresh(), []);
  useEffect(() => installDoseReview(), []);

  useEffect(() => installMeasurementPersistence(), []);

  useEffect(() => {
    const cleanup = installViewerShortcutHandler();
    return cleanup;
  }, []);

  return <WorkspaceLayout />;
}
