# Authoring from a reviewed checkout

Use `./lesson` from the Learn Atlas repository. Place your subject beside the checkout or in your private project. Pick a stable subject ID on creation. Each subject has a separate deployment and progress namespace.

## Start a new subject

A profile provides original measurement examples that run immediately. Replace the examples with the new subject's own material before release. Use a fresh directory, a permanent ID and a display name. The new folder has its own `platform.yaml` and only the enabled data directories. The framework stays in Learn Atlas.

```sh
./lesson new motion-class ../Motion --profile full --name "Motion"
./lesson validate ../Motion/platform.yaml --stable
./lesson locate measuring --kind lesson --platform ../Motion/platform.yaml
./lesson locate cart-rate --kind question --platform ../Motion/platform.yaml
./lesson build ../Motion/platform.yaml -o ../Motion/index.html
```

Choose `reading`, `questions`, `vocabulary` or `full`. Edit `subject` and decide which switches to enable in the new configuration. Keep the identity stable through renames. The `questions` starter contains an independent objective bank and its shared passage. It does not need a lesson or vocabulary directory.

## Locate impact before editing

`lesson locate` validates the project and prints a JSON array. Give an ID, a `--kind`, both, or neither for the complete active index. All paths are relative to `content/`. A question has a one-based JSONL line, a card has a package member, and a lesson or term has an archive path. Follow the ID after a move. Locations such as line numbers may change at any time.

`uses` and `usedBy` list typed IDs for the immediate links in each direction, including explicit term references, variants, shared stimuli and source documents. The lookup does not infer references from mere word occurrences. Automatic glossary matching uses the sentence and chapter during reading. Inspect private index output locally, never paste it into a public PR. The index is regenerated on demand and never saved by the reader.

## Try a complete edit

Start in the repository with the Python environment active. These commands make a disposable copy of the public subject. They never replace the examples in Git.

```sh
work=$(mktemp -d)
cp -R examples/content "$work/content"
cp examples/full.yaml "$work/platform.yaml"
config="$work/platform.yaml"
item="$work/content/lessons/01 Distance and time.lesson"
draft="$work/edit"
cp "$item" "$work/before.lesson"
./lesson unpack "$item" "$draft"
./lesson validate "$draft" --platform "$config"
```

Inspect `manifest.json` and both files in `document/`. The `files` map is derived. Leave it to the packer. Add a second interactive element to both languages at the same position.

```sh
./lesson init interactive intervals "$draft/cards/intervals"
for lang in en zh
do
  printf '\n:::card intervals\n:::\n' >> "$draft/document/$lang.md"
done
./lesson validate "$draft" --platform "$config"
./lesson diff "$work/before.lesson" "$draft" --summary
./lesson preview "$draft" --platform "$config" -o "$work/preview.html"
```

Open the preview locally in a disposable profile. Check the new control with touch and keyboard. Change language and confirm that the same concept appears in the same place. Verify the result in the small and wide layouts. Before replacing a published item increment its `revision` in the draft manifest. Change a card's `stateVersion` only when its saved state becomes incompatible.

```sh
./lesson pack "$draft" "$item" --platform "$config" --replace
./lesson validate "$config" --stable
./lesson diff "$work/before.lesson" "$item" --json
./lesson build "$config" --stable -o "$work/reader.html"
./lesson export measuring --platform "$config" -o "$work/one.html"
```

Keep the archive as the only editable source. To undo the example change, copy `before.lesson` back to `"$item"` and validate again. A standalone export is for reading. By default it omits the complete PDF originals. Review the scope before using `--with-sources`, which includes whole referenced documents.

## Start a lesson

```sh
./lesson init lesson observation "$work/new"
./lesson validate "$work/new"
./lesson preview "$work/new" -o "$work/new.html"
./lesson pack "$work/new" "$work/content/lessons/03 Observation.lesson"
```

Edit its title, opening prompt, language documents and optional resources. Add `{id: observation, number: '1.3'}` to the desired chapter in `content/curriculum.yaml` before validating the full subject. For an existing item, always start from its actual archive. The [worked lesson](../templates/lesson/) shows figures, one card, a question, a table and cross-links. A standalone preview omits disabled dependencies. For actual questions, term lookups, linked lessons and shared libraries, always test against the real subject using `--platform`.

## Add a term

```sh
./lesson init term motion "$work/word"
./lesson validate "$work/word"
./lesson pack "$work/word" "$work/content/vocabulary/motion.term"
```

Replace the scaffold text before release. Give the learner a concise definition and then a concrete explanation connecting a familiar example to the technical term. Work through an example in English and translate it. Include a short reading guide, useful spelling variants, related IDs and relevant sources. Use plain figures and equations in the [explanation](../templates/term/). If `vocabulary-order.json` is present, add the new ID once. Add a term link in a lesson when the identity cannot be inferred from the text.

## Add objective practice

```sh
./lesson init question ratio-check "$work/question"
./lesson import "$work/question/items.jsonl" "$work/content/questions/extra.jsonl"
./lesson validate "$config" --stable
```

The scaffold illustrates the file format. Write a genuinely different assessment before release. Supply enough context to reason about the answer. Explain the evidence and why a plausible alternative fails. If a released item is adapted, mark the adaptation and record the source. Never label a new question as an official one. A variation must have a separate permanent identity. Reuse a question by referring to its ID instead of duplicating the record.

## Teaching review

- **Reading order**. Introduce observations and necessary vocabulary before abstract claims. Keep the evidence, reasoning and essential diagrams in the main flow. Place long references behind source controls.
- **Translation**. Compare each quoted passage against the supplied page. Preserve qualifiers, negation, exceptions, units, denominators, labels and causal direction. Keep the same case, figure and premise across languages. Identify new teaching text separately.
- **Interaction**. Decide what the learner will infer by changing one control. Give them a reason to check a result. Include legends, units, reset behavior and explanatory feedback. Leave pure demonstrations unscored.
- **Review**. A first correction records recovery. Later attempts must still present the problem. Test a different application of the same principle to check transfer.
- **Handoff**. Include changed stable IDs, source pages, what was preserved, automated checks, manual observations, unresolved issues and recovery instructions. Keep private diffs and screenshots on the controlled machine.
