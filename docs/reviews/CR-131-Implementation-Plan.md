# CR-131 Implementation Plan

Close the 3D surface of a structure that reaches the first or last image.

## Current State
- `buildStructureMaskVolume` cuts the mask at the edge of the images. Marching cubes makes no surface where the grid ends, so the structure stays open there.

## Changes Required
- `threeDGeometry.ts`: `withEmptyBorder`, one empty voxel on every side of a mask.
- `threeDScene.ts`: use it before marching cubes.
- DHF: SRS-028 (T9), SWDD-011.

## Edge Cases & Constraints
- The border is added after the mask is built, so the mask and its tests stay as they are.
- The origin moves by one voxel along the direction of each axis, so feet-first series are right too.
- The closed end lies half a voxel past the last slice, as at any other end of a structure.
- The CT surface is left open at the ends of the images: the patient goes on there.

## Tests
- The real marching cubes filter, with edges counted, on structures at the ends and sides of the images. All three cases fail without the border.
- Seen in Chrome from above and tilted, before and after: an empty tube became a closed body.
