"""Authoring commands. Only explicit pack/build/import operations write project files."""

import argparse
import csv
import shutil
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from . import VERSION
from .build import build, runtime
from .catalog import KINDS, PROFILES, catalog, new_project
from .common import ROOT, as_file, atomic, check, dump, identity, read
from .compiler import Compiler
from .content import compile_package
from .diff import compare, lines, summary
from .export import standalone
from .package import Package
from .questions import import_bank


def checked(path, stable=False):
    p = Package.load(path, stable)
    value, deps = compile_package(p)
    return p, value, deps


def project(args, draft=None):
    c = Compiler(args.platform, args.content, getattr(args, "stable", False))
    if draft:
        c.overrides[draft.kind, draft.id] = draft
    c.compile()
    if draft:
        check((draft.kind, draft.id) in c.paths, "The draft is disabled in this project")
    return c


def single(args, draft, work):
    folder = work / "content"
    cfg = dict(
        version=1,
        id="preview-" + draft.kind,
        name="Preview",
        languages=draft.manifest["languages"],
        modules=dict(
            lessons=draft.kind == "lesson",
            vocabulary=draft.kind == "term",
            questions=False,
            statistics=False,
            mistakes=False,
            exams=False,
        ),
    )
    label = {"en": "Preview", "zh": "预览"}
    if draft.kind == "lesson":
        (folder / "lessons").mkdir(parents=True)
        chapters = [dict(id="example", title=label, lessons=[dict(id=draft.id)])]
        atomic(
            folder / "curriculum.yaml",
            as_file(dict(version=1, units=[dict(id="preview", title=label, chapters=chapters)])),
        )
    else:
        (folder / "vocabulary").mkdir(parents=True)
    args.platform = work / "platform.yaml"
    atomic(args.platform, as_file(cfg))
    return project(args, draft)


def preview(args):
    draft = checked(args.input)[0] if args.input else None
    check(args.platform or draft, "Pass a draft or --platform")
    with TemporaryDirectory(prefix="learn-preview-") as d:
        c = project(args, draft) if args.platform else single(args, draft, Path(d))
        c.config["storageKey"] = c.config["id"] + ".preview." + (draft.id if draft else "home")
        c.config.pop("legacyKeys", None)
        if draft:
            c.data["preview"] = {draft.kind: draft.id}
        dest = build(c, args.output)
    print(dest.resolve())


def scaffold(args):
    key = identity(args.id)
    dest = args.directory
    check(not dest.exists() and not dest.is_symlink(), "Choose a new workspace path")
    if args.kind == "lesson":
        files = {
            "manifest.json": as_file(
                dict(
                    id=key,
                    version=1,
                    format="lesson",
                    revision=1,
                    title={"en": "New lesson", "zh": "新课"},
                    languages=["en", "zh"],
                )
            ),
            "document/en.md": b":::section introduction\n## Start with an observation\n\nDescribe the evidence.\n:::\n",
            "document/zh.md": ":::section introduction\n## 从观察出发\n\n说明能看见的证据。\n:::\n".encode(),
        }
        Package.make(files).extract(dest)
    elif args.kind == "term":
        files = {
            "manifest.json": as_file(
                dict(id=key, version=1, format="term", revision=1, languages=["en", "zh"])
            ),
            "definition.json": as_file(
                dict(name=key, zh="词名", definition={"en": "Definition", "zh": "定义"}, aliases=[])
            ),
            "explanation/en.md": b"Explain the concept in plain language.\n",
            "explanation/zh.md": "从一个具体例子讲起。\n".encode(),
            "examples.json": as_file(
                [dict(en=f"Use {key} in context.", zh="写清句子的逻辑关系。", translation="填写准确译文。")]
            ),
        }
        Package.make(files).extract(dest)
    else:
        shutil.copytree(ROOT / "templates" / args.kind, dest)
        if args.kind == "question":
            target = dest / "items.jsonl"
            value = read(target)
            value["id"] = key
            atomic(target, (dump(value) + "\n").encode())
        else:
            target = dest / "card.json"
            item = read(target)
            item["id"] = key
            atomic(target, as_file(item))
    print(dest)


