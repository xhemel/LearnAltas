# ruff: noqa: E402 — load the trusted package under isolated Python (-I).
"""Review a candidate as data using the trusted checkout's interpreter, schema and configuration."""

import argparse
import ast
import os
import re
import subprocess
import sys
import tomllib
from html import escape
from pathlib import Path, PurePosixPath
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

import changes
import proposal
import trees
from learnatlas.common import Invalid, check, digest, loads, read
from learnatlas.compiler import Compiler
from learnatlas.content import compile_package
from learnatlas.package import Package, unzip
from learnatlas.questions import question

WORKFLOW = ".github/workflows/quality.yml"
PROFILES = ("full", "questions", "reading", "vocabulary")
VENDOR = {
    "pdf.mjs": "522ad2c83bc8a0010e7f0cc60d0892b77c8d2bf2c9702dc12288311d94270f42",
    "worker.mjs": "b4c8353ded0d88d2e2009574a29eb4e0c3ff7e942ecdf51ef5f71566a9667f31",
    "pdfjs.LICENSE": "0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594",
}
KNOWN_EXTENSIONS = set(
    ".txt .toml .html .css .svg .js .mjs .cjs .py .md .yml .yaml .json .jsonl .lock".split()
)
SPECIAL = set("LICENSE LICENSE-BioAtlas lesson .editorconfig .gitignore .gitattributes".split())
ROOTS = {
    ".github",
    "framework",
    "modules",
    "tools",
    "tests",
    "templates",
    "learnatlas",
    "examples",
    "schemas",
    "docs",
}
PRIVATE = re.compile(
    rb"-----BEGIN [A-Z ]*PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{32,}|github_pat_[A-Za-z0-9_]{35,}|"
    rb"JVBERi0[A-Za-z0-9+/]{32,}|data:application/pdf;base64,[A-Za-z0-9+/]{8,}|%PDF-\d|"
    rb"[\x22]format[\x22]\s*:\s*[\x22][^\x22]*(?:\.progress\.v\d+|-backup)[\x22]\s*,\s*[\x22](?:schema|rev)|"
    rb'<script type="application/octet-stream" id="bin-[^"]+">[A-Za-z0-9+/]{40,}',
    re.I,
)
SOURCE_CHECK = "Review local diagnostics. Private paths or content are withheld from this log."


def allowed(name):
    p = PurePosixPath(name)
    if (
        not re.fullmatch(r"[\w.+@ /-]{1,220}", name)
        or name.startswith(("/", "-"))
        or p.as_posix() != name
        or ".." in p.parts
        or (len(p.parts) > 1 and p.parts[0] not in ROOTS)
    ):
        return False
    if name.startswith("framework/vendor/"):
        return p.name in VENDOR and len(p.parts) == 3
    if any(
        part.casefold().startswith(".env")
        or part.lower()
        in {"secrets", "node_modules", "private", "originals", "evidence", "backups", "study-data", ".git"}
        for part in p.parts
    ):
        return False
    if p.suffix in (".term", ".lesson"):
        folder = "vocabulary" if p.suffix == ".term" else "lessons"
        return name.startswith(f"examples/content/{folder}/")
    if p.suffix == ".jsonl":
        return name.startswith(("templates/question/", "examples/content/questions/"))
    if p.suffix == ".html":
        return name in ("framework/ui/shell.html", "framework/cards/frame.html")
    if p.name.lower() in ("platform.json", "platform.yaml", "platform.yml") or p.name.endswith(
        ("-backup.json", "-site.json")
    ):
        return False
    return name in SPECIAL or p.suffix in KNOWN_EXTENSIONS


def inspect_file(path, blob):
    """Checks which must pass before an excerpt is eligible for public display."""
    check(allowed(path), "Unexpected public path")
    check(len(blob) > 0, "Empty file")
    suffix = PurePosixPath(path).suffix
    if path.startswith("framework/vendor/"):
        check(digest(blob) == VENDOR[PurePosixPath(path).name], "Bundled library differs")
        return
    if suffix in (".lesson", ".term"):
        files = unzip(blob)
        for name, raw in files.items():
            check(not name.lower().endswith(".pdf") and not PRIVATE.search(raw), "Private member")
            if name.endswith(".js"):
                syntax_js(raw)
        p = Package.make(files, path, verify=True)
        check("." + p.kind == suffix and blob == p.canonical(), "Repack with lesson pack")
        compile_package(p)
        return
    check(b"\0" not in blob and not PRIVATE.search(blob), "Private input")
    source = blob.decode("utf-8")
    check(
        source.endswith("\n")
        and not source.endswith("\n\n")
        and not source.startswith("\ufeff")
        and "\r" not in source,
        "Expected UTF-8 with LF and exactly one final newline",
    )
    check(
        not re.search(r"[ \t]+$|^(?:<{7} .*|={7}|>{7} .*)$", source, re.M),
        "Trailing whitespace or merge marker",
    )
    if suffix == ".py" or path == "lesson":
        ast.parse(source, filename="<candidate>")
    if suffix in (".js", ".mjs", ".cjs"):
        syntax_js(blob, "module" if suffix == ".mjs" else "commonjs")
    if suffix == ".toml":
        tomllib.loads(source)
    if suffix == ".json" or path == "package-lock.json":
        loads(blob)
    if suffix == ".jsonl":
        for line in blob.splitlines():
            if line.strip():
                loads(line)


