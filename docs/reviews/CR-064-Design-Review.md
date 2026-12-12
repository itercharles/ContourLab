# Design Review: CR-064

**Verdict:** Approved

## Summary
This is round 3 of 3. Commit 67bb6be resolves the one blocking issue left from round 2: the analytic dose could not detect a frame-order or column error.
- **SYS-024 T3** now asks for a different gradient of at least 1% per mm along each of the dose grid's row, column and frame axes at the sampled positions. It also names a grid whose direction cosines are reversed and whose frame offsets decrease.
- **RCM-021** says the same.
- **The generator** in the implementation notes is now `2 Gy × (1 + x/30 + y/40 + z/50)`, with x, y and z in mm from the grid centre. The slopes differ, so swapping any two axes changes the values.
- **The flipped fixture** now reverses the ImageOrientationPatient cosines, with the pixel order to match, and its frame offsets decrease.

I checked that the formula meets T3:
- At the grid centre the relative gradients are 3.3, 2.5 and 2.0% per mm.
- At the far corner of the ±10 mm sampling box the dose is about 3.57 Gy, and the smallest gradient (z) is still about 1.1% per mm.
- The dose is linear, so trilinear interpolation reproduces it exactly. Any error the test sees comes from misplacement, not from interpolation.
- A sampler that reverses the frame order, or takes the column cosine from the image set, mirrors points about the grid centre or swaps axes. Either change moves the value by far more than 0.5% at points away from the centre, so T3 now catches the error round 1 asked about. The `unchanged` reason for RISK-005 now holds.

Two round-2 advisories were also taken up:
- SRS-060 now says once that isodose levels follow the reference dose.
- SWDD-022 now refuses a missing FrameOfReferenceUID as well as a different one.

The gates pass:
- `verify dhf` exits 0. Its only warning is the repo-wide one about MODULE `paths`.
- `verify impact --cr CR-064 --since-ref origin/main` exits 0.

The CR is in `develop`. Uncommitted code in the working tree (`packages/shared-types`, `apps/client/src/core/dose/`) is outside this review.

## Repetition
This table covers only the sentences and test points that round 2's answer changed. Rounds 1 and 2 assessed everything else, and all of it *adds*. None of the changed sentences or test points repeats its parent.

| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| `SYS-024` | T3 (rewritten: a different gradient of at least 1%/mm along each of the grid's row, column and frame axes; HFS, FFS, reversed direction cosines, decreasing offsets) | adds vs CRS-016 T1: positional accuracy on every grid axis and the orientation cases. CRS-016 has no accuracy or orientation test point |
| `RCM-021` | Content clause "a different gradient of at least 1% per mm along each grid axis … direction cosines are reversed and whose frame offsets decrease" | adds: names the verification behind SYS-024 T3. RCM-021 has no parent requirement text to repeat |
| `SRS-060` | S3 "Isodose levels are percentages of the reference dose, or of the maximum dose when none is set, so changing the reference dose moves them" (now said once; the duplicate clause in S2 is gone) | adds vs SYS-024 S3: SYS-024 says isodoses are shown and dose may be relative. It does not say that the levels follow the reference |
| `SWDD-022` | Refusal list "a missing FrameOfReferenceUID or one different from the active series'" | design item; no repetition check applies. It now matches the implementation notes |

## Issues

### Blocking
No issues found.

### Advisory
These do not block approval. Take them up during implementation or in a later CR.
- [ ] Implementation notes (phantom generator, T3 sample points): a reversed frame order or a column flip mirrors points about the grid centre. The analytic dose is measured from that same centre, so a sample point that lies on the centre along an axis cannot detect a flip of that axis. Choose T3 points that are off the centre on all three axes, for example by at least 3 mm, while staying within the ±10 mm box.
- [ ] Implementation notes (phantom generator): the uniform 3 Gy sphere has no gradient. Make sure it lies outside the region where T3 samples, or say whether it is added to the linear dose or replaces it. Inside the sphere, T3's 1% per mm condition does not hold.
- [ ] Implementation notes, "Implementation Steps" step 2 and "Tests", doseSampling.test.ts: both still say "a 1%/mm gradient" and "a dose grid oriented differently" without "along each axis" and "reversed direction cosines". Align them with the generator text and SYS-024 T3 so that the unit test, not only the e2e fixture, uses the three-axis dose.
- [ ] `SRS-061` T4 vs `SYS-025` T4 (carried from rounds 1 and 2): SRS-061 T4 still ends "and then shows new values", which is SYS-025 T4, and the notes tag one DosePanel test for both. Keep SRS-061 T4 about the recomputing marker only.
- [ ] `SRS-059` S1 (optional, carried from round 2): the list is scoped by study, but a dose with a different frame of reference is refused at load time. Consider marking those doses in the list.
- [ ] Dose panel (optional, carried from round 2): a structure that reaches the grid edge, such as BODY or External, will often read "incomplete" because nothing is extrapolated past the outermost voxel centres. Consider stating that the outside share is measured against the grid's voxel-centre extent.
- [ ] HFP fixture (optional, carried from round 2): a prone case is still listed only under Edge Cases.
