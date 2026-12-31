const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const allIds = terms.map((_, i) => i),
  wordName = (i) => terms[i].name,
  wordKey = (i) => terms[i].legacyKey || terms[i].id;
const wordIds = new Map(),
  termIndex = new Map(),
  byTerm = new Map();
for (const i of allIds) {
  const term = terms[i];
  termIndex.set(term.id, i);
  byTerm.set(low(term.name), term);
  wordIds.set(low(term.name), i);
}
for (const i of allIds)
  for (const form of terms[i].aliases) {
    if (!byTerm.has(low(form))) byTerm.set(low(form), terms[i]);
    if (!wordIds.has(low(form))) wordIds.set(low(form), i);
  }
for (const i of allIds) wordIds.set(wordKey(i), i);
const lookup = data.lookup || {},
  exactLabels = new Set(lookup.exact || []),
  rulesByForm = new Map();
for (const rule of lookup.rules || []) {
  for (const form of rule.forms) {
    if (!rulesByForm.has(form)) rulesByForm.set(form, []);
    rulesByForm.get(form).push(rule);
  }
}
const vocab = [
  ...new Set(
    [...terms.flatMap((t) => [t.name, ...t.aliases]), ...rulesByForm.keys()].filter(
      (s) => s && (s.length > 1 || lookup.single?.includes(s))
    )
  ),
].sort((a, b) => b.length - a.length);
const termRegex = vocab.length
  ? new RegExp('(?<![A-Za-z0-9])(' + vocab.map(reEscape).join('|') + ')(?![A-Za-z0-9])', 'gi')
  : null;
const lexicon = terms.map((t) => [[t.name, ...t.aliases], t.zh || '', t.desc, t.usage.zh]);
function readTerm(spelling, location, sentence, index = 0) {
  const key = low(spelling),
    term = byTerm.get(key),
    forms = term ? [term.name, ...term.aliases] : [];
  if (
    !forms.includes(spelling) &&
    forms.some(
      (a) =>
        low(a) === key &&
        (term.caseSensitive || exactLabels.has(a) || (a.length <= 4 && /^[A-Z]{2,}$/.test(a)))
    )
  )
    return;
  const rules = rulesByForm.get(key);
  if (!rules) return term;
  const before = low(sentence.slice(Math.max(0, index - 65), index)).trimEnd();
  const after = low(sentence.slice(index + spelling.length, index + spelling.length + 65)).trimStart();
  const sample = before + ' ' + key + ' ' + after;
  for (const rule of rules) {
    if (rule.except?.some((x) => sample.includes(x)) || rule.notChapters?.includes(location?.chapter))
      continue;
    const tests = [];
    if (rule.before) tests.push(rule.before.some((x) => before.endsWith(x)));
    if (rule.after) tests.push(rule.after.some((x) => after.startsWith(x)));
    if (rule.context) tests.push(rule.context.some((x) => sample.includes(x)));
    if (rule.chapters) tests.push(rule.chapters.includes(location?.chapter));
    if (rule.combine === 'all' ? tests.every(Boolean) : tests.some(Boolean)) return termById.get(rule.target);
  }
  return term;
}
function* vocabularyIn(s, location) {
  if (!termRegex) return;
  const source = String(s);
  for (const m of source.matchAll(termRegex)) {
    const t = readTerm(m[0], location, source, m.index);
    if (t) yield { m, t };
  }
}
const topicWords = new Map(),
  wordTopics = new Map();
function topicTerms(id) {
  if (!topicWords.has(id)) {
    const l = lessons[id],
      words = new Set();
    const add = (key) => {
      if (termIndex.has(key)) words.add(termIndex.get(key));
    };
    for (const key of [...l.highlights, ...l.terms]) add(key);
    for (const value of [
      ...l.goals,
      ...l.paragraphs,
      l.heading,
      ...l.quotes.map((q) => [q.en, q.zh]),
    ].flat()) {
      for (const { t } of vocabularyIn(value, l)) add(t.id);
    }
    for (const node of l.document.en) {
      for (const match of (node.html || '').matchAll(/data-term-id="([^"]+)"/g)) add(match[1]);
    }
    topicWords.set(id, [...words]);
  }
  return topicWords.get(id);
}
function preferredTerms() {
  return profile.last ? topicTerms(profile.last) : [];
}
function linkTermButtons(root) {
  for (const b of root.querySelectorAll('[data-term-id]')) {
    const i = termIndex.get(b.dataset.termId);
    if (i != null) b.dataset.key = wordKey(i);
    else b.replaceWith(b.textContent);
  }
}

function markTerms(root) {
  if (!enabled.vocabulary) return;
  linkTermButtons(root);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT),
    nodes = [];
  while (walker.nextNode())
    if (
      !walker.currentNode.parentElement.closest(
        'button,select,textarea,svg,math,summary,a,script,kbd,code,.goals h2,.entryExample b,.entryMeaning strong,.quoted small,.sourceList'
      )
    )
      nodes.push(walker.currentNode);
  for (const node of nodes) {
    const ref = node.parentElement.closest('[data-ref]')?.dataset.ref || topics[currentLesson]?.lessons[0];
    const frag = document.createDocumentFragment();
    let start = 0;
    for (const { m, t } of vocabularyIn(node.data, lessons[ref])) {
      const b = document.createElement('button');
      b.className = t.basic ? 'gloss basicTerm' : 'gloss';
      b.lang = 'en';
      b.dataset.key = wordKey(termIndex.get(t.id));
      b.setAttribute('aria-controls', 'termPop');
      b.setAttribute('aria-expanded', 'false');
      b.textContent = m[0];
      frag.append(node.data.slice(start, m.index));
      start = m.index + m[0].length;
      const end = node.data.slice(start).match(/^(?:[’']s)?[.,!?。，；：！？、]?/)[0];
      if (end) {
        const cluster = document.createElement('span');
        cluster.className = 'wordEnd';
        cluster.append(b, end);
        frag.append(cluster);
        start += end.length;
      } else frag.append(b);
    }
    if (start) {
      frag.append(node.data.slice(start));
      node.replaceWith(frag);
    }
  }
}
