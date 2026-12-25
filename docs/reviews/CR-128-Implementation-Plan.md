# CR-128 Implementation Plan

Give the time a structure set was saved in local time.

## Current State
- `rtstructExport` writes the UTC date and time and no offset. Lists show them as they are.
- `draftFreshness` reads every date and time as UTC, also those of systems that write local time.

## Changes Required
- `dicomDate.ts`: local date, time and offset of an instant, and conversion of what a file gives to local time.
- `rtstructExport.ts`: write local time and Timezone Offset From UTC (0008,0201).
- `dicomWebClient.ts`: give the dates and times of structure sets in local time.
- `draftFreshness.ts`: read them as local time.
- DHF: SRS-009 (T12), SRS-010 (T21), SWDD-006.

## Edge Cases & Constraints
- Stored files are not rewritten. Those of this software without an offset are known by their manufacturer and read as UTC, so they are now listed at the right time.
- A file of another system without an offset is taken as local time here. This is wrong only when it was saved in another zone.
- Version order follows the chain of predecessors first (SRS-033); times decide only between chains.
- A date without a time cannot be converted and stays as it is.

## Tests
- Written and read back in zones with offsets of +8, -4 and +5:30 hours, across midnight; files without an offset; the draft check in three zones.
