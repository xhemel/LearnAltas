// Shared card and dictionary state. Keys are always the canonical term, never
// the order of a chapter, a search result or a randomized distractor.
const hasWord = (i, flag) => flags[flag].has(wordKey(i));
const flagInfo = {
  starred: ['star', 'Star', 'Unstar', 'Starred', 'Removed from starred'],

  queued: ['plus', 'Add to review', 'Remove from review', 'Added to review', 'Removed from review'],
};
function flagContent(i, flag, label) {
  const active = hasWord(i, flag),
    info = flagInfo[flag];
  return (
    ico(flag === 'queued' && active ? 'tick' : info[0]) + (label ? (active ? 'In review' : info[1]) : '')
  );
}
function flagBtn(i, flag, label = false) {
  const on = hasWord(i, flag),
    title = flagInfo[flag][on ? 2 : 1];
  return `<button class="toolBtn" data-flag="${flag}" data-term="${i}" data-label="${+label}" aria-label="${escapeCardText(wordName(i))} · ${title}" title="${title}" aria-pressed="${on}">${flagContent(i, flag, label)}</button>`;
}
let wordFilter = 'All',
  query = '',
  deck = null,
  missFilter = 'All',
  retry = null;
const hubIs = (name) => location.hash === '#' + name;
function syncFlags(i) {
  document.querySelectorAll(`[data-flag][data-term="${i}"]`).forEach((el) => {
    const flag = el.dataset.flag,
      on = hasWord(i, flag);
    el.title = flagInfo[flag][on ? 2 : 1];
    el.setAttribute('aria-label', wordName(i) + ' · ' + el.title);
    el.setAttribute('aria-pressed', on);
    el.innerHTML = flagContent(i, flag, el.dataset.label === '1');
  });
  if (hubIs('vocabulary') && !deck) {
    updateBand();
    if (!detail.open && wordFilter !== 'All') {
      if (!anchor) renderRows();
      else if (!hasWord(i, { Starred: 'starred', 'In review': 'queued', Learned: 'learned' }[wordFilter])) {
        hideTerm();
        renderRows();
      }
    }
  }
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-flag]');
  if (!el) return;
  const i = Number(el.dataset.term),
    flag = el.dataset.flag,
    key = wordKey(i),
    list = flags[flag];
  if (list.has(key)) list.delete(key);
  else list.add(key);
  if (!detail.open) notice(flagInfo[flag][list.has(key) ? 3 : 4]);
  saveStudy();
  syncFlags(i);
});
function tabs(labels, active) {
  return `<div class="studyTabs">${labels.map((x) => `<button data-filter="${x}" aria-pressed="${active === x}">${x}</button>`).join('')}</div>`;
}
function updateBand() {
  const n = flags.learned.size,
    exact = (100 * n) / lexicon.length;
  $('nLearned').textContent = n;
  $('nLearned').toggleAttribute('data-long', n > 999);
  $('wordPct').textContent = Number(exact.toFixed(1)) + '%';
  $('wordFill').style.width = exact + '%';
  const count = dueIds().length;
  $('reviewN').textContent = count ? ' (' + count + ')' : '';
}
const wordPageSize = 40;
let wordPage = 0,
  wordScope = '';
const foldWord = (s) =>
  s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[‐‑–—]/g, '-')
    .replace(/[’′]/g, "'")
    .replace(/β/g, 'beta');
