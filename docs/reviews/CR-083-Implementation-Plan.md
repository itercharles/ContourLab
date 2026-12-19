# CR-083 Implementation Plan

Run the CR workflow tests only on pull requests that can change their result.

## Current State
- `.github/workflows/ci-pipeline.yml`, job `medharness-contract` (check name `Check | MedHarness Contract (CLI · workflow tests · actionlint)`): steps checkout, `medharness-setup`, the contract check (writes `verify-contract-junit`, uploaded always), `Run CR workflow tests` (one unittest process per `tests/workflow/test_*.py`, four at a time), actionlint. It has no `needs`; `compliance` and `cr-branch-validation` do not depend on its steps, and `compliance` needs the job.
- In recent runs this job takes 390 to 470 s; every other job takes 20 to 130 s, so a run lasts 8 to 10 minutes because of it. The workflow tests are most of that time (about 8 minutes serial, more than 200 tests, the release-signing module alone about 150 s).
- `changes` (`Setup | Detect Changed Scope`) already sorts a pull request's files into flags and forces every flag true on main and manual runs.
- What the workflow tests read from the repository (grep of `tests/workflow`): `DHF/`, `scripts/ci/`, `scripts/deploy/`, `.github/workflows/`, `.github/actions/`, `CLAUDE.md`, `.claude/`, `apps/client/nginx.conf`, the Dockerfiles and compose files (image scan test), `requirements.txt` and the MedHarness setup, `docs/` (plan file text). They do not read product source under `apps/*/src`, `apps/api` code or `packages/`.

## Changes Required
- **`.github/workflows/ci-pipeline.yml`** (modify):
  - `changes`: new output `workflow_tests` (from the `scope` step). It is `true` on main and manual runs, when the changed-file list cannot be read, and when any changed file matches `DHF/*`, `.github/*`, `scripts/*`, `tests/workflow/*`, `.claude/*`, `docs/*`, `CLAUDE.md`, `AGENTS.md`, `requirements.txt`, `pytest.ini`, `docker-compose*`, `apps/client/Dockerfile`, `apps/api/Dockerfile`, `apps/client/nginx.conf`, `package.json`, `pnpm-workspace.yaml`. A file in no list that is also not product code (the existing `*)` unknown branch) counts as a match too, as that branch already forces a full run. Product-code-only changes (`apps/client/src`, other `apps/*` code, `packages/shared-types/src`) leave it `false`.
  - `medharness-contract`: add `needs: [changes]`; the step `Run CR workflow tests` gets `if: needs.changes.outputs.workflow_tests == 'true'`. The contract check, the artifact upload and actionlint run on every pull request as today. The job name does not change, so the required check name does not.
  - Comment above the step: why it is conditional, and that main still runs everything.
- **`tests/workflow/test_ci_scope.py`** (modify, from CR-080): add cases that run the real `scope` step: a change to each of the paths above sets `workflow_tests` true; a change to `apps/client/src/x.ts` or `packages/shared-types/src/x.ts` alone sets it false; main and manual runs set it true; an unreadable change list sets it true.
- **A guard test** (same file): every top-level path the workflow tests read from the repository (`REPO / "<dir>"` in `tests/workflow/*.py`) is covered by the trigger list, so a new test that reads a new directory fails here until the list is extended.
- **`tests/workflow/test_ci_concurrency.py` / other tests**: unchanged.
- Delete nothing. No DHF items change.

## Implementation Steps
1. Add the `workflow_tests` output and the matching logic to the `scope` step; add `needs: [changes]` and the step condition to `medharness-contract`.
2. Extend `test_ci_scope.py` with the cases and the guard test; run it, then the whole workflow suite.
3. Mutation check: remove one path from the list and see the guard or the matching test fail.
4. actionlint, `check_medharness_contract.py` (it parses the contract job), `check_module_paths.py`, `verify dhf`, `verify impact --cr CR-083`.
5. Open the pull request. Its own run changes `.github/`, so it runs the workflow tests: the first live test of the false case is the next product-code-only pull request, which should show the step skipped and a run of about 2 to 3 minutes.

## Edge Cases & Constraints
- The risk is a pull request that breaks a workflow test without touching a listed path, and is merged. Main always runs the full suite after the merge and would show it; the pull request itself would have shown a skipped step. The guard test and the unknown-path rule keep the list from drifting silently.
- `needs: [changes]` adds about 10 to 20 seconds before the contract job starts (checkout with full history). Net effect on a pull request that skips the tests is large; on one that runs them it is a small cost.
- `cr-validation` stays outside `needs`; `changes` and `cr-validation` run in parallel.
- A skipped step leaves the job and its check green, as for the other conditional jobs. The coverage gate downloads `verify-contract-junit`, which comes from the contract check and is still produced every time.
- Manual runs (`workflow_dispatch`) and main pushes force the flag true, as for the other flags.
- The release-signing and other slow modules are not split; that is a separate option if the remaining time still matters.

## Tests
No requirement test points. Workflow tests in `tests/workflow/test_ci_scope.py`:
- scope step, per path: true for each trigger path; false for product-code-only changes; true for main, manual and unreadable lists.
- Guard: the top-level paths read by `tests/workflow` are all covered by the trigger list.
- The job keeps its name, has `needs` containing `changes`, and the workflow-tests step carries the condition while the contract check and actionlint steps do not.
