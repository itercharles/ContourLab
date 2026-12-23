# Software Configuration Management Plan

**Standard:** IEC 62304:2006+AMD1:2015 §5.1.9, §8
**Status:** Active

## 1. Purpose

This document describes the configuration management process for ContourLab, covering all
controlled items in the repository, including the `DHF/` directory that stores the design
history file.

## 2. Configuration Items

The following classes of items are under configuration control:

| Class | Location | Repository |
|---|---|---|
| DHF items (requirements, risks, architecture, design, test records) | `DHF/items/` (YAML) | ContourLab DHF |
| DHF plan documents | `DHF/documents/plans/` | ContourLab DHF |
| DHF configuration | `DHF/config/` | ContourLab DHF |
| Application source code | `apps/`, `packages/` | ContourLab |
| CI/CD pipeline | `.github/workflows/` | both |
| JavaScript dependencies | `pnpm-lock.yaml` | ContourLab |
| .NET dependencies | `apps/api/api.csproj` | ContourLab |
| Container images | `apps/api/Dockerfile`, `apps/client/Dockerfile`, `docker-compose.yml`, `docker-compose.deploy.yml` (the DICOM repository image is pinned by tag and digest) | ContourLab |
| Python dependencies | `requirements.txt` | ContourLab DHF |
| Test results | JUnit XML of each CI run (artifacts `verify-srs-junit`, `verify-srs-api-junit`, `verify-sys-junit`, `validate-crs-junit`, `verify-contract-junit`, `verify-listeners-junit`), kept in the release evidence bundle under `test-results/` with `evidence-summary.json` and `evidence-manifest.json`, and attached to the GitHub Release. The specifications are not stored files: they are rendered from the DHF items into each release bundle, and their hashes are pinned in `DHF/releases/<version>/manifest.yaml` | CI artifacts, ContourLab |

## 3. Version Control

Git is used for all configuration management in the repository:

- Every change is traceable via commit history and pull request audit log
- The `main` branch represents the approved, baselined state
- All changes are made via pull requests; direct commits to `main` are not permitted
- Commit SHA uniquely identifies each version of every controlled item

## 4. Change Control

All non-trivial changes to controlled items require a Change Request (CR) item in
ContourLab DHF. The change control procedure is:

1. A change starts as a CR item (`medharness item create --type CR`, or a GitHub issue with a milestone
   that the pipeline turns into one). The CR moves `new` → `design` → `develop` → `completed`.
2. In `design` the DHF items, the impact record and the implementation plan are drafted
   (`build plan`) and checked (`verify dhf`, `verify impact`). The design is decided before any code is
   written, by the agent or by the owner (below).
3. The code and tests are written on branch `feat/CR-NNN` (`build code`), and checked locally with the
   commands in `CLAUDE.md`.
4. A pull request carries the CR ID in its title. The required CI checks must pass before merge: DHF
   validation (`verify dhf --strict`, `verify approval`), the CR rules (`verify impact`, `verify tests --cr`),
   the contract check and workflow tests, and the product test suites. Branch protection enforces the
   required checks.
5. The pull request is merged, by the agent or by the owner, once the design
   is decided and every required check has passed on its latest commit. A close-out pull request then moves the
   CR to `completed`.

ContourLab is a test project: its purpose is to develop and exercise MedHarness. It has one owner, and a
development agent does the work. Since 2026-12-23 the owner has delegated the approval of designs and the opening
and merging of pull requests to that agent, and branch protection requires no review. A change can therefore reach
`main` without a person having read its design or its code. The controls that remain are the CI gates above, which
are code and not a person, the CR-ID rule that ties every DHF change to a CR, and the signed release approval by
the owner, which is the only approval by a person and the formal approval of the released documents (section 10).

- **Design decision**: the agent reads its finished design against the CR once more before writing code. The CR's
  move from `design` to `develop` records that decision. From 2026-12-23 on it is not the approval of a person,
  unless the CR or its implementation plan says that the owner approved the design.
- **Merge**: it needs that decision and every required check passed. The agent bypasses no check and merges no
  pull request it did not open, other than the close-out pull request of a CR. It uses the owner's GitHub account,
  so the audit log names the owner for the agent's merges too.
- **Reserved to the owner**: signing a release, tagging and issuing it, and changing branch protection or the
  approvers list. The owner can take back the delegation, or decide a design, at any time.

