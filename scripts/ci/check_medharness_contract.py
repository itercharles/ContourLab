#!/usr/bin/env python3
"""Smoke-check the pinned MedHarness contract used by ContourLab workflows."""

from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
from junit_evidence import Case, write_junit  # noqa: E402


REPO_ROOT = Path(__file__).resolve().parents[2]
CI_PIPELINE = REPO_ROOT / ".github" / "workflows" / "ci-pipeline.yml"
CR_LIFECYCLE = REPO_ROOT / ".github" / "workflows" / "cr-lifecycle.yml"
ISSUE_TO_CR = REPO_ROOT / ".github" / "workflows" / "issue-to-cr.yml"
CR_COMPLETE = REPO_ROOT / ".github" / "workflows" / "cr-complete.yml"
RELEASE_BASELINE = REPO_ROOT / ".github" / "workflows" / "release-baseline.yml"
RELEASE_FINALIZE = REPO_ROOT / ".github" / "workflows" / "release-finalize.yml"
MEDHARNESS_ACTION = REPO_ROOT / ".github" / "actions" / "medharness-setup" / "action.yml"
REQUIREMENTS_TXT = REPO_ROOT / "requirements.txt"


def run(*args: str) -> tuple[int, str]:
    cmd = list(args)
    if cmd and cmd[0] == "python":
        cmd[0] = sys.executable
    result = subprocess.run(
        cmd,
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    return result.returncode, f"{result.stdout}{result.stderr}"


def _normalize_gha_yaml(text: str) -> str:
    """Strip GHA-specific syntax so yaml.safe_load can parse workflow files.

    GitHub Actions YAML files can contain constructs that confuse standard YAML
    parsers: ${{ expr }} template expressions and bare $VARIABLE references at
    column 0 inside run: | block scalars (e.g. shell string continuations).
    """
    text = re.sub(r"\$\{\{[^}]*?\}\}", "GHA_EXPR", text)
    text = re.sub(r"^\$\w[^\n]*", "", text, flags=re.MULTILINE)
    return text


def check_workflow_step_refs(workflow_texts: dict[str, str]) -> list[str]:
    """Return error strings for any steps.X if-condition reference with no matching id in the same job."""
    violations: list[str] = []
    for filename, text in workflow_texts.items():
        try:
            doc = yaml.safe_load(_normalize_gha_yaml(text))
        except yaml.YAMLError as exc:
            violations.append(
                f"{filename}: YAML parse failed — step-ref check skipped: {exc}"
            )
            continue
        if not isinstance(doc, dict):
            continue
        for job_name, job in (doc.get("jobs") or {}).items():
            if not isinstance(job, dict):
                continue
            steps = job.get("steps") or []
            if not isinstance(steps, list):
                continue
            defined_ids = {
                step["id"] for step in steps
                if isinstance(step, dict) and "id" in step
            }
            for step in steps:
                if not isinstance(step, dict):
                    continue
                if_expr = step.get("if")
                if not if_expr:
                    continue
                step_label = step.get("name") or step.get("id") or "<unnamed>"
                for ref in re.findall(r"steps\.(\w+)\.(?:outputs|outcome|conclusion|result)", str(if_expr)):
                    if ref not in defined_ids:
                        violations.append(
                            f"{filename}: job '{job_name}': step '{step_label}' "
                            f"references undefined step id 'steps.{ref}' in if condition"
                        )
    return violations


def require(condition: bool, message: str, errors: list[str]) -> None:
    if not condition:
        errors.append(message)


def tracked_dockerfiles() -> list[str]:
    _, out = run("git", "ls-files", "--", "Dockerfile", "*/Dockerfile", "*.Dockerfile")
    return sorted(line for line in out.splitlines() if line.strip())


DIGEST_PIN = re.compile(r"[^\s@]+:[^\s@]+@sha256:[0-9a-f]{64}")


def check_image_pins(dockerfile_texts: dict[str, str], compose_texts: dict[str, str]) -> list[str]:
    """Every base image (`FROM`) and pulled compose image carries a tag and a sha256 digest.

    A moving tag changes the software on a rebuild or redeploy unasked. Images a compose file builds
    itself (a service with `build:`), `scratch` and earlier build stages are not pulled, so they are exempt.
    """
    errors: list[str] = []
    for name, text in dockerfile_texts.items():
        stages: set[str] = set()
        for line in text.splitlines():
            match = re.match(r"\s*FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?", line, re.IGNORECASE)
            if not match:
                continue
            image, stage = match.group(1), match.group(2)
            if image.lower() != "scratch" and image not in stages and not DIGEST_PIN.fullmatch(image):
                errors.append(f"{name}: `FROM {image}` must be pinned to a tag and a digest (tag@sha256:...)")
            if stage:
                stages.add(stage)
    for name, text in compose_texts.items():
        for service, spec in (yaml.safe_load(text).get("services") or {}).items():
            image = spec.get("image")
            if image and "build" not in spec and not DIGEST_PIN.fullmatch(str(image)):
                errors.append(f"{name}: service `{service}` image `{image}` must be pinned to a tag and a digest (tag@sha256:...)")
    return errors


def check_loopback_only(compose_texts: dict[str, str], nginx_text: str) -> list[str]:
    """SRS-035 / SYS-018: every published port is on 127.0.0.1 and nginx does not proxy /orthanc/."""
    errors: list[str] = []
    for compose_name, text in compose_texts.items():
        compose = yaml.safe_load(text)
        for service, spec in compose["services"].items():
            for port in spec.get("ports", []):
                require(
                    str(port).startswith("127.0.0.1:"),
                    f"{compose_name} publishes {service} port {port} on all interfaces; bind it to 127.0.0.1",
                    errors,
                )
    require(
        "location /orthanc" not in nginx_text,
        "apps/client/nginx.conf proxies /orthanc/, which exposes the repository REST API (including delete)",
        errors,
    )
    return errors


def check_deploy_recreates_exposed_repository(deploy_sh: str) -> list[str]:
    """SRS-035 T2: deploy.sh recreates a running repository container that is published on all interfaces, after the backup."""
    errors: list[str] = []
    read = deploy_sh.find(".HostConfig.PortBindings")
    exposed = re.search(r"grep -qE '[^']*0\\\.0\\\.0\\\.0[^']*::[^']*'", deploy_sh)
    reset = deploy_sh.find("orthanc_ok=false", read) if read != -1 else -1
    backup = deploy_sh.find("backup-orthanc.sh", reset) if reset != -1 else -1
    recreate = deploy_sh.find("up -d dicom-repo", backup) if backup != -1 else -1
    require(read != -1, "scripts/deploy/deploy.sh does not read the published host addresses of the running repository container", errors)
    require(exposed is not None, "scripts/deploy/deploy.sh does not test the published addresses for an empty, 0.0.0.0 or :: host", errors)
    require(
        reset != -1 and backup != -1 and recreate != -1,
        "scripts/deploy/deploy.sh must, for an exposed repository container, mark it for recreation, run backup-orthanc.sh and then `up -d dicom-repo`, in that order",
        errors,
    )
    return errors


def write_evidence(path: Path) -> None:
    """JUnit evidence for SRS-035 and SYS-018: the repository passes the rules, and the rules fail on broken input."""
    links = ["SRS-035", "SYS-018"]
    cases: list[Case] = []

    def case(name: str, links: list[str], testing: str, problems: list[str]) -> None:
        cases.append(Case(name, links, [testing], "; ".join(problems) or None))

    def repo_text(*parts: str) -> str:
        return REPO_ROOT.joinpath(*parts).read_text(encoding="utf-8")

    try:
        compose_texts = {name: repo_text(name) for name in ("docker-compose.deploy.yml", "docker-compose.yml")}
        nginx_text = repo_text("apps", "client", "nginx.conf")
        deploy_sh = repo_text("scripts", "deploy", "deploy.sh")
    except OSError as exc:
        cases.append(Case("the repository files can be read", links, ["T1"], str(exc)))
        write_junit(path, "medharness-contract", cases)
        return

    case(
        "compose files publish only on 127.0.0.1 and nginx does not proxy /orthanc/",
        links, "T1", check_loopback_only(compose_texts, nginx_text),
    )

    exposed_compose = {name: text.replace('"127.0.0.1:', '"') for name, text in compose_texts.items()}
    with_orthanc_proxy = nginx_text + "\nlocation /orthanc/ { proxy_pass http://dicom-repo:8042/; }\n"
    problems: list[str] = []
    if not check_loopback_only(exposed_compose, nginx_text):
        problems.append("a port published on all interfaces was accepted")
    if not check_loopback_only(compose_texts, with_orthanc_proxy):
        problems.append("an /orthanc/ proxy was accepted")
    case("the check rejects a port published on all interfaces and an /orthanc/ proxy", links, "T1", problems)

    case(
        "deploy.sh recreates an exposed repository container after the backup",
        ["SRS-035"], "T2", check_deploy_recreates_exposed_repository(deploy_sh),
    )
    without_recreate = deploy_sh.replace("orthanc_ok=false", "orthanc_ok=true")
    problems = [] if check_deploy_recreates_exposed_repository(without_recreate) else ["a deploy script that never recreates the container was accepted"]
    case("the check rejects a deploy script that leaves an exposed repository container running", ["SRS-035"], "T2", problems)

    write_junit(path, "medharness-contract", cases)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--junit-out", type=Path, help="write JUnit evidence for SRS-035 and SYS-018 (also on failure)")
    args = parser.parse_args(argv)
    if args.junit_out:
        write_evidence(args.junit_out)

    errors: list[str] = []

    help_commands = {
        "verify dhf": ("python", "-m", "medharness", "verify", "dhf", "--help"),
        "verify tests": ("python", "-m", "medharness", "verify", "tests", "--help"),
        "verify soup": ("python", "-m", "medharness", "verify", "soup", "--help"),
        "verify impact": ("python", "-m", "medharness", "verify", "impact", "--help"),
        "build plan": ("python", "-m", "medharness", "build", "plan", "--help"),
        "build code": ("python", "-m", "medharness", "build", "code", "--help"),
        "build soup": ("python", "-m", "medharness", "build", "soup", "--help"),
        "build release": ("python", "-m", "medharness", "build", "release", "--help"),
        "item": ("python", "-m", "medharness", "item", "--help"),
        "item approve": ("python", "-m", "medharness", "item", "approve", "--help"),
        "verify approval": ("python", "-m", "medharness", "verify", "approval", "--help"),
        "build approvals": ("python", "-m", "medharness", "build", "approvals", "--help"),
        "build validation": ("python", "-m", "medharness", "build", "validation", "--help"),
    }
    for name, command in help_commands.items():
        code, _ = run(*command)
        require(code == 0, f"`{name} --help` failed — command missing from the pinned medharness", errors)

    action_text = MEDHARNESS_ACTION.read_text(encoding="utf-8")
    req_text = REQUIREMENTS_TXT.read_text(encoding="utf-8")
    action_match = re.search(r'medharness.*?==([0-9]+\.[0-9]+\.[0-9]+)', action_text)
    req_match = re.search(r'medharness(?:\[[^\]]+\])?==([0-9]+\.[0-9]+\.[0-9]+)', req_text)
    if action_match and req_match:
        require(
            action_match.group(1) == req_match.group(1),
            f"medharness version mismatch: action pins {action_match.group(1)}, requirements.txt pins {req_match.group(1)}",
            errors,
        )
    else:
        if not action_match:
            errors.append("medharness-setup/action.yml does not contain a pinned medharness==X.Y.Z install")
        if not req_match:
            errors.append("requirements.txt does not contain a pinned medharness==X.Y.Z line")

    texts = {
        "ci-pipeline.yml": CI_PIPELINE.read_text(encoding="utf-8"),
        "cr-lifecycle.yml": CR_LIFECYCLE.read_text(encoding="utf-8"),
        "issue-to-cr.yml": ISSUE_TO_CR.read_text(encoding="utf-8"),
        "cr-complete.yml": CR_COMPLETE.read_text(encoding="utf-8"),
        "release-baseline.yml": RELEASE_BASELINE.read_text(encoding="utf-8"),
        "release-finalize.yml": RELEASE_FINALIZE.read_text(encoding="utf-8"),
    }

    required = {
        "ci-pipeline.yml": [
            "medharness --dhf DHF verify dhf",
            "medharness --dhf DHF verify soup",
            "medharness --dhf DHF verify tests",
            "medharness --dhf DHF build release",
            "verify tests \\\n            --cr",
            "unittest discover -s tests/workflow",
            "rhysd/actionlint",
            "medharness --dhf DHF verify impact",
            "--code-path apps/",
            # The 0.88 rule: a branch with no CR may not change the DHF (verify impact without --cr).
            'medharness --dhf DHF verify impact --since-ref "origin/$BASE_REF"',
            'verify tests --cr "$CR_ID"',
            "check_medharness_contract.py --junit-out",
            "check_loopback_listeners.py --junit-out",
            "--junit test-results/contract",
            "medharness --dhf DHF verify approval",
        ],
        "cr-lifecycle.yml": [
            "medharness --dhf DHF build plan",
            "medharness --dhf DHF build code",
            "medharness --dhf DHF item transition",
            "author_association",
        ],
        "issue-to-cr.yml": [
            "medharness --dhf DHF item create --type CR",
            "medharness --dhf DHF build plan",
            "medharness --dhf DHF item get",
        ],
        "cr-complete.yml": [
            "medharness --dhf DHF item transition",
            "gh pr create",
        ],
        "release-baseline.yml": [
            "medharness --dhf DHF build release", "--junit", "gh pr create",
            "verify-contract-junit:contract", "verify-listeners-junit:contract",
            "gh release create",
            "medharness --dhf DHF build validation",
        ],
        "release-finalize.yml": [
            "medharness --dhf DHF verify approval",
            "medharness --dhf DHF build approvals",
            "gh release edit",
        ],
    }
    for filename, needles in required.items():
        for needle in needles:
            require(needle in texts[filename], f"{filename} must call `{needle}`", errors)

    # Retired in 0.32–0.38 (see MedHarness tests/guards/test_the_verbs_are_the_surface.py).
    retired = [
        r"medharness (?:--dhf \S+ )?(?:change|automation|soup-sync|upgrade|evidence|release)\b",
        r"verify (?:classification|branch|verification|plans|code)\b",
        r"medharness (?:--dhf \S+ )?context\b",
        r"\bdhfkit (?:--dhf \S+ )?[a-z]",
        r"--(?:run-schema|run-traceability|coverage-pair|requirement-type|continue-on-gate-failure)\b",
        r"\bworkflow (?:check-changes|check-approval|github-event)\b",
        r"\bcheck-approval\b",
        r"medharness (?:--dhf \S+ )?build dhf\b",
        r"--(?:junit-dir|ci-failures|require-method)\b",
        r"medharness (?:--dhf \S+ )?doctor\b",
        r"--(?:fail-on-uncovered|fail-on-drift|fail-on-missing-method|traceability-type|run-id|run-url)\b",
        r"sbom[^\n]*--stdout\b",
        r"\[skip ci\]",
        # Renamed in 0.80 and 0.82.
        r"--(?:manifest|offline-mode)\b",
        r"build release(?:[^\n]*\\\n)*[^\n]*--version\b",
    ]
    for filename, text in texts.items():
        for pattern in retired:
            match = re.search(pattern, text)
            require(match is None, f"{filename} uses retired form `{match.group(0) if match else ''}`", errors)

    # A branch with a pull request is built once. A push trigger on other branches (it was feat/*) runs the
    # whole pipeline a second time for every commit, and nothing waits for that run.
    ci_on = yaml.safe_load(texts["ci-pipeline.yml"]).get(True) or {}
    require(
        (ci_on.get("push") or {}).get("branches") == ["main"],
        "ci-pipeline.yml: `push` must trigger on main only; a branch with a pull request is built by the pull_request event",
        errors,
    )

    # package.json records the range floor, not the installed version; the SOUP register
    # and its OSV scan must read the lockfile.
    for filename, text in texts.items():
        match = re.search(r"--(?:manifest|dependency-file)\s+\S*package\.json\b", text)
        require(match is None, f"{filename} gives `{match.group(0) if match else ''}` to a SOUP command; use pnpm-lock.yaml", errors)

    # The deployed stack has no authentication (API, repository), so none of it
    # may be reachable from the network: every published port stays on the loopback interface, and the
    # web server does not proxy the repository's REST API (which can delete studies).
    errors.extend(
        check_loopback_only(
            {name: (REPO_ROOT / name).read_text(encoding="utf-8") for name in ("docker-compose.deploy.yml", "docker-compose.yml")},
            (REPO_ROOT / "apps" / "client" / "nginx.conf").read_text(encoding="utf-8"),
        )
    )
    # Every pulled image is pinned by tag and digest, so a rebuild or redeploy never changes the software unasked.
    dockerfiles = tracked_dockerfiles()
    require(bool(dockerfiles), "no tracked Dockerfile found (git ls-files)", errors)
    errors.extend(
        check_image_pins(
            {name: (REPO_ROOT / name).read_text(encoding="utf-8") for name in dockerfiles},
            {name: (REPO_ROOT / name).read_text(encoding="utf-8") for name in ("docker-compose.deploy.yml", "docker-compose.yml")},
        )
    )
    # The repository holds the only copy of the structure sets that were pushed: its image is pinned by
    # tag and digest (a moving tag changes the software on a redeploy), its data directory is not
    # world-writable, and a redeploy that recreates it takes a backup first.
    for compose_name in ("docker-compose.deploy.yml", "docker-compose.yml"):
        compose = yaml.safe_load((REPO_ROOT / compose_name).read_text(encoding="utf-8"))
        image = str(compose["services"]["dicom-repo"]["image"])
        require(
            re.fullmatch(r"orthancteam/orthanc:[0-9][\w.-]*@sha256:[0-9a-f]{64}", image) is not None,
            f"{compose_name}: the repository image `{image}` must be pinned to a version tag and a digest, not a moving tag",
            errors,
        )
    deploy_sh = (REPO_ROOT / "scripts" / "deploy" / "deploy.sh").read_text(encoding="utf-8")
    require("chmod 777" not in deploy_sh, "scripts/deploy/deploy.sh makes the Orthanc data directory world-writable (chmod 777)", errors)
    require(
        deploy_sh.find("backup-orthanc.sh") != -1 and deploy_sh.find("backup-orthanc.sh") < deploy_sh.find("up -d dicom-repo"),
        "scripts/deploy/deploy.sh must run backup-orthanc.sh before it recreates the repository container",
        errors,
    )
    # An event field pasted into a run script is shell source: a title or branch name with a
    # quote or $(...) breaks the step, or runs as a command on a runner that holds secrets.
    # Pass it through env: and use "$VAR".
    untrusted = re.compile(
        r"\$\{\{\s*(github\.event\.(issue\.(title|body|milestone\.title|user\.login|html_url)"
        r"|pull_request\.(title|head\.ref|head\.label|body)|review\.body|comment\.body"
        r"|head_commit\.message)|inputs\.[a-z_]+|github\.head_ref"
        r"|needs\.[\w-]+\.outputs\.(branch|cr_id))\s*\}\}"
    )
    for filename, text in texts.items():
        for job_name, job in (yaml.safe_load(text).get("jobs") or {}).items():
            for step in job.get("steps") or []:
                found = untrusted.search(str(step.get("run", "")))
                require(
                    found is None,
                    f"{filename}: job '{job_name}' pastes {found.group(0) if found else ''} into a run script — use env:",
                    errors,
                )

    # These check out main; a push straight to it fails on a protected branch (GH006).
    for filename in ("cr-complete.yml", "release-baseline.yml"):
        text = texts[filename]
        require(
            re.search(r"^\s*git push\s*$", text, flags=re.MULTILINE) is None,
            f"{filename} has a bare `git push` — push a branch and open a PR instead",
            errors,
        )

    gen_code = yaml.safe_load(texts["cr-lifecycle.yml"])["jobs"]["gen-code"]["steps"]
    for step in gen_code:
        run_text = "\n".join(
            line for line in str(step.get("run", "")).splitlines() if not line.lstrip().startswith("#")
        )
        if "build code" in run_text:
            require(
                "--pr" not in run_text,
                "cr-lifecycle.yml gen-code passes --pr to build code — it would revise the design reviews "
                "and push before the PR moves to cr:stage/code",
                errors,
            )

    # build plan/code diff the branch against origin/main to find what it changed. A depth-1
    # clone has no origin/main ("bad revision"), so the step ends completed_with_errors after
    # it has already committed and pushed. Full history also lets a merge-base be found.
    for filename in ("cr-lifecycle.yml", "issue-to-cr.yml"):
        for job_name, job in (yaml.safe_load(texts[filename]).get("jobs") or {}).items():
            steps = job.get("steps") or []
            if not any(re.search(r"build (plan|code)\b", str(st.get("run", ""))) for st in steps):
                continue
            checkout = next((st for st in steps if str(st.get("uses", "")).startswith("actions/checkout")), {})
            require(
                (checkout.get("with") or {}).get("fetch-depth") == 0,
                f"{filename}: job '{job_name}' runs build plan/code but does not check out with fetch-depth: 0",
                errors,
            )

    # The code jobs run a model told to lint, typecheck and test the client. With no pnpm and no
    # workspace dependencies on the runner it can only write blind (CR-018's revision did, and
    # shipped a TS2339 the CI then caught).
    for job_name in ("gen-code", "revise-code"):
        uses = [str(st.get("uses", "")) for st in yaml.safe_load(texts["cr-lifecycle.yml"])["jobs"][job_name]["steps"]]
        require(
            any("setup-contourlab-frontend" in u for u in uses),
            f"cr-lifecycle.yml {job_name}: install the workspace dependencies (setup-contourlab-frontend) before build code",
            errors,
        )

    # Approving the code records the CR as completed on its branch, so it merges with the code. The push has
    # to be made with the PAT (a push with the workflow token starts no CI run) and has to be a lifecycle
    # transition, never an edit of the status.
    code_approved = yaml.safe_load(texts["cr-lifecycle.yml"])["jobs"]["code-approved"]["steps"]
    checkout = next((st for st in code_approved if str(st.get("uses", "")).startswith("actions/checkout")), {})
    require(
        "ACTIONS_PAT" in str((checkout.get("with") or {}).get("token", "")),
        "cr-lifecycle.yml code-approved: check out with ACTIONS_PAT, or the completion commit starts no CI run",
        errors,
    )
    require(
        any("item transition" in str(st.get("run", "")) and "completed" in str(st.get("run", "")) for st in code_approved),
        "cr-lifecycle.yml code-approved: must record the CR as completed with `medharness item transition`",
        errors,
    )

    # Runs for one CR queue in order: letting them cancel each other marked gen-code's run cancelled when the
    # code was approved while it waited for CI, and its "your turn" notice then came after the approval.
    lifecycle_doc = yaml.safe_load(texts["cr-lifecycle.yml"])
    require(
        lifecycle_doc["concurrency"].get("cancel-in-progress") is False,
        "cr-lifecycle.yml: concurrency must not cancel in-progress runs (cancel-in-progress: false)",
        errors,
    )
    # The jobs that edit the issue's stage labels need issues: write, or `gh issue edit` fails silently.
    for filename, job_name in (("cr-lifecycle.yml", "gen-code-push"), ("cr-complete.yml", "complete-cr"), ("cr-complete.yml", "close-out-merged")):
        job = yaml.safe_load(texts[filename])["jobs"][job_name]
        require(
            (job.get("permissions") or {}).get("issues") == "write",
            f"{filename} {job_name}: needs `issues: write` to edit the issue's cr:stage labels",
            errors,
        )

    # The agent never shares a job with a credential that can push. A job that runs `build plan` / `build code`
    # (a model with a shell) must not reference the PAT, and must check out without persisting credentials
    # (actions/checkout leaves its token in .git/config, where the agent could read it). What it adds to the
    # branch leaves in a bundle that a push job, with no agent, verifies and pushes.
    expected_agent_jobs = {
        "cr-lifecycle.yml": {"revise-design", "gen-code", "revise-code"},
        "issue-to-cr.yml": {"create-cr-design"},
    }
    handoff_dir = REPO_ROOT / ".github" / "actions"
    for filename, text in texts.items():
        all_jobs = yaml.safe_load(text)["jobs"]
        agent_jobs = {
            name: job for name, job in all_jobs.items()
            if any(re.search(r"medharness\b.*\bbuild (plan|code)\b", str(st.get("run", ""))) for st in job.get("steps") or [])
        }
        require(
            set(agent_jobs) == expected_agent_jobs.get(filename, set()),
            f"{filename}: expected agent jobs {sorted(expected_agent_jobs.get(filename, set()))}; found {sorted(agent_jobs)}",
            errors,
        )
        for name, job in agent_jobs.items():
            require(
                "ACTIONS_PAT" not in yaml.safe_dump(job),
                f"{filename} {name}: runs the agent, so it must not reference secrets.ACTIONS_PAT (push from {name}-push)",
                errors,
            )
            checkout = next((st for st in job["steps"] if str(st.get("uses", "")).startswith("actions/checkout")), {})
            require(
                (checkout.get("with") or {}).get("persist-credentials") is False,
                f"{filename} {name}: runs the agent, so its checkout must set persist-credentials: false",
                errors,
            )
            require(
                (job.get("permissions") or {}).get("contents") == "read",
                f"{filename} {name}: runs the agent, so it may only have `contents: read`",
                errors,
            )
            uses = [str(st.get("uses", "")) for st in job["steps"]]
            require(
                any("cr-handoff-prepare" in u for u in uses) and any("cr-handoff-bundle" in u for u in uses),
                f"{filename} {name}: must redirect its pushes (cr-handoff-prepare) and bundle its commits (cr-handoff-bundle)",
                errors,
            )
            push_job = all_jobs.get(f"{name}-push") or {}
            require(
                name in (push_job.get("needs") or []),
                f"{filename}: {name} needs a push job {name}-push that needs it",
                errors,
            )
            push_steps = push_job.get("steps") or []
            push_checkout = next((st for st in push_steps if str(st.get("uses", "")).startswith("actions/checkout")), {})
            require(
                "ACTIONS_PAT" in str((push_checkout.get("with") or {}).get("token", "")),
                f"{filename} {name}-push: check out with ACTIONS_PAT, or the push starts no CI run",
                errors,
            )
            require(
                any("cr-handoff-push" in str(st.get("uses", "")) for st in push_steps),
                f"{filename} {name}-push: must push through ./.github/actions/cr-handoff-push",
                errors,
            )
            require(
                not any(re.search(r"build (plan|code)\b|ANTHROPIC_API_KEY", yaml.safe_dump(st)) for st in push_steps),
                f"{filename} {name}-push: holds the PAT, so it must run no agent and have no model key",
                errors,
            )
    push_action = (handoff_dir / "cr-handoff-push" / "action.yml").read_text(encoding="utf-8")
    reject = push_action.find("under .github/")
    push_cmd = push_action.find("-c core.hooksPath=/dev/null push")
    require(
        "-- .github" in push_action and reject != -1 and push_cmd != -1 and reject < push_cmd,
        "cr-handoff-push must reject commits that change .github/ before it pushes",
        errors,
    )
    require(
        "merge-base --is-ancestor" in push_action and push_cmd != -1,
        "cr-handoff-push must refuse a bundle that is not a fast-forward, and push with hooks disabled",
        errors,
    )

    # A request for changes after approval finds the CR completed, which the AI stages refuse (0.62.0 can
    # reopen it): revise-code reopens it with the lifecycle before it revises.
    revise_code = yaml.safe_load(texts["cr-lifecycle.yml"])["jobs"]["revise-code"]["steps"]
    require(
        any("item transition" in str(st.get("run", "")) and "develop" in str(st.get("run", "")) for st in revise_code),
        "cr-lifecycle.yml revise-code: must reopen a completed CR with `medharness item transition ... develop` before it revises",
        errors,
    )

    # The CR agent jobs hold the PAT and the model key and run the Claude Code CLI on repository contents:
    # it is installed at an exact version, never whatever is newest.
    agent_setup = (REPO_ROOT / ".github" / "actions" / "cr-agent-setup" / "action.yml").read_text(encoding="utf-8")
    require(
        re.search(r"claude-code@\$\{CLAUDE_CODE_VERSION\}", agent_setup) is not None
        and re.search(r"CLAUDE_CODE_VERSION:\s*'\d+\.\d+\.\d+'", agent_setup) is not None,
        ".github/actions/cr-agent-setup/action.yml must install @anthropic-ai/claude-code at an exact version",
        errors,
    )

    # An unquoted run-name with " #" loses everything from the # on: YAML reads it as a comment, so a
    # title meant to be "CR completion | #146" was shown as "CR completion |".
    for filename, text in texts.items():
        rn = yaml.safe_load(text).get("run-name")
        if isinstance(rn, str) and re.search(r"[|]\s*$", rn.strip()):
            errors.append(f"{filename}: run-name {rn!r} ends in a bare '|' — a '#' in it was read as a YAML comment; quote it")

    # 0.48 counts the whole repository except DHF/ as code unless told otherwise.
    for job_name in ("gen-code", "revise-code"):
        for step in yaml.safe_load(texts["cr-lifecycle.yml"])["jobs"][job_name]["steps"]:
            if "build code" in str(step.get("run", "")):
                require(
                    "MEDHARNESS_CODE_PATHS" in (step.get("env") or {}),
                    f"cr-lifecycle.yml {job_name}: build code step must set MEDHARNESS_CODE_PATHS (apps/,packages/)",
                    errors,
                )

    # The closure gate belongs before the merge, where it can block one.
    require(
        "verify tests --cr" not in texts["cr-complete.yml"],
        "cr-complete.yml runs the closure gate (verify tests --cr) after the merge — run it on the CR PR in ci-pipeline.yml",
        errors,
    )

    # Who opens a PR decides what it can do:
    # - a chore/* PR (complete, cancel, SOUP, release) is opened with the PAT: a PR opened with
    #   the default GITHUB_TOKEN starts no workflow, so its required checks never report;
    # - the CR PR that intake opens is opened with the workflow token, so the bot is its author:
    #   GitHub bars an author from approving or requesting changes on their own PR, and those
    #   two reviews are the design and code gates.
    for filename, text in texts.items():
        doc = yaml.safe_load(text)
        for job_name, job in (doc.get("jobs") or {}).items():
            for step in job.get("steps") or []:
                if "gh pr create" not in str(step.get("run", "")):
                    continue
                token = str((step.get("env") or {}).get("GH_TOKEN", ""))
                if filename == "issue-to-cr.yml":
                    require(
                        "ACTIONS_PAT" not in token,
                        f"{filename}: job '{job_name}' opens the CR PR with the PAT — the maintainer could not review it",
                        errors,
                    )
                else:
                    require(
                        "secrets.ACTIONS_PAT" in token,
                        f"{filename}: job '{job_name}' opens a PR without ACTIONS_PAT — CI will not run on it",
                        errors,
                    )

    # Signing a release: the draft is made when the documents are rendered and published only after the
    # signatures are verified; the pipeline never merges the release PR or pushes to main for it.
    baseline_runs = " ".join(str(st.get("run", "")) for st in yaml.safe_load(texts["release-baseline.yml"])["jobs"]["release-baseline"]["steps"])
    require(
        "--draft" in baseline_runs and "--draft=false" not in baseline_runs and "release edit" not in baseline_runs,
        "release-baseline.yml: the GitHub Release is created as a draft and not published there (release-finalize.yml publishes it)",
        errors,
    )
    for forbidden in ("gh pr merge", "git push"):
        require(
            forbidden not in texts["release-finalize.yml"],
            f"release-finalize.yml must not use `{forbidden}`: publishing a release merges nothing and pushes nothing",
            errors,
        )
    finalize_job = next(iter(yaml.safe_load(texts["release-finalize.yml"])["jobs"].values()))
    finalize_runs = [str(st.get("run", "")) for st in finalize_job["steps"]]
    verify_at = next((i for i, r in enumerate(finalize_runs) if "verify approval" in r and "--release" in r), None)
    publish_at = next((i for i, r in enumerate(finalize_runs) if "release edit" in r), None)
    require(
        verify_at is not None and publish_at is not None and verify_at < publish_at,
        "release-finalize.yml: `verify approval --release` must run before the release is published",
        errors,
    )
    ci_steps = yaml.safe_load(texts["ci-pipeline.yml"])["jobs"]["dhf-validation"]["steps"]
    require(
        any("verify approval" in str(st.get("run", "")) and "--since-ref" in str(st.get("run", "")) for st in ci_steps),
        "ci-pipeline.yml: the dhf-validation job (a required check) must run `verify approval --since-ref`",
        errors,
    )

    # The SOUP gate reads DHF/config/soup-sources.yaml (NuGet packages, container images) only when it is given
    # no --dependency-file; with one it silently checks npm and PyPI alone.
    soup_runs = [
        "\n".join(line for line in str(st.get("run", "")).splitlines() if not line.lstrip().startswith("#"))
        for st in ci_steps if "verify soup" in str(st.get("run", ""))
    ]
    require(
        bool(soup_runs) and not any("--dependency-file" in r for r in soup_runs),
        "ci-pipeline.yml: `verify soup` must run without --dependency-file so it reads DHF/config/soup-sources.yaml",
        errors,
    )

    for v in check_workflow_step_refs(texts):
        require(False, v, errors)

    if errors:
        for error in errors:
            print(f"ERROR: {error}", file=sys.stderr)
        return 1

    print("PASS: MedHarness contract checks passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
