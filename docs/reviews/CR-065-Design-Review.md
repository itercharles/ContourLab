# Design Review: CR-065

**Verdict:** Needs Revision

## Summary
The CR adds clinical goals evaluated on the CR-064 DVH results and named goal protocols kept in browser-local storage. The DHF items fit what was asked. SYS-026 gets its own SYS rather than turning SYS-025 into a feature list. Each SRS covers one concern: evaluation in SRS-063 and protocols in SRS-064. SWDD-024 is concrete: it sets the check order, gives Dx one definition through `doseAtVolume`, fixes the rounding rule, derives verdicts on render and validates protocols by hand. RISK-012 and RCM-023 cover the new cause (a false verdict) conservatively. The implementation notes match the code as it stands. `computeDvh` keeps `doseAt` as a local closure. `volumeAtLeast` and `DOSE_TOLERANCE_GY` are as described. `percentBase` falls back to the maximum dose. `setGrid` and `clear` reset settings and `dvh`, and `installDoseReview` schedules only `selectedStructureIds`. Four things block approval. SYS-026 contradicts SWDD-024 and its own T4 on how a goal whose histogram is being recomputed is shown. The DVH target set is not refreshed when structures change without a goals change, so a goal can stay on "Evaluating…" forever. The form and the protocol validator disagree on whether a limit of 0 is valid. One sentence of SRS-064 has no test point that covers it.

## Repetition
| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| `CRS-016` | added clause "whether the dose meets the clinical goals I enter or reuse from a saved protocol" | adds: makes goal checking a stated user need. UC-007 step 5 describes the flow, not the need. |
| `CRS-016` | T2 | adds: UC-007 has no test points. This is the first acceptance test for goals and protocols. |
| `SYS-026` | S1 "let the user define clinical goals, each a limit on a dose or volume statistic of a named structure ... achieved value and whether it passes or fails" | adds: the goal as a limit on a structure statistic, plus the achieved value. CRS-016 only says "whether the dose meets the clinical goals". |
| `SYS-026` | S2 "shown as not evaluated, with the reason ... never pass in these cases" | adds: the cases where no verdict is given. Not in CRS-016. |
| `SYS-026` | S3 "save the goals as a named protocol on the workstation and apply it to another patient's dose, each goal finding its structure by name" | adds: storage on the workstation, use on another patient and matching by name. CRS-016 only says "reuse from a saved protocol". |
| `SYS-026` | S4 "A goal's verdict shall follow its structure's histogram when the contours change" | adds: not in CRS-016. Sibling SYS-025 covers only the histogram. |
| `SYS-026` | T1 | adds: analytic accuracy of each goal form. CRS-016 T2 is a workflow test. |
| `SYS-026` | T2 | adds: the not-evaluated cases. |
| `SYS-026` | T3 | adds: a protocol gives the same verdicts as goals entered by hand. CRS-016 T2 only applies a protocol. |
| `SYS-026` | T4 | adds: the evaluating state after a contour edit. |
| `SRS-063` | S1 goal forms and limit units | adds: lists the forms and units. SYS-026 S1 says only "a dose or volume statistic". |
| `SRS-063` | S2 match by name, ignoring only case and surrounding spaces | adds: the exact rule behind SYS-026's "finding its structure by name" and "matches more than one". |
| `SRS-063` | S3 verdict decided on the value as shown, equality passing | adds: not in SYS-026. |
| `SRS-063` | S4 a Dxcc goal larger than the volume is not evaluated | adds: a case SYS-026 S2 does not list. |
| `SRS-063` | S5 a goal structure's DVH is computed without being selected, and the verdict is stated in words | adds: not in SYS-026. |
| `SRS-063` | T1–T5 | adds: each goes below SYS-026 T1/T2 to the hand-computed example, rounding boundaries, matching rule, Dxcc limit and display. |
| `SRS-064` | S1 save, list, apply by replacing, delete, in browser-local storage | adds: listing, replace on apply, delete and the storage medium. Overlaps SYS-026 S3 only on "save ... and apply". |
| `SRS-064` | S2 confirmation before replace and delete | adds |
| `SRS-064` | S3 no patient data | adds |
| `SRS-064` | S4 a damaged protocol is refused, and none of its goals applied | adds |
| `SRS-064` | S5 current goals stay across dose and image set loads | adds |
| `SRS-064` | T1–T5 | adds: none restates a SYS-026 test point. |

