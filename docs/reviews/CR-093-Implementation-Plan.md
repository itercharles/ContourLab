# CR-093 — Implementation plan

Loading a structure set from the repository must not replace unpushed work unnoticed, and must not close a panel the user opened.

## Current State

- `DicomRepoPanel.openPatientWorkspace` finds the newest RTSTRUCT and calls `onLoadRtstruct`. That calls `onLoadSeries` (`addSeries` puts the image set in the workspace), then awaits `retrieveDicomWebInstance` and `importRtstructArrayBuffer`, then replaces every structure set of the series, calls `markSeriesDraftDirty` and `setLeftSidebarOpen(false)`. Nothing is locked while it waits.
- `confirmUnsyncedWorkspaceChange` runs only before the download.
- `StructurePanel` restores the local draft in an effect when a series becomes active with no structures, and auto-saves a dirty series after 600 ms. It restores without marking the series repository-dirty.

Reproduced on 2026-12-23 with the real components and stores and a download held open by the test:

| Case | Result today |
|---|---|
| A structure is added with + OAR during the download | It is gone when the download ends; no question |
| The selector is opened during the download | It is closed when the download ends |
| The series has an unpushed draft and the RTSTRUCT arrives first | The draft is not restored, and the auto-save then stores the repository version over it |

From reading the code, not reproduced: when the draft is restored first, the RTSTRUCT replaces it just the same; and a restored draft reads "Synced", so Save changes is disabled until the next edit.

## Changes Required

- **`core/store/structureStore.ts`** (MODULE-001): add `structureLoad: { seriesUID; label } | null` with `beginStructureLoad` / `endStructureLoad`, and `editRevisions: Record<string, number>`, incremented in the internal `markSeriesDirty` helper. `setStructureVolume` does not call that helper, so a volume refresh is not an edit. Remove `markSeriesDraftDirty` (its only caller goes).
- **`core/contouring/structureGuard.ts`** (MODULE-004): `structureEditingBlock()` returns why the active image set cannot be edited (QA stage, or a structure set is loading), or null; a hook `useStructureEditingBlock()` for components. `structureEditBlock` returns the loading reason too, so `ContourEngine`, undo and redo refuse.
- **Callers of `canEditContours`** (`StructurePanel`, `ActiveStructureLabel`, `ContourOverlay`, `ContourToolOptions`, `StructureQuickCreate`, `ToolRail`, `Toolbar`, `viewerShortcuts`, `UndoRedoManager`): also respect the loading block. In the tool rail the contour tools stay in place and are disabled, so the rail does not jump. `Toolbar`: Save changes is disabled during a load. `createStructureForSeries` returns the reason as a failed result.
- **`core/structures/draftFreshness.ts`** (MODULE-005): `resolveDraft(seriesUID, studyUID, ask)` loads the draft, runs `checkDraftAgainstRepository` and returns `restore` with the payload, `none`, or `declined`. The question's text moves here from `StructurePanel`, unchanged.
- **`components/dicom/DicomRepoPanel.tsx`** (MODULE-002):
  - Opening a patient: begin the structure load, resolve the draft first, load the image set, then either restore the draft or download the RTSTRUCT.
  - Loading a chosen RTSTRUCT for an image set not yet in the workspace: when a draft exists, ask before going on.
  - Remember the edit revision when the load begins; if it differs before replacing, ask. Declining keeps the structures.
  - Close the selector when the image set appears; remove the close at the end of the load.
  - Set the active structure set only if the series is still the active one.
  - On failure, report through `addUserActivity` as well as the panel status, because the selector is closed by then. End the load in `finally`.
- **`components/structures/StructurePanel.tsx`** (MODULE-004): the draft effect uses `resolveDraft` and skips a series named by `structureLoad`; restoring marks the series repository-dirty; while loading, one line "Loading structure set from the repository…" (`role="status"`, `text-xs`) replaces the + buttons and an open name field is closed.
- **`e2e/crs-exchange/rtstruct-exchange.spec.ts`**: `openRepositoryPanel` goes back to one click and one refresh click. Trace retention and upload (CR-092) stay.

No shared type, API or dependency changes.

## Implementation Steps

1. Turn the reproductions above into failing tests, including the order "draft first".
2. Store, guard and callers.
3. `resolveDraft` and `StructurePanel`.
4. `DicomRepoPanel`.
5. e2e helper.
6. Client tests, lint, typecheck; then the exchange spec against a scratch Orthanc with the RTSTRUCT response delayed by two seconds, which must fail on main and pass here.
7. `verify dhf`, `verify impact`, `verify tests --cr CR-093`. Set RCM-027 to Implemented.

## Edge Cases & Constraints

- The draft and the lock belong to a series: a download for one image set must not lock another that the user switches to, and `endStructureLoad` must only clear its own load.
- A draft that cannot be read is reported and the repository version is loaded; the stored draft is not deleted.
- When the user declines the draft, it stays stored until the next edit writes over it, as today.
- Drafts written before this change include unedited copies of repository structure sets, and cannot be told apart from edited ones. Such a series opens once from its draft and reads as unpushed, although nothing may differ. The alternative, ignoring old drafts, could lose real work.
- The lock is the first barrier and the revision check the second; both are tested on their own.
- The existing questions use `window.confirm`; the new ones do too, for the same look. Replacing them is not part of this CR.

## Tests

| Test | Level | Covers |
|---|---|---|
| Load states, refusals, undo/redo, Push | Vitest, component and store | SRS-073 T1 |
| Changed structures: decline and accept | Vitest | SRS-073 T2 |
| Failed download | Vitest | SRS-073 T3 |
| Selector opened during the download | Vitest and the exchange spec | SRS-073 T4 |
| Draft against repository when a patient is opened, both orders | Vitest | SRS-009 T8 |
| Restored draft can be pushed; unedited load writes no draft | Vitest | SRS-009 T9, T10 |
| Patient selection without a draft | Vitest (existing, wording changed) | SRS-033 T5 |

Manual: open a patient with an unpushed draft, check the message and the Unsynced state, and push.

## Changes made while implementing

- `resolveDraft` is in its own file, `core/structures/draftFreshnessDecision.ts` (MODULE-005 owns it through its existing path), so that the repository check stays testable on its own. It asks the question itself instead of taking an `ask` argument.
- The store holds a list, `structureLoads`, instead of one `structureLoad`: with a single value, a second load would have dropped the lock of the first. Each load is ended by its own token.
- The loading check is `structureLoadBlock()` / `useStructuresLoading()`, beside `canEditContours()` instead of combined with it: in the QA stage the tools are hidden, during a load they are disabled in place.
- The structure panel's own draft lookup holds the lock too. A structure added during the lookup took the draft's place.
- Opening the patient whose image set is in the workspace with unpushed changes keeps them and loads nothing over them.
- When the user agrees to replace unpushed changes, their stored draft is deleted, so that it is not restored later.
- The repository panel shows only error statuses, so what was kept or not loaded is reported in the activity list.
