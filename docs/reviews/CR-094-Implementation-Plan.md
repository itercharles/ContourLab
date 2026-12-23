# CR-094 Implementation Plan

Move the MedHarness pin from 0.101.3 to 0.103.0.

## Current State
- The pin `0.101.3` is in `requirements.txt` (line 1), `.github/actions/medharness-setup/action.yml` (line 24), `docs/medharness_integration.md` (line 11) and the version field of `SOUP-002`.
- 0.101.3 refuses a link from a risk control to an SRS: `implements → SRS-006, but SRS is not one of SYS`. So a change to a requirement that carries out a control does not lead a reviewer to that control. 0.103.0 accepts the link beside the SYS link. The links themselves are a separate CR.
- What else 0.103.0 changes, as its maintainers state it: `verify impact` and `build plan` gain a warning that does not block, when a requirement is changed below one that has risk controls and the CR names none of them; the CR specification prints each CR's `impact_analysis`; `verify tests` counts uncovered test points in its summary line.

## Checked before the design
Both versions were run on main at e87c54e (with CR-093), 0.103.0 in a scratch Python 3.11 environment.

| Check | 0.101.3 | 0.103.0 |
|---|---|---|
| `verify dhf`, `verify dhf --strict`, `verify soup --strict` | pass | pass, same output |
| Contract check, module paths | pass | pass |
| Workflow tests (222) | pass | pass |
| `build release` preview with unit test results only | 65 problems, as expected without the other results | the same 65 |
| Specifications rendered | - | two differ: the CR specification prints the impact records (87 places said "Impact assessment pending"), and SYSARCH no longer loses the `*` in `/api/*` |
| RCM-003 linked to SRS-006, in a scratch clone | refused | accepted |

## Changes Required
- `requirements.txt`, `.github/actions/medharness-setup/action.yml`, `docs/medharness_integration.md`: `0.103.0`.
- `SOUP-002`: `version` 0.103.0, in the design commit so that `verify impact` sees it.
- No product file, workflow or test changes.

## Implementation Steps
1. Move the pin in the three files.
2. Run the contract check, `verify dhf --strict`, `verify soup --strict`, `verify impact --cr CR-094`, module paths, actionlint and the workflow tests on 0.103.0.
3. Open the pull request. After the merge, the owner's `.venv` is moved with `.venv/bin/python -m pip install -r requirements.txt`.

## Edge Cases & Constraints
- Until `.venv` is moved, local checks run on 0.101.3 and will refuse the links of the next CR.
- The next release prints the impact record of every CR it includes, so those records are read by whoever reads the CR specification.

## Tests
No new tests. The contract check compares the pins, `verify soup` covers SOUP-002, and the workflow tests cover the commands the workflows call.
