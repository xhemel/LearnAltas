"""Read-only structural review for binary containers. Never import their code."""

import re
from difflib import unified_diff
from html import escape
from pathlib import Path

from .common import as_file, digest, loads, mime

TEXT = {".md", ".json", ".txt", ".css", ".js", ".html"}
BLOCK = re.compile(r"(?m)^:::([a-z]+)(?: ([A-Za-z0-9_.-]+))?[^\n]*\n([\s\S]*?)^:::\s*$")


def sections(data):
    if not data:
        return {}
    result, cursor = {}, 0
    text = data.decode()
    for n, match in enumerate(BLOCK.finditer(text), 1):
        intro = text[cursor : match.start()].strip()
        if intro:
            result[f"paragraph {n}"] = intro
        key = f"{match[1]} {match[2] or n}"
        if key in result:
            key += f" occurrence {n}"
        result[key] = match[0].strip()
        cursor = match.end()
    if rest := text[cursor:].strip():
        result["prose"] = rest
    return result


def change(before, after):
    return "added" if before is None else "removed" if after is None else "changed"


def compare(old, new):
    before, after = (p.files if p else {} for p in (old, new))
    entries, refs = [], []
    for name in sorted(before.keys() | after.keys()):
        a, b = before.get(name), after.get(name)
        if name == "manifest.json":

            def without_inventory(raw):
                if not raw:
                    return None
                parsed = loads(raw)
                parsed.pop("files", None)
                return as_file(parsed)

            a, b = without_inventory(a), without_inventory(b)
        if a == b:
            continue
        row = {"file": name, "change": change(a, b), "mediaType": mime(name)}
        if name.endswith(".md"):
            x, y = sections(a), sections(b)
            row["blocks"] = {
                k: change(x.get(k), y.get(k)) for k in sorted(x.keys() | y.keys()) if x.get(k) != y.get(k)
            }
            if [k for k in x if k in y] != [k for k in y if k in x]:
                row["reordered"] = True
            for k in row["blocks"]:
                if k.startswith(("card ", "question ")):
                    refs.append(k + " " + row["blocks"][k])
        if name.startswith("cards/"):
            row["card"] = name.split("/")[1]
            if name.endswith("/card.json"):

                def ids(raw):
                    return set(loads(raw).get("items", [])) if raw else set()

                refs.extend("question " + k + " removed" for k in sorted(ids(a) - ids(b)))
                refs.extend("question " + k + " added" for k in sorted(ids(b) - ids(a)))
        if Path(name).suffix in TEXT:
            left, right = [(v or b"").decode().splitlines() for v in (a, b)]
            if sum(map(len, (left, right))) <= 12000 and max(len(a or b""), len(b or b"")) <= 200000:
                row["diff"] = list(unified_diff(left, right, "old/" + name, "new/" + name, lineterm="", n=2))
        if "diff" not in row:
            row["versions"] = [None if v is None else {"bytes": len(v), "sha256": digest(v)} for v in (a, b)]
        entries.append(row)
    return {
        "before": old.id if old else None,
        "after": new.id if new else None,
        "references": sorted(set(refs)),
        "changes": entries,
    }


def lines(report):
    prefix = report.get("kind", "")
    yield f"{prefix} {report['before'] or '(new)'} → {report['after'] or '(deleted)'}".strip()
    if not report["changes"]:
        yield "No internal differences"
    for ref in report["references"]:
        yield "  " + ref
    for row in report["changes"]:
        yield f"{row['change']}  {row['file']}"
        if row.get("blocks"):
            yield "  " + ", ".join(f"{key} ({op})" for key, op in row["blocks"].items())
        if row.get("reordered"):
            yield "  Reading order changed"
        if versions := row.get("versions"):
            yield "  " + " → ".join(f"{v['bytes']} bytes {v['sha256'][:16]}" if v else "—" for v in versions)
    for row in report["changes"]:
        yield from row.get("diff", [])


def summary(reports, limit=48000):
    """Escape markup, mentions and workflow control sequences. Write directly to a summary file."""
    snippets, budget = [], limit
    for report in reports:
        for line in lines(report):
            line = "".join(" " if ord(c) < 32 else c for c in line)
            safe = escape(line[:1600]).replace("@", "&#64;").replace("`", "&#96;")
            if len(line) > 1600:
                safe += " … [line shortened]"
            budget -= len(safe.encode()) + 1
            if budget < 0:
                snippets.append("Summary truncated. Use lesson diff locally for complete changes.")
                break
            snippets.append(safe)
        if budget < 0:
            break
        snippets.append("")
    return "<pre>\n" + "\n".join(snippets) + "\n</pre>\n"
