# Design Review: CR-048 (round 2)

**Verdict:** Needs Revision

## Summary
Six of the seven round 1 issues are resolved: the test plan now adds `setPosition`, `setFocalPoint` and `setViewUp` spies and asserts values and order with `invocationCallOrder`; the assumption about zoom and pan is corrected; intermediate camera events are addressed; the first-render limit is recorded as out of scope; SWDD-011 names `DEFAULT_VIEW` with its values and the heading is renamed; the axes test asserts zero `addActor` calls at creation. One fix introduced a factual error: the plan adds an explicit `renderer.resetCameraClippingRange()` "so an empty scene still gets a valid clipping range", but in vtk.js 34.15.1 `resetCameraClippingRange` returns false at once when the bounds are uninitialised (`Cannot reset camera clipping range!`), exactly as `resetCamera` does. The extra call does nothing for an empty scene and does nothing useful for a scene with bounds either, since `resetCamera` already sets the clipping range. The rationale must be corrected (and the call dropped or justified), as it is repeated in SWDD-011 and in the Tests list.

## Repetition
| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| `SYS-014` | "Camera reset shall frame the scene and return a turned view to its default direction: looking down on the patient from above the head, posterior at the top of the screen." | adds: what reset restores; parent CRS-012 says nothing about reset |
| `SYS-014` | T2 (edited in place) | adds: the direction check; CRS-012 T1 covers only viewport presence and structure count |
| `SYS-014` | `verification_criteria` reset clause | adds: mirrors the new sentence, as the field already summarised each point; acceptable |

## Issues
- [ ] `CR-048` implementation_notes (Changes Required, Edge Cases "Reset before any structure exists", Tests) and `SWDD-011` ("resetCameraClippingRange() covers an empty scene"): the claim is false. With no bounds `renderer.resetCameraClippingRange()` returns false without touching the camera, same as `renderer.resetCamera()`. Remove the claim; either drop the extra call (the clipping range is set by `resetCamera` when bounds exist, and with an empty scene nothing is drawn), or keep it only if justified differently, and adjust the test (it would otherwise assert a call with no effect). State plainly that with an empty scene only the direction is restored.
- [ ] `CR-048` implementation_notes (Changes Required): the "DHF (done in the design)" bullet still refers to the SWDD-011 'Camera and axes' section; the heading is now "Default view and axes". Update the name.
