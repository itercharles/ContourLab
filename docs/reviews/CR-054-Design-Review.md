# Design Review: CR-054 (round 3)

**Verdict:** Needs Revision

## Summary
All round-2 issues are resolved in the items: the ring and hole (even-odd display, T9), the display shift of unreached rows (stated, T8 tests that stored contours are unchanged), the retrace on the image grid, T6 with the plane at 0.4 voxel and non-aligned polygons (the retrace makes the written slice pixel-aligned, so the section shows a removal), `computeSliceSlabs` (every contour of a slab, mean voxel K within 1e-3, owner = slab whose window contains K, display filters by plane), the half-voxel Douglas-Peucker bound, the crossing refusal (SRS-052 T6), the dropped locked clause in SRS-051, the brush circle, and the SRS-037 reason. No Repetition row says "repeats". One stale impact-analysis text remains, plus two small wording points; the first is a correctness gap in the CR record, so the verdict stays Needs Revision until it is fixed.

## Repetition
| Item | Sentence or test point | Round | adds / repeats |
|---|---|---|---|
| `SYS-023` | S1 tools work in the sagittal and coronal viewports | 3 | adds (SYS-004 now says freehand, polygon, brush and eraser are axial) |
| `SYS-023` | S2 change every axial slice it reaches; appear in all views and 3D | 3 | adds (SYS-015 covers 3D refresh after a contour update; this is the edit from these views) |
| `SYS-023` | S3 unreached slice keeps its contours | 3 | adds (no longer said in SRS-050) |
| `SYS-023` | T1, T2 | 3 | adds |
| `SRS-050` | S1 region definition | 3 | adds |
| `SRS-050` | S2 the section is what the edit acts on; neighbour contour is the start | 3 | adds |
| `SRS-050` | S3 hole in the section | 3 | adds (SYS-004/SRS-014 say nothing of the section) |
| `SRS-050` | S4 add or remove per slice, keep pieces, holes and unmatched contours, retrace on the grid | 3 | adds for this operation (same properties as SRS-014 T7/T8 for boolean and margin; the new operation needs its own statement) |
| `SRS-050` | S5 a row not reached may show a different contour | 3 | adds |
| `SRS-050` | S6 reaches nothing, change nothing and say so | 3 | adds |
| `SRS-050` | T1 to T9 | 3 | adds (T1 no longer repeats SYS-023 S3) |
| `SRS-051` | S1 to S4 (locked clause removed) | 3 | adds |
| `SRS-051` | T1 to T5 | 3 | adds (T5 tests SRS-037 in these views, not a new rule) |
| `SRS-052` | S1 vertices, half-voxel bound | 3 | adds |
| `SRS-052` | S2 difference rule, vertex left in place, crossing refused | 3 | adds |
| `SRS-052` | T1 to T6 | 3 | adds |
| `SYS-004`, `SRS-014` | "in the axial viewport/view" | 3 | adds (narrowing only) |

## Issues
- [ ] `CR-054` impact_analysis, dimension `test`: the reason still says "the QA and lock rules in the new views (SYS-023 T2)". SYS-023 T2 is now the unreached-slice test, the lock test was removed (covered by SRS-008), and the QA test is SRS-051 T5. Rewrite the reason (SRS-050 T1 to T9, SRS-051 T1 to T5, SRS-052 T1 to T6, SYS-023 T1 and T2). The `risk` reason also names only the first cause of RISK-006; add the sparse-section and neighbour-row causes.
- [ ] `SYS-004` wording (minor): its first sentence still says the tools operate "on the active viewport" while the next says freehand, polygon, brush and eraser are "in the axial viewport". Say "contouring tools operating on the active axial viewport; SYS-023 covers the other views" or drop "on the active viewport", so SYS-004 and SYS-023 do not read as overlapping.
- [ ] `CR-054` notes, `contourMaskReslice.ts` (minor): the even-odd display change is a behaviour change. Add that any existing reslice test that expects nested polygons to be filled is updated in the same commit, and that the T9 test is written first and shown failing.
