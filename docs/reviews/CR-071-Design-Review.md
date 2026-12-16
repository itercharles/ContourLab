# Design Review: CR-071

**Verdict:** Needs Revision

## Summary
Round 2. The revision resolves most of round 1. SYS-029 no longer holds the "does not calculate dose" statement a second time, and SRS-068/SRS-069 are cut back to what is new. SWDD-027 now fixes the identity of a derived grid, derives the name from the grid drawn, guards the DVH worker and its debounced timer, makes `RtdoseList` read `first`, gives the second dose its own loading and error state, and says what a failed combination does. SYS-029 adds the same-plan warning (T7) and names dose type and summation type. The threshold of a difference acts on its absolute value. RISK-012 has the new causes and its punctuation is fixed. SRS-061, SRS-063..066 are now in `unchanged` with reasons. The deferral of side-by-side DVH curves is recorded in the CR assumptions.

The verdict stays Needs Revision. (1) A few SRS sentences and test points still repeat SYS-029. (2) The CR's `implementation_notes` were not brought in line with the revised SRS and SWDD-027, so they now contradict them in several places (the name, the plan-taken reference, the test numbers, the store, `frameOffsets`). A developer who follows the notes would build what the SRS forbids. (3) A RISK-012 cause the revision itself added (a typed reference dose carried to another dose) has no control, and the design keeps exactly that behaviour. None of this changes the approach.

## Round-1 issues
| Round-1 issue | State |
|---|---|
| Repetition SYS-029 vs SRS-068/069 | Partly resolved: refusal list, difference wash, plan sentences and the scope sentences are gone from the SRS. Four repeats remain (see table). |
| Identity of the combined grid; the 'one beam' warning | Resolved in SWDD-027 and SRS-068 T3. The notes list fewer fields (see Issues). |
| Name derived from the drawn grid | Resolved (SRS-069 first sentence and T1, SWDD-027). The notes say it too. |
| Same-plan double counting | Resolved (SYS-029, T7, RCM-026, SWDD-027). Gaps in the advisories. |
| Dose type and summation in the name | Resolved in SYS-029 and SRS-068. The notes still say 'physical dose' (see Issues). |
| Threshold and unit of a difference | Resolved (SRS-069, SWDD-027). |
| Failed combination | Resolved (SYS-029, SRS-068 T4, RCM-026). |
| RISK-012 text and grading rationale | Text fixed. The rationale for an unchanged P2 sits only in the CR assumptions. One new cause is uncontrolled (see Issues). |
| DVH worker and schedule guard | Resolved (SWDD-027 and notes). |
| RtdoseList, PlanSummary, DosePanel, FourthViewport | Resolved in SWDD-027. The notes do not say `RtdoseList` reads `first`. |
| Second dose loading, error, stale state | Mostly resolved in SWDD-027 and SRS-067. The notes still say shared state, and the stale check names only the first dose and image set. |
| Memory and derived-grid caching | Rule is now single (keep one derived grid). The worker's input copies are still not stated. |
| Unload | In SWDD-027 (`clear`), not in SRS-067 or its tests, not in the notes. |
| SRS-061/063/064/065/066 reviewed | Resolved. |
| forward-planning-benchmark | Resolved: the notes name the file (line 70 quote). |
| Deferral of side-by-side DVH curves | Resolved: assumptions say it is the next CR and that two DVHs are compared by switching. The description is left as the owner wrote it (advisory). |

## Repetition
Parents: UC-007 for CRS-017; CRS-017 for SYS-029; SYS-029 for SRS-067..069; CRS-016 and SYS-024 for the changed SYS-024 sentence.

| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| `CRS-017` | the need (compare two doses, review a sum with DVH, statistics, goals) | adds: the need; UC-007 states flows only |
| `CRS-017` T1..T3 | | adds: the CRS has no test points of its own for the second dose |
| `SYS-024` | changed sentence "shall not calculate dose from a plan or change a dose; the only dose it forms is the sum or difference (SYS-029)" | adds: narrows the old ban. It is the only statement of it; SYS-029 no longer repeats it. |
| `SYS-029` | choose a second dose; show first, second, sum or difference, always naming dose type, summation type, unit | adds: the capability |
| `SYS-029` | the sum is reviewed as a loaded dose (SYS-024 to SYS-026) | adds: a reference to sibling requirements, not a copy |
| `SYS-029` | difference as signed wash with legend; DVH, statistics, goals not available, never passing | adds |
| `SYS-029` | combined only where both have a value; partly outside is incomplete as in SYS-025 | adds: coverage rule |
| `SYS-029` | refusals of same dose, dose type, summation type; same-plan warning; failed combination; no plan, beams, prescription | adds (nine sentences, close to a feature list: advisory) |
| `SYS-029` T1..T7 | | adds. T4 repeats SYS-024 T2 only by pointing to it. |
| `SRS-067` | each other dose offered as a second; same checks (RCM-020); own loading state and refusal beside the list | adds |
| `SRS-067` | failed second leaves first unchanged; replace, remove; late second dropped | adds |
| `SRS-067` T1 | frame of reference refusal | repeats: SYS-029 T4 "second dose of another frame of reference is refused as in SYS-024 T2". The relative-units and uncertainty-grid refusals and "beside the list" are new. |
| `SRS-067` T2..T4 | | adds |
| `SRS-068` | lattice of the first dose, box of covered voxels, interpolation as SRS-060 | adds |
| `SRS-068` | "the sum is first plus second and the difference second minus first" | repeats: SYS-029 "their sum, or the second minus the first" |
| `SRS-068` | "a voxel the second dose does not cover is never given a value" | repeats: SYS-029 "combined only where both have a dose value" (and SYS-029 T3 "no voxel one dose does not cover is counted as 0 Gy") |
| `SRS-068` | refused when no voxel is covered or the box would include an uncovered voxel | adds |
| `SRS-068` | frame, dose type, summation type of the pair, no referenced plan, name | adds: identity |
| `SRS-068` | views keep responding; late result dropped; failure leaves dose shown unchanged | adds. "Leave the dose shown unchanged" also repeats SYS-029 "A combination that fails shall say so and leave the dose shown unchanged"; the SRS adds only the late result. |
| `SRS-068` T1 | sum on lattices of different spacing and origin within 0.5% of the sum's maximum | repeats: SYS-029 T1 (same analytic sum, same tolerance). Adds frame direction and the difference tolerance. |
| `SRS-068` T2 | box, rotated grid refused, no voxel covered | adds |
| `SRS-068` T3 | sum of BEAM doses named as such, no one-beam warning, no plan | adds |
| `SRS-068` T4 | panel says combining; late result dropped; failure gives reason | adds |
| `SRS-069` | name from the grid drawn, not the choice | adds |
| `SRS-069` | "A difference shall be drawn with a legend of its signed values in Gy" | repeats: SYS-029 "signed colour wash in Gy with a legend". The rest of the sentence (no isodose lines, threshold on absolute value, no percentage) adds. |
| `SRS-069` | changing the dose shown keeps/drops/recomputes | adds |
| `SRS-069` T1 | name while combining | adds |
| `SRS-069` T2 | signed legend, no isodose lines, threshold on absolute value, no percentage | adds (the legend part repeats SYS-029 only as above) |
| `SRS-069` T3 | settings kept, plan-taken reference dropped, DVH marked | adds |

## Issues

Requirements quality
- [ ] `SRS-068`: three repeats remain. The sentence "the sum is first plus second and the difference second minus first", the clause "a voxel the second dose does not cover is never given a value", and T1's sum check against the analytic value all repeat SYS-029 and SYS-029 T1. Cut the first two; keep in T1 only what is new (frame direction, the difference tolerance, the first dose's lattice) or drop T1's sum part. Also cut "leave the dose shown unchanged" from the last sentence and keep "a late result dropped".
- [ ] `SRS-069`: "a legend of its signed values in Gy" repeats SYS-029. Start the sentence at what is new (no isodose lines; threshold on absolute value; read in Gy, never as a percentage).
- [ ] `SRS-067` T1: the frame-of-reference clause repeats SYS-029 T4. Keep the relative-units, uncertainty-grid and "beside the list" parts.

Safety of the combination (RISK-012)
- [ ] `RISK-012`, `RCM-026`, `SRS-069`: the cause "a reference dose typed for one dose still applied to another" was added by this revision, but SRS-069 keeps a typed reference when the dose shown changes (a 60 Gy reference typed for the first dose applies to an 80 Gy sum), and RCM-026 names no control for it. Either drop a typed reference when the dose shown changes to a different dose, or show the reference beside the dose name and add the control and a test point to RCM-026. Do not leave a recorded cause with no control.
- [ ] `SWDD-027`, `SRS-069`: returning to the first or second dose after a sum or difference needs its plan again (the sum has plan `none`). SWDD-027 reads the plan with `loadPlanForDose` for the second dose only, and `loadPlanForDose` needs the study UID, which for the first dose is not in the store. Say where the first dose's study UID is kept and that the plan of the first or second dose is reloaded (or kept) on return. Add a test that the first dose's plan shows again after a sum.
- [ ] `SWDD-027`: the stale-result check for a second dose names the first dose and the image set. It must also check that the second dose is still the one asked for. Add that to SWDD-027 (SRS-067 T4 can stay as is).

