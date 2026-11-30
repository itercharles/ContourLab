"""ci-pipeline's "CR Validation" step: every pull request that changes the DHF names its change request.

The MedHarness 0.88 rule, adopted in CR-029. A branch named feat/CR-NNN must carry that ID in its PR title;
a branch with no CR keeps the title rule and may not change a DHF item other than a CR or REL (a SOUP version
bump included). Run against a scratch copy of the DHF with `origin/main` as the base.
"""

from __future__ import annotations

import json

import _support as s

SCRIPT = s.step_script("ci-pipeline.yml", "cr-validation", step_name="Check the PR names its change request")


class CrValidation(s.Scratch):
    def setUp(self) -> None:
        super().setUp()
        self.root = self.scratch_dhf()
        s.git(self.root, "init", "-q", "-b", "main")
        s.git(self.root, "add", "-A")
        s.git(self.root, "commit", "-q", "-m", "base")
        s.git(self.root, "update-ref", "refs/remotes/origin/main", "HEAD")

    def branch(self, name: str) -> None:
        s.git(self.root, "checkout", "-q", "-b", name)

    def commit(self) -> None:
        s.git(self.root, "add", "-A")
        s.git(self.root, "commit", "-q", "-m", "change")

    def run_step(self, branch: str, title: str):
        return s.run(["bash", "-e", "-c", SCRIPT], cwd=self.root, check=False, env={
            "PR_TITLE": title, "HEAD_REF": branch, "BASE_REF": "main", "GHA_EXPR": "",
        })

    def test_a_cr_branch_whose_title_names_its_cr_passes(self):
        self.branch("feat/CR-077")
        result = self.run_step("feat/CR-077", "feat(CR-077): upgrade the toolchain")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_a_cr_branch_whose_title_does_not_name_its_cr_fails(self):
        self.branch("feat/CR-077")
        result = self.run_step("feat/CR-077", "feat(CR-0771): another change")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("put CR-077 in the PR title", result.stdout)

    def test_a_branch_that_only_ends_in_a_cr_id_is_not_a_cr_branch(self):
        self.branch("fix/CR-12")
        s.medharness(self.root, "item", "update", "SOUP-002", "--data", json.dumps({"version": "99.0.0"}))
        self.commit()
        result = self.run_step("fix/CR-12", "fix(toolchain): bump a version")
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn("named by the branch", result.stdout)
        self.assertIn("without a change request", result.stdout)

    def test_a_maintenance_branch_that_changes_no_dhf_item_passes(self):
        self.branch("chore/docs")
        (self.root / "README.md").write_text("notes\n")
        self.commit()
        result = self.run_step("chore/docs", "chore(docs): reword the readme")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_a_maintenance_branch_that_bumps_a_soup_version_fails(self):
        self.branch("chore/toolchain")
        s.medharness(self.root, "item", "update", "SOUP-002", "--data", json.dumps({"version": "99.0.0"}))
        self.commit()
        result = self.run_step("chore/toolchain", "chore(toolchain): upgrade medharness")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("SOUP-002", result.stdout + result.stderr)
        self.assertIn("without a change request", result.stdout)

    def test_a_branch_that_only_adds_a_cr_item_passes(self):
        self.branch("chore/new-cr")
        self.new_cr(self.root)
        self.commit()
        result = self.run_step("chore/new-cr", "chore(dhf): record a change request")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_a_product_title_without_a_cr_fails_before_the_dhf_is_read(self):
        self.branch("feature/x")
        result = self.run_step("feature/x", "feat: a product feature")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("No CR ID in PR title", result.stdout)
