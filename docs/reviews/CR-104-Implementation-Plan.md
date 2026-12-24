# CR-104 Implementation Plan

Show a dose difference that rounds to zero without a sign.

## Current State
- `formatDifference` in `apps/client/src/core/store/doseStore.ts` always writes a sign, so 0.0001 Gy reads `+0.00 Gy` and −0.0001 Gy reads `−0.00 Gy`.
- It is used by the cursor readout and legend in `DoseLayer.tsx` and by the range in `DosePanel.tsx`.

## Changes Required
- **`doseStore.ts`**: return `0.00 Gy` when the absolute value rounds to 0.00.

## Implementation Steps
1. Write the T5 tests and see them fail.
2. Change the function.
3. Run the client tests, lint and typecheck, and the DHF checks.

## Edge Cases & Constraints
- The rounded text decides, not a limit of its own, so the sign and the number always agree.
- The legend shows no range below 0.01 Gy (CR-099) and is not affected.

## Tests
- SRS-069 T5, component: the panel's range for −0.0001 to 0.0049 Gy has no sign, for ±0.0051 Gy it has; the cursor over two equal doses reads `Difference: 0.00 Gy`.
- End to end, CRS-017 T1: the same phantom dose on two grids shows `0.00 Gy to 0.00 Gy`.