`implementation_notes` against the revised SRS and SWDD-027
- [ ] `implementation_notes`: the last Edge Case says "say 'physical dose' in the name". SYS-029 and SRS-068 name the dose type and summation type of the pair, and EFFECTIVE pairs are allowed. Replace with "name the dose type and summation type of the pair".
- [ ] `implementation_notes`, `doseStore.ts`: it says `setView` "drops a reference with a source when the view is not the dose the plan belongs to". SRS-069 and SWDD-027 drop a plan-taken reference whenever the dose shown changes. Make the notes say the SRS rule (and whichever rule is chosen for the typed reference, see above).
- [ ] `implementation_notes`, Tests: the mapping is stale. It names "SRS-069 T1 to T4" and "SRS-069 T5", but SRS-069 now has T1 to T3. Re-map: SRS-069 T1 (name while combining), T2 (difference), T3 (settings); SYS-029 T5, T6, T7 to the component tests; SRS-068 T4 and SRS-067 T4 (late result) to the unit tests.
- [ ] `implementation_notes`, Changes Required (`doseStore.ts`, `core/dose/doseCombine.ts`, `RtdoseList.tsx`): the notes do not say what SWDD-027 does: the second dose's own `secondLoading`/error state (the notes leave `setLoading`/`setLoadError` shared, which would show a second-dose refusal at the top of `DosePanel`), `RtdoseList` marking LOADED by `first.sopInstanceUID`, and `frameOffsets` and `origin` rebased to the box (the notes say "frameOffsets cut"). Align the notes with SWDD-027, or point them to SWDD-027 for these.
- [ ] `implementation_notes`, Identity of a combined grid: lists only the UID, frame, types and no plan. Add the empty `seriesInstanceUID` and the rebased `origin` and `frameOffsets`, or refer to SWDD-027.
- [ ] `SRS-067`, `implementation_notes`: unloading the dose (`Unload` in `DosePanel`, `clear`) removes the second dose and the derived grid in SWDD-027, but SRS-067 and its T3 name only another first dose and another image set, and the notes do not mention it. Add "unloading the dose removes both" to SRS-067 and T3, and one line to the notes.
- [ ] `SWDD-027`: memory. State whether the combine worker's input copies (first and second grids copied into the worker, as `DvhClient` does) are released after each combination, so the peak is known. The text counts first, second and one derived grid but not the worker's copy and the DVH worker's copy.

## Advisories
- `SYS-029` still has nine sentences of display, refusal, coverage, warning, failure and plan handling. It reads close to a feature list; consider moving the failure and plan-handling sentences to the SRS only.
- The same-plan warning fires only when both doses name the same non-null plan. Two PLAN doses that name no plan, or a MULTI_PLAN pair that shares plans, pass silently. Say so in SWDD-027 or extend the warning to a missing plan, and say why a MULTI_PLAN pair is allowed. Also say where the warning is shown (in the dose name, as round 1 asked).
- RISK-012's unchanged post-grading (S4 / P2) is explained only in the CR assumptions. A line in RISK-012's `risk_acceptability` text or in RCM-026 keeps it where the risk file is read.
- The CR `description` still promises "DVH curves and clinical goals of both side by side". The assumptions record the deferral to the next CR, but that CR has no ID. Name it as an open item at close-out so the description is not read as an undelivered deliverable.
- `SWDD-022` lists the fields of `DoseGrid` and the `unchanged` reason says its text still holds, while two fields are added. Add a cross-reference to SWDD-027.
- The sum depends on the order (the first dose's lattice sets the resolution) and a hot spot in a finer second grid can be missed. Add a test where the second grid is finer, and consider "on the first dose's grid" in the name.
- `SYS-029` T1 states no tolerance for the difference; SRS-068 T1 does (0.5% of the larger maximum). Say the difference tolerance at the SYS level, or point to the SRS.
- The incomplete notice in `DosePanel` ("outside the dose grid") should read "outside the region both doses cover" for a combination.
- Regulatory dimension is `follow_up` for the owner; keep that explicit in the PR.
