"""Local author tools. Recompute typed backlinks from the current, validated subject."""

import shutil
from collections import defaultdict
from pathlib import Path
from tempfile import TemporaryDirectory

import yaml

from .common import ROOT, atomic, check, identity, read
from .compiler import Compiler

PROFILES = ("reading", "vocabulary", "questions", "full")
KINDS = (
    "unit",
    "chapter",
    "lesson",
    "term",
    "question",
    "card",
    "concept",
    "skill",
    "passage",
    "source",
    "library",
)


def new_project(directory, key, title, profile):
    identity(key, "platform ID")
    check(profile in PROFILES, "Select a supported example")
    target = Path(directory)
    check(not target.is_symlink() and not target.exists(), "Use a new project path")
    check(not target.resolve().is_relative_to(ROOT), "Keep the subject outside Learn Atlas")
    examples = ROOT / "examples"
    config = read(examples / f"{profile}.yaml")
    config.update(id=key, name=title or key)
    active = config["modules"]
    target.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="new-atlas-", dir=target.parent) as tmp:
        project = Path(tmp) / "project"
        content = project / "content"
        content.mkdir(parents=True)
        if active["lessons"]:
            shutil.copyfile(examples / "content/curriculum.yaml", content / "curriculum.yaml")
        for module in ("questions", "vocabulary", "lessons"):
            if active[module]:
                shutil.copytree(examples / "content" / module, content / module)
        path = project / "platform.yaml"
        atomic(path, yaml.safe_dump(config, sort_keys=False, allow_unicode=True).encode())
        Compiler(path, deterministic=True).compile()
        check(not target.is_symlink() and not target.exists(), "Destination now occupied")
        project.rename(target)
    return target / "platform.yaml"


def catalog(project, kind=None, key=None):
    """Describe explicit references only. Automatic in-text recognition stays contextual."""
    data = project.compile()
    nodes = {}
    forward = defaultdict(set)
    reverse = defaultdict(set)

    def node(kind, id, path, **values):
        ref = f"{kind}:{id}"
        check(ref not in nodes, f"Duplicate {ref}")
        nodes[ref] = {"kind": kind, "id": id, "path": path, **values}
        return ref

    def relative(path):
        return path.relative_to(project.root).as_posix()

    def edge(start, kind, keys):
        for item in keys:
            end = f"{kind}:{item}"
            forward[start].add(end)
            reverse[end].add(start)

    def cited(start, refs):
        for ref in refs:
            if len(ref) == 3:
                edge(start, "source", [ref[0]])

    for unit in data.get("units", []):
        ref = node("unit", unit["id"], "curriculum.yaml", title=unit["title"])
        edge(ref, "chapter", {data["lessons"][k]["chapter"] for k in unit["items"]})
    for cid, chapter in data.get("chapters", {}).items():
        node("chapter", cid, "curriculum.yaml", title=chapter["en"], number=chapter["number"])
    for (item, item_id), path in project.paths.items():
        entry = project.by_id[item][item_id]
        details = {"revision": entry["revision"]}
        if item == "lesson":
            details.update(number=entry["number"], title=entry["title"])
        else:
            details.update(title=entry["name"])
        current = node(item, item_id, relative(path), **details)
        for category, targets in project.dependencies[item, item_id].items():
            edge(current, category, targets)
        cited(current, entry["refs"].values())
        if item == "term":
            cited(current, entry.get("sources", []))
            cited(current, entry.get("mentions", []))
            cited(current, [x["ref"] for x in entry["examples"] if x.get("ref")])
        else:
            edge("chapter:" + entry["chapter"], "lesson", [item_id])
            for card_id, card in entry["cards"].items():
                edge(current, "card", [card_id])
                record = node(
                    "card", card_id, relative(path), member=f"cards/{card_id}/card.json", title=card["title"]
                )
                edge(record, "term", card.get("terms", []))
                edge(record, "question", card.get("items", []))
                edge(record, "library", card.get("libraries", []))

    for (item, item_id), (path, line) in project.locations.items():
        ref = node(item, item_id, relative(path), line=line)
        if item == "question":
            obj = data["questions"][item_id]
            nodes[ref]["revision"] = obj.get("revision", 1)
            nodes[ref]["tags"] = obj["concepts"]
            for link, field in (("lesson", "lessons"), ("term", "terms"), ("concept", "concepts")):
                edge(ref, link, obj.get(field, []))
            if "variantOf" in obj:
                edge(ref, "question", [obj["variantOf"]])
            if "passage" in obj:
                edge(ref, "passage", [obj["passage"]])
            cited(ref, obj.get("references", []))

    for group, name in (("topics", "concept"), ("skills", "skill")):
        for row in data.get("exam", {}).get(group, []):
            ref = node(name, row["id"], "exam-map.json", title=row["title"])
            edge(ref, "lesson", [*row.get("main", []), *row.get("more", [])])
            edge(ref, "question", row.get("questions", []))
            edge(ref, "skill", row.get("skills", []))
    for doc, path in project.binaries.items():
        node("source", doc, relative(path), title=data["docs"][doc]["label"])
    if "libraries" in data:
        libraries = read(project.at("shared-assets/index.json"))
        for library in data["libraries"]:
            node("library", library, "shared-assets/" + libraries[library]["path"])
    result = []
    for ref, entry in sorted(nodes.items()):
        if (kind and entry["kind"] != kind) or (key and entry["id"] != key):
            continue
        entry["uses"] = sorted(target for target in forward[ref] if target in nodes)
        entry["usedBy"] = sorted(source for source in reverse[ref] if source in nodes)
        result.append(entry)
    check(not key or result, "No such ID in enabled content")
    return result
