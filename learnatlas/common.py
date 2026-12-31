"""Small shared primitives. No course files are imported as Python code."""

import base64
import hashlib
import json
import math
import os
import re
import tempfile
import unicodedata
from functools import cache
from pathlib import Path

import fastjsonschema
import yaml

ROOT = Path(__file__).resolve().parents[1]
ID = r"[A-Za-z0-9][A-Za-z0-9_.-]{0,119}"
LANG = ("en", "zh")
TYPES = {
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".avif": "image/avif",
    ".js": "text/javascript",
    ".json": "application/json",
    ".css": "text/css",
    ".md": "text/markdown",
    ".html": "text/html",
    ".txt": "text/plain",
    ".pdf": "application/pdf",
    ".woff2": "font/woff2",
    ".mp3": "audio/mpeg",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
}
# These keys have special meanings on JavaScript objects, including after a state import.
RESERVED = set(
    "__proto__ prototype constructor toString valueOf toLocaleString hasOwnProperty "
    "isPrototypeOf propertyIsEnumerable __defineGetter__ __defineSetter__ "
    "__lookupGetter__ __lookupSetter__".split()
)


class Invalid(ValueError):
    """A localizable content diagnostic."""


def check(condition, why):
    if not condition:
        raise Invalid(why)


def identity(value, field="id"):
    check(
        isinstance(value, str) and re.fullmatch(ID, value) and value not in RESERVED,
        f"Invalid {field} {value!r}",
    )
    return value


def put(table, key, value, what="id"):
    identity(key, what)
    check(key not in table, f"Duplicate {what} {key!r}")
    table[key] = value


def relative(name):
    check(
        isinstance(name, str)
        and 0 < len(name.encode()) <= 500
        and unicodedata.normalize("NFC", name) == name
        and not re.search(r'[\\:*?"<>|\x00-\x1f\x7f]', name),
        f"Unsafe path {name!r}",
    )
    for part in name.split("/"):
        check(
            part
            and not part.startswith(".")
            and part == part.strip(" .")
            and len(part.encode()) <= 200
            and part not in RESERVED
            and not re.fullmatch(r"(?:con|aux|prn|nul|com[0-9]|lpt[0-9])(?:\..*)?", part, re.I),
            f"Unsafe path {name!r}",
        )
    return name


def path_under(root, name):
    p = root
    for part in relative(name).split("/"):
        p = p / part
        check(not p.is_symlink(), f"Unexpected symlink {p}")
    return p


def unique(pairs):
    result = {}
    for key, value in pairs:
        check(
            isinstance(key, str) and key not in RESERVED and key not in result,
            f"Invalid or duplicate key {key!r}",
        )
        result[key] = value
    return result


def number(s):
    v = float(s)
    check(math.isfinite(v), "Expected a finite number")
    return v


def integer(s):
    value = int(s)
    check(abs(value) <= 2**53 - 1, "Integer exceeds the exact range supported by the browser")
    return value


def loads(raw, label="JSON"):
    try:
        text = raw if isinstance(raw, str) else raw.decode("utf-8")
        return json.loads(
            text, object_pairs_hook=unique, parse_constant=number, parse_float=number, parse_int=integer
        )
    except (ValueError, RecursionError) as exc:
        raise Invalid(f"{label} — {exc}") from exc


def dump(value, pretty=False):
    return json.dumps(
        value,
        ensure_ascii=False,
        sort_keys=True,
        allow_nan=False,
        indent=2 if pretty else None,
        separators=None if pretty else (",", ":"),
    )


def as_file(value):
    return (dump(value, True) + "\n").encode()


class SimpleYAML(yaml.SafeLoader):
    def compose_node(self, parent, index):
        check(not self.check_event(yaml.AliasEvent), "YAML aliases are not allowed")
        return super().compose_node(parent, index)

    def construct_mapping(self, node, deep=False):
        return unique(self.construct_pairs(node, deep))


def read(path):
    check(path.is_file() and not path.is_symlink(), f"Missing or unsafe input {path}")
    raw = path.read_bytes()
    if path.suffix in (".yml", ".yaml"):
        try:
            data = yaml.load(raw.decode(), Loader=SimpleYAML)
            # Restrict YAML to the JSON data model.
            return loads(dump(data), str(path))
        except (yaml.YAMLError, TypeError, ValueError, RecursionError) as exc:
            raise Invalid(f"{path} — {exc}") from exc
    return loads(raw, str(path))


@cache
def validator(kind):
    schema = read(ROOT / "schemas" / (kind + ".schema.json"))
    return fastjsonschema.compile(schema, use_default=False)


def validate(kind, value, label=None):
    try:
        validator(kind)(value)
    except (fastjsonschema.JsonSchemaException, TypeError, ValueError) as exc:
        raise Invalid(f"{label or kind} — {exc}") from exc


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def mime(name):
    suffix = Path(name).suffix.lower()
    check(suffix in TYPES, f"Unsupported file type {name}")
    return TYPES[suffix]


def url(name, raw):
    return f"data:{mime(name)};base64," + base64.b64encode(raw).decode("ascii")


def atomic(path, data):
    check(not path.is_symlink(), f"Unsafe output {path}")
    path.parent.mkdir(parents=True, exist_ok=True)
    output = tempfile.NamedTemporaryFile(dir=path.parent, delete=False)
    temp = Path(output.name)
    try:
        with output:
            output.write(data)
            output.flush()
            os.fsync(output.fileno())
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)
