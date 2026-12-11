# Design Review: CR-054 (round 2)

**Verdict:** Needs Revision

## Summary
Round 1 is mostly resolved: the "snapped" and "planeLayerIndex" claims are corrected (Math.round, new `planeVoxel`, `computeSliceSlabs`), SYS-023 is trimmed, SYS-004 and SRS-014 are narrowed with minimal wording, RISK-006 gets the sparse-section cause and RCM-018 the dense and sparse tests, the SRS-052 difference rule is stated, and the SWDD is retitled. The new rule "edit starts from the owning neighbour's contour" is well defined and feasible in `contourMaskReslice.ts`, but it brings new problems: it shifts the display of rows the edit does not reach; it disagrees with the section for ring contours (display ORs nested polygons, the mask is even-odd); and one round-1 repetition and one stale CR reason remain.

## Round-1 issues
| Issue | Status |
|---|---|
| T6 vs ownership windows (sparse) | Addressed by the starting-mask rule and T6/T7, but see New 1 |
| "snapped" / `planeLayerIndex` false claims | Resolved (Math.round, `planeVoxel`, `computeSliceSlabs`, guard test first) |
| SYS-023 repeats lock, QA, undo, "slice not reached" | Resolved, except SRS-051 locked (below) |
| SYS-004 / SRS-014 conflict, wrong `unchanged` reasons | Resolved (narrowed, in affected_items, SWDD-004 and RCM-005 reasons hold) |
| RISK-006 cause / RCM-018 tests / P1 only when Implemented | Resolved |
| SRS-052 simplification | Resolved by difference rule; one gap (New 4) |
| "scroll step", "converted to mm" wording | Resolved (T1 of SRS-051 still says "in millimetres", acceptable as a test) |
| SWDD title, anisotropic step | Resolved |

## Repetition
| Item | Sentence or test point | Round | adds / repeats |
|---|---|---|---|
| `SYS-023` | S1 tools work in sag/cor viewports on the plane shown | 2 | adds (SYS-004 now says its tools are axial for freehand/polygon/brush/eraser) |
| `SYS-023` | S2 "change structure on every axial slice it reaches" | 2 | adds |
| `SYS-023` | S2 "appear at once in all views and the 3D view" | 2 | adds for edits from these views; overlaps SYS-015 (3D refresh after contour updates), acceptable |
| `SYS-023` | S3 slice not reached keeps contours | 2 | adds at SYS level |
| `SYS-023` | T1, T2 | 2 | adds |
| `SRS-050` | S1 region definition | 2 | adds |
| `SRS-050` | S2 section is what the edit acts on, neighbour contour is the start | 2 | adds |
| `SRS-050` | S3 add/remove per axial slice, pieces and holes, unmatched contours kept | 2 | adds for this operation (same properties as SRS-014 T7/T8 for boolean/margin) |
| `SRS-050` | S4 reaches nothing, change nothing and say so | 2 | adds |
| `SRS-050` | T1 "and no other slice changes" | 2 | repeats SYS-023 S3 / T2 |
| `SRS-050` | T2 to T7 | 2 | adds |
| `SRS-051` | S1, S2, S3 | 2 | adds |
| `SRS-051` | S4 "structure is locked" and T4 locked case | 2 (open since round 1) | repeats SRS-008 T4 / SYS-004 T3; no structure and no series add |
| `SRS-051` | T1, T2, T3 | 2 | adds |
| `SRS-052` | S1 vertices, "as in the axial view" | 2 | adds |
| `SRS-052` | S2 difference rule, vertex left in place changes nothing | 2 | adds |
| `SRS-052` | T1 to T5 | 2 | adds |
| `SYS-004` / `SRS-014` | added "in the axial viewport / view" | 2 | adds (narrowing only) |

