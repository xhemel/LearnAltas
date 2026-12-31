"""Verify direct quotations against an optional, private PDF text index."""

import unicodedata

from .common import check, digest, loads, relative
from .markdown import plain


def normalize(text):
    # Some PDF text layers use the Symbol-font private code for PRIME.
    value = unicodedata.normalize("NFKC", text).replace("\uf0a2", "′").replace("’", "′").replace("'", "′")
    return "".join(value.split())


def pages(row, at):
    item = row["pageText"]
    path = at("sources/" + relative(item["file"]))
    check(path.suffix == ".json" and path.is_file(), f"Missing text index for {row['id']}")
    raw = path.read_bytes()
    check(digest(raw) == item["sha256"], f"Text index changed for {row['id']}")
    values = loads(raw, str(path))
    check(
        isinstance(values, list) and len(values) == row["pages"] and all(isinstance(v, str) for v in values),
        f"Text index needs one string per page of {row['id']}",
    )
    return [normalize(value) for value in values]


def verify(data, index):
    counts = {}

    def direct(kind, key, ref, body):
        if len(ref) != 3 or ref[0] not in index:
            return
        doc, lo, hi = ref
        text = normalize(body).removesuffix(".")
        check(
            text and text in "".join(index[doc][lo - 1 : hi]),
            f"Quotation mismatch for {key} on {doc} pp. {lo}-{hi}",
        )
        counts[kind] = counts.get(kind, 0) + 1

    for lesson in data.get("lessons", {}).values():
        for node in lesson["document"]["en"]:
            if node["kind"] == "quote":
                direct(
                    "quotesOnPage",
                    lesson["id"] + "/" + node["id"],
                    lesson["refs"][node["ref"]],
                    plain(node["html"]),
                )
    for term in data.get("terms", ()):
        for i, example in enumerate(term["examples"], 1):
            if example.get("ref"):
                direct("examplesOnPage", term["id"] + "/" + str(i), example["ref"], example["en"])
    return counts
