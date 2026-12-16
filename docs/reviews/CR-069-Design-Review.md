# Design Review: CR-069

**Verdict:** Approved

## Summary
Round 2. CR-069 gives each of the eleven MODULE items a `paths` list. Later code stages add `unowned_paths` to `DHF/config/global.yaml`, a `scripts/ci/check_module_paths.py` ownership check in the CR Validation job, a new CI message for the no-CR path and a CLAUDE.md rule. With these, `verify impact` can reach requirements from changed code. All six round-1 issues are resolved, and four of the six round-1 advisories are now resolved or recorded under "Known limits".

I checked ownership again. I matched all 460 tracked files outside `DHF/` and `docs/reviews/` against the `paths` actually stored on MODULE-001..011 (read with `medharness item get`) and the planned `unowned_paths` (the eight defaults plus `apps/client/e2e/`, `tests/`, `scripts/dev/`, `scripts/automation/`, `scripts/__init__.py`, `.claude/`, `.mcp.json`). I used `medharness.services.impact.owns` for the matching. Results:
- No file is unowned and not exempt.
- No file has two owners.
- No file is both owned and exempt.
- The only entry that matches nothing is `components/viewer/BeamLayer*`, which waits for CR-067. The notes cover it: the script reports such entries as warnings.
- Every stored path list matches the list in the implementation notes, entry for entry.

I also ran `code_dependents` against CR-069's own code stage (`scripts/ci/check_module_paths.py`, `ci-pipeline.yml`, `CLAUDE.md`, the CR plus the eleven updated MODULEs). It returns nothing unsettled. Every file changed by `origin/feat/CR-067` has exactly one owner or is exempt. `verify dhf` passes with 0 errors and 0 warnings. `verify impact --cr CR-069 --since-ref origin/main` passes.

Round-1 issues:
- **ViewportManager**: resolved. It is now in MODULE-003, matching SWDD-003.
- **measurementStore and measurementTestDb**: resolved. Both are now in MODULE-005, matching SWDD-020.
- **reviewed_items**: resolved. SRS-017 and SRS-035 are listed. The `unchanged` reasons explain why, and an edge case covers it.
- **CI placement**: resolved. The script now runs in the `CR Validation` job, which runs on every pull request. The notes give the reason.
- **CR-067 consequence**: resolved. MODULE-004 has been removed from the list. The merge order and the SWDD-026 step are stated for both orders.
- **Dependency consequences**: resolved. They are covered by the new "Dependency changes" edge case and by the CLAUDE.md wording, which names SWDD-007, SWDD-018, SRS-017 and SRS-035 for a MedHarness pin. The process cost is small: in the last 60 merges to main, the only CR-less PR (#332) touched `.github/` only, and no bot workflow writes outside `DHF/`.

## Repetition
| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| — | CR-069 creates or updates no CRS, SYS or SRS and adds no test point. The MODULE `content` is unchanged; only `paths` is added. | n/a |

## Issues
No issues found.

## Advisories (no change required for approval)
- **Step placement in CR Validation**: the existing "Check the PR names its change request" step runs `exit 0` early on `feat/CR-*` branches. If `check_module_paths.py` is appended to that `run:` block, it never runs on CR branches. Add it as a separate step so it runs on every PR, as the design intends. CR branches are partly covered anyway, because `verify impact --cr` lists an unowned changed file under `""`.
- **One source of truth**: the script should read the module `paths` and `unowned_paths` through MedHarness (`dhfkit.store.open_store(...)`, `module_reach`, `store.config.unowned_paths`, `impact.owns`). It should not parse the YAML files itself or repeat the exempt list, so that it cannot drift from what `verify impact` enforces.
- **`--code-path` at the code stage**: CR-069's code change is under `scripts/ci/`, `.github/`, `CLAUDE.md` and `DHF/config/`, with nothing under `apps/` or `packages/`. If its PR ever carries the `cr:stage/code` label, `cr-branch-validation` adds `--code-path apps/ --code-path packages/` and fails with "no code change". This does not matter for the local flow (no label), but keep it in mind if the CR goes through the pipeline.
- **Still-open round-1 advisories**: these are accepted and need no action here. `ToolRail` has moved to MODULE-004, but `core/input/viewerShortcuts` (`activateTool`, described by SWDD-021) remains with MODULE-008. MODULE-008's content still does not mention the app-shell files it now owns (`App.*`, `main.tsx`, `index.css`, `types/`, `components/layout/`). Both fit the stated one-owner rule. The shared-types, patientUtils and stale MODULE-006/SWDD-005 points are recorded under "Known limits".
