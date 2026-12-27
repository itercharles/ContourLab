# CR-146 Implementation Plan

Evaluate the clinical goals for both doses that are compared.

## Current State
- While two doses are compared (CR-144) the plot and the statistics show both. The goals are evaluated for the dose on the images only.
- Switching the dose to read the other verdicts clears the reference dose.
- The DVH of a structure that has a goal but is not shown is computed for the dose shown only.

## Design
- **Goal list**: a row for each dose under each goal, named First and Second, as in the statistics. Edit and remove stand once for each goal. The heading no longer names a dose.
- **Evaluation** is the function used for one dose, called with the results of each. A goal not evaluated for one dose says why there and keeps the verdict of the other.
- **Marks on the plot** keep the verdict of the dose shown and name that dose, because a mark lies at the limit and not on a curve.
- **DVHs**: both doses are computed for the structures shown and those with a goal.

There is no switch and no summary such as a score: which plan is better is for the user to judge.

## Changes Required
- `ClinicalGoalsSection.tsx`, `DvhPlotChart.tsx` (name in the mark), `doseReview.ts` (one rule for what is computed).
- DHF: changed CRS-017, SYS-029, SRS-079, SWDD-024, SWDD-027, RCM-026.

## Edge Cases & Constraints
- A limit in percent refers to the one reference dose for both; the value achieved names it.
- With one dose, a sum or doses that are not alike there is one row.
- The compared dose now needs more computing when goals are on structures that are not shown.

## Tests
- Values and verdicts of four goal forms for each dose against hand-computed ones.
- Rows, switching the dose, one dose incomplete, a goal on a hidden structure.
- End to end on the phantom.
