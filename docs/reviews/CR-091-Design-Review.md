# Design Review: CR-091

**Verdict:** Approved

## Summary
The change is small and correctly scoped: SRS-014 and SWDD-004 are the only items that needed updating, and nothing was created. Margin now creates a new structure instead of overwriting the active one, with the new structure's attributes, refusals and undo behaviour stated in SRS-014 and covered by T12. Every issue from the earlier rounds is resolved. The locked-source exception is now explicit in SRS-014, T8 says what happens to contours on slices with no image frame, and volume and unsaved state are specified. Module ownership and the neighbouring risks (RISK-003, RISK-006, RISK-007) and controls are recorded with reasons that hold. The implementation notes summarise the change without file lists, and the plan is concrete, ordered and complete. No sentence repeats a parent, and no conflict with the siblings remains.

## Repetition
| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| `SRS-014` | "...slice-level margin expansion/contraction on the active image grid, which shall create a new structure holding the result and leave the source structure unchanged (a non-zero margin; a margin that leaves no contour creates nothing and says so)." | adds: result goes to a new structure, source unchanged, refusals · SYS-004 says nothing about margin results |
| `SRS-014` | "The new structure shall have the source's type, a colour different from the source's and a name that shows the margin and is unique in the set, shall be unlocked, and shall become the active structure; margin works from the active structure whether or not it is locked, because it only reads the source." | adds: observable attributes of the result and the locked-source exception · SYS-004 has no such sentence; SRS-039 covers Duplicate, not Margin |
| `SRS-014` | T8 (reworded clause) | adds: contours on slices matching no image frame are carried into the result · SYS-004 test points do not cover it |
| `SRS-014` | T12 | adds: new structure's contents, naming, active state, locked source, refusals, volume, unsaved state, undo and redo · SYS-004 T1–T11 do not check margin; SRS-039 T1–T5 belong to Duplicate |
| `SRS-014` | verification_criteria clause "margin expansion and contraction into a new structure (T12)" | adds: points to T12 without restating it |
| `SWDD-004` | Margin (CR-091) paragraph | adds: design decision (new structure via an undo command built like the duplicate command; volume from the existing volume refresh) · no parent sentence says how |

## Issues
No issues found.
