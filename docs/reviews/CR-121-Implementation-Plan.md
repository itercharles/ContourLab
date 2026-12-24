# CR-121 Implementation Plan

Upgrade MedHarness to 0.113.0.

## Current State
- The pin, the setup action, the integration guide and SOUP-002 record 0.112.0.

## Changes Required
- `requirements.txt`, `.github/actions/medharness-setup/action.yml`, `docs/medharness_integration.md`, `SOUP-002`: 0.113.0.
- No other document, prompt or test mentions the history hints, except the plans of earlier CRs, which stay as written.

## Evidence
Both versions were run on the same commits:

| Check | Result |
|---|---|
| `verify dhf --strict`, `verify soup --strict` | Pass on both; same output |
| `verify impact`, CR-117, CR-118 and CR-119 with an empty review list | Same errors; the one history hint (CR-119) is gone |
| The merge of main into CR-119, before it is committed | 0.112.0: 32 false findings. 0.113.0: none |
| The same merge, after it is committed | No finding on either |
| `build release` preview (34 files), same Markdown library | Differs only in version, times and checksums |

A fresh install also brings Markdown 3.11.4 instead of 3.10.2. It shows `/dicom-web/*` and `/api/*` correctly in the architecture specification; the older library took the asterisks for italics. This does not come from MedHarness.

## Tests
The workflow tests, the DHF checks and the contract check on the new version. No product code changes.
