# CR-140 Implementation Plan

Show the structures and the isodose legend in one place each.

## Current State
- Beside the DVH curves stands a list of the structures plotted, 192 px wide. The structure panel, whose eye decides what is plotted (CR-138), lists them already.
- Each of the three planar views carries the same isodose legend and covers its image with it.

## Design
- DVH view at its normal size: no list. The curves take the width of the view. A curve is named by pointing at it, and its colour is that of the structure panel.
- What a curve cannot tell is said in one line under the plot, only when there is something to say: recomputing, an error, outside the dose, incomplete with the share outside.
- DVH view filling the work area: the table of statistics stays under the curves, with the volume at the dose read.
- The isodose legend is given once, at the top of the dose panel, and stays in sight while that panel scrolls.
- With the side panel closed the lines would have no key, so one view shows the legend: the one that fills the work area, or else the axial view.
- The dose under the cursor stays on each view, with its unit.

## Changes Required
- `components/dose/DoseLegend.tsx` (new, taken out of `DoseLayer.tsx`), `DosePanel.tsx`, `DoseLayer.tsx`, `ImageViewer.tsx`, `DvhPlot.tsx`, `DvhPlotTable.tsx`; `DvhPlotChart.tsx` measures its box before the first paint.
- DHF: SRS-060, SRS-062, SWDD-022, SWDD-023, SWDD-027.

## Edge Cases & Constraints
- A difference of two doses has its own legend, or the sentence that there is no difference, in the same place.
- Long notes are cut at the width of the view; the whole text is in the tooltip and in the dose panel.

## Tests
- Component tests: no table and the notes at normal size, the table when large; one legend, in the panel or on the one view told to.
- End to end on the phantom: one legend on the page for a dose, a sum and a difference, and no table beside the curves.