const wordsIndex = terms.map((t) => ({
  forms: [t.name, ...t.aliases].map(foldWord),
  text: foldWord([t.zh, t.desc, t.usage.en, t.usage.translation, t.usage.zh].join(' ')),
}));
function wordsMatching(filter, search) {
  const exact = [],
    prefix = [],
    inName = [],
    context = [];
  for (const i of allIds) {
    if (filter && !hasWord(i, filter)) continue;
    const { forms, text } = wordsIndex[i];
    if (!search) exact.push(i);
    else if (forms.includes(search) || terms[i].zh === search) exact.push(i);
    else if (forms.some((v) => v.startsWith(search))) prefix.push(i);
    else if (forms.some((v) => v.includes(search))) inName.push(i);
    else if (text.includes(search)) context.push(i);
  }
  return [...exact, ...prefix, ...inName, ...context];
}
function showVocabulary() {
  if (deck) {
    showSession();
    return;
  }
  hubEl.innerHTML = `<h1>Vocabulary</h1>
  <div class="studyBand wordBand">
   <div><small>Terms learned</small><div class="digits"><span id="nLearned"></span><em>/ ${lexicon.length}</em></div>
    <button class="primary" data-study="learn">Learn ${ico('arrow')}</button></div>
   ${sprout}
   <div><small>Overall progress</small>
    <div class="wordProgress"><div class="bar" aria-hidden="true"><i id="wordFill"></i></div><span id="wordPct"></span></div>
    <button class="link" data-study="review"><span>Review<span id="reviewN"></span></span> ${ico('arrow')}</button></div>
  </div>
  <div class="studyTools">${tabs(['All', 'Starred', 'In review', 'Learned'], wordFilter)}
   <label class="searchWords">${ico('find')}<input type="search" id="wordSearch" placeholder="Search terms" aria-label="Search terms" autocomplete="off"></label>
  </div><div id="wordRows"></div>`;
  $('wordSearch').value = query;
  $('wordSearch').oninput = (e) => {
    query = e.target.value;
    hideTerm();
    renderRows();
  };
  updateBand();
  renderRows();
}
function renderRows() {
  const filter = { Starred: 'starred', 'In review': 'queued', Learned: 'learned' }[wordFilter];
  const search = foldWord(query.trim()),
    scope = wordFilter + '|' + search;
  if (wordScope !== scope) {
    wordScope = scope;
    wordPage = 0;
  }
  const ids = wordsMatching(filter, search);
  const empty = search
    ? 'No matching terms'
    : {
        Starred: 'Star a term to find it here.',
        'In review': 'Use + to add a term to review.',
        Learned: 'Pass Meaning, Term and Spelling to learn a term.',
      }[wordFilter];
  const maxPage = Math.max(0, Math.ceil(ids.length / wordPageSize) - 1);
  wordPage = Math.min(wordPage, maxPage);
  const begin = wordPage * wordPageSize,
    end = Math.min(begin + wordPageSize, ids.length);
  const pager = maxPage
    ? `<div class="wordsPager">
   <button class="link" data-word-page="-1" ${wordPage ? '' : 'disabled'}>${ico('arrow')} Previous</button>
   <span aria-live="polite">${begin + 1}–${end} of ${ids.length}</span>
   <button class="link" data-word-page="1" ${wordPage < maxPage ? '' : 'disabled'}>Next ${ico('arrow')}</button>
  </div>`
    : '';
  $('wordRows').innerHTML = ids.length
    ? ids
        .slice(begin, end)
        .map(
          (i, n) => `<div class="wordRow">
   <span class="idx">${String(begin + n + 1).padStart(2, '0')}</span>
   <button class="gloss" data-key="${escapeCardText(wordKey(i))}" aria-controls="termPop" aria-expanded="false">${escapeCardText(wordName(i))}</button>
   <button class="meaning" lang="zh-CN" data-detail="${i}" aria-label="More about ${escapeCardText(wordName(i))}">${escapeCardText(definition(i))}</button>
   <div class="wordTools">${wordStatus(i)}${flagBtn(i, 'queued')}${flagBtn(i, 'starred')}</div>
  </div>`
        )
        .join('') + pager
    : `<div class="nothing"><p>${empty}</p><button class="primary" data-study="all">Show all terms</button></div>`;
}
hubEl.addEventListener('click', (e) => {
  const button = e.target.closest('[data-word-page]');
  if (!button || button.disabled) return;
  wordPage += Number(button.dataset.wordPage);
  hideTerm();
  renderRows();
  hubEl.querySelector('.studyTools').scrollIntoView({ block: 'start' });
  $('wordRows').querySelector('button')?.focus({ preventScroll: true });
});
// New terms are due tomorrow. Correct recall advances an interval and a miss resets it.
const sessionSize = 5,
  intervals = reviewService.terms;
const schedule = {};
function restoreSchedule() {
  for (const key of Object.keys(schedule)) delete schedule[key];
  for (const id of allIds) {
    const k = wordKey(id),
      r = saved.schedule?.[k];
    if (r && Number.isSafeInteger(r.due) && Number.isInteger(r.step))
      schedule[k] = { due: r.due, step: Math.min(intervals.length - 1, r.step) };
  }
}
restoreSchedule();
function scheduleWord(i, correct) {
  const key = wordKey(i);
  schedule[key] = reviewService.advance(schedule[key], correct, intervals);
  return schedule[key].due - localDay();
}
function dueIds() {
  const day = localDay();
  return allIds
    .filter((i) => hasWord(i, 'queued') || (schedule[wordKey(i)]?.due ?? Infinity) <= day)
    .sort(
      (a, b) =>
        Number(hasWord(b, 'queued')) - Number(hasWord(a, 'queued')) ||
        (schedule[wordKey(a)]?.due ?? 0) - (schedule[wordKey(b)]?.due ?? 0)
    );
}
const formats = ['meaning', 'term', 'context'];
const formatLabel = { meaning: 'Meaning', term: 'Term', context: 'Spelling' };
const definition = (i) => lexicon[i][2];

