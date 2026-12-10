# Design Review: CR-053 (round 2)

**Verdict:** Needs Revision

## Summary
Round 1 is resolved in the items themselves: the LATEST mark is gone from SRS-047 and SWDD-006, the unverifiable "manual switching" sentence is gone, the Escape, study and last-activity columns and the "newest image set loads" repeats are removed from SRS-048, the SRS-010 Failed SOP Sequence and referenced-metadata repeats are removed, "Save changes" now matches the toolbar, and SRS-049's contradictory wording is rewritten. The new text matches the product (checked against DicomRepoPanel.tsx, StructurePanel.tsx, Settings.tsx, LeftSidebar.tsx). What remains is bookkeeping and a few new wrinkles: the CR's `implementation_notes` and `impact_analysis` still describe the round-0 test-point counts and the dropped manual-switching text, SRS-010 T11 now tests a rule its content no longer states, SRS-049 has a sentence no test point covers, and SRS-047's "timestamp" means two different things. No new repetition of SYS-006, SYS-007, SYS-011 or SRS-033 was found.

## Repetition
"Round" column: **new** = text or test point added or rewritten in the round 1 fix; **same** = unchanged from round 1 (judgement carried over, re-checked).

| Item | Sentence or test point | adds / repeats | Round |
|------|----------|----------------|-------|
| `SRS-010` | S1 "exported set names the repository RTSTRUCT it was made from as predecessor, or none" | adds: predecessor reference (SYS-006 says nothing of it) | new (trimmed) |
| `SRS-010` | S2 draft auto-save does not clear repository pending state | adds | same |
| `SRS-010` | S3 "Save changes control offered in the top operation bar, not in the repository navigator" | adds: location (SYS-006 says only when available) | new (renamed from Push Changes) |
| `SRS-010` | S4 confirmation lists patient, identifiers, study, series, structure set, repository; nothing sent until confirmed; Cancel/Escape | adds | same |
| `SRS-010` | S5 after edits during upload, pushed version recorded as source and user told to push again | adds the source and the message; the unsynchronized state it also implies repeats SYS-006 but is not restated | same |
| `SRS-010` | S6 export refused when no Frame of Reference UID or no Patient ID; study UID not a stand-in | adds | same |
| `SRS-010` | S7 birth date and sex written as read | adds | same |
| `SRS-010` | S8 "each contour shall refer to the image it lies on; one on no image carries no reference rather than an empty one" | adds; now observable, not an algorithm | new (rewritten) |
| `SRS-010` | S9 avoidance and support exported and read back as such | adds | same |
| `SRS-010` | Removed: Failed SOP Sequence sentence, referenced-study/series metadata clause | n/a (deleted, which resolves the round 1 repeats) | new |
| `SRS-047` | S1 "listed only under an image set whose SeriesInstanceUID its metadata references; no reference: only when the study has a single planning image set" | adds: the restriction and fallback; SYS-007's "under the corresponding image-set context" is no longer restated | new (trimmed) |
| `SRS-047` | S2 row shows timestamp, short SOP identifier, ROI count when present, and reserves a plan row | adds; matches DicomRepoPanel.tsx (row text, "Plans / No plans yet") | new (LATEST removed) |
| `SRS-047` | S3 loading keeps referenced SOP instance and contour point metadata, and does not mark loaded structures as waiting to be pushed | adds (SYS-007 and SRS-033 say neither) | same |
| `SRS-047` | S4 "structure panel shall show the active repository source with its short SOP identifier and timestamp" | adds (SRS-033 covers the predecessor history in the panel, not the source); the row-marking clause is gone | new (rewritten) |
| `SRS-047` | T1 two image sets / unreferenced object | adds | same |
| `SRS-047` | T2 row shows timestamp, short SOP, ROI count, plan row reserved | adds | new (LATEST removed) |
| `SRS-047` | T3 importing keeps referenced SOP instances and contour points | adds | new (split from old T3) |
| `SRS-047` | T4 loaded repository RTSTRUCT: series not marked as having changes to push | adds | new (split from old T3) |
| `SRS-047` | T5 structure panel shows short SOP identifier and timestamp | adds (SRS-033 T3 is the predecessor history) | new (replaces old T4) |
| `SRS-048` | S1 "opens from the patient context command as a focused surface with tabs (All, New, In progress, Awaiting review, Approved) and columns for treatment site, status and assignee, closes from an explicit close control" | adds: command, tabs, three columns, close control; SYS-011 says only that it opens, shows name/MRN/study/last activity, searches and closes with Escape | new (trimmed) |
| `SRS-048` | T1 command opens browser with tabs and the three columns | adds | new (trimmed) |
| `SRS-048` | T2 close control closes it | adds | new (Escape removed) |
| `SRS-048` | Removed: Escape, study and last-activity columns, manual-switching sentence, old T3 | n/a (deleted, which resolves the round 1 repeats) | new |
| `SRS-049` | S1 settings page sets and resets the endpoint for this browser; later requests use the endpoint in force | adds (SYS-011 says nothing of configuration) | same |
| `SRS-049` | S2 control opens the repository's upload page in a new tab, from settings and from the patient browser; worklist refreshes on return | adds | same |
| `SRS-049` | S3 refresh stays in the patient context area and shows when polling detects a change | adds | same |
| `SRS-049` | S4 "The main clinical workspace shall have no endpoint setting." | adds (a negative claim; see Issues) | new (rewritten) |
| `SRS-049` | T1 reset restores default; endpoint in force used by next request | adds | same |
| `SRS-049` | T2 import from settings or patient browser opens upload page in new tab; non-http(s) override refused | adds | same |
| `SRS-049` | T3 window regains focus, worklist refreshes | adds | new (split from old T3) |
| `SRS-049` | T4 polling detects a changed worklist; refresh control in the patient context area shows it | adds | new (split from old T3) |

