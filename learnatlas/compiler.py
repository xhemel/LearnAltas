"""The only bridge from an authoring tree to a runtime subject."""

import re
from collections import Counter, defaultdict
from pathlib import Path

from . import citations
from .common import (
    RESERVED,
    Invalid,
    check,
    digest,
    identity,
    mime,
    path_under,
    put,
    read,
    relative,
    url,
    validate,
)
from .content import compile_package, reference, translated
from .markdown import external
from .package import Package
from .questions import bank


def platform(path):
    value = read(path)
    validate("platform", value, path.name)
    identity(value["id"])
    header = value.get("distribution", {}).get("header", "X-Learn")
    check(re.fullmatch(r"X-[a-zA-Z0-9-]{1,40}", header), "Expected an X- prefix for sync headers")
    m = value["modules"]
    m.setdefault("cards", m["lessons"])
    check(not m["cards"] or m["lessons"], "Lesson cards require lessons")
    check(any(m[k] for k in ("lessons", "vocabulary", "questions")), "Choose a primary learning module")
    check(not m["mistakes"] or m["questions"], "Mistakes requires questions")
    check(not m["exams"] or m["lessons"] or m["questions"], "Exams needs reading or practice")
    check(
        value["languages"][0] == "en" and value.get("locale", "en") in value["languages"],
        "English must be available, and the initial language must be enabled",
    )
    for k, steps in value.get("scheduler", {}).items():
        check(steps == sorted(steps) and steps[-1] <= 3650, f"Check {k} review intervals")
    return value


