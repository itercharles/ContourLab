# CR-124 Implementation Plan

Write and read a structure set file so that its coordinates and names stay as drawn and typed.

## Current State
- `rtstructExport` hands numbers to dcmjs 0.52.0, which cuts a decimal string at 16 characters. A value in exponent notation loses its exponent: 2.8e-14 becomes 2.84.
- No Specific Character Set is written although the text is UTF-8. dcmjs decodes text inside sequences as Latin-1.
- The patient name read from the images is written with a caret added, or as "Anonymous^" when empty.

## Changes Required
- `rtstructText.ts` (new): `decimalString` and `decodeText`.
- `rtstructExport.ts`: coordinates through `decimalString`, `SpecificCharacterSet`, patient name as read.
- `rtstructImport.ts`: names decoded in the declared character set.
- DHF: SRS-010 (T19, T20), SRS-075 (T5), SWDD-006, SOUP-011, new RISK-015 and RCM-033.

## Edge Cases & Constraints
- Files already written by this software declare no character set but hold UTF-8: text that is valid UTF-8 is read so, any other as Latin-1.
- A file that declares several character sets is refused by dcmjs with a message, as before.
- A name that was garbled by an earlier load and push stays garbled; it cannot be told from a typed name.
- Files in the repository are not rewritten.
- The estimates of RISK-015 are the agent's and were not reviewed by a clinical expert.

## Tests
- `rtstructFaithfulFile.test.ts` writes and reads files with the real dcmjs; 14 of its 23 tests fail on the old code.
- Checked once against a scratch Orthanc: names, patient name and coordinates come back unchanged.
