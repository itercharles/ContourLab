# CR-138 Implementation Plan

Plot the DVH of the structures shown and always offer the DVH view.

## Current State
- `FourthViewport.tsx` shows the 3D | DVH switch only while a dose is loaded.
- `doseStore.selectedStructureIds` holds the structures ticked in the dose panel or in the DVH view.
- `doseReview.ts` computes the selected structures and those of the goals. A structure edited while it is neither keeps its old result.

## Design
- The switch is always there. `DvhPlotNoDose.tsx` fills the DVH view without a dose: what is missing, and the doses of the study to load.
- The selection is removed. `isPlotted` (not hidden, has contours) decides for the plot, its list and the dose panel. The DVH list says how many structures are hidden.
- Goals are evaluated for hidden structures too, as before. They move above the statistics, which can now be long.
- A result whose contours changed while it was not needed is dropped.
- Body outlines are computed last, and results are transferred from the worker instead of copied.

## Changes Required
- `packages/shared-types`: `DvhResult.sortedDoseGy` and `cumulativeVolumeCc` become `Float64Array`.
- `core/dose/dvh.ts`, `dvhWorker.ts`, `doseReview.ts`, `core/store/doseStore.ts`.
- `components/dose/DosePanel.tsx`, `components/viewer/DvhPlot.tsx`, `DvhPlotTable.tsx`, `DvhPlotNoDose.tsx` (new), `FourthViewport.tsx`.
- DHF: SYS-025, SRS-059, SRS-061, SRS-062, SRS-063, SRS-069, SWDD-022, SWDD-023, SWDD-024, SWDD-027.

## Edge Cases & Constraints
- No structure shown: the plot says to show one in the structure list.
- Structure ids come from ROI numbers, so two structure sets can share them: the active set before and after a change is compared.
- A difference of two doses still has no DVH.

## Tests
- Component tests for the switch, the view without a dose, hiding and showing, and the panel.
- `doseReview.test.ts`: targets and their order; the structure edited while hidden (fails without the fix).
- End to end on the phantom: hide and show a structure, unload the dose and load it from the DVH view.
