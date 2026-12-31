"""Subject startup, reference lookup, renames and optional module boundaries."""

import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from learnatlas.catalog import PROFILES, catalog, new_project
from learnatlas.common import ROOT, Invalid, read
from learnatlas.compiler import Compiler


class AuthorIndex(unittest.TestCase):
    def test_new_profiles_validate_without_unselected_inputs(self):
        with TemporaryDirectory() as tmp:
            for mode in PROFILES:
                dest = Path(tmp) / mode
                path = new_project(dest, "public-" + mode, "Test reader", mode)
                project = Compiler(path, deterministic=True)
                model = project.compile()
                self.assertEqual(model["platform"]["id"], "public-" + mode)
                self.assertNotIn("storageKey", model["platform"])
                config = read(path)
                for key in ("questions", "vocabulary", "lessons"):
                    self.assertEqual((dest / "content" / key).exists(), config["modules"][key])
                index = catalog(project)
                files = dest / "content"
                ids = {r["kind"] + ":" + r["id"]: r for r in index}
                for ref, row in ids.items():
                    self.assertTrue((files / row["path"]).is_file())
                    for target in row["uses"]:
                        self.assertIn(ref, ids[target]["usedBy"])
                    for source in row["usedBy"]:
                        self.assertIn(ref, ids[source]["uses"])
                before = path.read_bytes()
                with self.assertRaises(Invalid):
                    new_project(dest, "another", "Reader", mode)
                self.assertEqual(before, path.read_bytes())

    def test_source_paths_follow_new_names(self):
        with TemporaryDirectory() as tmp:
            config = new_project(Path(tmp) / "subject", "demo", "Demo", "full")
            records = Compiler(config)
            (q,) = catalog(records, "question", "cart-rate")
            self.assertEqual((q["path"], q["line"]), ("questions/items.jsonl", 1))
            self.assertIn("lesson:measuring", q["usedBy"])
            self.assertIn("question:cart-second", q["usedBy"])
            self.assertIn("term:rate", q["uses"])
            (card,) = catalog(records, "card", "clicker")
            (lesson,) = catalog(records, "lesson", "applying")
            self.assertEqual(card["member"], "cards/clicker/card.json")
            self.assertEqual(card["path"], lesson["path"])
            (records.root / card["path"]).rename(records.root / "lessons" / "Edited lesson.lesson")
            (changed,) = catalog(Compiler(config), "card", "clicker")
            self.assertEqual(changed, {**card, "path": "lessons/Edited lesson.lesson"})
            with self.assertRaises(Invalid):
                catalog(records, "lesson", "absent")

    def test_project_boundaries(self):
        with self.assertRaises(Invalid):
            new_project(ROOT / "subjects" / "demo", "demo", "Demo", "full")
        with TemporaryDirectory() as tmp:
            target = Path(tmp) / "test"
            with self.assertRaises(Invalid):
                new_project(target, "not an ID", "Example", "reading")
            self.assertFalse(target.exists())
