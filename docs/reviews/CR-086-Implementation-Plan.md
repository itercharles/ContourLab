# CR-086 Implementation Plan

Move the MedHarness pin from 0.101.0 to 0.101.2.

## Current State
- The pin `0.101.0` is in `requirements.txt` (line 1, `medharness[docs]==0.101.0`), `.github/actions/medharness-setup/action.yml` (the `pip install` line), `docs/medharness_integration.md` (line 11) and the version field of `SOUP-002`. `scripts/ci/check_medharness_contract.py` fails when the first two differ.
- 0.101.1 and 0.101.2 are on PyPI. 0.101.2 parses each DHF file once per process and uses libyaml when installed (#613); 0.101.1 stops history hints from naming SOUP items or starting from them (#610), reports a `build plan` diff error alone (#604) and fixes docs (#606). The maintainers measured, on a copy of this DHF, `verify dhf` 14.5 s to 1.3 s and `build release` 92 s to 9 s, with the same JSON and artifacts once timestamps and UUIDs are set aside.
- Checked in a scratch Python 3.11 environment with 0.101.2 against this repository on main: `check_medharness_contract.py` passes; `verify dhf` exits 0 in 2 s (it took about 21 s on 0.101.0) with two warnings, the follow-ups of CR-045 and CR-074 that no CR takes up; `verify dhf --strict` and `verify soup --strict` exit 0.
- `Run CR workflow tests` takes 400 to 700 s on the hosted runner; most of that is `medharness` calls. The DHF validation job, the coverage gate and the local Stop hook run the same commands.
- `requirements.txt` belongs to MODULE-009, so the bump is a CR that lists the module's design items and requirements as reviewed (MODULE-009: SWDD-007, SWDD-018, SRS-017, SRS-035). `.github/` and `docs/` belong to no module.

## Changes Required
- **`requirements.txt`**: `medharness[docs]==0.101.2`.
- **`.github/actions/medharness-setup/action.yml`**: `==0.101.2` in the `pip install` line.
- **`docs/medharness_integration.md`**: the pin on line 11, and the sentence about history hints, which no longer name SOUP items (0.101.1).
- **`SOUP-002`**: `version` 0.101.2 through `medharness item update` (only the version field).
- Delete nothing. No workflow, test or product file changes.

## Implementation Steps
1. Install 0.101.2 in the repository `.venv` is the owner's step (`.venv/bin/python -m pip install -r requirements.txt`); the checks below run in a scratch environment with 0.101.2 until then.
2. Move the pin in the three files and update SOUP-002 with `item update`.
3. Run: `check_medharness_contract.py`, `verify dhf` and `verify dhf --strict`, `verify soup --strict`, `verify tests --cr CR-086 --junit <dir>`, `verify impact --cr CR-086`, `check_module_paths.py`, actionlint, the whole workflow test suite (timed), and a `build release` dry run (`--out-dir` in the scratchpad, `--junit` given).
4. Compare the output of `verify dhf`, `verify impact` and `build release` (JSON passed flags, counts) with the 0.101.0 results on the same tree.
5. Open the pull request. Measure `Run CR workflow tests` and the DHF validation job over the first several runs on main and report the numbers, not one run.

## Edge Cases & Constraints
- If PyPI's index lags, the first CI run cannot find 0.101.2; rerun it.
- The only known difference in output is the history hints (no SOUP items) and a changed message wording in `build plan` errors; warnings never block.
- A previously signed release is not touched; `build release` output must be the same apart from timestamps and UUIDs, which step 4 checks on a dry run.
- The gain is expected in the `medharness` calls only; the runner's variation (370 to 710 s for the same code) is larger than any single run can show, so the effect is judged over several runs.
- The pin is the delegated decision of the two sessions; the owner approves the design and merges.

## Tests
No new tests. The existing contract check (action and `requirements.txt` agree) and the 227 workflow tests cover the change; the SOUP check covers SOUP-002.
