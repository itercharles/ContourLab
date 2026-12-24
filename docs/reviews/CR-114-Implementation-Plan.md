# CR-114 Implementation Plan

Keep points, open lines and ROI types of other systems when a structure set is loaded and pushed.

## Current State
| In the file | After loading today | After a push today |
|---|---|---|
| Contour of one or two points (marker, isocentre) | Dropped without a word; the ROI is an empty OAR | Gone |
| Open line (`OPEN_PLANAR`, `OPEN_NONPLANAR`) | A closed outline with a volume | `CLOSED_PLANAR` |
| ROI type such as `MARKER`, `CAVITY`, or empty | OAR | `ORGAN` |
| Contour with incomplete coordinates | Dropped without a word | Gone |

One of the seven structure sets in the workstation's repository holds a `MARKER` ROI stored as one point.

## Changes Required
- `packages/shared-types`: `OtherContour`; `Structure` gains `otherContours`, `interpretedType` and `unreadableContours`, all optional.
- `core/structures/rtstructImport.ts`: sort each contour into outline, other or unreadable; keep an unknown type.
- `core/structures/rtstructExport.ts`: write the other contours and the kept type.
- `core/structures/rtstructOtherContent.ts` (new, MODULE-005): the wording for the panel and the notice.
- `core/structures/structureSetCompare.ts`, `RtstructCompareSummary.tsx`: a difference in points or lines counts as a change.
- `core/structures/rtssQuality.ts`, `contourQuality.ts`: such a structure is not empty.
- `core/structures/StructureSetManager.ts`: a duplicate holds the same content.
- `core/store/structureStore.ts`: a locked structure keeps its read type.
- `StructurePanel.tsx`: row, details, type and delete question. `DicomRepoPanel.tsx`: the notice after loading.

## Edge Cases & Constraints
- The points are not drawn in the views. The panel says so.
- An image reference is written only where one was read; none is worked out for a point.
- The coordinates stay as numbers, not 32-bit floats, so writing them back does not change them.
- A margin or boolean result is a new structure and takes over neither the points nor the read type.
- `CLOSEDPLANAR_XOR` is still read as a closed outline and written as `CLOSED_PLANAR`, which is how the software itself writes holes.
- Drafts stored before this change do not hold what was dropped then. Loading the version from the repository brings it back.
- Structure sets pushed before this change stay as they are.

## Tests
- `rtstructOtherContent.test.ts`: SRS-074 T1 to T4, T7, T8 with the real dcmjs.
- `structureSetCompare.test.ts`: SRS-015 T8.
- `StructurePanel.test.tsx`: SRS-074 T3, T5. `DicomRepoPanel.test.tsx`: SRS-074 T6, T7.
- The new cases fail on the old code.
