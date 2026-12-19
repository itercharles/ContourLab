# CR-078 Implementation Plan

Read the design plan from `docs/reviews/<CR>-Implementation-Plan.md` instead of the CR's `implementation_notes`.

## Current State

MedHarness 0.101.0 (pinned by CR-077) writes the plan of a CR to `docs/reviews/<CR>-Implementation-Plan.md`; `implementation_notes` is a 3–8 sentence summary; `build code` follows the plan file and refuses a CR without one. Closed CRs keep their long notes.

Readers in this repository that still treat `implementation_notes` as the plan:

- `CLAUDE.md`: line 63 (DHF convention: "The CR design plan lives in the CR's `implementation_notes` field"), line 167 (Agent Rule 4, Design), line 195 (Failure and Replan), line 232 (`/cr-implement` skill description).
- `.claude/skills/cr-implement/SKILL.md`: Step 1 reads the plan with `item get` ("the plan is the implementation_notes field") and stops if `implementation_notes` is empty (lines 16 and 26).
- `docs/medharness_integration.md`: line 52 says `build code` needs `implementation_notes` on the CR.
- `.github/workflows/issue-to-cr.yml`:
  - the design commit step (line 244) stages only `DHF/`; the intake runs `build plan` without `--pr`, so a plan file under `docs/reviews/` is not committed and the branch has no plan for `build code`;
  - the step "Collect the implementation plan" (line 260) writes `implementation_notes` to `/tmp/cr-plan.md`, which the step "Post implementation plan" (line 339) posts as the PR comment.
- `.github/workflows/cr-lifecycle.yml`: the revise-design job runs `build plan --cr --pr` (line 249) and then stages only `DHF/` (line 267). `build code` runs at lines 390 and 640 and reads the branch checkout, so the plan file must be on the branch.

`scripts/ci/check_module_paths.py` exempts `docs/reviews/`; the plan file needs no module owner.

## Changes Required

- **`CLAUDE.md`** (modify): the four places above. The plan is `docs/reviews/CR-NNN-Implementation-Plan.md`, written by `build plan`; `implementation_notes` is the CR's summary. Rule 4: "`build plan` writes the implementation plan to `docs/reviews/CR-NNN-Implementation-Plan.md`; treat that file as the primary input for `build code`." Failure and Replan: revise the DHF items, the plan file and the summary. `/cr-implement`: read the CR's plan file.
- **`.claude/skills/cr-implement/SKILL.md`** (modify): Step 1 reads `docs/reviews/<CR-ID>-Implementation-Plan.md` and the CR's summary (`item get`); if the file does not exist or the CR is not in `develop`, stop and tell the user (run `build plan --cr <CR-ID>` for a CR designed before 0.101.0).
- **`docs/medharness_integration.md`** (modify): line 52 says `build code` needs the plan file; add a short subsection on the plan file: where it is, that the summary stays in `implementation_notes`, that CI stages `docs/reviews/` with `DHF/`.
- **`.github/workflows/issue-to-cr.yml`** (modify): the design commit step runs `git add DHF/ docs/reviews/`; "Collect the implementation plan" reads `docs/reviews/$CR_ID-Implementation-Plan.md` into `/tmp/cr-plan.md` and falls back to `implementation_notes` when the file does not exist.
- **`.github/workflows/cr-lifecycle.yml`** (modify): the revise-design stage step runs `git add DHF/ docs/reviews/`.
- **`tests/workflow/test_intake.py`** (modify, new tests): in the style of its other tests (`s.Scratch`, which runs the step bodies of the workflow in a scratch repository): the design commit contains a file under `docs/reviews/` written next to `DHF/` changes, and the plan collector writes the plan file's text, else `implementation_notes`, to `cr-plan.md`. A test for the revise step in `tests/workflow` if one runs that step; otherwise a text assertion that its staging includes `docs/reviews/`.
- **`DHF/items/07_cr/CR-078.yaml`**: the implementation record.

No DHF item, no product code.

## Implementation Steps

1. Edit `CLAUDE.md`, the `cr-implement` skill and `docs/medharness_integration.md`.
2. Edit the two workflows; run `actionlint` (docker, `rhysd/actionlint:1.7.12 -ignore 'SC2129'`) and `scripts/ci/check_medharness_contract.py`.
3. Add the workflow tests and run `python -m unittest discover -s tests/workflow` (needs medharness 0.101.0 on `PATH`).
4. Run `verify dhf`, `verify impact --cr CR-078 --since-ref origin/main` (note any history hint it prints; it gives the answer to the MedHarness session's question), `verify tests --cr CR-078`, `check_module_paths.py`.
5. Record the results and any deviation from this plan in the CR's `implementation_notes` summary (`build code` says how the build differs from the plan there), then report to the MedHarness session how the first CR with a plan file went.

## Edge Cases & Constraints

- A CR designed before 0.101.0 has no plan file: the plan comment falls back to `implementation_notes`; the `cr-implement` skill stops and says to run `build plan`.
- A plan file containing text the shell would expand is read with `cat`, never evaluated; the comment body is passed with `--body`, as now.
- `git add docs/reviews/` also stages a design review file the same run wrote; that is wanted (it is the review of the same design).
- The `--pr` stages of cr-lifecycle (`build plan --pr`, `build code --pr`) commit and push their own work; only the leftover staging step changes.
- The pipeline cannot be run here: the end-to-end check is a CI run on 0.101.0, which the owner starts. This CR states that in its record.

## Tests

- Workflow tests (`tests/workflow`): the intake design commit includes `docs/reviews/`; the plan collector prefers the plan file and falls back to `implementation_notes`; the revise step stages `docs/reviews/`.
- Contract check and actionlint pass on both workflows.
- No requirement test points are affected (`affected_items` is empty).
