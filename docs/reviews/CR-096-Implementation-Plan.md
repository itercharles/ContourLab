# CR-096 Implementation Plan

Correct the system requirement links of six risk controls.

## Current State
CR-095 linked risk controls to the software requirements that carry them out. Six of those requirements derive from a system requirement that the control does not name, so a change to the right SYS does not lead to the control, and a change to the wrong one does.

## Changes Required
| Control | `implements` now | After | Why |
|---|---|---|---|
| RCM-001 | SYS-003, SRS-007 | SYS-004, SRS-007 | Undo is stated in SYS-004. SYS-003 states no undo stack. |
| RCM-003 | SYS-010, SRS-006 | SYS-003, SRS-006 | The volume is stated in SYS-003. SYS-010 is contour quality analysis. |
| RCM-006 | SYS-003, SRS-007 | SYS-003, SYS-004, SRS-007, SRS-008 | It covers undo (SYS-004), locks (SYS-003) and refused changes to locked contours (SRS-008). |
| RCM-009 | SYS-006, SRS-009, SRS-010 | SYS-005, SYS-006, SRS-009, SRS-010 | Its draft checks belong to SYS-005. |
| RCM-022 | SYS-025, SRS-060, SRS-061, SRS-062 | SYS-024, SYS-025, SRS-060, SRS-061, SRS-062 | Its message for a failed dose layer belongs to the dose display, SYS-024. |
| RCM-027 | SYS-007, SRS-009, SRS-073 | SYS-005, SYS-007, SRS-009, SRS-073 | Its draft checks belong to SYS-005. |

No product file, workflow, requirement text, test or risk estimate changes.

## Implementation Steps
1. The DHF changes are in the design commit; there is no code step.
2. Merge main once CR-095 is on it, and run the checks again.
3. Open the pull request.

## Edge Cases & Constraints
- Refusing to delete a locked structure or change its type is stated in SYS-003 and in no SRS. RCM-006 reaches it through SYS-003.

## Tests
No new tests. For every control, each SRS it names must derive from a SYS it names.
