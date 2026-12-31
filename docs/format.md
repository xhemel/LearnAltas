# Content format v1

The compiler targets one project at a time. Its inputs are UTF-8, its runtime is 3.x, its package version is 1, and its learner-state version is 3. These are independent versions. A file named `platform.yaml` is conventional. The CLI accepts any explicitly selected YAML profile.

## Project boundary

```text
platform.yaml
content/
  curriculum.yaml
  lessons/Chapter One/01 Opening.lesson
  vocabulary/speed.term
  vocabulary-order.json
  lookup.json
  questions/passages.jsonl
  questions/items.jsonl
  questions/images/
  exam-map.json
  shared-assets/
  sources/index.json
  sources/originals/
```

The [platform schema](../schemas/platform.schema.json) describes the switches. Choose at least one of lessons, questions or vocabulary. Mistakes requires questions. Lesson cards require lessons. Exams can index lessons or use a bank. A missing optional exam map is compatible with a bank-driven exam. Statistics is independent. The reader hides unavailable controls, removes inactive entries and falls back to text for links into disabled modules. Test each supported profile from a fresh browser and a populated profile.

Use English as the first language. Add `zh` to serve both languages. UI labels remain English. A localized field accepts an object with the required language keys where indicated. Shared strings represent the same text in both versions. Reference IDs must be stable and independent of visible numbers. Use ASCII letters, digits, dots, underscores and hyphens, starting with a letter or digit, up to 120 characters. Avoid reserved JavaScript object names.

[Curriculum](../examples/content/curriculum.yaml) determines display order. The compiler discovers packages recursively and joins them by manifest ID. Preserve the ID when moving, renaming or reordering a file. Every enabled lesson appears once. The directory tree is for authors. A backup alias can migrate an old ID, but all current links should use the current ID. A distinct question or changed concept deserves a new identity.

## Container

An archive uses ZIP with a root `manifest.json`. The packer derives an inventory for every other file with `bytes`, `sha256` and `mediaType`. It writes the manifest first, sorts the rest, fixes dates and permissions, and uses DEFLATE level 9. Use the pinned Python toolchain for byte comparisons. ZIP tools or other compressors can produce different bytes. A hash verifies consistency, not publisher identity.

Members use normalized, case-distinct relative paths with forward slashes. Readers reject traversal, symlinks, duplicate names, file/directory collisions, encryption and unsupported members. Current limits are 1,024 files including the manifest, 24 MiB per member, 64 MiB compressed and 96 MiB expanded. Put large shared media and primary sources in the subject's resource library.

| File | Use |
| --- | --- |
| `manifest.json` | Required identity, package kind, revision, languages and inventory. See [lesson](../schemas/lesson.schema.json) and [term](../schemas/term.schema.json). |
| `document/en.md` and `document/zh.md` | One lesson document per enabled package language |
| `document/guide.zh.md` | Optional supplementary reading notes for a bilingual lesson |
| `images/` | Package-local stills with alternative text in the document |
| `cards/<id>/card.json` | [Card parameters, files and API](cards.md), only in lessons |
| `references.json` | Local citation keys mapped to source IDs and inclusive page ranges or named HTTPS references |
| `definition.json` and `examples.json` | Required dictionary data in a term |
| `explanation/en.md` and `explanation/zh.md` | Independent static dictionary mini-lessons |

Typed links, manifests, cards and citations supply the dependency graph. `lesson validate` derives and reports it. Do not maintain a separate dependency list. `lesson unpack` verifies the current inventory. Editing directories get a refreshed inventory at validation or pack time. Unknown members fail validation. Draft v0 archives with `locales` migrate in memory to `languages` and default revision 1. An unknown future version fails without replacement. Pack the upgraded item to write v1. Increment the content revision separately.

## Lesson Markdown

Begin with [the worked document](../templates/lesson/document/en.md). Write ordinary CommonMark paragraphs or use stable block IDs for translation, navigation and diff review. Each directive starts in column one, closes on its own line with `:::` and cannot contain another directive. Plain text between directives becomes an automatically identified section. Prefer explicit IDs for material learners will return to.

```markdown
:::goals targets
- Explain the difference between time and speed.
:::

:::section observation
## What changed?

The [[term:distance|distance]] was **4 m** in *two seconds*.
Average speed is ==distance per unit time==, or $v=d/t$.
:::

:::figure path
![Four equal intervals](../images/scale.svg)

Read the intervals between the marks.
:::

:::card travel
:::

:::question cart-rate
:::
```

