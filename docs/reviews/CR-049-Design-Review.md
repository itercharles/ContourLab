# Design Review: CR-049 (round 3)

**Verdict:** Approved

## Summary
Round 3 changed only the CR item: the Current State "Pins" bullet now says the three pin files and SOUP-002 are already at 0.99.8, and the SOUP-002 anchor evidence is in past tense. No remaining wording in the notes or impact analysis says the pin still needs changing (every 0.99.7 mention is a historical "recorded 0.99.7, moved to 0.99.8"). SYS-022, SRS-046 and SWDD-011 are unchanged since round 2, so the Repetition table below still holds and nothing is marked repeats. The geometry check from round 1 (all six cameras project as stated, side letters match LPS anatomy) is unchanged. `verify dhf` passes with 0 errors.

## Repetition
| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| `SYS-022` | S1: one button per patient direction | adds: the six named direction buttons (CRS-012 asks only for a 3D viewport with CT and structures) |
| `SYS-022` | S2: pressing one frames the scene and shows it from that direction, from any previous view | adds: one-click named view from any prior view. Different direction from SYS-014's reset sentence, which it does not restate beyond "frame the scene" |
| `SYS-022` | S3: the buttons name patient directions so they hold for every patient position | adds vs CRS-012 (the parent). The markers' equivalent is in sibling SRS-045, not the parent |
| `SYS-022` | T1: given an active series, one button for each of the six directions | adds vs CRS-012 T1 (3D viewport with CT and structure count) |
| `SYS-022` | T2: after a rotated view, a button shows that direction and its marker is at the centre facing | adds vs CRS-012 T1 |
| `SRS-046` | S1: six buttons labelled A, P, L, R, S, I | adds: the labels |
| `SRS-046` | S2: each sets the camera in patient (LPS) coordinates to look at the patient from that direction, with the gloss per direction | adds: LPS coordinates and the per-direction gloss. "Show it from that direction" is the same as SYS-022 S2, but the framing sentence is gone from SRS-046, so only the added detail remains |
| `SRS-046` | S3: superior at the top in the four side views, posterior at the top in the S and I views | adds: the up convention for all six views. For S it overlaps SYS-014's reset sentence (a sibling, not the parent) |
| `SRS-046` | S4: disabled while no series is active or the 3D view has failed | adds: the disabled states. SYS-022 no longer mentions no-series, so there is no conflict |
| `SRS-046` | T1: the markers put S at the top for A, P, L, R, P at the top for S, I, and the patient's left at the right for A and at the left for P | adds: the up convention and the left/right side check. The marker-at-centre claim was removed, so it no longer repeats SYS-022 T2 |
| `SRS-046` | T2: each button asks the scene for its direction; disabled with no series or after a render error | adds: the call to the scene and the disabled states; SYS-022 T1 no longer overlaps |

Nothing is marked *repeats*.

## Issues
No issues found.
