# CR-116 Implementation Plan

Upgrade MedHarness to 0.111.0.

## Current State
- The pin, the setup action, the integration guide and SOUP-002 record 0.110.0.

## Changes Required
- `requirements.txt`, `.github/actions/medharness-setup/action.yml`, `docs/medharness_integration.md`, `SOUP-002`: 0.111.0.

## Evidence
Both versions were run on the same commits:

| Check | Result |
|---|---|
| `verify dhf --strict` | Same output on both |
| `build release` preview (34 files) | Differs only in version, times and checksums |
| `verify soup --strict` | Passes on both |
| History hints of `verify impact`, CR-113 replayed with an empty review list | 33 → 6 |
| The same for CR-114 | 8 → 6 |

The hints that are gone came from CR-090, which changed more than 30 items.

## Edge Cases & Constraints
- `covers` in an impact record is optional. This record uses it where one reason holds for the design item and the requirement it implements.

## Tests
The workflow tests, the DHF checks and the contract check on the new version. No product code changes.
