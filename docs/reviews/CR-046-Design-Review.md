# Design Review: CR-046

**Verdict:** Approved

## Summary
CR-046 adds one sentence and one test point (T2) to SYS-012; no SRS, SWDD or risk item changes. Necessity, strategy alignment and requirement level hold: the sentence says what is observed, with no algorithm or naming. The `unchanged` reasons and dimension verdicts hold (CRS-009 states the need; SRS-030/SWDD-012 cover the patient name in another element; no data-model, architecture, SOUP or security change). Omission, Overlap and Conflict checks found nothing. The implementation notes' claims were checked against `WorkspaceContextBar.tsx`, its test file, `formatDicomDate` in `DicomRepoPanel.tsx`, `studyDate` in `DicomMetadataStore.ts` and shared-types `Study`, and `e2e/sys/workspace.spec.ts`, and are accurate. The four issues from round 1 are resolved: the separator is a separate `aria-hidden` element and the testid span holds only `YYYY-MM-DD`; the two-format duplicate with the Study field is described correctly and accepted knowingly; step 4 and the Tests section now cover T1 (`@testing:T1` added to the existing empty-context test) and T2 with tagged component tests, which `verify tests` matches in JUnit names, so Playwright is not required for the gate; T2 now says "missing or not a calendar date" and a component test (c) covers `20261340`.

## Repetition
Parent CRS-009: one sentence (persistent visibility of patient, image series, structure set source, sync state); test point T1 (no active patient placeholders). SYS-012 existing: sentence 1 (continuously display the four context values in the top operation bar), sentence 2 (update immediately); T1.

| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| `SYS-012` | "The active image series shall be shown with the date of its study next to its description (for example "CT Pelvis · 2026-03-14"), so two series with the same description can be told apart; a study without a valid date shows the description alone." | adds: the study date beside the series description, its purpose, and the no-valid-date behaviour; none appears in CRS-009 or SYS-012 sentences 1 and 2 · repeats: none |
| `SYS-012` | T2: series "CT Pelvis" with study date 14 March 2026 shows "CT Pelvis" with "2026-03-14" next to it; a missing or non-calendar date shows the description alone | adds: the date display and its absent/invalid cases · repeats: none (CRS-009 T1 and SYS-012 T1 cover only the no-active-series placeholders) |

## Issues
No issues found.
