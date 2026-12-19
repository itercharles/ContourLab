"""Which pull requests run the tests (CR-080): a change to a requirement does, so that the CR closure check has JUnit
evidence; a change to other DHF items, to .github or to docs does not."""

from __future__ import annotations

import unittest

import _support as s

SCOPE = s.step_script("ci-pipeline.yml", "changes", step_id="scope")


class ScopeStep(s.Scratch):
    def outputs(self, *changed: str) -> dict[str, str]:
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
        s.git(work, "commit", "-qm", "change")
        out = base / "github_output"
        s.run(["bash", "-e", "-c", SCOPE], cwd=work,
              env={"EVENT": "pull_request", "REF": "refs/pull/1/merge", "BASE": "main", "GITHUB_OUTPUT": str(out)})
        return dict(line.split("=", 1) for line in out.read_text().split())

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


if __name__ == "__main__":
    unittest.main()
