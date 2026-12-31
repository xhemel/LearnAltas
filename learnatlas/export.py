"""Single-lesson delivery projection. Canonical packages are never changed."""

import re
from copy import deepcopy
from dataclasses import dataclass
from pathlib import Path

from .common import check
from .compiler import Compiler


@dataclass
class Edition:
    data: dict
    branding: dict
    binaries: dict[str, Path]

    @property
    def config(self):
        return self.data["platform"]

    def compile(self):
        return self.data


def standalone(project: Compiler, key: str, with_sources=False):
    """Build a closed, offline reading copy with its explicitly linked resources."""
    subject = project.compile()
    check(key in subject.get("lessons", {}), f"Unknown or disabled lesson {key}")
    lesson = deepcopy(subject["lessons"][key])
    original = project.dependencies["lesson", key]
    config = deepcopy(project.config)
    config.pop("legacyKeys", None)
    config.pop("distribution", None)
    config["storageKey"] = config["id"] + ".copy." + key
    modules = config["modules"]
    modules["exams"] = False
    result = {"platform": config, "preview": {"lesson": key}}
    unit = deepcopy(subject["units"][lesson["unit"] - 1])
    chapter = deepcopy(subject["chapters"][lesson["chapter"]])
    unit["items"] = [key]
    lesson["unit"] = chapter["unit"] = 1
    lesson["pre"] = []
    result.update(units=[unit], chapters={lesson["chapter"]: chapter}, lessons={key: lesson})

    def local_links(html, references):
        def replace(match):
            kind, item, body = match.groups()
            return match[0] if kind == "lesson" and item == key else body

        if not with_sources:
            # Render the original citation label when no PDF can be opened.
            html = re.sub(
                r'<button class="source" data-citation="([^"]+)" data-(?:lesson|term)-ref="[^"]+">([^<]*)</button>',
                lambda match: match[2] if len(references[match[1]]) == 3 else match[0],
                html,
            )
        return re.sub(r'<a href="#(lesson|ap)/([^"]+)">(.*?)</a>', replace, html, flags=re.S)

    def clean(obj):
        for name in ("html", "guide", "caption"):
            if name in obj:
                obj[name] = local_links(obj[name], lesson["refs"])

    clean(lesson)
    for nodes in lesson["document"].values():
        for node in nodes:
            clean(node)
    libraries = {name for card in lesson["cards"].values() for name in card.get("libraries", [])}
    if libraries:
        result["libraries"] = {name: subject["libraries"][name] for name in sorted(libraries)}

    wanted = set(original.get("term", []))
    refs = list(lesson["refs"].values())
    if modules["questions"]:
        qs = {k: deepcopy(q) for k, q in subject["questions"].items() if key in q.get("lessons", ())}
        for q in qs.values():
            q["lessons"] = [key]
            if q.get("variantOf") not in qs:
                q.pop("variantOf", None)
            wanted.update(q.get("terms", ()))
            refs.extend(q.get("references", ()))
        if qs:
            result["questions"] = qs
            result["passages"] = {
                q["passage"]: subject["passages"][q["passage"]] for q in qs.values() if q.get("passage")
            }
        modules["questions"] = any(q.get("scope") != "embedded" for q in qs.values())
        modules["mistakes"] &= modules["questions"]
    if modules["vocabulary"]:
        selected = [deepcopy(t) for t in subject["terms"] if t["id"] in wanted or key in t.get("lessons", ())]
        available = {t["id"] for t in selected}
        for t in selected:
            t["lessons"] = [key] if key in t.get("lessons", ()) else []
            t["contexts"] = {k: v for k, v in t.get("contexts", {}).items() if k == key}
            if t.get("excerpt", {}).get("lesson") != key:
                t.pop("excerpt", None)
            if t.get("contextFigure", {}).get("lesson") != key:
                t.pop("contextFigure", None)
            t["related"] = [i for i in t["related"] if i in available]
            t["explanation"] = {k: local_links(v, t["refs"]) for k, v in t["explanation"].items()}
            refs.extend(t["refs"].values())
            refs.extend(t.get("sources", ()))
            refs.extend(t.get("mentions", ()))
            refs.extend(x["ref"] for x in t["examples"] if x.get("ref"))
        if selected:
            result["terms"] = selected
            rules = deepcopy(subject.get("lookup", {}))
            rules["rules"] = [
                r for r in rules.get("rules", ()) if "target" not in r or r["target"] in available
            ]
            result["lookup"] = rules
        else:
            modules["vocabulary"] = False
    files = {}
    ids = {ref[0] for ref in refs if len(ref) == 3}
    if ids and not with_sources:
        result["sourceLabels"] = {k: subject["docs"][k]["label"] for k in ids}
    if with_sources:
        if ids:
            files = {k: project.binaries[k] for k in ids}
            result["docs"] = {k: subject["docs"][k] for k in ids}
            result["figures"] = {
                k: v for k, v in subject.get("figures", {}).items() if k.split(":")[0] in ids
            }
            result["corrections"] = [v for v in subject.get("corrections", ()) if v["ref"][0] in ids]
    return Edition(result, project.branding, files)
