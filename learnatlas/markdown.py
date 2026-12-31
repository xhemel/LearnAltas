"""CommonMark, pipe tables and a deliberately small set of teaching extensions."""

import re
from dataclasses import dataclass, field
from functools import lru_cache
from html import escape
from html.parser import HTMLParser
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree as ET

from latex2mathml.converter import convert
from markdown_it import MarkdownIt

from .common import ID, Invalid, check, identity, mime, relative, url

LINKS = ("term", "lesson", "concept", "source")
PAIR = re.compile(r":::([a-z]+)(?: (" + ID + r"))?(?: (" + ID + r"))? *$")
INLINE = re.compile(
    r"\[\[(term|lesson|concept|source):("
    + ID
    + r")(?:\|([^\]\n]+))?\]\]|==([^=\n]+)==|\$\$([^$]+?)\$\$|\$(?!\s)([^$\n]+?)(?<!\s)\$"
)
MD = MarkdownIt("commonmark", {"html": False, "maxNesting": 40}).enable("table")
BLOCKS = {
    "goals",
    "section",
    "quote",
    "figure",
    "inset",
    "tip",
    "note",
    "aside",
    "card",
    "question",
    "reading",
}


def teaching_token(state, silent):
    """Tokenize before CommonMark can reinterpret underscores or escapes in a formula."""
    match = INLINE.match(state.src, state.pos, state.posMax)
    if not match:
        check(
            not state.src.startswith(("[[", "$$"), state.pos),
            f"Unclosed formula or malformed teaching link at character {state.pos}",
        )
        return False
    if not silent:
        token = state.push("atlas", "", 0)
        token.content = match[0]
    state.pos = match.end()
    return True


MD.inline.ruler.before("escape", "atlas", teaching_token)


