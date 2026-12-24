# CR-122 Implementation Plan

Delete clears only the axial slice shown, and contour review reaches every slice.

## Current State
- The axial, sagittal and coronal `ContourOverlay` each listen for keys on the window. None of them asks for the axial orientation before Delete removes contours, so the sagittal and coronal ones remove the contours of the slice at their centre. Nothing tells the user.
- With a measurement tool active, a view without a measurement goes on to the contours. This also happens in the QA stage.
- `ContourEngine.deleteContourOnSlice()` compares positions exactly. An outline and its hole can differ by rounding, because the import averages z over the points; then one of them stays.
- `findAdjacentReviewSlice()` compares a contour position with the camera position exactly. When the contours lie a rounding error above the images, Next stays on the slice shown; when they lie below, Previous does.

## Changes Required
- `sliceActions.ts`: `sliceActionBlock()` gives the reason why the slice actions are not available (moved from `ToolRail.tsx`). `clearCurrentSlice()` deletes through `ContourEngine.deleteContourOnSlice()`.
- `ContourEngine.ts`: `deleteContourOnSlice()` takes the test for "on this slice" from its caller; undo puts back the list as it was.
- `ContourOverlay.tsx`: only the axial view handles Delete for contours, only for a contour tool other than Edit contour, and it runs Clear slice.
- `contourReview.ts`: positions within 0.01 mm are one slice; next and previous compare the images the slices lie on.
- DHF: SRS-055 (T5 to T7), SRS-011 (T6, T7), SWDD-004, SWDD-021, RISK-007 (cause), RCM-019.

## Edge Cases & Constraints
- With the sagittal or coronal view active, Delete used to remove contours. It now changes nothing and says why, like the Clear slice button.
- The estimates of RISK-007 stay.

## Evidence
All seven structure sets in the repository of the workstation, every contour slice in both directions: one set had 174 of 348 steps that did not move. After the change every one of the 2432 steps goes to the neighbouring contour slice.

## Tests
`ContourOverlayDelete.test.tsx` mounts the three views together. `contourReview.test.ts` covers offsets above and below the images. `ContourEngine.test.ts` covers the undo.
