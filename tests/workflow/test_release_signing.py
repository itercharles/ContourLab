"""Release signing (ADR-004, CR-031): the tag guard, the draft release, the CI check on pull requests,
publishing on merge, and the signing flow itself on a scratch copy of the DHF.

No GitHub, no model: `gh` and `medharness` are stubs that record their calls, except in SignedRelease, which
runs the real medharness with a throwaway key made in the test's temporary directory.
"""

from __future__ import annotations

import io
import json
import re
import shutil
import tempfile
import unittest
import zipfile
from pathlib import Path

import _support as s

BASELINE = "release-baseline.yml"
FINALIZE = "release-finalize.yml"
CI = "ci-pipeline.yml"
CI_STEP = "Check the approval log (and the signatures of a release PR)"


def workflow(name: str) -> dict:
    return s.yaml.safe_load((s.WORKFLOWS / name).read_text(encoding="utf-8"))


def steps(name: str, job: str) -> list[dict]:
    return workflow(name)["jobs"][job]["steps"]


def step(name: str, job: str, step_name: str) -> dict:
    return next(st for st in steps(name, job) if st.get("name") == step_name)


class Env(s.Scratch):
    """A scratch directory with a stub bin directory first on PATH."""

    def setUp(self) -> None:
        super().setUp()
        self.bin = self.tmp / "bin"
        self.log = self.tmp / "calls.log"
        self.log.write_text("")

    def stub(self, name: str, body: str = "") -> None:
        s.stub_bin(self.bin, name, f'printf "%s %s\\n" "{name}" "$*" >> "{self.log}"\n{body}')

    def env(self, **extra: str) -> dict[str, str]:
        return {"PATH": f"{self.bin}:{s.os.environ['PATH']}", "GH_TOKEN": "t", "REPO": "o/r", **extra}

    def calls(self) -> list[str]:
        return self.log.read_text().splitlines()


