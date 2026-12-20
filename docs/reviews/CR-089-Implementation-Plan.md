# CR-089 Implementation Plan — Margin creates a new structure

## Current State
- `apps/client/src/components/structures/StructurePanel.tsx`: `handleMarginApply` (~line 1102) builds frames from the active series, calls `computeMarginContoursForStructure` (`core/contouring/MarginContourEngine.ts`) and then `ContourEngine.replaceContours(...)` on the **active structure**, overwriting its contours. The Margin popover (~line 1530) shows "Expand / contract", a slider (-10..20 mm), presets, and a preview line `→ <name> <±n>mm`; the Apply button calls `handleMarginApply`.
- Duplicate already creates a derived structure as one undo step: `pushStructureDuplicateCommand` (StructurePanel.tsx ~136) and `StructureSetManager.duplicateStructure` (`core/structures/StructureSetManager.ts` ~115), which use `nextCopyName`, `nextColorDifferentFrom`, `isUniqueStructureName` and `canApply` (`structureEditBlock`) for stale undo/redo.
- Tests: `StructurePanel.test.tsx` (~933, ~1073 `applies a positive margin to the active structure`), `MarginContourEngine.test.ts` (engine; unchanged).

## Changes Required
- **MarginContourEngine.ts**: no change (the contour computation stays).
- **StructureSetManager.ts** (modify): add `createStructureFromContours(setId, sourceId, contours, suffix)` — new structure with the source's type, `nextColorDifferentFrom(source.color, ...)`, name `<source> <suffix>` made unique with the same comparison as `nextCopyName` (generalise that helper to take the suffix; "_copy" duplicate behaviour unchanged), unlocked, visible, made active, with `volume_cc` set to 0 so `installVolumeRefresh` computes it from the new contours (do not copy the source's volume, which the margin changes). Does not write the source.
- **StructurePanel.tsx** (modify): generalise `pushStructureDuplicateCommand` into a helper taking a builder, so duplicate and margin share one command (description `Margin +5 mm`). `handleMarginApply` refuses margin `0` ("Set a margin other than 0 mm.") and an empty result ("The margin leaves no contour; no structure was added."), otherwise pushes the command, and reports `Added <name> (<±n> mm margin of <source>).` It no longer calls `replaceContours`. The source's lock is not checked.
- **Margin popover** (modify): preview line shows the new name `→ <source> +5mm (new structure)`; disable Apply at 0 mm; button/heading wording says a new structure is created. Tailwind only, `text-xs` rules as now.
- No shared-types change.

## Implementation Steps
1. Extract name/colour helpers in StructureSetManager and add `createStructureFromContours`; unit-test it.
2. Refactor the duplicate undo command into a shared builder-based helper; duplicate tests must stay green.
3. Rewire `handleMarginApply` with the two refusals and the new command.
4. Update the popover preview and Apply disabled state.
5. Update `StructurePanel.test.tsx` margin tests; add SRS-072 tests.
6. Run client tests, lint, typecheck; `medharness verify dhf`, `verify impact --cr CR-089`.

## Edge Cases & Constraints
- Name uniqueness: repeated +5 on the same source must yield distinct names; case/space-insensitive.
- Locked source: allowed (source is read, not written); the result is unlocked.
- Contraction that vanishes on every slice: no structure, no undo entry.
- Contours on slices matching no image frame are kept by the engine today (copied into the new structure) — keep this.
- Undo refused once the result is locked or deleted (RCM-006 pattern); redo refused if the name was taken meanwhile.
- QA stage: controls stay withheld (SRS-037); the new path adds none.
- Boolean and Interpolate keep modifying the active structure; out of scope (a follow-up could change Boolean the same way).
- The new structure marks the series unsaved like any structure add.

## Tests
- SRS-072 T1–T6 in `StructurePanel.test.tsx` (`@links:SRS-072 @testing:Tn`), plus `StructureSetManager` unit tests for name/colour/type/lock.
- SYS-003 T8: panel test that +5 mm adds a larger second structure and the first keeps its contours point for point (`@links:SYS-003 @testing:T8`).
- SRS-014 T8 (engine) unchanged and SRS-014's margin clause no longer lists margin as a correction; rewrite the existing panel tests that expected the active structure to be modified.
- Manual: apply +5 then -2 on a real series, undo/redo, check overlay shows both structures.
