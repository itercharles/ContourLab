# CR-097 Implementation Plan

Check the evidence bundle against the signed hash before a release is published, and bring the signing procedure up to date.

## Current State
This takes up the regulatory follow-up of CR-074. The procedure was tried on MedHarness 0.104.0 in a scratch copy with a throwaway key.

| Question | Result |
|---|---|
| Does one signing still cover everything? | Yes. The owner holds all five roles, so one record covers the twelve documents, the CR specification included, and the release. `approvers.yaml` needs no change. |
| Is the evidence bundle checked before publishing? | **No.** `release-finalize.yml` renders the approval sheet into the empty folder `approval-out`. `build approvals` then exits 0 with a warning that the bundle was not checked, and the release is published. |
| Can the bundle be rebuilt from the draft release? | Yes. Rebuilt from the attached files it matches the signed hash. With one altered specification `build approvals` exits 1 and names the file. |
| Do earlier releases still verify? | Not on 0.104.0: 0.5.0 and 0.5.2 lack a CR specification signature (12 of 13). On 0.99.1, pinned at the merge commit of 0.5.2, all three pass (12 of 12). |
| Can main move between the tag and the merge? | Not in the DHF. An item or plan edited after the manifest makes the signatures fail, and branch protection makes the release pull request take main in. |

## Changes Required
- **`.github/workflows/release-finalize.yml`** (modify): before "Render the approval sheet", a step downloads the files of the draft release and rebuilds the bundle:
  - `contourlab-<version>-<name>` becomes `<name>`; `<folder>-<version>.zip` is unpacked; every other file goes to `specifications/`; an `approval-sheet.html` of an earlier attempt is skipped.
  - No `evidence-manifest.json` after that is an error, because MedHarness only warns about it.
  - `build approvals` writes into the rebuilt bundle, and the sheet is uploaded from there.
- **`.github/workflows/release-baseline.yml`** (modify): the text of the release pull request says that the signature covers the evidence bundle and the CR specification, that nothing that changes the DHF may be merged to main before this pull request, and to use "Create a merge commit", as for the earlier releases.
- **`docs/medharness_integration.md`** (modify), "Signing a release": the same points, the bundle check in step 4, and the pinned version in step 5.
- **`DHF/documents/plans/configuration_management_plan.md`** (modify, in the design commit): sections 5 and 10.
- **`tests/workflow/test_release_signing.py`** (modify): see Tests.

## Implementation Steps
1. Write the tests, then the workflow step.
2. Change the two texts.
3. Run the workflow tests, the contract check, actionlint, `verify dhf --strict`, `verify impact --cr CR-097` and `verify tests --cr CR-097`.

## Edge Cases & Constraints
- A failed job can be run again: the sheet of the first attempt is skipped when the bundle is rebuilt.
- `validation-report.html` is attached to the release but is not in the signed bundle (CR-034). An extra file does not fail the check.
- The first real run is the next release. Until then the check is tested against a scratch release only.
- Releases 0.5.0 to 0.5.2 are not signed again.

## Tests
Workflow tests, no requirement test points:
- The job plays through with the new step, and the sheet comes from the rebuilt bundle.
- A draft without `evidence-manifest.json` is not published.
- With the real MedHarness on the signed scratch release: the assets that `release-baseline.yml` packs, unpacked by the step of `release-finalize.yml`, pass `build approvals`; with one altered file they fail.