// The compiler validates the prompt against all aliases. Some definitions
// intentionally mention an alias in an explanation, so test using the separate
// cue in that case. Highlight or blank every occurrence in the same source.
const wordClue = (i) => terms[i].clue || definition(i);
function wordExample(i, blank) {
  const { en, spans } = terms[i].usage;
  const chars = Array.from(en);
  let text = '',
    offset = 0;
  if (!spans.length && blank) return escapeCardText(wordClue(i));
  for (const [a, b] of spans) {
    text += escapeCardText(chars.slice(offset, a).join(''));
    text += blank
      ? '<span class="hintGap" role="img" aria-label="blank"></span>'
      : '<b>' + escapeCardText(chars.slice(a, b).join('')) + '</b>';
    offset = b;
  }
  return text + escapeCardText(chars.slice(offset).join(''));
}
const wordGroups = new Map();
for (const i of allIds) {
  const lesson = terms[i].lesson;
  for (const group of [lesson, 'chapter:' + (lessons[lesson]?.chapter || '')]) {
    if (!wordGroups.has(group)) wordGroups.set(group, []);
    wordGroups.get(group).push(i);
  }
}
const wordFormRegex = new Map();
function mentionsWord(i, text) {
  if (!wordFormRegex.has(i)) {
    const patterns = wordsIndex[i].forms.map((s) =>
      s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[\s-]+/g, '[\\s-]+')
    );
    wordFormRegex.set(i, new RegExp('(?:^|[^a-z0-9])(?:' + patterns.join('|') + ')(?![a-z0-9])'));
  }
  return wordFormRegex.get(i).test(foldWord(text));
}
function distinctClues(i, j) {
  return (
    i !== j &&
    (!terms[i].zh || terms[i].zh !== terms[j].zh) &&
    wordClue(i) !== wordClue(j) &&
    !mentionsWord(i, wordClue(j)) &&
    !mentionsWord(j, wordClue(i))
  );
}
// A tiny dictionary may not have any honest distractor. Unlock choice
// formats when appropriate distractors are added without losing spelling credit.
const availableTypes = allIds.map((i) => (allIds.some((j) => distinctClues(i, j)) ? formats : ['context']));
function wordChoices(i) {
  const choices = [i],
    lesson = terms[i].lesson;
  for (const group of [
    wordGroups.get(lesson),
    wordGroups.get('chapter:' + (lessons[lesson]?.chapter || '')),
    allIds,
  ]) {
    for (const j of shuffleIds(group)) {
      if (
        choices.some(
          (k) => k === j || (terms[k].zh && terms[k].zh === terms[j].zh) || wordClue(k) === wordClue(j)
        )
      )
        continue;
      if (!distinctClues(i, j)) continue;
      choices.push(j);
      if (choices.length === 4) return shuffleIds(choices);
    }
  }
  return shuffleIds(choices);
}

// Accept ordinary keyboard characters for scientific typography while
// keeping meaningful digits, charge and percent signs in the spelling.
const lettersOnly = (value) =>
  value
    .normalize('NFKD')
    .replace(/β/gi, 'beta')
    .replace(/[^a-zA-Z0-9+%]/g, '');
const partsFor = (i) =>
  wordName(i)
    .split(/[\s‐‑–—-]+/)
    .map(lettersOnly)
    .filter(Boolean);
const spellingFor = (i) => partsFor(i).join('');
function acceptsTerm(i, s) {
  return lettersOnly(s).toLowerCase() === spellingFor(i).toLowerCase();
}
function spacedText(i, input) {
  let n = 0;
  const groups = partsFor(i).map((part) => {
    const chunk = input.slice(n, n + part.length);
    n += part.length;
    return chunk;
  });
  // Do not silently truncate a typo or the tail of a long paste.
  return groups.filter(Boolean).join(' ') + input.slice(n);
}

