#!/usr/bin/env python3
"""Check that every tracked file outside the DHF has exactly one owner (CR-069).

`medharness verify impact` reaches a requirement from a changed source file through the MODULE whose
`paths` own it. A file no module owns is only reported when it changes, and a file two modules own
reaches both modules' items. This check makes ownership a property of the repository: it fails when a
tracked file

  * belongs to no module and is not listed in `unowned_paths`,
  * belongs to two modules, or
  * belongs to a module and is also exempt.

A module path that matches no tracked file is reported as a warning (a file may be added later).

The module paths, the exempt list and the matching rule all come from MedHarness, so the check cannot
drift from what the impact gate enforces.
"""
from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

from dhfkit.store import open_store
from medharness.services.impact import module_reach, owns

REPO_ROOT = Path(__file__).resolve().parents[2]
NOT_CHECKED = ("DHF/", "docs/reviews/")


def tracked_files(root: Path) -> list[str]:
    out = subprocess.run(["git", "ls-files"], cwd=root, check=True, capture_output=True, text=True).stdout
    return [path for path in out.splitlines() if path and not path.startswith(NOT_CHECKED)]


def check(root: Path) -> tuple[list[str], list[str]]:
    store = open_store(root / "DHF")
    modules = {module: reach["paths"] for module, reach in module_reach(store.list_items(), store.config).items()}
    exempt = list(store.config.unowned_paths)
    files = tracked_files(root)

    problems: list[str] = []
    for path in files:
        owners = sorted(module for module, entries in modules.items() if any(owns(entry, path) for entry in entries))
        is_exempt = any(owns(entry, path) for entry in exempt)
        if not owners and not is_exempt:
            problems.append(f"{path}: no module owns it and it is not in unowned_paths")
        elif len(owners) > 1:
            problems.append(f"{path}: owned by {', '.join(owners)}; a file has one owning module")
        elif owners and is_exempt:
            problems.append(f"{path}: owned by {owners[0]} and also in unowned_paths")

    warnings = [
        f"{module}: path {entry!r} matches no tracked file"
        for module, entries in sorted(modules.items())
        for entry in entries
        if not any(owns(entry, path) for path in files)
    ]
    return problems, warnings


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--root", type=Path, default=REPO_ROOT, help="repository root (default: this repository)")
    args = parser.parse_args()

    problems, warnings = check(args.root.resolve())
    for line in warnings:
        print(f"WARN {line}", file=sys.stderr)
    for line in problems:
        print(f"FAIL {line}", file=sys.stderr)
    if problems:
        print(
            f"{len(problems)} file(s) without exactly one owner. Add the file to the `paths` of the MODULE that "
            "owns it (`medharness --dhf DHF item update MODULE-NNN --data ...`), or to `unowned_paths` in "
            "DHF/config/global.yaml if it belongs to no module.",
            file=sys.stderr,
        )
        return 1
    print(f"Every tracked file outside DHF/ has one owning module or is exempt ({len(warnings)} warning(s)).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
