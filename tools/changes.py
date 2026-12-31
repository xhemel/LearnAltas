"""Match packages and question records by ID instead of by filename."""

from collections import Counter
from difflib import unified_diff
from pathlib import PurePosixPath

from learnatlas.common import as_file, check, loads, put
from learnatlas.diff import compare, summary
from learnatlas.package import Package, unzip


def inventory(files):
    found = {"lesson": {}, "term": {}, "question": {}, "passage": {}}
    for name, blob in files.items():
        path = PurePosixPath(name)
        if path.suffix in (".lesson", ".term"):
            p = Package.make(unzip(blob), name, verify=True)
            check(path.suffix == "." + p.kind, "Unexpected extension")
            put(found[p.kind], p.id, (name, p))
        elif path.suffix == ".jsonl" and "questions" in path.parts:
            kind = "passage" if path.name == "passages.jsonl" else "question"
            for line in blob.splitlines():
                if line.strip():
                    record = loads(line)
                    put(found[kind], record["id"], (name, record))
    return found


def differences(before, after):
    original, candidate = inventory(before), inventory(after)
    reports = []
    for kind, items in candidate.items():
        old = original[kind]
        for key in sorted(set(items) | set(old)):
            src, a = old.get(key, (None, None))
            dest, b = items.get(key, (None, None))
            if kind in ("term", "lesson"):
                result = compare(a, b)
            else:
                result = {
                    "before": key if a else None,
                    "after": key if b else None,
                    "references": [],
                    "changes": [],
                }
                if a != b:
                    left = as_file(a).decode().splitlines() if a else []
                    right = as_file(b).decode().splitlines() if b else []
                    result["changes"].append(
                        {
                            "file": dest or src,
                            "change": "added" if not a else "removed" if not b else "changed",
                            "diff": list(
                                unified_diff(left, right, src or "new", dest or "deleted", n=1, lineterm="")
                            ),
                        }
                    )
            if src and dest and src != dest:
                result["changes"].insert(0, {"file": f"{src} → {dest}", "change": "moved"})
            if result["changes"]:
                result["kind"] = kind
                reports.append(result)
    return reports


def review_notes(before, after):
    reports = differences(before, after)
    if not reports:
        return "No package or question changes."
    counts = ", ".join(f"{kind} × {n}" for kind, n in sorted(Counter(r["kind"] for r in reports).items()))
    return "### Content changes\n\n" + counts + "\n\n" + summary(reports)
