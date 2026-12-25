# CR-136 Implementation Plan

Redesign the 3D view.

## Current State
- `ThreeDViewport.tsx` lays a block of word buttons over the picture.
- A body outline is as opaque as a target. The CT is skin or hidden. Dose and beams are not shown.
- Without structures the camera is never set, so the view is black.

## Design
The layout follows what planning systems commonly do. Vendor manuals are not public, so no particular product was copied.
- One row of controls above the picture: six directions, rotation, reset, CT (off, skin, bone), isodose level, refresh.
- EXTERNAL structures at opacity 0.15.
- One isodose surface at a time, at the dose and in the colour of the planar views.
- Beam axes with names and isocenter over the picture, from the same computation as the planar views, shown and hidden with them.

## Changes Required
- `threeDScene.ts`, `threeDDose.ts` (new), `ThreeDViewport.tsx`, `ThreeDToolbar.tsx` (new), `ThreeDBeams.tsx` (new), `ThreeDOrientationMarkers.tsx` (position).
- DHF: SYS-014 (T5), SYS-028 (T7), SRS-028 (T10 to T12), SRS-066 (T6), SWDD-011, RCM-021, RCM-025.

## Edge Cases & Constraints
- Dose grids may be stored with reversed directions, decreasing offsets or uneven frames: points are placed one by one from voxel indices.
- At the edge of the dose grid the surface is left open, because the dose beyond it is unknown.
- Beams are drawn on top of anatomy, and only the central axis: the plan summary holds no field shapes.
- Not in this CR: several isodose surfaces at once, field outlines, clipping planes, smoothing of structure surfaces.

## Tests
- Every point of the isodose surface against the interpolated dose on four kinds of grid.
- Component and scene tests; two end-to-end tests on the phantom with its plan and dose.
- Looked at in Chrome with a synthetic plan.
