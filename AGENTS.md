# Working on Learn Atlas

Each project delivers one subject. Start by identifying the project's platform file, enabled modules, source permissions, course owner and current revision. Preserve work in progress. Keep teaching material in its subject project. This repository owns the reusable system, examples, authoring workflow and contracts.

To start a subject, use `./lesson new` with a fresh identity and the closest profile. For existing work, run `./lesson locate ID --kind lesson --platform path/to/platform.yaml` before editing. Inspect `uses` and `usedBy` for the affected items. The index is computed on demand. Save no second registry in the subject.

## Pick the smallest editing surface

| Intended change | Edit |
| --- | --- |
| Change teaching order or visible course numbers | `content/curriculum.yaml` |
| Teach a section or add an illustration | One `.lesson` through a temporary editing directory |
| Add a concept definition, readings or a new spelling | One `.term` and its optional display order |
| Add practice or a shared passage | The independent bank in `content/questions/` |
| Map topics to an exam | `content/exam-map.json` |
| Add a specialized teaching model | A package-local card, or a subject-owned shared library |
| Change the same capability for all subjects | A tested compiler, framework or module change |

Never branch on a lesson number, subject label, directory size, exam count or discipline in the runtime. Preserve permanent IDs and distinguish a renamed item from a new one. The same question, term and lesson must keep their identity across all entry points. Leave imported and remote study records untouched when building.

## Authoring sequence

1. Read [the workflow](docs/authoring.md), [the package contract](docs/format.md), the applicable [schemas](schemas/) and the subject's teaching brief. Confirm the specific source and location before drafting.
2. Work in a new private directory. Use `lesson unpack` for an existing archive or `lesson init` and the matching [template](templates/) for a new item. Keep an untouched before-copy until review. Never maintain parallel source folders beside the packages.
3. Put actual teaching in the reading flow. Start with an observation, explain the mechanism in small steps and connect it to the evidence. Introduce prerequisites at the first point of use. Keep required technical vocabulary in English in translated lessons. Preserve the approved wording and pair complete translations with the corresponding passage. Distinguish verbatim source material, paraphrases, editor explanations and original examples.
4. Link existing terms, questions and sources by ID. Add a new ID only after checking the index. First try a built-in card. Follow the [Card API](docs/cards.md) for custom behavior. Use objective grading with explicit answers and rationale. No essay scoring, human adjudication or self-awarded correct answers. Recall ratings influence review only.
5. Validate the draft alone and inside its project, inspect the structured diff, and preview under an isolated progress key. Verify both languages, references, terminology links, figures, controls, grading and resume. Test wrong answers, correction and later review. Use synthetic learner profiles.
6. Repack after review. Reopen the result, validate the full project with `--stable`, and rerun affected tests. Carry out the [PR preflight](CONTRIBUTING.md) before handing off. Report measured results, unavailable evidence, risks and a recovery path.
7. Publish only to explicitly authorized destinations. Keep original pages, private exams, textbook excerpts, exports, credentials and personal screenshots outside public VCS and CI. Use only self-authored public examples here. Never execute unreviewed proposal code or custom scripts in a privileged context.

## Preserve the interface

Keep the approved layout, typography, whitespace, navigation, transitions and English UI. Evaluate whole screens at desktop, tablet and phone widths, including touch, focus, keyboard, long text and open dialogs. Text should remain readable beside lookup bubbles. Reuse the reader shell, feedback, sizing and storage adapters. Check disabled-module profiles with their data physically absent.

A source annotation proves location. It cannot certify translation fidelity, pedagogy, topic coverage or permission to publish. Keep those decisions explicit in the review.
