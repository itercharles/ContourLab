# CR-118 Implementation Plan

Export structures with holes so that other systems keep the holes.

## Current State
- The workspace combines the contours of a slice with even-odd filling, so an inner contour is a hole. Subtraction, margins, the eraser and drawing make such rings.
- `rtstructExport.ts` writes every outline as `CLOSED_PLANAR`.
- DICOM PS3.3 C.8.8.6.3 (2026e) knows two representations of an excluded inner part: a single "keyhole" contour, or contours of type `CLOSEDPLANAR_XOR`. If one contour of an ROI has that type, all shall have it (C.8.8.6.1).

## Changes Required
- `core/structures/VolumeCalculator.ts`: `contoursOverlap(contours)`, true when contours on one slice are nested or cross.
- `core/structures/rtstructExport.ts`: the outlines of such a structure are written as `CLOSEDPLANAR_XOR`, all others as `CLOSED_PLANAR`.
- SRS-010 (T17, T18), SWDD-006, RISK-007 (new cause), one new RCM.

## Why XOR and not a keyhole
A keyhole turns two contours into one. The workspace would read it back as a single outline with a channel, and editing or comparing it would no longer see the hole. XOR keeps the contours as they are. Even-odd filling is the same operation, so the file says exactly what the workspace shows.

## Edge Cases & Constraints
- A system that does not support `CLOSEDPLANAR_XOR` may refuse the structure. That is noticed; a filled hole is not. Structures without holes are written as before, so only structures with holes are affected.
- Contours of another system that overlap as `CLOSED_PLANAR` are shown with even-odd filling today. They are written as shown.
- Contours kept as read (points, open lines, non-axial outlines) keep their type.
- Structure sets pushed earlier are not rewritten. Of the seven in the workstation's repository, none has a slice with a hole.

## Tests
- `rtstructRoundTrip.test.ts`: SRS-010 T17 and T18, writing a real file with dcmjs and reading the written file back.
