# Design Review: CR-066

**Verdict:** Approved

## Round 2 (2026-12-13)

**Verdict:** Approved

### Summary
Round 1's one blocking issue is resolved. A plan total could become the reference for a partial (BEAM, FRACTION and similar) dose. The design now withholds "Use as reference" unless the loaded dose's DoseSummationType is PLAN, and says why. MULTI_PLAN and an empty summation type are withheld too. The decision is carried consistently through every level: a requirement sentence and test point T5 in SYS-027, an alternative flow in UC-007, a stated rule and panel text in SWDD-025, an RCM-024 sentence that ties it to SYS-027 T5, and implementation notes with a `plan-reference-withheld` test id and component tests for BEAM, FRACTION, MULTI_PLAN, empty and PLAN. That is the RISK-012 cause "a single beam or fraction dose is judged as the whole plan", now controlled for the plan-taken reference. Most round 1 advisories were also taken up. SYS-027 now names "identification", "prescription" and "beams with their geometry and monitor units" instead of a field list. The beam table column is headed "MU/fx". SWDD-025 and the edge cases state the structure-set comparison limit. UC-007's alternative flow covers names-none, cannot-be-read and ion plan. Implementation step 6 checks every e2e series count. The item set is unchanged: four created, six updated, all needed. The design still fits the client-side, read-only DICOMweb architecture (SYSARCH-001/002, MODULE-011), and `verify dhf` passes. The changed sentences add to their parents and none repeats one. Two small advisories remain.

### Repetition
Sentences and test points added or rewritten since round 1. Those unchanged since round 1 keep their round 1 marks below.

| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| `SYS-027` | "...find in the DICOM repository the RT Plan the dose names as its plan and show it read-only: its identification and approval status, its prescription, and its beams with their geometry and monitor units." | adds: which plan, read-only, approval status, beam geometry and MU. CRS-016 says only "prescription and beams" |
| `SYS-027` | "For a dose that covers the whole plan, the user shall be able to take a target's prescription dose as the reference dose in one action ... for any other dose the action shall be withheld with the reason." | adds: the action is limited to whole-plan doses, and the refusal is shown. CRS-016 and CRS T3 do not mention it |
| `SYS-027` | T5 | adds: withholding for one beam, one fraction, several plans or a summation type not stated. No CRS test point covers it |
| `UC-007` | Alt flow "The plan cannot be shown (the dose names none, ..., it cannot be read, it is an ion plan, ...)" | adds: completes the failure cases. UC is the root and has no parent |
| `UC-007` | Alt flow "The dose covers less than the whole plan: the system does not offer the plan's prescription as the reference dose and says why" | adds: the withheld-reference flow. UC is the root |
| `CRS-016` | verification_criteria "...with its plan, each structure's DVH and dose statistics, and its clinical goals." | adds: an acceptance condition that sums up T1 to T3 instead of restating them. Not a requirement sentence |

### Issues
No issues found.

#### Advisories (non-blocking)
- `CR-066` impact_analysis: the `test` dimension reason still says "SYS-027 T1-T4". It should say T1-T5, since T5 was added in this round.
- `CR-066` implementation notes vs `SWDD-025`: the notes mark a beam `Setup` when "deliveryType is SETUP or SETUP-like other than TREATMENT/empty". SWDD-025 says "a SETUP delivery type marked Setup". DICOM also defines OPEN_PORTFILM, TRMT_PORTFILM and CONTINUATION, so state which values get the badge (SETUP only, or SETUP plus the portfilm types) and make the notes and SWDD-025 match.
- `SWDD-025`: round 1's suggestion to choose the fraction group from the dose's ReferencedFractionGroupSequence is now moot for the reference action, because only PLAN doses are allowed and they cover every group. Showing all groups is fine. Nothing to change.
- Impact analysis: the `unchanged` reasons still hold. The SRS-060, SYS-026, SWDD-024 and RCM-023 reasons are, if anything, strengthened by the PLAN-only rule. The soup, regulatory and security `not_required` verdicts hold. RISK-012's post-control P2 is reasonable now that the partial-dose cause is controlled.

## Round 1

**Verdict:** Needs Revision

### Summary
CR-066 adds a read-only RT Plan summary to dose review: the plan the loaded dose names is read from DICOMweb metadata, shown in the dose panel, and its target prescription can be taken as the reference dose. The item set is right-sized: one SYS (SYS-027), one SRS (SRS-065), one SWDD (SWDD-025), one RCM (RCM-024), plus updates to UC-007, CRS-016, MODULE-011, SYSARCH-001/002 and RISK-012. Every item is needed, and the design fits the established DoseReview architecture: client-side, DICOMweb read-only, nothing persisted, no new SOUP. SWDD-025 and the implementation notes are concrete enough to hand off, with DICOM tags, reasons, store shape, the stale-read guard and the fixtures all specified. No sentence repeats its parent. One design gap blocks approval. "Use as reference" puts the plan's total TargetPrescriptionDose on whatever dose is loaded, including a BEAM or FRACTION dose, which SRS-059 explicitly allows to load. Percentages and percent-based clinical goals would then be wrong by roughly the number of fractions, and the "from <plan>, <target>" label would make the wrong value look authoritative. RISK-012 already names both causes ("a single beam or fraction dose is judged as the whole plan" and "percentages of the wrong reference"), and RCM-024 does not control them.

