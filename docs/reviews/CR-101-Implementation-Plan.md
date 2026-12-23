# CR-101 Implementation Plan

Load the latest version of a structure set by its version history, not by its time alone.

## Current State
- `getLatestRtstructForSeries` in `DicomRepoPanel.tsx` sorts the matching RTSTRUCTs by series date and time, then by SOP Instance UID, and takes the first. It does not read `predecessorSopInstanceUID`.
- `rtstructExport.ts` writes times in whole seconds and random UIDs, so of two versions saved within one second either can come first.
- The repository panel uses `buildRtstructHistoryGroups`, which follows the predecessor links and orders by structure set time. The two rules can disagree.

## Changes Required
- **`DicomRepoPanel.tsx`**: `getLatestRtstructForSeries` returns the latest version of the first group of `buildRtstructHistoryGroups` for the matching RTSTRUCTs. The local `compareRtstructInstances` is removed; lists are sorted with `compareRtstructVersions`.

## Implementation Steps
1. Write the T6 tests and see them fail.
2. Change the selection.
3. Run the client tests, lint and typecheck, and the DHF checks.

## Edge Cases & Constraints
- Only the RTSTRUCTs that match the image series form the histories. A successor made for another image series does not hide the version that matches this one.
- `SWDD-006` describes opening a patient too, in another module; its sentence is corrected with SWDD-015.
- Two versions saved from the same predecessor within one second cannot be told apart; one of them is loaded, as today.
- Predecessor links that form a loop still give one version.
- Not in this change: whether a local draft is older than the repository is still decided by time (SRS-009), because a draft has no predecessor link to a later version.

## Tests
- SRS-033 T6, component: opening a patient loads the successor when both versions have the same time and the older one has the higher UID, and when the older one has the later time.
