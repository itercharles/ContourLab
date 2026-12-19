# CR-084 Implementation Plan

Repository panel as a quiet list with a selection inspector, and a Load plan action. The visual design is design **B**
("quiet list + selection inspector") of the Claude Design canvas
<https://claude.ai/artifact/JnWdS792vMTDsg5v8jCChk>, made on 2026-12-19 from the live panel (alternatives A: actions in the
row, C: four workspace slots, were not chosen). The canvas needs a sign-in; this plan states the design in words.

## Current State
- `components/dicom/DicomRepoPanel.tsx` (about 1600 lines): patient selector, status line, then per study an image-set row
  (CT) with a `+`/`-` toggle, section headers "Structure Sets / RTSS", "RT Plans", "RT Dose", and the object rows built by
  `RepoObjectRow` (CR-081): a type badge, a name, a wrapped meta line (date, SOP tail, ROI count, "Active in workspace"),
  state badges (ACTIVE, N VERSIONS) and a `⋯` menu with Compare and Compare previous. The compare result renders at the top
  of the panel (`RtstructCompareSummary`).
- `components/dicom/RtplanList.tsx` lists plans (label, name, approval status) with no action; `components/dose/RtdoseList.tsx`
  lists doses with Load, Use as second dose, LOADED/SECOND marks, named by description or raw UID.
- A plan exists only as part of a dose: `core/store/doseStore.ts` holds `plan: PlanState | null` beside `grid`, resets it
  when the dose is replaced or cleared; `core/dose/doseReview.ts` `loadPlanForDose` reads it; `components/dose/DosePanel.tsx`
  returns null without a grid; beams on the views come from that plan (SYS-028).
- Seen on the live panel (BRTO25A11EL): five header bands for four objects with a count that disagrees ("2 objects" over
  one RTSS row); "Active" shown as badge, bar and text; the RTSS line wrapping to three lines; uneven actions; dose named
  by UID; compare result far from its row.

## Changes Required
**Layout (modify `DicomRepoPanel.tsx`, rewrite `RepoObjectRow.tsx`).**
- Header: patient and a single status line only; the "N studies · N images · N RTSS" strip and section header bands go.
- Tree, indentation by level, one 28 px line per object, in this form: `[state mark] [type tag] name · one fact`.
  - Study line (quiet, not selectable): description and date.
  - CT image set: name, `221 inst`; loaded state mark.
  - RTSS (one line per version history): name, the version count (`3 versions`) as its one fact; ACTIVE shown once as the
    blue dot and bar; the line never wraps (truncate).
  - Plan: label, approval status as the one fact (`UNAPPROVED` with a ⚠ mark); the plan whose summary is shown carries the
    state mark.
  - Dose: under the plan it references when that plan is listed, otherwise directly under the CT; named by description,
    else the fallback `Dose <date> <summation type>` (never the raw UID in the line; the UID is in the inspector); a second
    dose gets a hollow ring and the word `second`.
- State marks: `●` loaded or active (blue), `○` second dose (hollow ring), `⚠` caution (unapproved, other frame of
  reference, incomplete) and `⊗` cannot be used, each with a word in the fact column, never colour alone.
- Remove the `+`/`-` expand toggle: the tree shows the active image set expanded and the others collapsed to one line; a
  click on a collapsed image set row selects it, Enter or double-click loads it.
- Selected row (click or arrow keys) shows its main action at the right of the line: CT `Load`, RTSS `Load`, plan
  `Load plan`, dose `Load` (and `Use as second dose` in the inspector). Unselected rows show no buttons. Enter or
  double-click runs the main action; Esc clears the selection.

**Inspector (new `components/dicom/RepoInspector.tsx`).** A fixed area at the bottom of the panel (max 40 % of its height,
scrolls inside) for the selected object: full name, date and time, SOP and series identifiers (short with copy-title),
ROI count, dose type and summation type, frame-of-reference mark and reason, the version history of an RTSS (newest first,
each with Load and Compare previous) and every action as a labelled button (Load, Compare with active, Compare previous,
Load plan, Use as second dose, Unload). The RTSS compare result (`RtstructCompareSummary`) renders here under the object
it describes, not at the top; its text and rows are unchanged (SRS-015, SRS-043). With nothing selected it shows the
loaded workspace in one line each: image set, structure set, plan, dose.

**Load plan.**
- `core/dose/doseReview.ts`: new `loadPlan(instance)` that reads the plan's series metadata (`findRtplanMetadata` by SOP),
  checks the plan's frame of reference against the active image set's (`parseRtplanMetadata(dataset, imageFrameOfReferenceUID)`)
  and sets the plan in the store with `setPlan` and a marker that it was loaded on its own; refuses (with the reason) a
  plan that cannot be read or whose frame differs. `loadPlanForDose` keeps working: loading a dose that names the shown
  plan keeps it (compare SOP UIDs), one naming another replaces it.
