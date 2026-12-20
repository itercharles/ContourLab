# CR-088 Implementation Plan

Move the MedHarness pin from 0.101.2 to 0.101.3.

## Current State
- The pin `0.101.2` is in `requirements.txt` (line 1, `medharness[docs]==0.101.2`), `.github/actions/medharness-setup/action.yml` (the `pip install` line), `docs/medharness_integration.md` (line 11) and the version field of `SOUP-002`. `scripts/ci/check_medharness_contract.py` fails when the first two differ.
- The intake design of CR-087 (run 50530835559) ended with `completed_with_errors, errors: 2`: `build plan` counted `CR-045: its security follow-up is taken up by no CR` and `CR-074: its regulatory follow-up is taken up by no CR` as errors of CR-087's design. `verify dhf` and `verify dhf --strict` print the same two lines as warnings and exit 0. The design was not pushed, so pull request #381 holds only the intake commit.
- Cause (MedHarness #616, read in the 0.101.2 source and confirmed by the maintainers): the fix pass of `build plan` took every `verify dhf` finding that was not on a hand-kept list of advisory kinds, so each warning kind that was not on the list leaked in: `follow-up`, `completed` (without `--strict`) and `config-key`.
- 0.101.3 removes the list: the fix pass takes `verify dhf`'s errors, except `cr-fields` (project configuration), plus uncovered items, which a design closes. A warning that never blocks `verify dhf` no longer fails `build plan`. The maintainers added a test (a finished CR with an open follow-up) that fails on 0.101.2.
- Checked in a scratch Python 3.11 environment with 0.101.3 against this repository on main: `check_medharness_contract.py` passes; `verify dhf` exits 0 in 2 s with the two follow-up warnings; `verify dhf --strict` and `verify soup --strict` exit 0.
- `requirements.txt` belongs to MODULE-009, so the bump is a CR that lists the module's design items and requirements as reviewed (MODULE-009: SWDD-007, SWDD-018, SRS-017, SRS-035), as CR-077 and CR-086 did.

## Changes Required
- **`requirements.txt`**: `medharness[docs]==0.101.3`.
- **`.github/actions/medharness-setup/action.yml`**: `==0.101.3` in the `pip install` line.
- **`docs/medharness_integration.md`**: the pin on line 11.
- **`SOUP-002`**: `version` 0.101.3 through `medharness item update` (only the version field), done in the design commit as for CR-086 so that `verify impact` sees it.
- Delete nothing. No workflow, test or product file changes.

## Implementation Steps
1. Move the pin in the three files; `verify soup` then agrees with SOUP-002.
2. Run: `check_medharness_contract.py`, `verify dhf` and `verify dhf --strict`, `verify soup --strict`, `verify tests --cr CR-088 --junit <dir>`, `verify impact --cr CR-088`, `check_module_paths.py`, actionlint, the whole workflow test suite (timed).
3. Open the pull request. After it merges, rerun the intake design of CR-087 (the owner or the pipeline re-triggers `build plan`); its design should push and #381 should gain it.

## Edge Cases & Constraints
- If PyPI's index lags, the first CI run cannot find 0.101.3; rerun it.
- The open follow-ups of CR-045 and CR-074 stay as `WARN [follow-up]` in `verify dhf` until a CR takes them up; what becomes of them is the owner's decision and is not part of this CR.
- `completed` findings (a completed CR missing a recorded field) no longer fail a new CR's design unless `--strict`; the release gate still asks again.
- The pin is the delegated decision of the two sessions; the owner approves the design and merges.

## Tests
No new tests. The contract check (action and `requirements.txt` agree) and the workflow tests cover the change; the SOUP check covers SOUP-002.
