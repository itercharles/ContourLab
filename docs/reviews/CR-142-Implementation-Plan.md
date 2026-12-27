# CR-142 Implementation Plan

Show the beam's eye view with segments and control points.

## Current State
- Only the first control point of a beam is read, and shown as text. Jaws, leaves and weights are ignored, so the shape of a field cannot be reviewed.
- The 3D view shows each beam as a line.

## Reference
Public screenshots of Eclipse and RayStation: BEV is a tab of the same pane as 3D and DVH; radiograph behind, jaws in yellow with X1, X2, Y1, Y2, leaves as thin lines, a graticule turned with the collimator, structures in their colours; beam and segment written in a corner; the beam is picked in the beam table and the control point in a table beside it.

## Design
- **BEV tab.** From the source, gantry X to the right, gantry Y up: the collimator turns the field, the patient stays upright.
- **Segments or control points.** Static and step-and-shoot fields show segments, arcs and sliding windows control points. Wheel and arrow keys step, as through slices.
- **Plan section.** Rows of the beam table choose the beam. Below stands the table of its segments or control points: number, gantry, MU, total MU.
- **3D.** The chosen beam is drawn as its field at the step chosen, the others by their axes.
- No control lies on the picture.

## Changes Required
- Shared types: limiting devices, control points, source-axis distance, weights and accessories of a beam.
- New: `beamsEyeView.ts`, `beamAnatomy.ts`, `useBeamView.ts`, `BevViewport.tsx`, `testBeam.ts`. Changed: `rtplanSummary.ts`, `beamGeometry.ts`, `doseStore.ts`, `PlanSummary.tsx`, `ThreeDBeams.tsx`, `FourthViewport.tsx`, `volumeRefresh.ts`.
- The phantom plan gets jaws, leaves and two segments; its openings are off centre so that a mirrored view shows.
- DHF: new SYS-030, SRS-076, SRS-077, SWDD-028, RCM-034; changed SYS-028, SRS-018, SRS-066, RISK-012, SWDD-010, SWDD-011, SWDD-023, SWDD-025, MODULE-004, MODULE-011, SYSARCH-001.

## Edge Cases & Constraints
- What the plan does not hold is shown as absent. Incomplete positions give no open area, and the view says so.
- When the patient cannot be placed (no source-axis distance, decubitus, another patient position, rotated table top) the field is shown alone, with the reason.
- Wedges, blocks, compensators, boluses and applicators are named, not drawn.
- The radiograph is a picture to orient by. Outlines do not show holes.
- Field and anatomy are computed in one pass, so they never belong to different steps.

## Tests
- Hand-computed apertures and MU, letters for four patient positions, and a dense ball found in the radiograph and the outline at its projected place.
- End to end on the phantom: both segments, the arc, MU, patient sides, hiding a structure.
