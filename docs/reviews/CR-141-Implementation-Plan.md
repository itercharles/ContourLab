# CR-141 Implementation Plan

Keep the views free of controls and see the patient from the front in 3D.

## Current State
- The axial view carries a menu of the structures, which the structure panel lists already.
- The fourth view has two rows of controls above the DVH and a hint above the 3D picture.
- The 3D view opens from above the head, its surfaces show the steps of the voxels and slices, and a status line lies on the picture.

## Reference
Public screenshots of Eclipse and RayStation: the choice of 3D, DVH and BEV stands as tabs in the title bar of the pane; the structures are chosen only in their list at the side; the 3D view shows the patient from the front and has no buttons; units are not on the plot's toolbar.

## Design
- Axial view: no menu. The status bar names the active structure with its colour, and says when it is locked or when there is none.
- Fourth view: one title strip of 22 px with the tabs 3D and DVH. Nothing else above the picture.
- DVH: the units of both axes and "Clear ... Gy line" are in the right-click menu. The line that names incomplete structures stays, because a curve cannot tell it.
- 3D: opens and resets to the view from the front. The surfaces of the structures are smoothed for display with a windowed sinc filter, which keeps the volume. The picture shows no state text but an error and the isodose level chosen.
- The BEV tab with control points comes in the next CR.

## Changes Required
- Removed `ActiveStructureLabel.tsx`; new `DvhMenu.tsx`, `smoothSurface.ts`; changed `StatusBar.tsx`, `FourthViewport.tsx`, `DvhPlot.tsx`, `ThreeDMenu.tsx`, `ThreeDViewport.tsx`, `threeDScene.ts`.
- DHF: SYS-014, SRS-018, SRS-028, SRS-037, SRS-053, SRS-062, RCM-022, SWDD-004, SWDD-010, SWDD-011, SWDD-021, SWDD-023, MODULE-003, MODULE-004, MODULE-011.

## Edge Cases & Constraints
- A smoothed surface is not the contour: only the 3D picture uses it. Contours, volumes and DVHs come from the contours as before.
- A thin structure must not shrink away: tested on a nerve 4 mm wide.
- Creating a structure: the "+" of the structure panel, or the card that opens when a drawing tool is chosen with no active structure.

## Tests
- Status bar for an active, a locked and no structure; no button on the DVH view but the tabs; the menu sets the units and clears the line.
- Volume, point movement and angles between faces of the smoothed surfaces of a ball, a cord and a nerve.
- Camera direction on reset and first framing.
