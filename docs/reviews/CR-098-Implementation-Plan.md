# CR-098 Implementation Plan

Describe who decides, approves and merges a change, now that the owner has delegated it.

## Current State
- On 2026-12-23 the owner delegated to the agent, in this order: opening and merging pull requests, then the approval of designs. The owner removed the required review on `main`. The 13 required checks and the up-to-date rule stay. The owner also stated that ContourLab is a test project whose goal is to build MedHarness.
- The owner approved the first version of this design, which kept the design approval with the owner. The second delegation came while it was being built. This version follows it and was decided by the agent.
- The plans, `CLAUDE.md`, the `medharness` skill and two workflow documents describe the owner as the one who approves designs and merges.

## Changes Required
- **`DHF/documents/plans/configuration_management_plan.md`**, section 4: the purpose of the project; who decides a design and what the move to `develop` records; when the agent merges; what is reserved to the owner; that a change can reach `main` without a person having read it.
- **`development_plan.md`** and **`maintenance_plan.md`**, section 5: the design is decided before the code, and a merge is not an approval.
- **`CLAUDE.md`**: Local by default, Design first, Change Workflow, PR Conventions, Failure and Replan.
- **`.claude/skills/medharness/SKILL.md`**, only the section "In this repository"; the part shipped by MedHarness stays as it is.
- **`docs/medharness_integration.md`** and **`docs/cr_spec_workflow.md`**: branch protection requires no approval; the merge is not a step only the owner can take.

## Edge Cases & Constraints
- The CI pipeline for CRs (`cr-lifecycle.yml`) still starts its stages from the owner's review. That does not change.
- A release pull request is merged only after the owner has signed it.
- The agent merges with the owner's account, so GitHub cannot tell the two apart.
- Earlier CRs were approved by the owner. The text says from which date the move to `develop` no longer means that.

## Tests
No new tests. The contract check and the workflow tests read `CLAUDE.md` and the skills.
