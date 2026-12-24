# ContourLab And MedHarness Integration

## Purpose

This document records the MedHarness and DHFKit command surface that ContourLab
workflows depend on. Keep it aligned with `requirements.txt`, the workflow setup
actions, and `scripts/ci/check_medharness_contract.py`.

## Current Pin

- `medharness[docs]==0.109.0`
- One CLI, `medharness`; `dhfkit` is a library inside it with no command of its own

## Sources Of Truth

- DHF root: `DHF/`
- CR items: `DHF/items/09_cr/CR-NNN.yaml` for the older CRs, `DHF/items/07_cr/CR-NNN.yaml` for new ones (`item create` uses the default directory); find one by ID, not by path
- DHF config: `DHF/config/global.yaml` holds only ContourLab's overrides; every
  other default (doc types, lifecycle, traceability rules, spec templates) comes
  from the installed package
- MedHarness setup action: [`.github/actions/medharness-setup/action.yml`](../.github/actions/medharness-setup/action.yml)
- contract guard: [`scripts/ci/check_medharness_contract.py`](../scripts/ci/check_medharness_contract.py)

## Agent Setup (Claude Code)

Set up as MedHarness's `docs/agents.md` describes, in the repository so everyone who clones it has it:

- **Skill:** `.claude/skills/medharness/SKILL.md` (MedHarness's, plus a section for this repository), run as
  `/medharness`. It sits beside ContourLab's own `cr-implement` and `cr-status`.
- **Hooks**, in `.claude/settings.json`, scripts in `.claude/hooks/` (they need `jq` and `medharness` on `PATH`):
  - `Stop` (`medharness-stop.sh`): when `DHF/` has uncommitted changes and `verify dhf` fails, the agent is not
    allowed to finish and is handed the findings.
  - `PreToolUse` on `Edit|Write` (`medharness-no-hand-edits.sh`): an edit of a file under `DHF/items/` is refused;
    `medharness item create|update` is the way.
- The Stop hook runs the project's own `medharness` when `.venv/bin/medharness` exists, else the one on `PATH`. Set
  it up once with `python3.11 -m venv .venv && .venv/bin/pip install -r requirements.txt` (the pinned version needs Python
  3.11 or later). An older `medharness` on `PATH` reads this DHF wrongly ("Unknown doc type 'UC'") and would hold the agent
  for a fault that is not in the DHF.
- These are local feedback, not a control: whoever owns the checkout can change them. The control is CI
  (`verify dhf`, `verify impact`, `verify tests` and branch protection). The hooks also apply to
  the Claude Code that the CR pipeline runs in Actions, which is the point.
- Tests: `tests/workflow/test_agent_hooks.py` runs both hooks for real; `test_agent_docs.py` checks every
  `medharness` command written in `CLAUDE.md` and `.claude/` against the installed CLI.

## Workflow Surfaces

### Issue Intake And CR Lifecycle

- `medharness --dhf DHF item create --type CR --data ...` (`issue-to-cr.yml`)
- `medharness --dhf DHF build plan --cr CR-NNN [--pr N]` (design generation and revision); a triage rejection exits 1 with `outcome: rejected` and the reason in `errors` (0.67.0 or later)
- `medharness --dhf DHF build code --cr CR-NNN [--pr N]` (implementation and revision)
- `build plan` and `build code` neither read nor move a CR's status (0.64 or later): the pipeline moves it with `item transition`. `build code` needs the CR's plan file (0.101.0 or later, below)
- The implementation plan is a file, `docs/reviews/CR-NNN-Implementation-Plan.md` (0.101.0 or later, #547), written by `build plan` beside the design review; `build code` follows it and refuses a CR without one. The CR's `implementation_notes` is a 3–8 sentence summary. The pipeline stages `docs/reviews/` with `DHF/` after `build plan` (`issue-to-cr.yml` "Commit design", `cr-lifecycle.yml` "Commit revision"), so the plan reaches the branch, and the intake workflow posts the plan file as the plan comment (for a CR designed before 0.101.0 it falls back to `implementation_notes`)
- `medharness --dhf DHF item transition CR-NNN completed` when the code is approved (`code-approved`), and `... develop` to reopen a completed CR when changes are requested after approval (`revise-code`; 0.62.0 or later; refused for a CR a release lists)
- Event routing (event → CR, stage, action) is plain shell in `cr-lifecycle.yml`'s `detect` job: the stage comes from the PR's `cr:stage/<stage>` label or the dispatch input
- Design approval → code stage: the `detect` job acts on an `approved` review only when its `commit_id` is the PR's current head; a stale approval is ignored. Branch protection on `main` enforces the required checks only: since 2026-12-23 it requires no approval (CR-098), so the `detect` job is the only gate on a stale review
- Who can drive the stages: the `detect` job acts on a review only when its `author_association` is `OWNER` or `MEMBER`. Code generation and design revision run with the repository PAT and the model key, and a revision feeds the review text to the agent, so a review from an outside collaborator, a contributor or a stranger is ignored. The owner can always start a stage with `workflow_dispatch`
- The agent never shares a job with a credential that can push: `gen-design`, `revise-design`, `gen-code` and `revise-code` check out with the workflow's read-only token and `persist-credentials: false`, never reference `ACTIONS_PAT`, redirect their pushes to a local repository and hand their commits over as a git bundle. The `-push` job after each (PAT, no agent, no model key) pushes the bundle with git hooks off, and only if it is a fast-forward of the branch and changes nothing under `.github/`; `scripts/ci/check_medharness_contract.py` and `tests/workflow/test_agent_handoff.py` enforce this
- The repository setting "Allow GitHub Actions to create and approve pull requests" is on, so a workflow's `GITHUB_TOKEN` can approve a pull request; the owner may want it off (it was not changed)
- `medharness --dhf DHF item get CR-NNN` (implementation plan for the PR comment)
- `medharness --dhf DHF item transition CR-NNN <state>` (cancel, complete)

### CI Gates

Every gate prints `{gate, passed, summary, errors, warnings}` to stdout and
exits 0 (pass), 1 (fail) or 2 (usage error).

- `medharness --dhf DHF verify dhf --strict`
- `medharness --dhf DHF verify soup --strict --dependency-file ...` (`--strict` also fails an undocumented or misversioned component; known vulnerabilities always fail)
- `medharness --dhf DHF verify tests --strict --junit DIR ...` (`--strict` also fails a requirement with no verification method and a test `@links:` to an ID that is not in the DHF)
- `medharness --dhf DHF verify impact --cr CR-NNN --since-ref origin/main --code-path ...` (the CR's whole impact record, whether the branch changed exactly the CR's `affected_items`, whether what depends on a changed item was changed or reviewed, and with `--code-path` a code change; compares the working tree, so it also runs locally before a commit. It replaced `verify changes` in 0.74)
- `medharness --dhf DHF verify tests --cr CR-NNN --junit DIR ...` (the CR's closure gate: judges the CR's `affected_items` only. It replaced `verify completion` in 0.75)
- `medharness --dhf DHF verify approval --since-ref origin/<base>` (the `dhf-validation` job on every pull request: the approval log is sound and the approvers list unchanged or approved; on a `chore/release-<version>` branch also `--release <version>`, which needs every signature)

### Artifacts And Releases

- `medharness --dhf DHF build release --release ... --out-dir ...` — dry run on
  every main push (evidence bundle); with `--write` in `release-baseline.yml` to
  record a REL item
  `build release` requires `--junit` and judges every requirement against it, as `verify tests --strict` does, whether or not a CR in the release touched it. `ci-pipeline.yml` passes the JUnit of the run it is in; `release-baseline.yml` downloads the JUnit artifacts of the successful CI run for the commit being released and fails if there is none.
- `medharness --dhf DHF build soup --dependency-file ...` — SOUP register sync (always writes the working tree).
  Run by hand after a dependency change; CI only checks the register (`verify soup --strict`) and reports,
  it does not change it.
  Pass `pnpm-lock.yaml`, not `package.json`: a `package.json` records the version-range floor
  (`^1.2.0` becomes `1.2.0`), not the installed version, so the vulnerability scan checks the wrong release.

### Signing a release

During development nothing changes: a pull request's review is the approval. At release the documents are signed by the roles that own them (MedHarness ADR-004, CR-031). `DHF/config/approvers.yaml` lists who may sign, with roles and **public** keys only; which role signs which specification is MedHarness's shipped mapping (`approval_roles`, `release_role: quality-lead`), not repeated in `global.yaml`. Since 0.98 the plans in `DHF/documents/plans/` are a document of the release too (`PLAN`, signed by the quality lead); a plan edited after the manifest was written fails the signatures like any item. Since 0.100 the CR specification is signed too (quality lead), and the signed manifest holds the hash of the evidence bundle. One signing by a person who holds all five roles covers all of it.

1. **Tag and dispatch.** Tag a commit of `main` whose CI passed as `v<version>`, push the tag, and dispatch `release-baseline.yml` on that tag with `write`. It refuses another ref, and a version that already has a GitHub Release. It renders the release, creates a **draft** GitHub Release on the tag holding the whole evidence bundle as `contourlab-<version>-evidence.zip`, with the specifications and the tool validation report as single files for reading, and opens the `chore/release-<version>` PR (branch at the tag) with the REL item, `DHF/releases/<version>/manifest.yaml` and `changes.md`. From here until the release PR is merged, merge nothing to `main` that changes the DHF: an edited item or plan makes the signatures fail.
2. **Sign, in your own terminal, with your own key.** On the release branch: `.venv/bin/medharness --dhf DHF item approve --release <version> --key ~/.ssh/approval_ed25519`, enter the passphrase, then `verify approval --release <version>`, `item transition REL-NNN approved` and `item transition REL-NNN released` (refused until every signature is in), commit `DHF/approvals` and `DHF/items` and push. No agent or CI job holds a private key. The key is a passphrase-protected software key (`no_touch_required`), so every run warns that presence was not proven; that warning is the honest record.
3. **CI checks it.** `dhf-validation` runs `verify approval --release <version>` on the release PR and stays red until every role and the release role have signed.
4. **Merging issues the release.** The maintainer merges the release PR with "Create a merge commit". `release-finalize.yml` re-verifies the signatures at the merge commit, unpacks the evidence bundle of the draft release, checks that the single files equal the ones in it, compares the bundle with the signed hash and renders `approval-sheet.html` (`build approvals`; a missing or altered file stops here), attaches it to the draft and publishes it. The release stays on its tag, the commit whose tests are the evidence. If a step fails the release stays a draft and the message says what to fix.
5. **Re-verifying later**: check out the release PR's merge commit on `main`, where the signatures live, not the tag, and run `verify approval --since-ref <merge>^1 --release <version>` with the MedHarness version that commit pins in `requirements.txt`, installed in an environment of its own. A later version can ask for more signatures than the release needed: v0.5.0 and v0.5.2 pass on 0.99.1 and miss the CR specification signature on 0.104.0. To check the evidence files as well, unzip `contourlab-<version>-evidence.zip` into a folder and run `build approvals --since-ref <merge>^1 --release <version> --out-dir <that folder>`. Releases up to 0.5.2 have no such archive: there the specifications go into `specifications/`, `<folder>-<version>.zip` is unzipped, and `contourlab-<version>-<name>` becomes `<name>`.

Since CR-034 the same run executes `medharness build validation` (the shipped validation set, run in a scratch project against the installed version) and attaches `validation-report.html` to the draft release as `contourlab-<version>-validation-report.html`. Any result but `passed` fails the run. The report is evidence beside the signed documents; the manifest does not hash it and nobody signs it.

A late fix found while signing goes through an ordinary PR; tag again, rerun the release (0.96+ rewrites a draft REL of the same version), and sign the affected documents again.

## Usage Notes

- `--junit PATH` takes a file or a directory; a path that does not exist is a
  usage error (exit 2), so workflows `mkdir -p` the result directories first.

- `--dhf PATH` goes before the command and defaults to `DHF`.
- `build code` treats the whole repository except `DHF/` as code unless `MEDHARNESS_CODE_PATHS` narrows it; ContourLab's jobs set `apps/,packages/`.
- Items live in legacy directories (`09_cr/`, `01_req_crs/`, …). Reads find them by
  prefix and updates rewrite them in place; from 0.61.1 `item create` writes a new
  item beside the existing items of its type (a new CR lands in `09_cr/`). Before
  that it used the package's default directories, so new items had to be moved by hand.
- Workflows that record a DHF change from `main` (complete, cancel, SOUP sync,
  release) push a `chore/*` branch and open a PR; `main` is protected.
- Who opens a PR decides who can review it. The `chore/*` PRs above are opened with
  `ACTIONS_PAT` (the maintainer's account), so CI runs on them and the maintainer
  merges them with a review bypass. The CR design PR that intake opens is opened with
  the workflow token, so the bot is its author: GitHub bars an author from approving or
  requesting changes on their own PR, and those two reviews are the design and code gates.

## Tests

`tests/workflow/` runs in the `MedHarness Contract` job and locally with `pnpm workflow:test`.
No model and no GitHub: the `detect` routing, a CR's lifecycle and `verify impact` on a
scratch copy of the DHF, and gen-code's commit step against a local git remote with a stub
`gh`. The real AI stages (`build plan|code` with a model) are not covered.

## Update Checklist

When bumping MedHarness:

1. Update `requirements.txt` and `.github/actions/medharness-setup/action.yml`.
2. Run `python scripts/ci/check_medharness_contract.py`.
3. Run `medharness --dhf DHF verify dhf`.
4. Run `pnpm workflow:test`.
5. Update this document only if the adopted command surface changed.
