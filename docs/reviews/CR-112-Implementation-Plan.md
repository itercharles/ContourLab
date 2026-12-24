# CR-112 Implementation Plan

Upgrade MedHarness to 0.110.0.

## Current State
- The pin, the setup action, the integration guide and SOUP-002 record 0.109.1.

## Changes Required
- `requirements.txt`, `.github/actions/medharness-setup/action.yml`, `docs/medharness_integration.md`, `SOUP-002`: 0.110.0.

## Evidence
Both versions were run on the same commit:

| Check | Result |
|---|---|
| `verify dhf --strict` | Same output on both, no new warning |
| `build release` preview | Differs only in version, times and checksums |
| `verify soup --strict` | Passes on both |

Two new behaviours, tried in a scratch copy on 0.110.0:

- A new file that no module owns: `verify impact` still fails, and now names the modules that own its neighbours.
- A design item whose `paths` holds a misspelled file or folder: `verify dhf` warns and still passes.

## Edge Cases & Constraints
- The new warnings do not fail a check, so a misspelled path is seen only by reading the output.

## Tests
The workflow tests, the DHF checks and the contract check on the new version. No product code changes.
