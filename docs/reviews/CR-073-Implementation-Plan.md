# CR-073 Implementation Plan

Cancel CI runs that a newer run or a closed pull request has made pointless.

## Current State
- `.github/workflows/ci-pipeline.yml` (name CI): triggers `push` on main, `pull_request` types `[opened, synchronize]`, `workflow_dispatch`; no `concurrency`. Fifteen jobs; `compliance` is the required Test Coverage gate and treats a `cancelled` needed job as a failure; `generate-artifacts` runs on main only.
- `.github/workflows/deploy.yml` starts on `workflow_run` of CI completed on main and acts only when the conclusion is `success` and the event is `push`; its own group `deploy-production` has `cancel-in-progress: false` on purpose (a deploy killed mid-build leaves the stack half updated). `cr-lifecycle.yml`, `issue-to-cr.yml` and `release-finalize.yml` also keep `cancel-in-progress: false`.
- `cr-lifecycle.yml` (gen-code-push, revise-code-push) and `cr-complete.yml` find the CI run of a branch with `gh run list --workflow ci-pipeline.yml --event pull_request` and `gh run watch --exit-status` it; a cancelled run makes `gh run watch` fail.
- `.github/` is in `unowned_paths`, so no MODULE owns these files.

## Changes Required
- **`.github/workflows/ci-pipeline.yml`** (modify): add a top-level `concurrency` block after `permissions`:
  group `ci-${{ github.event_name == 'pull_request' && format('pr-{0}', github.event.pull_request.number) || github.event_name == 'push' && 'main' || github.run_id }}` and `cancel-in-progress: ${{ github.event_name != 'workflow_dispatch' }}`. A pull request has one group by its number, main has one group, a manual run has its own group by run id and is never cancelled. Add a comment above it that says why, and what the watchers in cr-lifecycle and cr-complete do with a cancelled run.
- **`.github/workflows/ci-cancel-closed.yml`** (new): name `CI · Cancel runs of a closed pull request`; trigger `pull_request` types `[closed]`; `permissions: {actions: write, contents: read}`; one job, same `runs-on` expression as the other jobs, `if: github.event.pull_request.head.repo.full_name == github.repository`, no checkout. One step with `env` `GH_TOKEN`, `REPO`, `BRANCH` (head ref) and `HEAD_SHA` (head sha): for each status `queued`, `in_progress`, `waiting`, `pending`, list `gh run list --repo "$REPO" --workflow ci-pipeline.yml --branch "$BRANCH" --event pull_request --status "$status" --json databaseId,headSha`, keep those whose `headSha` is `$HEAD_SHA`, and `gh run cancel` each, printing the ids; it succeeds when there is nothing to cancel.
- **`tests/workflow/test_ci_concurrency.py`** (new): see Tests.
- Delete nothing. Do not change `deploy.yml`, `cr-lifecycle.yml` or `cr-complete.yml`.

## Implementation Steps
1. Add the `concurrency` block and its comment to `ci-pipeline.yml`.
2. Add `ci-cancel-closed.yml`.
3. Add `tests/workflow/test_ci_concurrency.py` and run `pnpm workflow:test` (or the unittest line the contract job uses).
4. Run actionlint on the workflow files, as the contract job does: `docker run --rm -v "$PWD":/repo --workdir /repo rhysd/actionlint:1.7.12 -color -ignore 'SC2129'`.
5. Run the checks below, then open the pull request. The pull request is the first live test: its own run uses the new `concurrency`.

## Edge Cases & Constraints
- A cancelled run counts as cancelled in the checks list of an old commit only; the head commit's run is the newest and is not cancelled. The `compliance` gate stays required and is unchanged.
- A cancelled run of main gives a skipped Deploy run (its `if` needs `success`); the newest main run deploys. If pushes to main came faster than a run takes, nothing would deploy until they stopped; merges are manual, so this does not occur here.
- Two pull requests with the same head branch name: the cancel step matches the head commit, not only the branch.
- A pull request that is reopened gets no new run until a push or a manual run (`reopened` is not in the CI trigger types); this is as today.
- A pull request from a fork: the cancel workflow is skipped, its token would be read-only.
- `gh run watch` in cr-lifecycle and cr-complete reports a failure when the run it watches is cancelled by a newer push (known limit, follow-up).
- GitHub keeps one waiting run per concurrency group and cancels earlier waiting ones, also with `cancel-in-progress`.

## Tests
No requirement test points. Workflow tests in `tests/workflow/test_ci_concurrency.py` (unittest, as the other workflow tests):
- ci-pipeline: the group contains the pull request number for pull_request, a fixed value for push, and the run id otherwise; `cancel-in-progress` is true for pull_request and push and false for workflow_dispatch (evaluate the expression pieces, or assert on the parsed strings).
- deploy, cr-lifecycle, issue-to-cr and finalize-release keep `cancel-in-progress: false`.
- the cancel step, with a stubbed `gh` that records its calls: cancels exactly the runs of the head commit in each of the four states, cancels nothing and succeeds when there are none, never cancels a run with another head commit.
- the cancel workflow has `actions: write`, no checkout step, and the same-repository condition.
- Then, by hand on GitHub after merge: push twice to a pull request in a row and see the first run cancelled; close a pull request with a run in progress and see it cancelled.