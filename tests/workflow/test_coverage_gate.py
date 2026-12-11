"""ci-pipeline's "Gate | Test Coverage": it fails, rather than skips, when a job it needs did not pass.

CR-060. GitHub counts a skipped required check as passed, so the gate used to skip itself (`!failure()`)
when, say, the MedHarness Contract check failed, and the CR closure check inside it never ran. Now the job
runs whenever code changed and its first step fails it, naming the jobs that failed or were cancelled.
"""

from __future__ import annotations

import json

import _support as s

JOB = s.workflow_jobs("ci-pipeline.yml")["compliance"]
GUARD = "Fail when a job the gate needs did not pass"
SCRIPT = s.step_script("ci-pipeline.yml", "compliance", step_name=GUARD)


def needs(**results: str) -> str:
    jobs = {job: "success" for job in JOB["needs"]}
    jobs.update({job.replace("_", "-"): result for job, result in results.items()})
    return json.dumps({job: {"result": result, "outputs": {}} for job, result in jobs.items()})


class CoverageGate(s.Scratch):
    def run_guard(self, needs_json: str):
        return s.run(["bash", "-e", "-c", SCRIPT], cwd=self.tmp, check=False,
                     env={"NEEDS_JSON": needs_json, "GHA_EXPR": ""})

    def test_the_job_is_not_skipped_when_a_needed_job_fails(self):
        condition = JOB["if"]
        self.assertNotIn("failure()", condition)
        self.assertIn("!cancelled()", condition)
        self.assertIn("needs.changes.outputs.any_code == 'true'", condition)
        self.assertEqual(JOB["name"], "Gate | Test Coverage (requirement → test · CR closure)")

    def test_the_guard_runs_before_the_coverage_and_closure_checks(self):
        steps = JOB["steps"]
        self.assertEqual(steps[0]["name"], GUARD)
        self.assertEqual(steps[0]["env"]["NEEDS_JSON"], "${{ toJSON(needs) }}")
        self.assertTrue(all("if" not in step or "always()" not in step["if"] for step in steps[1:]),
                        "a later step with always() would run after the guard failed")

    def test_passes_when_every_needed_job_succeeded_or_was_skipped(self):
        result = self.run_guard(needs(verify_sys="skipped", validate_crs="skipped"))
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertNotIn("::error::", result.stdout)

    def test_fails_and_names_a_failed_job(self):
        result = self.run_guard(needs(medharness_contract="failure"))
        self.assertEqual(result.returncode, 1)
        self.assertIn("::error::The coverage gate cannot pass: medharness-contract did not pass", result.stdout)

    def test_fails_when_a_needed_job_was_cancelled(self):
        result = self.run_guard(needs(validate_crs="cancelled"))
        self.assertEqual(result.returncode, 1)
        self.assertIn("validate-crs did not pass", result.stdout)

    def test_names_every_job_that_did_not_pass(self):
        result = self.run_guard(needs(medharness_contract="failure", verify_srs="failure"))
        self.assertEqual(result.returncode, 1)
        self.assertIn("medharness-contract, verify-srs did not pass", result.stdout)
