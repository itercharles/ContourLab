# CR-133 Implementation Plan

Leave the pieces an edit does not reach as they were drawn.

## Current State
- The boolean, slice and plane edits turn all contours of a slice into a mask and trace the whole mask again. Pieces that the edit does not reach are coarsened to the pixels; what is thinner than a pixel is lost.
- The mask is filled by testing each pixel against each edge. 60 slices of a large structure take 7.7 s.

## Changes Required
- `slicePieces.ts` (new): group the contours of a slice, and trace only the groups an edit reaches.
- `BooleanContourEngine.ts`, `sliceEdit.ts`, `planeEdit.ts`: use it.
- `sliceMask.ts`: fill the mask row by row.
- DHF: SRS-014 (T17), SRS-050 (T11), SRS-058 (T7), SWDD-016, RISK-006, RCM-008.

## Edge Cases & Constraints
- A piece that is reached is redrawn along the pixels, as before. A thin ring that is cut can still fall apart. This needs edits on the outlines themselves and is not part of this CR.
- A piece that fills no pixel is removed when it is covered altogether, so it can be erased and subtracted.
- A piece inside the hole of another one is in its group, and is redrawn with it.
- A plane edit can start from the contours of a neighbouring slice. Pieces taken over from there get the position and image of the new slice.
- Margin and interpolation make new shapes and still follow the pixels.

## Tests
- 11 of the first 13 new tests fail on the old engines.
- The new filling was compared with the old one on 4000 pairs of random outlines, with no difference. A smaller comparison with the definition stays in the tests.
- 60 slices of 512 x 512: 0.1 s instead of 7.7 s.
