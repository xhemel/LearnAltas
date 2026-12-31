import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from learnatlas import citations
from learnatlas.common import Invalid, as_file, digest


class SourceCheck(unittest.TestCase):
    def setUp(self):
        text = as_file(["Page A. Sections 1.2", "From 3\uf0a2 to 5\uf0a2 \non the right. Rate > 2.5%"])
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        self.at = lambda name: root / name
        (root / "sources").mkdir()
        self.at("sources/pages.json").write_bytes(text)
        self.row = {"id": "doc", "pages": 2, "pageText": {"file": "pages.json", "sha256": digest(text)}}
        self.index = {"doc": citations.pages(self.row, self.at)}

    def test_check_quotes_with_private_page_text(self):
        lesson = {
            "id": "one",
            "document": {
                "en": [
                    {
                        "kind": "quote",
                        "id": "test",
                        "ref": "page",
                        "html": "<p>From 3′ to 5′ on the right.</p>",
                    }
                ]
            },
            "refs": {"page": ["doc", 2, 2]},
        }
        example = {"en": "Rate > 2.5%.", "ref": ["doc", 2, 2]}
        data = {"lessons": {"one": lesson}, "terms": [{"id": "rate", "examples": [example]}]}
        self.assertEqual(citations.verify(data, self.index), {"quotesOnPage": 1, "examplesOnPage": 1})
        for replacement in ["Rate < 2.5%.", "Rate > 25%.", "rate > 2.5%."]:
            example["en"] = replacement
            with self.assertRaisesRegex(Invalid, "rate/1"):
                citations.verify(data, self.index)
        lesson["refs"]["page"] = ["doc", 1, 1]
        with self.assertRaisesRegex(Invalid, "one/test"):
            citations.verify(data, self.index)
        self.assertEqual(citations.verify(data, {}), {})

    def test_sha_and_page_count_are_required(self):
        with self.assertRaisesRegex(Invalid, "one string per page"):
            citations.pages({**self.row, "pages": 3}, self.at)
        self.at("sources/pages.json").write_bytes(as_file(["Old", "Replaced"]))
        with self.assertRaisesRegex(Invalid, "Text index changed"):
            citations.pages(self.row, self.at)