class Text(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []

    def handle_data(self, data):
        self.parts.append(data)

    def handle_endtag(self, tag):
        if tag in ("p", "h1", "h2", "h3", "li", "td", "tr", "th"):
            self.parts.append("\n")


def plain(markup):
    out = Text()
    out.feed(markup)
    out.close()
    return "".join(out.parts).strip()


def external(href):
    parsed = urlsplit(href)
    check(
        parsed.scheme == "https"
        and parsed.hostname
        and not parsed.username
        and not parsed.password
        and not re.search(r"[\s\\\x00-\x1f]", href),
        f"Expected an HTTPS reference, got {href!r}",
    )
    return href


@lru_cache(maxsize=500)
def math(source, display):
    check(
        0 < len(source) <= 1500
        and source.count("{") <= 80
        and not re.search(
            r"\\(?:href|url|style|class|html|include|input|require|[a-z]*def|[a-z]*command|unicode|char|color|begin\{html)",
            source,
        ),
        "Formula uses a restricted command or exceeds limits",
    )
    try:
        root = ET.fromstring(convert(source, display="block" if display else "inline"))
        ns = "{http://www.w3.org/1998/Math/MathML}"
        for node in root.iter():
            check(
                node.tag.startswith(ns)
                and re.fullmatch(r"m[a-z]+|semantics|annotation", node.tag[len(ns) :])
                and node.tag[len(ns) :] not in {"mglyph", "maction"},
                "Invalid math element",
            )
            node.tag = node.tag[len(ns) :]
            for key, value in node.attrib.items():
                check(
                    re.fullmatch("[a-z]+", key)
                    and not key.startswith("on")
                    and key not in {"href", "src", "style"}
                    and "url(" not in value.lower(),
                    "Invalid math attribute",
                )
        return ET.tostring(root, encoding="unicode", short_empty_elements=False)
    except Exception as exc:
        raise Invalid(f"Invalid math expression {source!r}") from exc


@dataclass
class Document:
    package: object
    lang: str
    references: dict
    modules: dict
    refs: dict = field(default_factory=lambda: {key: set() for key in LINKS})
    assets: set = field(default_factory=set)

    def image(self, src):
        path = unquote(src)
        if path.startswith("../"):
            path = path[3:]
        name = relative(path)
        check(
            name.startswith("images/") and name in self.package.files and mime(name).startswith("image/"),
            f"{self.package.id} is missing local image {name}",
        )
        self.assets.add(name)
        return url(name, self.package.files[name])

    def link(self, kind, key, label):
        identity(key)
        self.refs[kind].add(key)
        label = escape(label or key)
        if kind == "term" and self.modules["vocabulary"]:
            return (
                f'<button class="gloss" data-term-id="{key}" aria-expanded="false" '
                f'aria-controls="termPop">{label}</button>'
            )
        if kind == "lesson" and self.modules["lessons"]:
            return f'<a href="#lesson/{key}">{label}</a>'
        if kind == "concept" and self.modules["exams"]:
            return f'<a href="#ap/{key}">{label}</a>'
        if kind == "source":
            check(key in self.references, f"Unknown source reference {key}")
            kind, owner = self.package.kind, self.package.id
            return f'<button class="source" data-citation="{key}" data-{kind}-ref="{owner}">{label}</button>'
        return label

    def inline(self, value):
        kind, key, label, mark, display, inline = INLINE.fullmatch(value).groups()
        if kind:
            return self.link(kind, key, label)
        if mark:
            return "<mark>" + escape(mark) + "</mark>"
        return math((display or inline).strip(), display is not None)

    def render(self, md):
        check(len(md) <= 262144 and "\x00" not in md, "Markdown block too large or contains NUL")
        tokens = MD.parse(md)
        for token in tokens:
            if token.type == "inline":
                anchors = 0
                for child in token.children:
                    if child.type == "link_open":
                        external(child.attrGet("href"))
                        child.attrSet("rel", "noopener noreferrer")
                        child.attrSet("target", "_blank")
                        anchors += 1
                    elif child.type == "link_close":
                        anchors -= 1
                    elif child.type == "atlas":
                        check(not anchors, "An extension cannot be nested inside a link")
                        child.type = "html_inline"
                        child.content = self.inline(child.content)
                    elif child.type == "text" and not anchors:
                        check(
                            "](" not in child.content, f"Malformed link or image in {child.content[:120]!r}"
                        )
                    elif child.type == "image":
                        check(child.content.strip(), "Images need alt text")
                        child.attrSet("src", self.image(child.attrGet("src")))
                        child.attrSet("decoding", "async")
                    elif child.type == "text" and anchors:
                        check("[[" not in child.content, "Nested link")
        html = MD.renderer.render(tokens, MD.options, {}).strip()
        return html

    def parse(self, md):
        """Return a stable ordered block list. Normal prose needs no directive."""
        check(len(md) <= 1024**2, "Document too large")
        lines = md.replace("\r\n", "\n").split("\n")
        result, ordinary, seen = [], [], set()
        cursor, section, fence = 0, 0, None

        def add(kind, key, content="", ref=None):
            nonlocal section
            if kind in ("card", "question"):
                check(key and not content and ref is None, f"Expected an empty {kind} with an ID")
                result.append({"kind": kind, "id": identity(key)})
                return
            check(content, f"Empty {kind} {key}")
            if not key:
                section += 1
                key = f"auto-{section}"
            identity(key, "block id")
            check(key not in seen, f"Duplicate block {key}")
            seen.add(key)
            node = {"kind": kind, "id": key}
            if ref:
                check(ref in self.references, f"Unknown reference {ref}")
                node["ref"] = ref
            if kind == "goals":
                check(content.startswith(("- ", "* ", "+ ", "1. ")), f"Use a list for goals in {key}")
            if kind == "quote":
                check(ref, f"Source required for {key}")
                content, sep, guide = content.partition("\n\n---\n\n")
                if sep:
                    node["guide"] = self.render(guide)
            if kind in ("figure", "inset"):
                title, _, caption = content.partition("\n\n")
                img = self.render(title)
                check(re.fullmatch(r"<p><img [^<>]+></p>", img), f"Expected an image in {key}")
                node["image"] = img[3:-4]
                content = caption
                if kind == "inset":
                    label, separator, content = caption.partition("\n\n")
                    check(separator, f"Expected an inset caption and body for {key}")
                    node["caption"] = self.render(label)
            node["html"] = self.render(content)
            check(node["html"] or kind == "figure", f"Missing {kind} content")
            result.append(node)

        def flush():
            if content := "\n".join(ordinary).strip():
                add("section", None, content)
            ordinary.clear()

        while cursor < len(lines):
            line = lines[cursor]
            cursor += 1
            if match := re.match(r"^ {0,3}(```+|~~~+)", line):
                if not fence:
                    fence = match[1]
                elif line.strip().startswith(fence):
                    fence = None
            if not fence and line.lstrip().startswith(":::"):
                flush()
                entry = PAIR.fullmatch(line)
                check(entry and entry[1] in BLOCKS, f"Malformed directive on line {cursor}")
                kind, key, cite = entry.groups()
                start = cursor
                while cursor < len(lines) and lines[cursor].strip() != ":::":
                    check(not lines[cursor].lstrip().startswith(":::"), f"Nested directive at {cursor + 1}")
                    cursor += 1
                check(cursor < len(lines), f"Unclosed directive on line {start}")
                add(kind, key, "\n".join(lines[start:cursor]).strip(), cite)
                cursor += 1
            else:
                ordinary.append(line)
        flush()
        check(not fence and result, f"Empty document or unclosed code fence in {self.lang}")
        return result
