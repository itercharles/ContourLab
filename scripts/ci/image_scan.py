#!/usr/bin/env python3
"""Scan the runtime container images for known vulnerabilities with Trivy (CR-044).

osv.dev has no container ecosystem, so `medharness verify soup` cannot scan the images. This script runs
Trivy on the images the deployed system uses (the last stage of each Dockerfile and the images of
docker-compose.yml), counts the CRITICAL and HIGH findings and prints a table per image. A finding is
accepted when its id is under `accepted_vulns` of the image's SOUP item. The build-stage images are not scanned.

Both severities are reported. With --enforce, an unaccepted CRITICAL finding that has a fixed version fails the
run (CR-045); HIGH findings and findings without a fix are reported and do not fail it. Without --enforce the
script only reports and exits 0. An image with no Trivy output is always an error, never zero findings.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

# Pinned by tag and digest, like every image the project runs. The tag and digest must name the same release.
TRIVY_IMAGE = "aquasec/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36"
REPORTED = ("CRITICAL", "HIGH")
GATE = ("CRITICAL",)  # the severities that fail the build when they have a fix and are not accepted

DOCKERFILES = ("apps/api/Dockerfile", "apps/client/Dockerfile")
COMPOSE = "docker-compose.yml"


def runtime_images(root: Path) -> list[str]:
    """The image references of the delivered system: last FROM of each Dockerfile, every compose image."""
    refs: list[str] = []
    for name in DOCKERFILES:
        froms = re.findall(r"^FROM\s+(\S+)", (root / name).read_text(encoding="utf-8"), re.MULTILINE)
        if not froms:
            raise ValueError(f"{name}: no FROM line")
        refs.append(froms[-1])
    refs += re.findall(r"^\s*image:\s*(\S+)", (root / COMPOSE).read_text(encoding="utf-8"), re.MULTILINE)
    return list(dict.fromkeys(refs))


def soup_item_for(ref: str, items: list[dict]) -> dict | None:
    """The SOUP item whose name and version name this image reference (the name may carry a description)."""
    for item in items:
        name = str(item.get("name", "")).split()
        if name and f"{name[0]}:{item.get('version', '')}" == ref:
            return item
    return None


def accepted_ids(item: dict | None) -> set[str]:
    return {a["id"] for a in (item or {}).get("accepted_vulns") or [] if a.get("id")}


def classify(report: dict, accepted: set[str]) -> dict:
    """Count the CRITICAL and HIGH findings of one Trivy report by fixable and accepted; only GATE severities block."""
    counts = {sev: {"fixable": 0, "unfixed": 0, "accepted": 0} for sev in REPORTED}
    blocking: list[str] = []
    for result in report.get("Results") or []:
        for vuln in result.get("Vulnerabilities") or []:
            sev = vuln.get("Severity")
            if sev not in counts:
                continue
            if vuln.get("VulnerabilityID") in accepted:
                counts[sev]["accepted"] += 1
            elif vuln.get("FixedVersion"):
                counts[sev]["fixable"] += 1
                if sev in GATE:
                    blocking.append(f"{vuln.get('VulnerabilityID')} {vuln.get('PkgName')} {vuln.get('InstalledVersion')}"
                                    f" -> {vuln.get('FixedVersion')} ({sev})")
            else:
                counts[sev]["unfixed"] += 1
    return {"counts": counts, "blocking": blocking}


def summary_table(rows: list[tuple[str, dict]]) -> str:
    lines = ["| Image | Severity | Fixable, not accepted | No fix yet | Accepted |", "|---|---|---|---|---|"]
    for ref, result in rows:
        for sev in REPORTED:
            c = result["counts"][sev]
            lines.append(f"| `{ref}` | {sev} | {c['fixable']} | {c['unfixed']} | {c['accepted']} |")
    lines += ["", f"Only {' and '.join(GATE)} findings that have a fix and are not accepted fail the build;"
              " the other rows are information."]
    return "\n".join(lines)


def soup_items(medharness: str = "medharness") -> list[dict]:
    out = subprocess.run([medharness, "--dhf", "DHF", "item", "list", "--type", "SOUP"],
                         capture_output=True, text=True, check=True).stdout
    return [json.loads(line) for line in out.splitlines() if line.startswith("{")]


def scan(ref: str) -> dict:
    proc = subprocess.run(
        ["docker", "run", "--rm", TRIVY_IMAGE, "image", "--quiet", "--image-src", "remote", "--format", "json", ref],
        capture_output=True, text=True,
    )
    if proc.returncode != 0 or not proc.stdout.strip():
        raise RuntimeError(f"Trivy produced no report for {ref} (exit {proc.returncode}): {proc.stderr.strip()[-300:]}")
    return json.loads(proc.stdout)


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--report-dir", type=Path, default=Path("image-scan-report"))
    parser.add_argument("--enforce", action="store_true", help="fail on an unaccepted CRITICAL with a fix")
    args = parser.parse_args(argv)

    root = Path(__file__).resolve().parents[2]
    items = soup_items()
    args.report_dir.mkdir(parents=True, exist_ok=True)
    rows: list[tuple[str, dict]] = []
    try:
        for ref in runtime_images(root):
            item = soup_item_for(ref, items)
            if item is None:
                raise RuntimeError(f"{ref} has no SOUP item with that name and version")
            report = scan(ref)
            (args.report_dir / (re.sub(r"[^A-Za-z0-9._-]", "_", ref)[:120] + ".json")).write_text(json.dumps(report))
            rows.append((ref, classify(report, accepted_ids(item))))
    except (RuntimeError, ValueError, OSError, subprocess.CalledProcessError) as exc:
        print(f"image_scan: {exc}", file=sys.stderr)
        return 1

    table = summary_table(rows)
    print(table)
    (args.report_dir / "summary.md").write_text(table + "\n")
    blocking = [line for _, result in rows for line in result["blocking"]]
    mode = "enforced" if args.enforce else "not enforced"
    print(f"\n{len(blocking)} unaccepted {' or '.join(GATE)} finding(s) with a fix ({mode}).")
    for line in blocking:
        print(f"  {line}")
    return 1 if args.enforce and blocking else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
