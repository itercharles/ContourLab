# CR-109 Implementation Plan

Keep loaded structure sets apart, so an edit or undo never changes another one.

## Current State
- `rtstructImport.ts` makes the id of a structure set from its label. Other versions, and sets of other patients, often have the same label and so the same id.
- `ContourEngine`, the store and the undo commands find a structure set by id only and take the first match.
- `installUndoHistoryReset()` clears the history only when the active image set changes.

Reproduced on the current code:

| Case | Result |
|---|---|
| Patients A and B loaded, contour drawn on B | the contour is added to A, and A is marked as changed |
| Contours replaced (boolean, interpolation, brush, editing a contour, clearing a slice), another version loaded, undo | all contours of the earlier version come back |
| Contour deleted, another version loaded, undo | the old contour is added to the new version |

## Changes Required
- **`rtstructImport.ts`**: a new id for every imported set.
- **`draftFreshnessDecision.ts`**, `applyDraft()`: a new id for every restored set, and the active set follows it. Stored drafts hold the old ids.
- **`UndoRedoManager.ts`**, `installUndoHistoryReset()`: also clear when a structure set of the active image set is no longer in the store.
- `structureStore.ts`: a comment that said ids can be shared.

## Implementation Steps
1. Write the tests and see them fail.
2. Change the ids, then the reset.
3. Run the client tests, lint and typecheck, and the DHF checks.

## Edge Cases & Constraints
- The reset is in one place and watches the store, so a new way of loading cannot forget it.
- Recording a push replaces the object but keeps its id, so the history stays.
- Loading for another image set does not clear the history of the active one.

## Tests
`rtstructSetIdentity.test.ts`, with the import, engine, store and undo code together:
- SRS-073 T5: two image sets, from the repository and from drafts with equal stored ids.
- SRS-007 T11: replaced and deleted contours, then another version; the history after a push and after a load for another image set.
