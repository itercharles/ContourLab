# Design Review: CR-053 (round 3)

**Verdict:** Needs Revision

## Summary
Every round 1 and round 2 content issue is resolved. SRS-047 says "import time", SRS-048 no longer says "focused", SRS-049's untested negative sentence is gone, impact_analysis (created and test reasons) matches the items, and the notes now carry the LeftSidebar mock, the Approved-tab extension and the T11 explanation. No Repetition row below says "repeats". Two one-line inconsistencies remain in the CR's `implementation_notes`, both factual errors against the items, so the verdict stays Needs Revision under the rule that no issue may remain.

## Repetition
Round: **same** = unchanged since the round 2 review (judgement re-checked against SYS-006, SYS-007, SYS-011 and SRS-033); **new** = changed in the round 2 fix.

| Item | Sentence or test point | adds / repeats | Round |
|------|----------|----------------|-------|
| `SRS-010` | S1 predecessor reference (or none) | adds: predecessor (SYS-006 does not say it) | same |
| `SRS-010` | S2 draft auto-save does not clear repository pending state | adds | same |
| `SRS-010` | S3 Save changes control in the top bar, not in the repository navigator | adds: location | same |
| `SRS-010` | S4 confirmation lists patient, identifiers, study, series, structure set, repository; nothing sent until confirmed | adds | same |
| `SRS-010` | S5 edits during upload: pushed version recorded as source, user told to push again | adds | same |
| `SRS-010` | S6 export refused without Frame of Reference UID or Patient ID; study UID no stand-in | adds | same |
| `SRS-010` | S7 birth date and sex as read | adds | same |
| `SRS-010` | S8 each contour refers to its image; none rather than empty | adds | same |
| `SRS-010` | S9 avoidance and support round trip | adds | same |
| `SRS-010` | T11 (failed instance in Failed SOP Sequence is a failure) | verifies SYS-006's failure case, now stated in the notes; T1 to T16 are not changed by the CR | new (note added) |
| `SRS-047` | S1 listed only under the referenced image set; unreferenced only for a single planning image set | adds | same |
| `SRS-047` | S2 row shows timestamp, short SOP identifier, ROI count; plan row reserved | adds | same |
| `SRS-047` | S3 loading keeps referenced SOP and contour point metadata; not marked as waiting to be pushed | adds | same |
| `SRS-047` | S4 structure panel shows active source with short SOP identifier and import time | adds (SRS-033 covers predecessor history in the panel, not the source); matches StructurePanel "SOP" and "Imported" rows | new ("import time") |
| `SRS-047` | T1 to T4 | adds | same |
| `SRS-047` | T5 panel shows short SOP identifier and import time | adds | new ("import time") |
| `SRS-048` | S1 opens from the patient context command with the five filter tabs and treatment site, status, assignee columns; closes from an explicit close control | adds (SYS-011 has neither the tabs, those columns nor the command; Escape and study/last-activity columns are not restated) | new ("focused" removed) |
| `SRS-048` | T1, T2 | adds | same |
| `SRS-049` | S1 endpoint set and reset in settings; later requests use the endpoint in force | adds | same |
| `SRS-049` | S2 upload-page control from settings and patient browser; worklist refreshes on return | adds | same |
| `SRS-049` | S3 refresh stays in the patient context area and shows when polling detects a change | adds | same |
| `SRS-049` | T1 to T4 | adds | same (S4 negative sentence removed) |

## Round 2 issues
| Round 2 issue | Status |
|---|---|
| Stale counts in implementation_notes (Tests section, Step 2) | Resolved in Tests and Step 2; one stale phrase remains (issue 1) |
| impact_analysis created reason (manual switching) and test reason | Resolved |
| SRS-048 T1 needs Approved-tab extension named | Resolved (Step 2) |
| SRS-010 T11 vs content | Resolved (explained in the notes) |
| SRS-049 S4 untested | Resolved (dropped) |
| LeftSidebar mock note | Resolved |
| "timestamp" ambiguity in SRS-047 S4, T5 | Resolved in the items; one place in the notes remains (issue 2) |
| "focused" in SRS-048 | Resolved |

## Issues
- [ ] `CR-053` implementation_notes, "Changes Required": "SRS-047, SRS-048, SRS-049 (create), each with T1 to T3 or T4" is wrong; they have T1 to T5, T1 to T2 and T1 to T4. Say "SRS-047 T1 to T5, SRS-048 T1 to T2, SRS-049 T1 to T4" as the Tests section already does.
- [ ] `CR-053` implementation_notes, "Tests to write": SRS-047 T5 is described as "StructurePanel shows the source SOP suffix and timestamp"; the requirement and test point say import time, and the panel shows `importedAt`. Write "import time" so the test asserts the right value.
- [ ] Omission, Overlap, Conflict, Reasons: none found. The `unchanged` reasons and dimension verdicts hold; SWDD-006 only gained `implements` links and no longer carries the LATEST wording.
