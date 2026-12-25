# CR-126 Implementation Plan

Show large structures solid in the 3D view.

## Current State
- `chooseStructureMaskStride` picks a grid two to four times coarser for a structure above a million voxels.
- `buildStructureMaskVolume` puts all contours that round to one plane together. `classifySlicePolygons` then takes the outline of one slice as a hole in the next.

## Changes Required
- `threeDGeometry.ts`: keep each contour's distance to the slice its plane stands for, and fill the contours of the nearest slice only.
- DHF: SRS-028 (T8), SWDD-011.

## Edge Cases & Constraints
- At full resolution one slice falls on one plane, so nothing changes there.
- Joining the areas of all slices on a plane was considered and not chosen: it closes small holes and makes the structure larger.
- On a coarser grid the contours of the other slices are not drawn, so fine detail is lost, as with the CT surface.
- Display only: volumes, DVH, contours and export do not use this mask.

## Tests
- Filled volume at strides 1 to 4 for a solid body, a ring and an uneven series. The cases with strides 2 and 4, and the uneven one, fail on the old code.
