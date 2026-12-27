# CR-145 Implementation Plan

Close the patient browser with Escape from the moment it is shown.

## Current State
- `DicomRepoPanel.tsx` opens the patient browser when the window event `contourlab:open-patient-selector` arrives (`setIsPatientSelectorOpen(true)`).
- The `keydown` listener that closes it on Escape is registered in a `useEffect` that depends on `isPatientSelectorOpen`.
- The opening event is a custom event, not a user input event React knows, so React runs that passive effect after the browser is painted. Until then the dialog is visible and Escape does nothing.
- The system test of SYS-011 T2 met this gap in CI on 2026-12-27 (run 52111340195): the first attempt failed, the retry passed, and the coverage gate counts the failed attempt.

## Changes Required
- **`apps/client/src/components/dicom/DicomRepoPanel.tsx`** (modify): register the Escape listener in `useLayoutEffect`, which React runs in the same commit that adds the dialog, before paint. A short comment says why. The handler, its condition and its cleanup stay as they are.
- **`apps/client/src/components/dicom/DicomRepoPanel.test.tsx`** (modify): one regression test.
- No DHF item changes but the CR: SYS-011 T2 already requires Escape to close the open browser, and SWDD-006 already names Escape-key dismissal.

## Implementation Steps
1. Add the regression test and see it fail on the present code.
2. Change the effect and see it pass.
3. Run the client tests, lint, typecheck and build, and the system test of SYS-011.

## Edge Cases & Constraints
- The test must not open the browser inside `act()`: `act` runs passive effects before it returns and so hides the gap.
- `e2e/sys/workspace.spec.ts` is not changed. Pressing the key again there would hide the defect.
- The other effects of the panel stay passive: none of them answers a key press on something just shown.

## Tests
- Unit, SYS-011 T2: open the browser without `act()`, press Escape as soon as the dialog is in the document (from a `MutationObserver`, before a later task can run passive effects), and expect the browser to close.
- System, SYS-011 T2: the existing Playwright test, unchanged, run repeatedly.
