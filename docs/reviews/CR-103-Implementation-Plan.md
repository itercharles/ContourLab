# CR-103 Implementation Plan

Name the files each design item of the dose review module describes.

## Current State
- MODULE-011 has 6 design items and 12 requirements. A change to any of its files asks for all of them.
- CR-099 changed one colouring rule and its legend and had to give a reason for 16 further items.
- SWDD-022 and SWDD-027 name `RtdoseList.tsx`, removed by CR-084. `RepoPatientTree.tsx` shows the doses now.

## Changes Required
`paths` on each item (under `apps/client/src/`, tests included):

| Item | Files |
|---|---|
| SWDD-022 | rtdoseImport, doseSampling, doseReview, testDoseGrid, phantomDose, doseStore, DosePanel, DoseLayer |
| SWDD-023 | dvh, dvhClient, dvhWorker, doseSampling, doseReview, doseStore, useDoseStructures, DvhPlot |
| SWDD-024 | clinicalGoals, protocolStorage, testMemoryStorage, dvh, doseReview, doseStore, ClinicalGoalsSection |
| SWDD-025 | rtplanSummary, rtdoseImport, testRtplan, doseReview, doseStore, PlanSummary, PlanWithoutDose, DosePanel |
| SWDD-026 | beamGeometry, rtplanSummary, testRtplan, doseStore, PlanSummary, BeamLayer |
| SWDD-027 | doseCombine and its worker and client, doseSampling, doseReview, doseStore, DosePanel, PlanSummary, ClinicalGoalsSection, DoseLayer, DvhPlot |

SWDD-022 and SWDD-027 name `RepoPatientTree.tsx`. It belongs to MODULE-002, so it is not in `paths`.

## Edge Cases & Constraints
- A file is named by every item it serves. A shared file named by one item only would hide the others from the check.
- A file that no item names reaches all six, so a new file is never missed.
- MedHarness 0.108.0 does not reach a design item of another module. SWDD-006 has to be reviewed by hand when `DicomRepoPanel.tsx` changes.

## Tests
None: no code changes. The next change in this module is compared with CR-099: the items the check asks for, and whether one that mattered was left out.
