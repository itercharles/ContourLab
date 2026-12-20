# CR-090 Implementation Plan

Write every DHF item in the current YAML style.

## Current State
- Before MedHarness 0.99.2 (#527) item files were written with PyYAML's defaults: long fields as quoted strings folded at 80 columns, a blank line standing for a newline. Since 0.99.2 a changed field is written as a literal block (`|` / `|-`) with no folding. `item update` and `build plan` rewrite only the keys whose value changed, so every other line stays byte-identical.
- The first edit of an old-style field therefore converts the whole field. In the CR-089 design pull request (#384), adding one sentence and one test point to `SYS-003` shows 57 changed lines, and the reviewer asked why the file starts with `|-` and why the file needed changing. On main, 132 item files have at least one old-style field.
- Reproduced in a scratch copy of main (b280ee8) with 0.101.3: `item update SYS-003` with one sentence appended to `content` gives 3 lines added and 12 removed.
- The MedHarness session confirmed the behaviour is intended, declined a new command, and proposed a one-off restyle script (below). In the scratch copy it restyled 185 files (1,676 lines added, 4,709 removed); every file parses to the same data; a second run changes nothing; `verify dhf` exits 0 (326 items, only the two known follow-up warnings).
- `verify impact` reads every restyled file as a changed item, though its data is equal. With the 185 files listed as `affected_items` and the 29 items that depend on them listed as `reviewed_items`, it passes in the scratch copy.

## Changes Required
- All DHF item files under `DHF/items/` whose style is old: rewritten once in the current style. No field value, link or test point changes.
- `DHF/items/07_cr/CR-090.yaml`: in the code stage, `affected_items` and `reviewed_items` are filled from the diff (the design commit leaves them empty on purpose, because `verify impact` fails a CR that lists an item the branch has not changed yet).
- Nothing else: no product code, workflow, test or documentation file changes, and the restyle script is not committed.

## Implementation Steps
1. Start from this branch after the design is approved and `CR-090` is in `develop`. Check that main has not moved the DHF in the meantime (`git fetch`, merge main in if it has).
2. Write the script to the scratchpad (not the repository):
   ```python
   import sys, yaml
   from pathlib import Path
   from dhfkit.repository.saver import _dump
   changed = 0
   for p in sorted(Path(sys.argv[1]).rglob("*.yaml")):
       old = p.read_text(encoding="utf-8")
       data = yaml.safe_load(old)
       with p.open("w", encoding="utf-8") as f:
           _dump(data, f)
       assert yaml.safe_load(p.read_text(encoding="utf-8")) == data, p
       changed += p.read_text(encoding="utf-8") != old
   print(changed, "files restyled")
   ```
   Run it once with the MedHarness 0.101.3 environment: `python restyle.py DHF/items`. It uses a private function of MedHarness, so it is used once, on 0.101.3.
3. Check independently of the script: for every changed file, the data parsed from `git show origin/main:<file>` equals the data parsed from the working tree (a second, separate check script); a second run of the restyle changes nothing.
4. Fill `affected_items` (every changed item except `CR-090`) and `reviewed_items` (the items `verify impact` names as depending on them) in CR-090 with `item update`, from the diff.
5. Run: `verify dhf`, `verify dhf --strict`, `verify soup --strict`, `verify impact --cr CR-090 --since-ref origin/main`, `check_module_paths.py`, and a `build release` dry run on main and on the branch, comparing the rendered output (the diff of the two output trees is empty or only timestamps).
6. Run the workflow tests (the DHF changes make `workflow_tests` true in CI).
7. Open the pull request. After it merges, close the CR-089 design pull request (#384) and set the milestone of issue #380 again, so its design is generated on the restyled items.

## Edge Cases & Constraints
- A concurrent pull request that edits a DHF item conflicts with the restyle on that item's lines. Open pull requests touching `DHF/items/` today: #384 (CR-089, to be closed and redone) and #383 (`chore: complete CR-088`, edits `CR-088.yaml`, already in the new style). Merge main in and rerun the script rather than resolving by hand.
- The script writes `yaml.safe_load`ed data back, so comments in a YAML file would be lost; the script's assertion compares data only. The check in step 3 therefore also greps for `#` comment lines in the files before and after (none expected).
- A new CR created after this one gets the next free number; CR-089 exists only on the closed-to-be branch and is not on main.
- The diff is large (about 6,400 lines over 185 files) but mechanical; the review is the equality check in step 3 and `verify dhf`, not reading the diff.

## Tests
No new tests: the change adds no behaviour. Verification is the equality check (step 3), the idempotence check (a second run changes nothing), `verify dhf`/`--strict`/`soup`, and the `build release` comparison.