function letterGrid(i) {
  const parts = partsFor(i);
  const count = spellingFor(i).length;
  const boxes = parts
    .map(
      (part) =>
        `<span class="letterGroup">${Array.from(part, () => '<span class="letterCell"></span>').join('')}</span>`
    )
    .join('');
  const counts = parts.map((p) => p.length).join(', ');
  const multiline = count > 20;
  return `<div class="spellBox" lang="en">
  <${multiline ? 'textarea rows="1"' : 'input type="text"'} id="typedTerm" maxlength="120" aria-label="English term, ${counts} characters" aria-describedby="spellDefinition" autocomplete="off" autocorrect="off" spellcheck="false" autocapitalize="none" inputmode="text" enterkeyhint="done">${multiline ? '</textarea>' : ''}
  <div class="letterLine" aria-hidden="true" style="--letters:${count};--spaces:${parts.length - 1}">${boxes}</div>
 </div>`;
}
function spellingView(i, q) {
  const translation = terms[i].usage.translation;
  const gloss =
    zh && translation && !mentionsWord(i, translation)
      ? `<span class="hintTranslation" lang="zh-CN">${escapeCardText(translation)}</span>`
      : '';
  const hint = wordExample(i, true) + gloss;
  return `<form id="writeWord">
  <div class="spellMain">
   ${letterGrid(i)}
   <label id="spellDefinition" lang="zh-CN" for="typedTerm">${escapeCardText(wordClue(i))}</label>
   <p id="spellHint" lang="en" ${q.hint ? '' : 'hidden'}>${hint}<small>Use the dictionary form. Keep digits and + or % signs.</small></p>
   <small id="spellOverflow" role="status" hidden>Too many characters</small>
  </div>
 </form>`;
}
function toggleSpellingHint() {
  if (!deck || deck.answer || deck.question?.mode !== 'context') return;
  const hint = $('spellHint'),
    field = $('typedTerm');
  deck.question.hint = !deck.question.hint;
  hint.hidden = !deck.question.hint;
  $('hintSpelling').setAttribute('aria-expanded', String(!hint.hidden));
  field.setAttribute('aria-describedby', hint.hidden ? 'spellDefinition' : 'spellDefinition spellHint');
  field.focus({ preventScroll: true });
}
function syncStudyHeight() {
  // iPad's software keyboard changes the visual viewport without changing 100vh.
  const viewport = window.visualViewport;
  if (!hubEl.hidden && hubEl.querySelector('.roundHead')) {
    const height =
      viewport && Math.abs(viewport.scale - 1) < 0.03 ? Math.round(viewport.height) : window.innerHeight;
    hubEl.style.setProperty('--study-height', height + 'px');
    hubEl.classList.toggle('shortStudy', height < 500);
    if ($('typedTerm')) $('typedTerm').fitSpelling?.();
  }
}
window.addEventListener('resize', syncStudyHeight);
window.visualViewport?.addEventListener('resize', syncStudyHeight);
function bindSpelling(field) {
  const form = $('writeWord'),
    box = field.parentElement,
    i = deck.queue[0];
  const cells = Array.from(box.querySelectorAll('.letterCell'));
  const question = deck.question,
    submit = $('checkSpelling'),
    overflow = $('spellOverflow');
  const countAt = (n) => lettersOnly(field.value.slice(0, n)).length;
  const position = (str, n) => (n === 0 ? 0 : spacedText(i, lettersOnly(str).slice(0, n)).length);
  const ctx = document.createElement('canvas').getContext('2d');
  if (field.tagName === 'TEXTAREA') {
    field.onkeydown = (e) => {
      if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      if (!e.repeat) form.requestSubmit();
    };
  }
  // Measure the headword offscreen so the type size stays stable while typing.
  field.fitSpelling = () => {
    const style = getComputedStyle(field),
      width = field.clientWidth - 16;
    if (width <= 0) return;
    const target = Math.min(68, Math.max(43, Math.round(window.innerWidth * 0.052)));
    ctx.font = `${style.fontWeight} 100px ${style.fontFamily}`;
    const maxWidth = Math.max(ctx.measureText(wordName(i)).width, ctx.measureText(field.value).width, 1);
    field.style.fontSize = Math.max(16, Math.min(target, Math.floor((100 * width) / maxWidth))) + 'px';
    if (field.tagName === 'TEXTAREA') {
      field.style.height = 'auto';
      field.style.height = Math.max(64, field.scrollHeight) + 'px';
    }
  };
  function draw() {
    const a = countAt(field.selectionStart),
      b = countAt(field.selectionEnd);
    const filled = lettersOnly(field.value).length;
    cells.forEach((cell, n) => {
      cell.classList.toggle('filled', n < filled);
      cell.classList.toggle('marked', a !== b && n >= a && n < b);
      cell.classList.toggle('editing', a === b && n === a);
    });
    submit.disabled = filled !== cells.length;
    overflow.hidden = filled <= cells.length;
    box.classList.toggle('empty', !filled);
    box.classList.toggle('complete', !submit.disabled);
  }
  function sync() {
    const raw = field.value,
      a = countAt(field.selectionStart),
      b = countAt(field.selectionEnd);
    const formatted = spacedText(i, lettersOnly(raw));
    if (formatted !== raw) {
      field.value = formatted;
      field.setSelectionRange(position(formatted, a), position(formatted, b));
    }
    question.draft = formatted;
    field.fitSpelling();
    draw();
  }
  field.value = question.draft || '';
  if (question.hint) field.setAttribute('aria-describedby', 'spellDefinition spellHint');
  field.oninput = (e) => {
    if (!e.isComposing) sync();
  };
  field.oncompositionend = sync;
  field.onkeyup = field.onselect = field.onfocus = field.onselectionchange = draw;
  field.onbeforeinput = (e) => {
    if (e.isComposing || field.selectionStart !== field.selectionEnd) return;
    const n = field.selectionStart;
    if (e.inputType === 'deleteContentBackward' && field.value[n - 1] === ' ') {
      field.setSelectionRange(n - 2, n);
    } else if (e.inputType === 'deleteContentForward' && field.value[n] === ' ') {
      field.setSelectionRange(n, n + 2);
    }
  };
  box.querySelector('.letterLine').onpointerdown = (e) => {
    e.preventDefault();
    const index = cells.indexOf(e.target.closest('.letterCell'));
    field.focus({ preventScroll: true });
    let pos = index < 0 ? field.value.length : position(field.value, index);
    if (field.value[pos] === ' ') pos++;
    field.setSelectionRange(pos, Math.min(pos + 1, field.value.length));
    draw();
  };
  $('hintSpelling').onclick = toggleSpellingHint;
  form.onsubmit = (e) => {
    e.preventDefault();
    sync();
    if (!submit.disabled) submitContext();
  };
  sync();
}

