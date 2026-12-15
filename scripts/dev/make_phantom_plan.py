#!/usr/bin/env python3
"""Generate the synthetic RT Plan for the phantom doses (CR-066).

The output is committed under apps/client/e2e/fixtures/dicom/rtplan/ and uploaded by
scripts/dev/seed-phantom.sh. The uncompressed phantom's doses (scripts/dev/make_phantom_dose.py) name
this plan in their Referenced RT Plan Sequence, so the dose panel can show it; the FFS dose names no
plan. Values are fixed so the e2e test can check what the panel shows:

  label PhantomPlan, name "Phantom plan", intent CURATIVE, APPROVED
  target HOT, prescription 3.0 Gy; one fraction group of 2 fractions
  G0       PHOTON 6 MV  static, gantry 0,   collimator 0,  couch 0, 100 MU
  G90      PHOTON 10 MV static, gantry 90,  collimator 10, couch 0, 120.5 MU
  Arc1     PHOTON 6 MV  arc CW 181 -> 179,  collimator 30, couch 0, 250 MU
  Setup AP SETUP beam, gantry 0, no meterset
Every beam has its isocenter on the middle CT slice and refers to one HFS patient setup (CR-067).

Needs (development only): pip install pydicom
Run from the repository root:  python scripts/dev/make_phantom_plan.py
"""

from __future__ import annotations

import sys
from pathlib import Path

from pydicom.dataset import Dataset, FileDataset, FileMetaDataset
from pydicom.sequence import Sequence
from pydicom.uid import ExplicitVRLittleEndian, UID

sys.path.insert(0, str(Path(__file__).resolve().parent))
from make_phantom_series import SLICES, THICKNESS_MM, uid  # noqa: E402

