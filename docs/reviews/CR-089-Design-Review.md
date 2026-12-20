# Design Review: CR-089

**Verdict:** Needs Revision

## Summary
The CR makes the structure-panel Margin tool add a new structure instead of overwriting the active one. The design is well scoped. The previous round's gap is closed: SRS-014's `content` states the margin computation again, so T8 and the `verification_criteria` have a sentence to check. The plan and `implementation_notes` are clear, and the `unchanged` reasons and dimension verdicts hold. One wording point remains. The restored SRS-014 clause names "(SRS-072)" in the requirement text. The PR review on this CR (SWDD-004) asked that links appear only in the item's link fields, not in its prose, and the SWDD-004 text was changed to follow that.

## Repetition
| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| `SYS-003` | "Applying a margin to a structure adds the expanded or contracted structure to the set as a new structure and leaves the original unchanged." | adds: the margin result is a new structure and the source is unchanged; no parent sentence says this |
| `SYS-003` | T8 (+5 mm adds a larger second structure, first unchanged) | adds: black-box check that the source is untouched; CRS-002 has no test points |
| `SRS-072` | Sentence 1 (type, different colour, unique signed-margin name) | adds: margin naming, type and colour; SYS-003 says only "new structure" |
| `SRS-072` | Sentence 2 (unlocked, visible, active, added even if source locked) | adds: state of the result and locked-source rule |
| `SRS-072` | Sentence 3 (zero or empty result adds nothing and says why) | adds: refusal behaviour |
| `SRS-072` | Sentence 4 (one undo step; undo refused when locked or deleted; redo) | adds: undo behaviour for margin; SYS-003 states undo only for delete and duplicate |
| `SRS-072` | T1–T6 | adds: each checks a rule SYS-003 does not state; SYS-003 T8 checks only "new structure, source unchanged" |
| `UC-002` | Step 10 and the postcondition | adds: margin workflow in the user's terms; not described before |
| `SRS-014` | Clause "slice-level margin expansion/contraction on the active image grid, whose result is added as a new structure (SRS-072)" | adds: scopes the margin computation that T8 tests, and says its result is a new structure; the clause mentions SRS-072 in prose |

## Issues
- [ ] `SRS-014`: the restored margin clause contains "(SRS-072)" in the text. The PR review asked that links to other items appear only in the link fields, not in prose. Remove the parenthetical so the clause ends "…whose result is added as a new structure." The text keeps the same meaning, and SRS-072 stays traceable through SWDD-004's `implements` and the CR's `affected_items`. The older "(SRS-058)" and "(SRS-053 says where)" in the same item predate this CR and are not part of this issue.
