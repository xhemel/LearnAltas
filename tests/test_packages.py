"""Content contracts. This suite uses only local measurements and tiny synthetic inputs."""

import csv
import unittest
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory

from learnatlas.cli import parser, run
from learnatlas.common import ROOT, Invalid, as_file, dump, loads, read, relative, validate
from learnatlas.content import ALL, compile_package, reference
from learnatlas.diff import compare, summary
from learnatlas.markdown import Document
from learnatlas.package import MANIFEST, Package, paths, zip_bytes
from learnatlas.questions import bank, import_bank, question, rows


def call(*args):
    output = StringIO()
    with redirect_stdout(output), redirect_stderr(output):
        run(parser().parse_args(list(map(str, args))))
    return output.getvalue()


class Contracts(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.temp = Path(tmp.name)
        self.lesson = Package.load(ROOT / "templates/lesson")
        self.term = Package.load(ROOT / "templates/term")

    def test_examples_round_trip(self):
        for suffix in ("lesson", "term"):
            for path in (ROOT / "examples").rglob("*." + suffix):
                package = Package.load(path, deterministic=True)
                folder = self.temp / (suffix + "-" + package.id)
                call("unpack", path, folder)
                target = self.temp / (package.id + "." + suffix)
                call("pack", folder, target)
                self.assertEqual(path.read_bytes(), target.read_bytes())
                self.assertFalse(loads(call("diff", target, folder, "--json"))["changes"])
                self.assertIn(package.id, call("validate", target, "--stable"))

    def test_draft_migration_does_not_write_to_source(self):
        m = self.lesson.manifest.copy()
        m["version"] = 0
        m["locales"] = m.pop("languages")
        del m["revision"]
        files = dict(self.lesson.files, **{MANIFEST: as_file(m)})
        path = self.temp / "old.lesson"
        old_bytes = zip_bytes(files)
        path.write_bytes(old_bytes)
        self.assertEqual(Package.load(path).canonical(), self.lesson.canonical())
        self.assertEqual(old_bytes, path.read_bytes())
        with self.assertRaises(Invalid):
            Package.load(path, deterministic=True)
        m["version"] = 77
        with self.assertRaises(Invalid):
            Package.make({**files, MANIFEST: as_file(m)})

    def test_broken_inventory_or_filename_rejected(self):
        files = self.lesson.files.copy()
        files["document/zh.md"] += b"\n\n"
        bad = self.temp / "untracked.lesson"
        bad.write_bytes(zip_bytes(files))
        with self.assertRaisesRegex(Invalid, "inventory"):
            Package.load(bad)
        bad = self.temp / "bad.term"
        bad.write_bytes(self.lesson.canonical())
        with self.assertRaisesRegex(Invalid, "extension"):
            Package.load(bad)

    def test_bounded_names_and_ambiguous_inputs(self):
        for name in ("../other", "/root", "NUL.txt", "foo/../x", "./other", "x\\b", "stage.txt ", ""):
            with self.subTest(name=name), self.assertRaises(Invalid):
                relative(name)
        for names in (["a", "A"], ["img", "img/xx.svg"], [MANIFEST], ["a", "a"]):
            with self.assertRaises(Invalid):
                paths([MANIFEST] + names)
        for raw in ('{"id":"a","id":"b"}', '{"time":NaN}', '{"x":1e999}', '{"x":9007199254740993}'):
            with self.assertRaises(Invalid):
                loads(raw)
        path = self.temp / "bad.yaml"
        for raw in ("id: first\nid: second\n", "id: &name abc\nname: *name\n"):
            path.write_text(raw)
            with self.assertRaises(Invalid):
                read(path)

    def test_package_has_exact_asset_closure(self):
        files = self.lesson.files.copy()
        files["images/discarded.svg"] = b"<svg/>"
        with self.assertRaisesRegex(Invalid, "Unreferenced"):
            compile_package(Package.make(files))
        del files["images/scale.svg"]
        with self.assertRaisesRegex(Invalid, "image"):
            compile_package(Package.make(files))

    def test_markdown_languages_and_order(self):
        for replacement in (
            b":::section invented\nDifferent order.\n:::\n",
            b":::card missing\n:::\n",
            b":::question orphaned\n",
            b":::unknown x\nno\n:::\n",
        ):
            with self.assertRaises(Invalid):
                compile_package(Package.make({**self.lesson.files, "document/zh.md": replacement}))
        content = self.lesson.text("document/en.md").replace(
            "- Compare average", "- Another objective.\n- Compare average"
        )
        with self.assertRaisesRegex(Invalid, "Unaligned"):
            compile_package(Package.make({**self.lesson.files, "document/en.md": content.encode()}))

    def test_markdown_and_citations(self):
        refs = {"manual": ["doc", 1, 2]}
        doc = Document(self.lesson, "en", refs, ALL)
        text = (
            "# A\n\n**Label** and *detail* and ==mark== and $x_i$.\n\n"
            "$$\n\\frac{4}{2}\n$$\n\n[[term:a|one]] [[lesson:b]] [[source:manual]] [[concept:fast]]\n\n"
            "|A|B|\n|---|---|\n|1|2|\n\n> Text\n\n"
            ":::quote reported manual\nWords.\n\n---\n\nGuide.\n:::\n\n"
            ":::tip help\nHint\n:::\n\n:::card travel\n:::\n:::question cart-rate\n:::"
        )
        nodes = doc.parse(text)
        self.assertEqual([n["kind"] for n in nodes], ["section", "quote", "tip", "card", "question"])
        for marker in (
            "<h1>",
            "<strong>",
            "<em>",
            "<mark>",
            "<math ",
            "<mfrac>",
            "data-term-id",
            "data-citation",
            "#lesson/b",
            "#ap/fast",
            "<table>",
            "<blockquote>",
        ):
            self.assertIn(marker, nodes[0]["html"])
        self.assertIn("Guide.", nodes[1]["guide"])
        self.assertNotIn("<script>", doc.render("<script>ignored</script>"))
        self.assertIn("<code>[[term:a]]</code>", doc.render("`[[term:a]]`"))
        for term in (
            "[[typo:id]]",
            "[[term:bad",
            ":::quote q\nNo origin.\n:::",
            ":::goals g\nNo list.\n:::",
            "[[source:missing]]",
            "![absent](../images/absent.png)",
            "$$\na+b",
            "[x](file.txt)",
        ):
            with self.subTest(text=term), self.assertRaises(Invalid):
                doc.parse(term)
        for r in (["book", 3, 1], ["book", 0, 1], ["Web", "http://example.com"]):
            with self.assertRaises(Invalid):
                reference(r)

    def test_terms_are_read_only(self):
        for key, value in (
            ("explanation/en.md", b":::card demo\n:::\n"),
            ("explanation/en.md", b"<iframe></iframe>"),
            ("custom.js", b"true"),
            ("examples.json", as_file([{"en": "Rate.", "zh": "速率", "spans": [[2, 3]]}])),
        ):
            with self.assertRaises(Invalid):
                compile_package(Package.make({**self.term.files, key: value}))

    def test_authoring_transaction(self):
        for kind in ("term", "lesson"):
            folder, archive = self.temp / kind, self.temp / ("one." + kind)
            call("init", kind, "one", folder)
            call("validate", folder)
            call("pack", folder, archive)
            before = archive.read_bytes()
            with self.assertRaises(Invalid):
                call("pack", folder, archive)
            path = folder / MANIFEST
            path.write_bytes(as_file({**read(path), "id": "two"}))
            with self.assertRaises(Invalid):
                call("pack", folder, archive, "--replace")
            self.assertEqual(archive.read_bytes(), before)
        for kind in ("animation", "interactive", "simulation", "experiment", "custom", "question"):
            folder = self.temp / kind
            call("init", kind, "new-id", folder)
            if kind == "question":
                question(read(folder / "items.jsonl"))
            else:
                card = read(folder / "card.json")
                self.assertEqual(card["id"], "new-id")
                validate("card", card)

    def test_card_modes_and_grading(self):
        for change in (
            dict(type="short", mode="frames"),
            dict(mode="practice", type="mcq", items=[]),
            dict(mode="frames", entry="module.js"),
            dict(mode="custom"),
            dict(mode="model"),
        ):
            path = "cards/travel/card.json"
            files = self.lesson.files.copy()
            files[path] = as_file({**self.lesson.json(path), **change})
            with self.assertRaises(Invalid):
                compile_package(Package.make(files))

    def test_model_states_and_input_bounds(self):
        path = "cards/speed/"
        model = {
            "control": "range",
            "min": 0,
            "max": 2,
            "step": 2,
            "initial": 0,
            "states": [{"image": "ruler.svg", "label": str(i), "caption": "At " + str(i)} for i in (0, 2)],
        }
        files = {
            **self.lesson.files,
            path + "card.json": as_file(
                {
                    "mode": "model",
                    "id": "speed",
                    "model": "model.json",
                    "title": "Travel",
                    "type": "simulation",
                }
            ),
            path + "model.json": as_file(model),
            path + "ruler.svg": self.lesson.files["images/scale.svg"],
        }
        for lang in ("en", "zh"):
            key = f"document/{lang}.md"
            files[key] += b"\n:::card speed\n:::\n"
        compile_package(Package.make(files))
        for update in (
            {"initial": 2},
            {"min": "unknown"},
            {"step": 0},
            {"max": 5},
            {"presets": [{"label": "test", "value": 1}]},
        ):
            files[path + "model.json"] = as_file({**model, **update})
            with self.assertRaises(Invalid):
                compile_package(Package.make(files))

    def test_review_contains_internal_changes(self):
        files = self.lesson.files.copy()
        files["document/en.md"] = files["document/en.md"].replace(
            b"small cart", b"<em>edited @user</em> cart"
        )
        files["document/en.md"] += b"\n:::question extra\n:::\n"
        files["images/scale.svg"] += b"\n"
        name = "cards/travel/card.json"
        files[name] = as_file({**self.lesson.json(name), "title": "Changed"})
        result = compare(self.lesson, Package.make(files))
        data = summary([result])
        for term in ("section measure", "images/scale.svg", "question extra", "travel/card.json", "edited"):
            self.assertIn(term, data)
        for token in ("@user", "<em>"):
            self.assertNotIn(token, data)

    def test_bulk_questions_and_failed_merge(self):
        base = ROOT / "examples/content/questions"
        items, passages = bank(base)
        self.assertEqual(len(items), 7)
        self.assertEqual(len(passages), 1)
        destination = self.temp / "practice.jsonl"
        csvfile = self.temp / "source.csv"
        example = items["cart-rate"]
        with csvfile.open("w", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, fieldnames=list(example))
            writer.writeheader()
            writer.writerow({key: val if isinstance(val, str) else dump(val) for key, val in example.items()})
        self.assertEqual(import_bank(csvfile, destination), 1)
        before = destination.read_bytes()
        with self.assertRaisesRegex(Invalid, "Duplicate"):
            import_bank(base / "items.jsonl", destination, append=True)
        self.assertEqual(before, destination.read_bytes())
        examples = self.temp / "many.jsonl"
        examples.write_text("".join(dump({**example, "id": f"q-{i}"}) + "\n" for i in range(1000)))
        self.assertEqual(import_bank(examples, destination, append=True), 1001)
        self.assertEqual(len(list(rows(destination))), 1001)

    def test_invalid_answers_and_provenance(self):
        items, _ = bank(ROOT / "examples/content/questions")
        for name, edits in (
            ("cart-rate", dict(type="frq")),
            ("cart-rate", dict(answer=12)),
            ("cart-rate", dict(origin="official")),
            ("cart-rate", dict(zh={"q": "缺失"})),
            ("order", dict(answer=[1, 1, 2])),
            ("pair", dict(answer=[0, 1])),
            ("cart-number", dict(answer=["two"])),
            ("cart-number", dict(answer=[""])),
            ("cart-number", dict(pairs=[["x", "0"], ["y", "1"]])),
            ("place", dict(answer=[True, False])),
            ("pair", dict(unit="s")),
        ):
            with self.subTest(question=name, update=edits), self.assertRaises(Invalid):
                question({**items[name], **edits})


if __name__ == "__main__":
    unittest.main()
