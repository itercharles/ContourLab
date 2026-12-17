#!/usr/bin/env python3
"""Generate the synthetic RT Dose objects for the phantom series (CR-064).

The output is committed under apps/client/e2e/fixtures/dicom/rtdose/ and uploaded by
scripts/dev/seed-phantom.sh, so this only needs to run when the doses change. Each dose shares the
study and frame of reference of its phantom CT (scripts/dev/make_phantom_series.py).

The dose is analytic, so a viewer can be checked against known values:
  dose = 2 Gy x (1 + x/30 + y/40 + z/50), x, y, z in mm from the grid centre, at least 0.2 Gy,
so each grid axis has its own gradient (at least 1% per mm near the centre); and a uniform 3 Gy
sphere of radius 8 mm, centred 30 mm left and 25 mm anterior of the grid centre, replaces it there
(well outside the +-10 mm region the placement checks sample).

Doses:
  uncompressed/plan       head-first supine phantom, whole plan (PLAN), 16-bit
  uncompressed/reversed   same dose, grid direction cosines reversed and frame offsets decreasing, 32-bit
  uncompressed/beam       same dose, one beam (BEAM)
  ffs/plan                feet-first supine phantom, whole plan, grid in the FFS orientation
  uncompressed/partial    the same dose as uncompressed/plan on the half of its grid with x up to the centre
                          (21 of 41 columns, same lattice), so a second dose that covers only part of the first (CR-071)

The three uncompressed doses name the phantom RT Plan (scripts/dev/make_phantom_plan.py) in their
Referenced RT Plan Sequence; the FFS dose names none (CR-066).

Needs (development only): pip install pydicom numpy
Run from the repository root:  python scripts/dev/make_phantom_dose.py
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from pydicom.dataset import Dataset, FileDataset, FileMetaDataset
from pydicom.sequence import Sequence
from pydicom.uid import ExplicitVRLittleEndian, UID

sys.path.insert(0, str(Path(__file__).resolve().parent))
from make_phantom_series import SLICES, THICKNESS_MM, uid  # noqa: E402
from make_phantom_plan import PLAN_SOP_INSTANCE_UID, RT_PLAN_STORAGE  # noqa: E402

OUT_DIR = Path(__file__).resolve().parents[2] / "apps" / "client" / "e2e" / "fixtures" / "dicom" / "rtdose"
RT_DOSE_STORAGE = UID("1.2.840.10008.5.1.4.1.1.481.2")

N_COLS = N_ROWS = 41
N_FRAMES = 11
SPACING_MM = 2.5
CENTRE = np.array([0.0, 0.0, (SLICES - 1) * THICKNESS_MM / 2])  # middle of the CT
SPHERE_CENTRE = CENTRE + np.array([30.0, -25.0, 0.0])
SPHERE_RADIUS_MM = 8.0
SPHERE_GY = 3.0


def analytic_dose(p: np.ndarray) -> np.ndarray:
    d = p - CENTRE
    dose = np.maximum(0.2, 2.0 * (1 + d[..., 0] / 30 + d[..., 1] / 40 + d[..., 2] / 50))
    inside = np.linalg.norm(p - SPHERE_CENTRE, axis=-1) <= SPHERE_RADIUS_MM
    return np.where(inside, SPHERE_GY, dose)


DOSES = {
    "uncompressed/plan": dict(phantom="uncompressed", iop=[1, 0, 0, 0, 1, 0], decreasing=False, bits=16, summation="PLAN", description="Phantom plan dose", plan=True),
    "uncompressed/reversed": dict(phantom="uncompressed", iop=[-1, 0, 0, 0, -1, 0], decreasing=True, bits=32, summation="PLAN", description="Phantom plan dose (reversed grid)", plan=True),
    "uncompressed/beam": dict(phantom="uncompressed", iop=[1, 0, 0, 0, 1, 0], decreasing=False, bits=16, summation="BEAM", description="Phantom beam 1 dose", plan=True),
    "uncompressed/partial": dict(phantom="uncompressed", iop=[1, 0, 0, 0, 1, 0], decreasing=False, bits=16, summation="PLAN", description="Phantom plan dose (partial grid)", plan=True, cols=21),
    "ffs/plan": dict(phantom="ffs", iop=[-1, 0, 0, 0, 1, 0], decreasing=False, bits=16, summation="PLAN", description="Phantom FFS plan dose"),
}


def build(name: str, cfg: dict) -> FileDataset:
    row = np.array(cfg["iop"][:3], dtype=float)
    col = np.array(cfg["iop"][3:], dtype=float)
    normal = np.cross(row, col)
    half = (N_COLS - 1) / 2 * SPACING_MM
    half_frames = (N_FRAMES - 1) / 2 * SPACING_MM
    step = -SPACING_MM if cfg["decreasing"] else SPACING_MM
    offsets = np.arange(N_FRAMES) * step
    # First frame at the end of the grid the offsets run away from, so the grid is centred on CENTRE.
    first = CENTRE - row * half - col * half - normal * (half_frames if step > 0 else -half_frames)

    cols = cfg.get("cols", N_COLS)  # fewer columns end the grid early; the first voxel stays where it is
    k, j, i = np.mgrid[0:N_FRAMES, 0:N_ROWS, 0:cols]
    points = (
        first
        + i[..., None] * SPACING_MM * row
        + j[..., None] * SPACING_MM * col
        + offsets[k][..., None] * normal
    )
    gy = analytic_dose(points)
    scaling = 1e-5 if cfg["bits"] == 32 else 2e-4
    stored = np.round(gy / scaling).astype(np.uint32 if cfg["bits"] == 32 else np.uint16)

    phantom = cfg["phantom"]
    meta = FileMetaDataset()
    meta.MediaStorageSOPClassUID = RT_DOSE_STORAGE
    meta.MediaStorageSOPInstanceUID = uid(name, "dose", "sop")
    meta.TransferSyntaxUID = ExplicitVRLittleEndian
    meta.ImplementationClassUID = uid("implementation")

    ds = FileDataset(None, {}, file_meta=meta, preamble=b"\0" * 128)
    ds.SOPClassUID = RT_DOSE_STORAGE
    ds.SOPInstanceUID = meta.MediaStorageSOPInstanceUID
    ds.PatientName = f"PHANTOM^{phantom.upper()}"
    ds.PatientID = f"PHANTOM-{phantom.upper()}"
    ds.PatientBirthDate = ""
    ds.PatientSex = "O"
    ds.StudyInstanceUID = uid(phantom, "study")
    ds.FrameOfReferenceUID = uid(phantom, "frame")
    ds.SeriesInstanceUID = uid(name, "dose", "series")
    ds.StudyID = "1"
    ds.StudyDate = "20260101"
    ds.StudyTime = "120000"
    ds.SeriesDate = "20260102"
    ds.SeriesTime = "120000"
    ds.ContentDate = "20260102"
    ds.ContentTime = "120000"
    ds.StudyDescription = f"Synthetic phantom ({phantom})"
    ds.SeriesDescription = cfg["description"]
    ds.SeriesNumber = 50
    ds.InstanceNumber = 1
    ds.AccessionNumber = ""
    ds.Modality = "RTDOSE"
    ds.Manufacturer = "ContourLab synthetic"
    ds.DoseUnits = "GY"
    ds.DoseType = "PHYSICAL"
    ds.DoseSummationType = cfg["summation"]
    ds.DoseGridScaling = f"{scaling:g}"
    ds.ImagePositionPatient = [float(v) for v in first]
    ds.ImageOrientationPatient = cfg["iop"]
    ds.PixelSpacing = [SPACING_MM, SPACING_MM]
    ds.SliceThickness = SPACING_MM
    ds.GridFrameOffsetVector = [float(v) for v in offsets]
    ds.FrameIncrementPointer = 0x3004000C
    ds.NumberOfFrames = N_FRAMES
    ds.Rows, ds.Columns = N_ROWS, cols
    ds.SamplesPerPixel = 1
    ds.PhotometricInterpretation = "MONOCHROME2"
    ds.BitsAllocated = cfg["bits"]
    ds.BitsStored = cfg["bits"]
    ds.HighBit = cfg["bits"] - 1
    ds.PixelRepresentation = 0
    ds.PixelData = stored.tobytes()
    ds["PixelData"].VR = "OW"
    if cfg.get("plan"):
        ref = Dataset()
        ref.ReferencedSOPClassUID = RT_PLAN_STORAGE
        ref.ReferencedSOPInstanceUID = PLAN_SOP_INSTANCE_UID
        ds.ReferencedRTPlanSequence = Sequence([ref])
    return ds


def main() -> int:
    for name, cfg in DOSES.items():
        folder = OUT_DIR / name.split("/")[0]
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / f"{name.split('/')[1]}.dcm"
        ds = build(name, cfg)
        try:
            ds.save_as(path, enforce_file_format=True)  # pydicom 3
        except TypeError:
            ds.save_as(path, write_like_original=False)  # pydicom 2
        print(f"{name}: {path.stat().st_size / 1024:.0f} KiB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
