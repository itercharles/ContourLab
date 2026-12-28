// Core data model types for ContourLab
// Based on the ContourLab Plan Specification §3.3

// ---------------------------------------------------------------------------
// Patient and Study
// ---------------------------------------------------------------------------

export interface Patient {
  id: string;
  mrn: string;
  name: { given: string; family: string };
  dateOfBirth: string;
  sex?: string;                               // DICOM (0010,0040): M, F, O
  studies: Study[];
}

export interface Study {
  studyInstanceUID: string;
  studyDate: string;
  studyDescription?: string;
  series: Series[];
}

export interface Series {
  seriesInstanceUID: string;
  seriesDescription?: string;
  patientPosition?: string;                   // DICOM (0018,5100): HFS, HFP, FFS, FFP, ...
  bodyPartExamined?: string;
  modality: 'CT' | 'MR' | 'PT' | 'RTSS' | 'RTPLAN' | 'RTDOSE';
  instances: Instance[];
}

export interface Instance {
  sopInstanceUID: string;
  instanceNumber: number;
  sliceLocation?: number;
  imagePositionZ?: number;  // DICOM ImagePositionPatient[2] (LPS z); always negative for FFS
}

// ---------------------------------------------------------------------------
// 3D Volume (loaded from DICOM series)
// ---------------------------------------------------------------------------

export interface Volume {
  seriesUID: string;
  dimensions: [number, number, number];      // voxels [x, y, z]
  spacing: [number, number, number];          // mm
  origin: [number, number, number];           // mm (DICOM patient coords)
  directionCosines: number[];                 // 9-element matrix
  /** For a series with uneven spacing: the z position of the image slice each plane shows. */
  planeSlicePositions?: number[];
  pixelData: Float32Array | Int16Array | Uint16Array | Uint8Array; // HU/stored values for CT
  windowCenter: number;
  windowWidth: number;
}

// ---------------------------------------------------------------------------
// Structure Set (Contours)
// ---------------------------------------------------------------------------

export type StructureType = 'GTV' | 'CTV' | 'PTV' | 'OAR' | 'EXTERNAL' | 'AVOIDANCE' | 'SUPPORT';

export interface ContourSlice {
  referencedSOPInstanceUID: string;
  slicePosition: number;                      // z-position in mm
  points: Float32Array;                       // [x1,y1,z1, x2,y2,z2, ...] in mm
  isClosed: boolean;
}

/** A contour of an RTSTRUCT that is not an outline, such as a point or an open line. Kept as read; nothing edits it. */
export interface OtherContour {
  geometricType: string;                      // Contour Geometric Type (3006,0042)
  points: number[];                           // [x1,y1,z1, x2,y2,z2, ...] in mm
  referencedSOPInstanceUID: string;           // empty when the file names no image
}

export interface Structure {
  id: string;
  name: string;                               // e.g., "PTV", "Liver", "SpinalCord"
  type: StructureType;
  color: [number, number, number];            // RGB 0-255
  contours: ContourSlice[];                   // per-slice contour data
  meshData?: Float32Array;                    // 3D surface mesh (for 3D view)
  volume_cc?: number;                         // computed volume in cm³
  isLocked?: boolean;
  isVisible?: boolean;
  otherContours?: OtherContour[];
  interpretedType?: string;                   // RT ROI Interpreted Type as read, when `type` does not stand for it
  unreadableContours?: number;                // contours left out on import because their coordinates are incomplete
}

/** How far a structure's contours reach, in mm: z positions of the highest and lowest contour slice, and the x and y spread. */
export interface StructureExtent {
  superior_mm: number;
  inferior_mm: number;
  span_mm: number;
  width_x_mm: number;
  width_y_mm: number;
}

export interface StructureSetSource {
  type: 'manual' | 'rtstruct' | 'local-draft';
  label?: string;
  sopClassUID?: string;
  sopInstanceUID?: string;
  studyInstanceUID?: string;
  seriesInstanceUID?: string;
  predecessorSopClassUID?: string;
  predecessorSopInstanceUID?: string;
  approvalStatus?: string;
  reviewerName?: string;
  reviewDate?: string;
  reviewTime?: string;
  importedAt?: string;
}

export interface StructureSet {
  id: string;
  label: string;
  referencedSeriesUID: string;
  structures: Structure[];
  version: number;                            // for collaborative editing
  source?: StructureSetSource;
}

