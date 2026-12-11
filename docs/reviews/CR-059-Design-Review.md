# Design Review: CR-059

**Verdict:** Needs Revision

## Summary
CR-059 (design option A) moves Settings, Release notes, About this prototype and the theme choice into one system menu at the right end of the top bar. It also removes duplicate controls and readings: the structure panel's stage tabs, the tool-rail structure operations, the patient name beside the brand mark, REPO in the status bar, the hard-coded avatars, the disabled More operations button, the Workspace Selector's Select patient button and SYSTEM row, and the /about page. The requirement changes are small and well aimed. SRS-030, SRS-031, SRS-037 and SRS-053 change only what the CR demands, add to their parents rather than repeat them, and keep the clinical safety picture intact: the patient name stays visible at all times in the context bar, so the RISK-004 and RCM-013 reasoning holds. The implementation notes are concrete, ordered and testable, and they flag the StatusBar overlap with CR-058. The design needs revision because two design-level items still describe the chrome this CR removes. SWDD-006 was updated but still describes the Select patient command and a Settings icon in the left sidebar. MODULE-008 is recorded as unchanged but still lists the patient name beside the brand mark. Both would leave the DHF contradicting the delivered code. There are also a few smaller wording and test-point mismatches.

## Repetition
| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| `SRS-030` | "The active patient name shall be shown in the workspace context bar and in no other place of the top bar." | adds: the place within the top operation bar (the context bar) and that the name appears there only once. SYS-012 says only "in the top operation bar". |
| `SRS-030` | "When a DICOM series is active, the name shall be formatted … 'Unknown patient' …" | adds: the formatting and fallback order (SYS-012 has no format) |
| `SRS-030` | T1 | adds: formatted name and fallbacks in the context bar (SYS-012 T1/T2 cover placeholders and the series date only) |
| `SRS-030` | T2 | adds: no patient name in the brand/stepper row |
| `SRS-031` | "The page shall be reached from the system menu at the right end of the top bar and shall use the application theme, like the Settings page." | adds: the specific entry point and the theming. SYS-016 says only "reachable via application navigation". |
| `SRS-031` | T6 | adds: the system menu holds Release notes, which opens /release-notes (SYS-016 T1 says only "reachable") |
| `SRS-031` | T7 | adds: the theme tokens are used in the dark theme (not in SYS-016) |
| `SRS-037` | "… the Interpolate, Margin and Boolean controls of the structure panel …" (edited) | adds: where the controls are (the structure panel). SYS-004 says "interpolation, margin and boolean controls" without a place. |
| `SRS-037` | T1 (edited) | adds: names the contour bar, Undo/Redo and the structure-panel apply controls. SYS-004 T6 is generic: "no contour editing control". |
| `SRS-053` | "The tool rail repeats neither the contour tools nor Interpolate, Margin and Boolean, which the structure panel offers; the keys of the tools are unchanged." | adds: the tool rail has no structure operations. SYS-004 places the tools in the contour bar but says nothing about the rail. |
| `SRS-053` | T5 (edited) | adds: no Interpolate, Margin or Boolean in the rail (SYS-004 has no tool-rail test point) |

No sentence or test point repeats its parent.

