"""Independent JSONL bank. No lesson is needed to validate or present a question."""

import csv
import math
import re

from .common import (
    atomic,
    check,
    dump,
    identity,
    loads,
    mime,
    path_under,
    put,
    relative,
    url,
    validate,
)


def rows(path):
    check(path.is_file() and not path.is_symlink(), f"Missing or unsafe input {path}")
    with path.open(encoding="utf-8-sig", newline="") as f:
        if path.suffix.lower() == ".csv":
            reader = csv.DictReader(f, strict=True)
            check(
                reader.fieldnames and len(set(reader.fieldnames)) == len(reader.fieldnames),
                "Duplicate CSV column",
            )
            arrays = set(
                "options pairs labels slots references terms lessons aliases concepts exams answer zh guide table year revision tolerance caseSensitive".split()
            )
            for i, row in enumerate(reader, 2):
                check(None not in row, f"{path}:{i} has too many columns")
                yield (
                    i,
                    {
                        key: loads(v, f"{path}:{i}/{key}") if key in arrays else v
                        for key, v in row.items()
                        if v is not None and v.strip()
                    },
                )
        else:
            for i, line in enumerate(f, 1):
                if line.strip():
                    yield i, loads(line, f"{path}:{i}")


def material(q, directory=None):
    if "image" in q:
        key = relative(q["image"])
        check(q.get("alt") and mime(key).startswith("image/"), f"Image requires alt text in {q['id']}")
        if directory:
            asset = path_under(directory, key)
            check(
                asset.is_file() and asset.stat().st_size <= 16 * 1024**2,
                f"Question image missing or too large {key}",
            )
            q["image"] = url(key, asset.read_bytes())
    if "table" in q:
        width = len(q["table"][0])
        check(all(len(row) == width for row in q["table"]), f"Uneven table in {q['id']}")


def question(q, label=None):
    validate("question", q, label)
    qid = identity(q["id"])
    a, kind, choices = q["answer"], q["type"], q.get("options")
    check(q["concepts"], f"{qid} needs a knowledge or skill tag")
    if q["origin"] == "official" or kind == "ap":
        check(
            q["origin"] == "official" and q.get("source") and q.get("year"),
            f"{qid} needs official provenance",
        )
    if kind in ("mcq", "ap"):
        check(choices and type(a) is int and 0 <= a < len(choices), f"{qid} answer must index an option")
        check(len({s.strip() for s in choices}) == len(choices), f"{qid} repeats an option")
        check(not any(field in q for field in ("pairs", "labels", "slots")), f"{qid} mixes grading modes")
    elif kind == "short":
        check(not any(field in q for field in ("pairs", "labels", "slots")), f"{qid} mixes grading modes")
        check(
            not choices and isinstance(a, list) and all(isinstance(x, str) and len(x) <= 160 for x in a),
            f"{qid} expects a list of accepted short strings",
        )
        if "tolerance" in q:
            check(
                all(
                    re.fullmatch(r"[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?", x) and math.isfinite(float(x))
                    for x in a
                ),
                f"{qid} needs numeric answers",
            )
    else:
        check(not choices and not ("pairs" in q and "labels" in q), f"{qid} mixes grading modes")
        count = len(q.get("pairs", q.get("labels", ())))
        if "pairs" in q:
            check("slots" not in q, f"{qid} mixes slots and pairs")
            check(len(set(x[0].strip() for x in q["pairs"])) == count, f"{qid} repeats a draggable label")
        else:
            check(
                kind == "sorting" and "slots" not in q or len(q.get("slots", ())) == count,
                f"{qid} needs one slot per label",
            )
        check(
            count
            and isinstance(a, list)
            and all(type(x) is int for x in a)
            and sorted(a) == list(range(count)),
            f"{qid} needs a complete placement permutation",
        )
    for field in ("caseSensitive", "tolerance", "unit"):
        check(field not in q or kind == "short", f"{field} is only supported on short answers")
    if "zh" in q:
        check("why" in q["zh"], f"{qid} translated prompts need a translated explanation")
        if table := q["zh"].get("table"):
            check(all(len(row) == len(table[0]) for row in table), f"{qid} uneven translated table")
        check(choices or "options" not in q["zh"], f"{qid} has translated options for a non-choice item")
    if "zh" in q and choices:
        check(len(q["zh"].get("options", ())) == len(choices), f"{qid} translated options do not align")
    return q


def import_bank(source, target, append=False):
    check(target.suffix == ".jsonl", "Use a JSONL destination")
    check(not target.exists() or append, "Destination exists. Choose --append for a checked merge")
    merged = {}
    for path in ([target] if append and target.exists() else []) + [source]:
        for i, q in rows(path):
            item = question(q, f"{path}:{i}")
            material(dict(item))
            put(merged, item["id"], item, "question")
    check(merged, "Empty import")
    atomic(target, "".join(dump(q) + "\n" for q in merged.values()).encode())
    return len(merged)


def bank(root, locations=None):
    passages, items = {}, {}
    for path in sorted(root.rglob("*.jsonl")):
        path_under(root, path.relative_to(root).as_posix())
        shared = path.name == "passages.jsonl"
        for i, row in rows(path):
            label = f"{path}:{i}"
            if shared:
                validate("passage", row, label)
                check(set(row).intersection({"stimulus", "table", "image"}), f"No material in {label}")
                put(passages, row["id"], row, "passage")
            else:
                question(row, label)
                put(items, row["id"], row, "question")
            material(row, root)
            if locations is not None:
                locations["passage" if shared else "question", row["id"]] = (path, i)
    for qid, q in items.items():
        if ref := q.get("passage"):
            check(ref in passages, f"{qid} missing passage {ref}")
            overlap = {"table", "image", "stimulus"}.intersection(q, passages[ref])
            check(not overlap, f"{qid} masks {ref} material {sorted(overlap)}")
        if "table" in q.get("zh", {}):
            source = q.get("table") or passages.get(q.get("passage"), {}).get("table", [])
            check(
                list(map(len, source)) == list(map(len, q["zh"]["table"])), f"Translated table mismatch {qid}"
            )
        if ref := q.get("variantOf"):
            check(
                ref != qid
                and ref in items
                and "variantOf" not in items[ref]
                and q["prompt"].strip() != items[ref]["prompt"].strip()
                and set(q["concepts"]).intersection(items[ref]["concepts"]),
                f"{qid} needs a distinct variant with a shared concept",
            )
    return items, passages
