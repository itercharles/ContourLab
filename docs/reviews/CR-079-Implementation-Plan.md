# CR-079 Implementation Plan

Reword SRS-009 and SRS-015 so they do not repeat SYS-005 and SYS-008.

## Current State

MedHarness 0.101.0 (`verify dhf`, check `repeats`, #541) names two requirements:

- **SRS-009** (`DHF/items/03_req_srs/SRS-009.yaml`): the sentence "When the same series is loaded again and no in-memory structure data exists, the software shall attempt to restore the local draft." repeats a sentence of SYS-005. The later sentence "Before a local draft is restored, the software shall check the repository …" and test points T6 and T7 presuppose the restore.
- **SRS-015** (`SRS-015.yaml`): three sentences repeat SYS-008 (compare a repository RTSTRUCT with the active workspace without replacing it; summarise added, removed and changed ROI names and the slice-count and volume deltas; show the result inline).

The code and tests that carry `@links:SRS-009` and `@links:SRS-015` (draft storage in `src/core/structures`, the repository panel's compare buttons and `compareStructureSets`) are not touched.

## Changes Required

The design stage already applied both edits with `medharness item update` (the DHF items are the deliverable); the build stage re-checks them.

- **`SRS-009.yaml`** (modify): remove the restore sentence; the restore rule stays in SYS-005, and SRS-009 keeps the draft storage, the unpublished-changes confirmation, the draft deletion after a push and the repository check before a restore.
- **`SRS-015.yaml`** (modify): reword the content as: from the repository panel the client compares a repository RTSTRUCT with the structure set active for the same image set, leaving the workspace as it is; the result lists added, removed or changed ROIs by name with the slice-count and volume change where known, inline in the repository review workflow. Test points and verification criteria stay.
- **`DHF/items/07_cr/CR-079.yaml`**: the design record; the implementation record is added in the build stage.

No code, no document, no workflow.

## Implementation Steps

1. Read the two items and their parents; confirm each sentence of the old text is still covered (SRS-009 by SYS-005, SRS-015 by its own new text).
2. Run `verify dhf` (the two `repeats` warnings for SRS-009 and SRS-015 must be gone and no new warning must appear), `verify impact --cr CR-079 --since-ref origin/main`, `verify tests --cr CR-079`.
3. Run the client tests tagged to the two requirements (`vitest run` over the files with `@links:SRS-009` or `@links:SRS-015`) to show they still pass; they are unchanged.
4. Record the results in the CR summary; ask the owner to review the two requirement wordings in the pull request.

## Edge Cases & Constraints

- A requirement's wording is part of what is signed; the owner reviews and signs both again.
- `verify impact` warns that the testing points of SRS-009 and SRS-015 did not change with their text. This is intended and recorded in the CR's assumptions: nothing required or tested changes.
- If the owner wants SRS-009 to read alone, the dropped sentence can be kept in different words; that would need the `repeats` check to accept it.
- No test point may be added or removed here.

## Tests

No new tests. The existing tests tagged `@links:SRS-009` and `@links:SRS-015` run unchanged; evidence is `verify dhf`, `verify impact`, `verify tests --cr CR-079` and that test run.