const uniqueFormats = (a) => formats.filter((f) => Array.isArray(a) && a.includes(f));
const progress = {};
function restorePlan(plan, passed, late, misses) {
  const done = uniqueFormats(passed).filter((f) => plan.includes(f));
  const deferred = Array.isArray(late)
    ? [...new Set(late)].filter((f) => plan.includes(f) && !done.includes(f))
    : [];
  return {
    plan: [...plan],
    passed: done,
    late: deferred,
    misses: Number.isSafeInteger(misses) && misses > 0 ? misses : 0,
  };
}
function remaining(p) {
  return p.plan.filter((f) => !p.passed.includes(f)).sort((a, b) => p.late.indexOf(a) - p.late.indexOf(b));
}
function restoreMastery() {
  for (const i of allIds) {
    const key = wordKey(i),
      r = saved.progress?.[key] || {},
      mastered = hasWord(i, 'learned');
    const credited = mastered ? uniqueFormats(r.plan || formats) : uniqueFormats(r.passed);
    const expected = formats.filter((f) => availableTypes[i].includes(f) || credited.includes(f));
    const p = (progress[key] = restorePlan(expected, credited, r.late, r.misses));
    if (!remaining(p).length) flags.learned.add(key);
    else flags.learned.delete(key);
    const old = r.review;
    if (old) {
      const plan = uniqueFormats(old.plan).filter(
        (f) =>
          availableTypes[i].includes(f) &&
          (hasWord(i, 'learned') || !p.passed.includes(f) || old.passed?.includes?.(f))
      );
      const round = restorePlan(plan, old.passed, old.late, old.misses);
      if (remaining(round).length) p.review = round;
    }
  }
}
restoreMastery();
const statsOf = (i) => progress[wordKey(i)];
const activePlan = (i) => (deck.review ? statsOf(i).review : statsOf(i));
function typeSteps(p, active = '') {
  return `<div class="typeSteps">${p.plan
    .map((f) => {
      const done = p.passed.includes(f),
        current = f === active;
      return `<span class="${done ? 'passed' : current ? 'current' : ''}" ${current ? 'aria-current="step"' : ''} aria-label="${formatLabel[f]}${done ? ', passed' : current ? ', current' : ', pending'}">${done ? ico('tick') : '<i></i>'}${formatLabel[f]}</span>`;
    })
    .join('')}</div>`;
}
function wordStatus(i, full = false) {
  const p = statsOf(i),
    mastered = hasWord(i, 'learned');
  const text = mastered
    ? 'Learned'
    : `Passed ${p.passed.length} of ${p.plan.length} types · Remaining: ${remaining(p)
        .map((f) => formatLabel[f])
        .join(', ')}`;
  if (full) return mastered ? `<span class="learnedBadge">${ico('known')} Learned</span>` : typeSteps(p);
  return `<span class="wordStatus ${mastered ? 'mastered' : ''}" title="${text}" aria-label="${text}">${mastered ? ico('known') : p.passed.length + '/' + p.plan.length}</span>`;
}
function nextQuestion(i) {
  const mode = remaining(activePlan(i))[0];
  if (mode === 'context') return { mode, choices: [] };
  return { mode, choices: wordChoices(i) };
}
function startDeck(mode, launchTerm = null, lesson = null) {
  const review = mode === 'review';
  const source = lesson ? [...topicTerms(lesson)] : [...new Set([...preferredTerms(), ...allIds])];
  let ids;
  if (review) {
    ids = dueIds();
    if (!ids.length) {
      ids = source.filter(
        (i) => hasWord(i, 'learned') || statsOf(i).review || statsOf(i).passed.length || statsOf(i).misses
      );
      if (!ids.length) ids = source;
      ids.sort((a, b) => (schedule[wordKey(a)]?.due ?? 0) - (schedule[wordKey(b)]?.due ?? 0));
    }
    if (launchTerm != null && terms[launchTerm]) {
      ids = ids.filter((i) => i !== launchTerm);
      ids.splice(Math.min(ids.length, sessionSize - 1), 0, launchTerm);
    }
  } else {
    ids = source.filter((i) => !hasWord(i, 'learned'));
    const started = (i) => (statsOf(i).passed.length || statsOf(i).misses || statsOf(i).review ? 1 : 0);
    ids.sort(
      (a, b) => started(b) - started(a) || Number(hasWord(b, 'starred')) - Number(hasWord(a, 'starred'))
    );
  }
  ids = ids.slice(0, sessionSize);
  deck = {
    ids,
    lesson,
    queue: [...ids],
    review,
    results: [],
    misses: new Map(),
    question: null,
    answer: null,
  };
  refreshRound();
}
function rateTerm(rating) {
  if (
    !deck?.review ||
    deck.answer ||
    deck.question ||
    !deck.queue.length ||
    !['known', 'unsure', 'forgot'].includes(rating)
  )
    return;
  const i = deck.queue[0],
    key = wordKey(i),
    p = statsOf(i);
  if (p.review) return;
  if (rating === 'known') {
    const days = scheduleWord(i, hasWord(i, 'learned'));
    flags.queued.delete(key);
    deck.results.push({ i, label: 'Known', misses: 0, days });
    deck.queue.shift();
  } else {
    // Review has its own checklist. Never use a self-rating as a learning credit.
    const open = hasWord(i, 'learned') ? availableTypes[i] : remaining(p);
    const subset = rating === 'unsure' ? open.slice(0, 2) : open;
    p.review = restorePlan(subset, [], [], 0);
    flags.queued.add(key);
  }
  recordVocab(i, rating === 'known', rating);
  saveStudy();
  refreshRound();
}
function recordType(plan, mode, correct) {
  if (!plan || !plan.plan.includes(mode) || plan.passed.includes(mode)) return;
  if (correct) plan.passed.push(mode);
  else plan.misses++;
  plan.late = plan.late.filter((f) => f !== mode);
  if (!correct) plan.late.push(mode);
}
function pickTerm(id) {
  if (!deck?.question?.choices.includes(id)) return;
  assess(id === deck.queue[0], { pick: id });
}
function submitContext() {
  if (!deck || deck.answer || deck.question?.mode !== 'context') return;
  const field = $('typedTerm'),
    i = deck.queue[0];
  const typed = lettersOnly(field.value);
  if (typed.length !== spellingFor(i).length) {
    field.focus();
    return;
  }
  assess(acceptsTerm(i, typed), { typed: spacedText(i, typed) });
}
function assess(correct, choice) {
  if (!deck || deck.answer || !deck.question) return;
  const i = deck.queue[0],
    key = wordKey(i),
    p = statsOf(i),
    review = deck.review,
    plan = activePlan(i);
  const mode = deck.question.mode;
  if (!plan || remaining(plan)[0] !== mode) return;
  if (!correct) deck.misses.set(i, (deck.misses.get(i) || 0) + 1);
  if (review) recordType(plan, mode, correct);
  if (!hasWord(i, 'learned')) {
    recordType(p, mode, correct);
    if (!remaining(p).length) flags.learned.add(key);
  }
  // Switching back to Learn shares all prior successes for unfinished words.
  if (!review && p.review) {
    recordType(p.review, mode, correct);
    if (!remaining(p.review).length) {
      delete p.review;
      flags.queued.delete(key);
    }
  }
  const complete = !remaining(plan).length;
  if (complete) {
    const days = scheduleWord(i, false),
      misses = deck.misses.get(i) || 0;
    const label = misses ? `${misses} ${misses === 1 ? 'miss' : 'misses'}` : 'Correct';
    deck.results.push({ i, label, misses, days });
    if (review) {
      delete p.review;
      flags.queued.delete(key);
    }
    if (hasWord(i, 'learned')) p.misses = 0;
  }
  deck.answer = { correct, ...choice, complete };
  recordVocab(i, correct, mode);
  saveStudy();
  refreshRound();
}
function advanceTerm() {
  if (!deck?.answer) return;
  const i = deck.queue.shift();
  if (!deck.answer.complete) {
    const n = deck.queue.length;
    deck.queue.splice(n > 2 ? n - Math.floor(Math.random() * 2) : n, 0, i);
  }
  deck.question = null;
  deck.answer = null;
  refreshRound();
}
function questionView(i) {
  const q = (deck.question ??= nextQuestion(i));
  if (q.mode === 'context') return spellingView(i, q);
  const meaning = q.mode === 'meaning';
  return `<div class="promptArea"><h2 class="${meaning ? 'wordQuestion' : 'textQuestion'}" lang="${meaning ? 'en' : 'zh-CN'}">${escapeCardText(meaning ? wordName(i) : wordClue(i))}</h2></div>
 <div class="choiceList ${meaning ? 'meanings' : 'terms'}">${q.choices
   .map(
     (id, n) => `
  <button class="studyChoice" data-pick="${id}" aria-keyshortcuts="${n + 1}">
   <span lang="${meaning ? 'zh-CN' : 'en'}">${escapeCardText(meaning ? wordClue(id) : wordName(id))}</span>
   <kbd>${n + 1}</kbd>
  </button>`
   )
   .join('')}</div>`;
}
function recallView(i) {
  return `<div class="promptArea"><h2 class="wordQuestion" lang="en">${escapeCardText(wordName(i))}</h2></div>`;
}

