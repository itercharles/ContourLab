# CR-102 Implementation Plan

Upgrade MedHarness to 0.108.0 and correct references to files and commands that are gone.

## Current State
Compared on this DHF, in a scratch environment:

| Check | 0.104.0 | 0.108.0 |
|---|---|---|
| CRS specification, introduction | Intended users are "software teams building medical device software"; the environment and roadmap are those of MedHarness | One sentence naming ContourLab, then the items |
| CRS items | No priority, user group, test points or verification criteria | All of them |
| SYSARCH specification, sections 1 to 7 | The architecture of MedHarness | Gone |
| SYS, SWDD, UC, RCM, RISK | "defined in the MedHarness system" | Gone |
| `verify dhf --strict` | Passes, one warning (CR-045 follow-up) | The same |

`CLAUDE.md` and three skills point at `DHF/documents/specs/`, which was removed with an earlier upgrade. Two plans name `dhf validate traceability`, which no longer exists. The preview command in `CLAUDE.md` and in the `doc-generate` skill lacks `--junit`, which is required.

## Changes Required
- **Pin**: `requirements.txt`, `.github/actions/medharness-setup/action.yml`, `docs/medharness_integration.md`, `SOUP-002`.
- **References**: `CLAUDE.md`; the skills `pre-analyze`, `finish-branch`, `post-implement` and `doc-generate`; `development_plan.md` and `verification_plan.md`.

## Edge Cases & Constraints
- `build approvals` now refuses when the signed evidence is not in `--out-dir`. `release-finalize.yml` unpacks it there first (CR-100).
- Releases 0.5.0 to 0.5.2 are verified with the version pinned at their merge commit, as the signing guide says.

## Tests
The signing test rendered the approval sheet into an empty folder, which 0.108.0 refuses. It now checks that refusal, and that the sheet is written into the evidence folder. The workflow tests, the contract check, `verify dhf --strict`, `verify soup --strict`, `verify impact` and `verify tests` run on 0.108.0.
