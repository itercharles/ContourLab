# Design Review: CR-062

**Verdict:** Needs Revision

## Summary
Round 2. The answers in a882cdc resolve most round-1 findings, and the code already in the working tree matches them. Edit contour now commits through a new `ContourEngine.replaceContour` that swaps exactly the edited contour object (`ContourOverlay.commitEditedContour`, ContourOverlay.tsx ~line 942), and SWDD-004 and the notes say so. "Touches" is defined as mask overlap (`sliceEdit.outlineTouchesSlice`), so an enclosing shape merges, and SRS-008 T7 tests that. SYS-004 T2 is black-box and Shift has moved to SYS-004 T11. SRS-008 no longer restates Shift or "outside unchanged". SRS-051, SWDD-016 and SWDD-021 have lost their false sentences. SRS-058 now requires the preview to show add or remove (T5), and RISK-006 covers brush strokes, drawn shapes and the start-point rule. SRS-011 and SYS-009 are in `unchanged`, and the capture-phase `preventDefault` is designed. The test mapping and path thinning are fixed. Four small text fixes remain:
1. SRS-014 still has the sentence that round 1 marked as *repeats*.
2. SRS-058 still states the sagittal/coronal swept-sphere geometry that SRS-050 owns. This is the part of round-1 issue 4 that was not answered.
3. RCM-008 does not list SRS-008 T7, the test for the hole cause that RISK-006 now names.
4. The impact analysis test dimension does not list the new test points.

All four are one-line DHF edits. No design change is needed.

## Round-1 findings
| # | Finding | Status |
|---|---------|--------|
| 1 | Edit contour broken by add-only `addContour` | Resolved: `replaceContour(original, data)` uses indexOf on the object, refuses a locked structure or a missing contour, and is one undo command. The edited contour is the one findContourOnFrame picks (owner: Edit contour unchanged). SWDD-004 and the notes have a regression test |
| 2 | Enclosing shape becomes a hole | Resolved: mask overlap in the notes and SWDD-016; SRS-008 content and T7; RISK-006 cause |
| 3 | Repetition SYS-004 → SRS-008 | Resolved: SYS-004 keeps the Shift/outside rule and T11; SRS-008 keeps merge/separate, points as drawn, undo |
| 4 | Sagittal/coronal sweep stated in three places | Partly: SRS-058 T5 and SRS-051 T1 rewritten; the geometry half of SRS-058 content sentence 1 remains (issue below) |
| 5 | Stale sentences in SRS-051, SWDD-021, SWDD-016 | Resolved |
| 6 | Implicit erase not tied to a visible cue / risk | Resolved: SRS-058 content and T5; RISK-006 title, hazard, cause. The preview control is traced only through RCM-008's "SRS-058 T1 to T6" (advisory below) |
| 7 | SRS-011 / SYS-009 omitted; bracket-key priority | Resolved: both in `unchanged`, capture phase plus `defaultPrevented` in SWDD-004 and the notes |
| 8 | Test mapping for SYS-004 T2 / SRS-008 T2 | Resolved in the notes (overlay component test) |
| 9 | Sweep cost (advisory) | Resolved: thinning to max(radius/4, one voxel) and bounding box, in SWDD-016 and the notes |
| 10 | SRS-014 sentence repeats SYS-004 (advisory) | Not changed; it is a *repeats*, so it is now an issue (below) |