class ReleaseBaselineDraft(Env):
    CHECK = "Refuse to overwrite an existing release"
    CREATE = "Create the draft GitHub Release with the documents"
    PR = "Open a pull request for the REL item"

    def script(self, step_name: str) -> str:
        return s.GHA_EXPR.sub("$GHA_EXPR", step(BASELINE, "release-baseline", step_name)["run"])

    def test_the_release_and_the_check_exist_only_on_write(self):
        for name in (self.CHECK, self.CREATE, self.PR):
            with self.subTest(name):
                self.assertIn("inputs.write == true", step(BASELINE, "release-baseline", name)["if"])

    def test_the_release_is_made_with_the_pat_as_a_draft_and_never_published(self):
        st = step(BASELINE, "release-baseline", self.CREATE)
        self.assertIn("secrets.ACTIONS_PAT", st["env"]["GH_TOKEN"])
        self.assertIn("--draft", st["run"])
        self.assertNotIn("release edit", st["run"])
        self.assertNotIn("--draft=false", st["run"])

    def test_the_check_runs_before_the_build_and_the_release_before_the_pull_request(self):
        names = [st.get("name") for st in steps(BASELINE, "release-baseline")]
        self.assertLess(names.index(self.CHECK), names.index("Build release baseline"))
        self.assertLess(names.index(self.CREATE), names.index(self.PR))

    VALIDATE = "Validate the MedHarness installation"

    def test_the_tool_is_validated_before_the_draft_release_and_a_failure_stops_the_run(self):
        names = [st.get("name") for st in steps(BASELINE, "release-baseline")]
        self.assertLess(names.index("Build release baseline"), names.index(self.VALIDATE))
        self.assertLess(names.index(self.VALIDATE), names.index("Upload baseline artifacts"))
        st = step(BASELINE, "release-baseline", self.VALIDATE)
        self.assertNotIn("if", st, "validation runs for every release build, written or not")
        self.assertNotIn("continue-on-error", st)
        self.assertIn("build validation", st["run"])
        self.assertIn("artifacts/validation-report.html", st["run"])

    def test_the_validation_report_is_a_release_asset(self):
        art = self.tmp / "artifacts"
        (art / "specifications").mkdir(parents=True)
        (art / "validation-report.html").write_text("report")
        rel = self.tmp / "DHF" / "releases" / "1.0.0"
        rel.mkdir(parents=True)
        (rel / "manifest.yaml").write_text("version: 1.0.0\n")
        self.stub("gh")
        s.run(["bash", "-e", "-c", self.script(self.CREATE)], cwd=self.tmp,
              env=self.env(VERSION="1.0.0", GITHUB_SHA="abc123", GITHUB_RUN_ID="9"))
        self.assertIn("contourlab-1.0.0-validation-report.html",
                      {p.name for p in (self.tmp / "release-assets").iterdir()})

    def existing(self, listing: str) -> int:
        self.stub("gh", f'echo "{listing}"\n')
        return s.run(["bash", "-e", "-c", self.script(self.CHECK)], cwd=self.tmp, check=False,
                     env=self.env(VERSION="1.0.0")).returncode

    def test_an_existing_release_fails_the_run(self):
        self.assertNotEqual(self.existing("v0.9.0\nv1.0.0"), 0)

    def test_a_new_version_passes(self):
        self.assertEqual(self.existing("v0.9.0"), 0)

    def test_a_longer_version_is_not_mistaken_for_an_existing_one(self):
        self.assertEqual(self.existing("v1.0.01\nv1.0.0-rc1"), 0)

    def render(self) -> dict[str, bytes]:
        art = self.tmp / "artifacts"
        (art / "specifications").mkdir(parents=True)
        (art / "traceability").mkdir()
        (art / "specifications" / "SRS.html").write_bytes(b"srs bytes")
        (art / "traceability" / "T.html").write_text("t")
        (art / "sbom.cdx.json").write_text("{}")
        rel = self.tmp / "DHF" / "releases" / "1.0.0"
        rel.mkdir(parents=True)
        (rel / "manifest.yaml").write_text("version: 1.0.0\n")
        (rel / "changes.md").write_text("# Changes\n")
        self.stub("gh")
        s.run(["bash", "-e", "-c", self.script(self.CREATE)], cwd=self.tmp,
              env=self.env(VERSION="1.0.0", GITHUB_SHA="abc123", GITHUB_RUN_ID="9"))
        return {p.name: p.read_bytes() for p in (self.tmp / "release-assets").iterdir()}

    def test_the_bundle_is_one_archive_and_the_specifications_are_attached_for_reading(self):
        assets = self.render()
        self.assertEqual(assets["SRS.html"], b"srs bytes")
        self.assertEqual(set(assets), {"SRS.html", "contourlab-1.0.0-evidence.zip"})
        with zipfile.ZipFile(io.BytesIO(assets["contourlab-1.0.0-evidence.zip"])) as bundle:
            packed = {name: bundle.read(name) for name in bundle.namelist() if not name.endswith("/")}
        self.assertEqual(packed, {"specifications/SRS.html": b"srs bytes", "traceability/T.html": b"t", "sbom.cdx.json": b"{}"})
        (call,) = self.calls()
        self.assertTrue(call.startswith("gh release create v1.0.0 release-assets/"))
        self.assertIn("--draft", call)
        self.assertIn("--verify-tag", call, "the release goes on the existing tag, never a new one")
        self.assertNotIn("--target", call)
        self.assertNotIn("--draft=false", call)
        self.assertIn("# Changes", (self.tmp / "release-notes.md").read_text())

    def test_no_manifest_means_nothing_is_created(self):
        (self.tmp / "artifacts" / "specifications").mkdir(parents=True)
        self.stub("gh")
        result = s.run(["bash", "-e", "-c", self.script(self.CREATE)], cwd=self.tmp, check=False,
                       env=self.env(VERSION="1.0.0", GITHUB_SHA="abc123", GITHUB_RUN_ID="9"))
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.calls(), [])

    def test_the_release_pull_request_carries_the_manifest_and_says_how_to_sign(self):
        origin = self.tmp / "origin.git"
        work = self.tmp / "work"
        s.git(self.tmp, "init", "--bare", str(origin))
        s.git(self.tmp, "init", "-b", "main", str(work))
        (work / "README").write_text("x")
        s.git(work, "add", ".")
        s.git(work, "commit", "-m", "init")
        s.git(work, "remote", "add", "origin", str(origin))
        rel = work / "DHF" / "releases" / "1.0.0"
        rel.mkdir(parents=True)
        (rel / "manifest.yaml").write_text("version: 1.0.0\n")
        (rel / "changes.md").write_text("changes")
        self.stub("gh", f'for a in "$@"; do [ -f "$a" ] && cp "$a" "{self.tmp}/body.md"; done\n:\n')
        s.run(["bash", "-e", "-c", self.script(self.PR)], cwd=work, env=self.env(VERSION="1.0.0", REL_ID="REL-002"))
        committed = s.git(work, "show", "--name-only", "--format=", "HEAD").stdout
        self.assertIn("DHF/releases/1.0.0/manifest.yaml", committed)
        self.assertIn("DHF/releases/1.0.0/changes.md", committed)
        body = (self.tmp / "body.md").read_text()
        self.assertIn("medharness --dhf DHF item approve --release 1.0.0 --key <path to your signing key>", body)
        self.assertIn("chore/release-1.0.0", body)
        self.assertIn("verify approval --release 1.0.0", body)
        self.assertIn("item transition REL-002 approved", body)
        self.assertIn("item transition REL-002 released", body)
        self.assertIn("merge nothing to main that changes the DHF", body)
        self.assertIn("merge commit", body, "says where to re-verify the release")
        self.assertIn("git add DHF/approvals DHF/items &&", body, "adds only the signatures and the REL, not stray files under DHF/")
        self.assertNotIn("@VERSION@", body)
        self.assertIn("pr create --base main --head chore/release-1.0.0", "\n".join(self.calls()))

    def test_the_rel_id_comes_from_the_build_report(self):
        build = step(BASELINE, "release-baseline", "Build release baseline")
        self.assertEqual(build["id"], "build")
        self.assertIn(".rel_id", build["run"])
        self.assertEqual(step(BASELINE, "release-baseline", self.PR)["env"]["REL_ID"], "${{ steps.build.outputs.rel_id }}")

    def test_the_workflow_artifact_is_still_kept(self):
        upload = step(BASELINE, "release-baseline", "Upload baseline artifacts")
        self.assertEqual(upload["with"]["retention-days"], 90)


