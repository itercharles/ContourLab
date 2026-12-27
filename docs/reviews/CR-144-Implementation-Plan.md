# CR-144 Implementation Plan

Plot the DVHs of two doses together.

## Current State
- Two doses can be loaded (CR-071). The DVH, the statistics and the goals read the dose shown, so two plans are compared by switching and remembering.
- The DVH worker holds one grid.

## Reference
A RaySearch white paper draws two plans in one DVH with solid and dotted lines, and papers use solid and dashed ones, in the colour of the structure. No live screen of a plan comparison in a planning system was seen.

## Design
- **No switch.** Loading a second dose starts the comparison, removing it ends it.
- **Line style names the dose**: the first solid, the second dotted, whichever is on the images. Dashed keeps its meaning, incomplete; an incomplete structure of the second dose is dash-dotted.
- **Statistics**: a row for each dose under each structure.
- **Goals** stay with the dose shown, and the list now names it.
- **Doses that are not alike** are not compared, by the rule that already refuses to combine them, with the reason under the plot.
- **One worker for each dose**, so both are computed at the same time and no worker swaps grids.

## Changes Required
- New: `core/dose/dvhComparison.ts`. Changed: `doseReview.ts` (one lane for each dose), `doseCombine.ts` (rule shared), `doseStore.ts` (`comparedDvh`), `DvhPlot.tsx`, `DvhPlotChart.tsx`, `DvhPlotTable.tsx`, `ClinicalGoalsSection.tsx`, `PlanStagePanel.tsx`.
- DHF: new SRS-079; changed CRS-017, SYS-029, SRS-062, SWDD-023, SWDD-027, SWDD-029, RISK-012, RCM-026.

## Edge Cases & Constraints
- In percent both doses refer to the one reference dose, which the axis and the statistics name.
- A structure may be incomplete in one dose only; the mark stands with that dose.
- A sum shows its own curves only, a difference none.
- Changing the dose shown computes both again, as it did for one.
- Two results for each structure are held, so memory for a body outline doubles while comparing.

## Tests
- Each dose has the values of its own grid, after switching, editing and hiding.
- Line styles, names, rows, incomplete marks, goals and refusals.
- End to end on the phantom with a second grid, a partial grid and a beam dose.
