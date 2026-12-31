"""Read a Git tree as inert blobs. The PR head is never checked out."""

import json
import os
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
MAX_SIZE = 5 * 1024 * 1024
MAX_TOTAL = 64 * 1024 * 1024
MAX_FILES = 1000
OID = re.compile("[0-9a-f]{40}")


class Rejected(ValueError):
    """A safe user-facing error, without any proposed strings or file contents."""


@dataclass
class Snapshot:
    files: dict[str, bytes]
    changed: set[str]
    proposal: tuple[str, str] | None = None


def git(*args, stdin=None, root=ROOT):
    # Fixed commands, byte input, no eval, PR shell, hooks or external diffs.
    result = subprocess.run(
        ["git", "-c", "core.hooksPath=/dev/null", "--no-pager", *args],
        cwd=root,
        input=stdin,
        capture_output=True,
        timeout=60,
        env={**os.environ, "GIT_TERMINAL_PROMPT": "0"},
    )
    if result.returncode:
        raise Rejected("Git could not read the requested snapshot. Refresh the branch and retry.")
    return result.stdout


def check_oid(value):
    if not isinstance(value, str) or not OID.fullmatch(value):
        raise Rejected("Expected a full Git object ID.")
    return value


def filenames(data):
    return {entry.decode("utf-8") for entry in data.split(b"\0") if entry}


def ignores_exports(raw):
    """Parse only ignore rules in an empty Git repo. No real exports are opened."""
    examples = {
        "MySubject-2026-01-01.json",
        "mockup/site-1.x-original.json",
        "demo-site.json",
        "demo-1735689600000.json",
        "study.zip",
        "preview.html",
        "content/test.jsonl",
        "work/manual.lesson",
        "private/study.sqlite3",
        "evidence/lesson.png",
        "lecture.pdf",
    }
    if not raw or len(raw) > 64 * 1024 or b"\0" in raw:
        return False
    # Check Git's own interpretation, including later negations. The isolated
    # directory has no hooks, templates, user files or candidate checkout.
    with TemporaryDirectory() as tmp:
        root = Path(tmp)
        isolated = ("--git-dir=" + str(root / ".git"), "--work-tree=" + str(root))
        git(*isolated, "init", "--quiet", "--template=", root=root)
        (root / ".gitignore").write_bytes(raw)
        try:
            ignored = git(
                *isolated,
                "-c",
                "core.excludesFile=/dev/null",
                "check-ignore",
                "--no-index",
                "--stdin",
                "-z",
                stdin=b"".join(s.encode() + b"\0" for s in examples),
                root=root,
            )
        except Rejected:
            return False
        return filenames(ignored) == examples


def limits(sizes):
    if len(sizes) > MAX_FILES or sum(sizes) > MAX_TOTAL or any(n > MAX_SIZE for n in sizes):
        raise Rejected(
            "Reader limit exceeded (1,000 files, 5 MiB each, 64 MiB total). "
            "Keep subjects, backups and build archives out of the framework repository."
        )


def read_tree(revision, root=ROOT):
    raw = git("ls-tree", "-r", "-z", "-l", check_oid(revision), root=root)
    entries = []
    for record in raw.split(b"\0"):
        if not record:
            continue
        info, name = record.split(b"\t", 1)
        mode, kind, oid, count = info.split()
        if mode not in (b"100644", b"100755") or kind != b"blob":
            raise Rejected("Use regular source files only. Symlinks and submodules are not permitted.")
        entries.append((name.decode(), check_oid(oid.decode()), int(count)))
    limits([n for _, _, n in entries])
    # Use only checked object IDs. Git attributes, file names and filters do
    # not control how the candidate's bytes are obtained.
    requests = "".join(oid + "\n" for _, oid, _ in entries).encode()
    result = git("cat-file", "--batch", stdin=requests, root=root)
    position = 0
    files = {}
    for name, oid, size in entries:
        end = result.index(b"\n", position)
        if result[position:end] != f"{oid} blob {size}".encode():
            raise Rejected("The Git tree and the blob stream disagree.")
        position = end + 1
        files[name] = result[position : position + size]
        position += size + 1
    if position != len(result):
        raise Rejected("Incomplete Git snapshot.")
    return files


