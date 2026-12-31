"""The same runtime must work when unrelated data directories are physically absent."""

import shutil
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from learnatlas.build import build, render, script_value
from learnatlas.common import ROOT, Invalid, as_file, dump, read
from learnatlas.compiler import Compiler
from learnatlas.export import standalone
from learnatlas.package import Package

EXAMPLES = ROOT / "examples"


class Compositions(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.temp = Path(tmp.name)
        self.data = self.temp / "content"
        self.data.mkdir()
        self.config = self.temp / "platform.yaml"
        self.source = EXAMPLES / "content"

    def choose(self, mode, *paths):
        shutil.copyfile(EXAMPLES / f"{mode}.yaml", self.config)
        for name in paths:
            node = self.source / name
            (shutil.copytree if node.is_dir() else shutil.copyfile)(node, self.data / name)
        return Compiler(self.config, deterministic=True)

    def test_reading_only(self):
        c = self.choose("reading", "curriculum.yaml", "lessons")
        model = c.compile()
        self.assertFalse({"terms", "questions", "libraries", "exam"} & set(model))
        for lesson in model["lessons"].values():
            self.assertFalse(lesson["cards"])
            self.assertFalse(any(n["kind"] in ("card", "question") for n in lesson["document"]["en"]))
        self.assertNotIn("data-term-id", dump(model))
        self.assertNotIn("data-citation", dump(model))

    def test_questions_only(self):
        group = self.choose("questions", "questions")
        model = group.compile()
        self.assertFalse({"terms", "lessons", "units", "exam", "libraries"} & set(model))
        self.assertTrue(model["questions"]["cart-number"]["passage"] in model["passages"])
        for q in model["questions"].values():
            self.assertFalse({"terms", "lessons"} & set(q))

    def test_words_only(self):
        c = self.choose("vocabulary", "vocabulary")
        model = c.compile()
        self.assertFalse({"lessons", "questions", "units", "libraries", "exam"} & set(model))
        self.assertNotIn("#lesson/", dump(model))
        self.assertTrue(all(not t.get("contexts") and "contextFigure" not in t for t in model["terms"]))

    def test_static_figures_can_be_shared_by_id(self):
        c = self.choose("full", "curriculum.yaml", "lessons", "questions", "vocabulary")
        model = c.compile()
        fig = model["terms"][0]["contextFigure"]
        self.assertEqual(fig, {"lesson": "measuring", "figure": "track"})
        for t in standalone(c, "applying").data["terms"]:
            self.assertNotIn("contextFigure", t)
        path = self.data / "vocabulary" / "distance.term"
        p = Package.load(path)
        d = p.json("definition.json")
        d["contextFigure"]["figure"] = "travel"
        Package.make({**p.files, "definition.json": as_file(d)}).write(path)
        with self.assertRaisesRegex(Invalid, "Invalid figure"):
            Compiler(self.config).compile()

    def test_full_edition_reproducible(self):
        full = EXAMPLES / "full.yaml"
        c = Compiler(full)
        raw = render(c)
        self.assertEqual(raw, render(Compiler(full, deterministic=True)))
        self.assertEqual(c.stats["terms"], 4)
        self.assertEqual(c.stats["questions"], 7)
        self.assertEqual(c.stats["lessons"], 2)
        self.assertEqual(c.stats["card"], 5)
        self.assertEqual(c.stats["question"], 6)
        self.assertEqual(c.data["questions"]["cart-second"]["lessons"], ["applying"])
        self.assertNotIn("lessons", c.data["questions"]["standalone"])
        self.assertNotIn("</script>", script_value({"input": "</script>"}))
        dest = build(c, self.temp / "hosted", True)
        self.assertIn(b"/api/progress", dest.read_bytes())
        self.assertNotIn(b"/api/progress", raw)

    def test_offline_lesson_projection(self):
        project = Compiler(EXAMPLES / "full.yaml")
        before = dump(project.compile())
        for lesson in ("measuring", "applying"):
            copy = standalone(project, lesson)
            model = copy.compile()
            self.assertEqual(list(model["lessons"]), [lesson])
            self.assertNotIn("standalone", model["questions"])
            self.assertFalse(model["platform"]["modules"]["exams"])
            self.assertFalse(copy.binaries)
            self.assertNotIn("#lesson/applying", dump(model))
            self.assertIn(lesson, copy.config["storageKey"])
            self.assertTrue(all(t.get("lessons") in ([], [lesson]) for t in model["terms"]))
            self.assertIn(b"course-data", render(copy))
        self.assertEqual(before, dump(project.data))

    def test_offline_lesson_keeps_print_citations_without_dead_buttons(self):
        project = Compiler(EXAMPLES / "full.yaml")
        model = project.compile()
        lesson = model["lessons"]["measuring"]
        lesson["refs"].update(manual=["lab", 2, 3], web=["Notes", "https://example.org/"])
        model["docs"] = {"lab": {"label": "Measurements"}}
        project.binaries["lab"] = self.temp / "manual.pdf"
        block = lesson["document"]["en"][0]
        block["html"] = (
            '<button class="source" data-citation="manual" data-lesson-ref="measuring">Methods</button> '
            '<button class="source" data-citation="web" data-lesson-ref="measuring">Online notes</button>'
        )
        copy = standalone(project, "measuring")
        html = copy.data["lessons"]["measuring"]["document"]["en"][0]["html"]
        self.assertEqual(copy.data["sourceLabels"], {"lab": "Measurements"})
        self.assertFalse(copy.binaries)
        self.assertTrue(html.startswith('Methods <button class="source" data-citation="web"'))
        with_books = standalone(project, "measuring", with_sources=True)
        self.assertEqual(set(with_books.binaries), {"lab"})
        self.assertEqual(with_books.data["lessons"]["measuring"]["document"]["en"][0]["html"], block["html"])

    def test_multiscript_card_resources_stay_in_data(self):
        project = Compiler(EXAMPLES / "full.yaml")
        data = project.compile()
        card = data["lessons"]["applying"]["cards"]["clicker"]
        card["script"] = "testBoundaryOfAuthoredCode()"
        rendered = render(project).decode()
        self.assertEqual(rendered.count("testBoundaryOfAuthoredCode()"), 1)
        self.assertNotIn("testBoundaryOfAuthoredCode()", rendered.split("</script>")[-2])
        self.assertIn("allow-scripts", rendered)
        self.assertNotIn("allow-same-origin", rendered)

    def test_location_title_number_and_order_are_not_identity(self):
        self.choose("full", "curriculum.yaml", "lessons", "questions", "vocabulary")
        old = Compiler(self.config).compile()
        path = next((self.data / "lessons").glob("01 *.lesson"))
        dest = self.data / "lessons" / "Moved" / "Another title.lesson"
        p = Package.load(path)
        fields = {**p.manifest, "title": {"en": "New name", "zh": "新标题"}, "revision": 2}
        Package.make({**p.files, "manifest.json": as_file(fields)}).write(dest)
        path.unlink()
        order = self.data / "curriculum.yaml"
        curriculum = read(order)
        chapter = curriculum["units"][0]["chapters"][0]
        chapter["lessons"].reverse()
        chapter["lessons"][1]["number"] = "A-52"
        order.write_bytes(as_file(curriculum))
        (self.data / "vocabulary/rate.term").rename(self.data / "vocabulary/updated.term")
        updated = Compiler(self.config, deterministic=True).compile()
        self.assertEqual(old["lessons"].keys(), updated["lessons"].keys())
        self.assertEqual(updated["units"][0]["items"], ["applying", "measuring"])
        self.assertEqual(updated["lessons"]["measuring"]["number"], "A-52")
        self.assertEqual(old["questions"], updated["questions"])
        self.assertEqual(old["terms"], updated["terms"])
        self.assertEqual(old["lessons"]["measuring"]["cards"], updated["lessons"]["measuring"]["cards"])

    def test_invalid_dependency_and_duplicate_id(self):
        self.choose("full", "curriculum.yaml", "lessons", "questions", "vocabulary")
        path = self.data / "vocabulary/rate.term"
        other = path.with_name("copy.term")
        shutil.copyfile(path, other)
        with self.assertRaisesRegex(Invalid, "Duplicate"):
            Compiler(self.config).compile()
        other.unlink()
        path.unlink()
        with self.assertRaisesRegex(Invalid, "Unresolved"):
            Compiler(self.config).compile()

    def test_exam_links_require_existence(self):
        self.choose("full", "curriculum.yaml", "lessons", "questions", "vocabulary")
        exam = {"topics": [dict(id="one", title="Measurement", objective="Read a scale.", main=["absent"])]}
        path = self.data / "exam-map.json"
        path.write_bytes(as_file(exam))
        with self.assertRaisesRegex(Invalid, "Unresolved"):
            Compiler(self.config).compile()
        exam["topics"][0].update(main=["measuring"], questions=["cart-rate"])
        path.write_bytes(as_file(exam))
        c = Compiler(self.config)
        c.compile()
        self.assertEqual(c.stats["concepts"], 1)

    def test_bad_settings_and_disabled_data(self):
        self.choose("questions", "questions")
        original = read(self.config)
        for opts in ({"questions": False}, {"cards": True}):
            self.config.write_bytes(as_file({**original, "modules": {**original["modules"], **opts}}))
            with self.assertRaises(Invalid):
                Compiler(self.config)
        self.config.write_bytes(as_file({**original, "scheduler": {"terms": [7, 1]}}))
        with self.assertRaisesRegex(Invalid, "review intervals"):
            Compiler(self.config)
        self.config.write_bytes(as_file(original))
        (self.data / "curriculum.yaml").write_bytes(b"deliberately malformed : yaml : data")
        Compiler(self.config).compile()


if __name__ == "__main__":
    unittest.main()
