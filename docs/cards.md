# Card API v1

Insert a card in either language with an empty `:::card id` block and a closing `:::`. Use the same ID and order in all translations. The card lives under `cards/id/` in that lesson. Use a globally stable card ID and keep any associated question IDs in the bank. The runtime mounts each instance in the shared shell with its heading, status, sizing, language, focus treatment, learner state and feedback.

Choose a renderer using `mode`. The pedagogical `type` describes the content. See [card.schema.json](../schemas/card.schema.json).

| Renderer | Contract | Example |
| --- | --- | --- |
| `frames` | Ordered states with a local ID, caption, optional label, figure and alt text. Animation adds playback. | [Animation](../templates/animation/), [interactive explanation](../templates/interactive/), [experiment](../templates/experiment/) |
| `model` | Declarative state images, captions, presets and a choice or range control | [Parameter simulation](../templates/simulation/) |
| `practice` | One or more independent question IDs in `items` | [Objective bank](../examples/content/questions/items.jsonl) |
| `custom` | Package-owned script, optional CSS and named local resources in a separate sandbox | [Small counter](../templates/custom/) |

## Built-in components

Create a component with `./lesson init simulation travel-time "$draft/cards/travel-time"`. Insert it in both lesson documents. In a [model file](../schemas/model.schema.json), each entry has an image, label and caption. The slider at index `i` represents `min + i × step`. Use an initial **index**, explicit value presets and descriptive alternatives. Include a state for every selectable value. The compiler checks the range, preset positions, file types and translations.

For a single inline question use `:::question cart-rate`. A group can use a card like this.

```json
{
  "id": "read-the-cart",
  "title": "Compare the evidence",
  "mode": "practice",
  "type": "mcq",
  "items": ["cart-rate", "cart-second"]
}
```

The common grader supports MCQ, official AP choice questions, objective short text or numeric input, matching, sorting and drag placements. Provide keyboard or tap alternatives to dragging. A new attempt updates the original question. A restored card shows prior feedback without counting a second attempt. Keep `revision` on the underlying question current when the graded content changes.

## Custom components

Use custom code only if built-in renderers cannot teach the interaction. Within `cards/<id>/` declare `entry`, optional `style` and an `assets` list in `card.json`. Use `params` for instructional values. Put any reusable subject library under the subject's shared assets and reference its ID. The control stays usable when a dependent module is disabled. Write accessible buttons, readable feedback, CSS that fits 320 px, and a useful explanation when optional scoring is unavailable.

The browser invokes the script body with a frozen `api` object. The card has no reference to the reader's DOM, storage, full bank, other cards or learner profile.

| API | Behavior |
| --- | --- |
| `version`, `root`, `language` | Protocol version 1, own DOM root, active language code |
| `params`, `assets`, `state` | Declared inputs, text or data URLs by asset name, last saved custom state |
| `capabilities` | Boolean `questions`, `mistakes` and `vocabulary` for this card |
| `save(object)` | Persist a JSON object for this card. Keep it below 60,000 serialized characters and the full state below 65,536. |
| `position`, `onFrame(fn)`, `seek(i)` | Read current index, draw on step changes, request a valid step |
| `caption(title, body)`, `status(text)` | Plain text for shared timeline or header |
| `terms`, `lookup(id, element)` | Approved labels and a positioned lookup request for a declared term |
| `questions` | Only the question presentations named in `items`. Check availability before submitting. |
| `submit(id, selection)` | Promise resolving to `{correct, answer, explanation}` after host validation and grading |

```js
const button = document.createElement('button')
const label = api.language === 'zh' ? '前进一步' : 'Advance'
let position = Number.isSafeInteger(api.state.n) ? api.state.n : 0
function draw() {
  button.textContent = label + ' · ' + position
}
button.onclick = () => {
  position += 1
  api.save({ n: position })
  draw()
}
api.root.append(button)
draw()
```

Use `textContent` for labels and answers. Disable the answer control after submitting. Save enough state to redraw the result when the language changes. A script cannot award itself points by declaring a result. Submit a supported selection and wait for the host response. Demonstrations need no questions.

Bump `stateVersion` when the card state layout changes. The reader drops incompatible working state for this card. Keep question IDs stable to retain the associated history. Test navigation away, back, page reload and both languages. Validate any restored values before indexing arrays.

## Execution boundary

Each custom instance gets an [iframe sandbox](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe) with scripts only and a dedicated message port. The frame restricts connections, child frames, workers, objects, forms and external media. The parent constrains state shape, permitted IDs, size and grading. Hosts with a strict parent script policy can serve the pinned frame HTML separately through `cardFrameURL`. The frame document must remain sandboxed.

A browser sandbox cannot guarantee termination, accuracy, publisher identity or fair high-stakes examination. A static reader includes answer data. Treat custom code as reviewed teaching software. Never preview a stranger's package in a privileged session. The PR checker reads candidate scripts as data. Run browser tests only on reviewed examples.