function footerView(recall, answer, finish) {
  if (recall)
    return `<div class="sessionFoot ratings">
  <button data-rate="known" aria-keyshortcuts="q">Know it <kbd>Q</kbd></button>
  <button data-rate="unsure" aria-keyshortcuts="w">Unsure <kbd>W</kbd></button>
  <button data-rate="forgot" aria-keyshortcuts="e">Forgot <kbd>E</kbd></button>
 </div>`;
  const action = answer ? 'next' : 'reveal',
    label = answer ? (finish ? 'Finish' : 'Next') : 'Show answer';

  if (!answer && deck.question.mode === 'context')
    return `<div class="sessionFoot spellFoot">
  <button data-study="reveal" aria-label="Show answer" aria-keyshortcuts="?" title="Show answer (?)">
   ${ico('revealEye')}<span>Show answer</span><kbd>?</kbd>
  </button>
  <button id="hintSpelling" aria-label="Hint" aria-expanded="${!!deck.question.hint}" aria-controls="spellHint" aria-keyshortcuts="Alt+t" title="Toggle example (Alt + T)">
   ${ico('hintLamp')}<span>Hint</span><kbd>Alt T</kbd>
  </button>
  <button id="checkSpelling" aria-label="Check" form="writeWord" type="submit" aria-keyshortcuts="Enter" title="Check (Enter)" disabled>
   ${ico('tick')}<span>Check</span><kbd>Enter</kbd>
  </button>
 </div>`;

  return `<div class="sessionFoot"><button data-study="${action}" aria-keyshortcuts="Space">${label} <kbd>Space</kbd></button></div>`;
}
function finishView() {
  const button = `<button class="primary" data-study="exit">Continue <kbd>Space</kbd></button>`;
  if (!deck.results.length)
    return `<div class="nothing"><h2>${deck.lesson ? 'All terms in this lesson learned' : 'All terms learned'}</h2>${button}</div>`;
  const rows = deck.ids
    .map((i) => {
      const { label, misses } = deck.results.find((r) => r.i === i);
      const days = schedule[wordKey(i)].due - localDay();
      const when = days < 1 || hasWord(i, 'queued') ? 'Now' : `In ${days} ${days === 1 ? 'day' : 'days'}`;
      return `<tr><td>${escapeCardText(wordName(i))}</td>
   <td><span class="res ${misses ? 'resultWrong' : 'resultRight'}">${ico(misses ? 'close' : 'tick')}${label}</span></td>
   <td>${when}</td></tr>`;
    })
    .join('');
  return `<div class="sessionDone"><h1>Session complete</h1>
  <table><thead><tr><th>Term</th><th>Result</th><th>Next review</th></tr></thead><tbody>${rows}</tbody></table>
  ${button}</div>`;
}
function showSession() {
  const { ids, queue, review, answer, results } = deck,
    i = queue[0];
  if (i == null) {
    hubEl.innerHTML = finishView();
    return;
  }
  const recall = review && !activePlan(i) && !answer;
  const content = answer
    ? entryMarkup(i, review ? 'review' : 'learn', answer)
    : recall
      ? recallView(i)
      : questionView(i);
  const canStar = answer || recall || deck.question?.mode === 'meaning';
  const controls = canStar ? `<div class="starControl">${flagBtn(i, 'starred')}<kbd>C</kbd></div>` : '';
  const head = `<div class="roundHead">
  <div class="backCount"><button data-study="exit" aria-label="Back to Vocabulary" title="Back to Vocabulary (Esc)" aria-keyshortcuts="Escape">${ico('chevron')}</button>
   <span>${review ? 'Review' : 'Learn'}</span><span class="roundCount" aria-label="Terms completed">${results.length} / ${ids.length}</span></div>
  <div class="roundTools">${controls}${$('language').parentElement.outerHTML.replace('id="language"', 'id="roundLanguage"')}</div>
 </div>`;
  hubEl.innerHTML = `${head}<div class="sessionInner ${recall ? 'recall' : answer ? 'graded' : 'testing'}">${content}</div>${footerView(recall, answer, results.length === ids.length)}`;
  const select = $('roundLanguage');
  select.value = $('language').value;
  select.onchange = () => {
    $('language').value = select.value;
    $('language').onchange();
    focusStudy();
  };
  const field = $('typedTerm');
  if (field) bindSpelling(field);
  syncStudyHeight();
}
function focusStudy() {
  linkTermButtons(hubEl);
  const current = hubEl.querySelector('.sessionInner,.sessionDone,.nothing');
  if (!current) return;
  current.tabIndex = -1;
  const entry = $('typedTerm');
  if (entry && matchMedia('(pointer:fine)').matches) entry.focus({ preventScroll: true });
  else current.focus({ preventScroll: true });
}
function refreshRound() {
  hideTerm();
  showSession();
  window.scrollTo({ top: 0, behavior: 'instant' });
  focusStudy();
}
function studyAction(action) {
  if (action === 'learn' || action === 'review') {
    startDeck(action);
    return;
  }
  if (action === 'exit' || action === 'all') {
    hubEl.classList.remove('shortStudy');
    hubEl.style.removeProperty('--study-height');
    if (action === 'all') {
      query = '';
      wordFilter = 'All';
    }
    deck = null;
    showVocabulary();
    window.scrollTo({ top: 0, behavior: 'instant' });
    return;
  }
  if (action === 'next') advanceTerm();
  if (action === 'reveal') assess(false, { skipped: true });
}
// Keep the shortcuts local to the visible round. Native editing and Tab navigation
// stay available. A held key cannot submit a second step or skip the explanation.
document.addEventListener('keydown', (e) => {
  if (
    !deck ||
    !hubIs('vocabulary') ||
    hubEl.hidden ||
    document.querySelector('dialog[open]') ||
    anchor ||
    e.defaultPrevented ||
    e.isComposing ||
    e.keyCode === 229 ||
    e.metaKey ||
    e.ctrlKey ||
    e.target.closest('select,textarea:not(#typedTerm),[contenteditable=true]')
  )
    return;
  const k = e.key.toLowerCase(),
    button = e.target.closest('button,summary,a');
  const typed = $('typedTerm');
  if (e.altKey) {
    if (typed && e.code === 'KeyT') {
      e.preventDefault();
      if (!e.repeat) toggleSpellingHint();
    }
    return;
  }
  if (typed && k === '?') {
    e.preventDefault();
    if (!e.repeat) studyAction('reveal');
    return;
  }
  if (e.target === typed && k !== 'escape') {
    if (k === 'enter' && e.repeat) e.preventDefault();
    return;
  }
  if (e.repeat) {
    if (k === ' ' || k === 'enter') e.preventDefault();
    return;
  }
  if (k === 'escape') {
    e.preventDefault();
    studyAction('exit');
    return;
  }
  if (button && (k === 'enter' || k === ' ') && button.matches(':focus-visible')) return;
  let action;
  if (!deck.queue.length) {
    if (k === ' ' || k === 'enter') action = () => studyAction('exit');
  } else if (k === 'c' && hubEl.querySelector('.starControl')) {
    action = () => hubEl.querySelector('.starControl button').click();
  } else if (deck.answer) {
    if (k === ' ' || k === 'enter') action = advanceTerm;
  } else if (!deck.question) {
    const value = { q: 'known', w: 'unsure', e: 'forgot' }[k];
    if (value) action = () => rateTerm(value);
  } else if (typed) {
    if (k === 'enter') action = submitContext;
    else if (e.key.length === 1 && !button) {
      typed.focus();
      if (k !== ' ') {
        typed.value += e.key;
        typed.dispatchEvent(new Event('input', { bubbles: true }));
      }
      e.preventDefault();
      return;
    }
  } else if (/^[1-4]$/.test(k)) {
    action = () => pickTerm(deck.question.choices[+k - 1]);
  } else if (k === ' ') action = () => studyAction('reveal');
  if (action) {
    e.preventDefault();
    action();
  }
});

