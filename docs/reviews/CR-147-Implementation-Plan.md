# CR-147 Implementation Plan

Treat showing and hiding a structure as a view setting, not as an edit.

## Current State
- The eye of a structure row pushes an undo command that calls `updateStructure`, like a rename.
- A push clears the redo stack, so an edit that was undone is lost when a structure is hidden.
- `updateStructure` marks the series changed: "Unsynced", a local draft, a question before changing the patient and a browser warning on leaving, although nothing was edited. An RTSTRUCT holds no visibility.
- In the Plan stage, where there is no Undo, the click still adds to the history.

## Design
- `structureStore.setStructureVisible(setId, structureId, isVisible)` sets the flag and nothing else.
- The eye calls it. No undo command: the same button brings the structure back.
- `updateStructure` no longer takes `isVisible` (by its type), so there is one way to change it.
- The local draft still holds visibility and takes it along with the next edit.

## Changes Required
- `structureStore.ts`, `StructurePanel.tsx`; tests that set visibility through `updateStructure`.
- The end-to-end test of SYS-005 T1 swallowed its own failure; it now has to see "Unsynced".
- DHF: changed SRS-007, SRS-009, SWDD-004, SWDD-006, RISK-007, RCM-027.

## Edge Cases & Constraints
- Structures hidden without any edit are shown again after a reload.
- Hiding works while a structure set is being loaded; the loaded set then replaces the structures without a question, because nothing was edited.
- DVH, 3D, BEV and the contour overlay read the flag from the store and do not change.

## Tests
- Hiding keeps redo; undo after hiding undoes the edit and leaves the structure hidden.
- No draft, no "Unsynced"; the next edit is stored with the visibility.
- End to end: the indicator after an edit, and after hiding only.
