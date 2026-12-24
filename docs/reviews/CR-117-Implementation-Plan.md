# CR-117 Implementation Plan

Keep closed contours that do not lie on an axial slice out of the volume and the views.

## Current State
`sortContours()` in `rtstructImport.ts` reads every closed contour of three or more points as an outline on the slice at the average z of its points. Reproduced with the application's code:

| Three square contours, 5 mm apart | Slices | Volume | Quality warnings |
|---|---|---|---|
| Sagittal | 1 | 0.0 cc | degenerate contour |
| Oblique, 45 degrees | 1 | 1.0 cc | none |

All 2453 contours in the workstation's repository are flat (z spread 0), so none is affected.

## Changes Required
- `core/structures/rtstructImport.ts`: `liesOnAxialSlice(points)`. A closed contour that fails it goes to `Structure.otherContours`, which CR-114 introduced: kept as read, written back unchanged, not drawn and not counted.
- `core/structures/rtstructOtherContent.ts`: name them "non-axial outline"; the notice after loading mentions them.
- `RtstructCompareSummary.tsx`: the text for a difference in such contours covers them.
- SRS-074 (T9, T10), SRS-015 (the comparison names these contours too), SWDD-006. RISK-003 (wrong volume) gains this cause, and RCM-029 now controls it too.

## The limit
An outline is axial when the z spread of its points is at most 0.045 times its largest width in x or y, or at most 0.1 mm. 0.045 is the tilt (2.6 degrees) up to which `seriesGeometry.ts` accepts an image series as axial; outlines drawn on such a series must stay editable. 0.1 mm covers rounded coordinates of small outlines.

## Edge Cases & Constraints
- They are not converted to axial outlines. That would be new geometry that nobody has checked.
- An outline tilted by less than the limit is read as before.
- Local drafts saved before this change keep what they hold.
- A structure with axial and other outlines shows the volume of the axial ones, and the details say that the rest is not in the volume.

## Tests
- `rtstructOtherContent.test.ts`: SRS-074 T9 and T10.
- `DicomRepoPanel` and `StructurePanel` already test the notice and the details for `otherContours`.
- `structureSetCompare.test.ts`: SRS-015 T8, a moved non-axial outline.
