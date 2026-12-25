# CR-132 Implementation Plan

Keep the size of a slanting structure when slices are interpolated.

## Current State
- `InterpolationEngine.prepareBlend` blends the signed distance fields of the two drawn slices in place. Where the outlines do not cover each other the fields cancel out, and the shape between them is too thin or missing.
- The panel says how many slices were filled, not how many stayed empty.
- SWDD-004 still describes the method used before the distance fields.

## Changes Required
- `InterpolationEngine.ts`: move both fields to the place of the missing slice before they are blended; `countUndrawnBetween`.
- `StructurePanel.tsx`: say how many slices are still empty.
- DHF: SRS-014 (T15, T16), SWDD-004, SWDD-016, RISK-006, RCM-008.

## Edge Cases & Constraints
- The move is that of the centroid. It is used only when it makes the two outlines overlap more than they do in place. A piece that ends, or an outline that grows to one side around a fixed hole, so stays where it is.
- Outlines that do not overlap are not joined. They may be two nodes, and a bridge between them would be invented tissue. The user is told that the slices are empty.
- The move is in whole pixels. Moves by part of a pixel put the zero line on pixel centres and made the shape too large.
- Two pieces that move in different directions are blended in place, as before.
- Contours interpolated before this change are not changed.

## Tests
- Circles moved in several directions, compared in area and place. Five of the new engine tests fail on the old code.
- Pieces, holes and outlines that must not move, and the message in the panel.
