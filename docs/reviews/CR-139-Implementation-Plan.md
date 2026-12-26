# CR-139 Implementation Plan

Take the buttons off the 3D view and put its settings in the right-click menu.

## Current State
- `ThreeDToolbar.tsx` is a row of 6 direction, 4 rotation, 3 CT surface, reset and refresh buttons and an isodose list above the picture.
- Dragging turns the picture already. The orientation markers only show.
- A right-click offers Maximize View only.

## Reference
Vendors differ, and no public manual page on the 3D view of Eclipse or RayStation was found. Two public ones: the Siemens RT Image Suite chooses the direction at an orientation cube with a menu; 3D Slicer hides the settings of its 3D view in a panel until asked for. Common to both: no permanent row of buttons.

## Design
- Nothing stands above the picture but the 3D | DVH switch, with a short hint how to turn it and where the options are.
- Turning: drag, or the arrow keys when the view has the focus. The rotation buttons go.
- Direction: click a letter of the orientation markers. All six are in the menu too, since an axis seen end-on shows one letter only.
- Menu of the 3D view: Maximize View, View from, CT surface, Isodose surface, Reset view, Refresh 3D. A choice closes the menu; Escape closes it without restoring a maximized view.
- The isodose level shown is named in the status line, with its colour.
- The menu stays inside the window.
- Found on the way: an image without a surface counted as framed, so the structures loaded after it were not. The scene is framed when it first has an extent.

## Changes Required
- `ThreeDMenu.tsx` replaces `ThreeDToolbar.tsx`; `ThreeDViewport.tsx`, `ThreeDOrientationMarkers.tsx`, `ViewportContextMenu.tsx`, `FourthViewport.tsx`, `threeDScene.ts`.
- DHF: SYS-014, SYS-022, SRS-018, SRS-028, SRS-046, SWDD-010, SWDD-011.

## Edge Cases & Constraints
- No series or a failed view: directions and reset are disabled; Refresh stays.
- Bone takes a moment to build: the menu closes first.
- Arrow keys act only while the view has the focus, so they keep their use elsewhere.

## Tests
- Component tests for the menu, letters, arrow keys and position; a scene test for the framing.
- End to end: isodose, letters and directions on the phantom with a real mouse, and the whole menu inside the window.