function entryMarkup(i, mode, result) {
  const example = terms[i].usage.zh,
    drawer = mode === 'drawer';
  const sources = locationsFor(i);
  if (drawer) places = sources;
  else deck.sources = sources;
  const status = drawer
    ? `<span class="eyebrow">Vocabulary</span>`
    : result.skipped
      ? '<span class="verdict shown">Answer revealed</span>'
      : `<span class="verdict ${result.correct ? '' : 'missed'}">${ico(result.correct ? 'known' : 'close')}${result.correct ? 'Correct' : 'Incorrect'}</span>`;
  let feedback = '';
  if (result && !result.correct && !result.skipped) {
    const meaning = deck.question.mode === 'meaning';
    const response =
      result.typed != null
        ? escapeCardText(result.typed)
        : escapeCardText(meaning ? wordClue(result.pick) : wordName(result.pick));
    feedback = `<div class="chosen">Your answer · <span lang="${meaning ? 'zh-CN' : 'en'}">${response}</span></div>`;
  }
  const heading = `<h2 class="entryTitle" ${drawer ? 'id="detailTitle"' : ''}>${escapeCardText(wordName(i))}</h2>`;
  const actions = drawer
    ? `<div class="row">${flagBtn(i, 'starred')}<button class="toolBtn" data-close aria-label="Close details">${ico('close')}</button></div>`
    : `<div class="row entryActions">${flagBtn(i, 'queued', true)}</div>`;
  const usage = terms[i].usage;
  const exampleText = `<p lang="en">${wordExample(i, false)}</p>`;
  const guide = usage.translation
    ? `<p lang="zh-CN">${escapeCardText(usage.translation)}</p><details class="readingNote"><summary>Reading note</summary><p lang="zh-CN">${escapeCardText(example)}</p></details>`
    : `<p lang="zh-CN">${escapeCardText(example)}</p>`;
  const source = usage.ref
    ? sourceButton(usage.ref)
    : '<small lang="en" class="wordSource">Practice example</small>';
  const sourceLinks = sources
    .map(
      (place, n) =>
        `<button class="place" data-location="${n}"><span>${escapeCardText(place.label)}<small lang="${lessonLang()}">${escapeCardText(place.snippet)}</small></span>${ico('arrow')}</button>`
    )
    .join('');
  const firstHeading = drawer ? '<h3>Where it appears</h3>' : '<summary>Where it appears</summary>';
  return `<article class="entry">
  ${drawer ? '' : heading}
  <div class="between">${status}${actions}</div>
  ${drawer ? heading + `<div class="row entryActions">${flagBtn(i, 'queued', true)}${wordStatus(i, true)}</div>` : ''}
  ${feedback}
  <section class="entryMeaning" lang="zh-CN"><p><strong>${escapeCardText(terms[i].zh || wordName(i))}</strong> · ${escapeCardText(definition(i))}</p></section>
  <div class="entryExample">${figureFor(i)}<div>${exampleText}${guide}${source}</div></div>
  ${termReading(i, drawer)}
  ${sources.length ? (drawer ? `<section>${firstHeading}${sourceLinks}</section>` : `<details class="courseRefs">${firstHeading}${sourceLinks}</details>`) : ''}
 </article>`;
}

