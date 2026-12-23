# CR-095 Implementation Plan

Link risk controls to the software requirements that carry them out, on MedHarness 0.104.0.

## Current State
- Every risk control (`RCM`) names only a system requirement in `implements`. A change to the software requirement that carries the control out does not lead a reviewer to the control or its risk.
- MedHarness accepts an SRS beside the SYS since 0.103.0, the version pinned now. `verify impact` then fails a change to that SRS that leaves out the control or its risk.
- `RCM-019` still says it is "Planned until the code is verified; it becomes Implemented with CR-056". CR-056 is completed and the control's status field is Implemented.

## Rule for a link
The SRS is linked when it states the behaviour that reduces the risk, or, for a control that consists of unit tests, the behaviour those tests check. It is not linked when the control's text only mentions it. Every SYS link stays.

## Changes Required
| Control | SRS added |
|---|---|
| RCM-001 | SRS-007 |
| RCM-002 | SRS-001, SRS-002 |
| RCM-003 | SRS-006 |
| RCM-004 | SRS-011 |
| RCM-005 | SRS-014 |
| RCM-006 | SRS-007 |
| RCM-007 | SRS-001 |
| RCM-008 | SRS-008, SRS-014, SRS-050, SRS-058 |
| RCM-009 | SRS-009, SRS-010 |
| RCM-011 | SRS-034 |
| RCM-013 | SRS-010 |
| RCM-014 | SRS-035 |
| RCM-017 | SRS-045, SRS-046 |
| RCM-018 | SRS-050, SRS-051, SRS-052 |
| RCM-019 | SRS-055, SRS-056 |
| RCM-020 | SRS-059 |
| RCM-021 | SRS-060, SRS-061 |
| RCM-022 | SRS-060, SRS-061, SRS-062 |
| RCM-023 | SRS-063, SRS-064 |
| RCM-024 | SRS-065, SRS-071 |
| RCM-025 | SRS-066 |
| RCM-026 | SRS-067, SRS-068, SRS-069 |
| RCM-027 | SRS-009, SRS-073 |

Not linked:
- **RCM-017 to SRS-001**: the control relies on oblique series being refused, but SRS-001 does not place or check a marker. That refusal is its own control, RCM-007, which is linked.
- **RCM-010, RCM-012, RCM-015, RCM-016**: no SRS states what they do. RCM-010 is a set of system tests; the message of a failed contour overlay, the question before a delete, and the repository pin and backup are stated at system level or in the control only.

Also:
- `RCM-019`: delete the sentence that calls it Planned.
- `SOUP-002`: version 0.104.0.
- After approval, `requirements.txt`, `.github/actions/medharness-setup/action.yml` and `docs/medharness_integration.md`: 0.104.0.

No product file, workflow, requirement or test changes.

## Implementation Steps
1. The DHF changes above are in the design commit.
2. Move the pin in the three files.
3. Run the contract check, module paths, `verify dhf --strict`, `verify soup --strict`, `verify impact --cr CR-095`, `verify tests --cr CR-095` and the workflow tests on 0.104.0.
4. Open the pull request. After the merge, move the local `.venv` with `.venv/bin/python -m pip install -r requirements.txt`.

## Edge Cases & Constraints
- A later CR that changes a linked SRS has to list the control and its risk in `affected_risk_items`. SRS-001, SRS-007, SRS-009, SRS-010, SRS-014, SRS-050, SRS-060 and SRS-061 each reach more than one control.

## Tests
No new tests. In a scratch clone, a change to a linked SRS that leaves out its control must fail `verify impact`.
