# Learn Atlas

Build a learning site for **one subject** from portable lessons, dictionary entries and a standalone question bank. Teachers and agents edit content. The compiler checks the links, produces an offline reader or a hosted build, and leaves learner state outside the course files.

This is the shared framework repository. Its GitHub slug is [xhemel/LearnAltas](https://github.com/xhemel/LearnAltas). [BioAtlas](https://github.com/xhemel/BioAtlas) is a separate consumer. All examples here are original measurement exercises.

## First run

Use Python 3.12 and a directory outside this checkout for your work. The public examples need no server, account, subject files or learner history.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
work=$(mktemp -d)
./lesson validate examples/full.yaml --stable
./lesson build examples/full.yaml -o "$work/reader.html"
```

Open the printed HTML path in a current browser. Replace `full.yaml` with another profile to try the other combinations. On Windows, activate the environment from `.venv\Scripts` and use `python lesson`.

| Profile | Available paths |
| --- | --- |
| [Reading](examples/reading.yaml) | Reading order, resume position and diagrams |
| [Questions](examples/questions.yaml) | Independent bank, feedback, notebook, delayed practice and statistics |
| [Vocabulary](examples/vocabulary.yaml) | Blind first attempts, spelling, recall, review and dictionary |
| [Complete](examples/full.yaml) | All modules including interactive cards and a scored practice exam |

Create a separate starter with `./lesson new my-subject ../MySubject --profile questions --name "My practice"`. Use `lesson locate` to see which source file and references belong to each ID. The [project setup](docs/authoring.md#start-a-new-subject) covers the four available combinations.

Read [AGENTS.md](AGENTS.md) before authoring. The [authoring guide](docs/authoring.md) covers a complete edit, validation, local preview and delivery. The [format specification](docs/format.md) accompanies [JSON Schemas](schemas/) and [templates](templates/).

## How the parts fit together

| Area | Responsibility |
| --- | --- |
| `learnatlas/` and `lesson` | Package I/O, extended Markdown, validation, source and dependency resolution, CLI, builds and semantic diffs |
| `framework/` | Reader shell, navigation, styles, shared card shell, review service, storage and progress migration |
| `modules/` | Reading, vocabulary, objective questions, mistakes, exams and statistics |
| `examples/content/` | One public fixture subject for all example profiles |
| `tools/` and `tests/` | Trusted checks, review summaries, persistence and real browser tests |

A subject owns its own `platform.yaml` and sibling `content/` tree. It can be maintained entirely outside this repository. Each `.lesson` or `.term` is the single editable source for that item. Rebuild after changes. A compiled page, exported lesson and temporary editing directory are delivery or working copies. There is no subject picker or shared cross-subject account.

## Delivery options

- `./lesson build my/platform.yaml -o my.html` bundles a complete subject for local reading.
- `./lesson export measuring --platform examples/full.yaml -o one.html` packages one lesson and its linked content as a reading copy. Keep the original package to edit it. Source PDFs require the explicit `--with-sources` option.
- `./lesson build my/platform.yaml --hosted -o site` produces the static side of an authenticated deployment. The host supplies access control, the [progress service](docs/progress.md) and a protected asset route. Never point a public web server at a private build.
- `./lesson runtime -o assets` writes only the shared browser assets to a new directory. A host such as BioAtlas supplies the authenticated data, markup and file adapter. This command reads no subject.

Read the [Card API](docs/cards.md), [review and progress design](docs/progress.md) and [contributor checks](CONTRIBUTING.md). Keep private course packages, human records and instructional source documents out of this checkout, issue comments and CI. Review all custom code before preview.

The inherited reader retains its [original license notice](LICENSE-BioAtlas). The bundled PDF viewer carries its [own attribution](framework/vendor/pdfjs.LICENSE). A license for reader code never grants permission to redistribute instructional materials.