function termReading(i, drawer) {
  const term = terms[i],
    html = localized(term.explanation);
  const links = term.related
    .filter((id) => termById.has(id))
    .map(
      (id) =>
        `<button class="gloss" data-key="${esc(wordKey(termIndex.get(id)))}" aria-controls="termPop" aria-expanded="false">${esc(termById.get(id).name)}</button>`
    );
  const extra = term.examples
    .slice(1)
    .map(
      (x) =>
        `<p lang="en">${esc(x.en)}</p>${[x.translation, x.zh]
          .filter(Boolean)
          .map((v) => `<p lang="zh-CN">${esc(v)}</p>`)
          .join('')}${sourceButton(x.ref)}`
    )
    .join('');
  const refs = (term.sources || []).map(sourceButton).join(' ');
  const mentions = (term.mentions || []).map(sourceButton).filter(Boolean).join(' ');
  const pages = mentions ? `<p lang="en" class="wordSource">Term on page ${mentions}</p>` : '';
  let context = '';
  if (term.excerpt && enabled.lessons) {
    const book = lessons[term.excerpt.lesson],
      section = localized(book.document).find((n) => n.id === term.excerpt.section);
    scratch.innerHTML = section.html;
    const paragraphs = [...scratch.content.querySelectorAll('p')].map((p) => p.outerHTML).join('');
    context = `<p class="wordSource" lang="en">In context ${topicLink(book.id)}</p>${paragraphs}`;
  }
  if (term.contextFigure && enabled.lessons) {
    const book = lessons[term.contextFigure.lesson],
      figure = localized(book.document).find((n) => n.id === term.contextFigure.figure);
    if (term.excerpt?.lesson !== book.id)
      context += `<p class="wordSource" lang="en">In context ${topicLink(book.id)}</p>`;
    context += `<figure class="still notesFigure">${figure.image}<figcaption>${figure.caption || figure.html || ''}${sourceButton(book.refs[figure.ref])}</figcaption></figure>`;
  }
  const body = `<div class="prose termReading" lang="${lessonLang()}">${html}${extra}${context}${links.length ? `<p class="keyList">${links.join(' ')}</p>` : ''}${refs}${pages}</div>`;
  return drawer ? body : `<details class="readingNote"><summary>Learn more</summary>${body}</details>`;
}