OUT_DIR = Path(__file__).resolve().parents[2] / "apps" / "client" / "e2e" / "fixtures" / "dicom" / "rtplan"
RT_PLAN_STORAGE = UID("1.2.840.10008.5.1.4.1.1.481.5")
PHANTOM = "uncompressed"
PLAN_SOP_INSTANCE_UID = uid(PHANTOM, "plan", "sop")
# On the CT slice nearest the phantom centre (z 18 mm, the slice the axial view opens on), so the
# isocenter lies in an image plane rather than halfway between two.
ISOCENTER = [0.0, 0.0, (SLICES // 2) * THICKNESS_MM]

BEAMS = [
    dict(number=1, name="G0", energy=6, gantry=[0.0], collimator=0.0, mu=100.0),
    dict(number=2, name="G90", energy=10, gantry=[90.0], collimator=10.0, mu=120.5),
    dict(number=3, name="Arc1", energy=6, gantry=[181.0, 270.0, 0.0, 90.0, 179.0], rotation="CW", collimator=30.0, mu=250.0),
    dict(number=4, name="Setup AP", energy=6, gantry=[0.0], collimator=0.0, mu=None, delivery="SETUP"),
]


def control_point(index: int, angle: float, beam: dict, count: int) -> Dataset:
    cp = Dataset()
    cp.ControlPointIndex = index
    cp.CumulativeMetersetWeight = index / (count - 1) if count > 1 else 0
    cp.GantryAngle = angle
    if index == 0:
        cp.NominalBeamEnergy = beam["energy"]
        cp.GantryRotationDirection = beam.get("rotation", "NONE")
        cp.BeamLimitingDeviceAngle = beam["collimator"]
        cp.BeamLimitingDeviceRotationDirection = "NONE"
        cp.PatientSupportAngle = 0.0
        cp.IsocenterPosition = ISOCENTER
        cp.PatientSupportRotationDirection = "NONE"
    return cp


def build() -> FileDataset:
    meta = FileMetaDataset()
    meta.MediaStorageSOPClassUID = RT_PLAN_STORAGE
    meta.MediaStorageSOPInstanceUID = PLAN_SOP_INSTANCE_UID
    meta.TransferSyntaxUID = ExplicitVRLittleEndian
    meta.ImplementationClassUID = uid("implementation")

    ds = FileDataset(None, {}, file_meta=meta, preamble=b"\0" * 128)
    ds.SOPClassUID = RT_PLAN_STORAGE
    ds.SOPInstanceUID = PLAN_SOP_INSTANCE_UID
    ds.PatientName = f"PHANTOM^{PHANTOM.upper()}"
    ds.PatientID = f"PHANTOM-{PHANTOM.upper()}"
    ds.PatientBirthDate = ""
    ds.PatientSex = "O"
    ds.StudyInstanceUID = uid(PHANTOM, "study")
    ds.FrameOfReferenceUID = uid(PHANTOM, "frame")
    ds.SeriesInstanceUID = uid(PHANTOM, "plan", "series")
    ds.StudyID = "1"
    ds.StudyDate = "20260101"
    ds.StudyTime = "120000"
    ds.SeriesDate = "20260102"
    ds.SeriesTime = "110000"
    ds.StudyDescription = f"Synthetic phantom ({PHANTOM})"
    ds.SeriesDescription = "Phantom plan"
    ds.SeriesNumber = 40
    ds.InstanceNumber = 1
    ds.AccessionNumber = ""
    ds.Modality = "RTPLAN"
    ds.Manufacturer = "ContourLab synthetic"
    ds.RTPlanLabel = "PhantomPlan"
    ds.RTPlanName = "Phantom plan"
    ds.RTPlanDate = "20260102"
    ds.RTPlanTime = "110000"
    ds.RTPlanGeometry = "PATIENT"
    ds.PlanIntent = "CURATIVE"
    ds.ApprovalStatus = "APPROVED"

    target = Dataset()
    target.DoseReferenceNumber = 1
    target.DoseReferenceUID = uid(PHANTOM, "plan", "doseref", "1")
    target.DoseReferenceStructureType = "SITE"
    target.DoseReferenceDescription = "HOT"
    target.DoseReferenceType = "TARGET"
    target.TargetPrescriptionDose = 3.0
    ds.DoseReferenceSequence = Sequence([target])

    group = Dataset()
    group.FractionGroupNumber = 1
    group.NumberOfFractionsPlanned = 2
    group.NumberOfBeams = len(BEAMS)
    group.NumberOfBrachyApplicationSetups = 0
    refs = []
    for beam in BEAMS:
        ref = Dataset()
        ref.ReferencedBeamNumber = beam["number"]
        if beam["mu"] is not None:
            ref.BeamMeterset = beam["mu"]
        refs.append(ref)
    group.ReferencedBeamSequence = Sequence(refs)
    ds.FractionGroupSequence = Sequence([group])

    beams = []
    for beam in BEAMS:
        item = Dataset()
        item.BeamNumber = beam["number"]
        item.BeamName = beam["name"]
        item.BeamType = "DYNAMIC" if beam.get("rotation") else "STATIC"
        item.RadiationType = "PHOTON"
        item.TreatmentDeliveryType = beam.get("delivery", "TREATMENT")
        item.TreatmentMachineName = "PhantomLinac"
        item.PrimaryDosimeterUnit = "MU"
        item.SourceAxisDistance = 1000.0
        item.NumberOfWedges = 0
        item.NumberOfCompensators = 0
        item.NumberOfBoli = 0
        item.NumberOfBlocks = 0
        item.FinalCumulativeMetersetWeight = 1
        item.ReferencedPatientSetupNumber = 1
        angles = beam["gantry"]
        item.NumberOfControlPoints = len(angles)
        item.ControlPointSequence = Sequence([control_point(i, a, beam, len(angles)) for i, a in enumerate(angles)])
        beams.append(item)
    ds.BeamSequence = Sequence(beams)

    setup = Dataset()
    setup.PatientSetupNumber = 1
    setup.PatientPosition = "HFS"
    ds.PatientSetupSequence = Sequence([setup])
    return ds


def main() -> int:
    folder = OUT_DIR / PHANTOM
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / "plan.dcm"
    ds = build()
    try:
        ds.save_as(path, enforce_file_format=True)  # pydicom 3
    except TypeError:
        ds.save_as(path, write_like_original=False)  # pydicom 2
    print(f"plan: {path.stat().st_size / 1024:.1f} KiB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
