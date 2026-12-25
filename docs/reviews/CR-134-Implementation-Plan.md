# CR-134 Implementation Plan

Combine and edit outlines as drawn instead of on the pixels of the image.

## Current State
- CR-133 keeps the pieces an edit does not reach. A piece it does reach is still redrawn along the pixels all the way round.
- A ring 1 mm wide falls into 34 pieces when its rim is touched. A brush of 1.2 mm paints nothing.

## Changes Required
- `sliceOutlineClip.ts` (new): union, intersection and difference of even-odd outlines, on whole steps of 1/4096 voxel.
- `sliceClip.ts` (new): the same for the contours of a slice, the area of a sweep, and the edge of the image.
- `BooleanContourEngine.ts`, `sliceEdit.ts`: use them. `slicePieces.ts` is left for the plane edits.
- DHF: SRS-008 (T8), SRS-014 (T18), SRS-058 (T8), SWDD-016, RISK-006, RCM-008.

## Edge Cases & Constraints
- Outlines that share edges or corners are normal here, because earlier edits left outlines on the pixel grid.
- Two outlines of one structure that cross each other are redrawn together when the slice is edited.
- Loops narrower than 0.1 voxel are left out, so that nearly equal outlines leave no shreds.
- Edits in the sagittal and coronal views, margin and interpolation stay on the grid.
- No new library. The reason is in SWDD-016.
- Contours changed by earlier edits are not restored.

## Tests
- 10 of the first 15 new tests fail on the old engines.
- Random outlines are compared with the definition, 600 rounds in the test suite. 48 000 rounds were run once while developing, without a difference.
- 60 slices of 512 x 512 with pixel-traced outlines take 0.12 s; a stroke of 400 mm takes 0.05 s.
