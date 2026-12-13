# Design Review: CR-067

**Verdict:** Approved

# Round 2 (2026-12-13)

## Summary
The author revised SYS-028, SRS-066, SWDD-026, RCM-025 and the CR's `implementation_notes` after
round 1. Both round 1 issues are resolved: a beam whose first control point states a non-zero
table-top eccentric, pitch or roll angle is now refused with a reason (SYS-028 content and T3,
SWDD-026, RCM-025, implementation notes), and SRS-066 no longer repeats SYS-028's restriction to
treatment beams. Four of the six round 1 advisories were also taken up: arcs whose couch angle changes
are refused, missing gantry and couch angles are named refusals in SYS-028 and SWDD-026, the clip point
is `+ 100 d'` in both documents, and an axis is now solid only when it lies in the view plane (within
half a slice and 0.5 degrees), so a non-coplanar beam is dashed even on its isocenter slice. The item
set is still lean (one SYS, SRS, SWDD and RCM created; UC-007, MODULE-011, SYSARCH-001 and RISK-005 gain
one sentence each), `verify dhf` and `verify impact --since-ref origin/main` both exit 0, and the
IEC 61217 chain was rechecked independently (below) and is correct. Nothing sentence-level repeats a
parent. The advisories below are small and can be handled during implementation or at the next touch.

## Round 1 issues and advisories: resolution
| Round 1 item | Status in round 2 |
|---|---|
| Issue: table-top eccentric, pitch, roll ignored | Resolved: refused with reason in SYS-028 (content, T3), SWDD-026, RCM-025, notes (`tableTopRotated`, \|value\| > 1e-6) |
| Issue: SRS-066 setup-beam sentence repeats SYS-028 | Resolved: sentence removed; T2 kept |
| Advisory: dynamic-couch arc stop axis | Resolved: arcs with a changing PatientSupportAngle are refused (`couchMoves`) |
| Advisory: arc without stop angle; missing gantry/couch reasons | Resolved: in SWDD-026 and SYS-028 |
| Advisory: clip point 100 vs 1000 | Resolved: `100 d'` in both |
| Advisory: oblique beam solid on isocenter slice | Resolved: inPlane also requires \|d.n\| <= sin 0.5 deg; SRS-066 T1 and RCM-025 updated |
| Advisory: hard-coded oracle for SYS-028 T1 | Resolved in the notes (full 16-case table, "not derived from the code's mapping") |
| Advisory: SWDD-025 field list stale | Open (see advisory 1) |

## Independent recheck of the SWDD-026 beam geometry
Conventions: IEC 61217 fixed system (Xf to the right of an observer at the couch foot facing the gantry,
Yf toward the gantry, Zf up); IEC rotations are positive clockwise looking from the origin along the
positive axis, i.e. right-handed. Gantry is a rotation about +Yf, so the source vector is
Ry(g)(0,0,1) = (sin g, 0, cos g): g = 90 puts the source at +Xf. Patient support rotation is about +Zf
(counter-clockwise seen from above); the support frame is Rz(c) of the fixed frame, so a fixed vector in
support coordinates is Rz(c)^T f = Rz(-c) f. DICOM LPS: +x patient left, +y posterior, +z head.

Patient-position mapping, derived from scratch: HFS (left = observer's right = +X, posterior = -Z,
head = +Y) gives (Xs, -Zs, Ys); HFP mirrors left/right and anterior/posterior: (-Xs, Zs, Ys); FFS puts the
head at -Y and mirrors left/right: (-Xs, -Zs, -Ys); FFP: (Xs, Zs, -Ys). All four match SWDD-026.

The chain was evaluated numerically (dominant axis and sign of the toward-source vector):

| Case | Entry side computed | Stated in SWDD-026 / SYS-028 / notes | Right? |
|---|---|---|---|
| HFS G0/90/180/270, C0 | A / L / P / R | A / L / P / R | Yes |
| HFP G0/90/180/270, C0 | P / R / A / L | P / R / A / L | Yes |
| FFS G0/90/180/270, C0 | A / R / P / L | A / R / P / L | Yes |
| FFP G0/90/180/270, C0 | P / L / A / R | P / L / A / R | Yes |
| HFS G90, C90 | inferior | inferior (SYS-028 T2) | Yes |
| HFS G90, C270 | superior | superior (SYS-028 T2) | Yes |
| FFS G90, C90 | superior | (not stated; physically the head end swings to +Xf) | Consistent |
| HFS G90, C45 | (0.707, 0, -0.707); \|d.n\| on axial = 0.707 > sin 0.5 deg | dashed on its isocenter slice (SRS-066 T1) | Yes |