def syntax_js(blob, mode="commonjs"):
    proc = subprocess.run(
        ["node", "--check", "--input-type=" + mode], input=blob, capture_output=True, timeout=15
    )
    check(not proc.returncode, "Check JavaScript syntax")


def workflow(path):
    cfg = read(path)
    events = cfg["on"]
    check(set(events) == {"pull_request", "push", "merge_group"}, "Restore event coverage")
    pr = events["pull_request"]
    check(
        set(pr) == {"types", "branches"}
        and pr["branches"] == ["main"]
        and {"edited", "synchronize", "opened", "reopened", "ready_for_review", "converted_to_draft"}
        <= set(pr["types"])
        and events["push"] == {"branches": ["main"]}
        and events["merge_group"] == {"types": ["checks_requested"]},
        "Keep the full main, PR and merge group events without filters",
    )
    check(cfg["permissions"] == {"contents": "read"}, "Only read-only contents are needed")
    check(list(cfg["jobs"]) == ["quality"], "Keep a stable required status")
    job = cfg["jobs"]["quality"]
    check(
        job["name"] == "Learn Atlas quality"
        and set(job) == {"name", "runs-on", "timeout-minutes", "steps"}
        and job["runs-on"] == "ubuntu-24.04"
        and 5 <= job["timeout-minutes"] <= 30,
        "Keep the required job and reviewed runner",
    )
    steps = job["steps"]
    actions = [
        (
            "checkout",
            {
                "persist-credentials": False,
                "submodules": False,
                "fetch-depth": 1,
                "ref": "${{ github.event.pull_request.base.sha || github.event.merge_group.base_sha || github.sha }}",
            },
        ),
        ("setup-python", {"python-version": "3.12"}),
        ("setup-node", {"node-version": "24", "package-manager-cache": False}),
    ]
    commands = [
        [
            "python -m pip install --only-binary=:all: --require-hashes -r requirements.lock -r quality.lock -r browser.lock",
            "npm ci --ignore-scripts --no-audit --no-fund",
        ],
        ["python -I -B tools/quality.py ci"],
        [
            "python -B -m unittest discover -s tests -v",
            "TZ=America/New_York node tests/progress.cjs",
            "TZ=Asia/Shanghai node tests/progress.cjs",
        ],
        ["python -m playwright install --with-deps chromium", "python -I -B tools/browser_check.py"],
    ]
    check(len(steps) == len(actions) + len(commands), "Keep each trusted action and check")
    for step, (name, options) in zip(steps[: len(actions)], actions, strict=True):
        check(
            set(step) == {"name", "uses", "with"}
            and re.fullmatch(r"actions/" + name + r"@[0-9a-f]{40}", step["uses"])
            and step["with"] == options,
            "Use the reviewed, pinned actions and trusted base",
        )
    for step, expected in zip(steps[len(actions) :], commands, strict=True):
        check(
            set(step) == {"name", "run"} and step["run"].strip().splitlines() == expected,
            "Run the reviewed preflight and tests unconditionally",
        )


def validate_tree(folder):
    """Only the trusted renderer parses proposed education data. No candidate modules are imported."""
    for path in folder.rglob("*"):
        if path.suffix in (".yml", ".yaml"):
            read(path)
    workflow(folder / WORKFLOW)
    for name in PROFILES:
        Compiler(folder / "examples" / (name + ".yaml"), deterministic=True).compile()
    for template in ("lesson", "term"):
        compile_package(Package.load(folder / "templates" / template))
    for path in (folder / "templates/question").glob("*.jsonl"):
        for line in path.read_bytes().splitlines():
            if line.strip():
                question(loads(line))
    for template in ("interactive", "simulation", "animation", "experiment", "custom"):
        path = folder / "templates" / template
        files = {"manifest.json": Package.load(folder / "templates/lesson").files["manifest.json"]}
        key = read(path / "card.json")["id"]
        for asset in path.rglob("*"):
            if asset.is_file():
                files[f"cards/{key}/{asset.relative_to(path).as_posix()}"] = asset.read_bytes()
        for lang in ("en", "zh"):
            files["document/" + lang + ".md"] = f":::card {key}\n:::\n".encode()
        compile_package(Package.make(files))


