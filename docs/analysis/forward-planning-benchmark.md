# Forward planning: benchmark against RayStation and United Imaging uTPS

Status: analysis for a product decision, 2026-12-12. Not a DHF item. Nothing here is approved.

## 1. What "forward planning" covers

Forward planning means the planner sets the beams and adjusts them by hand (geometry, apertures, wedges,
weights, field-in-field segments), the system calculates dose, and the planner judges the result and
iterates. It is distinct from inverse planning (IMRT/VMAT optimization from dose objectives). A modern TPS
also offers optimization of forward-plan parameters, which blurs the line.

## 2. What the reference products offer

Sources are vendor pages (marketing claims, not verified) and published manuals or studies. See §8.

### RayStation (RaySearch)

| Area | Advertised capability |
|---|---|
| Techniques | 3D-CRT, conformal arc and static arc; mixed electron and photon plans in one treatment plan |
| Virtual simulation | Dedicated workspace; isocenter placement on a DRR pair; one-click orthogonal beam pair; export to patient marking (laser) systems |
| Apertures | MLC and blocks, shielding blocks, circular cones; drawing and editing apertures in the beam's eye view (BEV); automatic apertures from target and OAR contours ("treat-and-protect") |
| Modifiers | Wedges (wedge angle and wedge fraction are optimizable) |
| Field-in-field | Merging of beams into field-in-field segments |
| Weights | Beam weighting; prescription and normalization (manual details not on the pages read) |
| Optimization of forward parameters | Direct optimization of leaf positions, beam weights, wedge angles and fractions, and collimator, gantry and couch angles; automatic collimator angle for conformal arcs |
| Electrons | Applicators shown in a 3D view for collision checks; automatic or manual cutouts |
| Dose engines | Photons: collapsed cone (clinical), Monte Carlo (recommended for large lateral inhomogeneities), and an SVD engine for real-time use; electrons: Monte Carlo. Each photon engine needs its own beam model |
| Commissioning | Beam commissioning workspace with auto-modelling |
| Coordinates | IEC 61217 throughout (BEV, wedge and collimator systems) |
| Also in the product (not read in detail here) | Clinical goals, plan comparison, scripting, automated planning, DICOM conformance |

### United Imaging uTPS / uTPS OmniplanTx (联影)

| Area | Advertised capability |
|---|---|
| Techniques | SBRT, uARC (VMAT), dynamic and static IMRT, 3D-CRT; coplanar and non-coplanar |
| Dose engine | GPU (dual-GPU) Monte Carlo, marketed as "gold standard". A published comparison used uTPS 1.0 with collapsed cone convolution, so the engine depends on the version |
| Optimization | Biological EUD, DVH and helper-ring constraints; multiple isocentres; background dose |
| Automation | Autoplan from 3D dose prediction with beam-orientation optimization; one-click auto-contouring and beam placement; about 100 OAR models |
| Evaluation | Multi-plan comparison; plan summation and subtraction; deformed-dose summation for adaptive plans |
| Workflow | Online adaptive RT; CT-linac integration; cloud collaboration; EPID QA plan generation; overdose warnings in R&V |
| Not stated on the pages read | Forward tools (MLC conform, wedges, field-in-field), DRR, electrons |

## 3. Minimum feature set for "not inferior" in forward planning

Combining both products, the regulatory standard for TPS safety (IEC 62083) and the usual commissioning
guidance (AAPM TG-53, MPPG 5, IAEA TRS-430):

1. **Machine model**: linac geometry and limits, MLC leaf widths and travel, jaws, wedges (physical,
   virtual or enhanced dynamic), electron applicators, energies, and IEC 61217 coordinates.
2. **Virtual simulation**: isocenter (by structure, by point, by DRR), beams with gantry, collimator and couch
   angles, beam templates, BEV, DRR, room's-eye view with collision check, marking-system export.
3. **Apertures**: MLC conform to a structure with margins, block and avoid structures, manual leaf editing in
   BEV, blocks and cutouts.
4. **Field-in-field and weights**: segments per beam, beam and segment weights, prescription and
   normalization (to a point, isodose or volume), MU calculation.
5. **Dose engine (photons)**: a convolution-superposition engine (collapsed cone) with heterogeneity
   correction, commissioned against measured data. Monte Carlo as a second engine to match RayStation and UIH.
6. **Electrons**: applicators, cutouts, bolus, an electron Monte Carlo engine.
7. **Evaluation**: dose overlay and isodoses, DVH, dose statistics, clinical goals, plan comparison and
   summation, hot and cold spots.
8. **Safety and output**: independent MU or dose second check, plan approval states, DICOM RT Plan and RT Dose
   export to the record-and-verify system, and the IEC 62083 requirements on displays, units and checks.
9. **Productivity, to match**: optimization of forward parameters (weights, wedges, segments), templates,
   scripting, auto apertures.

