"""Resolve package-local documents, interactive assets, references and dependencies."""

import re
from collections import defaultdict
from math import isclose

from .common import check, identity, mime, put, relative, url, validate
from .markdown import Document, external, plain

ALL = dict.fromkeys(("lessons", "vocabulary", "questions", "exams", "mistakes", "statistics"), True)
CARD_TYPES = ("mcq", "ap", "short", "matching", "sorting", "drag")


def reference(record):
    check(isinstance(record, list) and len(record) in (2, 3), "Expected a page range or a named HTTPS source")
    if len(record) == 2:
        check(isinstance(record[0], str) and record[0] and isinstance(record[1], str), "Invalid source")
        external(record[1])
    else:
        identity(record[0], "source")
        check(
            all(type(x) is int for x in record[1:]) and 1 <= record[1] <= record[2],
            f"Invalid page range {record}",
        )
    return record


def translated(value, languages):
    if isinstance(value, dict):
        check(
            set(value) >= set(languages)
            and all(isinstance(value[x], str) and value[x].strip() for x in languages),
            f"Missing translation in {str(value)[:120]}",
        )


def lang(value, code):
    if isinstance(value, str):
        return value
    return value.get(code, value.get("en"))


def render_card(package, path, used):
    obj = package.json(path)
    validate("card", obj, path)
    root = "cards/" + identity(obj["id"]) + "/"
    check(path == root + "card.json", f"Card folder must be named {obj['id']}")
    used.add(path)
    mode, kind = obj["mode"], obj["type"]
    langs = package.manifest["languages"]
    translated(obj["title"], langs)
    for key in ("prompt",):
        if key in obj:
            translated(obj[key], langs)

    def asset(name, suffix=None):
        p = root + relative(name)
        check(p in package.files and (not suffix or p.endswith(suffix)), f"Missing or invalid card asset {p}")
        used.add(p)
        return p

    def image(name):
        p = asset(name)
        check(mime(p).startswith("image/"), f"Expected image {p}")
        return url(p, package.files[p])

    check("frames" not in obj or mode in ("frames", "custom"), f"Incompatible frame list in {path}")
    check("model" not in obj or mode == "model", f"Incompatible model in {path}")
    if mode == "practice":
        check(kind in CARD_TYPES and obj.get("items"), f"{path} needs graded questions")
    else:
        check(kind not in CARD_TYPES, f"{path} graded cards require practice mode")
    if mode != "custom":
        check(
            not any(k in obj for k in ("entry", "style", "libraries", "assets")), "Code requires custom mode"
        )
        check(mode == "practice" or not obj.get("items"), "Only custom or practice cards accept question IDs")
    if mode == "custom":
        obj["script"] = package.text(asset(obj.get("entry", "index.js"), ".js"))
        check(obj["script"].strip(), f"Missing entry code {path}")
        if "style" in obj:
            obj["css"] = package.text(asset(obj["style"], ".css"))
        resources = {}
        for name in obj.get("assets", []):
            p = asset(name)
            resources[name] = (
                package.text(p)
                if mime(p).startswith("text/") or p.endswith(".json")
                else url(name, package.files[p])
            )
        obj["resources"] = resources
    if mode == "model":
        check("model" in obj, f"Missing model in {path}")
        model = package.json(asset(obj["model"], ".json"))
        validate("model", model, path)
        count = len(model["states"])
        lo, step = model.get("min", 0), model.get("step", 1)
        last = lo + step * (count - 1)
        check(
            abs(lo) < 1e12 and abs(last) < 1e12 and 1e-12 <= step < 1e12 and (count == 1 or last > lo),
            f"Invalid model bounds in {path}",
        )
        check(
            model.get("initial", 0) < count and isclose(model.get("max", last), last),
            f"Initial selection or upper bound does not match states in {path}",
        )
        if "axis" in model:
            translated(model["axis"], langs)
        for preset in model.get("presets", []):
            translated(preset["label"], langs)
            i = (preset["value"] - lo) / step
            check(
                0 <= round(i) < count and isclose(i, round(i), abs_tol=1e-8),
                f"Preset has no matching state in {path}",
            )
        for state in model["states"]:
            check(
                isinstance(state, dict) and "label" in state and "caption" in state and "image" in state,
                f"Expected label, caption and image for each state in {path}",
            )
            for k in ("label", "caption"):
                translated(state[k], langs)
            if isinstance(state["image"], dict):
                translated(state["image"], langs)
                state["image"] = {k: image(v) for k, v in state["image"].items()}
            else:
                state["image"] = image(state["image"])
        obj["model"] = model
    if mode == "frames":
        check(obj.get("frames"), f"Missing frames {path}")
    ids = set()
    for frame in obj.get("frames", ()):
        check(mode == "custom" or "caption" in frame, f"Missing frame caption {path}")
        identity(frame["id"], "frame")
        check(frame["id"] not in ids, f"Duplicate frame {frame['id']}")
        ids.add(frame["id"])
        for key in ("caption", "label", "alt"):
            if key in frame:
                translated(frame[key], langs)
        if "image" in frame:
            frame["image"] = image(frame["image"])
    return obj