class TagGuard(Env):
    STEP = "Require the release tag for a recorded release"

    def guard(self, ref_type: str, ref_name: str) -> int:
        script = s.GHA_EXPR.sub("$GHA_EXPR", step(BASELINE, "release-baseline", self.STEP)["run"])
        return s.run(["bash", "-e", "-c", script], cwd=self.tmp, check=False,
                     env=self.env(RELEASE_VERSION="1.0.0", GITHUB_REF_TYPE=ref_type, GITHUB_REF_NAME=ref_name)).returncode

    def test_a_recorded_release_runs_only_from_its_own_tag(self):
        self.assertEqual(self.guard("tag", "v1.0.0"), 0)
        self.assertNotEqual(self.guard("branch", "main"), 0)
        self.assertNotEqual(self.guard("tag", "v1.0.1"), 0)

    def test_the_guard_runs_before_anything_else_and_only_on_write(self):
        st = steps(BASELINE, "release-baseline")
        self.assertEqual(st[0].get("name"), self.STEP)
        self.assertIn("inputs.write == true", st[0]["if"])


class CiApprovalCheck(Env):
    def run_check(self, head_ref: str) -> tuple[int, list[str]]:
        self.log.write_text("")
        self.stub("medharness")
        script = step(CI, "dhf-validation", CI_STEP)["run"]
        result = s.run(["bash", "-e", "-c", script], cwd=self.tmp, check=False,
                       env=self.env(BASE_REF="main", HEAD_REF=head_ref))
        return result.returncode, self.calls()

    def test_it_runs_in_the_required_job_on_pull_requests_only(self):
        job = workflow(CI)["jobs"]["dhf-validation"]
        self.assertEqual(job["name"], "Check | DHF Validation (schema · traceability · SOUP scan)")
        self.assertEqual(step(CI, "dhf-validation", CI_STEP)["if"], "github.event_name == 'pull_request'")

    def test_the_checkout_reaches_the_base(self):
        checkout = steps(CI, "dhf-validation")[0]
        self.assertEqual(checkout["with"]["fetch-depth"], 0)

    def test_an_ordinary_branch_only_checks_the_log(self):
        for head in ("feat/CR-026", "chore/complete-CR-026", "chore/releases-notes"):
            with self.subTest(head):
                code, calls = self.run_check(head)
                self.assertEqual(code, 0)
                self.assertEqual(calls, ["medharness --dhf DHF verify approval --since-ref origin/main"])

    def test_a_release_branch_also_asks_for_the_signatures_of_its_version(self):
        code, calls = self.run_check("chore/release-1.2.0")
        self.assertEqual(code, 0)
        self.assertEqual(calls, ["medharness --dhf DHF verify approval --since-ref origin/main --release 1.2.0"])
        _, calls = self.run_check("chore/release-1.2.0-rc.1")
        self.assertIn("--release 1.2.0-rc.1", calls[-1])

    def test_a_release_branch_without_a_version_fails_instead_of_skipping_the_gate(self):
        code, calls = self.run_check("chore/release-")
        self.assertNotEqual(code, 0)
        self.assertEqual(calls, [])

    def test_the_head_ref_reaches_the_script_as_data_not_as_an_expression(self):
        self.assertNotIn("${{", step(CI, "dhf-validation", CI_STEP)["run"])


