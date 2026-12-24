# CR-106 Implementation Plan

Upgrade MedHarness to 0.109.0 and let the impact check reach the design of the repository panel in another module.

## Current State
- `DicomRepoPanel.tsx` belongs to MODULE-002. SWDD-006, in MODULE-005, describes how the panel protects unpublished changes.
- CR-101 changed the panel, and `verify impact` did not name SWDD-006.

## Changes Required
- `requirements.txt`, `.github/actions/medharness-setup/action.yml`, `docs/medharness_integration.md`, `SOUP-002`: 0.109.0.
- `SWDD-006`: `paths` names `apps/client/src/components/dicom/DicomRepoPanel.tsx`.

## Evidence
A probe change to one file at a time, in a scratch copy, on 0.109.0:

| File changed | Items asked for before | After |
|---|---|---|
| DicomRepoPanel.tsx | 7 | 16: the same 7, SWDD-006 and its 8 requirements |
| rtstructExport.ts | 12 | the same 12 |
| structureDraftStore.ts | 12 | the same 12 |

## Edge Cases & Constraints
- A file that no design item of its module names reaches all of them. If SWDD-020 names files later, SWDD-006 has to name its own files too.

## Tests
The workflow tests, the DHF checks and the contract check on the new version. No product code changes.
