# Design Review: CR-049 (round 2)

**Verdict:** Needs Revision

## Summary
Round 2 fixed the substance of all ten round 1 issues. Buttons are now always visible and disabled with no series or after a render error, consistently in SYS-022, SRS-046, SWDD-011 and the notes. The marker-at-centre claim is no longer in SRS-046 T1. SRS-046 T3 is dropped with no dangling reference (the dimension verdict now says T1, T2). SWDD-011 is merged and states that S and Reset are the same on purpose. The notes add the toolbar layout (flex-wrap, divider, check at a narrow width), the accepted error wording, the mock change and the RCM-017 follow-up. The camera geometry is unchanged from round 1 and still correct. One small leftover remains: the Current State section of the implementation notes still says the three pin files "say 0.99.7", which is false since the design commit. It is easy to fix, but it is the same stale text raised in round 1 issue 4, so it is not resolved.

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
- [ ] CR-049 `implementation_notes` (Current State, "Pins" bullet): still says requirements.txt, the medharness-setup action and docs/medharness_integration.md "say 0.99.7". All three were moved to 0.99.8 in the design commit, and the Changes Required and Step 4 now say so. Change this bullet to "already 0.99.8" (or drop it) so the notes do not contradict themselves.
- [ ] (Optional, same stale text) CR-049 `impact_analysis` anchor for SOUP-002 reads "records MedHarness at 0.99.7 ...; the pin moves to 0.99.8". Past tense ("recorded 0.99.7 before this CR") would be accurate. This is not blocking on its own.

Checked and resolved from round 1: no-series rule (disabled, consistent everywhere; no "show only while a series is active" wording is left); SRS-046 T1 versus SYS-022 T2; SRS-046 S2 versus SYS-022 S2; SWDD-011 duplicate reset description (merged, with S equal to Reset stated on purpose); toolbar layout (flex-wrap, divider, narrow-width check, `/ux-design`); error wording accepted; scene mock gains `setViewDirection`; RCM-017 follow-up recorded. No dangling T3 reference remains (the "T3" in the anchor text is SYS-014 T3, which is correct). `verify dhf` passes (0 errors).
