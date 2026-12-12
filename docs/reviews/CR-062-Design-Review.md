# Design Review: CR-062

**Verdict:** Approved

## Summary
Round 3, the last. Commit 11399e8 resolves all four round-2 issues, and I found no new problems. SRS-014 now only points to SRS-058 for the brush and eraser. Sentence 1 of SRS-058 keeps the axial swept circle and refers the sagittal/coronal geometry to SRS-050. The brush size still applies on every view, because sentence 4 of SRS-058 says it is "the same on every view and zoom". RCM-008 now lists SRS-008 T7 and SYS-004 T11. It also names the add/remove preview (SRS-058 T5) and the one-step undo (SRS-058 T6) as the control for a stroke that removes when the user meant to add, and SRS-058 T6 does test the undo. The CR-062 test dimension now lists SRS-008 T5 to T7, SYS-004 T11 and SRS-058 T1 to T6, with T5 named as the preview. Two round-2 advisories were also taken. SRS-008 now says "whose area it overlaps or encloses", which removes the "lies within" ambiguity against T5. SWDD-004's lock-guard sentence now names `replaceContour()`. `verify dhf` exits 0 (0 errors; the one warning is the repo-wide MODULE `paths` warning). `verify impact --cr CR-062 --since-ref origin/main` exits 0. Its only warning is SRS-014's unchanged test points, and the requirements dimension explains it: the change is a wording pointer, and no expectation changed.

## Round-2 findings
| # | Finding | Status |
|---|---------|--------|
| 1 | SRS-014 "brush and eraser painting by dragging (SRS-058)" repeats SYS-004 | Resolved: now "brush and eraser (SRS-058)" |
| 2 | SRS-058 restates the sagittal/coronal swept-sphere geometry that SRS-050 owns | Resolved: "in the sagittal and coronal views as SRS-050 says" |
| 3 | RCM-008 omits SRS-008 T7 (and SYS-004 T11) | Resolved: both listed, and the preview/undo control is named (round-2 advisory taken too) |
| 4 | CR-062 test dimension misses the new and rewritten points | Resolved: SRS-008 T5–T7, SYS-004 T11, SRS-058 T1–T6 (T5 the preview), SRS-050 T10; changed SYS-004 T2, SRS-008 T2, SRS-051 T1–T2, SRS-053 T3 |
| A | SRS-008 "lies within" ambiguity (advisory) | Taken: "whose area it overlaps or encloses" |
| A | SWDD-004 lock guard omits `replaceContour()` (advisory) | Taken |
| A | Test tags in `sliceEdit.test.ts` (advisory, implementation) | Deferred to implementation review, as agreed |

## Repetition
This table covers only the sentences 11399e8 changed. The round-2 table still holds for every other sentence, and none of those changed.

| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| `SRS-014` | "brush and eraser (SRS-058)" in the minimum tool list | adds: a pointer to the SRS that owns the brush and eraser behaviour; it no longer restates SYS-004's "paint and erase by dragging" |
| `SRS-058` | S1 "Dragging the Brush shall paint the area a circle of the brush size sweeps into the active structure: in the axial view on the slice shown, in the sagittal and coronal views as SRS-050 says" | adds vs SYS-004: the swept-circle area on the axial slice; the sagittal/coronal part is now a pointer to sibling SRS-050, not a restatement |
| `SRS-008` | S1 "stored as one contour merged with every contour whose area it overlaps or encloses, and as a separate contour when it touches none, so a shape drawn around a contour never turns that contour into a hole" | adds vs SYS-004 ("added to the structure's contours"): merge-or-separate outcome and the enclosing case |
| `RCM-008` | "A stroke that removes when the user meant to add is caught before it lands, because the preview shows add or remove from the start (SRS-058 T5), and is undone in one step (SRS-058 T6)" | RCM (not a requirement): names the control for the RISK-006 cause; not compared against a parent |
| `CR-062` | test dimension reason | Impact record, not a requirement: it now matches the items |

## Issues
No issues found.

Advisory only, none blocking:
- `RCM-008`: the title still reads "Shared voxel-space slice mask for boolean and margin operations", although the content now covers brush strokes and drawn shapes. A retitle such as "... for boolean, margin, brush and drawn-shape operations" would match RISK-006's title. This is optional.
- Implementation review should check the round-2 test-tag advisory: `@links:SRS-058 @testing:T6` sits on the wrong test, the sagittal block has a stray `@testing:T10`, and SYS-004 T11 is placed as a unit test rather than in the overlay component test.
- Out of scope, as in rounds 1 and 2: SWDD-004 still describes interpolation as perimeter resampling and the sagittal/coronal overlays as display-only. With additive drawing, the axial Edit contour tool edits only the piece findContourOnFrame picks. That is the owner's decision, and a follow-up CR is possible.