def comparison(ref="auto", root=ROOT):
    """Use locally known refs only. Include all commits that will appear on the PR."""
    if ref == "auto":
        candidates = ("refs/remotes/upstream/main", "refs/remotes/origin/main", "refs/heads/main")
        available = git("for-each-ref", "--format=%(refname)", *candidates, root=root).splitlines()
        ref = next((name for name in candidates if name.encode() in available), None)
    if not ref or not re.fullmatch(r"[\w][\w./-]*", ref) or ".." in ref:
        raise Rejected("Choose a local base branch or commit with --base, for example --base origin/main.")
    try:
        target = git("rev-parse", "--verify", "--end-of-options", ref + "^{commit}", root=root)
        common = git("merge-base", "HEAD", check_oid(target.decode().strip()), root=root)
    except Rejected:
        raise Rejected(
            "Cannot find the PR base or its shared history. Fetch main and specify --base."
        ) from None
    return ref, check_oid(common.decode().strip())


def local(staged=False, root=ROOT, base="HEAD"):
    diff = ["diff", "--name-only", "--no-renames", "--no-ext-diff", "-z"]
    if staged:
        tree = git("write-tree", root=root).decode().strip()
        files = read_tree(tree, root)
        changed = filenames(git(*diff, "--cached", base, "--", root=root))
        return Snapshot(files, changed)
    names = filenames(git("ls-files", "-z", "--cached", "--others", "--exclude-standard", root=root))
    paths = {}
    for name in names:
        path = root / name
        if path.resolve() != path:
            raise Rejected("Remove symbolic links before checking this checkout.")
        if path.is_file():
            paths[name] = path
    limits([p.stat().st_size for p in paths.values()])
    changed = filenames(git(*diff, base, "--", root=root))
    changed |= filenames(git("ls-files", "-z", "--others", "--exclude-standard", root=root))
    return Snapshot({name: path.read_bytes() for name, path in paths.items()}, changed)


def ci(event_name, payload, sha, root=ROOT):
    sha = check_oid(sha)
    base = git("rev-parse", "HEAD", root=root).decode().strip()
    proposal = None
    expected_parents = None
    if event_name == "pull_request":
        pr = payload["pull_request"]
        if pr["base"]["ref"] != "main":
            raise Rejected("PR checks require the main branch as their trusted base.")
        trusted = check_oid(pr["base"]["sha"])
        expected_parents = [trusted, check_oid(pr["head"]["sha"])]
        proposal = (pr["title"], pr.get("body") or "")
    elif event_name == "merge_group":
        trusted = check_oid(payload["merge_group"]["base_sha"])
        if sha != check_oid(payload["merge_group"]["head_sha"]):
            raise Rejected("Unexpected merge-group revision.")
    elif event_name == "push" and payload.get("ref") == "refs/heads/main":
        trusted = sha
    else:
        raise Rejected("Unexpected CI event.")
    if trusted != base:
        raise Rejected("CI must check out exactly the trusted baseline.")
    if sha != base:
        # Public repo. A shallow, anonymous fetch imports objects only.
        git(
            "fetch",
            "--quiet",
            "--depth=1",
            "--no-tags",
            "--no-recurse-submodules",
            "--no-write-fetch-head",
            "origin",
            sha,
            root=root,
        )
    if expected_parents:
        headers = git("cat-file", "commit", sha, root=root).split(b"\n\n", 1)[0]
        parents = [line[7:].decode("ascii") for line in headers.splitlines() if line.startswith(b"parent ")]
        if parents != expected_parents:
            raise Rejected("PR merge snapshot changed. Wait for the newest run or refresh the PR.")
    changed = filenames(
        git("diff", "--name-only", "--no-renames", "--no-ext-diff", "-z", base, sha, "--", root=root)
    )
    return Snapshot(read_tree(sha, root), changed, proposal)


def current_event():
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8"))
    return ci(os.environ["GITHUB_EVENT_NAME"], event, os.environ["GITHUB_SHA"])
