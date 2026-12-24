# CR-111 Implementation Plan

Keep the structure set of a patient that is opened with a double click.

## Current State
Since CR-110 every request to open a patient, image set or structure set gets a number, and only the last one counts. On a slow machine the second click of a double click on a patient lands on the image set under the closing patient browser. It asks for the image set alone, which drops the structure set being loaded. The panel stays empty, without a message.

With the browser slowed down six times, 4 of 6 attempts lost the structure set; before CR-110 none of 6 did. Two runs of `main` failed on it, so it was not deployed.

## Changes Required
- **`DicomRepoPanel.tsx`**: `openingRef` holds the last request and its image set while patient or structure set is being opened. `onLoadSeries`, when called for that image set by the user, leaves it to finish.

## Implementation Steps
1. Show the loss with a component test at each stage of opening.
2. Add `openingRef`.
3. Repeat the end-to-end tests in a slowed-down browser, two files at a time as in CI.

## Edge Cases & Constraints
- Another image set, another patient or a version of the structure set chosen meanwhile is still a new request.
- When opening ends, also with an error, the image set can be chosen again.
- An opening that a later request has overtaken does not count.

## Tests
- `patientSwitch.test.tsx` (SRS-073 T9): chosen again while the structure set is looked up, the images are loaded, or the structure set is downloaded; and A, B, A in a row.
- `two-patients.spec.ts` (CRS-006): a double click in a browser slowed down six times.
