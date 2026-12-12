# Design Review: CR-064

**Verdict:** Needs Revision

## Summary
Round 1 of 3. CR-064 starts Phase B with read-only review of an externally calculated RT Dose: a list-and-load path in the repository panel, a colour wash, isodoses and a cursor readout on the three planar views, and a cumulative DVH with statistics per structure. A new hazard, RISK-012, has three controls. The scope fits the owner's decision and step 1 of the benchmark (docs/analysis/forward-planning-benchmark.md §6). RT Plan import, clinical goals and summation are rightly deferred. The UC → CRS → SYS → SRS chain is lean: one capability per SYS, and every new sentence and test point adds to its parent (table below). The SWDDs and implementation notes are concrete, ordered and match the code: `rasterizeContoursToMask`, `retrieveDicomWebInstance`, `installVolumeRefresh` and the unused `DoseGrid` in shared-types all exist as described. `verify dhf` exits 0 (one repo-wide MODULE `paths` warning). The design still needs four changes before approval. Two test points have no tolerance, and SYS-025 T1's tolerance can be read two ways. SRS-060 contradicts itself on how isodose levels behave when the reference dose changes. The risk file does not cover a dose that is not the plan dose (DoseType ERROR, or summation type BEAM or FRACTION). And the orientation control does not test a dose grid whose orientation differs from the image set's.

## Repetition
Each new CRS, SYS and SRS sentence and test point, checked against its parent. None is a pure repeat. Where a sentence partly restates its parent, the table names what it adds.

| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| `CRS-016` | S1 "see a dose distribution calculated by a TPS on the planning images, and the DVH and dose statistics of each structure, so that I can judge…" | adds vs UC-007: states as a user need what flow steps 2, 4 and 5 describe as a scenario (the usual UC→CRS relation) |
| `CRS-016` | T1 | adds: acceptance of the need (first test point at this tier) |
| `SYS-024` | S1 load from repository for the active image set; refuse a different frame of reference, saying why | adds: source (repository) and the FoR refusal |
| `SYS-024` | S2 axial, sagittal, coronal; colour wash with legend; isodose lines; at its patient-coordinate position | adds: which views, the presentation and registration; CRS says only "on the planning images" |
| `SYS-024` | S3 Gy or % of a user reference; unit always visible | adds: units and the reference |
| `SYS-024` | S4 dose at the cursor | adds |
| `SYS-024` | S5 shall not calculate or change dose | adds: read-only constraint (only implied by CRS "calculated elsewhere") |
| `SYS-024` | T1 loaded and shown on three views with legend and isodoses | adds vs CRS T1: views, legend, isodoses |
| `SYS-024` | T2 FoR refusal · T3 known value at known position, HFS/FFS · T4 units · T5 cursor | adds (none in CRS) |
| `SYS-025` | S1 cumulative DVH per selected structure, volume in % and cm3 | adds vs CRS "DVH of each structure": cumulative, user selection, volume units |
| `SYS-025` | S2 min, max, mean, D98, D95, D50, D2, Vd | adds: the statistics list |
| `SYS-025` | S3 partly outside → incomplete with share outside | adds |
| `SYS-025` | S4 follows contour changes | adds |
| `SYS-025` | T1 analytic match within tolerance · T2 Vd · T3 incomplete · T4 recompute after edit | adds (T2 overlaps T1 inside the item, since Vd is one of "every statistic": see advisory) |
| `SRS-059` | S1 list under the active image set the study's RT Doses with description, date, dose type, summation type, max dose | adds vs SYS-024 S1: placement, scope by study, listed fields |
| `SRS-059` | S2 loading replaces the loaded dose; named in the dose panel with its unit | adds: replacement and naming ("with its unit" partly restates SYS-024 S3) |
| `SRS-059` | S3 unreadable, non-Gy or no usable geometry → not shown, reason given | adds: refusals beyond SYS-024's FoR refusal |
| `SRS-059` | S4 unload or another image set removes it from every view | adds |
| `SRS-059` | T1–T4 | adds: each tests S1–S4; none in SYS-024 |
| `SRS-060` | S1 each view draws its plane, trilinear sampling, wash under contours, isodoses in fixed colours | adds vs SYS-024 S2: interpolation rule, layering, fixed colours (wash and isodoses themselves restate SYS-024 S2) |
| `SRS-060` | S2 panel settings and their defaults | adds: where the settings live, and their defaults |
| `SRS-060` | S3 legend gives each isodose colour with value and unit | adds: legend content beyond "with a legend" |
| `SRS-060` | S4 nothing drawn outside the grid; readout says outside | adds |
| `SRS-060` | S5 failure says the dose cannot be shown | adds |
| `SRS-060` | T1 scaling and interpolation · T2 isodose position · T3 reference change · T4 outside · T5 failure · T6 defaults | adds (none restates SYS-024 T1–T5) |
| `SRS-061` | S1 sampled at every image-voxel centre inside the structure, same mask as other geometric operations | adds vs SYS-025: sampling basis and mask consistency |
| `SRS-061` | S2 definitions of Dx and Vd | adds: SYS-025 names them without defining them |
| `SRS-061` | S3 statistics table in the dose panel, Gy or %, voxel volume in cm3 | adds: location and voxel volume (the statistics list itself is SYS-025 S2) |
| `SRS-061` | S4 outside voxels count as outside → incomplete, never zero dose | adds vs SYS-025 S3: "never zero dose" |
| `SRS-061` | S5 non-blocking; marked recomputing until ready | adds vs SYS-025 S4: non-blocking and the marker |
| `SRS-061` | T1 slab weighting and definitions · T2 no binning error · T3 outside not zero | adds vs SYS-025 T1/T3 |
| `SRS-061` | T4 marked recomputing then shows new values | adds vs SYS-025 T4: the marker ("then shows new values" restates SYS-025 T4; see advisory) |
| `SRS-062` | S1 fourth viewport offers 3D or DVH when a dose is loaded | adds |
| `SRS-062` | S2 one curve per selected structure in its colour; axes in the unit in use; volume % or cm3 as chosen | adds: colour, axes, toggle (the volume units restate SYS-025 S1) |
| `SRS-062` | S3 pointing shows name, dose, volume · S4 incomplete dashed and labelled | adds |
| `SRS-062` | T1–T4 | adds (none in SYS-025) |

