# Software Validation Plan

**Standard:** IEC 62304:2006+AMD1:2015 §5.8, IEC 82304-1:2016 §6.3
**Status:** Active

## 1. Objective

Confirm that ContourLab satisfies its defined Customer Requirements (CRS) and Use Cases (UC)
as experienced by clinical users operating the system in its intended environment.

Validation is distinct from verification: verification asks "did we build the software
correctly?"; validation asks "did we build the correct software for clinical use?"

## 2. Scope

All CRS and UC items in ContourLab DHF are in scope for validation. Validation is performed
by driving the browser through complete clinical workflows using Playwright (Test-CRS).

**Intended use:** ContourLab is intended for use by qualified radiation therapy staff to contour
structures on DICOM images, exchange structure sets with the repository, and review a dose and its
RT Plan calculated by another treatment planning system. It does not calculate dose from a plan or create plans (it only adds or subtracts
doses calculated elsewhere, for review), and is not intended for direct patient-facing use.

**Intended users:** Radiation therapists, radiation oncologists and dosimetrists select studies, view
images and review structures; radiation oncologists and dosimetrists draw contours and exchange
structure sets; radiation oncologists, medical physicists and dosimetrists review doses.

**Intended environment:** Clinical workstation with modern browser (Chrome/Chromium),
connected to a DICOMweb-compatible repository.

## 3. Validation Strategy

Validation tests (Test-CRS) simulate complete clinical workflows from the user's perspective.
Each test scenario corresponds to one or more CRS or UC items and is executed against the
full running system (frontend + API + DICOM repository).

**Tooling:** Playwright, running against `http://127.0.0.1:3000` with a seeded DICOM repository

**Test location:** `apps/client/e2e/crs/`

**Annotation syntax:**
```typescript
test('load patient and view CT @links:CRS-001,UC-001', async ({ page }) => {
  await page.goto('/workspace')
  // ... drive complete clinical workflow
})
```

**Artifact:** `validate-crs-junit` (JUnit XML, uploaded on main branch CI runs)

## 4. Validation Scenarios

Validation scenarios map to the clinical workflow phases of ContourLab:

| Scenario | CRS/UC items | Workflow |
|---|---|---|
| Patient and study selection | UC-005, CRS-008, CRS-009, CRS-010, CRS-015 | Open the repository browser → select a patient and study → confirm the active patient, image set and sync state are shown; Import DICOM opens Orthanc Explorer in a new tab and a new study appears after auto-refresh |
| Image viewing | UC-001, CRS-001, CRS-012, CRS-014 | Load a CT series → confirm axial, sagittal and coronal views and the 3D view render, with readable dark-theme text |
| Contour drawing and editing | UC-002, CRS-002 | Create a structure → draw and edit contours → confirm persistence of the draft |
| Structure review | UC-003, CRS-003, CRS-004 | Navigate contour-bearing slices by structure → read the quality warnings of the active structure |
| RTSTRUCT exchange | UC-004, CRS-005, CRS-006, CRS-007, CRS-009 | Push the structure set to the repository → load an RTSTRUCT from it → compare a version with the workspace or its predecessor |
| Release history | UC-006, CRS-013 | Open the release notes page → confirm the version history |
| Dose review | UC-007, CRS-016 | Load a series and its RT Dose → confirm isodoses, DVH and statistics, goals, the plan summary and the beams on the views |

Every CRS in these scenarios has a workflow test tagged to it in `apps/client/e2e`. The RTSTRUCT exchange
tests (CRS-005, CRS-006, CRS-007) write to the repository, so they run in their own project, `crs-exchange`, after the
others and on one worker, and each deletes the RTSTRUCT series it created. CRS-010 and CRS-015 are in
`e2e/crs/system-access.spec.ts`; the second connects to the machine's own non-loopback address and expects
every service to refuse it.

## 5. Test Environment

| Item | Value |
|---|---|
| OS | Ubuntu 24.04 (GitHub Actions `ubuntu-24.04`; Playwright does not support `ubuntu-latest` yet) |
| Browser | Chromium (Playwright 1.59) |
| Node.js | 22 |
| .NET SDK | 10.0.x |
| DICOM repository | Orthanc 26.12.0 (Docker, pinned by digest), seeded with the synthetic phantom series (`pnpm repo:seed`) |
| Screen resolution | 1920×1080 (Playwright default) |

The configuration of a run is fixed by the workflow files, `pnpm-lock.yaml` and the API's `.csproj` files at the
tested commit; the JUnit results of that run (`validate-crs-junit`) are kept with the release baseline.

## 6. Acceptance Criteria

- All Test-CRS tests PASS
- No CRS or UC functional item is uncovered in the DHF traceability report
- Any open anomalies are documented as CR items, assessed for clinical risk, and
  accepted by a qualified reviewer before release

## 7. Anomaly Management

Validation anomalies are documented as CR items. Each anomaly is assessed for:
- Clinical impact and patient safety implications
- Whether the anomaly constitutes a safety hazard (triggers RISK item creation)
- Disposition: fix before release, defer with documented justification, or accept as
  known limitation with risk assessment

## 8. Adding a New Validation Test

1. Implement the Playwright test in `apps/client/e2e/crs/` with the `@links:CRS-xxx` annotation
2. On CI pass, `verify tests` shows the CRS/UC requirement as covered
