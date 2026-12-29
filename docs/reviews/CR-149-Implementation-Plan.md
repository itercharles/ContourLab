# CR-149 Implementation Plan

Release the images of a patient when another patient is shown.

## Current State
Measured in Chrome on an Apple M5 Max, in the application, with synthetic CTs read from a local Orthanc.

- One CT of 512 x 512 x 600 voxels (300 MB) is complete in 2 to 10 s, the first image is there within 0.5 s, the longest pause of the page is 0.26 s, and scrolling 100 slices causes no pause over 0.1 s. This needs no change.
- Each further patient (512 x 512 x 300) adds about 300 MB that is never given back: 1.35 GB with one patient, 3.2 GB after seven.
- The images are held twice: in Cornerstone's cache and as `volume.pixelData`, read for the 3D view and the beam's eye view.
- Cornerstone's limit of 3 GB does not bound this. With a lower limit the cache dropped 100 of 600 images of the earlier patient, but the volume still held them; the slices were still shown correctly.

## Design
- `core/dicom/volumeRelease.ts`: `releaseOtherPatients(shownSeriesUID)` takes the image sets of other patients out of `volumeStore`, removes their Cornerstone volume and every image of it, and empties `pixelData`.
- `ImageViewer` calls it when the image set is on the views, never before: a volume on a view must not be removed. It does nothing when another image set was chosen meanwhile.
- Kept: image sets of the patient shown; image sets with changes not pushed or not stored; image sets whose structure set is being loaded.
- Opening a released patient again takes the way of the first opening. The structure sets stay in the workspace, and the image set's own one is selected after loading, as it is for a loaded image set.
- `ImageViewer` depends on the active image set and not on the list, so a release does not set the views up again.

## Changes Required
- `volumeRelease.ts` (new, MODULE-002), `volumeStore.ts` (`removeSeries`), `ImageViewer.tsx`, `DicomRepoPanel.tsx`.
- DHF: changed SRS-073, SWDD-002, SWDD-003, RCM-027.

## Edge Cases & Constraints
- Going back to an earlier patient without changes loads the images again, a few seconds for a large CT, where it was immediate before.
- Callbacks of an earlier render can still hold a released volume; that is why its voxels are emptied and not only let go.
- The check and the release run without a pause in between, so a patient being opened again is not released halfway.
- Patients without a patient ID count as one patient and are not released for each other.
- Not covered: an image set whose loading was overtaken by another patient stays in Cornerstone's cache until it is opened and left again.

## Tests
- What is released and what stays (SRS-073 T10, T11), and that the views are not set up again.
- Going back to a released patient, with and without a structure set in the repository.
- End to end with real images: the first patient opened again shows the same image and was read again.

## Result
Eight patients opened one after the other: the image data stays at 320 MB, the page goes from 1.27 to 1.32 GB. Changing between CTs of 600 and 300 slices while they were still loading left only the last one, complete.
