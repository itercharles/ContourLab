"""CR-044: the container image scan classifies Trivy findings, reports without failing, and fails when asked.

No network and no Docker: the script's functions run on small Trivy reports written here, and main() on a
scratch copy of the repository with Trivy and medharness replaced.
"""

from __future__ import annotations

import importlib.util
import io
import json
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest import mock

import yaml

import _support as s

SPEC = importlib.util.spec_from_file_location("image_scan", s.REPO / "scripts" / "ci" / "image_scan.py")
image_scan = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(image_scan)


def vuln(vid: str, severity: str, fixed: str | None = "1.2.3", pkg: str = "libx") -> dict:
    return {"VulnerabilityID": vid, "Severity": severity, "PkgName": pkg, "InstalledVersion": "1.0", "FixedVersion": fixed}


def report(*vulns: dict) -> dict:
    return {"Results": [{"Target": "image", "Vulnerabilities": list(vulns)}]}


class Classify(unittest.TestCase):
    def test_a_fixable_critical_is_counted_and_listed_as_unaccepted(self):
        result = image_scan.classify(report(vuln("CVE-1", "CRITICAL")), set())
        self.assertEqual(result["counts"]["CRITICAL"], {"fixable": 1, "unfixed": 0, "accepted": 0})
        self.assertEqual(len(result["blocking"]), 1)
        self.assertIn("CVE-1", result["blocking"][0])

    def test_an_id_under_accepted_vulns_is_accepted_and_not_blocking(self):
        result = image_scan.classify(report(vuln("CVE-1", "HIGH"), vuln("CVE-2", "HIGH")), {"CVE-1"})
        self.assertEqual(result["counts"]["HIGH"], {"fixable": 1, "unfixed": 0, "accepted": 1})
        self.assertEqual(len(result["blocking"]), 1)
        self.assertIn("CVE-2", result["blocking"][0])

    def test_a_high_with_no_fix_is_reported_but_not_blocking(self):
        result = image_scan.classify(report(vuln("CVE-3", "HIGH", fixed=None)), set())
        self.assertEqual(result["counts"]["HIGH"], {"fixable": 0, "unfixed": 1, "accepted": 0})
        self.assertEqual(result["blocking"], [])

    def test_lower_severities_and_an_empty_report_count_nothing(self):
        self.assertEqual(image_scan.classify(report(vuln("CVE-4", "MEDIUM"), vuln("CVE-5", "LOW")), set())["blocking"], [])
        self.assertEqual(image_scan.classify({}, set())["blocking"], [])


class Mapping(unittest.TestCase):
    ITEMS = [
        {"name": "orthancteam/orthanc (Orthanc DICOM server)", "version": "26.1.0@sha256:aa", "accepted_vulns": [{"id": "CVE-9", "rationale": "x"}]},
        {"name": "nginx", "version": "1.27-alpine@sha256:bb"},
    ]

    def test_an_image_maps_to_the_soup_item_with_its_name_and_version(self):
        item = image_scan.soup_item_for("orthancteam/orthanc:26.1.0@sha256:aa", self.ITEMS)
        self.assertEqual(image_scan.accepted_ids(item), {"CVE-9"})
        self.assertEqual(image_scan.accepted_ids(image_scan.soup_item_for("nginx:1.27-alpine@sha256:bb", self.ITEMS)), set())

    def test_an_image_without_an_item_maps_to_nothing(self):
        self.assertIsNone(image_scan.soup_item_for("nginx:1.28@sha256:cc", self.ITEMS))

    def test_the_runtime_images_are_the_last_stage_of_each_dockerfile_and_the_compose_images(self):
        refs = image_scan.runtime_images(s.REPO)
        self.assertEqual(len(refs), 3)
        self.assertTrue(all("@sha256:" in ref for ref in refs))
        self.assertFalse(any("dotnet/sdk" in ref or ref.startswith("node:") for ref in refs))


class Main(unittest.TestCase):
    def run_main(self, trivy_report, *args):
        item = lambda ref: {"name": ref.split(":")[0], "version": ref.split(":", 1)[1], "accepted_vulns": []}
        refs = image_scan.runtime_images(s.REPO)
        with tempfile.TemporaryDirectory() as tmp, \
                mock.patch.object(image_scan, "soup_items", return_value=[item(r) for r in refs]), \
                mock.patch.object(image_scan, "scan", side_effect=trivy_report):
            out, err = io.StringIO(), io.StringIO()
            with redirect_stdout(out), redirect_stderr(err):
                code = image_scan.main(["--report-dir", tmp, *args])
            return code, out.getvalue(), err.getvalue(), sorted(p.name for p in Path(tmp).iterdir())

    def test_without_enforce_a_fixable_critical_is_reported_and_the_run_passes(self):
        code, out, _, files = self.run_main(lambda ref: report(vuln("CVE-1", "CRITICAL")))
        self.assertEqual(code, 0)
        self.assertIn("report only", out)
        self.assertIn("summary.md", files)

    def test_with_enforce_a_fixable_critical_fails_and_a_clean_report_passes(self):
        self.assertEqual(self.run_main(lambda ref: report(vuln("CVE-1", "CRITICAL")), "--enforce")[0], 1)
        self.assertEqual(self.run_main(lambda ref: report(), "--enforce")[0], 0)

    def test_an_image_with_no_trivy_output_is_an_error_not_zero_findings(self):
        def broken(ref):
            raise RuntimeError(f"Trivy produced no report for {ref}")
        code, _, err, _ = self.run_main(broken)
        self.assertEqual(code, 1)
        self.assertIn("no report", err)


class Workflow(unittest.TestCase):
    def test_ci_runs_the_scan_without_enforcing_it_and_keeps_the_report(self):
        doc = yaml.safe_load((s.WORKFLOWS / "ci-pipeline.yml").read_text(encoding="utf-8"))
        steps = doc["jobs"]["verify-images"]["steps"]
        scan = next(step for step in steps if "image_scan.py" in step.get("run", ""))
        self.assertNotIn("--enforce", scan["run"])
        upload = next(step for step in steps if step.get("uses", "").startswith("actions/upload-artifact"))
        self.assertEqual(upload["with"]["name"], "verify-images-report")


if __name__ == "__main__":
    unittest.main()