class Finalize(Env):
    def test_it_triggers_only_on_a_merged_release_pull_request_to_main(self):
        doc = workflow(FINALIZE)
        on = doc[True]
        self.assertEqual(on["pull_request"]["types"], ["closed"])
        self.assertEqual(on["pull_request"]["branches"], ["main"])
        self.assertEqual(list(on), ["pull_request"])
        cond = " ".join(doc["jobs"]["finalize-release"]["if"].split())
        self.assertIn("github.event.pull_request.merged == true", cond)
        self.assertIn("startsWith(github.event.pull_request.head.ref, 'chore/release-')", cond)
        self.assertIn("head.repo.full_name == github.repository", cond)

    def test_it_never_merges_and_never_pushes(self):
        text = (s.WORKFLOWS / FINALIZE).read_text(encoding="utf-8")
        for forbidden in ("pr merge", "git push", "git commit", "gh pr create", "--auto"):
            self.assertNotIn(forbidden, text)

    def test_it_checks_out_the_merge_commit(self):
        checkout = steps(FINALIZE, "finalize-release")[0]
        self.assertEqual(checkout["with"]["ref"], "${{ github.event.pull_request.merge_commit_sha }}")

    def test_publishing_comes_after_the_verification_and_the_sheet(self):
        runs = [st.get("run", "") for st in steps(FINALIZE, "finalize-release")]
        pos = {key: next(i for i, r in enumerate(runs) if key in r)
               for key in ("verify approval", "release download", "build approvals", "release upload", "release edit")}
        self.assertEqual(sorted(pos.values()), list(pos.values()))
        self.assertEqual(len(set(pos.values())), 5)

    def play(self, *, draft: str = "true", verify: int = 0, approvals: int = 0, edit: int = 0,
             assets: dict[str, str] | None = None, packed: tuple[str, ...] = ("evidence-manifest.json", "specifications/SRS.html"),
             download: int = 0) -> tuple[list[str], str]:
        """Run the job's steps in order, as Actions does: stop at the first failing step."""
        draft_files = self.tmp / "draft-files"
        shutil.rmtree(draft_files, ignore_errors=True)
        draft_files.mkdir()
        for name, text in ({"SRS.html": "", "approval-sheet.html": "earlier attempt"} if assets is None else assets).items():
            (draft_files / name).write_text(text)
        if packed:
            with zipfile.ZipFile(draft_files / "contourlab-1.2.0-evidence.zip", "w") as bundle:
                for name in packed:
                    bundle.writestr(name, "")
        self.stub("gh", f'''case "$1 $2" in
  "release list") echo "{draft}" ;;
  "release view") printf 'Draft release 1.2.0: the documents to sign.\\n\\n<!-- release-changes -->\\n## CR\\n\\nAdded (1)\\n' ;;
  "release download") cp "{draft_files}"/* release-assets/; exit {download} ;;
  "release edit") exit {edit} ;;
esac
''')
        s.stub_bin(self.bin, "git", 'echo cafe1234\n')
        self.stub("medharness", f'''case "$*" in
  *"verify approval"*) exit {verify} ;;
  *"build approvals"*) test -f evidence/evidence-manifest.json && test ! -e evidence/approval-sheet.html && test -f evidence/specifications/SRS.html || exit 9; echo sheet > evidence/approval-sheet.html; exit {approvals} ;;
esac
''')
        out = self.tmp / "out"
        out.write_text("")
        env = self.env(HEAD_REF="chore/release-1.2.0", MERGE_SHA="deadbeef", GITHUB_OUTPUT=str(out))
        failed = ""
        for st in steps(FINALIZE, "finalize-release"):
            if "run" not in st:
                continue
            version = dict(line.split("=", 1) for line in out.read_text().splitlines() if "=" in line).get("version", "")
            result = s.run(["bash", "-e", "-c", st["run"]], cwd=self.tmp, check=False, env={**env, "VERSION": version})
            if result.returncode != 0:
                failed = f"{st['name']}\n{result.stdout}"
                break
        return self.calls(), failed

    def test_a_signed_release_is_published_on_its_tag_after_the_sheet_is_attached(self):
        calls, failed = self.play()
        self.assertEqual(failed, "")
        self.assertEqual(calls[1:], [
            "medharness --dhf DHF verify approval --since-ref deadbeef^1 --release 1.2.0",
            "gh release download v1.2.0 --repo o/r --dir release-assets",
            "medharness --dhf DHF build approvals --since-ref deadbeef^1 --release 1.2.0 --out-dir evidence",
            "gh release upload v1.2.0 evidence/approval-sheet.html --repo o/r --clobber",
            "gh release view v1.2.0 --repo o/r --json body --jq .body",
            "gh release edit v1.2.0 --repo o/r --draft=false --notes-file release-notes.md",
        ])

    def test_the_published_notes_name_the_tag_commit_and_the_signature_commit_and_keep_the_changes(self):
        self.play()
        notes = (self.tmp / "release-notes.md").read_text()
        self.assertTrue(notes.startswith("Release 1.2.0, signed."), notes)
        self.assertNotIn("Draft release", notes)
        self.assertIn("tag v1.2.0 (commit cafe1234)", notes)
        self.assertIn("at commit deadbeef", notes)
        self.assertIn("Added (1)", notes, "the changes of the draft are kept")
        self.assertNotIn("release-changes", notes)

    def test_an_unsigned_release_is_not_published_and_no_sheet_is_made(self):
        calls, failed = self.play(verify=1)
        self.assertIn("Verify the release is signed", failed)
        self.assertEqual([c for c in calls if "build approvals" in c or "release upload" in c or "release edit" in c], [])

    def test_a_sheet_that_cannot_be_rendered_leaves_the_draft(self):
        calls, failed = self.play(approvals=1)
        self.assertIn("render the approval sheet", failed)
        self.assertEqual([c for c in calls if "release edit" in c], [])

    def test_a_draft_whose_files_cannot_be_checked_is_not_published(self):
        for name, args in {"no archive": {"packed": ()}, "no evidence manifest": {"packed": ("specifications/SRS.html",)},
                           "altered copy": {"assets": {"SRS.html": "altered"}}, "unknown file": {"assets": {"SRS.html": "", "Other.html": ""}},
                           "failed download": {"download": 1}}.items():
            with self.subTest(name):
                self.log.write_text("")
                calls, failed = self.play(**args)
                self.assertIn("Unpack the evidence bundle", failed)
                self.assertEqual([c for c in calls if "build approvals" in c or "release upload" in c or "release edit" in c], [])

    def test_there_is_nothing_to_publish_without_a_draft(self):
        for draft in ("", "false"):
            with self.subTest(draft):
                self.log.write_text("")
                calls, failed = self.play(draft=draft)
                self.assertIn("Find the draft release", failed)
                self.assertEqual([c for c in calls if c.startswith("medharness") or "release edit" in c], [])

    def test_the_release_is_handled_with_the_pat(self):
        for st in steps(FINALIZE, "finalize-release"):
            if "gh release" in st.get("run", ""):
                self.assertEqual(st["env"]["GH_TOKEN"], "${{ secrets.ACTIONS_PAT }}", st["name"])


