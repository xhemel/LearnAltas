// One objective grader is shared by practice, cards, retrieval, exams and the notebook.
function question(id) {
  const item = bank.get(id);
  if (!item) throw Error('Unknown question ' + id);
  const text = zh && item.zh ? item.zh : item;
  return { ...item, ...text, why: text.why || item.explain };
}
function lessonForAttempt(key) {
  return bank.get(key)?.lesson || '';
}
function testItems(topic) {
  if (!topic) return activeQuestions;
  if (topic === 'due') return dueQuestions();
  if (topic.startsWith('one/')) return bank.has(topic.slice(4)) ? [topic.slice(4)] : [];
  if (topic.startsWith('concept/'))
    return activeQuestions.filter((k) => bank.get(k).concepts.includes(topic.slice(8)));
  const entry = topic.startsWith('ap/') ? examEntries.get(topic.slice(3)) : null;
  return activeQuestions.filter((key) => {
    const q = bank.get(key);
    return entry
      ? entry.questions?.includes(key) ||
          q.concepts.includes(entry.id) ||
          q.lessons?.some((l) => entry.main?.includes(l))
      : q.lessons?.includes(topic);
  });
}
function correctAnswer(q, selection) {
  if (q.type === 'mcq') return Number.isSafeInteger(selection) && selection === q.answer;
  if (q.type === 'short') {
    if (typeof selection !== 'string' || !selection.trim() || selection.length > 160) return false;
    const norm = (s) => (q.caseSensitive ? s : s.toLowerCase()).normalize('NFC').trim();
    if (q.tolerance != null) {
      const value = selection.trim();
      return (
        /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(value) &&
        Number.isFinite(Number(value)) &&
        q.answer.some((x) => Math.abs(Number(value) - Number(x)) <= q.tolerance)
      );
    }
    return q.answer.some((x) => norm(x) === norm(selection));
  }
  return (
    Array.isArray(selection) &&
    selection.length === q.answer.length &&
    selection.every((v, i) => v === q.answer[i])
  );
}
function validSelection(q, value) {
  if (q.type === 'mcq') return Number.isInteger(value) && value >= 0 && value < q.options.length;
  if (q.type === 'short') return typeof value === 'string' && value.trim().length > 0 && value.length <= 160;
  return (
    Array.isArray(value) &&
    value.length === q.answer.length &&
    new Set(value).size === q.answer.length &&
    value.every((i) => Number.isInteger(i) && i >= 0 && i < q.answer.length)
  );
}
function scoreQuestion(key, selection) {
  const q = question(key);
  if (!validSelection(q, selection)) throw Error('Invalid response');
  const correct = correctAnswer(q, selection);
  recordAnswer(key, selection, correct);
  return { pick: selection, correct, graded: true };
}
function tableFor(q) {
  const image = q.image
    ? `<figure class="questionImage"><img alt="${esc(q.alt)}" src="${esc(q.image)}">${q.caption ? `<figcaption>${esc(q.caption)}</figcaption>` : ''}</figure>`
    : '';
  if (!q.table) return image;
  return (
    image +
    '<div class="qtable" role="region" aria-label="Question data" tabindex="0"><table>' +
    q.table
      .map(
        (row, i) =>
          '<tr>' +
          row
            .map((v, j) => {
              const tag = !i || !j ? 'th' : 'td';
              return '<' + tag + '>' + esc(v) + '</' + tag + '>';
            })
            .join('') +
          '</tr>'
      )
      .join('') +
    '</table></div>'
  );
}
function examGuide(key) {
  const rows = bank.get(key)?.guide;
  if (!rows?.length) return '';
  return (
    '<details class="examGuide"><summary>Read the question in English</summary>' +
    rows
      .map(([en, cn]) => '<p><b>' + esc(en) + '</b> <span lang="zh-CN">' + esc(cn) + '</span></p>')
      .join('') +
    '</details>'
  );
}
function responseMarkup(q, s, mode) {
  if (q.type === 'short') {
    return `<form class="shortAnswer"><label>Answer <input type="text" maxlength="160" autocomplete="off" autocapitalize="off" required value="${esc(s.pick ?? '')}" ${s.graded ? 'disabled' : ''}> ${esc(q.unit || '')}</label>
  ${s.graded ? `<strong>Accepted answer · ${esc(q.answer[0])} ${esc(q.unit || '')}</strong>` : '<button class="primary">Check answer</button>'}</form>`;
  }
  if (q.type !== 'mcq') return challengeMarkup(q, s);
  return `<div class="${mode === 'retry' ? 'tryOptions' : 'cardOptions'} ${q.options.some((v) => v.length > 25) ? 'long' : ''}" role="group" aria-label="Answer choices">${q.options.map((x, j) => `<button class="option ${s.graded ? (j === q.answer ? 'good' : j === s.pick ? 'bad' : '') : ''}" data-choice="${j}" data-answer="${j}" ${s.graded ? 'disabled' : ''}><b>${String.fromCharCode(65 + j)}</b><span>${esc(x)}</span></button>`).join('')}</div>`;
}
function bindResponse(root, key, s, finish, track = () => {}) {
  const q = question(key);
  if (s.graded) {
    showChoiceMarks(root);
    return;
  }
  function grade(value) {
    if (s.graded || !validSelection(q, value)) return;
    Object.assign(s, scoreQuestion(key, value));
    finish(true);
  }
  if (q.type === 'short') {
    const form = root.querySelector('.shortAnswer'),
      field = form.querySelector('input');
    form.onsubmit = (e) => {
      e.preventDefault();
      grade(field.value.trim());
    };
    field.oninput = () => {
      s.pick = field.value;
      track();
    };
  } else if (q.type !== 'mcq') bindChallenge(root, q, s, grade, track);
  else
    for (const btn of root.querySelectorAll('[data-choice]'))
      btn.onclick = () => grade(Number(btn.dataset.choice));
}
function feedbackFor(key, s) {
  if (!s.graded) return '';
  const q = question(key),
    status = s.viewing ? '<div class="cardResult missed">Previous attempt</div>' : resultText(s.correct);
  return status + `<p class="reason">${esc(q.why)}</p>` + examGuide(key);
}
function questionIntro(q) {
  return `${q.source && q.origin !== 'legacy' && q.group !== 'foundation' ? `<small class="questionSource">${esc(q.source)}</small>` : ''}
 ${q.stimulus ? `<p class="stimulus">${esc(q.stimulus)}</p>` : ''}
 <h3 class="cardPrompt" tabindex="-1">${esc(q.q)}</h3>${tableFor(q)}`;
}
function nextFocus(root, selector) {
  const next = root.querySelector(selector);
  if (!next) return;
  next.focus({ preventScroll: true });
  if (next.getBoundingClientRect().bottom > innerHeight - 12)
    next.scrollIntoView({ block: 'nearest', behavior: 'instant' });
}
