# CR-098 Implementation Plan

Describe who approves and who merges a change, now that the owner has delegated merging.

## Current State
- On 2026-12-23 the owner delegated opening and merging pull requests to the agent and removed the required review on `main`. The 13 required checks and the up-to-date rule stay.
- The configuration management plan (section 4) says the owner merges each pull request and that the merge is the approval of a change. `CLAUDE.md` tells an agent to ask before opening a pull request or merging, and to never merge without human approval. `docs/medharness_integration.md` says branch protection requires approvals.

## Changes Required
- **`DHF/documents/plans/configuration_management_plan.md`** (in the design commit), section 4: who merges and when; the approval of a change is the owner's approval of its design; a merge is not an approval; what is reserved to the owner; that code may be merged without a person having read it.
- **`DHF/documents/plans/development_plan.md`** section 5 and **`maintenance_plan.md`** section 5 (in the design commit): the approval is that of the design, not the merge.
- **`CLAUDE.md`**:
  - PR Conventions: the agent opens the pull request and merges it when the design is approved, every required check has passed on its latest commit, and no CI run or deploy of `main` is in progress. It never bypasses a check.
  - Change Workflow: the implementation stage is gated by the required checks and not by a human approval, except in the CI pipeline, where the code review stays a stage.
  - Failure and Replan: "Never merge without human approval" becomes "Never merge a change whose design the owner has not approved".
- **`docs/medharness_integration.md`**: the line on server-side enforcement: branch protection requires no approval since 2026-12-23.
- **`docs/cr_spec_workflow.md`**: the admin bypass is no longer needed to merge.

## Implementation Steps
1. Change the three files.
2. Run `verify dhf --strict`, `verify impact --cr CR-098`, the contract check and the workflow tests, which read `CLAUDE.md` and the skills.
3. Open the pull request and merge it under the new rule.

## Edge Cases & Constraints
- The CI pipeline for CRs (`cr-lifecycle.yml`) still starts its stages from the owner's review. That does not change.
- A release pull request is merged only after the owner has signed it.
- The agent merges with the owner's account, so GitHub cannot tell the two apart.

## Tests
No new tests.
