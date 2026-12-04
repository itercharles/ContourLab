# Design Review: CR-042

**Verdict:** Approved

## Summary
CR-042 pins MedHarness 0.99.5 (0.99.4 skipped) and records it in SOUP-002, the only changed DHF item. The change is necessary and minimal: SOUP-002 is the one required update, no requirement, architecture or risk item moves, and the `unchanged` reason for MODULE-009 and the `not_required` verdicts hold. The three pins to change (requirements.txt, medharness-setup/action.yml, docs/medharness_integration.md) match what is in the repository, and CI runs `build plan` without `--prompt`, so the claim that CI does not run the review holds. The three issues below are small and non-blocking; none needs a design change.

## Issues
- [ ] `CR-042` (implementation_notes): the notes do not say what to do with the untracked, generated `DHF/sbom.cdx.json` in the working tree. State that it is an incidental output and must not be committed, or say that it is intended.
- [ ] `CR-042` (implementation_notes): `docs/medharness_integration.md` is changed only for the pin. Its list of CLI forms (the `build plan --cr CR-NNN [--pr N]` line) does not mention the new `--review --prompt` form. Either add it in step 1 or note that it is left out on purpose.
- [ ] `CR-042` (impact_analysis): SRS-043 is named in `assumptions` as left as written, but is in neither `anchors` nor `unchanged`. List it under `unchanged` with that reason so the omission check does not depend on reading the assumptions.
