# CR-105 Implementation Plan

Update the nginx and ASP.NET base images, and settle whether HIGH findings block the build.

## Current State
Scanned with the Trivy version pinned in `scripts/ci/image_scan.py`, on 2026-12-24:

| Image | Pinned now | HIGH with a fix | Current image of the tag | HIGH with a fix |
|---|---|---|---|---|
| ASP.NET (API) | 10.0.15 | 12 | 10.0.16 | 0 |
| nginx (client) | 1.30.8 | 19 | 1.30.9 | 9 (busybox) |

No image has a CRITICAL finding.

## Changes Required
- `apps/api/Dockerfile` and `SOUP-040`: the digest of 10.0.16.
- `apps/client/Dockerfile` and `SOUP-041`: the digest of 1.30.9.
- `DHF/config/soup-sources.yaml`: both digests, which `verify soup` compares with the SOUP items.

## Decision on HIGH findings (follow-up of CR-045)
The build stays blocked on CRITICAL findings with a fix. HIGH findings stay reported.
- The 9 findings left in nginx are fixed in Alpine but not in the upstream image. Blocking would stop every unrelated pull request, and the only way out would be to accept findings one by one.
- Upgrading packages while building would remove them, but the image would then change from build to build, which the digest pin prevents on purpose.
- The count is in the summary of every CI run. Moving the digest, as here, is the way to act on it.

## Edge Cases & Constraints
- Orthanc is not changed. It holds the data, so its upgrade needs a backup and its own CR.
- The SDK and Node images of the build stages are not in the deployed containers and stay.

## Tests
- Both images were built under scratch names and started together: `/` and `/api/health` through nginx answer 200, and `/orthanc/` is not proxied.
- CI: smoke check, end-to-end tests and image scan.
