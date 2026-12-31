"""Static single-file and same-origin deployments from the same validated interface."""

import base64
import re
from html import escape

from .common import ROOT, atomic, check, dump, url

SCRIPTS = """
framework/core/boot framework/core/content modules/vocabulary/index
framework/scheduler/review framework/progress/migrate framework/progress/store
modules/vocabulary/session modules/vocabulary/dictionary modules/lessons/sources
modules/questions/bank framework/cards/placement framework/cards/registry
framework/cards/frames framework/cards/custom modules/mistakes/notebook
modules/questions/practice modules/exams/review modules/lessons/reader
modules/statistics/summary framework/ui/home framework/routing/routes
""".split()

STYLES = """framework/ui/design modules/vocabulary/session modules/lessons/reading
framework/cards/models framework/ui/extension""".split()


def script_value(obj):
    return dump(obj).replace("<", "\\u003c").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")


def code(path):
    return (ROOT / path).read_text(encoding="utf-8").rstrip() + "\n"


def bundle(hosted=False, adapter=None):
    style_paths = STYLES + (["framework/storage/sync"] if hosted else [])
    css = "\n".join(code(path + ".css") for path in style_paths)
    assets = adapter or code(f"framework/storage/{'external' if hosted else 'embedded'}.js")
    programs = [
        "'use strict';",
        "const CARD_FRAME=" + script_value(code("framework/cards/frame.html")) + ";",
        assets,
    ]
    programs.extend(code(path + ".js") for path in SCRIPTS)
    if hosted:
        programs.append(code("framework/storage/sync.js"))
    programs.append(code("framework/core/start.js"))
    script = "\n;\n".join(programs)
    check("</script" not in script.lower() and "</style" not in css.lower(), "Unsafe bundle delimiter")
    return css, script


def shell(config, css, branding=None):
    html = code("framework/ui/shell.html")
    names = {
        "NAME": config["name"],
        "SUBJECT": config.get("subject", config["name"]),
        "EXAM": config.get("exams", {}).get("title", "Exam review"),
    }
    for key in ("mark", "home", "band"):
        filename = key + ".svg"
        names[key.upper()] = (branding or {}).get(key) or url(
            filename, (ROOT / "framework/ui" / filename).read_bytes()
        )
    html = re.sub(r"@@([A-Z]+)@@", lambda match: escape(names[match[1]]), html)
    return html.replace("/*STYLES*/", css)


def binaries(compiler):
    files = {}
    if compiler.binaries:
        files.update(
            {k: (f"assets/{k}.mjs", ROOT / "framework" / "vendor" / f"{k}.mjs") for k in ("pdf", "worker")}
        )
        for key, path in compiler.binaries.items():
            check(key not in files, "Reserved PDF runtime ID")
            files[key] = (f"books/{key}.pdf", path)
    return files


def render(compiler, hosted=False):
    data = compiler.compile()
    css, js = bundle(hosted)
    output = [shell(compiler.config, css, compiler.branding)]
    if not hosted:
        for key, (_, path) in sorted(binaries(compiler).items()):
            encoded = base64.b64encode(path.read_bytes()).decode("ascii")
            output.append(f'<script type="application/octet-stream" id="bin-{key}">{encoded}</script>')
    output.append('<script type="application/json" id="course-data">' + script_value(data) + "</script>")
    output.append("<script>\n" + js + "</script>\n</body></html>\n")
    return "\n".join(output).encode("utf-8")


def build(compiler, destination, hosted=False):
    raw = render(compiler, hosted)
    if hosted:
        for _, (name, path) in binaries(compiler).items():
            atomic(destination / name, path.read_bytes())
        destination = destination / "index.html"
    else:
        check(destination.suffix == ".html", "Offline builds need an .html path")
    atomic(destination, raw)
    if compiler.binaries:
        atomic(destination.parent / "pdfjs.LICENSE", (ROOT / "framework/vendor/pdfjs.LICENSE").read_bytes())
    return destination


def runtime():
    """Asset-only distribution for hosts that supply course data and a storage adapter."""
    css, script = bundle(adapter="// The host loads its resource adapter before this script.")
    yield "study.js", script.encode("utf-8")
    yield "base.css", css.encode("utf-8")
    yield "card-frame.html", code("framework/cards/frame.html").encode("utf-8")
    for key in ("pdf.mjs", "worker.mjs", "pdfjs.LICENSE"):
        yield "assets/" + key, (ROOT / "framework" / "vendor" / key).read_bytes()
