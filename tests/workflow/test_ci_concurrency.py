"""CI concurrency (CR-073): a newer run replaces an older one on the same pull request or on main, a closed pull
request's runs are cancelled, and the workflows that must not be cancelled keep cancel-in-progress false."""

from __future__ import annotations

import json
import os
import re
import unittest

import yaml

import _support as s

CI = yaml.safe_load((s.WORKFLOWS / "ci-pipeline.yml").read_text(encoding="utf-8"))
CANCEL = yaml.safe_load((s.WORKFLOWS / "ci-cancel-closed.yml").read_text(encoding="utf-8"))
# PyYAML reads the key `on` as True
CANCEL_TRIGGER = CANCEL.get("on", CANCEL.get(True))


def evaluate(expression: str, *, event: str, number: int = 7, run_id: int = 99) -> str | bool:
    """Evaluate the ${{ }} expressions that ci-pipeline.yml's concurrency block uses, for one event."""
    body = expression.strip()
    match = re.fullmatch(r"(ci-)?\$\{\{(.*)\}\}", body, re.S)
    assert match, body
    inner = match.group(2).strip()
    if inner == "github.event_name != 'workflow_dispatch'":
        return event != "workflow_dispatch"
    # group: A && format('pr-{0}', n) || B && 'main' || run_id
    pr = re.fullmatch(r"github\.event_name == 'pull_request' && format\('pr-\{0\}', github\.event\.pull_request\.number\) "
                      r"\|\| github\.event_name == 'push' && '(\w+)' \|\| github\.run_id", inner)
    assert pr, inner
    if event == "pull_request":
        return f"pr-{number}"
    if event == "push":
        return pr.group(1)
    return str(run_id)


class CiPipelineConcurrency(unittest.TestCase):
    group = CI["concurrency"]["group"]
    cancel = CI["concurrency"]["cancel-in-progress"]

    def test_a_pull_request_has_one_group_by_its_number(self):
        a = evaluate(self.group, event="pull_request", number=7)
        b = evaluate(self.group, event="pull_request", number=8)
        self.assertEqual(a, "pr-7")
        self.assertNotEqual(a, b)

    def test_pushes_share_one_group(self):
        self.assertEqual(evaluate(self.group, event="push", run_id=1), evaluate(self.group, event="push", run_id=2))

    def test_a_manual_run_has_its_own_group(self):
        self.assertNotEqual(evaluate(self.group, event="workflow_dispatch", run_id=1),
                            evaluate(self.group, event="workflow_dispatch", run_id=2))

    def test_newer_runs_cancel_older_ones_except_manual_runs(self):
        self.assertTrue(evaluate(self.cancel, event="pull_request"))
        self.assertTrue(evaluate(self.cancel, event="push"))
        self.assertFalse(evaluate(self.cancel, event="workflow_dispatch"))

    def test_the_triggers_are_the_ones_the_group_expression_handles(self):
        self.assertEqual(set(CI.get("on", CI.get(True))), {"push", "pull_request", "workflow_dispatch"})


class WorkflowsThatMustNotBeCancelled(unittest.TestCase):
    def test_they_keep_cancel_in_progress_false(self):
        for name in ("deploy.yml", "cr-lifecycle.yml", "issue-to-cr.yml", "release-finalize.yml"):
            text = (s.WORKFLOWS / name).read_text(encoding="utf-8")
            flags = re.findall(r"cancel-in-progress:\s*(\S+)", text)
            self.assertTrue(flags, name)
            self.assertEqual(set(flags), {"false"}, name)


class CancelClosedWorkflow(s.Scratch):
    STEP = s.step_script("ci-cancel-closed.yml", "cancel", step_name="Cancel queued and running CI runs of the head commit")

    def test_the_token_can_cancel_runs_and_nothing_is_checked_out(self):
        self.assertEqual(CANCEL["permissions"], {"actions": "write", "contents": "read"})
        self.assertEqual(list(CANCEL_TRIGGER), ["pull_request"])
        self.assertEqual(CANCEL_TRIGGER["pull_request"]["types"], ["closed"])
        job = CANCEL["jobs"]["cancel"]
        self.assertFalse([st for st in job["steps"] if "uses" in st])
        self.assertIn("head.repo.full_name == github.repository", job["if"])

    def run_step(self, runs: list[dict]) -> list[str]:
        """Run the step with a gh stub that lists `runs` (status, headSha, databaseId) and records cancels."""
        bin_dir = self.tmp / "bin"
        log = self.tmp / "gh.log"
        data = self.tmp / "runs.json"
        data.write_text(json.dumps(runs))
        # gh applies --jq itself; the stub reads the commit out of the filter and prints the matching ids.
        s.stub_bin(bin_dir, "gh", f"""case "$1 $2" in
  "run list")
    status=""; jq=""
    while [ $# -gt 0 ]; do
      [ "$1" = "--status" ] && status="$2"
      [ "$1" = "--jq" ] && jq="$2"
      shift
    done
    python3 - "$status" "$jq" <<'PY'
import json, re, sys
status, jq = sys.argv[1], sys.argv[2]
sha = re.search(r'headSha == "([^"]+)"', jq).group(1)
for r in json.load(open("{data}")):
    if r["status"] == status and r["headSha"] == sha:
        print(r["databaseId"])
PY
    ;;
  "run cancel") echo "cancel $3" >> "{log}" ;;
esac
""")
        env = {"PATH": f"{bin_dir}:{os.environ['PATH']}", "GH_TOKEN": "x", "REPO": "o/r", "BRANCH": "feat/CR-1", "HEAD_SHA": "aaa"}
        s.run(["bash", "-e", "-c", self.STEP], cwd=self.tmp, env=env)
        return log.read_text().split("\n")[:-1] if log.exists() else []

    def test_cancels_the_runs_of_the_head_commit_in_each_state(self):
        runs = [{"databaseId": i, "status": st, "headSha": "aaa"} for i, st in enumerate(["queued", "in_progress", "waiting", "pending"], 1)]
        self.assertEqual(self.run_step(runs), ["cancel 1", "cancel 2", "cancel 3", "cancel 4"])

    def test_never_cancels_a_run_of_another_commit(self):
        runs = [{"databaseId": 1, "status": "in_progress", "headSha": "bbb"}, {"databaseId": 2, "status": "queued", "headSha": "aaa"}]
        self.assertEqual(self.run_step(runs), ["cancel 2"])

    def test_succeeds_when_there_is_nothing_to_cancel(self):
        self.assertEqual(self.run_step([]), [])


if __name__ == "__main__":
    unittest.main()
