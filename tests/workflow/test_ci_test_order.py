"""The CR workflow tests start the slowest modules first and run every module once (CR-085)."""

from __future__ import annotations

import os
import re

import _support as s

STEP = s.step_script("ci-pipeline.yml", "medharness-contract", step_name="Run CR workflow tests")
SLOW = re.search(r'slow="([^"]+)"', STEP).group(1).split()


class StartOrder(s.Scratch):
    def started(self, modules: list[str]) -> list[str]:
        """Run the real step in a scratch repository whose tests/workflow holds `modules`, with a python stub that
        records the -p argument of each `unittest discover`; return the modules in the order they were started."""
        tests = self.tmp / "tests" / "workflow"
        tests.mkdir(parents=True)
        for name in modules:
            (tests / name).write_text("")
        bin_dir = self.tmp / "bin"
        log = self.tmp / "started.log"
        # -P 4 starts workers concurrently; the stub appends each module with a lock-free single write.
        s.stub_bin(bin_dir, "python", f'''while [ $# -gt 0 ]; do [ "$1" = "-p" ] && echo "$2" >> "{log}"; shift; done\n''')
        s.run(["bash", "-e", "-c", STEP], cwd=self.tmp, env={"PATH": f"{bin_dir}:{os.environ['PATH']}"})
        return log.read_text().split()

    def test_the_slowest_modules_start_first(self):
        modules = sorted(["test_a.py", "test_b.py", *SLOW])
        got = self.started(modules)
        # the four workers start together, so their order among themselves is not fixed
        self.assertEqual(set(got[: len(SLOW)]), set(SLOW))

    def test_every_module_runs_exactly_once(self):
        modules = sorted(["test_a.py", "test_b.py", "test_zz.py", *SLOW])
        got = self.started(modules)
        self.assertEqual(sorted(got), modules)

    def test_a_module_not_in_the_list_still_runs(self):
        self.assertIn("test_brand_new.py", self.started(["test_brand_new.py", SLOW[0]]))

    def test_a_listed_module_that_does_not_exist_is_skipped(self):
        got = self.started(["test_a.py", *SLOW[1:]])
        self.assertNotIn(SLOW[0], got)
        self.assertEqual(sorted(got), sorted(["test_a.py", *SLOW[1:]]))

    def test_the_list_names_only_modules_that_exist(self):
        for name in SLOW:
            with self.subTest(module=name):
                self.assertTrue((s.REPO / "tests" / "workflow" / name).is_file())


if __name__ == "__main__":
    import unittest
    unittest.main()
