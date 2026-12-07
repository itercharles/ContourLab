# Design Review: CR-047

**Verdict:** Needs Revision

## Summary
Round 2, after commit ec9f864. All six round 1 issues are resolved in the items: SRS-045 T4 no longer repeats SYS-014 T4 and the notes split the two; the verification_criteria is rewritten; the projection rule is stated once (n, right, up = n x right, depth = d . n, depth 0 facing) in both the notes and SWDD-011, and T2 covers a raised camera; RCM-017 claims no unchecked positions and step 6 covers all four with the phantom; the oblique case is closed by SRS-001, which I confirmed refuses oblique and non-axial series; and SRS-045 T5 adds a GPU-free signed-spacing test. Three small points remain, all in the notes and in T5 wording: two sentences in the notes still say the opposite of the new oblique decision, the notes label the four direction matrices with the wrong patient positions for HFP and FFP, and SRS-045 T5 and its criteria put the all-positions guarantee in a test and criteria that the SRS content never states. No sentence or test point repeats its parent.

## Repetition
Parent of SRS-045 is SYS-014; parent of the SYS-014 addition is CRS-012. Unchanged rows from round 1 are kept; changed rows are marked (r2).

| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| `SYS-014` | New sentence: the 3D viewport shows which way R, L, A, P, S, I point and keeps showing it as rotated | adds: orientation display requirement; CRS-012 asks only for review in spatial context |
| `SYS-014` | T4: each letter shown where its direction points and follows the rotation | adds: observed behaviour at system level; CRS-012 T1 does not cover it |
| `SRS-045` | S1: one marker per direction placed where it projects from the viewport camera in LPS | adds: placement source (camera, LPS); SYS-014 gives the outcome, this gives the rule |
| `SRS-045` | S2: away-facing marker dimmed | adds: dimming rule |
| `SRS-045` | S3: end-on axis shows only the facing marker at the centre | adds: end-on rule |
| `SRS-045` | S4: no marker when no series is active or the camera cannot be read | adds: absence rule; SYS-014 is silent |
| `SRS-045` | T1: default camera places L right, P top, S centre facing, I dropped | adds: default-view expectation |
| `SRS-045` | T2 (r2): 90-degree turn and a raised camera with viewUp not perpendicular to the normal; far-side flagged | adds: projection maths and the elevation case; SYS-014 T4 checks the behaviour through the component, this checks the numbers |
| `SRS-045` | T3: camera along an axis, only the facing marker, at the centre | adds: end-on rule |
| `SRS-045` | T4 (r2): dims away-facing markers, draws nothing when unreadable or no series, releases subscription on unmount | adds: dimming, absence, unsubscribe; repeats: none (the "draws six letters from the camera" clause moved to SYS-014 T4 in the notes) |
| `SRS-045` | T5 (r2): for the four patient positions the signed spacing steps a voxel along patient left, posterior, superior as the cosines say | adds: all-positions guarantee for the drawn anatomy; repeats: none of SYS-014 or SYS-014 T4; extends SRS-029 T5 (HFP-style case) to four positions, a sibling not the parent, see issues |
| `SRS-045` | verification_criteria (r2) | adds: all-four-positions clause; no longer restates tests |

## Issues
- [ ] CR-047 `implementation_notes`: two sentences contradict the new oblique decision. Current State ends "Oblique volumes are approximated (existing warning), not in scope", and the last Edge Case says "Oblique volumes are approximated in the existing 3D geometry, so the letters name the patient axes, not a tilted gantry plane". Since the loader refuses oblique and non-axial series, delete both (or reduce to one reference to the SRS-001 bullet) so a developer does not read that oblique volumes may reach the markers.
- [ ] CR-047 `implementation_notes` (SRS-045 T5): the matrices are labelled with the wrong patient positions. The notes pair diag(1,1,1), diag(1,-1,-1), diag(-1,1,-1), diag(-1,-1,1) with HFS, HFP, FFS, FFP. For DICOM, HFP is a 180-degree turn about the vertical axis from HFS, i.e. diag(-1,-1,1), and FFP is diag(1,-1,-1) (FFS diag(-1,1,-1) is right). The set of four is correct, so the test would still pass, but the labels are what a reader and the T5 test names will carry. Fix the pairing, or build the four cases from ImageOrientationPatient with the position named, as SYS-002 T6 does for the 2D markers. Note that the existing comment and test in `threeDScene.ts`/`threeDScene.test.ts` call diag(1,-1,-1) "HFP-style", so decide whether to correct those labels or just avoid repeating them.
- [ ] `SRS-045`: T5 and the verification_criteria carry a guarantee ("the markers hold for all four patient positions") that the requirement content never states, and T5 tests getDirectionSignedSpacing, which is SRS-029 behaviour (SRS-029 T5 already covers the HFP-style case). Either add one sentence to SRS-045 content (the letters name patient directions and shall agree with the drawn anatomy for head-first and feet-first, supine and prone series), or move T5 under SRS-029 as an extended T5 and keep SRS-045 to the markers. The first keeps the RCM-017 reference "SRS-045 T1 to T5" intact.
