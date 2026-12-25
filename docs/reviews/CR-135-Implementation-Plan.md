# CR-135 Implementation Plan

Redesign the DVH view.

## Current State
- `DvhPlot.tsx` is a 400 x 300 drawing scaled into the fourth quadrant. It cannot be enlarged.
- Only the nearest curve can be read. Structures, statistics and goals are in the dose panel.

## Design
The layout follows what planning systems commonly do. Vendor manuals are not public, so no particular product was copied.
- Plot at the size of its container, with a dose cursor. A click keeps the dose.
- List of structures beside the plot: tick box, colour, volume at the dose read.
- Enlarged, the plot fills the work area and the list below it shows all statistics.
- Clinical goals as triangles on the plot: up for at least, down for at most. Filled is a pass, a red cross a fail, hollow is not evaluated.
- Gy or percent for the dose, percent or cm3 for the volume.

## Changes Required
- `DvhPlot.tsx`, `DvhPlotChart.tsx` (new), `DvhPlotTable.tsx` (new), `dvhGoalMarkers.ts` (new), `FourthViewport.tsx`.
- `uiStore.ts`: the fourth view can be the maximized one. `doseStore.ts`: dose unit of the DVH.
- DHF: SRS-019 (T4), SRS-062 (T5 to T8), SWDD-023, RCM-022.

## Edge Cases & Constraints
- The volumes in the list come from the samples, not from the plotted curve.
- Enlarging the fourth view blocks the slice actions, as enlarging the sagittal view does.
- Not in this CR: differential DVH, curves of two doses in one plot, export. The 3D view follows in its own CR.

## Tests
- Component tests for reading, ticking, highlighting, units, goals and the large view; unit tests for goal positions.
- Looked at in Chrome with a synthetic plan.
