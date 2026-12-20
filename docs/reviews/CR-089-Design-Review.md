# Design Review: CR-089

**Verdict:** Approved

## Summary
Margin now adds a new structure instead of overwriting the active one, which is what the CR asks for. The observable behaviour sits once, in SYS-003 with test point T8. SRS-072 adds only what the SYS does not say: type, colour, name, locked-source, refusals and undo and redo. SRS-014 no longer lists margin as a correction of the active unlocked structure, so it no longer conflicts with SRS-072. UC-002's new step and postcondition are in the actor's voice. SWDD-004 records the design decision, reusing the Duplicate undo pattern. The plan is concrete and its test list now matches the requirements. The impact record is consistent: every `unchanged` reason holds, and the `not_required` verdicts (architecture, risk, SOUP, regulatory, security) hold because the margin computation, its controls and the data paths are untouched. The implementation notes are a proper summary.

## Repetition
| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| `SYS-003` | "Applying a margin to a structure adds the expanded or contracted structure to the set as a new structure and leaves the original unchanged." | adds: the margin result; CRS-002 says nothing about margin |
| `SYS-003` | T8 (+5 mm adds a second, larger structure; first unchanged) | adds: the system-level check of that sentence |
| `SRS-072` | S1 type, different colour, name "<source> +5mm" made unique | adds: type, colour and naming rules; SYS-003 gives none for margin |
| `SRS-072` | S2 unlocked, visible, active, added even when the source is locked | adds: initial state and locked-source rule |
| `SRS-072` | S3 zero margin or empty contraction adds nothing and says why | adds: refusals |
| `SRS-072` | S4 one undo step; undo refused once locked or deleted; redo | adds: undo and redo rules |
| `SRS-072` | T1 type, colour, name, state | adds: S1 and S2 checks; SYS-003 T8 does not check them |
| `SRS-072` | T2 unique name | adds: name uniqueness |
| `SRS-072` | T3 locked source | adds: locked-source rule |
| `SRS-072` | T4 zero or vanishing margin | adds: refusals |
| `SRS-072` | T5 undo and redo, stale undo refused | adds: undo and redo rules |
| `SRS-072` | T6 negative margin name ends "-2mm" | adds: signed name |
| `SRS-014` | "Slice-level margin expansion/contraction ... is not a correction of the active structure: its result is a new structure (SRS-072) ..." | adds: scopes margin out of the active-structure corrections; its parent SYS-004 does not mention it |
| `UC-002` | Step 10 and the new postcondition | adds: the user's side of the margin workflow, in the actor's voice |

## Issues
No issues found.