- `core/store/doseStore.ts`: `plan` is no longer cleared by `setGrid`/`clear` when it was loaded on its own and the dose
  names that plan or no dose is involved; `clear()` for unloading the dose leaves it; a new `unloadPlan()` removes it;
  opening another image set removes both (existing `activeSeriesUID` subscription in `doseReview.ts` extended).
- `components/dose/DosePanel.tsx`: render the plan section when `plan` exists even if `grid` is null (header "Plan",
  `Unload plan`); the dose sections stay hidden without a dose. `PlanSummary.tsx` unchanged; the "take a prescription dose
  as the reference" action is withheld with the reason "no dose is loaded".
- Beams (SYS-028/SRS-066): drawn from `plan` as today; no change to the projection code beyond not requiring a dose.

**Keyboard.** The tree is one tab stop (`role="tree"`, rows `role="treeitem"`, `aria-selected`, `aria-expanded` for
image sets); Up/Down move, Left/Right collapse/expand an image set, Enter or double-click the main action, Esc clears the
selection, `Ctrl+K`-style focus stays as is. Every icon-only control keeps an `aria-label`; focus ring
`focus-visible:ring-2 ring-blue-500`.

**Files.** Modify: `DicomRepoPanel.tsx`, `RepoObjectRow.tsx` (rewritten to the one-line form), `RtplanList.tsx`,
`dose/RtdoseList.tsx`, `dose/DosePanel.tsx`, `core/store/doseStore.ts`, `core/dose/doseReview.ts`. New:
`RepoInspector.tsx`. Delete nothing. Tests follow each file. Shared types: none.

## Implementation Steps
1. `doseStore`/`doseReview`: `loadPlan`, `unloadPlan`, plan kept with a dose that names it, removed with the image set;
   unit tests for SRS-071 T2, T3, T4, T5 and SRS-065 T1 (changed clause).
2. `DosePanel`: plan section without a dose; test SRS-071 T1 and T5 at component level.
3. Rewrite `RepoObjectRow` to the one-line form with state marks; update its callers; test the marks and the fallback dose name.
4. Build the tree, selection and keyboard in `DicomRepoPanel`; move the compare result into the inspector; add `RepoInspector`.
5. Update `DicomRepoPanel.test.tsx` and `RtdoseList.test.tsx` to the new structure; keep each test's `@links` and test point;
   SRS-047 T2 asserts name and timestamp per row and SOP and ROI count for the selected row.
6. `crs-exchange` e2e: Compare now sits in the inspector (select the RTSS row, press the button).
7. Check at 425 px and at the narrow panel width in the built-in browser with BRTO25A11EL and BRTO25A11VA; no line wraps.
8. Client test, typecheck, lint; `verify dhf`, `verify impact`, `verify tests --cr CR-084`.

## Edge Cases & Constraints
- A plan listed but in another frame of reference: `⚠ other frame`, Load plan withheld, the reason in the inspector (SRS-071 T4).
- A plan that cannot be read stays listed as `⊗ cannot be read` with the reason in the inspector and does not hide the others.
- Dose names a plan the study does not hold: no plan line above it; it stays under the CT; inspector says "its plan is not in
  this study".
- Two image sets in one study: plans and doses stay under the active image set only (as SRS-059, SRS-070).
- The plan of a combined (sum/difference) dose is still "no single plan" (`COMBINED_PLAN_REASON`); a plan loaded on its own
  and a sum dose: the sum's reason replaces it for that dose only if the plan was not loaded on its own. Decide in code and
  test it; state it in the PR.
- Replacing the shown plan while a dose with another plan is loaded: the plan section follows the last action (Load plan
  wins until the dose is loaded again); the dose and its numbers are unchanged.
- No modal dialogs; no inline styles; Tailwind and the existing CSS variables only; `text-xs`, rows 28 px, no rounded larger than
  `rounded`, no shadows or gradients.
- `crs` e2e and the Compare locators of `crs-exchange` change; CR-081 (merged) already moved Compare into a menu.

## Tests
Vitest, colocated, with the test point in the name (`@links:SRS-0nn @testing:Tn`):
- SRS-071 T1..T5 (store, DosePanel, panel); SRS-065 T1 (plan kept when loaded on its own and the dose names it, replaced otherwise).
- SRS-047 T2 (row content), SRS-070 T1..T4 (still listed with label, name and status, now one line), SRS-059 T6 (dose under or
  with its plan), SRS-033/043/015 adjusted to select-then-act and the inspector, expectations unchanged.
