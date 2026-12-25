# CR-127 Implementation Plan

Draw sagittal and coronal contours on the rows of their own image on an uneven series.

## Current State
- `computeSliceSlabs` gives each contour the rows half-way to its neighbours. On a series with added planes (CR-125) a row half-way between two slices goes to the contour above, while the image on it is that of the slice below.
- The last slice of a structure gets one row, though several rows may show its image.

## Changes Required
- `contourMaskReslice.ts`: share out image slices, then take all rows that show them.
- DHF: SRS-012 (T7), SWDD-016.

## Edge Cases & Constraints
- A series with even spacing has no added planes and is drawn as before.
- Feet-first series count rows downwards; the rows of a slice are still next to each other.
- Slices left out between two contours are still shared between them, as before.
- Sagittal and coronal edits use the same slabs and are still written to image slices only.

## Tests
- Sections and a brush edit on slices at 0, 1, 2, 4 and 6 mm, in both directions. Seven of the fourteen fail on the old code.
