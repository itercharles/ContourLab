"""Which pull requests run which tests. CR-080: a change to a requirement runs the product tests, so that the CR
closure check has JUnit evidence; a change to other DHF items, to .github or to docs does not. CR-083: the CR workflow
tests run only when a pull request changes a path they read."""

from __future__ import annotations

import re
import unittest

import _support as s

SCOPE = s.step_script("ci-pipeline.yml", "changes", step_id="scope")


class ScopeRuns(s.Scratch):
    def outputs(self, *changed: str, ref: str = "refs/pull/1/merge", event: str = "pull_request") -> dict[str, str]:
        self.runs = getattr(self, "runs", 0) + 1
        base = self.tmp / f"run{self.runs}"
        base.mkdir()
        remote = base / "remote.git"
        work = base / "work"
        s.run(["git", "init", "--bare", "-q", "-b", "main", str(remote)], cwd=base)
        s.run(["git", "clone", "-q", str(remote), str(work)], cwd=base)
        (work / "README.md").write_text("x\n")
        s.git(work, "add", ".")
        s.git(work, "commit", "-qm", "init")
        s.git(work, "push", "-q", "-u", "origin", "main")
        s.git(work, "checkout", "-qb", "feat/CR-001")
        for name in changed:
            path = work / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("changed\n")
        s.git(work, "add", ".")
        s.git(work, "commit", "-qm", "change", "--allow-empty")
        out = base / "github_output"
        s.run(["bash", "-e", "-c", SCOPE], cwd=work,
              env={"EVENT": event, "REF": ref, "BASE": "main", "GITHUB_OUTPUT": str(out)})
        return dict(line.split("=", 1) for line in out.read_text().split())



class ScopeStep(ScopeRuns):
    def test_a_requirement_change_runs_the_tests(self):
        for folder in ("01_req_crs", "02_req_sys", "03_req_srs"):
            with self.subTest(folder=folder):
                got = self.outputs(f"DHF/items/{folder}/X-001.yaml")
                self.assertEqual((got["client"], got["api"], got["any_code"], got["dhf"]), ("true",) * 4)

    def test_other_dhf_items_and_docs_run_no_tests(self):
        for name in ("DHF/items/07_cr/CR-001.yaml", "DHF/items/05_swdd/SWDD-001.yaml",
                     ".github/workflows/x.yml", "docs/reviews/CR-001-Implementation-Plan.md"):
            with self.subTest(name=name):
                got = self.outputs(name)
                self.assertEqual(got["any_code"], "false")
                self.assertEqual(got["dhf"], "true" if name.startswith("DHF/") else "false")

    def test_client_code_still_runs_the_client_tests(self):
        got = self.outputs("apps/client/src/x.ts")
        self.assertEqual((got["client"], got["any_code"]), ("true", "true"))

    def test_the_requirement_folders_exist(self):
        for folder in ("01_req_crs", "02_req_sys", "03_req_srs"):
            self.assertTrue((s.REPO / "DHF" / "items" / folder).is_dir(), folder)


# The paths the workflow tests read from the repository, as REPO / "a" / "b" chains in tests/workflow.
READ_PATHS = sorted({"/".join(re.findall(r'"([^"]+)"', chain))
                     for source in s.REPO.joinpath("tests", "workflow").glob("test_*.py")
                     for chain in re.findall(r'REPO((?:\s*/\s*"[^"]+")+)', source.read_text(encoding="utf-8"))})


class WorkflowTestsScope(ScopeRuns):
    def test_a_path_the_workflow_tests_read_runs_them(self):
        paths = ("DHF/items/07_cr/CR-001.yaml", ".github/workflows/x.yml", "scripts/ci/x.py", "tests/workflow/test_x.py",
                 ".claude/settings.json", "docs/x.md", "CLAUDE.md", "AGENTS.md", "requirements.txt", "pytest.ini",
                 "docker-compose.yml", "apps/client/Dockerfile", "apps/api/Dockerfile", "apps/client/nginx.conf",
                 "package.json", "pnpm-workspace.yaml")
        for path in paths:
            with self.subTest(path=path):
                self.assertEqual(self.outputs(path)["workflow_tests"], "true")

    def test_product_code_alone_does_not(self):
        for path in ("apps/client/src/x.ts", "apps/api/Program.cs", "apps/api.tests/X.cs", "packages/shared-types/src/x.ts"):
            with self.subTest(path=path):
                got = self.outputs(path)
                self.assertEqual(got["workflow_tests"], "false")
                self.assertEqual(got["any_code"], "true")

    def test_one_listed_path_among_product_files_runs_them(self):
        self.assertEqual(self.outputs("apps/client/src/x.ts", "scripts/ci/x.py")["workflow_tests"], "true")

    def test_an_unlisted_path_runs_them(self):
        self.assertEqual(self.outputs("somewhere/else.txt")["workflow_tests"], "true")

    def test_main_manual_runs_and_an_unreadable_list_run_them(self):
        self.assertEqual(self.outputs("apps/client/src/x.ts", ref="refs/heads/main", event="push")["workflow_tests"], "true")
        self.assertEqual(self.outputs("apps/client/src/x.ts", event="workflow_dispatch")["workflow_tests"], "true")
        self.assertEqual(self.outputs()["workflow_tests"], "true")

    def test_every_path_the_workflow_tests_read_is_covered(self):
        self.assertIn("DHF", READ_PATHS)
        for path in READ_PATHS:
            with self.subTest(path=path):
                got = self.outputs(path)["workflow_tests"] == "true" or self.outputs(f"{path}/x")["workflow_tests"] == "true"
                self.assertTrue(got, f"tests/workflow read {path}: add it to the workflow_tests list in ci-pipeline.yml")


class ContractJob(unittest.TestCase):
    JOB = s.workflow_jobs("ci-pipeline.yml")["medharness-contract"]

    def test_the_job_keeps_its_name_and_waits_for_the_scope(self):
        self.assertEqual(self.JOB["name"], "Check | MedHarness Contract (CLI · workflow tests · actionlint)")
        self.assertIn("changes", self.JOB["needs"])

    def test_only_the_workflow_tests_are_conditional(self):
        conditions = {st["name"]: st.get("if") for st in self.JOB["steps"] if "name" in st}
        self.assertEqual(conditions["Run CR workflow tests"], "needs.changes.outputs.workflow_tests == 'true'")
        self.assertIsNone(conditions["Validate MedHarness contract"])
        self.assertIsNone(conditions["Lint workflows (actionlint)"])


if __name__ == "__main__":
    unittest.main()