## 4. Where ContourLab is today

- **Intended use:** contouring only. The development plan says ContourLab "does not calculate dose from a plan and does
  not send plans to treatment equipment". Planning is Phase C, after the review phase (Phase B: dose display,
  DVH, plan comparison), and both are future scope.
- **Code:** `packages/shared-types` sketches `TreatmentPlan`, `Beam`, `DoseGrid` and `DoseStatistics`, but
  nothing uses them. There is no dose engine, no machine model, no DRR, no RT Plan or RT Dose handling, and the
  API has no planning services.
- **What carries over:** DICOM loading and MPR views, structures and contours, voxel masks (the basis for DVH
  and apertures), the DHF and CI machinery.

## 5. Hazards and regulatory consequences

- **Classification:** dose calculation and plan export to a linac make ContourLab a TPS in the regulatory
  sense. Wrong dose or wrong MU can directly over-dose or under-dose a patient. The software stays Class C,
  but the risk file grows a lot: dose-engine accuracy, machine-data errors, MU errors, wrong export,
  coordinate or orientation errors, units, and plan-state confusion.
- **Commissioning:** a dose engine is accepted only against measured beam data for each linac (PDDs,
  profiles, output factors, wedge factors) and end-to-end tests. This is the long pole, and it needs a
  physicist and measured data for a real machine.
- **Standards to add:** IEC 62083 (TPS safety), IEC 61217 (coordinates), DICOM RT Plan and RT Dose
  conformance, and AAPM or IAEA commissioning guidance in the verification plan.

## 6. Proposed path (each step is one or more CRs)

| Step | Scope | Why this order |
|---|---|---|
| 0. Decisions | Intended-use change. ADR on the dose engine: build, integrate an open-source engine, or integrate a commercial one. Where it runs (separate compute service, GPU). Which linac and beam data | Everything below depends on these |
| 1. Phase B, review | Import RT Plan and RT Dose; dose overlay and isodoses; DVH; dose statistics; clinical goals; plan comparison and summation | Planning is useless without evaluation, and this step carries the least risk |
| 2. Virtual simulation and geometry | Machine model; isocenter; beams; BEV; DRR; MLC conform with margins; blocks; collision view | No dose yet, so the hazards stay geometric |
| 3. Photon dose and forward planning | Collapsed cone engine and its commissioning; prescription, normalization and MU; wedges; field-in-field; independent MU check; RT Plan export; approval states | The core of forward planning, and the highest risk |
| 4. Parity extras | Electrons with Monte Carlo; photon Monte Carlo; conformal arcs; optimization of forward parameters; templates and scripting; auto apertures | Brings it level with RayStation and UIH |

Inverse planning (IMRT, VMAT, auto-planning) is outside forward planning and would come after step 4.

## 7. Open questions for the owner

1. Do you accept changing the intended use from contouring to treatment planning, with the regulatory
   consequences in §5?
2. Should Phase B (review) come first, as the development plan says, or go straight to planning?
3. Dose engine: build our own, or integrate one? Which machine (vendor, model, energies, MLC) and whose
   measured beam data?
4. Are electrons in the first release, or later?

## 8. Sources

- RaySearch, 3D-CRT planning in RayStation: https://www.raysearchlabs.com/3d-crt-treatment-planning-raystation/
- RaySearch, electron planning: https://www.raysearchlabs.com/products/raystation/electron-beam-therapy-treatment-planning-raystation/
- RaySearch, virtual simulation: https://www.raysearchlabs.com/products/raystation/virtual-simulation-raystation/
- RaySearch, dose computation: https://www.raysearchlabs.com/products/raystation/fast-and-accurate-dose-computations/
- RayStation v2025 SP1 Instructions for Use: https://www.raysearchlabs.com/contentassets/e923efc8460043f8b001e0885ccc908d/rsl-d-rs-v2025-ifu-en-2.2-2025-09-15-raystation-v2025-sp1-instructions-for-use.pdf
- RT Medical Systems, RayStation collapsed cone and Monte Carlo: https://rtmedical.com.br/en/raystation-photons-collapsed-cone-monte-carlo/
- United Imaging, uRT cloud and uTPS (ZH): https://global.united-imaging.com/zh-cn/product-service/products/rt/urt-fangliaoyun
- United Imaging, Intelligent RT Cloud Ecosystem and uTPS OmniplanTx (EN): https://global.united-imaging.com/en/product-service/products/rt/urt-fangliaoyun
- uRT-TPS vs Monaco comparison (uTPS 1.0 used collapsed cone convolution): https://www.medsci.cn/article/show_article.do?id=6d2d8146936d
- Forward field-in-field technique for tangential breast beams: https://www.ncbi.nlm.nih.gov/pmc/articles/PMC2772025/