## Round 1 issues
| Round 1 issue | Status |
|---|---|
| SRS-047 "newest as latest" false | Resolved (removed from content and T2) |
| SWDD-006 stale LATEST text | Resolved (no LATEST wording left) |
| SRS-047 S4/T4 repeat SRS-033 | Resolved (row clause dropped; only the panel remains) |
| SRS-047 S1 repeats SYS-007 | Resolved |
| SRS-048 Escape, columns, T3 first half repeat SYS-011/SRS-033 | Resolved |
| SRS-048 "only from the patient context selector" | Resolved (dropped; impact_analysis assumption records why) |
| SRS-010 Failed SOP, S1 first half, contour algorithm, "Push Changes" label | Resolved in content (but see T11 below) |
| SRS-049 workspace contradiction | Resolved in content; replaced by an untested sentence (see below) |
| Test mapping gaps (T1 reset, SRS-047 T3 split, SRS-049 T3 component) | Resolved in the notes, but the notes now contradict the items (see below) |

## Issues
- [ ] `CR-053` implementation_notes, stale counts: "Changes Required" says each new SRS has "T1 to T3 or T4", and "Tests" says "SRS-047 T1 to T4, SRS-048 T1 to T3, SRS-049 T1 to T3". The items now have SRS-047 T1 to T5, SRS-048 T1 to T2, SRS-049 T1 to T4. Step 2 lists "SRS-047 T2 to T4, SRS-048 T1 and SRS-049 T3" to write, but the tests to write are SRS-047 T2, T3, T5, SRS-048 T1 (Approved tab, treatment site/status/assignee columns) and SRS-049 T4 (T3 is the existing focus test). Make Step 2 and the Tests section match the "Tests to write" bullet and the item test points.
- [ ] `CR-053` impact_analysis: the `created` reason for SRS-048 still says "where manual switching lives", which was dropped; the `test` dimension reason says "test points T1 to T4 are given to each new SRS". Correct both.
- [ ] `CR-053` implementation_notes: the notes also say the DicomRepoPanel close test and the patient-context test are re-tagged to SRS-048 T2 and T1, but the existing patient-context test checks only All, New, In progress, Awaiting review and the Treatment site, Status, Assignee and Last activity columns; it has no Approved tab. Say that the test is extended (add Approved) before it carries `@testing:T1`. The notes' "Check each existing test before tagging it" bullet covers this in general; name it here since the CR knows it.
- [ ] `SRS-010` T11 vs content: T11 still states "a 2xx that lists a failed instance in the Failed SOP Sequence is a failure", but the content sentence that backed it was removed (correctly, as SYS-006 says "repository reports the instance as failed"). A test point now verifies a rule the text does not carry, the reverse of the CR's own rationale for adding the predecessor and confirmation sentences. Either keep one short sentence that says a repository that accepts the request but reports the instance as failed counts as failed (without the tag number) or accept T11 as verifying SYS-006's failure case and say so in the notes (SRS-010's T9 to T11 predate this CR, so this is a note, not a rewrite of the test point).
- [ ] `SRS-049` S4 ("The main clinical workspace shall have no endpoint setting"): no test point covers it, and it is a negative claim about a layout the product keeps by omission (only `Settings.tsx` uses `setDicomWebBaseUrl`). Either add a test point (for example that the workspace routes render no endpoint field) and a test, or drop the sentence; a requirement sentence without a test point is the gap this CR is closing for SRS-010.
- [ ] `SRS-049` S3: "Repository refresh shall stay in the patient context area" is covered only through T4's phrase "refresh control in the patient context area"; fine, but state in the notes that the T4 test renders `LeftSidebar` with a `DicomRepoPanel` mock that calls `onRefreshStateChange({ hasUpdates: true })` (the current mock is a plain `<div>`), so it is clear the test must change the mock rather than add a case.
- [ ] `SRS-047` S4 and T5 ("timestamp"): in S2 "timestamp" is the object's date and time shown in the row; in S4 the structure panel shows the time the object was imported (`Imported`, `source.importedAt`), a different value. Say "import time" in S4 and T5, or the test will assert the wrong thing.
- [ ] `SRS-048` title and S1: "focused" is not observable; it adds nothing a test can check (the modal is a focused surface, but no test point names it). Drop "focused" from the title and content, or the title promises what T1 and T2 do not verify. Low severity.
- [ ] Omission, Overlap, Conflict, Reasons: no omissions found (SRS-015, SRS-030, SYS-012 are examined; RCM-009 and RCM-013 hold since T9 to T16 keep their numbers). No SRS-047/048/049 sentence conflicts with SYS-007, SYS-011 or SRS-033. SRS-048 is now very small (one sentence); it is still justified because SYS-011 does not mention the context command, the tabs or the extra columns, but consider merging it into SRS-049 only if the reviewer prefers fewer items; no change is demanded.
