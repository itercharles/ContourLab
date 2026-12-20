# CR-091 Implementation Plan — Margin creates a new structure

## Current State
- `apps/client/src/components/structures/StructurePanel.tsx`: `handleMarginApply()` (~line 1102) computes `computeMarginContoursForStructure()` (`core/contouring/MarginContourEngine.ts`) and writes the result over the active structure with `ContourEngine.replaceContours()`. The popover (~line 1530) is titled "Expand / contract", shows `→ <name> +5mm`, and has an **Apply** button; the status message is `Applied +N mm margin.`
- Duplicate is the model to follow: `pushStructureDuplicateCommand()` (line ~139) pushes one `UndoRedoManager` command; `StructureSetManager.duplicateStructure()` (`core/structures/StructureSetManager.ts:115`) builds the copy using `nextColorDifferentFrom()` and name uniqueness via `isUniqueStructureName()`.
- Tests: `StructurePanel.test.tsx` (~933, ~1073, ~1375) and `core/contouring/__tests__/MarginContourEngine.test.ts` (engine, unchanged).

## Changes Required
- **`StructureSetManager.ts` (modify)**: add `createStructureFromContours(setId, sourceId, contours, nameBase)` returning the new `Structure` (source's type, colour via `nextColorDifferentFrom`, unlocked, visible, unique name from `nameBase`, `volume_cc: 0`; `installVolumeRefresh` (`core/structures/volumeRefresh.ts`) computes the real volume from the new contours when the structure is added, so do not copy the source's volume). Export a unique-name helper (`nextUniqueName(set, base)`: base, then `base 2`, `base 3`).
- **`StructurePanel.tsx` (modify)**: `handleMarginApply()` no longer calls `replaceContours`. It refuses a zero margin and an empty result (status message, nothing added), otherwise pushes one command built like `pushStructureDuplicateCommand` (first run creates and activates the structure; redo re-adds the same snapshot, refused if the name was taken meanwhile; undo deletes it, refused if the margin structure was locked/deleted). Name base `"<source> +5mm"` / `"<source> -2mm"`. Popover heading → "Create margin structure", preview line → `→ new structure: <name>`, button label → "Create"; status `Created <name>.`
- **Locked source**: allowed (source is read, not changed); the new structure is unlocked. Stage gating unchanged (still withheld in QA, SRS-037).
- **No change** to `MarginContourEngine.ts`, shared types, API, SOUP.

## Implementation Steps
1. Add `createStructureFromContours` and unique-name helper to `StructureSetManager` with unit tests.
2. Add the margin command in `StructurePanel.tsx`; rewire `handleMarginApply`.
3. Update popover copy and the Apply/Create button for margin only (Interpolate/Boolean keep Apply).
4. Update/extend tests (below); run `pnpm --filter @contourlab/client test lint typecheck`.
5. `medharness --dhf DHF verify dhf` and `verify impact --cr CR-091 --since-ref origin/main`.

## Edge Cases & Constraints
- Margin 0 → nothing added, message "Choose a margin other than 0 mm."
- Contraction that removes all contours → nothing added, message says the margin leaves no contour.
- Name uniqueness uses the creation/rename comparison (case and repeated spaces ignored).
- The new structure must be deep (new point arrays); source contours, name, colour, lock untouched.
- Undo/redo must never produce two structures with one name; marks series unsaved like any structure add.
- Module ownership: `StructurePanel.tsx` is MODULE-004 (`components/structures/`); `StructureSetManager.ts` is MODULE-005; `volumeRefresh`/`VolumeCalculator` are MODULE-007 (unchanged). No new file is planned, so `check_module_paths.py` is unaffected.
- Slices of the source that match no image frame are carried into the new structure unchanged (engine behaviour).

## Tests
- `StructurePanel.test.tsx` (`@links:SRS-014 @testing:T12`): margin +5 / −2 adds a structure with expected name, type, colour ≠ source, active; source unchanged; locked source works and result is unlocked; 0 mm and empty result add nothing and show a message; undo removes, redo restores; name collision gets suffix.
- Update the existing tests at ~933 and ~1073 (button "Create", message `Created …`, source contours unchanged) and keep SRS-037 T1 (controls absent in QA).
- `StructureSetManager` unit tests for `createStructureFromContours` and unique naming.
- Engine tests (SRS-014 T8) unchanged. T12 also checks: new structure's volume equals the volume of its own contours (not the source's), and the series is marked unsaved.
