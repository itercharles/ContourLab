# CR-082 Implementation Plan

Structure list: keyboard, input-method and focus accessibility fixes (GitHub issue #369).

## Current State
- `apps/client/src/components/structures/StructurePanel.tsx` (owned by MODULE-004 ContourEngine through `apps/client/src/components/structures/`) renders one `StructureRow` per structure: a `div` of 28 px (`h-7`) with `onClick={onSelect}`, then the show/hide button, a colour swatch, the name (a `span` with `onDoubleClick={beginRename}`, or the rename `input`), the volume, the lock button, the duplicate button and the delete button.
- `handleRenameKeyDown` commits on `event.key === 'Enter'` and cancels on `Escape`; it does not look at input-method composition.
- Show/hide, lock and delete buttons are `h-4 w-4` (16 px) with no `focus-visible` classes; the delete button is `opacity-0 group-hover:opacity-100` with no `focus-visible:opacity-100`. The duplicate button already has `focus-visible:opacity-100` and the ring `focus-visible:ring-2 focus-visible:ring-blue-500`.
- Show/hide and lock change their `aria-label` with the state ("Hide X" / "Show X", "Lock X" / "Unlock X"); existing tests and `e2e/crs-exchange/rtstruct-exchange.spec.ts` look the buttons up by those labels.
- The row has no tab stop and no selected state for assistive technology; rename has only the double-click path.
- `handleDelete` already refuses a locked structure and confirms before deleting one with contours.
- SRS-040 (rename) has test points T1 to T5; `StructurePanel.test.tsx` tests rename on double-click (`@links:SRS-040`).

## Changes Required
- **`apps/client/src/components/structures/StructurePanel.tsx`** (modify, `StructureRow` only):
  1. **IME:** in `handleRenameKeyDown`, return before the Enter and Escape handling when `event.nativeEvent.isComposing || event.keyCode === 229`, so confirming a candidate in an input method does not commit or cancel the rename. `onBlur` still commits.
  2. **Focus:** give the show/hide, lock and delete buttons the same focus classes as the duplicate button (`focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500`) and give the delete button `focus-visible:opacity-100`.
  3. **Target size:** first measure the three buttons in the running app (preview) and check the WCAG 2.5.8 rule (24x24 px target, or a 24 px circle on its centre that touches no other small target). If they fail, widen the buttons to 24 px with the row kept at 28 px and the name still truncating; if the name column would drop below a readable width, tell the owner before going on.
  4. **Keyboard selection and rename:** the name becomes a native `button` (`type="button"`, no visual change) that selects the structure on Enter or Space and carries `aria-current="true"` on the active row; F2 on it starts the rename, as double-click does. The rename `input` gets `aria-label="Structure name"`. The row's own `onClick` stays, so a click anywhere still selects.
  5. **List semantics:** the container of the rows becomes a `ul` and each row an `li` if that does not change the layout (Safari drops list semantics from a styled `ul`, so keep `role="list"` only if the check below shows it is needed). The `li` gets no interactive role.
- **`apps/client/src/components/structures/StructurePanel.test.tsx`** (modify): see Tests.
- Not changed: the `aria-label` text of show/hide, lock and delete. The label already carries the state; adding `aria-pressed` on top would make a screen reader announce the state twice and would change the label the tests use. The reasons are in the CR's assumptions.
- No DHF item changes. No shared types, no API.

## Implementation Steps
1. Run `/ux-design`; start the client with `preview_start` and measure the three buttons and the name width.
2. Make the changes in `StructureRow`, then the tests; run `pnpm --filter @contourlab/client test`, `typecheck` and `lint`.
3. Check in the preview: Tab order through one row, the delete button visible on focus, F2 rename, an IME composition simulated with `compositionstart`/`isComposing` in the unit test.
4. Run `verify dhf`, `verify impact --cr CR-082`, `verify tests --cr CR-082 --junit` and the e2e specs that look up these buttons (`e2e/crs/`, `e2e/crs-exchange/`) in a scratch stack, as CR-076 did.

## Edge Cases & Constraints
- Project rules win over the external guidance: dark clinical theme, `text-xs` (the rows use 11 to 13 px text today and keep it), Tailwind only, 28 px rows, no shadows, no `rounded-xl`.
- Pressing Enter while composing must neither commit nor cancel; pressing Enter after composing ends must commit as today; Escape cancels as today when not composing.
- A locked structure can still be selected, renamed and have its toggles used; only delete is refused, as today.
- The existing `window.confirm` in `handleDelete` conflicts with the "no modal dialogs" UX rule; it is out of scope and not changed here.
- The measurement may show that item 3 needs a layout trade-off (name width); that is decided with the owner, not silently.

## Tests
Colocated in `StructurePanel.test.tsx` (Vitest, Testing Library), `@links:SRS-040` on the rename ones; no requirement test point changes (T1 to T5 keep their meaning):
- an Enter keydown with `isComposing: true` (and one with `keyCode: 229`) does not commit or cancel the rename; the same Enter without composition commits;
- the name is a button: Tab reaches it, Enter selects the structure, the active row has `aria-current="true"` and the others have none;
- F2 on the name button shows the rename field; the field has the accessible name "Structure name";
- the show/hide, lock and delete buttons are reachable by Tab and their accessible names are unchanged;
- the rows form a list (`getAllByRole('listitem')` has one entry per structure).
Then, by hand in the preview: Tab through a row and see the focus ring and the delete button; rename with a real input method.