## Issues
- [ ] `SWDD-006`: this item was updated by the CR, but its LeftSidebar paragraph still says "The select-patient command is colocated with patient identity and opens DicomRepoPanel's patient browser". It also still says "A compact Settings icon is kept in the lower-left system area because repository configuration is infrequent." Both contradict CR changes 1 and 8: the SYSTEM row and the Select patient button go, and the patient browser opens from the patient name in the context bar (SRS-048). The same paragraph's claim that LeftSidebar shows the patient name, MRN and image-set label does not match the current Workspace Selector header. Rewrite the paragraph to say that the Workspace Selector header holds Refresh and Close only, that the patient browser opens from the context bar patient command, and that Settings is reached from the top-bar system menu.
- [ ] `MODULE-008`: recorded as `unchanged` ("loses duplicate controls only"), but its Responsibilities still list "Patient name display in the primary toolbar header row, adjacent to the brand mark". Its interfaces list volumeStore reads for that display. That is exactly what CR change 5 and the new SRS-030/SWDD-012 remove. Add MODULE-008 to `affected_items` and change that responsibility to say the patient name is shown in the workspace context bar, or remove it. The `unchanged` reason does not hold.
- [ ] `SRS-031`: T6 also checks that "the Workspace Selector has no Release Notes link", but the content gives no basis for it: it says the page "shall be reached from the system menu", not "only from". Either drop that clause from T6 (the absence check can stay as a unit test without a test point), or say in the content that the system menu is the page's only entry point. The `verification_criteria` were also not updated for the new entry point and theming (T6, T7). Add a short clause, or leave both out of the criteria consistently. There is also a stray trailing space at the end of `content`.
- [ ] `SRS-031` / CR-059 `impact_analysis`: the second assumption says the system menu itself is "kept out of the requirements", yet SRS-031 now names "the system menu at the right end of the top bar" and T6 tests it. Reword the assumption: the menu's other items, keyboard behaviour and the About dialog stay out of the requirements, and only the Release notes entry point is required.
- [ ] `SRS-053`: "the keys of the tools are unchanged" describes the change, not the product; it is not observable on its own. Remove the clause, because T5 already states which keys choose which tools. Or replace it with "the keys F, G, B, E and D choose the contour tools".
- [ ] `SRS-030`: the `verification_criteria` ("appears once in the top bar, in the context bar, formatted as stated") only restate T1/T2. Shorten it to the acceptance outcome, or leave it to the test points.
- [ ] `MODULE-010`: the Responsibilities list now opens with two negative entries ("No About page …", "No Change Requests page …"). A module's responsibilities should say what it owns. Move these to a one-line note below the list, or remove them. Also fix the typo "an external link that open" (should be "opens").

---

# Design Review: CR-059 (round 2)

**Verdict:** Needs Revision

## Summary
Round 2 reviews commit 662f3c1 ("design(CR-059): answer review round 1"). All seven round-1 issues were answered, and six are fully resolved. MODULE-008 is now in `affected_items`: it drops the patient name beside the brand mark and takes on the system menu. The `unchanged` list adds SWDD-010, SWDD-017 and SWDD-019, the module's other SWDDs, with reasons that hold. SRS-031 now says the system menu is the page's only workspace entry point, which T6 needs. Its `verification_criteria` cover T6 and T7, and the stray space is gone. The CR assumption now says the menu is required only as the release notes entry point. SRS-053 drops "the keys of the tools are unchanged". MODULE-010 moves its negative entries into a note below the list and fixes the typo. SWDD-006 is mostly fixed: the Select patient command and the lower-left Settings icon are gone, and the Workspace Selector header is described correctly. The same paragraph, though, still carries two leftovers from the old design: a back-reference to the patient context and a closing claim that the sidebar keeps patient identity visible. The DHF would still contradict the delivered code, so the verdict stays Needs Revision. A related omission: SRS-049 places the Refresh control in "the patient context area", and the impact analysis should say why it still holds. Both fixes are one-line edits. Requirement level, risk reasoning (RISK-004, RCM-013) and the implementation notes are unchanged from round 1 and remain sound.

## Round-1 issues
| # | Item | Status |
|---|------|--------|
| 1 | `SWDD-006` stale Select patient command / Settings icon | Partly resolved: both claims are gone and the header is described correctly, but two stale phrases remain (new issue 1) |
| 2 | `MODULE-008` recorded unchanged, still lists the patient name | Resolved: in `affected_items`, responsibility replaced by the system menu, and the volumeStore read removed |
| 3 | `SRS-031` T6 "no Release Notes link" without basis; criteria not updated; trailing space | Resolved: the content says "and from no other control of the workspace", the criteria cover T6/T7, and the space is removed |
| 4 | `SRS-031` / CR assumption on the system menu | Resolved: the assumption now limits the requirement to the release notes entry point |
| 5 | `SRS-053` "keys of the tools are unchanged" | Resolved: clause removed; T5 states the keys |
| 6 | `SRS-030` `verification_criteria` restating T1/T2 | Resolved: reworded as one acceptance outcome (patient name in one place only, the context bar) |
| 7 | `MODULE-010` negative responsibilities, typo | Resolved: moved to a "Not pages" note; "opens" fixed |