## Issues

### Blocking
- [ ] `SYS-024` (T3, T5): **no tolerance.** "A known dose value at a known patient position is shown at that position" and "the dose under the cursor matches" give no dose tolerance, no position tolerance and no display precision, so a pass or fail cannot be decided. State them. For example: the value shown equals the analytic value within 0.5% (or the displayed rounding), and the patient position maps to the grid within 0.5 mm. Also say how many decimals the readout, legend and table show (and add this to SRS-060/061 if it belongs at that tier). These are the test points that catch orientation and registration errors, so they must be measurable.
- [ ] `SYS-025` (T1, T2): **ambiguous tolerance and reference.** "within 1% of the maximum dose or 1% of the volume" does not say which limit applies to which quantity, or whether "or" means "whichever is larger". It also does not say what "analytic" is measured against. A voxel-centre mask of a small sphere differs from the continuous sphere by more than 1% of volume, and D2/D98 at a steep edge are sensitive to partial volume. Rewrite T1 along these lines: dose statistics within 1% of the maximum dose; volume statistics and curve points within 1 percentage point of the structure volume; reference values computed over the same voxel set the mask produces (or give a minimum structure size and the gradient for which a continuous analytic reference holds); and the points where the curve is compared. Give T2 its own tolerance or merge it into T1 (Vd is already one of "every statistic").
- [ ] `SRS-060` (S2 vs T3), `SWDD-022`, implementation notes: **isodose levels contradict themselves.** S2 defines the levels as "95, 80, 50 and 30% of the reference dose", and doseStore stores `isodoseLevels` in percent. Then changing the reference dose moves the lines: the 95% line goes from 57 Gy to 66.5 Gy when the reference changes from 60 to 70 Gy. T3 says changing the reference "changes only the labels: lines … stay where they are". Decide whether levels are anchored in percent of the reference (lines move, labels stay) or in absolute dose (lines stay, labels change). Also decide what happens on the first switch from "% of max" to "% of reference". Then make S2, T3, SWDD-022's State paragraph and the doseStore note agree.
- [ ] `RISK-012`, `RCM-020`, `SRS-059`: **a dose that is not the plan dose is not covered.** The import refuses only on unit, FoR and geometry. DoseType ERROR (the grid holds an uncertainty, not a dose) would be drawn as Gy. A DoseSummationType of BEAM or FRACTION would be shown and judged as if it were the plan dose: a 2 Gy-per-fraction grid read against a 60 Gy intent hides gross under-dose or over-dose, and a percent-of-reference display makes it worse. Dose type and summation type appear only in the repository list, not with the loaded dose. Needed: add "a dose that is not the plan or total dose (error grid, single beam, single fraction) taken for the plan dose" to RISK-012's causes. Refuse DoseType ERROR in SRS-059 and SWDD-022. Show the dose type and summation type with the loaded dose in the dose panel and legend, and mark non-PLAN summations visibly. Add a test point, and name the control in RCM-020.
- [ ] `RCM-021`, `SYS-024` T3 / `SRS-060` T1, implementation-notes fixtures: **dose grid orientation is not tested independently of the image set.** The phantom doses copy the CT's ImageOrientationPatient, and the sampling tests are "HFS and FFS". A sampler that wrongly uses the image set's cosines, or one that assumes increasing frame offsets, would pass every planned test. The CR leaves RISK-005 unchanged on the grounds that "RCM-021 testing HFS and FFS" covers dose orientation. Add a test point with a dose grid whose row and column cosines differ from the image set's (for example flipped row and column, and a prone case; the notes already mention HFP), and with decreasing GridFrameOffsetVector, which the "non-monotonic" refusal still allows. Then list it in RCM-021.

