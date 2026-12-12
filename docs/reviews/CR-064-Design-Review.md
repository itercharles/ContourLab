# Design Review: CR-064

**Verdict:** Needs Revision

## Summary
Round 2 of 3. The answer commit fa9f226 resolves four of the five round-1 blocking issues in full.
- **SYS-024 T3 and T5** are now measurable. T3 requires 0.5% in a gradient of at least 1% per mm, so a 1 mm misplacement fails. T5 sets the displayed precision at 0.01 Gy or 0.1%.
- **SYS-025 T1 and T2** have unambiguous tolerances: 1% of the structure's maximum dose for dose statistics and 1% of its volume for volumes. Both are measured against an independent computation over the same voxel centres.
- **Isodose levels** are anchored to the reference dose, or to the maximum when no reference is set, so a new reference moves the lines. SRS-060 S2 and T3, SWDD-022 State and the doseStore note now agree.
- **A dose that is not the plan dose** is covered. RISK-012 has the new cause. SRS-059 and SWDD-022 refuse ERROR grids. The dose panel shows the dose type and summation type and warns on a non-plan summation (SRS-059 T5). RCM-020 names the control.

The fifth issue, dose-grid orientation, is answered in the requirement text: SYS-024 T3 and RCM-021 now name a differently oriented grid with decreasing frame offsets. But the analytic dose that T3 and the fixtures rely on varies along one patient axis only. As written, the test cannot detect a reversed frame order or a column flip, so this issue is only partly resolved. That is the one remaining blocking issue.

Most round-1 advisories were taken up:
- the grid edge (no extrapolation) and single-frame refusal;
- the refusal list now matches the notes;
- the UC-007 wording;
- the revision counter, slice positions and the worker pattern;
- the generic `retrieveDicomWebInstance`;
- the SOUP-011 verification text;
- the SYSARCH-001 content;
- the SYS-012 decision;
- IEC 62083 in the regulatory follow-up;
- the grid-edge outline (SRS-060 T7).

`verify dhf` exits 0 (only the repo-wide MODULE `paths` warning). `verify impact --cr CR-064 --since-ref origin/main` exits 0.

## Repetition
This table covers only the sentences and test points added or rewritten in round 1's answer. Every other sentence and test point is unchanged from round 1 and was assessed there: all *adds*. None of the new ones repeats its parent.

| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| `UC-007` | Alt flow "another frame of reference than the image set: the system refuses … and says why" | adds: scenario of the refusal (wording now matches SYS-024) |
| `SYS-024` | T3 (0.5% in ≥1%/mm gradient; HFS, FFS, differently oriented grid, decreasing offsets) | adds vs CRS-016 T1: positional accuracy and orientation cases |
| `SYS-024` | T5 (cursor value to 0.01 Gy or 0.1%) | adds: readout precision |
| `SYS-025` | T1 (statistics within 1% of max dose, volumes within 1% of structure volume, vs independent voxel-centre computation) | adds vs CRS-016 T1: accuracy and reference |
| `SYS-025` | T2 (Vd within 1% of structure volume) | adds: Vd tolerance |
| `SRS-059` | S2 extension "named … with its unit, dose type and summation type" | adds vs SYS-024 S1/S3: dose type and summation type (the unit part restates SYS-024 S3, as noted in round 1) |
| `SRS-059` | S3 "A dose whose summation type is not the whole plan … shall carry a warning" | adds: SYS-024 says nothing about summation |
| `SRS-059` | S4 extension "that is an uncertainty (ERROR) grid" | adds: refusal beyond SYS-024's FoR refusal |
| `SRS-059` | T5 | adds: none in SYS-024 |
| `SRS-060` | S3 "Isodose levels are percentages of the reference dose, or of the maximum … so changing the reference dose moves them" | adds vs SYS-024 S3: how isodoses follow the reference (repeats S2 of the same item in part; see advisory) |
| `SRS-060` | S4 extension "the edge of the dose grid shall be outlined on the view" | adds |
| `SRS-060` | T3 (rewritten: lines move to the new reference, legend and readout relabel) | adds vs SYS-024 T4: line movement |
| `SRS-060` | T7 | adds |

## Issues

### Blocking
- [ ] `SYS-024` T3, `RCM-021`, implementation notes (phantom generator, doseSampling tests): **the analytic dose cannot detect a frame-order or column error.** T3 asks for "a gradient of at least 1% per mm" but does not say in which direction. The planned phantom dose is `2 Gy × (1 + x/100)` plus a uniform 3 Gy sphere, so it varies only along patient x. On an HFS axial set, frames run along z and columns along y. The dose is constant along both, except inside the sphere, and the sphere is uniform, so a reading at its centre does not move if z is mirrored. So a sampler that treats decreasing GridFrameOffsetVector as increasing, or that takes the column cosine from the image set, gives the right value and passes T3. That is exactly the error round 1 asked this test to catch, and the CR's `unchanged` reason for RISK-005 rests on it. The fix is small:
  - Say in T3 that the analytic dose has a gradient along each of the dose grid's row, column and frame axes.
  - Change the generator formula so it varies along all three patient axes, with distinct slopes so that no axis swap preserves the values. For example `2 Gy × (1 + x/100 + y/150 + z/200)`, sampled where the relative gradient is still at least 1% per mm on each axis.
  - In the notes, make the "flipped" fixture reverse the row and column direction cosines in ImageOrientationPatient, with the pixel order to match, not only the pixel order.
  - RCM-021's text then needs no change beyond "along each grid axis".

### Advisory
- `SRS-060` S2/S3: the new sentence repeats S2's "of the reference dose or of the maximum dose when none is set". Fold "so changing the reference dose moves them" into S2 and drop the duplicate clause.
- `SRS-061` T4 vs `SYS-025` T4 (carried from round 1): the notes still tag one DosePanel test for both, and SRS-061 T4 still ends "and then shows new values", which is SYS-025 T4. Keep SRS-061 T4 about the recomputing marker only.
- `SRS-059` S1: the list is scoped by study, but loading refuses a different frame of reference. A study with two CT series will list doses that then fail to load. The query already returns FrameOfReferenceUID, so consider marking or hiding non-matching doses in the list. Optional.
- `SWDD-022`: the notes refuse a *missing* FrameOfReferenceUID, but the SWDD refusal list says only "different from the active series'". Add "or missing" to the SWDD.
- `SWDD-022` / `SRS-061`: with no extrapolation past the outermost voxel centres, a BODY/External structure that reaches the grid edge will often read "incomplete" with a small outside share. This is correct and safe. Consider saying in the dose panel that the share is relative to the grid's voxel-centre extent, so users are not surprised.
- Round 1 suggested a prone (HFP) case for the orientation test. It is still only mentioned in Edge Cases. Covering it in the fixtures is optional once the gradient is fixed.
- SYS-024 T3's relative gradient: with `2 Gy × (1 + x/100)` the relative gradient drops below 1%/mm for x > 0, so the test positions must be chosen accordingly. This is resolved automatically if the blocking fix states where T3 samples.
