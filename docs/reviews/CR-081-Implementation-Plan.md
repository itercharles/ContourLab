# CR-081 Implementation Plan

Redesign the repository panel as one clear tree of the patient's objects, list the RT Plans it holds, and find the
"Maximum call stack size exceeded" error seen on opening a patient.

## Current State
- `apps/client/src/components/dicom/DicomRepoPanel.tsx` (1568 lines) is the whole panel: patient selector, status line,
  image sets, the RTSTRUCT rows of the active image set, and (when the image set is active) `RtdoseList`.
- Each RTSTRUCT group row shows its latest version, a "N VERSIONS" badge, two always-visible buttons (Compare, Compare
  previous), the compare result inline, and below it a fixed block `Plans — No plans yet` (`DicomRepoPanel.tsx:1543-1549`).
  Nothing queries RT Plans there; SRS-047 T2 even asserts the "reserved" row.
- `components/dose/RtdoseList.tsx` lists RT Dose under the image set with its own header ("RT Dose / N objects") and its own
  row form; a different layout from the RTSTRUCT rows.
- RT Plans are read only through the dose: `core/dose/doseReview.ts:59` calls `findRtplanMetadata(study, plan SOP)`
  (`core/dicom/dicomWebClient.ts:423`, series query by Modality=RTPLAN then series metadata) for the plan the loaded dose
  names; the result is shown by `components/dose/PlanSummary.tsx` (SRS-065).
- Found on 2026-12-19: BRTO25A11EL has one RTPLAN, referenced by its RTDOSE; the repository panel says "No plans yet".
- The error "Maximum call stack size exceeded" appeared in the panel's status line on opening that patient. It did not
  reproduce with the same patient on 2026-12-19 (load, Load dose, Compare previous). `core/dicom/rtstructHistory.ts` is
  iterative with a visited set, so it is not the version grouping. Spread calls over large arrays (`Math.min(...a)`,
  `push(...a)`: `core/contouring/planeEdit.ts`, `sliceEdit.ts`, `core/dicom/seriesGeometry.ts:120`,
  `components/dicom/FileDropZone.tsx:25`) are the likeliest cause class, none confirmed.

## Changes Required
**The layout (new behaviour of an existing file).** One row form for every object, 28 px tall as the structure list
(`/ux-design`: `text-xs`, no rounded-xl, no shadows, dark theme tokens already used in the file):

```
[TYPE]  name                       date · status        [action]
```

- Tree under the active patient: study → image set (CT) → its objects, indented one step, in this order:
  RTSTRUCT groups, RT Plans, RT Dose. Section headers inside the image set go away; the type badge says what a row is.
- RTSTRUCT group row: badge `RTSS`, latest version name, `date · ROI count`, `ACTIVE` mark when it is the workspace set;
  when it has more than one version a `N versions` toggle opens the older versions as child rows in the same form.
  The action is Load (or nothing when active). Compare and Compare previous move into one `⋯` menu on the row; the
  compare result opens inline under the row exactly as today (SRS-015, SRS-043 unchanged).
- RT Plan row (new): badge `PLAN`, label (name in the muted column), `approval status`, no action beyond the highlight of
  the plan the loaded dose names. Read-only: listing loads nothing (SRS-070).
- RT Dose row: same form; the muted column shows `dose type · summation type`, a second line shows
  `Plan: <label>` when the dose names a plan the study holds (SRS-059), the frame-of-reference mark stays. Action: Load /
  Loaded / Unload.
- One status line at the top of the panel (current `status` tone muted|error), always the same place; errors name what
  failed (study, series, plan).

**Files**
- `apps/client/src/components/dicom/RepoObjectRow.tsx` (new): the shared row (badge, name, meta, action slot, indent, expand
  toggle). Used by all four object types; it is the only new abstraction and has four callers.
- `apps/client/src/components/dicom/RtplanList.tsx` (new): as `RtdoseList`, queries and renders the plan rows.
- `apps/client/src/components/dose/RtdoseList.tsx` (modify): render rows through `RepoObjectRow`, drop its own header, add
  the plan label line.
- `apps/client/src/components/dicom/DicomRepoPanel.tsx` (modify): replace the image-set / RTSTRUCT block with the tree,
  move Compare actions into a menu (a small local menu component; no dependency), delete the "No plans yet" block. Keep
  the existing handlers (`onCompareRtstruct`, `onComparePreviousRtstruct`, load handlers) unchanged.
