# CR-120 Implementation Plan

Upgrade MedHarness to 0.112.0.

## Current State
- The pin, the setup action, the integration guide and SOUP-002 record 0.111.0.

## Changes Required
- `requirements.txt`, `.github/actions/medharness-setup/action.yml`, `docs/medharness_integration.md`, `SOUP-002`: 0.112.0.

## Evidence
Both versions were run on the same commits:

| Check | Result |
|---|---|
| `verify dhf --strict` | Same output on both |
| `build release` preview (34 files) | Differs only in version, times and checksums |
| `verify soup --strict` | Passes on both |
| History hints of `verify impact`, with an empty review list | CR-117: 1 → 0, CR-118: 2 → 0, CR-119: 4 → 1 |
| Errors of the same runs | Same on both |

## Edge Cases & Constraints
- `verify impact` still gives false findings while a merge of main is not committed. Commit the merge first; the next MedHarness version fixes it.

## Tests
The workflow tests, the DHF checks and the contract check on the new version. No product code changes.