def parser():
    cli = argparse.ArgumentParser(prog="lesson", description="Learn Atlas content tools")
    cli.add_argument("--version", action="version", version=VERSION)
    sub = cli.add_subparsers(dest="action", required=True)

    def context(p):
        p.add_argument("--platform", type=Path, help="Subject platform.yaml")
        p.add_argument("--content", type=Path, help="Override its sibling content directory")

    p = sub.add_parser("new", help="Start a single subject from a working example")
    p.add_argument("id", help="New stable subject ID")
    p.add_argument("directory", type=Path)
    p.add_argument("--profile", choices=PROFILES, default="full")
    p.add_argument("--name", help="Display name")
    p = sub.add_parser("locate", help="Show active source paths and direct forward and reverse references")
    p.add_argument("id", nargs="?")
    p.add_argument("--kind", choices=KINDS)
    context(p)
    p.set_defaults(platform=Path("platform.yaml"))
    p = sub.add_parser("init", help="Create an editing workspace or card from a template")
    p.add_argument(
        "kind",
        choices=[
            "lesson",
            "term",
            "question",
            "animation",
            "simulation",
            "interactive",
            "experiment",
            "custom",
        ],
    )
    p.add_argument("id")
    p.add_argument("directory", type=Path)
    for action in ("unpack", "pack"):
        p = sub.add_parser(action)
        p.add_argument("input", type=Path)
        p.add_argument("output", type=Path)
        if action == "pack":
            context(p)
            p.add_argument(
                "--replace", action="store_true", help="Replace an existing package with the same identity"
            )
    p = sub.add_parser("validate", help="Check an archive, workspace or full subject")
    p.add_argument("input", type=Path, nargs="?")
    p.add_argument("--stable", action="store_true", help="Require byte-identical repacking")
    context(p)
    p = sub.add_parser("runtime", help="Write neutral web assets for an external course reader")
    p.add_argument("-o", "--output", required=True, type=Path)
    p = sub.add_parser("build")
    p.add_argument("platform", type=Path)
    p.add_argument("--content", type=Path)
    p.add_argument("-o", "--output", required=True, type=Path)
    p.add_argument("--hosted", action="store_true", help="Output directory for a same-origin progress server")
    p.add_argument("--stable", action="store_true")
    p = sub.add_parser("export", help="One offline lesson with linked questions, words and card libraries")
    p.add_argument("id", help="Stable lesson ID")
    p.add_argument("--platform", type=Path, required=True)
    p.add_argument("--content", type=Path)
    p.add_argument("-o", "--output", type=Path, required=True)
    p.add_argument("--with-sources", action="store_true", help="Include complete referenced PDF files")
    p = sub.add_parser("preview")
    p.add_argument("input", type=Path, nargs="?")
    p.add_argument("-o", "--output", type=Path, default=Path("preview.html"))
    context(p)
    p = sub.add_parser("diff", help="Compare archives and/or unpacked directories")
    p.add_argument("before", type=Path)
    p.add_argument("after", type=Path)
    group = p.add_mutually_exclusive_group()
    group.add_argument("--json", action="store_true")
    group.add_argument("--summary", action="store_true")
    p = sub.add_parser("import", help="Validate and merge CSV or JSONL questions")
    p.add_argument("input", type=Path)
    p.add_argument("output", type=Path)
    p.add_argument("--append", action="store_true")
    return cli


def run(args):
    cmd = args.action
    if cmd == "new":
        print(new_project(args.directory, args.id, args.name, args.profile))
    elif cmd == "locate":
        print(dump(catalog(project(args), args.kind, args.id), pretty=bool(args.id)))
    elif cmd == "init":
        scaffold(args)
    elif cmd == "unpack":
        checked(args.input)[0].extract(args.output)
    elif cmd == "pack":
        check(args.input.is_dir(), "Expected an editing directory")
        draft = checked(args.input)[0]
        if args.output.exists():
            check(args.replace, "Destination exists. Review lesson diff, then use --replace")
            before = Package.load(args.output)
            check(
                before.kind == draft.kind and before.id == draft.id,
                "Refusing to replace a different identity",
            )
        if args.platform:
            project(args, draft)
        draft.write(args.output)
        print(f"Packed {draft.kind} {draft.id} · {args.output}")
    elif cmd == "validate":
        if args.input and args.input.suffix in (".yaml", ".yml"):
            args.platform, args.input = args.input, None
        if not args.input and not args.platform:
            args.platform = Path("platform.yaml")
        draft = None
        if args.input:
            draft, _, deps = checked(args.input, args.stable)
            print(dump({"id": draft.id, "format": draft.kind, "dependencies": deps}))
        if args.platform:
            print(dump(dict(project(args, draft).stats)))
    elif cmd == "diff":
        report = compare(Package.load(args.before), Package.load(args.after))
        print(
            dump(report, True)
            if args.json
            else summary([report])
            if args.summary
            else "\n".join(lines(report))
        )
    elif cmd == "import":
        print(f"Bank now contains {import_bank(args.input, args.output, args.append)} questions")
    elif cmd == "export":
        read_only = standalone(project(args), args.id, args.with_sources)
        path = build(read_only, args.output)
        print(dump({"path": str(path), "lesson": args.id, "documents": len(read_only.binaries)}))
    elif cmd == "preview":
        preview(args)
    elif cmd == "runtime":
        check(not args.output.exists() or not any(args.output.iterdir()), "Use a new or empty destination")
        for name, data in runtime():
            atomic(args.output / name, data)
        print(f"Learn Atlas {VERSION} web runtime ready.")
    elif cmd == "build":
        c = project(args)
        output = build(c, args.output, args.hosted)
        print(dump({"path": str(output), "counts": dict(c.stats)}))


def main():
    try:
        run(parser().parse_args())
    except (OSError, ValueError, KeyError, TypeError, IndexError, csv.Error, RecursionError) as exc:
        print(f"lesson — {exc}", file=sys.stderr)
        return 2
    return 0
