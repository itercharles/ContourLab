# Design Review: CR-061

**Verdict:** Approved

*Round 2 of 3. Round 1 (verdict Needs Revision) was answered in commit 736526f.*

## Summary
CR-061 moves the contour tools out of the bar above the viewports (CR-056) and into the left tool rail. The axial view now names the active structure, with a switch and New structure menu, and the brush or eraser size is shown on the image views. The changed items are the same as in round 1: UC-002, SYS-004, SRS-014, SRS-037, SRS-053, SWDD-004, SWDD-021, RCM-005 and CR-061. No item was created. The round-1 answer touched SYS-004, SRS-014, SRS-053, SWDD-021 and CR-061, and I re-read all five.

All seven round-1 findings are resolved (table below). SRS-014 no longer conflicts with SRS-053. SYS-004 drops the layout sentence instead of adding a test point, so it stops growing into a feature list.

The open design question from round 1 has an answer. The size control could not be reached because choosing a tool always makes the axial view active. The size control is now tied to which views are shown, not to `activeViewport`. The Eraser size is reachable in the sagittal and coronal views before the first stroke, and the control follows a maximised view. The slice actions are also disabled while another view is maximised.

The stray-edit rule is now stated in SRS-053 (a click on the label, its menu or a size control never edits a contour). SWDD-021 gives the mechanism: stop pointerdown, pointerup, click and dblclick. SRS-053 T6 tests it, so the `unchanged` reason for RISK-001 now has evidence behind it.

`verify dhf` passes. `verify impact` passes with one warning for SYS-004: its content changed but its testing did not. I accept that warning. The change deletes the old contour-bar sentence, which no test point covered, so no expectation changed.

The `unchanged` reasons and the `not_required` dimension verdicts (architecture, SOUP, regulatory, security) still hold. The new assumption that records the round-1 decision is accurate. The code facts I spot-checked hold: `activateTool` sets the axial view active, `uiStore.maximizedViewport` exists, and ContourOverlay takes input through React `onPointerDown`.

Four small points remain (listed under Issues). None of them blocks implementation, and each can be fixed during `build code`.

## Round 1 findings
| # | Round-1 finding | Status |
|---|---|---|
| 1 | `SRS-014` conflicted with SRS-053 on the eraser size; T9 duplicated SRS-053 T3; "options bar" was stale | Resolved. The content now says "the brush size, and the eraser size where the eraser has one ... (SRS-053 says where)". T9 keeps only the dismissal. The "options bar" wording is gone. |
| 2 | `SYS-004` had a new requirement with no test point | Resolved by deletion. The layout sentence was removed and the detail lives only in SRS-053. The `verify impact` warning remains and is accepted (see Summary). |
| 3 | `SRS-053` / notes: the size control could not be reached; a maximised view hid the control and the message; slice actions acted on a hidden axial slice | Resolved. The size control shows on every view that is shown and where the size applies, and it does not depend on `activeViewport`. The slice actions are disabled when the axial view is not shown. T3 and T4 cover both cases. |
| 4 | `SWDD-021` / notes: clicks on on-image controls could reach ContourOverlay | Resolved. SRS-053 states the rule, SWDD-021 names the four events that are stopped, and T6 plus a named test cover it. |
| 5 | `SRS-053`: "name and shortcut" also covered the two actions, which have no shortcut | Resolved. The text now reads "each tool shows its name and shortcut ... and the two actions their name". T1 matches. |
| 6 | `SWDD-021`: stale "(new ...)" wording; `sliceActionMessage` was not named | Resolved. |
| 7 | Notes: two rail-height targets; the "Not yet implemented" tooltip; message not cleared on structure change | Resolved. There is one 1280×720 check, the disabled actions show the reason as their tooltip, and the message is cleared when the structure changes. |

## Repetition
This round covers only the sentences and test points added or reworded in 736526f. The round-1 rows for the other sentences still hold. Every parent is SYS-004 or CRS-002.

| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| `SYS-004` | (sentence removed: tools in the rail, axial view names the structure) | Not applicable. This is a deletion, and nothing was added. |
| `SRS-014` | "Active contour tools shall expose contextual secondary controls where relevant, namely the brush size, and the eraser size where the eraser has one, on the image views while that tool is active (SRS-053 says where)." | adds: the size as a contextual control of the tool. SYS-004 says nothing about a size. |
| `SRS-014` | T9 (re-activating the tool returns to no active tool, with image, set and structure unchanged) | adds: SYS-004 has no test point on dismissal. |
| `SRS-053` | "Each tool shows its name and shortcut on hover and the two actions their name, and the active tool is marked." | adds: hover naming and the active mark. Not in SYS-004. |
| `SRS-053` | "While the Brush is active, its size control is shown on every image view that is shown ...; while the Eraser is active, on the sagittal and coronal views that are shown ...; for any other tool none is shown." | adds: which views show the size control, and when. Not in SYS-004. |
| `SRS-053` | "A click on the label, its menu or a size control never edits a contour." | adds: that on-image controls never edit a contour. SYS-004 says only that edits are undoable and land on the slices they reach. |
| `SRS-053` | "... disabled, with the reason, while the sagittal or coronal view is active or the axial view is not shown." | adds: disabling when the axial view is not shown. SYS-004 says only that the actions act "on the slice shown". |
| `SRS-053` | T3 (reworded: size on each shown view; Eraser on sagittal and coronal before any stroke; follows a maximised view) | adds: no SYS-004 point covers the size control. |
| `SRS-053` | T4 (reworded: adds "or another view maximised") | adds: SYS-004 T10 checks what the actions do, not when they are disabled. |
| `SRS-053` | T6 (clicks on the label, the menu and the size control leave contours and draft unchanged) | adds: SYS-004 T1 to T10 have no case on stray input from on-image controls. |

No sentence or test point repeats its parent.

## Issues
- [ ] `SWDD-021` (minor): ContourToolOptions is said to show "nothing for any other tool". The same item also says that ContourToolOptions on the axial panel shows `sliceActionMessage`, and that message appears while Freehand, Polygon, Edit contour or no tool is active. The implementation notes are clear ("On the AXIAL panel it also shows sliceActionMessage"), so the developer will not be misled, but the SWDD should agree with them. Reword to "no size control for any other tool; on the axial panel it also shows the slice-action message whatever the tool".
- [ ] CR-061 `implementation_notes` (minor): "clear it ... in structureStore.setActiveStructure" would make structureStore import uiStore. Today the two stores are independent. Clear the message from the UI side instead, either in the label's switch handler plus a `useEffect` on `activeStructureId` in ContourToolOptions, or by having the message carry the structure ID and showing it only while that structure is active. Do not add a store-to-store dependency.
- [ ] `SRS-053` T3 (minor): "given another view maximised, it is on that view" is read under the Brush. Under the Eraser with the axial view maximised, no control is shown. Make it explicit, for example "given the Brush active and another view maximised, it is on that view only". Alternatively, add the Eraser-on-maximised-axial case to the ContourToolOptions test list.
- [ ] `SRS-014` `verification_criteria` (typo): "the slice positions they use, and and turning a tool off" has a doubled "and".