class Compiler:
    def __init__(self, config, content=None, deterministic=False):
        self.config = platform(Path(config))
        self.config_path = Path(config)
        self.root = Path(content) if content is not None else Path(config).parent / "content"
        check(
            self.root.is_dir() and not self.root.is_symlink(),
            f"Missing or unsafe content directory {self.root}",
        )
        self.modules = self.config["modules"]
        self.deterministic = deterministic
        self.paths = {}
        self.locations = {}
        self.binaries = {}
        self.branding = {}
        for key, name in self.config.get("branding", {}).items():
            path = self.at("shared-assets/" + relative(name))
            check(
                mime(name).startswith("image/") and path.stat().st_size <= 2 * 1024**2,
                "Expected a small brand image",
            )
            self.branding[key] = url(name, path.read_bytes())
        self.data = {"platform": self.config}
        self.deps = defaultdict(set)
        self.by_id = {"term": {}, "lesson": {}, "question": {}, "library": {}, "card": {}, "concept": {}}
        self.aliases = defaultdict(dict)
        self.refs = []
        self.stats = Counter()
        self.overrides = {}
        self.dependencies = {}
        self._done = False

    def at(self, name):
        return path_under(self.root, name)

    def alias(self, kind, value):
        for key in list(value.get("aliases", [])) + [value["id"]]:
            put(self.aliases[kind], key, value["id"], f"{kind} identity or alias")

    def packages(self, folder, kind):
        base = self.at(folder)
        check(base.is_dir(), f"Missing content/{folder}")
        drafts = {key: obj for (category, key), obj in self.overrides.items() if category == kind}

        def sources():
            for p in sorted(base.rglob("*")):
                if p.name in (".DS_Store", "Thumbs.db") and p.is_file() and not p.is_symlink():
                    continue
                if p.is_dir() and not p.is_symlink():
                    continue
                check(
                    not p.is_symlink() and p.suffix == "." + kind,
                    f"Expected .{kind} packages only in {base} — {p}",
                )
                old = Package.load(p, self.deterministic)
                yield p, drafts.pop(old.id, old)
            for draft in drafts.values():
                yield Path(draft.source), draft

        for p, package in sources():
            try:
                check(
                    set(self.config["languages"]).issubset(package.manifest["languages"]),
                    f"Missing platform language for {package.id}",
                )
                obj, depends = compile_package(package, self.modules)
                self.alias(kind, obj)
                put(self.by_id[kind], package.id, obj, kind)
                self.paths[kind, package.id] = p
                self.dependencies[kind, package.id] = depends
                for target, ids in depends.items():
                    self.deps[target].update(ids)
                self.refs.extend(obj["refs"].values())
            except (Invalid, UnicodeError, KeyError, TypeError, IndexError) as exc:
                raise Invalid(f"{p} — {exc}") from exc
        check(self.by_id[kind], f"No packages in {base}")

    def lessons(self):
        curriculum = read(self.at("curriculum.yaml"))
        validate("curriculum", curriculum)
        self.packages("lessons", "lesson")
        order, units, chapters, unique_units = {}, [], {}, {}
        for index, unit in enumerate(curriculum["units"], 1):
            ids = []
            put(unique_units, unit["id"], unit, "unit")
            translated(unit["title"], self.config["languages"])
            for chapter in unit["chapters"]:
                translated(chapter["title"], self.config["languages"])
                key = chapter["id"]
                put(
                    chapters,
                    key,
                    {
                        **chapter["title"],
                        "number": chapter.get("number", str(len(chapters) + 1)),
                        "unit": index,
                        "tag": chapter.get("tag", ""),
                    },
                    "chapter",
                )
                for n, item in enumerate(chapter["lessons"], 1):
                    lesson_id = item["id"]
                    ids.append(lesson_id)
                    put(
                        order,
                        lesson_id,
                        {
                            "number": item.get("number", f"{chapters[key]['number']}.{n}"),
                            "chapter": key,
                            "unit": index,
                        },
                        "lesson position",
                    )
            units.append({"id": unit["id"], "title": unit["title"], "items": ids})
        catalog = self.by_id["lesson"]
        check(
            order.keys() == catalog.keys(),
            f"Curriculum mismatch {sorted(order.keys() ^ catalog.keys())[:12]}",
        )
        for key, row in catalog.items():
            row.update(order[key])
            check(key not in row["pre"], f"Self-prerequisite {key}")
            if not self.modules["cards"]:
                row["cards"] = {}
            else:
                row["cards"] = {
                    k: v
                    for k, v in row["cards"].items()
                    if v["mode"] != "practice" or self.modules["questions"]
                }
            for lang, nodes in row["document"].items():
                row["document"][lang] = [
                    n
                    for n in nodes
                    if (n["kind"] != "card" or n["id"] in row["cards"])
                    and (n["kind"] != "question" or (self.modules["questions"] and self.modules["cards"]))
                ]
            for card in row["cards"].values():
                self.alias("card", card)
                put(self.by_id["card"], card["id"], key, "card")
                if not self.modules["questions"]:
                    card.pop("items", None)
            counts = Counter(x["kind"] for x in row["document"]["en"])
            for field, count in counts.items():
                self.stats[field] += count
        self.data.update({"units": units, "chapters": chapters, "lessons": catalog})
        self.stats.update(units=len(units), chapters=len(chapters), lessons=len(order))
        if self.modules["cards"]:
            self.libraries()
        else:
            self.deps.pop("library", None)

    def libraries(self):
        if not self.deps["library"]:
            return
        mapping = read(self.at("shared-assets/index.json"))
        validate("libraries", mapping)
        for key in sorted(self.deps["library"]):
            check(key in mapping, f"Unknown shared asset {key}")
            item = mapping[key]
            path = self.at("shared-assets/" + relative(item["path"]))
            raw = path.read_bytes()
            check(
                path.suffix in (".js", ".css") and digest(raw) == item["sha256"],
                f"Missing or changed shared asset {key}",
            )
            put(self.by_id["library"], key, {"type": mime(path.name), "text": raw.decode()}, "library")
        self.data["libraries"] = self.by_id["library"]

    def terms(self):
        self.packages("vocabulary", "term")
        items = self.by_id["term"]
        order = self.at("vocabulary-order.json")
        ids = (
            read(order)
            if order.is_file()
            else sorted(items, key=lambda k: items[k]["term"]["name"].casefold())
        )
        check(isinstance(ids, list) and all(isinstance(k, str) for k in ids), "Expected a list of term IDs")
        named = set(ids)
        ids.extend(key for key in items if key not in named and ("term", key) in self.overrides)
        check(
            len(ids) == len(items) and set(ids) == items.keys(), "Vocabulary order must contain each ID once"
        )
        records, names, keys = [], set(), set()
        for key in ids:
            item = items[key]
            row = item.pop("term")
            name = row["name"].lower()
            check(name not in names, f"Duplicate word {name}")
            names.add(name)
            persistent = item["legacyKey"] or key
            check(
                persistent not in keys and persistent not in RESERVED and len(persistent) <= 256,
                f"Invalid or duplicate progress key for {key}",
            )
            check(
                persistent not in self.aliases["term"] or self.aliases["term"][persistent] == key,
                f"Ambiguous word identity {persistent}",
            )
            keys.add(persistent)
            item["idAliases"] = item.pop("aliases", [])
            item.update(row)
            if not self.modules["lessons"]:
                item.pop("contexts", None)
                item.pop("lessons", None)
                item.pop("excerpt", None)
                item.pop("contextFigure", None)
            elif excerpt := row.get("excerpt"):
                lesson = self.data["lessons"].get(excerpt["lesson"])
                check(
                    lesson
                    and any(
                        n["kind"] == "section" and n["id"] == excerpt["section"]
                        for n in lesson["document"]["en"]
                    ),
                    f"Invalid excerpt in {key}",
                )
            if figure := item.get("contextFigure"):
                lesson = self.data["lessons"].get(figure["lesson"])
                check(
                    lesson
                    and any(
                        n["kind"] in ("figure", "inset") and n["id"] == figure["figure"]
                        for n in lesson["document"]["en"]
                    ),
                    f"Invalid figure in {key}",
                )
            self.refs.extend(row.get("sources", []))
            self.refs.extend(row.get("mentions", []))
            self.refs.extend(e["ref"] for e in item["examples"] if e.get("ref"))
            records.append(item)
        self.data["terms"] = records
        rules = self.at("lookup.json")
        if rules.exists():
            rules = read(rules)
            validate("lookup", rules)
            for rule in rules.get("rules", []):
                check(
                    any(rule.get(k) for k in ("before", "after", "context", "chapters")),
                    "A lookup rule needs at least one context condition",
                )
                if rule.get("target"):
                    self.deps["term"].add(rule["target"])
            self.data["lookup"] = rules
        self.stats["terms"] = len(records)

    def questions(self):
        items, passages = bank(self.at("questions"), self.locations)
        check(items and any(q.get("scope") != "embedded" for q in items.values()), "Empty standalone bank")
        self.by_id["question"] = items
        for q in items.values():
            self.alias("question", q)
            self.refs.extend(q.get("references", ()))
            for target, field in (("lesson", "lessons"), ("term", "terms")):
                if self.modules["lessons" if target == "lesson" else "vocabulary"]:
                    self.deps[target].update(q.get(field, []))
                else:
                    q.pop(field, None)
        self.data.update(questions=items, passages=passages)
        self.stats["questions"] = sum(q.get("scope") != "embedded" for q in items.values())
        self.stats["embeddedChecks"] = len(items) - self.stats["questions"]
        self.stats["passages"] = len(passages)

    def exams(self):
        path = self.at("exam-map.json")
        if not path.is_file():
            check(self.modules["questions"], "An exam index requires topics or a question bank")
            return
        exam = read(path)
        validate("exam", exam)
        for field in ("url", "home", "updates"):
            if field in exam:
                external(exam[field])
        skills = {}
        for row in exam.get("skills", []):
            put(skills, row["id"], row, "skill")
            identity(exam.get("skillPrefix", "skill-") + row["id"], "qualified skill")
        for rows, group in ((exam.get("topics", []), "topics"), (exam.get("skills", []), "skills")):
            for row in rows:
                if group == "topics":
                    check(
                        row["id"] not in {exam.get("skillPrefix", "skill-") + k for k in skills},
                        f"Ambiguous topic {row['id']}",
                    )
                    put(self.by_id["concept"], row["id"], row, "concept")
                check(
                    row.get("title") and row.get("objective"),
                    f"Exam index entry {row['id']} needs a title and objective",
                )
                for field in ("main", "more"):
                    if self.modules["lessons"]:
                        self.deps["lesson"].update(row.get(field, ()))
                    else:
                        row[field] = []
                if self.modules["questions"]:
                    self.deps["question"].update(row.get("questions", ()))
                else:
                    row.pop("questions", None)
                if "skills" in row:
                    check(set(row["skills"]) <= skills.keys(), f"Unknown skill in {row['id']}")
        self.stats["concepts"] = len(self.by_id["concept"])
        self.data["exam"] = exam

    def sources(self):
        path = self.at("sources/index.json")
        docs, figures, notes = {}, {}, []
        wanted = set()
        text_index = {}
        for ref in self.refs:
            if len(reference(ref)) == 3:
                wanted.add(ref[0])
        if wanted:
            index = read(path)
            validate("sources", index)
            listed = set()
            for row in index["documents"]:
                check(row["id"] not in listed, f"Duplicate document {row['id']}")
                listed.add(row["id"])
                key = identity(row["id"])
                if key not in wanted:
                    continue
                filename = relative(row["file"])
                file = self.at("sources/" + filename)
                check(
                    file.suffix.lower() == ".pdf"
                    and file.is_file()
                    and digest(file.read_bytes()) == row["sha256"],
                    f"Missing or changed PDF {key}",
                )
                check(
                    type(row["pages"]) is int and row["pages"] > 0 and row.get("label") and row.get("name"),
                    f"Invalid PDF page count or label {key}",
                )
                put(docs, key, {k: row[k] for k in ("label", "pages", "name", "sha256")}, "document")
                self.binaries[key] = file
                if "pageText" in row:
                    text_index[key] = citations.pages(row, self.at)
            for ref in self.refs:
                if len(ref) == 3:
                    check(ref[0] in docs and ref[2] <= docs[ref[0]]["pages"], f"Unknown source or page {ref}")
            for name, row in index.get("figures", {}).items():
                key, page = name.rsplit(":", 1)
                if key in wanted:
                    check(1 <= int(page) <= docs[key]["pages"], f"Bad figure page {name}")
                    figures[name] = row
            for note in index.get("notes", []):
                key, start, end = reference(note["ref"])
                if key in wanted:
                    check(end <= docs[key]["pages"], f"Bad source note page {key}")
                    external(note["url"])
                    notes.append(note)
        if docs:
            self.data.update(docs=docs, figures=figures, corrections=notes)
        self.stats["documents"] = len(docs)
        if text_index:
            self.stats.update(citations.verify(self.data, text_index))

    def resolve(self):
        for kind, module in (
            ("term", "vocabulary"),
            ("lesson", "lessons"),
            ("question", "questions"),
            ("library", "lessons"),
            ("concept", "exams"),
        ):
            if self.modules[module]:
                missing = sorted(self.deps[kind] - self.by_id[kind].keys())
                check(not missing, f"Unresolved {kind} references {missing[:20]}")
        if self.modules["questions"] and self.modules["lessons"]:
            for key, lesson in self.by_id["lesson"].items():
                refs = [n["id"] for n in lesson["document"]["en"] if n["kind"] == "question"]
                for card in lesson["cards"].values():
                    refs.extend(card.get("items", []))
                    if card["mode"] == "practice":
                        for qid in card["items"]:
                            kind = self.by_id["question"][qid]["type"]
                            check(
                                kind == card["type"]
                                or {kind, card["type"]} <= {"ap", "mcq"}
                                or {kind, card["type"]} <= {"matching", "drag", "sorting"},
                                f"Incompatible type {kind} in {card['id']}",
                            )
                for qid in refs:
                    q = self.by_id["question"][qid]
                    if key not in q.setdefault("lessons", []):
                        q["lessons"].append(key)
        self.data["aliases"] = {
            kind: {k: v for k, v in values.items() if k != v} for kind, values in self.aliases.items()
        }

    def compile(self):
        if self._done:
            return self.data
        if self.modules["lessons"]:
            self.lessons()
        if self.modules["vocabulary"]:
            self.terms()
        if self.modules["questions"]:
            self.questions()
        if self.modules["exams"]:
            self.exams()
        self.sources()
        self.resolve()
        self._done = True
        return self.data
