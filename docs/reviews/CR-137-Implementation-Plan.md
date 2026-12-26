# CR-137 Implementation Plan

Maximize the 3D and DVH views from the right-click menu.

## Current State
- The 3D view and the DVH share the fourth quadrant (`FourthViewport.tsx`), which has an Enlarge / Four views button.
- The axial, sagittal and coronal views are maximized from a right-click menu (`ViewportContextMenu.tsx`).

## Design
- Remove the button. A right-click anywhere on the fourth view, whichever of the two it shows, opens the same menu with Maximize View or Restore View.
- Escape and a change of image set restore the four views as before.

## Changes Required
- `FourthViewport.tsx`: no button; `onContextMenu` on its outer element. `ViewportContextMenu.tsx`: takes the fourth view too.
- DHF: SRS-018 (T6), SRS-019 (T4), SWDD-010.

## Edge Cases & Constraints
- The 3D interactor does not use the right mouse button, so rotating, panning and zooming are unchanged.
- The large DVH view lists more statistics; it is now reached through the menu.

## Tests
- Component tests for the menu and for maximize and restore, with 3D and with DVH.
- One end-to-end test on the phantom with a real right-click on both.