### Repetition
| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| `CRS-016` | (added clause) "...the prescription and beams of the plan it was calculated for..." | adds: turns UC-007 step 2's narrative into a stated clinician need tied to the existing "so that I can judge..." purpose; the UC is the flow, not a requirement |
| `CRS-016` | T3 | adds: a verifiable acceptance check; UC-007 has no test points |
| `SYS-027` | "When an RT Dose is loaded, the system shall find ... the RT Plan the dose names ... and show, read-only, the plan's label, intent and approval status, its prescription ... and each beam with ..." | adds: which plan (the one the dose names), read-only, and the observable fields; CRS-016 says only "prescription and beams" |
| `SYS-027` | "When the dose names no plan, the plan is not in the study, it cannot be read, or its frame of reference differs ... show no plan ... and say why." | adds: failure cases and how they are shown; not in CRS-016 |
| `SYS-027` | "A value the plan does not hold shall be shown as absent, never filled in." | adds: rule against filling in values |
| `SYS-027` | "The user shall be able to take a target's prescription dose as the reference dose in one action, and while it is in use the reference dose shall name the plan and target..." | adds: the source is named; CRS-016 content is silent (CRS T3 only says the prescription is taken) |
| `SYS-027` | "The system shall not change the plan." | adds: read-only boundary |
| `SYS-027` | T1 | adds: shown values equal stored values (CRS T3 says only that they are read) |
| `SYS-027` | T2 | adds: the four no-plan cases |
| `SYS-027` | T3 | adds: the source is named, and typing removes it; goes beyond CRS T3's "takes the prescription dose as the reference dose" |
| `SYS-027` | T4 | adds: absent values |
| `SRS-065` | "The dose panel shall show the plan under the loaded dose, and the plan shall be replaced or removed whenever the dose is." | adds: where the plan is shown and that it follows the dose's lifecycle |
| `SRS-065` | "An arc beam shall show its start and stop gantry angles ..., a setup beam shall be marked ..., a plan with more than one fraction group shall show each group..." | adds: arc, setup and multi-group presentation; SYS-027 lists only angles per beam |
| `SRS-065` | "A plan whose approval status is not approved shall carry a warning that says its status in words." | adds: the warning; SYS-027 only shows the status |
| `SRS-065` | "An RT Ion Plan shall not be shown, and the panel shall say why." | adds: a new refusal case outside SYS-027's four |
| `SRS-065` | "When the plan names a structure set other than the one shown, the panel shall say so." | adds: structure-set mismatch notice |
| `SRS-065` | T1 | adds: replacement and removal with the dose |
| `SRS-065` | T2 | adds: arc and setup beams |
| `SRS-065` | T3 | adds: approval warning and ion refusal |
| `SRS-065` | T4 | adds: structure-set notice |
| `SRS-065` | T5 | adds: several fraction groups and several targets (SYS-027 T3 covers one target) |

### Issues
- [ ] `SYS-027` / `SRS-065` / `SWDD-025` / `RCM-024`: Taking the plan's total TargetPrescriptionDose as the reference for a dose whose DoseSummationType is not the whole plan (BEAM, FRACTION, CONTROL_POINT and similar, which SRS-059 loads with only a warning) makes isodoses, percent readouts and percent goals wrong by about the number of fractions or beams, under a label that names the plan. This is a cause RISK-012 already lists, and RCM-024 leaves it uncontrolled. The design needs a stated decision, with a requirement sentence, a test point, an RCM line and an implementation note. For example, disable "Use as reference" with a reason when the summation type is not PLAN or MULTI_PLAN, or require an explicit warning on the reference source. Consider also whether the dose's ReferencedFractionGroupSequence should choose the fraction group shown.

#### Advisories (non-blocking)
- `SYS-027`: The content reads close to a field list (label, intent, status, prescription, fractions, nine beam attributes). Consider "the plan's identity, approval status, prescription and beam geometry and monitor units", and leave the field list to the SRS/SWDD and test points.
- `SYS-027`: It names "label" but not the plan name, which the CR description, SWDD-025 and the panel all show. Align the text or accept the omission knowingly.
- `SWDD-025` / implementation notes: BeamMeterset is monitor units per fraction, while the prescription shown is a total. Label the column "MU/fx" (or similar) so the two are not read on the same basis.
- `SWDD-025`: The structure-set notice compares SOP Instance UIDs only, so a repository structure set edited locally after loading gets no notice. This is acceptable given the existing sync-state display, but worth stating as a known limit.
- `CRS-016`: The updated verification_criteria now restates T3 (as it already restated T1/T2). Consider trimming it to the acceptance condition.
- `UC-007`: The alternative flow covers "not in the repository or belongs to other images" but not "names no plan", "cannot be read" or "RT Ion Plan". Optional to add, since SYS-027/SRS-065 cover them.
- Implementation notes, step 6: adding an RTPLAN series to the phantom study may change study series counts in repository-browser e2e tests. Image series are filtered to CT, but check every e2e assertion that counts series per study, not only the dose list count.
- Impact analysis: the `unchanged` reasons hold (SRS-060, SYS-026, RCM-020 to RCM-023, SWDD-022/023/024, MODULE-002, SWDD-002). The soup, regulatory and security `not_required` verdicts hold, since only existing DICOM JSON readers are used and nothing is persisted or exported. Leaving RISK-012's post-control probability at P2 is reasonable once the issue above is controlled.
