# CR-107 Implementation Plan

Upgrade the Orthanc image to 26.12.0 and assess the new findings of the image scan.

## Current State
- The scan fails on three CRITICAL findings that the vulnerability database now lists for image 26.11.1. A failed scan on `main` holds back the deploy.
- SOUP-038 accepts 18 other findings until an image with newer kernel headers exists (CR-055). 26.12.0 is that image.

## Changes Required
- `docker-compose.yml`, `docker-compose.deploy.yml`, `DHF/config/soup-sources.yaml`, `SOUP-038`: the version and digest of 26.12.0.
- `SOUP-038`: remove the 18 acceptances, add CVE-2026-139281, CVE-2026-99590 and CVE-2026-99676 with their rationale.
- `docs/local_development.md`, the validation plan and the verification plan: the version.

## Evidence
On a scratch volume with the 90 phantom instances, the files of all instances compared by checksum:

| Step | Image | Database version | Instances | Files |
|---|---|---|---|---|
| Write | 26.11.1 | 6 | 90 | reference |
| Upgrade | 26.12.0 | 6 | 90 | identical |
| Go back | 26.11.1 | 6 | 90 | identical |

## Edge Cases & Constraints
- The deploy recreates the container that holds the data. `backup-orthanc.sh` runs first, and the deploy stops if it fails.
- The three findings stay in the new image too. The package holds headers only; the flaws are in the kernel of the host.

## Tests
CI: image scan, real-DICOM end-to-end tests, smoke check. Locally: the scan script, the backup, SOUP source and contract tests.
