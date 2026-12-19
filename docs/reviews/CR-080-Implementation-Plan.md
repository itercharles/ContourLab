# CR-080 Implementation Plan

Run the tests when a pull request changes a requirement, so that its closure check has JUnit evidence.

## Current State
- `.github/workflows/ci-pipeline.yml`, job `changes`, step `Detect changed paths` (id `scope`): sorts the files a pull request changes into `client`, `api`, `shared_types` and `dhf`. `DHF/*` sets only `dhf=true`; `.github/*`, `*.md` and `LICENSE` set nothing. `any_code` is `client || api`.
- With `any_code` false the build, test and coverage jobs (`dev-*`, `verify-srs`, `verify-sys`, `validate-crs`, `compliance`) are skipped. The step `CR closure gate (no product code changed)` in `cr-branch-validation` then runs `medharness --dhf DHF verify tests --cr "$CR_ID"` with no JUnit.
- MedHarness 0.101.0 requires `--junit` for `verify tests --cr` when an affected item is a requirement verified by Test (or with no method declared). A CR that changes the wording of such a requirement, and nothing else, fails that step with `junit: no JUnit files found`. CR-079 (PR #362) is the first one, and it is blocked.
- CRs with no affected requirement (CR-073, CR-075, CR-078) pass that step without JUnit and must keep doing so.
- `.github/` is in `unowned_paths`; no module owns the workflow file.

## Changes Required
- **`.github/workflows/ci-pipeline.yml`** (modify): in the `case` of `Detect changed paths`, add a line before the `DHF/*` line:
  `DHF/items/01_req_crs/* | DHF/items/02_req_sys/* | DHF/items/03_req_srs/*) dhf=true; client=true; api=true ;;  # a requirement changed: its tests run`
  with a comment that says why (the closure check needs JUnit evidence for an affected requirement). Everything else stays: a change to other DHF items, to `.github/`, to docs or to a CR still sets no code flag, and `Closure gate (no product code changed)` still serves them.
- **`tests/workflow/test_ci_scope.py`** (new): see Tests.
- Delete nothing. Do not change `DHF/` items, MedHarness settings or the closure step.

## Implementation Steps
1. Add the case line and comment to `ci-pipeline.yml`.
2. Add `tests/workflow/test_ci_scope.py` and run it, then the whole workflow suite.
3. Run actionlint (`docker run --rm -v "$PWD":/repo --workdir /repo rhysd/actionlint:1.7.12 -color -ignore 'SC2129'`), the contract check, `check_module_paths.py`, `verify dhf`, `verify impact --cr CR-080`.
4. Open the pull request. Then #362 (CR-079) needs a new CI run on a head that has this change: merge main into `feat/CR-079` after this merges; its own run then runs the tests and its closure check has JUnit.

## Edge Cases & Constraints
- A pull request that changes a requirement now runs the full build and test jobs (frontend, API, Test-SRS, Test-SYS, Test-CRS, smoke, coverage gate), about the cost of a code change. The owner accepted this as the price of judging a requirement change on test evidence.
- A requirement CR in the design stage (`cr:stage/design` label) also runs them; the closure step already skips that stage, the test jobs do not look at the label. This costs time only.
- Only the three requirement folders count; changes to UC, SWDD, SYSARCH, RISK, SOUP, CR and REL items keep today's behaviour.
- Folder names come from `DHF/items/`: `01_req_crs`, `02_req_sys`, `03_req_srs`. A rename of a folder would silently turn this off; the test reads the real folder names from the repository.
- The coverage gate then judges all requirements against real JUnit, which is what it does for any code change.

## Tests
No requirement test points. `tests/workflow/test_ci_scope.py` (unittest) runs the real `scope` step script in a scratch git repository with `origin/main` and a changed file list, and reads `GITHUB_OUTPUT`:
- a change under each of the three requirement folders sets `client`, `api` and `any_code` true;
- a change to a CR item, a SWDD item, `.github/` or `docs/` sets `any_code` false (and `dhf` true for DHF items);
- an `apps/client` change still sets `client` true;
- the three folders exist in `DHF/items/`.
