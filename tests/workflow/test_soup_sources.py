"""CR-035: the SOUP gate reads every source (soup-sources.yaml), and the API's tests run in Release.

No network: the NuGet script is run on small csproj files, the sources file and the workflow are parsed.
"""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

import _support as s

SCRIPT = s.REPO / "scripts" / "ci" / "nuget_soup_sources.py"
SOURCES = s.REPO / "DHF" / "config" / "soup-sources.yaml"
CSPROJ = ("apps/api/api.csproj", "apps/api.tests/ContourLab.Api.Tests.csproj")


def run_script(*files: str):
    return s.run(["python3", str(SCRIPT), *files], cwd=s.REPO, check=False)


class NugetScript(unittest.TestCase):
    def test_it_prints_one_line_per_package_of_both_projects(self):
        result = run_script(*CSPROJ)
        self.assertEqual(result.returncode, 0, result.stderr)
        rows = [json.loads(line) for line in result.stdout.splitlines()]
        self.assertTrue(rows)
        self.assertEqual({r["ecosystem"] for r in rows}, {"NuGet"})
        names = {r["name"] for r in rows}
        self.assertIn("Microsoft.AspNetCore.OpenApi", names, "the API's package")
        self.assertIn("xunit", names, "the test project's package")

    def test_a_reference_without_a_literal_version_fails(self):
        for version in ('Version="$(XunitVersion)"', 'Version="[1.0,2.0)"', ""):
            with self.subTest(version), tempfile.TemporaryDirectory() as tmp:
                proj = Path(tmp) / "x.csproj"
                proj.write_text(f'<Project><ItemGroup><PackageReference Include="Foo" {version} /></ItemGroup></Project>')
                result = run_script(str(proj))
                self.assertEqual(result.returncode, 1)
                self.assertIn("Foo", result.stderr)

    def test_no_argument_is_a_usage_error(self):
        self.assertEqual(run_script().returncode, 2)


class SourcesFile(unittest.TestCase):
    def sources(self) -> list[dict]:
        return s.yaml.safe_load(SOURCES.read_text(encoding="utf-8"))["sources"]

    def test_it_lists_the_manifests_the_nuget_command_and_the_images(self):
        by_type: dict[str, list[dict]] = {}
        for entry in self.sources():
            by_type.setdefault(entry["type"], []).append(entry)
        self.assertEqual({e["path"] for e in by_type["manifest"]}, {"requirements.txt", "pnpm-lock.yaml"})
        (command,) = by_type["command"]
        for csproj in CSPROJ:
            self.assertIn(csproj, command["run"])
        (manual,) = by_type["manual"]
        self.assertEqual(len(manual["items"]), 6)  # five container images and the image scanner (CR-044)

    def test_every_listed_file_exists_and_every_image_is_pinned_where_it_is_used(self):
        for entry in self.sources():
            if entry["type"] == "manifest":
                self.assertTrue((s.REPO / entry["path"]).is_file(), entry["path"])
        used = "".join(
            (s.REPO / f).read_text(encoding="utf-8")
            for f in ("docker-compose.yml", "docker-compose.deploy.yml", "apps/api/Dockerfile", "apps/client/Dockerfile",
             "scripts/ci/image_scan.py")
        )
        manual = next(e for e in self.sources() if e["type"] == "manual")
        for item in manual["items"]:
            image = item["version"].partition("@")[0]
            self.assertIn(f'{item["name"].split(" ")[0]}:{image}', used,
                          f"{item['name']} is not used at {image} in a Dockerfile or compose file")


class CiSteps(unittest.TestCase):
    def ci_runs(self, job: str) -> list[str]:
        doc = s.yaml.safe_load((s.WORKFLOWS / "ci-pipeline.yml").read_text(encoding="utf-8"))
        return [str(st.get("run", "")) for st in doc["jobs"][job]["steps"]]

    def test_the_soup_scan_reads_the_sources_file_not_two_manifests(self):
        (run,) = [r for r in self.ci_runs("dhf-validation") if "verify soup" in r]
        self.assertIn("--strict", run)
        code = "\n".join(line for line in run.splitlines() if not line.lstrip().startswith("#"))
        self.assertNotIn("--dependency-file", code)

    def test_the_api_tests_run_in_the_configuration_that_ships(self):
        (build,) = [r for r in self.ci_runs("dev-api") if r.startswith("dotnet build")]
        (test,) = [r for r in self.ci_runs("dev-api") if r.startswith("dotnet test")]
        self.assertIn("--configuration Release", build)
        self.assertIn("--configuration Release", test)


if __name__ == "__main__":
    unittest.main()
