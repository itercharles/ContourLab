# CR-100 Implementation Plan

Attach the release evidence bundle as one archive.

## Current State
- `release-baseline.yml` attaches the bundle in pieces: specifications under their own names, other files as `contourlab-<version>-<name>`, other folders as `<folder>-<version>.zip`.
- `release-finalize.yml` reverses that naming (CR-097) and has `build approvals` compare the result with the signed hash.
- MedHarness will not add a pack command; its maintainers advise one zip of the folder.

## Changes Required
- **`release-baseline.yml`**: attach `contourlab-<version>-evidence.zip`, the whole `artifacts` folder, and as reading copies the specifications under their own names and `contourlab-<version>-validation-report.html`.
- **`release-finalize.yml`**: download the files, unpack the archive into `evidence`, then compare each other file with its counterpart in it: a specification with `specifications/<name>`, `contourlab-<version>-<name>` with `<name>`. An `approval-sheet.html` of an earlier attempt is skipped. A missing archive, a copy that differs or a file with no counterpart is an error, and the release stays a draft.
- **`docs/medharness_integration.md`**, "Signing a release": the attached files, and how to check the evidence of a release later.

## Implementation Steps
1. Change the tests and see them fail.
2. Change the two workflow steps, then the guide.
3. Run the workflow tests, the contract check, actionlint and the DHF checks.

## Edge Cases & Constraints
- The signed hash no longer covers the reading copies, because the bundle is no longer rebuilt from them. Without the comparison an altered specification could be published beside a correct archive.
- Releases 0.5.0 to 0.5.2 keep the old form; the guide says how their files map to the bundle.
- The first real run is the next release. Until then it is tested against a signed scratch release.

## Tests
Workflow tests, no requirement test points:
- The archive holds the whole bundle byte for byte, and the reading copies are attached.
- A draft without the archive, with an altered copy or with an unknown file is not published.
- With the real MedHarness on the signed scratch release: the packed files pass; an altered file inside the archive fails `build approvals`; an altered reading copy fails before it.