// ---------------------------------------------------------------------------
// Treatment Plan
// ---------------------------------------------------------------------------

export type PlanStatus = 'draft' | 'optimizing' | 'calculated' | 'approved';
export type BeamType = 'STATIC' | 'ARC' | 'VMAT';

export interface Prescription {
  targetStructureId: string;
  dosePerFraction_cGy: number;
  numberOfFractions: number;
  totalDose_cGy: number;
  normalization: { type: 'point' | 'volume'; value: number };
}

export interface Beam {
  id: string;
  name: string;
  type: BeamType;
  energy_MV: number;
  gantryAngle: number;                        // degrees
  gantryStopAngle?: number;                   // for arcs
  collimatorAngle: number;
  couchAngle: number;
  isocenter: [number, number, number];        // mm
  fieldSize: { x: number; y: number };        // mm at iso
  mlcLeafPositions?: Float32Array;            // MLC leaf positions per control point
  weight: number;                             // beam weight / MU
}

/** An RT Dose read for review (SWDD-022). Dose is in Gy, already multiplied by DoseGridScaling. */
export interface DoseGrid {
  sopInstanceUID: string;
  seriesInstanceUID: string;
  frameOfReferenceUID: string;
  description: string;
  doseType: string;                           // DICOM (3004,0004): PHYSICAL, EFFECTIVE
  summationType: string;                      // DICOM (3004,000A): PLAN, MULTI_PLAN, BEAM, FRACTION, ...
  dimensions: [number, number, number];       // [columns, rows, frames]
  origin: [number, number, number];           // ImagePositionPatient of the first frame, mm
  rowDirection: [number, number, number];     // direction of increasing column index
  columnDirection: [number, number, number];  // direction of increasing row index
  pixelSpacing: [number, number];             // [between rows, between columns], mm
  frameOffsets: number[];                     // along rowDirection x columnDirection, first is 0, mm
  doseGy: Float32Array;                       // column fastest, then row, then frame
  maxDoseGy: number;
  minDoseGy: number;                          // lowest value; negative only for a difference (SWDD-027)
  referencedPlanSopInstanceUID: string | null; // DICOM (300C,0002) Referenced RT Plan; null when the dose names none
  derived: DerivedDoseInfo | null;            // null for a dose read from the repository
}

/** What a combined dose is: the sum of two doses, or the second minus the first (SYS-029). */
export interface DerivedDoseInfo {
  operation: 'sum' | 'difference';
  firstLabel: string;
  secondLabel: string;
}

// ---------------------------------------------------------------------------
// Imported RT Plan summary (read-only, shown with a reviewed dose; SYS-027)
// Values the plan does not hold are '' or null and shown as absent, never defaulted.
// ---------------------------------------------------------------------------

export interface RtPlanTarget {
  doseReferenceNumber: number | null;
  description: string;
  prescriptionDoseGy: number | null;          // TargetPrescriptionDose as stored: the total for this target
}

export interface RtPlanFractionGroup {
  number: number | null;
  fractionsPlanned: number | null;
  beams: { beamNumber: number | null; metersetMU: number | null }[]; // MU per fraction
}

/** A pair of jaws or a multileaf collimator, with the leaf edges in mm at the isocenter. */
export interface RtPlanLimitingDevice {
  type: string;                               // X, Y, ASYMX, ASYMY, MLCX, MLCY as stored
  pairs: number;
  boundaries: number[];                       // pairs + 1 for a multileaf collimator, empty for jaws
}

/** A control point with what the plan leaves unsaid taken from the control point before it, as DICOM defines. */
export interface RtPlanControlPoint {
  metersetWeight: number | null;              // cumulative
  gantry: number | null;
  collimator: number | null;
  couch: number | null;
  isocenter: [number, number, number] | null;
  positions: Record<string, number[]>;        // by device type: all of side 1, then all of side 2, mm
}

