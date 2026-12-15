# Design Review: CR-068

**Verdict:** Needs Revision

## Summary
CR-068 is a documentation-only follow-up of CR-064. It rewrites the intended use, intended users and
foreseeable misuse in the risk management plan, does the same for the intended use, intended users and
§4 scenario table in the validation plan, and adds IEC 62083 and IEC 61217 to the development plan's
standards row. The development plan also gains a phased applicability sentence and a RISK-012 sentence
in §1.1. The only changed DHF item is CR-068 itself, which is right because no requirement's meaning
changes. The round-2 issue is resolved. **Intended users** is now named by workflow and covers the
radiation therapist (UC-001, UC-005) as well as the physicist (UC-007, CRS-016). The Assumptions entry
matches it, and UC-001 and UC-005 are now in `reviewed_items` and `unchanged` with reasons that hold.
The round-2 advisories are also taken up. Step 4 now greps short anchors and then has the reader read
§2 in full. The risk plan header keeps the parenthetical wording for IEC 62083.

Two points in the implementation notes still need a small fix before handoff:
- The new development plan text conflicts with the step 4 verification grep.
- The IEC 61217 entry relies on CR-067, which is not on main.

## Repetition
| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| — | No CRS, SYS or SRS item is created or updated by CR-068, so there is no sentence or test point to assess. | n/a |

## Issues
- [ ] `CR-068`: in `implementation_notes`, the development plan change puts "IEC 61217 (radiotherapy
  coordinates, used for beam geometry since CR-067)" into `development_plan.md` §4. Implementation
  step 4 then requires `grep -rn "beam geometry\|..." DHF/documents/plans` to return nothing. If the
  implementer follows the notes literally, the grep matches the new development plan line, and step 4
  cannot pass. Fix one of the two:
  - Reword the IEC 61217 parenthetical, for example "radiotherapy coordinates, used to place beams on
    the planar views".
  - Limit the step 4 grep to `risk_management_plan.md` and `validation_plan.md`.
- [ ] `CR-068`: the IEC 61217 justification relies on CR-067. The Assumptions entry says "CR-067
  already places beams by its coordinate systems", and the development plan text says "since CR-067".
  CR-067 is not on main: PR #339 is open, and CR-067 is absent from this branch's DHF. If CR-068 merges
  first, the development plan cites a capability and a CR that main does not have. State the order in
  the notes ("merge after CR-067; rebase before implementing"). If CR-068 should be independent of
  CR-067, justify IEC 61217 by what is on main instead: CR-066 already shows the plan's beams, with
  their DICOM gantry, collimator and couch angles (`PlanSummary.tsx`). DICOM defines those angles in
  IEC 61217 coordinates.

## Advisories (non-blocking)
- Intended users: "Radiation therapists, radiation oncologists and dosimetrists view images and contour
  structures (UC-001 to UC-005)" is broader than the use cases. UC-002 (Draw Manual Contours) and
  UC-004 (Exchange RTSTRUCT) name only "Physician / Dosimetrist". The therapist appears in UC-001,
  UC-003 and UC-005 only. A group-level intended-users line can carry this, and it no longer
  contradicts any UC. If you want it exact, write "view images and review structures" for the
  therapist and "contour" for oncologists and dosimetrists. UC-006 also names an Administrator, for
  release notes only. Leaving that role out of the clinical intended users is reasonable.
- Validation plan §3: the annotation example `@links:CRS-003,UC-007` is now misleading. CRS-003 is
  structure quality, and UC-007 is dose review. The CR does not touch §3, so this is out of scope.
  The implementer may fix it while editing the file, or leave it.
- Harness: the review prompt refers to a "Neighbourhood of the Changed Items" section, but
  `build plan --review --prompt` printed none. The neighbourhood was rebuilt by hand from the UC and CRS
  items: UC-001..007 actors, CRS user groups, and `derives_from`. No omission or overlap was found. The
  scenario table rows still match the UC→CRS links. The dimension verdicts and `unchanged` reasons hold.
