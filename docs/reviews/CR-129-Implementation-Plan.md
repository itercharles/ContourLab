# CR-129 Implementation Plan

Make the redo shortcut work on Windows and Linux.

## Current State
- `installUndoRedoKeyHandler` compares `event.key` with "z". With Shift or Caps Lock the browser gives "Z" on Windows and Linux; on macOS it gives "z" while Cmd is held.

## Changes Required
- `UndoRedoManager.ts`: compare in lower case, as `viewerShortcuts.ts` does.
- DHF: SRS-007 (T12), SWDD-004.

## Edge Cases & Constraints
- Text fields and the QA stage keep the shortcut from acting, as before.
- Ctrl+Y was not added: no requirement asks for it.

## Tests
- Undo and redo with the key named "z" and "Z". The second fails on the old code.
