# Design Review: CR-047

**Verdict:** Approved

## Summary
Round 3, after commit 500f3d3. The three round 2 points are resolved. The two stale oblique sentences are gone from the notes, leaving only the Edge Case that cites the SRS-001 refusal, which agrees with RCM-017. The SRS-045 T5 matrices are now built from ImageOrientationPatient with the correct pairing (HFS diag(1,1,1), HFP diag(-1,-1,1), FFS diag(-1,1,-1), FFP diag(1,-1,-1); z sign from row x col), and the notes say to correct the "HFP-style" comment and test names in threeDScene.ts and threeDScene.test.ts. SRS-045 content now states the all-positions guarantee that its T5 and criteria carry. No sentence or test point repeats its parent, the items agree with each other (SYS-014, SRS-045, SWDD-011, RCM-017, RISK-005, notes), and the design is concrete enough to implement. RCM-017 correctly stays Planned until the real-DICOM check agrees.

## Repetition
Parent of SRS-045 is SYS-014; parent of the SYS-014 addition is CRS-012. Rows changed since round 2 are marked (r3).

| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| `SYS-014` | New sentence: the 3D viewport shows which way R, L, A, P, S, I point and keeps showing it as rotated | adds: orientation display requirement; CRS-012 asks only for review in spatial context |
| `SYS-014` | T4: each letter shown where its direction points and follows the rotation | adds: observed behaviour at system level; CRS-012 T1 does not cover it |
| `SRS-045` | S1: one marker per direction placed where it projects from the viewport camera in LPS | adds: placement source (camera, LPS); SYS-014 gives the outcome |
| `SRS-045` | S2: away-facing marker dimmed | adds: dimming rule |
| `SRS-045` | S3: end-on axis shows only the facing marker at the centre | adds: end-on rule |
| `SRS-045` | S4: no marker when no series is active or the camera cannot be read | adds: absence rule; SYS-014 is silent |
| `SRS-045` | S5 (r3): markers name patient directions so they hold for head-first or feet-first, supine or prone series | adds: all-positions guarantee, absent from SYS-014; repeats: none (S1 says LPS, not that it holds across positions) |
| `SRS-045` | T1: default camera places L right, P top, S centre facing, I dropped | adds: default-view expectation |
| `SRS-045` | T2: 90-degree turn and a raised camera with viewUp not perpendicular to the normal | adds: projection maths and the elevation case |
| `SRS-045` | T3: camera along an axis, only the facing marker, at the centre | adds: end-on rule |
| `SRS-045` | T4: dims away-facing markers, nothing drawn when unreadable or no series, subscription released | adds: dimming, absence, unsubscribe; no overlap with SYS-014 T4 |
| `SRS-045` | T5: four patient positions, signed spacing steps a voxel along the LPS directions | adds: the check that backs S5; SYS-014 has no such test point |
| `SRS-045` | verification_criteria | adds: summary of observations; no longer restates test points |

## Issues
No issues found.

Non-blocking observation for implementation: SRS-029 T5 already covers an "HFP-style" (actually FFP) volume with `getDirectionSignedSpacing`; when the test names are corrected, keep SRS-029 T5 passing under its existing `@testing:T5` tag and put the four-position cases under SRS-045 T5 only.
