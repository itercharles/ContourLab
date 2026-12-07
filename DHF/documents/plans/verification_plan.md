# Software Verification Plan

**Standard:** IEC 62304:2006+AMD1:2015 §5.5–5.7
**Status:** Active

## 1. Introduction

This document defines the verification strategy for ContourLab. Verification confirms that
software units and the integrated system satisfy their specified requirements. It does not
confirm that those requirements satisfy user needs — that is addressed in the Validation Plan.

Verification is performed at three levels corresponding to the DHF item hierarchy:

| Level | DHF items verified | Test type | CI phase |
|---|---|---|---|
| Software unit | SRS | Test-SRS (Vitest `@links`) | `verify-srs` |
| Software system | SYS | Test-SYS (Playwright) | `verify-sys` |
| Architecture | SYSARCH | Review + traceability check | CI Phase 2 |

## 2. Scope

All SRS and SYS items in ContourLab DHF are in scope for verification. Items with
`category: Maintainability` or `category: Change Control` are exempt from the
functional traceability requirement but must still be reviewed.

## 3. Verification Tasks and Acceptance Criteria

| Deliverable | Verification Task | Acceptance Criteria | Milestone |
|---|---|---|---|
| SRS items | Automated Test-SRS suite (Vitest `@links`) | All linked tests PASS; 100% SRS functional coverage | Before release |
| SYS items | Automated Test-SYS suite (Playwright) | All linked tests PASS; 100% SYS functional coverage | Before release |
| SYSARCH items | Architecture review + DHF traceability check | All SYS items covered by SYSARCH | Before Phase B |
| SWDD items | Design review + linked Test-SRS passing | All SWDD items traceable to passing SRS tests | Before integration |

## 4. Test-SRS — Software Requirement Verification

**Standard reference:** IEC 62304 §5.5–5.6

**Tooling:** Vitest with `verification-reporter`

**Annotation syntax:**
```typescript
describe('contour overlay registration @links:SRS-012', () => {
  it('keeps the overlay registered after a zoom', () => { ... })
})
```

**Artifact:** `verify-srs-junit` (JUnit XML, uploaded on every CI run)

**Traceability:** the `@links:SRS-xxx` annotation in the test name is the link to the requirement; the
JUnit file of the CI run is the evidence, and `verify tests` reads it. The API's xunit tests run in the
Release configuration that ships (`verify-srs-api-junit`).

**Acceptance:** All annotated tests PASS; no SRS functional item is uncovered in the
traceability report.

## 5. Test-SYS — System Requirement Verification

**Standard reference:** IEC 62304 §5.7, IEC 82304-1 §6.2

**Tooling:** Playwright, running against the full stack (frontend + API + Orthanc)

**Test location:** `apps/client/e2e/sys/`

**Annotation syntax:**
```typescript
test('DICOM series loads within 5 seconds @links:SYS-004', async ({ page }) => { ... })
```

**Artifact:** `verify-sys-junit` (JUnit XML, uploaded on every CI run)

**Acceptance:** All annotated tests PASS; no SYS functional item is uncovered.

## 6. Architecture Verification

SYSARCH items are verified by:

1. Traceability check: every SYS item must be linked to at least one SYSARCH item
   (`medharness --dhf DHF dhf validate traceability` in CI Phase 2)
2. Architecture review: SYSARCH items reviewed at each significant architecture change
   via PR review in ContourLab DHF

## 7. Anomaly Management

Verification anomalies (test failures, traceability gaps) are documented as CR items
in ContourLab DHF and resolved before release. The traceability report (`dhf-traceability-report`
artifact) records the state of all coverage at each main-branch build.

## 8. Verification Environment

| Item | Value |
|---|---|
| OS | Ubuntu: `ubuntu-latest` for build and unit jobs, `ubuntu-24.04` for the Playwright jobs (GitHub Actions) |
| Browser | Chromium (Playwright default) |
| Node.js | 22 |
| .NET SDK | 10.0.x |
| DICOM repository | Orthanc 26.11.1 (Docker, pinned by digest, no authentication) |
| Test runner | Vitest 4 (Test-SRS), xunit 2.9 (API, Release configuration), Playwright 1.59 (Test-SYS) |

The versions in effect for a run are those pinned in `pnpm-lock.yaml`, the API's `.csproj` files and the
workflow files at the tested commit; the release baseline keeps the JUnit results of that run.

## 9. Adding a New Verification Test

1. Implement the test with the `@links:SRS-xxx` annotation (`@testing:Tn` for a numbered test point)
2. On CI pass, `verify tests` shows the requirement as covered
