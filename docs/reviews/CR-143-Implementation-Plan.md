# CR-143 Implementation Plan

Replace the Review stage by a Plan stage for evaluating a plan.

## Current State
- The stages Edit, QA and Review all concern contours. Review holds a disabled "Approve & Sign" button and nothing else.
- Statistics, goals, beams and control points share a 320 px column with the structures and the dose settings.
- Stages passed get a tick although nobody finished them.

## Reference
Seen in public videos: Eclipse has separate workspaces for contouring, planning and plan evaluation. RayStation has a plan evaluation module, with DVH, clinical goals and dose statistics as tabs and the beam table along the bottom. How they approve a plan was not seen.

## Design
- **Stages** Edit, QA, Plan. Nothing is marked as done.
- **Panel below the views** in the Plan stage. *Evaluation*: statistics beside goals. *Beams*: beam table beside the segments or control points.
- **Fourth view** turns from 3D to the DVH on entering, so that curves, statistics and goals are seen together. DVH and BEV stay.
- **Right column** keeps the structure list, dose settings, comparison, and the plan's identity, prescription and fractions.
- **Contour editing** belongs to the Edit stage. Adding and deleting structures is withheld with it, because Undo is.
- **One statistics table**: the narrow one of the dose panel and the one under the large DVH are replaced.

Approval is left out: it needs users, roles and signatures, none of which exist here.

## Changes Required
- New: `PlanStagePanel.tsx`, `PlanBeams.tsx`. Changed: `WorkspaceLayout.tsx`, `Toolbar.tsx`, `StructurePanel.tsx`, `DosePanel.tsx`, `PlanSummary.tsx`, `ClinicalGoalsSection.tsx`, `DvhPlot.tsx`, `DvhPlotTable.tsx`, `uiStore.ts`, `doseStore.ts`, `rtplanSummary.ts`.
- DHF: new SRS-078, SWDD-029; changed SYS-004, SRS-037, SRS-061 to SRS-066, SRS-077, SWDD-004, SWDD-006, SWDD-021, SWDD-023 to SWDD-025.

## Edge Cases & Constraints
- A plan without a dose opens on Beams. Without a dose or plan, and for a difference, the panel says what is missing.
- The statistics are no longer visible in the Edit stage; the DVH still is.
- The name of an incomplete structure is never pushed out by its note.

## Tests
- Stage gating, what each tab shows and what is missing; the linked cursor of plot and table.
- End to end: statistics, goals and beams of the phantom plan read in the Plan stage.
