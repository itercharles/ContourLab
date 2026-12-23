# CR-099 Implementation Plan

Do not colour a dose difference smaller than the displayed precision.

## Current State
- `washColour` in `apps/client/src/core/dose/doseSampling.ts` hides a difference below `thresholdFraction` of the largest absolute difference. There is no absolute limit. For two equal doses on different grids the largest difference is storage rounding, about 0.0001 Gy (CR-071, implementation record), and is drawn in full colour.
- `DoseLayer.tsx` shows a scale from `−0.00 Gy` to `+0.00 Gy` in that case.

## Changes Required
- **`doseSampling.ts`**: export `DIFFERENCE_FLOOR_GY = 0.01`; for a difference the threshold is the larger of the relative threshold and the floor.
- **`DoseLayer.tsx`**: when `largestDifference(grid)` is below the floor, the legend shows "No difference of 0.01 Gy or more" in place of the scale and its range.

## Implementation Steps
1. Write the T4 tests and see them fail.
2. Change the colour rule and the legend.
3. Run the client tests, lint and typecheck, and the DHF checks.

## Edge Cases & Constraints
- A largest difference of exactly the floor must be coloured, so the scale must not divide by zero.
- The readout and the wash of a dose do not change.

## Tests
- SRS-069 T4, unit: with a threshold of 0, 0.009 Gy is hidden and 0.011 Gy is coloured, for both signs; a grid whose largest difference is 0.0001 Gy has no colour.
- SRS-069 T4, component: the legend says that there is no difference, without a scale; the difference of T2 still has its scale.