def docs(package, refs, modules, used, deps):
    languages = package.manifest["languages"]
    check(languages[0] == "en", f"{package.id} must start with English")
    content = {}
    expected_links = None
    prefix = "document" if package.kind == "lesson" else "explanation"
    for code in languages:
        f = f"{prefix}/{code}.md"
        used.add(f)
        source = package.text(f)
        document = Document(package, code, refs, modules)
        if package.kind == "term":
            check(
                not re.search(r"(?im)^\s*:::|<(?:iframe|script|object|embed|form)\b", source),
                f"Term {package.id} cannot contain interactive content",
            )
            content[code] = document.render(source)
            check(plain(content[code]), f"Empty explanation for {package.id}")
        else:
            content[code] = document.parse(source)
            if code != "en":

                def signature(nodes):
                    return [
                        (
                            n["kind"],
                            n["id"],
                            n.get("ref"),
                            n.get("html", "").count("<li>") if n["kind"] == "goals" else None,
                        )
                        for n in nodes
                    ]

                check(
                    signature(content[code]) == signature(content["en"]),
                    f"Unaligned bilingual blocks in {package.id}",
                )
            links = {k: set(v) for k, v in document.refs.items() if k != "term"}
            check(
                expected_links is None or expected_links == links,
                f"Unaligned bilingual links in {package.id}",
            )
            expected_links = links
        for kind, ids in document.refs.items():
            if kind != "source":
                deps[kind].update(ids)
        used.update(document.assets)
    return content


def compile_package(package, modules=ALL):
    m = package.manifest
    deps = defaultdict(set)
    refs = {}
    used = {"manifest.json"}
    if "references.json" in package.files:
        used.add("references.json")
        refs = package.json("references.json")
        check(isinstance(refs, dict), "Expected a map of source references")
        for key, ref in refs.items():
            identity(key)
            reference(ref)
    text = docs(package, refs, modules, used, deps)
    out = {"id": m["id"], "revision": m["revision"], "refs": refs, "aliases": m.get("aliases", [])}
    if package.kind == "term":
        used.update({"definition.json", "examples.json"})
        definition, examples = package.json("definition.json"), package.json("examples.json")
        validate("definition", definition, m["id"])
        validate("examples", examples, m["id"])
        if "zh" in m["languages"]:
            check(
                definition.get("zh") and all(x.get("zh") or x.get("translation") for x in examples),
                f"{package.id} needs a Chinese name and example guide or translation",
            )
        translated(definition["definition"], m["languages"])
        for ref in (*definition.get("sources", ()), *definition.get("mentions", ())):
            reference(ref)
        if excerpt := definition.get("excerpt"):
            deps["lesson"].add(excerpt["lesson"])
        if figure := definition.get("contextFigure"):
            deps["lesson"].add(figure["lesson"])
        for example in examples:
            if example.get("translationKind"):
                check(example.get("translation"), f"Missing attributed translation in {package.id}")
            if example.get("ref"):
                reference(example["ref"])
            forms = {
                name.casefold()
                for name in (definition["name"], *definition["aliases"], *definition.get("forms", []))
            }
            previous = 0
            for start, end in example.get("spans", ()):
                check(
                    previous <= start < end <= len(example["en"])
                    and example["en"][start:end].casefold() in forms,
                    f"Example highlight must match a registered spelling in {package.id}",
                )
                previous = end
        if name := definition.get("illustration"):
            check(
                name.startswith("images/") and name in package.files and mime(name).startswith("image/"),
                f"Missing term illustration {name}",
            )
            used.add(name)
            definition["illustration"] = url(name, package.files[name])
        for lesson, value in definition.get("contexts", {}).items():
            identity(lesson)
            translated(value, m["languages"])
            deps["lesson"].add(lesson)
        deps["lesson"].update(m.get("lessons", ()))
        deps["term"].update(m.get("related", ()))
        out.update(
            {
                "term": definition,
                "examples": examples,
                "explanation": text,
                "related": m.get("related", []),
                "lessons": m.get("lessons", []),
                "legacyKey": m.get("legacyKey"),
            }
        )
    else:
        for field in ("title", "summary", "prompt"):
            if field in m:
                translated(m[field], m["languages"])
        if "document/guide.zh.md" in package.files:
            used.add("document/guide.zh.md")
            guide = Document(package, "zh", refs, modules)
            out["guide"] = guide.render(package.text("document/guide.zh.md"))
            used.update(guide.assets)
            for field, keys in guide.refs.items():
                if field != "source":
                    deps[field].update(keys)
        cards = {}
        for name in package.files:
            if name.startswith("cards/") and name.endswith("/card.json"):
                card = render_card(package, name, used)
                put(cards, card["id"], card, "card")
                deps["question"].update(card.get("items", []))
                deps["term"].update(card.get("terms", []))
                deps["library"].update(card.get("libraries", []))
        slots = set()
        for node in text["en"]:
            if node["kind"] == "card":
                check(node["id"] in cards, f"Unknown card {node['id']} in {m['id']}")
                slots.add(node["id"])
            if node["kind"] == "question":
                deps["question"].add(node["id"])
        check(slots == cards.keys(), f"Unplaced card(s) in {m['id']} {sorted(cards.keys() - slots)}")
        for field in ("terms", "highlights"):
            deps["term"].update(m.get(field, ()))
        deps["lesson"].update(m.get("prerequisites", ()))
        out.update(
            {
                "title": m["title"],
                "document": text,
                "cards": cards,
                "terms": m.get("terms", []),
                "highlights": m.get("highlights", []),
                "pre": m.get("prerequisites", []),
                "prompt": m.get("prompt", m["title"]),
                "tags": m.get("tags", []),
            }
        )
    extra = package.files.keys() - used
    check(not extra, f"Unreferenced or forbidden files in {package.id} {sorted(extra)[:4]}")
    return out, {kind: sorted(values) for kind, values in deps.items()}