def formatted(folder):
    config = str(ROOT / "pyproject.toml")
    py = [str(p) for p in sorted(folder.rglob("*.py"))] + [str(folder / "lesson")]
    js = [
        str(p)
        for p in sorted(folder.rglob("*"))
        if p.suffix in (".js", ".cjs") and p.relative_to(folder).parts[0] in ("framework", "modules", "tests")
    ]
    prettier = ROOT / "node_modules/prettier/bin/prettier.cjs"
    checks = [
        (["ruff", "check", "--no-cache", "--config", config, *py], "ruff check"),
        (["ruff", "format", "--no-cache", "--check", "--config", config, *py], "ruff format"),
        (
            [
                "node",
                str(prettier),
                "--check",
                "--config",
                str(ROOT / ".prettierrc.json"),
                "--no-editorconfig",
                "--ignore-path",
                os.devnull,
                *js,
            ],
            "npm run format",
        ),
    ]
    for args, fix in checks:
        if subprocess.run(args, cwd=ROOT, capture_output=True, timeout=90).returncode:
            raise Invalid(f"Run {fix} locally")


def inspect(snapshot, before=None, ci=False, format_check=True):
    files, errors = snapshot.files, []
    if snapshot.proposal:
        errors.extend(proposal.validate(*snapshot.proposal, snapshot.changed))
    if not trees.ignores_exports(files.get(".gitignore")):
        errors.append("Restore ignore coverage for workspaces, private sources and progress exports.")
    template = files.get(".github/pull_request_template.md", b"").decode(errors="replace")
    if not {"summary", "verification", "privacy", "visual evidence"} <= proposal.sections(template).keys():
        errors.append("Align the PR template with the validator.")
    if f"- [ ] {proposal.CHECK}" not in template:
        errors.append("Restore the privacy check in the PR template.")
    with TemporaryDirectory(prefix="learn-atlas-data-") as tmp:
        folder = Path(tmp)
        invalid = False
        for name, blob in sorted(files.items()):
            try:
                inspect_file(name, blob)
                path = folder / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(blob)
            except (
                OSError,
                ValueError,
                SyntaxError,
                TypeError,
                RecursionError,
                KeyError,
                IndexError,
            ) as error:
                invalid = True
                if not ci:
                    errors.append(f"{name} — {str(error)[:180]}")
                elif allowed(name) and not PRIVATE.search(blob):
                    errors.append(f"Check {name} locally for format, syntax or package integrity.")
                else:
                    errors.append(SOURCE_CHECK)
        if invalid:
            return errors, ""
        try:
            validate_tree(folder)
            if format_check:
                formatted(folder)
        except (OSError, ValueError, TypeError, KeyError, IndexError, RecursionError) as error:
            if not ci or str(error) in {
                "Run ruff check locally",
                "Run ruff format locally",
                "Run npm run format locally",
            }:
                errors.append(str(error)[:220])
            else:
                errors.append(
                    "Content checks failed. Run python -I -B tools/quality.py for local diagnostics."
                )
            return errors, ""
    return errors, changes.review_notes(before or {}, files)


def report(errors, notes, ci):
    errors = list(dict.fromkeys(errors))
    status = "failed" if errors else "passed"
    print(f"Learn Atlas quality {status}")
    for problem in errors[:40]:
        print("Check • " + problem)
    path = os.environ.get("GITHUB_STEP_SUMMARY") if ci else None
    if path:
        with open(path, "a", encoding="utf-8") as out:
            out.write("## Learn Atlas quality " + status + "\n\n")
            for problem in errors[:40]:
                out.write("- " + escape(problem).replace("@", "&#64;") + "\n")
            out.write("\n" + notes + "\n")
    elif notes:
        print(notes)
    return int(bool(errors))


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("mode", nargs="?", choices=["ci", "local"], default="local")
    cli.add_argument("--staged", action="store_true")
    cli.add_argument("--base")
    cli.add_argument("--title")
    cli.add_argument("--body-file", type=Path)
    args = cli.parse_args()
    ci = args.mode == "ci"
    if (args.title is not None) != bool(args.body_file):
        cli.error("Pass --title and --body-file together")
    try:
        if ci:
            check(not any([args.staged, args.title, args.base]), "Unexpected CI arguments")
            snapshot = trees.current_event()
            base = "HEAD"
        else:
            base = trees.comparison(args.base or "auto")[1] if args.base or args.title else "HEAD"
            snapshot = trees.local(args.staged, base=base)
            if args.title:
                snapshot.proposal = (args.title, args.body_file.read_text(encoding="utf-8"))
        oid = trees.git("rev-parse", base).decode().strip()
        before = trees.read_tree(oid)
        errors, notes = inspect(snapshot, before, ci)
    except (
        OSError,
        ValueError,
        TypeError,
        KeyError,
        IndexError,
        subprocess.TimeoutExpired,
        RecursionError,
    ) as exc:
        errors, notes = [SOURCE_CHECK if ci else str(exc)[:300]], ""
    return report(errors, notes, ci)


if __name__ == "__main__":
    sys.exit(main())