- SYS-027 T7 (plan alone) and SYS-028 (beams drawn with a plan and no dose) at the component or store level.
- Keyboard: Up/Down, Enter, Esc, Left/Right on an image set.
Manual (owner): load BRTO25A11EL, select the plan and press Load plan with no dose loaded: summary and beams appear; load the
dose that names it: plan stays; open BRTO25A11VA: no plan, one calm line; check nothing wraps at the panel width.

## Design alignment (read from the canvas on 2026-12-19)

The canvas files `Main`, `Spec` and `States` were read in full. They refine the plan above; where they differ, the canvas wins.

- **Header:** `REPOSITORY` label, patient name, `Switch patient`, refresh and close icon buttons (aria-labelled). A 2 px progress bar under it while anything loads.
- **Study line** (26 px, a collapsible row with a chevron, sticky while scrolling): description, date, `N image sets` (or `loading`). Study lines are selectable only to expand or collapse. This replaces the "not selectable" wording above.
- **Object line** (28 px): `[mark] [type tag, 34 px mono] name [fact]`, indentation CT 6 px, RTSS and PLAN 20 px, DOSE 34 px. Loaded rows get a 2 px blue left bar and a dark-blue background; the selected row a 1 px inset blue outline.
- **Facts:** CT `221 slices`; RTSS `N versions` (or `1 version`); PLAN approval word (`Unapproved`, `Approved`), the plan name dimmed after the label (`01_ADPEL DPEL`); DOSE `Physical · plan sum` (dose type · summation type) with the date as its fact. Loaded state replaces the fact: plan `Shown`, dose `Loaded`, second dose `Second dose` with a hollow ring, loading `Loading plan…`. Not the earlier `Dose <date> <type>` fallback.
- **Marks:** `●` blue loaded; `○` ring second dose; spinner while loading; `⚠` yellow (missing predecessor `v3 · v2 missing`, other frame `Other frame`); `⊗` red unreadable (`Unreadable`, name `RT Plan could not be read`).
- **Collapsed image set:** `▸ CT name   88 slices · 2 objects`; `Re-plan` study collapsed shows `1 image set`.
- **Empty:** one muted line under the CT, `No structure set, RT Plan or RT Dose for this study.` (nothing is listed under a section header any more); with a plan missing only: `No RT Plan for this study.`
- **Footer bar** (26 px): hint `↑↓ move · → ← open/close · Enter load · ⋯ / Shift+F10 more`; during a load `Loading 01_ADPEL · Esc cancels`; with many objects `21 objects in 4 studies · Home/End · type to find`. The inspector replaces it while an object is selected.
- **Query error:** inline red line `RT Dose query failed: 502 Bad Gateway` with a `Retry` button, under the objects it concerns.
- **Inspector** (bottom, border-top, `bg-gray-950`): title row `[TYPE] name … [Esc]`; a two-column grid (92 px label column).
  - PLAN: Plan name, Approval (yellow when not approved), Frame of ref. (`Same as CT Series`), RT Dose (`1 · Physical · plan sum`), SOP instance (tail). Buttons `Load plan` (primary) and `Load plan + dose`.
  - Unreadable PLAN: Reason, Series, Effect (`Its dose can still be loaded; no plan summary`); buttons `Retry`, `Copy details`.
  - RTSS: version list newest first (`● v2  date  4 ROI · in workspace`, `○ v1 …`), the compare result (`v2 vs v1  +1 −0 Δ2`, `Clear`, ROI rows with colour swatch, name, change text, `z` position that jumps to the slice), buttons `Compare with v1` and `Compare with workspace` (disabled and `same as workspace` when identical). These are the labels of Compare previous and Compare with active.
  - Nothing selected: the footer hint only.
- **Keyboard:** adds Home/End, type-ahead on names, Shift+Enter on a dose = use as second dose, Shift+F10 opens the `⋯` menu, Esc closes the menu, else clears the selection, else cancels a running load; shortcuts L load, C compare with workspace, P compare previous, R refresh, shown in tooltips. `aria-live=polite` region announces status changes; row `aria-label` e.g. `RT Plan 01_ADPEL, DPEL, unapproved, not loaded`.
- **`Load plan + dose`:** in the canvas, so it is included: it loads the plan, then the dose that names it (one action, two existing loads; no new requirement, covered by SRS-071 T1 and SRS-059).
- **Cancel with Esc** is new relative to the plan: cancelling a running plan or dose load discards its result (the existing "result applies only while still current" guards already do this); no new requirement text, one test.
