"""Draft and validate a Learn Atlas PR without sending anything to GitHub."""

import argparse
import re
import sys
from pathlib import Path

TYPES = (
    "feat",
    "fix",
    "docs",
    "style",
    "refactor",
    "perf",
    "test",
    "build",
    "ci",
    "chore",
    "revert",
    "content",
)
TITLE = re.compile(
    r"(?P<kind>[a-z]+)(?:\((?P<scope>[a-z0-9][a-z0-9._/-]{0,39})\))?"
    r"(?P<breaking>!)?: (?P<description>\S.*)"
)
CHECK = "I checked for private course files, study records and credentials."
VISUAL = re.compile(
    r"^(?:framework/|modules/|examples/|templates/|docs/(?!assets/|\.nojekyll)|tools/render\.py$)"
)
DIMENSIONS = re.compile(r"(?<!\d)(\d{3,4})\s*(?:px)?\s*[x×]\s*\d{3,4}(?:\s*px)?(?!\d)", re.I)
COMMENT = re.compile(r"<!--.*?-->", re.S)
PLACEHOLDER = re.compile(
    r"(?:\[?[ xX]?\]? *(?:todo|tbd|wip|none|n/?a|not applicable|not tested|same as title|"
    r"fill (?:me )?in|change me|tests? passed|passed|tested|done|待补充?|无|待定|未测试)|<[^<>]+>)[.。!… ]*",
    re.I,
)


def meaningful(value):
    """Reject empty headings, template remnants and placeholder-only answers."""
    for line in value.splitlines():
        plain = re.sub(r"^\s*(?:[-*+]\s+|\d+\.\s+)?(?:\[[ xX]\]\s*)?", "", line)
        plain = re.sub(r"[`*_~]", "", plain).strip()
        if not plain or PLACEHOLDER.fullmatch(plain):
            continue
        if all(PLACEHOLDER.fullmatch(token) for token in re.split(r"[\s,，。;；]+", plain) if token):
            continue
        if sum(ch.isalpha() for ch in plain) >= 3:
            return True
    return False


def sections(body):
    body = COMMENT.sub("", body.replace("\r\n", "\n"))
    parts, current, fence = {}, None, None
    for line in body.splitlines():
        if re.match(r"^\s*(?:```|~~~)", line):
            fence = not fence
            continue
        header = re.fullmatch(r"##\s+(.+?)\s*#*\s*", line)
        if header and not fence:
            current = header.group(1).strip().casefold()
            parts.setdefault(current, [])
        elif current and not (fence and current == "privacy"):
            parts[current].append(line)
    return {heading: "\n".join(lines).strip() for heading, lines in parts.items()}


def validate(title, body, paths):
    errors = []
    match = TITLE.fullmatch(title)
    if (
        not match
        or match["kind"] not in TYPES
        or not meaningful(match["description"])
        or title != title.strip()
        or len(title) > 100
    ):
        errors.append("Use a PR title up to 100 characters, e.g. fix(reader): restore the selected lesson.")
    parts = sections(body)
    if not meaningful(parts.get("summary", "")):
        errors.append("In Summary, explain what changes and why.")
    if not meaningful(parts.get("verification", "")):
        errors.append("In Verification, describe the command or steps and the observed result.")
    if any(VISUAL.search(path) for path in paths):
        evidence = parts.get("visual evidence", "")
        internal = re.fullmatch(
            r"(?:N/?A|No visual change|无界面改动)\s*[-—–:：]\s*(.+)", evidence, re.I | re.S
        )
        # A desktop viewport height of 900 is not a second, narrow viewport.
        widths = DIMENSIONS.sub(r" \1 ", evidence)
        desktop = re.search(r"\b(?:desktop|laptop|[1-9][0-9]{3}(?:px)?)\b|桌面|电脑", widths, re.I | re.ASCII)
        narrow = re.search(
            r"\b(?:narrow|mobile|phone|tablet|ipad|[3-9][0-9]{2}(?:px)?)\b|"
            r"手机|窄屏|平板|移动端",
            widths,
            re.I | re.ASCII,
        )
        description = re.sub(
            r"\b(?:and|plus|or|desktop|laptop|mobile|narrow|tablet|ipad|phone)\b|"
            r"桌面|电脑|手机|窄屏|平板|移动端|\d+\s*(?:px)?",
            "",
            widths,
            flags=re.I | re.ASCII,
        )
        if not ((internal and meaningful(internal[1])) or (desktop and narrow and meaningful(description))):
            errors.append(
                "In Visual evidence, include desktop and mobile/tablet observations, "
                "or write N/A — followed by the reason there is no visible change."
            )
    checked = rf"(?im)^\s*[-*]\s+\[x\]\s+{re.escape(CHECK)}\s*$"
    if not re.search(checked, parts.get("privacy", "")):
        errors.append("Review the staged files, then tick the privacy item in the PR template.")
    if match and match["breaking"] and not meaningful(parts.get("migration", "")):
        errors.append("Add a Migration section with recovery instructions for this breaking change.")
    return errors


def compose(summary, verification, visual, reviewed, migration=None):
    mark = "x" if reviewed else " "
    body = (
        f"## Summary\n\n{summary.strip()}\n\n## Verification\n\n{verification.strip()}\n\n"
        f"## Visual evidence\n\n{visual.strip()}\n\n## Privacy\n\n- [{mark}] {CHECK}\n"
    )
    if migration:
        body += f"\n## Migration\n\n{migration.strip()}\n"
    return body


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--title", required=True)
    parser.add_argument("--summary", required=True)
    parser.add_argument("--verified", required=True)
    parser.add_argument("--visual", required=True)
    parser.add_argument("--migration")
    parser.add_argument(
        "--reviewed",
        action="store_true",
        help="Confirm you personally checked for private files and credentials",
    )
    parser.add_argument("--out", type=Path, help="New Markdown file for the body. Default is stdout.")
    args = parser.parse_args()
    body = compose(args.summary, args.verified, args.visual, args.reviewed, args.migration)
    errors = validate(args.title, body, ["framework/ui/shell.html"])
    if errors:
        for issue in errors:
            print(issue, file=sys.stderr)
        return 1
    if args.out:
        try:
            with args.out.open("x", encoding="utf-8") as file:
                file.write(body)
        except OSError:
            print(
                "Choose a new draft path in a writable folder. No existing draft was replaced.",
                file=sys.stderr,
            )
            return 1
        print("Draft saved locally. Review it before opening a PR.")
    else:
        sys.stdout.write(body)
    return 0


if __name__ == "__main__":
    sys.exit(main())
