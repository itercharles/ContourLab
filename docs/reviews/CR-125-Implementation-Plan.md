# CR-125 Implementation Plan

Show every image of an unevenly spaced series at its own position.

## Current State
- Cornerstone lays the slices of a volume on evenly spaced planes. With changing spacing an image stands away from its position, by up to 36 mm on series in use.
- `ContourOverlay` finds the slice by the position of the plane, not by the image on it. Contours are so shown on, and edits go to, another slice than the one seen.
- The warning names the difference of the spacings as the largest error.

## Changes Required
- `sliceGrid.ts` (new): the coarsest even grid with a plane at every slice, and one rule for the nearest slice.
- `VolumeBuilder.ts`: image ids for all planes; added planes show the nearest image again. `Volume.planeSlicePositions` (shared types).
- `seriesGeometry.ts`: a true warning, and a refusal when slices cannot be told apart.
- `ContourOverlay.tsx`: the slice by the same rule; half the real spacing as tolerance.
- `threeDGeometry.ts`: a contour fills every plane that shows its slice.
- DHF: SRS-001 (T5), SRS-012 (T5, T6), SRS-028 (T7), SWDD-002, SWDD-003, SWDD-011, RCM-007.

## Edge Cases & Constraints
- Refusing such series was considered and not chosen: they are in use, and shown rightly they are safe to contour.
- An even series is loaded exactly as before.
- Added planes are retrieved again from the repository, so loading takes longer in proportion.
- Scrolling through a wide gap shows the same image on several planes. An edit there goes to the slice of that image.
- Stored structure sets are not changed. Contours drawn on such a series before this change may lie on another slice than intended, and have to be checked by the user.

## Tests
- Unit tests for the grid, the volume builder, the warning, the slice of the axial view and the 3D mask.
- Checked once in Chrome against a scratch Orthanc with 21 slices, 2.5 mm and then 5 mm apart: before, 25 of 90 scroll positions showed another slice than the one edits went to, up to 12 mm away; after, none, and every plane held the voxels of the right image.