## Repetition
| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| `SYS-004` | "In the axial viewport, a closed shape drawn with the freehand or polygon tool is added to the structure's contours on the slice, or removed from them with Shift held, and never removes contour outside the shape" | adds (vs CRS-002): add/remove rule for drawn shapes; no longer restated below |
| `SYS-004` | "the brush and eraser paint and erase by dragging" | adds (vs CRS-002): drag painting |
| `SYS-004` | T2 (drawing another shape leaves the structure covering both areas) | adds vs CRS-002 T1: black-box additive outcome |
| `SYS-004` | T11 (Shift trims across an edge, removes an enclosed contour, other slices unchanged) | adds vs CRS-002 T1 |
| `SRS-008` | "stored as one contour merged with every contour it overlaps or encloses or lies within, and as a separate contour when it touches none, so a shape drawn around a contour never turns that contour into a hole" | adds: merge vs separate outcome and the containment cases (SYS-004 says only "added to") |
| `SRS-008` | "A shape that touches no contour of the structure on the slice is stored with the points as drawn." | adds: no resampling of a stand-alone shape |
| `SRS-008` | "The change shall be wrapped in an undo command that restores the previous contours on undo." | adds: one command restores all of the slice's contours (SYS-004 says only that edits are undoable) |
| `SRS-008` | T2 (apart → second contour, across → one contour, one undo restores) | adds vs SYS-004 T2: contour count and undo (the parent checks area coverage only) |
| `SRS-008` | T5 (shape in a ring's hole stored as drawn, a piece inside the ring) | adds |
| `SRS-008` | T6 (points as drawn) | adds |
| `SRS-008` | T7 (shape around a contour, no hole) | adds vs SYS-004 T2: the enclosing case |
| `SRS-014` | "brush and eraser painting by dragging (SRS-058)" | repeats: SYS-004 "the brush and eraser paint and erase by dragging" |
| `SRS-014` | "namely the brush and eraser size" | adds: the eraser has a size |
| `SRS-050` | "a sphere swept along the drag for the brush and eraser (a single sphere for a click)" | adds vs SYS-004: swept-sphere region |
| `SRS-050` | T10 | adds vs SYS-004 T7/T8: union of discs, no gaps |
| `SRS-051` | "the brush and eraser shall paint and erase by dragging, as SRS-058 says" | adds: extends drag painting to sagittal/coronal (pointer) |
| `SRS-051` | "freehand and polygon ... or remove it with Shift held" | adds: Shift removal on sagittal/coronal |
| `SRS-051` | T1 (brush click in each view adds on that plane, centred at the clicked point) | adds vs SYS-004 T7: placement at the pointer (the parent checks only that a change appears) |
| `SRS-051` | T2 (eraser drag removes the swept sphere, the rest stays) | adds vs SYS-004 T7/T8; overlaps sibling SRS-058 T3 |
| `SRS-051` | T6 | adds: Shift outline removes on the plane |
| `SRS-053` | "while the Eraser is active, likewise" / T3 | adds: Eraser size on every shown view |
| `SRS-058` | S1 "Dragging the Brush shall paint the area a circle of the brush size sweeps ... axial on the slice shown, sagittal and coronal as the sphere of that size swept along the drag on every axial slice it reaches" | adds vs SYS-004: swept circle on axial. The sagittal/coronal half adds only "sphere of brush size swept", which duplicates sibling SRS-050, and "on every axial slice it reaches" restates SYS-004 (issue below) |
| `SRS-058` | S2 "Dragging the Eraser shall remove that area." | adds: the area removed |
| `SRS-058` | S3 start-point rule, Shift | adds |
| `SRS-058` | S4 size in mm, 1–50, Shift+wheel, [ ] | adds |
| `SRS-058` | S5 preview in the structure's colour or as an erase outline, one undo step on release, click = one circle | adds: add/remove cue, one step per stroke |
| `SRS-058` | T1, T2, T3, T4, T6 | adds |
| `SRS-058` | T5 (preview shows add vs remove before release) | adds |
| `UC-002` | Step 2 | UC (no parent): user-visible flow. OK |

## Issues
- [ ] `SRS-014`: "brush and eraser painting by dragging (SRS-058)" repeats SYS-004's "the brush and eraser paint and erase by dragging" (round 1 table, left unchanged). Write "brush and eraser (SRS-058)". No test-point change.
- [ ] `SRS-058` / `SRS-050`: content sentence 1 still states the sagittal/coronal geometry ("as the sphere of that size swept along the drag on every axial slice it reaches"). SRS-050 owns this ("a sphere swept along the drag for the brush and eraser") together with its T10. Round 1 asked to replace this half with a pointer, and the answer did not do it. Reduce it to, for example, "in the sagittal and coronal views as the swept sphere SRS-050 describes". Keep "of that size" if the brush size must be tied to the sphere there.
- [ ] `RCM-008`: RISK-006's cause now names "a shape drawn around a contour stored so that the contour becomes a hole". The test for that cause is SRS-008 T7, but RCM-008's test list names only "SRS-008 T2, T5". Add T7, and SYS-004 T11 if it is meant to support the Shift path. Optionally retitle it ("... for boolean, margin, brush and drawn-shape operations"), since the title still says "boolean and margin operations".
- [ ] `CR-062` (impact_analysis, test dimension): the text still lists "SRS-008 T5-T6" as new and "changed SYS-004 T2". The new points SRS-008 T7 and SYS-004 T11 and the rewritten SRS-008 T5 and SRS-058 T5 are missing. Update the reason so the impact record matches the items.
- Advisory, `SRS-008`: "merged with every contour it ... lies within" read literally covers a shape in a ring's hole, which lies within the outer contour, while T5 says that shape is stored as drawn. The notes' mask-overlap definition is unambiguous, and the stored area is the same either way, so this is wording only. "merged with the contours whose area it overlaps, encloses or lies within" would remove the ambiguity.
- Advisory, `RCM-008` / `RISK-006`: the add/remove preview, the control for the implicit erase of the start-point rule, is traced only because RCM-008's list includes SRS-058 T1 to T6. One clause in RCM-008 naming the preview (SRS-058 T5) and undo as the control for a stroke that removes when the user meant to add would make the risk file say it.
- Advisory, `SWDD-004`: the lock-guard sentence names `addContour()` and `deleteContourOnSlice()` but not the new `replaceContour()`, which does refuse a locked structure (ContourEngine.ts ~line 73). Add it to the list.
- Advisory, implementation (for implementation review, not the design): in `sliceEdit.test.ts`, `@links:SRS-058 @testing:T6` is on "a stroke that changes nothing writes nothing", which is not SRS-058 T6 (nothing changes before release, one undo restores, click paints one circle). The notes map T6 to a ContourOverlay component test. The sagittal describe block also carries `@links:SRS-058` above an `@testing:T10` that SRS-058 does not have. `@links:SYS-004 @testing:T11` is a pure unit test, although the notes put it in the overlay component test.
- Advisory: with additive drawing, a slice often holds several pieces, and the axial Edit contour tool edits only the one findContourOnFrame picks. This holds by owner decision (Edit contour unchanged). It may be worth a follow-up CR if users need to edit any piece.
- Out of scope, not blocking (as in round 1): SWDD-004 still describes interpolation as perimeter resampling and the sagittal/coronal overlays as display-only.
