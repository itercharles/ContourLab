# CR-092 — Implementation plan

Find out why the CRS-006 exchange test fails on its first attempt in CI, and stop that failure from turning the coverage gate red.

## Current State

- `apps/client/e2e/crs-exchange/rtstruct-exchange.spec.ts` holds the three tests of CRS-005, CRS-006 and CRS-007. `openRepositoryPanel` clicks "Choose image set and RTSS" (`WorkspaceContextBar.tsx`: `setLeftSidebarOpen(true)`) and then clicks "Refresh DICOM repository worklist", which sits in `LeftSidebar.tsx`.
- The left sidebar is a 360 px wide box with `overflow: hidden` when closed (`WorkspaceLayout.tsx`). When it is closed the refresh button is outside the viewport and the Select (V) tool button is in front of it. That is what the failing CI log shows for ten seconds of retries until the 30 s test timeout.
- `DicomRepoPanel.tsx` calls `setLeftSidebarOpen(false)` after a series loads (about lines 584 and 612) and after an RTSTRUCT is imported (about line 713).
- `apps/client/playwright.config.ts` has `retries: process.env.CI ? 1 : 0` and `trace: 'on-first-retry'`. That records the retry, so a failed first attempt leaves nothing.
- The Test-CRS job in `.github/workflows/ci-pipeline.yml` uploads only `apps/client/test-results/e2e-crs-junit.xml`, and its failure-logs step runs only when the job fails; a flaky test makes the job pass.
- The failure showed in two CI runs, always in CRS-006 at that step: on #387 the first attempt and its retry both failed (a re-run of the job passed); on main at 8d75a16 the first attempt failed and the retry passed. The later re-run on main repeated only the gate, on the same JUnit file. The failure is intermittent. It did not occur in 10 local runs (alone; with `--workers=2 --fully-parallel`; with the CPU throttled 4x and 8x).

## Changes Required

- **`apps/client/playwright.config.ts`** (modify, MODULE-009): the `crs-exchange` project gets `use: { ...devices['Desktop Chrome'], trace: 'retain-on-failure' }`. Every attempt of its three tests is traced and the trace of a failed attempt is kept, also when the retry passes. The other projects keep `on-first-retry`.
- **`.github/workflows/ci-pipeline.yml`** (modify, unowned): in `validate-crs`, a new step after "Upload CRS test evidence": `Upload CRS traces`, `if: always()`, `actions/upload-artifact@v7`, name `validate-crs-traces`, path `apps/client/test-results/**/trace.zip`, `if-no-files-found: ignore`, `retention-days: 14`. The JUnit step is unchanged. No change to `verify-sys`.
- **`apps/client/e2e/crs-exchange/rtstruct-exchange.spec.ts`** (modify, unowned): `openRepositoryPanel` clicks "Choose image set and RTSS" and then expects the refresh button to be in the viewport, repeating both until it is, within 15 s (`expect(...).toPass`). Opening is idempotent (`setLeftSidebarOpen(true)`), so repeating is safe. Nothing else in the file changes.
- No change to the product code, to a DHF item other than this CR, or to what the gate counts as covered.

## Implementation Steps

1. Edit `playwright.config.ts` as above and run `node_modules/.bin/tsc --noEmit -p .` in `apps/client`.
2. Edit the helper in the spec. Run the spec locally against a scratch Orthanc (port 8043, `CONTOURLAB_ORTHANC_PORT=8043`, Vite from a temporary launch entry): three runs, all pass, and `test-results/**/trace.zip` exists for none of them (retain-on-failure drops the traces of passing attempts).
3. Prove the new trace: temporarily make one expectation fail, run the project, check that a `trace.zip` is kept for the failed attempt, then remove the change.
4. Add the upload step and run actionlint (`docker run --rm -v "$PWD":/repo --workdir /repo rhysd/actionlint:1.7.12 -color -ignore 'SC2129'`).
5. Run `PATH=$PWD/.venv/bin:$PATH python -m unittest discover -s tests/workflow` (222 tests) and `scripts/ci/check_module_paths.py`; both must exit 0. If a workflow test lists the uploaded artifact names, extend it.
6. `medharness verify dhf`, `medharness verify impact --cr CR-092 --since-ref origin/main`; fill `affected_items` (MODULE-009 for `playwright.config.ts`) when the check asks for it.
7. Open the pull request from `feat/CR-092`. After it merges, read the next red run: the trace of the failed attempt shows whether the test or the product closed the panel.

## Edge Cases & Constraints

- The trace of a failed attempt is kept only if that attempt writes one. `retain-on-failure` records every attempt of the project, which costs time on three tests, not on the whole suite.
- The fix to the helper may hide a product defect (the panel closing after the user opened it). If the trace shows one, that is a new CR, and the helper must not paper over it by then.
- The coverage gate still counts a failed attempt as failed (MedHarness). With the helper fixed the first attempt is expected to pass; if it still fails, the gate stays red until the cause is fixed. This CR does not touch the gate.
- The CR pipeline cannot push a change under `.github/` (the handoff refuses it), so this CR is implemented in this working tree and goes through a normal pull request.
- Traces come from a run on the synthetic phantom series and contain no patient data.

## Tests

- No new test point and no requirement changes; the three exchange tests keep their tags (`@links:CRS-005,CRS-006,CRS-007`, `@testing:T1`) and cover what they covered.
- Level: end-to-end (Playwright, local scratch stack in step 2 and 3; CI on the pull request). Workflow tests and actionlint for the workflow edit.