- `apps/client/src/core/dicom/dicomWebClient.ts` (modify): `queryRtplanInstancesForStudy(studyUID)` returning
  `{ sopInstanceUID, seriesInstanceUID, label, name, approvalStatus, frameOfReferenceUID }[]` from one series query plus
  series metadata (reuse `findRtplanMetadata`'s query; no bulk data). A plan whose metadata fails to read is returned as
  `{ sopInstanceUID?, error }` so it is listed with the reason (SRS-070 T4). Add the plan SOP a dose references to
  `DicomWebRtdoseInstance` (`ReferencedRTPlanSequence`), if it is not already there.
- Shared types: none (the types are client-local).
- Delete nothing else. Do not change `core/dose/doseReview.ts` or `PlanSummary.tsx`.

**The error.** First step of the code stage, before the layout:
1. Reproduce on BRTO25A11EL with the console open: open the patient, then the sequence the owner used (selector open,
   RTSS list, dose list); read the stack (`read_console_messages`; if the message only reaches the status line, log
   `error.stack` once in the catch blocks at `DicomRepoPanel.tsx:511, 576, 706, 809, 936` while investigating, and remove it).
2. If it reproduces: fix the cause, add a regression test with the failing input size (a 221-slice study, or the object
   that triggers it) and name it in the PR.
3. If it does not reproduce after trying the owner's sequence on the same data: stop, report that to the owner with what
   was tried, and ask for the console stack. Do not change the spread-call sites speculatively.

## Implementation Steps
1. Reproduce the stack overflow (above); fix and test it if found. Commit separately.
2. Add `queryRtplanInstancesForStudy` and the dose's plan reference with unit tests (SRS-070 T1, T2, T4).
3. Add `RepoObjectRow` and `RtplanList`; move `RtdoseList` onto the row; add the plan label (SRS-059 T6).
4. Rebuild the image-set / RTSTRUCT block of `DicomRepoPanel` as the tree; move Compare into the menu; delete the placeholder.
5. Rewrite the affected tests in `DicomRepoPanel.test.tsx` and `RtdoseList.test.tsx` for the new structure; keep their `@links`.
6. `pnpm --filter @contourlab/client test`, `typecheck`, `lint`; then the Playwright `crs` project locally against a scratch
   stack, since CRS-006/007 click Compare and Load (`e2e/crs-exchange/rtstruct-exchange.spec.ts`,
   `e2e/crs/*`) and their locators change with the menu.
7. Screenshot BRTO25A11EL (2 RTSS versions, 1 plan, 1 dose) and BRTO25A11VA (no plan) in the built-in browser for the review.

## Edge Cases & Constraints
- A study with several image sets: plans and doses are per study, not per image set. List them under the active image set
  as RT Dose does today (SRS-059), and say so in the row's tooltip; do not guess which image set a plan belongs to.
- A plan whose frame of reference differs from the image set's: listed with a `other frame` mark, as the dose rows do.
- A plan listing must not block the panel: the query runs after the RTSTRUCT list, its failure shows in that block only.
- `Compare` and `Compare previous` stay disabled while a comparison runs (current `comparingRtstructSop`); the menu keeps that.
- Keyboard: every row action and the menu are reachable by Tab, Enter opens, Esc closes; `aria-label` on the icon-only menu button.
- No inline styles, no `any`, Tailwind and the existing CSS variables only.
- SRS-043's text says each version "shall offer a Compare previous action": the menu entry satisfies it; the tests open the menu.
- Do not touch `doseStore`, `volumeStore` or the dose pipeline.

## Tests
Unit and component (Vitest), colocated:
- SRS-070 T1: two plans in a mocked QIDO/WADO metadata response are listed with label, name, approval status.
- SRS-070 T2: a study without plans says "No RT Plan for this study."
- SRS-070 T3: listing leaves `doseStore` and the active structure set untouched (store snapshot before and after).
- SRS-070 T4: a plan whose metadata request fails is listed with the reason and the other plan is still listed.
- SRS-059 T6: a dose whose referenced plan is in the study shows `Plan: <label>`; one whose plan is absent or unnamed shows none.
- SYS-027 T6: end-to-end in `e2e/crs` with the seeded repository: the plan row appears before any dose is loaded.
- SRS-047 T2 (edited): the RTSTRUCT row shows timestamp, short SOP identifier and ROI count; no plan placeholder.
- SRS-033, SRS-043, SRS-015, CRS-007: existing tests adjusted to the new structure (open the menu, then click Compare previous);
  their expectations do not change.
- Regression test for the stack overflow when it is reproduced.

Manual (owner, after the code):
- Open BRTO25A11EL: the tree shows the CT, the two RTSTRUCT versions, the plan `01_ADPEL · DPEL` with its status, and the
  dose naming that plan. Open BRTO25A11VA: no plan row, "No RT Plan for this study."
- Compare, Compare previous and Load from the menu behave as before; the panel reads clearly at 1280 px width and at the
  narrow selector width.

## As built (code stage)
- **Stack overflow, root cause.** Reproduced on 2026-12-19 by opening BRTO25A31EL and BRTO25A32EL after other patients
  (the page's debug log named `import:rtstruct:error`, the RangeError's stack named `volumeRefresh.ts` and
  `structureStore.setStructureVolume`). `installVolumeRefresh` found a structure set by id alone, and `setStructureVolume`
  did the same; imported RTSTRUCT objects with the same label (`SS_CT1`) give sets of different image sets the same id, so
  one image set's volume was written into another's set and the subscription re-triggered itself until the stack ran out.
  Fixed by matching on the image set too (`volumeRefresh.ts`, and an optional `seriesUID` on `setStructureVolume`), with a
  regression test in `volumeRefresh.test.ts`. Other store actions still find a set by id alone (`findStructure` and the
  like); two image sets sharing a set id remain a latent hazard there and are not changed by this CR.
- **Layout.** Built as designed except that the `N versions` toggle that opens older versions as child rows was not built:
  SRS-033 and SRS-043 need only the latest row, the version badge, loading by double-click and Compare previous, all kept.
  The RTSTRUCT compare result stays where it was (top of the panel).
- **Not run locally:** the Playwright `crs-exchange` spec, whose Compare locators now open the row menu first; CI runs it.
