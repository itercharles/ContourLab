# Design Review: CR-070

**Verdict:** Approved

## Summary
Round 2. CR-070 rewrites UC-001 to UC-006 in the user's voice and leaves every CRS, SYS and SRS unchanged, which is the right shape for a documentation-only change. All six round-1 issues are resolved. UC-002's locking wording now matches SYS-003 (contours and type cannot be changed and the structure cannot be deleted, "told it must be unlocked first", name, colour and visibility stay editable, and the same use case still allows rename and duplicate). The draft step now promises only what SYS-005 and SRS-009 give (kept automatically, restored on reopening the same series, asked first when the repository holds a newer set). The postconditions of UC-002, UC-004 and UC-005 are now about what the user has, sees or works on. UC-004's push and load steps no longer name STOW-RS, conversion or in-memory state. No step, alternative flow, postcondition or related-use-case line is left in the system's voice and none names a protocol or internal; the only "System" left in the DHF use cases is outside this CR. Every workflow, alternative flow, undo limit (50), filter and default is kept, nothing is widened, and the removed detail is stated in SYS-003, SYS-004, SYS-006, SYS-007, SYS-011, SRS-001, SRS-013, SRS-031, SRS-039, SRS-040, SRS-043, SRS-054 and SYS-019. The `requirements: not_required` verdict holds. Only advisories remain.

## Repetition
This CR creates no CRS, SYS or SRS and adds no sentence to one, so there are no sentences or test points to mark.

| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| none | CR-070 creates or updates no CRS, SYS or SRS | n/a |

## Issues
No issues found.

## Advisories
- `UC-002` step 4: "which the user finds restored on reopening the same series, after being asked first if the repository holds a newer structure set" reads as if the draft is always restored. SRS-009 restores it only if the user agrees, and only when nothing is loaded for that series. Consider "...offered back on reopening the same series (asked first when the repository holds a newer structure set)". Not blocking: the meaning is within SYS-005 and SRS-009.
- `UC-002` postcondition "A locked structure keeps its contours and type until the user unlocks it" omits deletion, which step 6 and SYS-003 include. Optional: add "and cannot be deleted".
- `UC-004` step 4 of Load ("User works on that RTSTRUCT on its image series in place of the structures that were loaded") is correct in voice but awkward; "User sees that RTSTRUCT open on its image series in place of the structures that were there, marked as the active repository source" would read more naturally. The postcondition "The user has the latest structure set version in the repository" is likewise slightly odd but within the owner's rule.
- `UC-004` and `UC-005` still say "DICOMweb repository" in the description and preconditions. That is the product's repository interface and was in the originals; the CR kept preconditions unchanged. If the owner wants no protocol names at all, "the connected DICOM repository" (as in the UC-004 title and CRS wording) would do.
- `UC-005` step 8 ("non-default workflows") and the study-date and MRN filters listed only in this use case (SYS-011 says "clinical identifiers") are unchanged and already recorded in the CR for a requirements CR; no action here.
- `UC-001` no longer uses the term "multi-planar reconstruction" (now "axial, sagittal and coronal planes") and the "diagnostic quality" postcondition is replaced; both are justified, and the second is flagged in the CR as an owner decision. The new postcondition ("series open in all three planes, with any measurements kept with the series") claims nothing the product does not do.
- `UC-003` step 2 changed "including" to "such as" for the warning types; the list is now non-exhaustive, which is harmless because SRS-013 defines the warnings.
- `UC-006` step 3 ("Each entry shows ...") is a neutral description of what the user sees and was unchanged; acceptable.
- CRS items marked reviewed-and-unchanged (CRS-001 to CRS-009, CRS-012 to CRS-015) still match the rewritten use cases; the reasons given hold.
