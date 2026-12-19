# Design Review: CR-071

**Verdict:** Approved

## Summary
Round 3. Every round-2 issue is resolved and the revision introduced no contradiction between SYS-029, SRS-067..069, SWDD-027, RCM-026, RISK-012 and the CR's `implementation_notes`. The three SRS repeats are cut (SRS-068 no longer restates the sum/difference formula, the uncovered-voxel clause or "leave the dose shown unchanged"; SRS-069 starts at what is new; SRS-067 T1 no longer repeats the frame-of-reference refusal). The reference dose is now cleared whenever the dose shown changes (SRS-069, SRS-069 T3, RCM-026, SWDD-027, notes), so the recorded cause has a control and a test. SWDD-027 keeps each dose with its study UID, re-reads the plan of the first or second dose on return with `loadPlanForDose`, and applies the result only while that dose is still shown. The stale check for the second dose now covers the instance asked for, the first dose and the image set. Unload is in SRS-067, T3, SWDD-027 and the notes. The combine worker's inputs are stated as copied and released. The notes agree with the SRS and SWDD-027 on naming (dose type and summation type), the reference rule, the test mapping (SRS-069 T1..T3, SYS-029 T5..T7), the second dose's own loading/error state, rebased `origin` and `frameOffsets`, and identity of a derived grid. The same-plan warning scope and location are stated; a test with a finer second grid exists (SRS-068 T1, notes); the difference tolerance is at the SYS level (SYS-029 T1); the incomplete notice reads "outside the region both doses cover" (SYS-029 T3); SWDD-027 carries a "Relation to SWDD-022" paragraph. `medharness verify dhf` exits 0. What remains is advisory.

## Round-2 issues
| Round-2 issue | State |
|---|---|
| Repetition in SRS-067/068/069 against SYS-029 | Resolved (table below). |
| Typed reference dose carried to another dose (RISK-012, RCM-026, SRS-069) | Resolved: cleared on every change of the dose shown; RCM-026 control; SRS-069 T3. |
| First dose's plan on return from a sum; study UID | Resolved in SWDD-027 and notes; covered by SYS-029 T6 ("the first and the second each show their own"). |
| Stale check for the second dose | Resolved in SWDD-027 (asked-for instance kept) and SRS-067 T4. |
| Notes against SRS and SWDD-027 (name, reference, test mapping, store state, `frameOffsets`, identity, unload) | Resolved. |
| Worker input copies | Resolved for the combine worker (copied, released after the answer). |
| Same-plan warning scope and location | Resolved (non-null plan on both; MULTI_PLAN overlap not detected; shown beside the name). |
| Finer-second-grid test, difference tolerance, incomplete wording, SWDD-022 cross-reference | Resolved. |

## Repetition
Parents: UC-007 for CRS-017; CRS-017 for SYS-029; SYS-029 for SRS-067..069; CRS-016 and SYS-024 for the changed SYS-024 sentence.

| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| `CRS-017` | the need (compare two doses, review a sum with DVH, statistics, goals) | adds: the need; UC-007 states flows only |
| `CRS-017` T1..T3 | | adds: the CRS has no test points of its own for the second dose |
| `SYS-024` | "shall not calculate dose from a plan or change a dose; the only dose it forms is the sum or difference (SYS-029)" | adds: narrows the old ban, stated once |
| `SYS-029` | choose a second dose; show first, second, sum or difference, always named | adds: the capability |
| `SYS-029` | sum reviewed as a loaded dose; difference as signed wash, DVH/statistics/goals not available | adds |
| `SYS-029` | combined only where both have a value; partly outside is incomplete | adds: coverage rule |
| `SYS-029` | refusals, same-plan warning, failed combination, no plan for a combination | adds (long, advisory) |
| `SYS-029` T1..T7 | | adds. T4 points to SYS-024 T2 rather than restating it |
| `SRS-067` | each other dose offered as a second; same checks (RCM-020); own loading state and refusal text beside the list | adds |
| `SRS-067` | failed second leaves first unchanged; replace, remove; removed by another first dose, unload, image set; late second dropped | adds |
| `SRS-067` T1 | other doses offered; relative-units refusal beside the list | adds |
| `SRS-067` T2..T4 | | adds |
| `SRS-068` | lattice of the first dose, box of covered voxels, interpolation as SRS-060 | adds |
| `SRS-068` | refused when no voxel is covered or the box would include an uncovered voxel | adds |
| `SRS-068` | frame, dose type and summation type of the pair, no referenced plan, a name | adds: identity |
| `SRS-068` | views keep responding; late result dropped | adds |
| `SRS-068` T1 | lattices of different spacing, origin, frame direction, finer second; combined dose on the first lattice | adds: lattice, frame direction, finer grid. The 0.5% sum tolerance echoes SYS-029 T1 (advisory) |
| `SRS-068` T2..T4 | | adds |
| `SRS-069` | name from the grid drawn; warning beside the name | adds: where the warning is shown and the source of the name |
| `SRS-069` | threshold on absolute value, no isodose lines, Gy never percentage | adds |
| `SRS-069` | changing the dose shown keeps settings, clears the reference, marks DVH recomputing | adds |
| `SRS-069` T1..T3 | | adds |

## Issues
No issues found.

## Advisories
- `SRS-068` T1 restates the 0.5% sum tolerance of SYS-029 T1; the new parts are the first lattice, frame direction and finer second grid. Consider saying "within the tolerance of SYS-029 T1".
- `SYS-029` still has nine sentences of display, refusal, coverage, warning, failure and plan handling and reads close to a feature list; the failure and plan-handling sentences could live in the SRS only.
- The same-plan warning does not fire for two PLAN doses that name no plan, and a MULTI_PLAN pair sharing plans passes. SWDD-027 says so; it does not say why this is accepted.
- `SWDD-027` does not say where the "same dose chosen twice" refusal sits; the notes put it first in `combineDoses` (and the list does not offer the loaded first dose). One sentence in SWDD-027 would close it.
- Memory: SWDD-027 and the notes state the steady state (first, second, one derived grid). The peak during a combination also holds the worker's input copies and the DVH worker's copy of the dose shown; say so for the 300x300x150 case.
- The notes for `RtdoseList.tsx` do not repeat that LOADED is marked by `first.sopInstanceUID`; SWDD-027 does.
- RISK-012's unchanged S4 / P2 grading is explained only in the CR assumptions; a line in RCM-026 or RISK-012 would keep it where the risk file is read.
- The CR `description` still promises side-by-side DVH curves; the assumptions defer them to a next CR that has no ID. Record it as an open item at close-out.
- `SWDD-022` itself carries no pointer to SWDD-027 (the pointer is in SWDD-027 only).
- Regulatory dimension is `follow_up` for the owner; keep that explicit in the PR.
