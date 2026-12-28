# CR-148 Implementation Plan

Compute the DVH of a large body outline with less memory and time.

## Current State
Measured in Chrome on an Apple M5 Max with the DVH worker of the application, a synthetic body (400 x 250 mm), five organs and a 2.5 mm dose grid. Memory is that of the browser page.

| CT | Voxels in the body | Doses | Time to the body | Peak | Kept as results |
|---|---|---|---|---|---|
| 512 x 512 x 150, 3 mm | 8.6 million | 1 | 2.8 s | 0.7 GB | 153 MB |
| 512 x 512 x 150, 3 mm | 8.6 million | 2 | 2.9 s | 1.5 GB | 306 MB |
| 512 x 512 x 300, 2 mm | 24.7 million | 1 | 7.6 s | 1.7 GB | 424 MB |
| 512 x 512 x 300, 2 mm | 24.7 million | 2 | 9.0 s | 3.4 GB | 848 MB |
| 512 x 512 x 600, 1 mm | 49.4 million | 1 | 16.4 s | 3.5 GB | 848 MB |
| 512 x 512 x 600, 1 mm | 49.4 million | 2 | the page crashes | | |

- `computeDvh` lists the dose and the weight of each voxel, sorts a list of indices with a comparison function, and copies both into two arrays. Most of the time is that sort and most of the memory those lists.
- Dx is read with a search from the first sample on: up to 19 ms for each goal on the body, on the main thread.
- The page itself is not held up while the worker computes (longest gap 5 ms).

## Design
- Voxels of the same slab thickness weigh the same. `DvhResult` holds one ascending `Float64Array` of doses per weight (`samples: { voxelCc, sortedDoseGy }[]`) in place of `sortedDoseGy` and `cumulativeVolumeCc`.
- The voxels are counted from the masks first; each array is allocated once and sorted in place.
- `volumeAtLeast` counts by binary search in each array; the plot curve uses it too.
- `doseAtVolume` bisects on the dose with the same volume function. The definition of Dx does not change.
- The doses stay float64 and are not binned: the statistics keep their definition.

## Changes Required
- `packages/shared-types/src/index.ts`, `core/dose/dvh.ts`, `core/dose/dvhWorker.ts`, test helpers that build a `DvhResult`.
- DHF: changed SRS-061, SWDD-023, SWDD-024.

## Edge Cases & Constraints
- Uneven slices give several weights; rounding of slice positions can give one per slice. The searches stay fast with hundreds of arrays.
- A structure without a voxel inside the grid has no arrays with samples and no statistics, as before.
- Volumes are count times weight and not a running sum, so they may differ from before in the last digits of a float64.
- Not changed: the worker finishes the structure it computes before it takes the next one.

## Tests
- Several slab thicknesses against an independent computation that sorts every voxel with its volume (SRS-061 T6), and one value per voxel.
- The existing tests of the DVH, the goals and the comparison.
- The measurement above is repeated in Chrome, and old and new results are compared on the large body.

## Result
The same measurement with the new code:

| CT | Doses | Time to the body | Peak | Kept as results |
|---|---|---|---|---|
| 512 x 512 x 150, 3 mm | 1 | 1.6 s | 0.3 GB | 76 MB |
| 512 x 512 x 150, 3 mm | 2 | 1.6 s | 0.5 GB | 153 MB |
| 512 x 512 x 300, 2 mm | 1 | 3.9 s | 0.5 GB | 212 MB |
| 512 x 512 x 300, 2 mm | 2 | 4.2 s | 0.9 GB | 424 MB |
| 512 x 512 x 600, 1 mm | 1 | 8.2 s | 0.8 GB | 424 MB |
| 512 x 512 x 600, 1 mm | 2 | 8.4 s | 1.5 GB | 848 MB |

Old and new code compared on 300 random structures with even, uneven and rounded slice spacing, 65 of them partly outside the grid: statistics and volumes differ by at most 4e-12, and 6000 Dx queries give the same dose. A synthetic CT was measured, not a clinical one; loading and drawing such a CT was not part of it.
