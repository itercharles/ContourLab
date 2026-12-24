# CR-115 Implementation Plan

Check contour quality slice by slice and against the image slices.

## Current State
`analyzeContourQuality()` sorts the contours by position and compares each with the next one. Contours of the same slice are compared with each other, so a ring or a structure in several parts gives an area or centroid jump on every slice. Gaps are judged by the average spacing of the image set.

Measured with the application's code on the seven structure sets in the workstation's repository:

| | Before | After |
|---|---|---|
| Area and centroid jumps | 2088 | 4 |
| Gaps, image set with 2.5 mm and 5 mm spacing | 21 | 0 |
| Gaps, the other six image sets | 0 | 0 |

The four that are left are changes from one slice to the next.

## Changes Required
- `core/structures/VolumeCalculator.ts`: `contoursBySlice()` and `sliceRegion()` (area and centroid with even-odd filling), used by `computeVolume()` too.
- `core/structures/contourQuality.ts`: compare slices; find gaps from the image slices when their positions are known.
- `StructurePanel.tsx`: pass the positions of the image slices.
- SWDD-009 described an earlier volume calculation (no holes, one thickness, another function name). It is brought up to date.

## Edge Cases & Constraints
- A contour is assigned to the nearest image slice, so contours that lie a little off the images do not give gaps.
- Without image positions the gap rule is the one from before.
- Open, degenerate and out-of-bounds contours are still checked one by one.
- The limits (ratio 3, 50 mm², 20 mm) do not change.
- The area is taken relative to the first point of a polygon. Volumes agree with the earlier formula; the existing volume tests are unchanged.

## Tests
- `contourQuality.test.ts`: SRS-013 T8 to T10. They fail on the old code.
- `StructurePanel.test.tsx`: SRS-013 T10, the panel passes the image positions.