## Repetition
Sentences added or changed in round 2 only (round-1 rows above still apply).

| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| `SRS-031` | "… and from no other control of the workspace …" (added to the entry-point sentence) | adds: the system menu is the only workspace entry. SYS-016 says only "reachable via application navigation" |
| `SRS-031` | criteria: "The system menu is the only workspace entry to the page (T6), and the page takes its colours from the theme tokens (T7)." | adds: acceptance outcome for T6/T7. Not in SYS-016 |
| `SRS-030` | criteria: "The top bar shows the active patient name in one place only, the context bar, formatted as stated." | adds: single placement within the top bar. SYS-012 says only "in the top operation bar" |

No sentence or test point repeats its parent.

## Issues
- [ ] `SWDD-006`: the LeftSidebar paragraph still says "The refresh icon is colocated with this patient context". After the rewrite, "this patient context" refers to nothing, because the sentence before it describes image sets and structure sets. The paragraph also still ends with "This keeps patient identity visible in the same region used by common TPS layouts". The Workspace Selector no longer shows patient identity, and the patient name is shown in the context bar (SRS-030). Say "The Refresh control in the header triggers DicomRepoPanel worklist refresh …". Then either drop the patient-identity clause or reword it, for example: "Patient identity stays in the context bar, which leaves DicomRepoPanel's vertical space to image sets, RT Structure Sets and future plan rows."
- [ ] CR-059 `impact_analysis` (omission): SRS-049 requires that repository refresh "stay in the patient context area" and that T4 show the refresh state "in the patient context area". CR change 8 moves the patient command to the context bar and leaves Refresh in the Workspace Selector header. That makes it ambiguous which area SRS-049 now means. Add SRS-049 to `unchanged` and give the reason that the Workspace Selector, opened from the patient name, is still the patient context area holding Refresh. Or, if the designer reads it differently, update SRS-049.
- [ ] `SRS-031` (editorial, optional): "… and from no other control of the workspace and shall use the application theme …" has two "and"s in a row. Add a comma before "and shall use".

---

# Design Review: CR-059 (round 3)

**Verdict:** Approved

## Summary
Round 3 reviews commit d78bc3f ("design(CR-059): answer review round 2"). The commit changes SRS-031, SWDD-006 and CR-059, and it resolves all three round-2 issues. In SWDD-006 the LeftSidebar paragraph no longer points back to a patient context that does not exist: the Refresh control is now described as "in the header". The closing claim about patient identity is replaced by a statement that Settings, Release notes and About are reached from the top-bar system menu and that the Workspace Selector has no system area. No part of the paragraph now contradicts SRS-030, SRS-048 or the CR's changes. The CR's `unchanged` list now records SRS-049, with a reason that holds: the Workspace Selector, opened from the patient name, is still the patient context area, and it keeps Refresh and its change indication. SRS-031 has the comma. `verify dhf` passes with no errors; its one warning is the general note that no MODULE declares `paths`, which this CR did not cause. `verify impact --cr CR-059` passes. The requirement level, the risk reasoning (RISK-004, RCM-013) and the implementation notes are unchanged from rounds 1 and 2 and remain sound.

## Round-2 issues
| # | Item | Status |
|---|------|--------|
| 1 | `SWDD-006` "this patient context" back-reference and the patient-identity closing claim | Resolved: "The Refresh control in the header triggers DicomRepoPanel worklist refresh …"; the closing sentence now says Settings, Release notes and About are reached from the system menu and the Workspace Selector has no system area |
| 2 | CR-059 `impact_analysis` omission of SRS-049 | Resolved: SRS-049 is in `unchanged`, and its reason (the Workspace Selector is still the patient context area and keeps Refresh, so T4 holds) holds |
| 3 | `SRS-031` double "and" (editorial) | Resolved: "… from no other control of the workspace, and shall use the application theme …" |

## Repetition
Round 3 adds no sentence or test point to a CRS, SYS or SRS. The SRS-031 edit is punctuation only. The round-1 and round-2 rows still apply, and no sentence or test point repeats its parent.

## Issues
No issues found.