Every pull request that changes a DHF item other than a CR or REL, a SOUP version
included, comes from a branch named for its CR (`feat/CR-NNN`) and carries the CR ID
in its title. The `CR Validation` check enforces this on every pull request
(`medharness verify impact` without `--cr` on a branch that names no CR); a
maintenance (`chore:`, `fix:`, ...) pull request may not change the DHF.

## 5. Configuration Identification

- **DHF items**: identified by prefixed unique ID (e.g. `SYS-001`, `SRS-012`, `CR-031`)
- **Software versions**: identified by Git commit SHA and semantic version tag (`vX.Y.Z`)
- **Documents**: identified by filename within the versioned repository
- **CR numbers**: allocated when a CR is created and never reused. CR-022 has no record in the DHF: the
  pipeline created it for pull request #203, which was closed unmerged, and the pull request it opened to
  cancel it (#206) was closed too, so no CR-022 ever reached `main`.
- **Releases**: identified by Git tag `vX.Y.Z` on `main`, recorded as a REL item. A release's documents are
  signed before issue by the roles that own them, with the CR specification, the plans and the release itself
  signed by the quality lead (`DHF/config/approvers.yaml`, MedHarness ADR-004). The signed manifest holds the hash
  of the evidence bundle, and the release is published only if the bundle attached to it matches that hash. The
  REL reaches `released` only once every signature is in, and merging the signed release pull request issues it. The rendered documents and the approval sheet are kept
  as the GitHub Release on the tag; the signatures are kept in `DHF/approvals/` at the release PR's merge commit,
  where a release is re-verified (see `docs/medharness_integration.md`, "Signing a release").

## 6. Configuration Status Accounting

The full history of all controlled items is retained via Git commit log. At any point:

- `git log` provides the complete change history of any file
- `git blame` identifies the commit responsible for each line of any controlled item
- GitHub Actions run history records all CI executions and their artifact outputs
- DHF traceability report (generated on each main-branch build) provides a point-in-time
  snapshot of item status and coverage

## 7. Problem Resolution

Software problems detected in released or in-development software are recorded as CR items
in ContourLab DHF. Each CR includes:

- Description of the problem
- Affected items (SRS, SYS, SWDD, etc.)
- Severity and safety impact assessment
- Disposition (fix, defer, or accept with justification)

A problem that is not fixed before a release, and so ships open, is also recorded as a defect item (DEF,
`DHF/items/14_defects/`) with the reason it ships open; the release baseline lists these as known
anomalies and a release is refused when an open defect has no reason. Release 0.5.0 has no open defect and
no known anomaly.

## 8. Timing

Configuration items are placed under version control before verification activities begin.
No verification test may reference an item that is not yet merged to `main` in ContourLab DHF.

## 9. SOUP (Software of Unknown Provenance)

Third-party software components used in ContourLab are identified and documented as SOUP items
in ContourLab DHF. Each SOUP item records:

- Package name and version
- Source (npm registry, NuGet, etc.)
- Safety classification
- Verification of version at integration time (via pinned lock files)

## 10. Release Signing Key

Releases are approved by signature (MedHarness ADR-004; `DHF/config/approvers.yaml`).

- **Key**: `approval_ed25519`, an ed25519 key protected by a passphrase, on the owner's workstation. Only its
  public key is in `approvers.yaml`. The private key and the passphrase are never in the repository, in CI
  or available to an agent: signing is done by the owner in their own terminal.
- **Roles**: one natural person, the owner, holds all five roles (product manager, system architect, software
  lead, risk manager, quality lead), so one signing step signs every document and the release. The release
  evidence shows that one person gave every signature.
- **Presence**: there is no hardware key, so the approvers list marks the key `no_touch_required` and every
  verification reports the signatures as made without proven presence. This is accepted and recorded.
- **Rotation**: the key is replaced every year, when the workstation changes, or when exposure is
  suspected. A new key is generated, added to `approvers.yaml` through a pull request, and that change is
  approved with `item approve --approvers` using the old key; the next release is signed with the new key.
  The old key stays on the list as long as releases signed with it must verify: MedHarness cannot yet list
  a revoked key, and removing a key makes its past signatures count for nothing against that list.
- **Compromise**: signing stops. Releases signed after the suspected date are treated as unsigned; a new
  release is issued and signed with a new key, and the event is recorded as a defect item.
- **Re-verifying a past release**: check out its merge commit on `main`, where its signatures and the
  approvers list in force at the time are, install the MedHarness version that commit pins in
  `requirements.txt` in an environment of its own, and run `medharness verify approval --release <version>`.
  A later version can ask for signatures that were not required when the release was signed (since 0.100.0 the
  CR specification needs one), and then reports a sound release as unsigned.