export interface RtPlanBeam {
  number: number | null;
  name: string;
  radiationType: string;
  deliveryType: string;
  machine: string;
  energy: number | null;                      // NominalBeamEnergy: MV for photons, MeV otherwise
  gantryStart: number | null;
  gantryStop: number | null;                  // arcs only
  rotation: 'CW' | 'CC' | null;               // arcs only
  collimator: number | null;
  couch: number | null;
  isocenter: [number, number, number] | null; // IsocenterPosition of the first control point, mm (LPS)
  patientPosition: string;                    // of the patient setup the beam refers to; '' when unknown
  tableTopRotated: boolean;                   // a table-top eccentric, pitch or roll angle is non-zero
  couchMoves: boolean;                        // an arc whose couch angle changes between control points
  sourceAxisDistance: number | null;          // mm
  limitingDevices: RtPlanLimitingDevice[];
  controlPoints: RtPlanControlPoint[];
  finalMetersetWeight: number | null;
  accessories: string[];                      // what else shapes the beam, such as blocks or a wedge
}

export interface RtPlanSummary {
  sopInstanceUID: string;
  label: string;
  name: string;
  intent: string;
  approvalStatus: string;
  frameOfReferenceUID: string | null;
  referencedStructureSetSopInstanceUID: string | null;
  targets: RtPlanTarget[];
  fractionGroups: RtPlanFractionGroup[];
  beams: RtPlanBeam[];
}

export interface DoseStatisticsGy {
  min: number;
  max: number;
  mean: number;
  d98: number;
  d95: number;
  d50: number;
  d2: number;
}

/** The doses of a structure's voxels that have the same volume, that is the same slab thickness (SWDD-023). */
export interface DvhSamples {
  voxelCc: number;
  /** Ascending. */
  sortedDoseGy: Float64Array;
}

/** A structure's cumulative DVH and statistics for the loaded dose (SWDD-023). */
export interface DvhResult {
  structureId: string;
  revision: number;
  insideVolumeCc: number;                     // voxel volume inside the dose grid
  outsideFraction: number;                    // share of the structure's voxel volume outside the grid
  complete: boolean;
  stats: DoseStatisticsGy | null;             // null when no voxel lies inside the grid
  curveDoseGy: number[];
  curveVolumeFraction: number[];              // of the inside volume, 1 at dose 0
  /** Every voxel dose inside the grid, for Dx and Vd queries. */
  samples: DvhSamples[];
}

export type ClinicalGoalKind = 'dose-at-volume' | 'mean' | 'max' | 'min' | 'volume-at-dose';

/** A limit on one dose or volume statistic of a named structure (SWDD-024). */
export interface ClinicalGoal {
  id: string;
  structureName: string;
  kind: ClinicalGoalKind;
  volume?: { value: number; unit: 'percent' | 'cc' };   // dose-at-volume only: Dx% or Dxcc
  dose?: { value: number; unit: 'Gy' | 'percent' };      // volume-at-dose only: Vd, percent of the reference dose
  comparison: 'at-least' | 'at-most';
  /** Gy or percent of the reference dose for a dose goal; percent of the structure or cc for a volume goal. */
  limit: { value: number; unit: 'Gy' | 'percent' | 'cc' };
}

/** A named set of goals kept on the workstation; it holds no patient data. */
export interface ClinicalProtocol {
  name: string;
  savedAt: string;
  goals: ClinicalGoal[];
}

export interface GoalEvaluation {
  status: 'pass' | 'fail' | 'not-evaluated' | 'evaluating';
  achieved?: { value: number; unit: 'Gy' | 'percent' | 'cc' };
  reason?: string;
}

export interface OptimizationConfig {
  algorithm: 'fluence' | 'dao';
  objectives: Array<{
    structureId: string;
    type: 'min_dose' | 'max_dose' | 'mean_dose' | 'dvh';
    weight: number;
    value: number;
  }>;
  maxIterations: number;
}

export interface TreatmentPlan {
  id: string;
  label: string;
  referencedStructureSetId: string;
  prescription: Prescription;
  beams: Beam[];
  optimization?: OptimizationConfig;
  doseGrid?: DoseGrid;
  status: PlanStatus;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Plan Evaluation
// ---------------------------------------------------------------------------

export interface DVHPoint {
  dose: number;
  volume: number;
}

export interface DVHCurve {
  structureId: string;
  type: 'cumulative' | 'differential';
  points: DVHPoint[];
}

export type MeasurementKind = 'distance' | 'angle' | 'area' | 'hu';

export type MeasurementWorldPoint = [number, number, number];

/** A measurement the user placed on an image series; `label` is the value text the user saw. */
export interface MeasurementAnnotation {
  id: string;
  kind: MeasurementKind;
  points: MeasurementWorldPoint[];
  label: string;
}
