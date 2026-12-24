# CR-123 Implementation Plan

Show a measurement only on the plane it was placed on, and remove one at a time.

## Current State
- `ContourOverlay` projects the points of every measurement of its view, whatever plane is shown. A HU value or distance is so drawn over other anatomy.
- All three overlays hear Delete, Backspace and Escape, and each removes its selected or latest measurement. Escape during a measurement in one view removes measurements in the others. There is no undo.

## Changes Required
- `ContourOverlay.tsx`: `shownMeasurements` holds those with a point within half a voxel of the plane shown; only these are drawn and can be removed. `isViewInUse` (maximised view, else active view, else axial) lets one view act on the keys. A draft is dropped when its view is left.
- DHF: SRS-041 (T7 to T9), SWDD-020, new RISK-014 and RCM-032.

## Edge Cases & Constraints
- A measurement between two planes is shown on each plane that holds one of its points. Its value is the distance in space, as before.
- The storage format does not change. A restored measurement is seen once its slice is shown.
- When no measurement is shown, the keys remove nothing and the status line says so.
- The estimates of RISK-014 are the agent's and were not reviewed by a clinical expert.

## Tests
- `ContourOverlayMeasure.test.tsx` mounts the three views together; its 12 tests fail on the old code.
- Checked once by hand-written script in Chrome with the phantom series: in each view a HU value disappears when scrolling away and comes back on its plane, and one Delete removes the one of the view in use.
