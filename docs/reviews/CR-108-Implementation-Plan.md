# CR-108 Implementation Plan

Upgrade MedHarness to 0.109.1 and name the files each design item of the persistence module describes.

## Current State
- MODULE-005 holds two separate designs: structure drafts and RTSTRUCT exchange (SWDD-006), and measurement annotations (SWDD-020). A change to any of its files asks for both, 12 items.
- On 0.109.0, naming files in SWDD-020 alone would have hidden SWDD-006 for them. 0.109.1 corrects that.

## Changes Required
- `requirements.txt`, `.github/actions/medharness-setup/action.yml`, `docs/medharness_integration.md`, `SOUP-002`: 0.109.1.
- `SWDD-006` `paths`: the structure files of the module, `core/qa/`, `PushConfirmDialog` and, as before, `DicomRepoPanel.tsx`.
- `SWDD-020` `paths`: `measurementPersistence`, `measurementTestDb`, `measurementStore`.

## Evidence
A probe change to every file, one at a time, in a scratch copy:

| Files | Items asked for |
|---|---|
| 26 structure files | 9: SWDD-006 and its 8 requirements |
| 5 measurement files | 3: SWDD-020 and its 2 requirements |
| DicomRepoPanel.tsx | 16, as before |

## Edge Cases & Constraints
- A new file that neither item names reaches both.
- A file that serves both designs later has to be named by both.

## Tests
The workflow tests, the DHF checks and the contract check on the new version. No product code changes.
