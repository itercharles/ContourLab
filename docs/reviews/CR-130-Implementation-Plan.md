# CR-130 Implementation Plan

Apply a margin in all directions, also above and below.

## Current State
- `computeMarginContoursForStructure` grows or shrinks the mask of each drawn slice with a disc. Slices without a contour are left out, so nothing is added above or below.
- The new structure is named "PTV +5mm" and nothing says that the margin is missing at the ends.

## Changes Required
- `MarginContourEngine.ts`: a margin in three dimensions. A source slice at a distance d reaches sqrt(margin² - d²) into the plane of another slice. The result also tells what was added, removed, undrawn and cut off.
- `InterpolationEngine.ts`: export its exact distance transform.
- `StructurePanel.tsx`: say that the margin goes in all directions, and how far it went.
- DHF: SRS-014 (T8, T13, T14), SWDD-006, SWDD-016, RISK-006, RCM-008.

## Edge Cases & Constraints
- Distances run between voxel centres in all three directions, as they did within a slice. A margin smaller than the slice distance so adds no slice, and the user is told. Rounding up to a whole slice was considered and not chosen: 3 mm would become 5 mm.
- Slices left out between two drawn ones count as empty, as they do for the volume and the DVH. The user is told, and can interpolate first.
- Past the images nothing is known. A grown structure is cut off there and the user is told; a shrunk one loses its end slices, as at any other end.
- True slice positions are used, so uneven spacing is right too.
- Contours on slices that match no image are kept as they are (SRS-014 T8).
- Structures made before this change are not changed. They have a margin within slices only.
- An in-plane margin is no longer offered. No requirement asks for one.

## Tests
- Compared voxel by voxel with the definition, on even and changing spacing, growing and shrinking, with a hole and a step. Nine of the ten new engine tests, and the panel test, fail on the old code.
- Tried in Chrome on 21 slices, 2.5 and 5 mm apart: +5 mm added 2 slices below and 1 above, and the sagittal and coronal views show the margin at both ends.