## Issues
- [ ] `SRS-050` / `SWDD-016` (new): giving a reached row its own contour changes the ownership windows of its neighbours. Example: contours at K=0 and K=4. Window of 0 is rows 0-1, window of 4 is rows 2-4. An edit that reaches only row 1 gives row 1 its own contour; the windows become 0:{0}, 1:{1,2}, 4:{3,4}. Row 2, which the edit did not reach, now shows the row-1 (edited) contour instead of the row-4 one. So the display of unreached rows changes, T7 ("removes that part of the section shown there") holds for row 1 only, and SYS-023 T2 (point for point) is satisfied in storage while the section on row 2 jumps. Either materialise the edit on every row of the windows it displaces (store a contour on each row whose owner changes) or state this as accepted behaviour and add a test point; at the least add it to the RISK-006 cause and RCM-018 tests.
- [ ] `SRS-050` T6 / `SWDD-016` (new): display and mask disagree for nested contours. `buildMprMaskBoundaryPath` ORs the polygons of a slab ("fills holes for genuinely nested polygons", per its own comment), while `rasterizeContoursToMask` is even-odd. For a ring (outer plus hole polygon on one slice) the section shows it solid, the edit starts from the mask with the hole, and after the edit the section still shows it solid, so "what the section shows is what the edit acts on" and T6 fail for rings. SRS-052 T5 assumes holes appear in the section. Decide: switch the display to even-odd inside the shared refactor (then it is a behaviour change, not "no behaviour change", with a reslice test) or exclude nested contours from the claim and say so.
- [ ] `CR-054` implementation_notes (feasibility, partly new): `computeSliceSlabs(contours, volume)` must return, per slab, all its contours and `kStart..kEnd`. Today slabs keep only plane-intersecting polygons (non-intersecting ones only hold the slab's place), and intersection depends on the plane. Notes must say the shared function returns every contour of the slab and the display filters by the plane. Also slabs group by the mean voxel K (tolerance 1e-3) while the engines match frames by half the slice spacing; say which rule picks the "owning" contour for a frame whose contour sits off a grid row.
- [ ] `SRS-050` T2/T6/T7 (new): the display tests containment at the continuous plane position `p`, the edit and the starting mask use layer `round(p)`. For contours whose edges are not on pixel boundaries (hand-drawn) the two can differ by up to half a voxel, so a sliver can remain after an eraser edit. The "within half a voxel, so the section shows it" statement holds for the strip the edit writes, not for the starting mask. Add T6/T7 cases with the plane off the layer centre (for example at L+0.4) and a non-aligned polygon.
- [ ] `SRS-052` / `SWDD-016` (new): the difference rule for holes (roles swap: area inside the old but not the new hole outline is added back, area inside the new but not the old is removed) is correct, but it is not stated what happens when the dragged outline crosses another outline (an outer boundary dragged over a hole fills it, a hole dragged past the outer boundary). State "the area is taken from the dragged outline's own polygon fill only" or add a test point. The simplification tolerance is also unbounded; T2 only works if the test uses the returned vertices, so say that.
- [ ] `SRS-051` S4/T4 (open since round 1): still lists "the structure is locked"; it repeats SRS-008/SYS-004 T3. Keep no structure and no series only, and test the lock in the new views through the existing requirement's `@links`.
- [ ] `CR-054` impact_analysis (new, stale): the `unchanged` reason for SRS-037 says "SYS-023 T2 tests the new views", but SYS-023 T2 is now the unreached-slice test. The QA stage in the sagittal and coronal views is therefore tested nowhere. Either add `@links:SRS-037` tests in these views to implementation step 3 (the step says "SYS-004 and SRS-037 already cover" it, which is true of the rule, not of these views) and fix the reason.
- [ ] `SRS-051` S2 (verification): "the radius of the brush circle shown on the screen". The axial view shows `brushRadius` as `Npx` in the status bar and a `cell` cursor; no brush circle is drawn in `ContourOverlay`. Say in the notes that the UX step draws that circle in these views, or word the requirement by the brush size setting.
- [ ] `SRS-050` T1: "and no other slice changes" repeats SYS-023 S3 and T2; drop that clause.
- [ ] Omission: none new. Overlap: SYS-023 as separate SYS is now justified by SYS-004's narrowing. Conflict: none between SYS-004/SRS-014 and the new items. Reasons: the other `unchanged` reasons (CRS-002, SYS-002, SYS-003, SYS-015, SRS-008, SRS-007, SRS-029, RISK-001, RCM-006, RCM-008, RISK-005, RCM-011, SWDD-004, RCM-005) hold. Dimensions: `risk` verdict holds; RISK-006 probabilities unchanged is acceptable only with the first two issues fixed or recorded as causes.
