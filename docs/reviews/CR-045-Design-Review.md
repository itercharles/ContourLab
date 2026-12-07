# Design Review: CR-045

**Verdict:** Approved

## Summary
Round 2, after the revision in a739f1d. The CR upgrades the nginx and Orthanc runtime images, makes the Trivy scan fail the build on an unaccepted CRITICAL finding that has a fixed version, and re-assesses RISK-010 and RISK-011. It changes only SOUP-038, SOUP-040 and SOUP-041. All eight issues of round 1 are resolved. The notes now name the stale comment block (lines 400-405 of ci-pipeline.yml, confirmed), the docstring, help text, closing line and mode word of image_scan.py, and the existing tests that stop being true. They give the exact maintenance_plan.md replacement and the exact old-version lines (verification_plan.md:97, validation_plan.md:68, local_development.md:118, all confirmed by grep). RISK-010 and RCM-010 have `unchanged` reasons backed by the code (docker/orthanc/orthanc.json mounted by both compose files, ports on 127.0.0.1 only). The deploy cost is recorded and the owner's acceptance is stated; the deploy workflow does run only on a successful push-triggered CI run, as the notes say. Step 1 now re-scans the final digests and stops on a fixable CRITICAL. The plan is concrete, ordered and complete enough to implement.

## Repetition
The CR created and updated no CRS, SYS or SRS item, so the table is empty.

| Item | Sentence or test point | adds / repeats |
|------|----------|----------------|
| none | no CRS, SYS or SRS created or updated | not applicable |

## Issues
No issues found.

Optional wording nit, not blocking: in Edge Cases, the first bullet ends "Then take a newer digest of the same tag or accept the id..." without saying "when the build is red"; say so when implementing.