Projection: i' = iso - ((iso - fp).n) n and d' = d - (d.n) n are the orthogonal projections onto the view
plane; the perpendicular case (|d'| < 1e-3) intersects the axis with the plane at
t = ((fp - iso).n)/(d.n), which is well defined because |d.n| is then close to 1. The label at the end
toward i' + d' marks the entry side, because d points from the isocenter toward the source. The
isocenter is in the plan's patient coordinate system, which SWDD-025 already ties to the dose's (and so
the image set's) frame of reference. Conclusion: the geometry is correct.

## Repetition
| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| `SYS-028` | When the plan is shown, draw each treatment beam on the three views: isocenter and central axis, placed from gantry, couch, isocenter and patient position, labelled on the entry side | adds: drawing on the views, placement inputs, entry label; CRS-016 only asks to "see ... the beams of the plan" |
| `SYS-028` | An arc shall be drawn with its start and stop axes | adds: arc representation |
| `SYS-028` | A beam with missing isocenter, gantry, couch or position, an unsupported or mismatched position, a rotated table top, or a moving-couch arc is not drawn, with the reason | adds: refusal conditions (CRS-016 has none) |
| `SYS-028` | The user shall be able to hide and show the beams | adds: visibility control |
| `SYS-028` | T1 | adds: entry side per position and gantry (CRS-016 T3 covers the panel only) |
| `SYS-028` | T2 | adds: couch rotation |
| `SYS-028` | T3 | adds: refusals, now including table top and moving couch |
| `SYS-028` | T4 | adds: arcs |
| `SYS-028` | T5 | adds: hide/show |
| `SYS-028` | T6 | adds: end-to-end side check against the orientation marker |
| `SRS-066` | Each view draws the axis as its projection, solid only when it lies in the plane (half slice, 0.5 degrees), dashed otherwise, with an isocenter marker | adds: projection, solid/dashed rule, isocenter marker |
| `SRS-066` | An axis perpendicular to the plane is drawn as a point where it crosses the plane | adds: degenerate projection |
| `SRS-066` | Beams stay registered on pan, zoom, scroll and are removed with the plan | adds: registration and lifecycle |
| `SRS-066` | The plan section holds the hide/show control, shown by default, and gives the reason for each beam not drawn | adds: location and default; SYS-028 says only that the reason is shown and beams can be hidden |
| `SRS-066` | T1 | adds: solid / dashed (including non-coplanar on its isocenter slice) / point |
| `SRS-066` | T2 | adds: no SYS-028 test point covers a setup beam (see advisory 3) |
| `SRS-066` | T3 | adds: registration after pan, zoom, slice |
| `SRS-066` | T4 | adds: removal with the dose (SYS-028 T5 is user hide/show) |
| `SRS-066` | T5 | adds: reason placed in the plan section |

Updated items (UC-007 step 2, MODULE-011, SYSARCH-001, RISK-005 cause) each gain one sentence; none is a
CRS, SYS or SRS, and none restates a neighbour.

## Omission, overlap, conflict, reasons
- Omission: none. The neighbourhood (SYS-024 to SYS-027, SWDD-022 to SWDD-025, RCM-011, RCM-017, RCM-024,
  RISK-012, SRS-034, SRS-065) is all in `anchors` or `unchanged`. Placing BeamLayer under MODULE-011 matches
  SWDD-022, whose DoseLayer is also assigned to MODULE-011 only.
- Overlap: none. SYS-027 is the panel summary; SYS-028 as a separate requirement keeps SYS-027 from
  becoming a feature list.
- Conflict: none found. SYS-028 and SYS-027 agree on which beams exist; RCM-025's claims now match SRS-066.
- Reasons: all hold, with one wording slip (advisory 1). Dimension verdicts hold; `soup`, `regulatory`
  and `security` as `not_required` are right (pure client geometry, read-only, no new network surface).

## Issues
No issues found.

## Advisories (do not block approval)
1. `CR-067` impact_analysis / `SWDD-025`: the `unchanged` reason for SWDD-025 says "the two added beam fields";
   RtPlanBeam now gains four (isocenter, patientPosition, tableTopRotated, couchMoves). Correct the count,
   and at the next touch give SWDD-025 a one-line pointer to SWDD-026 so its RtPlanBeam list is not read as complete.
2. `CR-067` impact_analysis assumptions: "dashed on slices that do not contain the isocenter" is now stale;
   the design also dashes a non-coplanar axis on its isocenter slice. Align the assumption with SRS-066.
3. `SRS-066` T2 (a setup beam is not drawn) verifies SYS-028's "treatment beams", but no SRS-066 sentence
   states it. It would sit more naturally as a SYS-028 test point; acceptable as it stands.
4. `UC-007`: the alternative flows list every other refusal (frame of reference, plan not shown, partial
   dose, incomplete statistics, unevaluable goal) but not "a beam cannot be placed: the system does not draw
   it and says why". Consider adding it for consistency.
5. `SWDD-026`: "halfSliceMm is half the active volume's spacing on the axis of the normal's largest component"
   assumes the volume's index axes line up with LPS x, y, z, which holds for axial acquisitions only. State
   that the spacing is taken along the volume direction (from its direction matrix) closest to the view
   normal, so a sagittally or coronally acquired series uses the right spacing for the solid/dashed test.
6. `SWDD-026`: `tableTopRotated` reads the first control point only; an arc whose table-top pitch or roll
   changes on a later control point would not be refused. Rare in practice; if wanted, extend the
   `couchMoves` check to the three table-top angles.

---

# Round 1 (kept for the record)

**Verdict (round 1):** Needs Revision

### Summary
CR-067 draws the isocenter and central axis of each treatment beam of the reviewed plan on the
axial, sagittal and coronal views. The item set is lean and well scoped: one SYS, one SRS, one
SWDD and one RCM are created; UC-007, MODULE-011, SYSARCH-001 and RISK-005 gain one sentence each,
and every unchanged neighbour is assessed with a reason that holds. The IEC 61217 chain in SWDD-026
was checked independently (below) and is correct for HFS, HFP, FFS and FFP at couch 0 and for couch
rotation. Two things stop approval: the geometry silently ignores the table-top eccentric, pitch and
roll angles, which contradicts the CR's own "never guess" rule and the RCM-025 claim that a beam is
not drawn when its position cannot be trusted; and one SRS-066 sentence repeats its parent.

### Independent check of the SWDD-026 beam geometry
Conventions used: IEC 61217 fixed system (Xf to the right of an observer at the couch foot facing the
gantry, Yf toward the gantry, Zf up); gantry rotation positive clockwise seen from the isocenter
looking at the gantry, so the source moves from +Zf (g = 0) to +Xf (g = 90); patient support rotation
positive counter-clockwise seen from above; DICOM LPS (+x patient left, +y posterior, +z head).

- **Source direction** f = (sin g, 0, cos g): g = 0 gives +Zf (source above), g = 90 gives +Xf. Correct.
- **Couch** s = Rz(-c) f: the support frame is rotated by +c about Z, so a fixed-frame vector in support
  coordinates is Rz(c)^T f = Rz(-c) f. Correct.
- **Patient-position mapping** (supine, head to gantry: patient left = observer's right = +X,
  posterior = down, head = +Y): HFS (Xs, -Zs, Ys). Prone flips left/right and anterior/posterior:
  HFP (-Xs, Zs, Ys). Feet to gantry flips head/foot and left/right: FFS (-Xs, -Zs, -Ys); FFP (Xs, Zs, -Ys).
  All four match SWDD-026.

Worked cases:

| Case | f | s | LPS direction toward source | Entry side | Stated / expected | Right? |
|---|---|---|---|---|---|---|
| HFS, G90, C0 | (1,0,0) | (1,0,0) | (+1, 0, 0) | patient left | left (SWDD-026, SYS-028 T1) | Yes |
| FFS, G90, C0 | (1,0,0) | (1,0,0) | (-1, 0, 0) | patient right | right (IEC; FFS mirrors L/R) | Yes |
| HFP, G90, C0 | (1,0,0) | (1,0,0) | (-1, 0, 0) | patient right | right (IEC; prone mirrors L/R) | Yes |
| HFS, G90, C90 | (1,0,0) | (0,-1,0) | (0, 0, -1) | inferior | inferior (SYS-028 T2) | Yes |
| HFS, G90, C270 | (1,0,0) | (0,1,0) | (0, 0, +1) | superior | superior (SYS-028 T2) | Yes |
| HFS, G0/G180/G270, C0 | | | (0,-1,0)/(0,+1,0)/(-1,0,0) | ant / post / right | as SWDD-026 | Yes |

Physical cross-check for couch 90: rotating the couch 90 degrees counter-clockwise from above swings the
head end from +Yf to -Xf, so the feet lie toward +Xf, where the G90 source is: inferior entry. The full
table the T1 test should hard-code (independently of the formula) is: HFS G0/90/180/270 = A/L/P/R;
HFP = P/R/A/L; FFS = A/R/P/L; FFP = P/L/A/R.

Conclusion: every result stated in SWDD-026 and SYS-028 is right for the angles the design reads.

### Repetition
| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| `SYS-028` | When the plan ... is shown, draw each treatment beam on the three views: isocenter and central axis, placed from gantry, couch, isocenter and patient position, labelled on the entry side | adds: drawing on the views, placement inputs and entry label; CRS-016 only asks to "see ... the beams of the plan" |
| `SYS-028` | An arc shall be drawn with its start and stop axes | adds: arc representation |
| `SYS-028` | A beam whose isocenter or patient position is missing, not HF/FF supine/prone, or differs from the image set's shall not be drawn, with the reason | adds: refusal conditions |
| `SYS-028` | The user shall be able to hide and show the beams | adds: visibility control |
| `SYS-028` | T1 | adds: entry side per position and gantry (CRS-016 T3 covers the panel only) |
| `SYS-028` | T2 | adds: couch rotation |
| `SYS-028` | T3 | adds: refusals |
| `SYS-028` | T4 | adds: arcs |
| `SYS-028` | T5 | adds: hide/show |
| `SYS-028` | T6 | adds: end-to-end side check against the orientation marker |
| `SRS-066` | Each view draws the axis as its projection, solid when the plane contains the isocenter (within half the slice spacing), dashed otherwise, with an isocenter marker | adds: projection, solid/dashed rule, isocenter marker |
| `SRS-066` | An axis perpendicular to the plane is drawn as a point | adds: degenerate projection |
| `SRS-066` | Setup and other non-treatment beams shall not be drawn | repeats: SYS-028 "draw each of its treatment beams" already limits drawing to treatment beams |
| `SRS-066` | Beams stay registered on pan, zoom, scroll and are removed with the plan | adds: registration and lifecycle |
| `SRS-066` | The plan section holds the hide/show control, shown by default, and gives each refused beam's reason | adds: location and default; SYS-028 only says the reason is shown and beams can be hidden |
| `SRS-066` | T1 | adds: solid/dashed/point drawing |
| `SRS-066` | T2 | adds: no SYS-028 test point covers a setup beam (verifies SYS-028's "treatment beams") |
| `SRS-066` | T3 | adds: registration after pan, zoom, slice |
| `SRS-066` | T4 | adds: removal with the dose (SYS-028 T5 is user hide/show) |
| `SRS-066` | T5 | adds: reason placed in the plan section (SYS-028 T3 only requires the reason) |

### Issues
- [ ] `SWDD-026` / `SYS-028` / `RCM-025`: the direction uses only GantryAngle and PatientSupportAngle. TableTopEccentricAngle (300A,0125) rotates the patient about a vertical axis too (it adds to the couch rotation), and TableTopPitchAngle (300A,0140) and TableTopRollAngle (300A,0144) tilt the patient; a plan carrying non-zero values would be drawn from the wrong direction with no warning. Either compose them into the chain, or (simpler, and in line with "never guess") refuse a beam whose first control point states a non-zero eccentric, pitch or roll angle with a reason, add that case to SYS-028 T3 and the RCM-025 refusal list, and add a unit test.
- [ ] `SRS-066`: "Setup and other non-treatment beams shall not be drawn" repeats SYS-028's "each of its treatment beams". Drop the sentence (keep T2, which verifies SYS-028's scope), or move the explicit exclusion into SYS-028.

### Advisories (do not block approval on their own)
- `SWDD-026`: for an arc the stop axis uses the first control point's couch angle; a dynamic-couch arc (couch angle changing between control points) would draw its stop axis wrongly. Read the couch angle for the stop axis from the same last control point, or refuse arcs whose couch angle changes.
- `SWDD-026` / CR `implementation_notes`: the arc-without-stop-angle case (start axis only) and the missing gantry/couch refusal reasons are in the notes but not in SWDD-026's arc sentence, and SYS-028's refusal list names neither missing gantry nor couch angle. Align SWDD-026 with the notes and consider "or whose beam geometry is incomplete" in SYS-028.
- CR `implementation_notes` vs `SWDD-026`: the second clip point is `through + 100·direction` in the notes and `i' + 1000 d'` in the SWDD; pick one (the value is immaterial since the line is clipped, but the two documents should agree).
- `SRS-066` / `RCM-025`: an oblique non-coplanar beam (for example couch 45) is drawn solid on the slice through its isocenter although only the isocenter lies in that plane; the dashed style only distinguishes slices away from the isocenter. Acceptable for review, but RCM-025's "a projection is not read as the beam itself" is only partly true; consider saying so, or dashing out-of-plane axes whose angle to the plane exceeds a small tolerance.
- `SYS-028` T1: the test should hard-code the expected entry side for all sixteen position/gantry combinations (table above) rather than derive them from the same mapping the code uses, so the oracle is independent of the implementation. The CR's test plan implies this; make it explicit in the test.
- `SWDD-025` is left unchanged while its RtPlanBeam field list becomes incomplete (the two new fields are recorded in SWDD-026). The `unchanged` reason holds, but a reader of SWDD-025 alone sees a stale model; a one-line pointer to SWDD-026 would help at the next touch.
