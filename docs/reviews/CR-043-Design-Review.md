# Design Review: CR-043

**Verdict:** Approved (after revision)

## Summary
The CR is small and well scoped: one SYS and one SRS for the extent display, a CRS-003 addition, a SYSARCH-001 link and the SOUP-002 bump. Necessity, strategy alignment, the `unchanged` reasons and the dimension verdicts hold. The two `not_required` verdicts (risk, security) are sound for a read-only figure derived from contour points. The requirement text stays at observed-behaviour level. Two clarity defects stand between the design and a clean hand-off: SWDD-009 and the implementation notes disagree about where the extent function goes, and the notes carry a line that does not apply. A third item is a small gap in CRS-003.

## Issues
- [ ] `SWDD-009`: It says the extent is computed "by a second pure function in the same module" as the volume function. The implementation notes put it in a new file, `core/structures/structureExtent.ts`, while the volume function lives in `VolumeCalculator.ts`. "Module" could mean MODULE-007 or the file, so the developer cannot tell. Name the function (`computeStructureExtent`) and the file in SWDD-009, or say that MODULE-007 spans both files. Also state that superior and inferior come from `slicePosition` while the widths come from the point x and y values, since the notes rely on that. Consider whether this should be a separate SWDD rather than a second paragraph under a title that names only the shoelace volume. The title and content no longer describe the whole item.
- [ ] `CR-043` implementation_notes: "Contours at the same position count once" has no effect on a min/max extent and reads like leftover text from the slice-count logic. Remove it or say what it guards. The notes also cite `computeVolume` while SWDD-009 names `computeStructureVolume`, and the notes should say which name the code uses. Say where the StructurePanel `useMemo` gets its dependency (the active structure's contours) so the update test (SRS-044 T4) is not satisfied by a stale memo.
- [ ] `CRS-003`: `verification_criteria` still describes only the slice count and stepping, although T2 (extent) was added. Add the extent to it, or the CRS has a test point that its criteria do not mention.

## Resolution
All three issues were addressed in the design before implementation; no second review round was run, as each was a text fix.
- `SWDD-009`: now names `computeStructureExtent` in `core/structures/structureExtent.ts`, next to `VolumeCalculator.ts` in MODULE-007, and says positions come from `slicePosition` and widths from the point x and y values. Not split into a separate SWDD: it is one extra paragraph for the same module and the same displayed figures.
- `CR-043` implementation_notes: the "same position count once" line is removed, the code's name `computeVolume` is stated, and the `useMemo` dependency is the active structure's `contours` array.
- `CRS-003`: `verification_criteria` mentions the extent.
