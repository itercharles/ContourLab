# CR-110 Implementation Plan

Keep late results and unfinished work of one image set away from the next one.

## Current State
CR-109 was found by chance. This CR is the result of looking for more defects of its kind: all state, caches, undo records, drafts, requests in progress and exports that belong to a patient, study, image set, structure set or dose. Two facts make a mix-up silent: structures have the id `roi-<number>` in every structure set, and two patients can have slices at the same positions.

| # | Found | Requirement |
|---|---|---|
| 1 | Images of the earlier patient land on the views late; contours can be drawn on them into the next patient | SRS-073 T6 |
| 2 | Opening a second patient while the first loads ends on the first | SRS-073 T6 |
| 3 | An outline or stroke begun on one patient is saved into the next | SRS-073 T7 |
| 4 | A dose still loading is shown on the next image set, leaves the list waiting or reports its error there; the DVH selection carries over | SRS-059 T7 |
| 5 | The dose and plan lists show, or are overwritten by, those of the earlier study | SRS-059 T8 |
| 6 | Going back to a patient with unpushed changes shows no structure set | SRS-073 T8 |
| 7 | The local draft misses an edit made while an earlier one is stored or just before leaving; stored after that, it is restored without being shown | SRS-009 T11 |
| 8 | The rows of a comparison select structures of another patient | SRS-015 T2 |

Looked at and found sound: measurements and their storage, volume calculation, image metadata, export and push (fixed to their image set at the start), second dose, sum and difference, a plan on its own, the plan of a dose, the DVH worker, the 3D view, quick structure creation, looking up a draft, undo history (CR-109), and the API, which keeps nothing per patient.

Left as it is: the boolean panel can keep a structure preselected by its id when the patient changes. The choice is visible before it is applied and concerns the structures shown.

## Changes Required
- **`volumeStore.ts`**: `imagesPendingSeriesUID`, set with every change of the active image set.
- **`ImageViewer.tsx`**: one image set at a time on the views; clears the mark; a line while it is set.
- **`ContourOverlay.tsx`**, **`sliceActions.ts`**: no drawing or measuring while the mark is set; unfinished work discarded.
- **`DicomRepoPanel.tsx`**: numbered requests; a loaded image set gets its structure set back; comparison cleared.
- **`doseReview.ts`**: numbered loads; everything unloaded with the image set.
- **`useStudyRtdose.ts`**, **`useStudyRtplans.ts`**: answers kept with their study.
- **`StructurePanel.tsx`**: drafts of all changed image sets, checked by revision.
- **`draftFreshnessDecision.ts`**: a restored draft without an active set shows its first one.

## Implementation Steps
1. Show each defect with a failing test.
2. Fix it and see the test pass.
3. Walk through it in the running application with two synthetic patients and read back what was pushed.
4. Run the client tests, lint, typecheck, build and the DHF checks.

## Edge Cases & Constraints
- The mark is set in the store, not in the viewer: the walk-through showed a moment in between, on the first patient of a session, when an outline could still be begun and was then discarded.
- If the images cannot be put on the views, drawing stays blocked.
- Data already in the repository is neither changed nor checked.

## Tests
- `ImageViewerSwitch.test.tsx`, `ContourOverlaySwitch.test.tsx`, `patientSwitch.test.tsx`, `studyObjectsSwitch.test.ts`, `doseReviewSwitch.test.ts`: each load is held open while the image set changes.
- `e2e/crs-exchange/two-patients.spec.ts` (CRS-005, CRS-006): two phantoms with the same geometry in one session, against a real Orthanc. It draws, leaves an outline unfinished, goes back, undoes after loading another version, switches during a slow load and a slow dose, and reads the pushed RT Structure Sets: patient, structures, number and place of contours, and the images they refer to.