- Use `section` for a reading step, `goals` for a list, `figure` for an image optionally followed by a blank line and caption, or `inset` for an image, caption and body separated by blank lines.
- Use `tip`, `note`, `aside` or `reading` for supporting content. Keep required explanations in the main sequence.
- `:::quote passage page-a` requires a citation. Write the source-language passage in the English document and a full translation in the corresponding Chinese block. An optional reading guide follows a horizontal rule with a blank line above and below it.
- `:::card id` and `:::question id` use empty bodies. Insert any number at the relevant points. Every local card must be placed.
- Use `[[term:id|label]]`, `[[lesson:id|label]]`, `[[concept:id|label]]` and `[[source:ref|label]]`. Images resolve inside the package. Ordinary external links require HTTPS. Raw HTML is disabled. Use Markdown tables, blockquotes, `$…$` or `$$…$$` for formulas.
- Match block kinds, IDs, references, goal counts and structural links across languages. An explicit term link can differ where the other language uses natural wording. Review prose alignment manually.

A reference map can contain `{"page-a":["manual",3,4],"web":["Background","https://example.org/"]}`. Use PDF viewer page numbers starting at one. The [source index](../schemas/sources.schema.json) records the original file name, label, relative path, page count and digest. The compiler checks cited bounds and file digests. Only trusted private builds should resolve source originals.

## Dictionary

[See the complete term](../templates/term/). Separate the short definition, optional spelling cue, aliases, forms, context-specific overrides, related entries and example data. Give a difficult word a patient static explanation. Provide diagrams, tables, formulas or ordinary links as needed. Code, games, question directives, embedded frames and interactive controls are forbidden in a term.

`examples.json` is an array. Use `en` for the example, `translation` for its translation, `zh` for the reading guide, `ref` for a true source, and `spans` for exact half-open Unicode code point ranges in the English string. Use `translationKind` to preserve attribution. A `mentions` page only locates a term. It does not attribute a definition or an authored sentence to a book. An optional `excerpt` can reference a stable lesson section. Use `"contextFigure": {"lesson":"measuring","figure":"track"}` in `definition.json` to show a lesson's static `figure` or `inset` alongside the explanation. This reference always uses the block ID and follows the active language. The compiler validates the target, omits it in vocabulary-only builds and removes it from unrelated single-lesson exports. Lessons remain the sole authority for their own passages and illustrations.

The optional `vocabulary-order.json` is an ordered array containing every term ID once. The optional [lookup rules](../schemas/lookup.schema.json) resolve ambiguous forms by context. Entries work without a course catalog. The reader shares them across lookup, details, Learn and Review.

## Independent question bank

Use one [question](../schemas/question.schema.json) per line. Reserve the filename `passages.jsonl` for [shared materials](../schemas/passage.schema.json). Place other JSONL files under `content/questions/` and address image paths from that directory. An image requires alternative text. Tables are rectangular. A passage ID supplies material to any number of items. Do not mask the same field on a referencing item.

| Type | Objective answer |
| --- | --- |
| `mcq` and `ap` | Zero-based integer option index, with unique options |
| `short` | List of accepted strings, optionally numeric tolerance or case sensitivity |
| `matching`, `sorting` and `drag` | A full permutation of zero-based token indices, one per target in order |

Supply a permanent ID, prompt, source, origin, difficulty, knowledge tags and rationale. Official material must have a verified source and year. Provide optional exam tags, lesson IDs and word IDs only when relevant. Use `variantOf` for a different prompt testing the same reasoning. Point each variation directly at the original item and share at least one concept. Broader concept neighbors use the related-question link. Each item retains independent scores and dates. An embedded check can be excluded from random practice with `scope: embedded` while retaining its scoring identity. A bank must contain an independently usable question. All scored responses use the shared grader.

`lesson import questions.csv bank.jsonl` validates and writes JSONL atomically. Use `--append` for a checked merge. For CSV use schema field names as headers, standard CSV quoting and JSON values for arrays, objects, answers, numbers and booleans. Empty optional cells are ignored. The full project validator resolves shared passages and cross-file IDs after import.

## References for maintainers

The container borrows the separation of parts and relationships from [Open Packaging Conventions](https://learn.microsoft.com/en-us/previous-versions/windows/desktop/opc/open-packaging-conventions-overview), the distinction between resources and reading order from [EPUB 3.3](https://www.w3.org/TR/epub-33/), and component-oriented presentation from [H5P](https://h5p.org/documentation/developers/h5p-specification). Its Markdown parser starts with [CommonMark](https://spec.commonmark.org/0.31.2/). Learn Atlas has its own interchange format and does not claim compatibility with these document types.

### Optional page verification

To verify English quotations against a local PDF text layer, give the document a `pageText` object with `file` (for example `text/reader.json` relative to `content/sources`) and `sha256` of that JSON file. Store a UTF-8 array with one string for every PDF page, including blanks. The document's own digest is still required. Keep this text layer with the original in private storage. The build never copies it to a reader.

When an indexed document is in use, the compiler requires each English `quote` and each example with `ref` to occur within its declared page interval. It normalizes Unicode compatibility forms, common prime glyphs and spacing and allows a final period. A change in case, a decimal, a comparison sign or a word can fail the check. A scan without OCR can omit the index and use manual source review. `quotesOnPage` and `examplesOnPage` count only verified passages. A page match is evidence of wording. A reviewer still checks context, diagrams and translation accuracy. Use a lesson section with a reference for a paraphrase.
