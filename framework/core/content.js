// One read-only subject. No transport, filename, chapter number or position acts as an identity.
const platform = data.platform,
  enabled = platform.modules,
  subject = platform.subject || platform.name;
const distribution = platform.distribution || {},
  backupFormat = distribution.backup || platform.id + '-backup';
const syncPrefix = distribution.header || 'X-Learn',
  examTitle = platform.exams?.title || 'Exam review';
const esc = escapeCardText,
  low = (s) => s.toLowerCase();
const choose = (en, cn) => (zh && cn != null ? cn : en);
const lessonLang = () => choose('en', 'zh-CN');
const tr = (pair) => choose(...pair);
const localeText = (value, lang) => (typeof value === 'string' ? value : (value?.[lang] ?? value?.en ?? ''));
const localized = (value) => localeText(value, zh ? 'zh' : 'en');
const pairOf = (value) => ['en', 'zh'].map((lang) => localeText(value, lang));
const scratch = document.createElement('template');
function plain(markup) {
  scratch.innerHTML = markup || '';
  return scratch.content.textContent.trim();
}
const lessons = data.lessons || {},
  topics = lessons,
  terms = data.terms || [];
const numberOf = (id) => lessons[id]?.number || id;
const unitIds = (data.units || []).map((unit) => unit.items);
data.unitIds = unitIds;
const topicIds = unitIds.flat(),
  byLesson = new Map(),
  byTopic = new Map();
function unitLabels(code) {
  return (data.units || []).map((u) => [
    localeText(u.title, code),
    u.items.map((id) => localeText(lessons[id].title, code)),
  ]);
}
const units = unitLabels('en'),
  unitsCN = unitLabels('zh');
function topicName(id) {
  return localized(lessons[id]?.title);
}
function topicLink(id) {
  return enabled.lessons && lessons[id]
    ? `<a class="link" href="#lesson/${id}">Lesson ${esc(numberOf(id))} ${ico('arrow')}</a>`
    : '';
}
for (const id of topicIds) {
  const lesson = lessons[id],
    en = lesson.document.en,
    cn = lesson.document.zh || en;
  byLesson.set(id, [id]);
  byTopic.set(id, new Set([id]));
  lesson.lessons = [id];
  lesson.goals = [];
  lesson.paragraphs = [];
  lesson.quotes = [];
  lesson.heading = pairOf(lesson.prompt);
  for (const [i, node] of en.entries()) {
    if (node.kind === 'goals') {
      const items = (html) => {
        scratch.innerHTML = html;
        return [...scratch.content.querySelectorAll('li')].map((li) => li.textContent);
      };
      const first = items(node.html),
        other = items(cn[i].html);
      first.forEach((s, j) => lesson.goals.push([s, other[j] || s]));
    } else if (node.kind === 'quote') {
      lesson.quotes.push({ en: plain(node.html), zh: plain(cn[i].html) });
    } else if (node.kind === 'section') {
      lesson.paragraphs.push([plain(node.html), plain(cn[i].html)]);
    }
  }
}
const termById = new Map(terms.map((t) => [t.id, t]));
for (const term of terms) {
  term.lesson = term.lessons?.[0] || '';
  term.usage = term.examples[0];
  term.usage.zh ??= term.usage.translation || '';
  term.usage.spans ??= [];
  term.desc = localeText(term.definition, 'zh');
  term.aliases = [...new Set([...term.aliases, ...(term.forms || [])])];
}
const bank = new Map(
  Object.entries(data.questions || {}).map(([id, q]) => {
    const passage = data.passages?.[q.passage] || {};
    const item = {
      ...passage,
      ...q,
      id,
      q: q.prompt,
      lesson: q.lessons?.[0] || '',
      type: q.type === 'ap' ? 'mcq' : q.type,
    };
    if (item.labels)
      item.pairs = item.labels.map((label, i) => [label, item.slots?.[i] || 'Position ' + (i + 1)]);
    return [id, item];
  })
);
const activeQuestions = [...bank.keys()].filter((k) => bank.get(k).scope !== 'embedded');
const exam = data.exam || {},
  examEntries = new Map(
    [
      ...(exam.topics || []),
      ...(exam.skills || []).map((s) => ({ ...s, id: (exam.skillPrefix || 'skill-') + s.id })),
    ].map((t) => [t.id, t])
  );
const examLabel = exam.prefix || 'Exam';
const shuffleIds = (xs) => {
  const copy = xs.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};