class SignedRelease(s.Scratch):
    """The flow the release PR asks for, with the real medharness on a scratch copy of the DHF: a throwaway key
    (never the approver's) on a test approvers list, JUnit that claims every requirement and test point."""

    VERSION = "9.9.9"

    @classmethod
    def setUpClass(cls) -> None:
        # build release --write is about 32 s; the tests only read the result or edit their own copy of it
        super().setUpClass()
        cls._built = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.addClassCleanup(cls._built.cleanup)
        cls.built = Path(cls._built.name) / "dhf-copy"
        cls.build_fixture(cls.built)

    @classmethod
    def build_fixture(cls, root: Path) -> None:
        shutil.copytree(s.REPO / "DHF", root / "DHF")
        (root / "DHF" / "sbom.cdx.json").unlink(missing_ok=True)
        # The real approval log is signed with the real approver's key, which the test's approvers list replaces.
        shutil.rmtree(root / "DHF" / "approvals", ignore_errors=True)
        # 0.99: build release refuses a release while a CR is unfinished and its items changed. The CR in flight
        # on the branch under test would break this fixture, so the scratch copy has none.
        for path in (root / "DHF" / "items").rglob("CR-*.yaml"):
            text = path.read_text()
            path.write_text(re.sub(r"(?m)^status: (new|design|develop)$", "status: completed", text))
        (root / ".gitignore").write_text("key\nkey.pub\njunit/\nout/\n")
        cls.write_junit(root)
        s.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", "test", "-f", str(root / "key")], cwd=root)
        public = (root / "key.pub").read_text().strip()
        (root / "DHF" / "config" / "approvers.yaml").write_text(
            "- name: Test\n  principal: test\n"
            "  roles: [product-manager, system-architect, software-lead, risk-manager, quality-lead]\n"
            f"  keys: [{json.dumps(public)}]\n  no_touch_required: true\n")
        s.git(root, "init", "-q", "-b", "main")
        s.git(root, "add", "-A")
        s.git(root, "commit", "-q", "-m", "base")
        result = s.medharness(root, "build", "release", "--release", cls.VERSION, "--out-dir", "out",
                              "--junit", "junit", "--write")
        assert result["passed"], result
        cls.rel = next(p.stem for p in (root / "DHF" / "items").rglob("REL-*.yaml")
                       if s.medharness(root, "item", "get", p.stem).get("version") == cls.VERSION)
        s.git(root, "checkout", "-q", "-b", f"chore/release-{cls.VERSION}")
        s.git(root, "add", "-A")
        s.git(root, "commit", "-q", "-m", "release")

    def setUp(self) -> None:
        super().setUp()
        self.root = self.tmp / "dhf-copy"
        shutil.copytree(self.built, self.root, symlinks=True)

    @staticmethod
    def write_junit(root: Path) -> None:
        cases = []
        for kind in ("CRS", "SYS", "SRS"):
            for line in s.run(["medharness", "--dhf", "DHF", "item", "list", "--type", kind], cwd=root).stdout.splitlines():
                item = json.loads(line)
                testing = item.get("testing") or ""
                points = re.findall(r"\bT(\d+):", testing if isinstance(testing, str) else "\n".join(testing))
                names = [f"@links:{item['id']} @testing:T{p} ok" for p in points] or [f"@links:{item['id']} ok"]
                cases += [f'<testcase classname="t" name="{n}"/>' for n in names]
        (root / "junit").mkdir()
        (root / "junit" / "all.xml").write_text(
            f'<testsuites><testsuite name="t" tests="{len(cases)}">{"".join(cases)}</testsuite></testsuites>')

    def approval(self) -> dict:
        return s.medharness(self.root, "verify", "approval", "--since-ref", "main", "--release", self.VERSION, check=False)

    def test_the_rel_is_released_only_once_every_signature_is_in(self):
        s.medharness(self.root, "item", "transition", self.rel, "approved")
        self.assertNotEqual(s.medharness_code(self.root, "item", "transition", self.rel, "released"), 0)
        self.assertFalse(self.approval()["passed"])
        s.medharness(self.root, "item", "approve", "--release", self.VERSION, "--key", str(self.root / "key"), "--yes")
        signed = self.approval()
        self.assertTrue(signed["passed"], signed)
        manifest = s.yaml.safe_load((self.root / "DHF" / "releases" / self.VERSION / "manifest.yaml").read_text())
        self.assertIn("PLAN", manifest["documents"], "the plans are a document of the release (0.98)")
        self.assertTrue(manifest["documents"]["PLAN"]["items"])
        for plan in manifest["documents"]["PLAN"]["items"]:
            self.assertTrue(plan.get("file") and plan.get("file_hash"), f"the rendered plan is pinned too (0.98.1): {plan}")
        self.assertTrue(any("without proven presence" in w for w in signed["warnings"]), signed["warnings"])
        s.medharness(self.root, "item", "transition", self.rel, "released")
        s.git(self.root, "add", "-A")
        s.git(self.root, "commit", "-q", "-m", "sign and release")
        self.assertTrue(self.approval()["passed"])
        def sheet(folder: str) -> bool:
            s.medharness(self.root, "build", "approvals", "--since-ref", "main", "--release", self.VERSION, "--out-dir", folder, check=False)
            return (self.root / folder / "approval-sheet.html").is_file()

        self.assertFalse(sheet("no-evidence"), "no sheet without the signed evidence (0.108)")
        self.assertTrue(sheet("out"))

    def test_the_published_files_are_compared_with_the_signed_bundle(self):
        # Packed by release-baseline.yml, unpacked by release-finalize.yml, compared by the real medharness.
        s.medharness(self.root, "item", "approve", "--release", self.VERSION, "--key", str(self.root / "key"), "--yes")
        shutil.copytree(self.root / "out", self.root / "artifacts")
        (self.root / "artifacts" / "validation-report.html").write_text("not part of the signed bundle")
        env = {"PATH": f"{self.tmp / 'bin'}:{s.os.environ['PATH']}", "GH_TOKEN": "t", "REPO": "o/r",
               "VERSION": self.VERSION, "GITHUB_RUN_ID": "9", "MERGE_SHA": "HEAD"}
        s.stub_bin(self.tmp / "bin", "gh", ":\n")
        s.run(["bash", "-e", "-c", step(BASELINE, "release-baseline", ReleaseBaselineDraft.CREATE)["run"]], cwd=self.root, env=env)
        published = self.tmp / "published"
        shutil.move(self.root / "release-assets", published)
        s.stub_bin(self.tmp / "bin", "gh", f'[ "$2" = download ] && cp "{published}"/* release-assets/\n')
        # The scratch release is not merged: compare with main, the base of its branch, not with a merge commit's parent.
        render = step(FINALIZE, "finalize-release", "Check the evidence bundle and render the approval sheet")["run"]
        self.assertIn("${MERGE_SHA}^1", render)
        scripts = [step(FINALIZE, "finalize-release", "Unpack the evidence bundle of the draft release")["run"],
                   render.replace("${MERGE_SHA}^1", "main")]

        def finalize():
            return [s.run(["bash", "-e", "-c", text], cwd=self.root, env=env, check=False) for text in scripts]

        unpacked, sheet = finalize()
        self.assertEqual((unpacked.returncode, sheet.returncode), (0, 0), unpacked.stdout + sheet.stdout + (sheet.stderr or ""))
        self.assertNotIn("was not checked", sheet.stdout + (sheet.stderr or ""))
        self.assertTrue((self.root / "evidence" / "approval-sheet.html").is_file())
        altered = next(published.glob("SRS_Specification*"))
        original = altered.read_bytes()
        altered.write_bytes(original + b"altered")
        unpacked, _ = finalize()
        self.assertNotEqual(unpacked.returncode, 0)
        self.assertIn(altered.name, unpacked.stdout)
        # The same change in the archive too: the copy agrees with it, and only the signed hash can tell.
        with zipfile.ZipFile(published / f"contourlab-{self.VERSION}-evidence.zip") as bundle:
            files = {name: bundle.read(name) for name in bundle.namelist() if not name.endswith("/")}
        files[f"specifications/{altered.name}"] = altered.read_bytes()
        with zipfile.ZipFile(published / f"contourlab-{self.VERSION}-evidence.zip", "w") as bundle:
            for name, data in files.items():
                bundle.writestr(name, data)
        unpacked, sheet = finalize()
        self.assertEqual(unpacked.returncode, 0, unpacked.stdout)
        self.assertNotEqual(sheet.returncode, 0)
        self.assertIn(altered.name, sheet.stdout + (sheet.stderr or ""))
        self.assertFalse((self.root / "evidence" / "approval-sheet.html").exists())

    def test_a_plan_edited_after_the_manifest_fails_the_signatures(self):
        s.medharness(self.root, "item", "approve", "--release", self.VERSION, "--key", str(self.root / "key"), "--yes")
        plan = self.root / "DHF" / "documents" / "plans" / "development_plan.md"
        plan.write_text(plan.read_text() + "\nEdited after signing.\n")
        self.assertFalse(self.approval()["passed"])

    def test_an_item_edited_after_the_manifest_fails_the_signatures(self):
        s.medharness(self.root, "item", "approve", "--release", self.VERSION, "--key", str(self.root / "key"), "--yes")
        s.medharness(self.root, "item", "update", "SRS-001", "--data", json.dumps({"title": "edited after signing"}))
        self.assertFalse(self.approval()["passed"])


if __name__ == "__main__":
    unittest.main()