## Issues
- [ ] `SYS-026`: S2 says a goal "shall be shown as not evaluated, with the reason, when the structure's histogram is incomplete **or being recomputed**". SWDD-024 shows a recomputing or missing DVH entry as status `evaluating` ("Evaluating…"), and SYS-026's own T4 says the goal shows "as being evaluated", so the requirement contradicts its design and its own test. Fix: drop "or being recomputed" from the not-evaluated list and add, for example: "...and shall be shown as being evaluated while its histogram is computed; it shall never pass in any of these cases." Then check that RCM-023's wording ("its histogram is incomplete or being recomputed ... it says why instead") still matches. A recomputing goal shows "Evaluating", not a reason.
- [ ] `SWDD-024` (and the CR's `implementation_notes`, doseReview step): `installDoseReview` schedules newly matched structures only "when the goals change". The contour path only reschedules on a change of contour identity (`doseReview.ts`, structure-store subscription). Some changes alter which structure a goal matches without changing the goals: renaming a structure, adding or deleting one, loading another RTSTRUCT, or switching `activeStructureSetId` while a dose is loaded. A goal that then matches a structure with no DVH entry falls into the "no DVH entry yet → evaluating" branch and shows "Evaluating…" forever. Fix: SWDD-024 should say that `dvhTargetIds()` is recomputed on every structure-store change as well as on goals changes, and that every target id with no DVH entry is scheduled. The implementation notes should add a `doseReview.test.ts` case for it (rename a structure to a goal's name, or load a second structure set, and expect a verdict).
- [ ] `SWDD-024` / CR `implementation_notes`: the two validation rules disagree. The form allows a "limit ≥ 0 and finite" (Edge Cases). The protocol reader requires "finite positive numbers". A goal such as `V20Gy ≤ 0 cc` could then be added and saved, but be listed as damaged after a reload. Fix: state in SWDD-024 that the protocol reader validates each goal with the same `validateGoal` the form uses, and give one rule for the limit (≥ 0 is the sensible one).
- [ ] `SRS-064`: S5 says the current goals stay "when another dose **or image set** is loaded". T5 tests only "another dose", and the CR's planned `doseReview.test.ts` covers only `setGrid`. Changing the image set goes through `clear()` (unloadDose), which is a different path. Fix: extend T5 to "...when another dose or image set is loaded", or drop "or image set" from S5. Optionally move S5 to SRS-063, since it is about the current goals, not about protocols.
- [ ] `SWDD-024` (advisory, not blocking): the limit unit `'percent'` means percent of the reference dose for a dose goal and percent of the structure for a volume goal. The model types allow combinations that make no sense, for example a `cc` limit on a `mean` goal. Ask `validateGoal` to reject a limit unit that does not suit the goal kind, and to require `volume` only for `dose-at-volume` and `dose` only for `volume-at-dose`. Add a case to the protocol storage test.

---

# Design Review: CR-065 (Round 2)

**Verdict:** Approved

## Summary
I checked every round 1 issue against the current items and found all of them resolved. (1) SYS-026 S2 now lists only missing or ambiguous structure, incomplete histogram and missing reference as not evaluated. It adds "as being evaluated while its structure's histogram is computed", which agrees with SWDD-024's check order (no entry or recomputing → evaluating), with SYS-026 T4 and with RCM-023 ("while its histogram is computed it shows as being evaluated"). (2) SWDD-024 and the implementation notes now re-derive the DVH target set on every goals change and every structure-store change (rename, add or delete, another RTSTRUCT, another active set), and schedule each target that has no DVH entry. A `doseReview.test.ts` case is planned for a rename and for a structure-set switch. (3) One `validateGoal` now serves both the form and the protocol reader, with limit ≥ 0. The storage test includes a limit-0 round trip. (4) SRS-064 T5 now covers both another dose and another image set, and the planned test exercises `setGrid` and `clear`. (5) The advisory was taken: `validateGoal` rejects limit units that do not suit the kind, and allows `volume` and `dose` parameters only on their own kinds. Reviewed afresh, the design still matches the code. `computeDvh` keeps `doseAt` as a mm³ closure. `volumeAtLeast` and `DOSE_TOLERANCE_GY` are as described. `formatDose` and the DVH table round to 0.01 Gy, 0.1% and 0.01 cm³, the steps SWDD-024 names. The structure-store subscription in `installDoseReview` today returns early unless `structureSets` changes, and the notes say this path must widen. The other changed items (UC-007, CRS-016, MODULE-011, SYSARCH-001, RISK-012) are unchanged since round 1 and still hold. The two remaining points below are advisory.

## Repetition
Round 1's table still holds for every sentence and test point that did not change. Only the changed or new sentences are listed here.

| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| `SYS-026` | S2 (revised) "...not evaluated, with the reason, when its structure is missing or its name matches more than one structure, when the structure's histogram is incomplete, or when the goal is in percent of the reference dose and no reference dose is set, and as being evaluated while its structure's histogram is computed; it shall never pass in any of these cases" | adds: the no-verdict cases and the evaluating state. CRS-016 has neither. |
| `SRS-064` | T5 (revised) "...when another dose is loaded and when another image set is opened" | adds: covers the image-set path of S5. SYS-026 has no matching test point. |

## Issues
No blocking issues found.

- [ ] `SWDD-024` / CR `implementation_notes` (advisory): the target-set rule names goal changes and structure-store changes, but not a newly loaded grid or a change of selection. Today the grid branch of `installDoseReview` schedules only `selectedStructureIds`. Goals survive `setGrid` and `clear` (SRS-064 S5), so if a developer keeps that branch as it is, loading a dose while goals exist leaves every unselected goal on "Evaluating…". This is the CRS-016 T2 and SRS-064 T5 flow. Fix: in SWDD-024 say "on a new grid every target in `dvhTargetIds()` is scheduled". In the notes, add a `doseReview.test.ts` case: goals set, then a dose loaded, then a verdict shown without selecting the structure.
- [ ] `SWDD-024` / CR `implementation_notes` step 2 (advisory): `doseAtVolume(result, cc)` takes cm³, while today's `doseAt` compares in mm³ with a slack of 1e-9 mm³. If the stats' Dx is routed through cc (x/100 × `insideVolumeCc`), the slack must be scaled to cm³ (1e-12) or the comparison kept in one unit. Otherwise d95, d98, d50 and d2 could move by one sample at exact boundaries. Fix: state the slack and the unit in SWDD-024, or keep the shared helper in mm³ internally. The existing dvh tests, which the notes require to stay green, should catch any drift.
