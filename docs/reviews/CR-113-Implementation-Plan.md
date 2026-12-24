# CR-113 Implementation Plan

Report a structure whose outline changed when two structure set versions are compared.

## Current State
`compareStructureSets()` marks a ROI as changed only when its volume differs by 0.1 cm³, its number of slices differs or its type differs.

| Case | Today |
|---|---|
| Moved or reshaped, same volume | Left out; "No ROI volume or slice-count differences detected" |
| Same number of slices, other positions | Left out |
| Two ROIs with the same name | Only the last one is compared |
| Uneven slice spacing | One volume uses each slice's thickness, the other the average, so the difference is wrong |
| Image set not loaded | The unknown volume difference is shown as 0.0 cc |

## Changes Required
- `core/structures/outlineDistance.ts` (new, MODULE-005): the largest distance from a point of either outline to the nearest edge of the other, over all contours of a slice.
- `core/structures/structureSetCompare.ts`: pair ROIs by name and order; compare slice positions, outlines, volume and type; leave an unknown volume difference undefined.
- `core/structures/volumeRefresh.ts`: `withVolumes()` computes the volumes of a structure set on its image set.
- `DicomRepoPanel.tsx`: both comparisons pass both sets through `withVolumes()`.
- `RtstructCompareSummary.tsx`: show the outline distance, a changed type and an unknown volume difference; name the limits when nothing differs.

## Edge Cases & Constraints
- Starting point, direction, contour order and extra points on an edge do not count as a change.
- A renamed ROI is still listed as one removed and one added.
- When two ROIs share a name and one of them is deleted, the rest are paired by order, so more than one row can be listed.
- The time grows with the square of the number of points. The hardest case tried, 1500 points on each of 200 slices moved outwards everywhere, took 3 s on a heavily loaded machine.

## Tests
- `structureSetCompare.test.ts`: SRS-015 T3 to T7. The new cases fail on the old code.
- `volumeRefresh.test.ts`: SRS-015 T7, equal sets on uneven slices.
- `DicomRepoPanel.test.tsx`: SRS-043 T7, SRS-015 T4 and T7 in the panel.
- `rtstruct-exchange.spec.ts` (end to end): a pushed structure set compared with the workspace differs in nothing; the text is the new one.
