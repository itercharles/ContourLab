#!/usr/bin/env python3
"""Print the NuGet packages of the given .csproj files for DHF/config/soup-sources.yaml.

One JSON object per line: {name, version, ecosystem}. A PackageReference without a literal Version
(a property, a range, central package management) cannot be recorded as SOUP, so it fails the run
instead of dropping the package from the register check.
"""

from __future__ import annotations

import json
import sys
import xml.etree.ElementTree as ET
from pathlib import Path


def packages(csproj: Path) -> list[dict[str, str]]:
    found = []
    for ref in ET.parse(csproj).getroot().iter("PackageReference"):
        name = ref.get("Include")
        version = ref.get("Version") or (ref.findtext("Version") or "")
        if not name or not version or version.startswith("$") or any(c in version for c in "[(,"):
            raise ValueError(f"{csproj}: PackageReference {name!r} has no literal Version ({version!r})")
        found.append({"name": name, "version": version, "ecosystem": "NuGet"})
    return found


def main(argv: list[str]) -> int:
    if not argv:
        print("usage: nuget_soup_sources.py <project.csproj>...", file=sys.stderr)
        return 2
    try:
        for path in argv:
            for pkg in packages(Path(path)):
                print(json.dumps(pkg))
    except (ValueError, ET.ParseError, OSError) as exc:
        print(f"nuget_soup_sources: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
