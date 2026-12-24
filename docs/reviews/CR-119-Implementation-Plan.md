# CR-119 Implementation Plan

Match contours to structures by ROI number without guessing.

## Current State
`importRtstructDataset()` takes `toNumber(ROINumber) || index + 1`. A number of 0 counts as missing and is replaced by the position. Reproduced with the application's code, three structures with their own outline and type:

| ROI numbers in the file | First structure gets |
|---|---|
| 1, 2, 3 | its own outline and type |
| 0, 1, 2 | outline and type of the second one, and the same internal id |
| missing, 1, 2 | the same |
| 1, 1, 2 | the same |

Contours of one structure in two items: only the last item is kept. Contours for an unlisted number: dropped without a word.

All seven structure sets in the workstation's repository number their structures from 1.

## Changes Required
- `core/structures/rtstructImport.ts`: `roiNumber()` accepts every whole number, as a number or as text, and nothing else. The import checks the numbers before it builds a structure and throws `RtstructImportError` when one is missing, repeated or not listed. Items for the same structure are joined.
- No change in `DicomRepoPanel.tsx`: a failed load already shows the message, and keeps the structures in the workspace.
- New: SRS-075, RISK-013, RCM-031. Changed: SWDD-006, and the list of risks in the development plan.

## Why refuse
ROI Number is a required, unique attribute (PS3.3 C.8.8.5). Without it, or with it twice, any choice may give a target the outline of an organ. A refused file is noticed; a wrong outline may not be.

## Edge Cases & Constraints
- An item for an unlisted number that holds no contours is ignored. Nothing is lost.
- A type (observation) for an unlisted number is ignored too.
- Several observations for one structure are allowed by DICOM; the last one counts, as before.
- The export numbers the structures from 1, as before.
- Structures loaded before this change stay as they are in local drafts. Loading the version from the repository again reads it correctly.

## Tests
- `rtstructImport.test.ts`: SRS-075 T1 to T3.
- `structureSetLoading.test.tsx`: SRS-075 T4.
