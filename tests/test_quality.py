"""Simulate a reviewed public fixture proposal, without submitting an actual PR."""

import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from learnatlas.common import ROOT, Invalid, dump, loads
from learnatlas.package import Package
from tools import quality

changes, proposal, trees = quality.changes, quality.proposal, quality.trees


class Reviews(unittest.TestCase):
    def test_public_and_private_storage(self):
        for name in (
            "platform.yaml",
            "content/lesson.json",
            "lessons/one.lesson",
            "notes.pdf",
            "backup.zip",
            "home.html",
            ".env",
            "examples/content/vocabulary/report.pdf",
        ):
            self.assertFalse(quality.allowed(name), name)
        for file in ("schemas/platform.schema.json", "tools/quality.py"):
            quality.inspect_file(file, (ROOT / file).read_bytes())
        for blob in (
            b"data:application/" + b"pdf;base64," + b"a" * 72 + b"\n",
            b'{"format":"project-' + b'backup","schema":2}\n',
        ):
            with self.assertRaises(Invalid):
                quality.inspect_file("README.md", blob)
        self.assertTrue(trees.ignores_exports((ROOT / ".gitignore").read_bytes()))

    def test_reviewer_uses_stable_id(self):
        folder = ROOT / "examples/content/lessons"
        f = next(folder.glob("01 *.lesson"))
        p = Package.load(f)
        left, right = f.name, "Moved/Introduction.lesson"
        first = {left: f.read_bytes()}
        moved = {right: f.read_bytes()}
        report = changes.differences(first, moved)
        self.assertEqual(len(report), 1)
        self.assertEqual([row["change"] for row in report[0]["changes"]], ["moved"])
        files = p.files.copy()
        files["document/en.md"] = files["document/en.md"].replace(b"small cart", b"red cart")
        files["images/scale.svg"] += b"\n"
        moved[right] = Package.make(files).canonical()
        notes = changes.review_notes(first, moved)
        for word in ("moved", "measuring", "section measure", "red cart", "images/scale.svg"):
            self.assertIn(word, notes)

    def test_question_changes(self):
        path = "examples/content/questions/items.jsonl"
        records = [loads(line) for line in (ROOT / path).read_bytes().splitlines()]
        before = {path: (ROOT / path).read_bytes()}
        records.reverse()

        def after():
            return {path: "".join(dump(q) + "\n" for q in records).encode()}

        self.assertFalse(changes.differences(before, after()))
        records[0]["explain"] = "Apply the same scale."
        notes = changes.review_notes(before, after())
        self.assertIn("question × 1", notes)
        self.assertIn("Apply the same scale.", notes)

    def test_proposal_body_and_title(self):
        good = proposal.compose(
            "Keep review state.",
            "Ran browser tests. All passed.",
            "Desktop 1360 and iPad 820 restored the selected item.",
            True,
        )
        visible = ["modules/exams/review.js"]
        title = "fix(exams): remember the current item"
        self.assertEqual(proposal.validate(title, good, visible), [])
        for t, body in (
            (title, good.replace("[x]", "[ ]")),
            ("changes", good),
            ("feat!: change archive format", good),
            (title, good.replace("iPad 820", "other")),
        ):
            self.assertTrue(proposal.validate(t, body, visible))
        self.assertTrue(
            proposal.validate(title, (ROOT / ".github/pull_request_template.md").read_text(), visible)
        )

    def test_unconditional_required_job(self):
        current = ROOT / quality.WORKFLOW
        quality.workflow(current)
        with TemporaryDirectory() as folder:
            candidate = Path(folder) / "proposal.yaml"
            for old, new in [
                ("opened, edited", "opened"),
                ("pull_request:", "pull_request_target:"),
                ("contents: read", "contents: write"),
                ("pull_request.base.sha", "pull_request.head.sha"),
                ("submodules: false", "submodules: true"),
                ("persist-credentials: false", "persist-credentials: true"),
                ("--require-hashes", ""),
                ("--ignore-scripts", ""),
                ("tools/browser_check.py", "tools/skip.py"),
                ("tools/quality.py ci", "tools/quality.py ci || true"),
                ("runs-on: ubuntu-24.04", "runs-on: self-hosted"),
                ("timeout-minutes: 15", "timeout-minutes: 15\\n    continue-on-error: true"),
            ]:
                original = current.read_text()
                self.assertIn(old, original)
                candidate.write_text(original.replace(old, new.replace("\\n", "\n")))
                with self.assertRaises(Invalid, msg=old):
                    quality.workflow(candidate)

    def test_immutable_event_tree(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)

            def git(*args, root=folder, data=None):
                return trees.git(*args, root=root, stdin=data).decode().strip()

            git("init", "--quiet", "--initial-branch=main", "--template=")

            def commit(name):
                (folder / "note.md").write_text(name + "\n")
                git("add", "note.md")
                git(
                    "-c",
                    "user.name=Fixture",
                    "-c",
                    "user.email=fixture@example.invalid",
                    "commit",
                    "-qm",
                    name,
                )
                return git("rev-parse", "HEAD")

            base = commit("base")
            # The main checkout remains at base. The candidate is read by object ID only.
            source = folder / "source"
            git("init", "--bare", "--quiet", "--template=", str(source))
            git("remote", "add", "origin", str(source))
            git("switch", "-qc", "feature")
            head = commit("new")
            tree = git("rev-parse", head + "^{tree}")
            merge = git(
                "-c",
                "user.name=Fixture",
                "-c",
                "user.email=fixture@example.invalid",
                "commit-tree",
                tree,
                "-p",
                base,
                "-p",
                head,
                "-m",
                "fixture",
            )
            git("push", "--quiet", "origin", merge + ":refs/heads/main")
            git("switch", "-q", "main")
            payload = {
                "pull_request": {
                    "base": {"sha": base, "ref": "main"},
                    "head": {"sha": head},
                    "title": "fixture",
                    "body": "",
                }
            }
            snapshot = trees.ci("pull_request", payload, merge, root=folder)
            self.assertEqual(snapshot.files["note.md"], b"new\n")
            self.assertEqual(snapshot.changed, {"note.md"})
            self.assertEqual((folder / "note.md").read_bytes(), b"base\n")
            payload["pull_request"]["head"]["sha"] = base
            with self.assertRaises(trees.Rejected):
                trees.ci("pull_request", payload, merge, root=folder)
            with self.assertRaises(trees.Rejected):
                trees.ci("push", {"ref": "refs/heads/main"}, head, root=folder)


if __name__ == "__main__":
    unittest.main()
