# ruff: noqa: E402 — load the trusted package under isolated Python (-I).
"""Build trusted fixtures and run them in a temporary browser profile."""

import sys
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests"))
from matrix import matrix

from browser import PROFILES, run
from learnatlas.build import build
from learnatlas.compiler import Compiler


def main():
    with TemporaryDirectory(prefix="atlas-check-") as tmp:
        folder = Path(tmp)
        for name in PROFILES:
            c = Compiler(ROOT / "examples" / (name + ".yaml"), deterministic=True)
            build(c, folder / (name + ".html"))
        run(folder)
    matrix()


if __name__ == "__main__":
    main()
