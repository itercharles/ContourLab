# CR-085 Implementation Plan

Start the slowest CR workflow test modules first so that the four parallel workers finish together.

## Current State
- `.github/workflows/ci-pipeline.yml`, job `medharness-contract`, step `Run CR workflow tests`: `(cd tests/workflow && printf '%s\0' test_*.py) | xargs -0 -P 4 -I {} python -m unittest discover -s tests/workflow -p {}`. `test_*.py` expands alphabetically, so modules start in alphabetical order, four at a time.
- Module timings (local, 4 in parallel; the hosted runner takes about 2.1 times as long): `test_release_signing` 171 s, `test_agent_hooks` 166 s, `test_cr_lifecycle` 131 s, `test_code_approved` 53 s, `test_commit_step` 27 s, `test_intake` and `test_revise_reopen` 21 s, all others 12 s or less. They add up to about 650 s.
- `test_release_signing` is 19th of 21 in alphabetical order and starts about 65 s into the step; the step ends when it ends. Locally the step takes about 235 s in that order and about 171 s with the slow modules first (simulated); on the hosted runner (4 vCPU, public repository) it takes about 500 s.
- The tests share no state (each has its own temporary directory, git identity is passed with `-c`, no ports, no HOME), so the order does not change any result.
- The main cause of the slowness is in MedHarness (pure-Python YAML loading, the DHF reloaded many times per command). That is not part of this CR; it is reported to the MedHarness maintainers.
- `.github/` is in `unowned_paths`; no MODULE owns the workflow file.

## Changes Required
- **`.github/workflows/ci-pipeline.yml`** (modify): the command of `Run CR workflow tests` lists the slowest modules first, then every other `test_*.py` once:
  ```
  slow="test_release_signing.py test_agent_hooks.py test_cr_lifecycle.py test_code_approved.py"
  (
    cd tests/workflow
    for f in $slow; do [ -f "$f" ] && printf '%s\0' "$f"; done
    for f in test_*.py; do case " $slow " in *" $f "*) ;; *) printf '%s\0' "$f" ;; esac; done
  ) | xargs -0 -P 4 -I {} python -m unittest discover -s tests/workflow -p {}
  ```
  A new module is still picked up (second loop); a listed module that was removed is skipped (`-f`); each module runs exactly once. The comment above says why and that the list is a speed hint only: a stale list costs time, never a test.
- **`tests/workflow/test_ci_test_order.py`** (new): see Tests.
- Delete nothing. No test, DHF item or MedHarness setting changes.

## Implementation Steps
1. Replace the command in `ci-pipeline.yml` and extend the comment.
2. Add `tests/workflow/test_ci_test_order.py`; run it, then the whole workflow suite.
3. Run actionlint, the contract check, `check_module_paths.py`, `verify dhf`, `verify impact --cr CR-085`.
4. Open the pull request. Its own run changes `.github/`, so it runs the workflow tests: compare the step's duration with the 503 s of run 50505589258 and report the number.

## Edge Cases & Constraints
- The saving on the hosted runner is an estimate (about 130 s) scaled from the local simulation; the measured number comes from the pull request's own run.
- The four slow modules start together, so the step is bounded by the slowest module (`test_release_signing`) plus the work that cannot be moved. If module timings change a lot later, the list goes stale and the step slows down, but nothing fails.
- The run's output order changes (slow modules print first); `xargs` still exits non-zero when any module fails.
- `printf '%s\0'` and `-0` keep file names safe; `$slow` holds only literal names.
- A module name in `$slow` that is also in `test_*.py` is skipped in the second loop, so it never runs twice.

## Tests
No requirement test points. `tests/workflow/test_ci_test_order.py` (unittest) runs the real step script in a scratch directory that has a fake `tests/workflow` with some `test_*.py` files and a stub `python` that records its arguments, and checks:
- the four listed modules are the first four started, in the listed order, when they exist;
- every module runs exactly once, and a module that is not in the list is still run;
- a listed module that does not exist is skipped, not run;
- the real `tests/workflow` has every listed module (the list does not name a deleted file).