### Advisory
- `SWDD-022`: define the edge of the dose grid. Either "outside" starts beyond the outermost voxel centres (no extrapolation) or half a voxel beyond them. The choice changes the outside share and the incomplete flag next to the edge. Test it at the boundary in SRS-060 T4. Also say how a single-frame (2D) RT Dose is handled: refuse it, or sample in-plane only.
- `SWDD-022`: the refusal list should match the implementation notes. Add "pixel data length mismatch", which only the notes have. Consider refusing a missing DoseGridScaling and a signed PixelRepresentation instead of defaulting them.
- `UC-007` vs `SYS-024`: the UC alternative flow refuses a dose that "belongs to another image set or frame of reference", but the SYS refuses on frame of reference only (`referencedSeriesUID` is optional). Align the wording. Optionally also check PatientID/StudyInstanceUID, which is cheap.
- `SRS-061` T4 vs `SYS-025` T4: the notes tag one test for both. Keep SRS-061 T4 about the recomputing marker only, so the two tiers verify different things.
- `SRS-060` S1 ("trilinear interpolation") and `SRS-061` S1 ("same voxel mask as the structure's other geometric operations") come close to design detail. Both are acceptable, because they define the value that T1 and RCM-008 check, but keep them from growing further.
- `SWDD-023` / notes: structureStore has no per-structure contour revision counter today. Say where it lives (for example doseStore, incremented from the subscription on `contours` identity change). Uneven slab weighting needs the slice positions (as `structureVolumeOn` uses them), not `Volume.spacing`, so post them to the worker. Post the volume geometry without `pixelData`.
- Implementation notes: `retrieveDicomWebInstance` takes a `DicomWebRtstructInstance`. Generalise its parameter type rather than reuse it as is. The client has no Web Worker yet, so name the Vite worker import pattern and how vitest exercises the wrapper.
- `SOUP-011`: `purpose` and `safety_class` now include RT Dose, but `verification_method` still lists only the RTSTRUCT tests. Add the rtdoseImport tests (SRS-059 T3, SRS-060 T1).
- `SYSARCH-001`: only the `design` list changed. The content (state stores, sub-components, data flows) still has no dose store, DoseReview module, DVH worker or RT Dose load flow. Add one data-flow line and the doseStore.
- Omission: `SYS-012` (persistent workspace context, CRS-009) is in neither `anchors` nor `unchanged`. Decide whether the loaded dose's identity belongs in the persistent context bar, and record the decision either way.
- Usability: where a view extends past the dose grid, nothing is drawn, which looks the same as zero dose. A faint outline of the grid boundary would help. Optional.
- Regulatory follow-up: the benchmark lists IEC 62083 (TPS safety, including dose display identification and units) among the standards to add. Name it in the follow-up documentation CR along with the intended-use alignment.
