let warmup,
  homeResponse = {},
  wordId,
  launch = null;
function configureShell() {
  const hide = (selector, condition) => {
    for (const el of document.querySelectorAll(selector)) {
      el.hidden = !!condition;
      el.inert = !!condition;
    }
  };
  hide('#catalogTab', !enabled.lessons);
  hide('[data-panel=Vocabulary],.card.word,#totalWords', !enabled.vocabulary);
  hide('[data-panel=Mistakes],#startErrors', !enabled.mistakes);
  hide('#stats,header a[href="#stats"]', !enabled.statistics);
  hide('.languageChoice', platform.languages.length === 1);
  hide('#reviewNav,#catalogExam', !enabled.exams);
  hide('#practiceNav,#catalogPractice,.quickLinks a[href="#practice"]', !enabled.questions);
  hide('.quickLinks', !enabled.questions);
  hide('.card.review', !enabled.questions && !enabled.lessons);
  if (!enabled.statistics) {
    const actions = document.createElement('div');
    actions.className = 'dataFoot';
    actions.append($('dataTools'));
    $('dashboard').append(actions);
  }
  if (!enabled.lessons && enabled.questions) {
    const tab = document.createElement('button');
    tab.innerHTML = ico('cards') + 'Practice';
    tab.onclick = () => (location.hash = 'practice');
    tab.id = 'practiceTab';
    document.querySelector('nav').prepend(tab);
    if (enabled.exams) {
      const a = document.createElement('a');
      a.className = 'link';
      a.href = examEntries.size ? '#ap' : '#exam';
      a.textContent = examEntries.size ? examTitle : 'Mock exam';
      document.querySelector('.quickLinks').append(a);
    }
  }
  if (!enabled.vocabulary) {
    document.querySelector('#home .top').classList.add('single');
    $('totalWords').parentElement.hidden = true;
  }
  if (!enabled.questions && !enabled.vocabulary) $('totalAccuracy').parentElement.hidden = true;
  if (!enabled.statistics) $('dashboard').classList.add('withoutStats');
}
function renderWord() {
  if (!enabled.vocabulary || wordId == null) return;
  const name = wordName(wordId),
    word = terms[wordId];
  $('english').textContent = name;
  $('english').dataset.key = wordKey(wordId);
  $('english').classList.toggle('longTerm', name.length > 14);
  $('definition').lang = lessonLang();
  $('definition').textContent = zh ? word.desc : word.usage.en;
}
function swapWord() {
  if (!enabled.vocabulary) return;
  const due = dueIds();
  wordId = pick(due.length > 1 || (due.length === 1 && due[0] !== wordId) ? due : allIds, wordId);
  hideTerm();
  renderWord();
}
$('swap').onclick = swapWord;
$('startWords').onclick = () => {
  launch = { mode: 'review', id: wordId };
  location.hash = 'vocabulary';
};
$('startErrors').onclick = () => {
  launch = { mode: 'errors' };
  location.hash = 'mistakes';
};
function openShortcut() {
  const action = launch;
  launch = null;
  if (!action) return false;
  if (action.mode === 'errors' && hubIs('mistakes')) {
    const keys = missedKeys(),
      id = keys.find((k) => !attempts.get(k).done) ?? keys[0];
    missFilter = 'All';
    if (id) {
      retryAction(id);
      return true;
    }
  } else if (hubIs('vocabulary')) {
    startDeck(action.mode, action.id, action.lesson);
    return true;
  }
  return false;
}
function renderContinue() {
  const section = document.querySelector('#dashboard .lesson'),
    go = section.querySelector('.primary');
  const desc = section.querySelector('p'),
    label = section.querySelector('.label').lastChild;
  let pct = 0;
  if (enabled.lessons) {
    const id = profile.last || topicIds[0],
      unit = lessons[id].unit;
    label.textContent = subject + ' · Unit ' + unit + ' · ' + choose(units, unitsCN)[unit - 1][0];
    section.querySelector('h1').textContent = numberOf(id) + ' ' + topicName(id);
    desc.dataset.ref = id;
    desc.textContent = tr(topics[id].goals[0] || topics[id].heading);
    markTerms(desc);
    pct = profile.completed[id] ? 100 : profile.read[id] || 0;
    go.href = '#lesson/' + id;
    go.firstChild.textContent = profile.last ? 'Continue' : 'Start lesson';
  } else if (enabled.questions) {
    const count = activeQuestions.filter((k) => profile.scores[k]?.n).length;
    const due = dueQuestions().length;
    label.textContent = subject + ' · Practice';
    section.querySelector('h1').textContent = profile.lastQuestion ? 'Continue practice' : 'Question bank';
    desc.textContent = `${count} of ${activeQuestions.length} questions attempted. ${due} due for review.`;
    pct = Math.floor((100 * count) / activeQuestions.length);
    go.href = '#practice';
    go.firstChild.textContent = count ? 'Continue' : 'Start practice';
  } else {
    label.textContent = subject;
    section.querySelector('h1').textContent = 'Vocabulary';
    desc.textContent = `${flags.learned.size} of ${terms.length} learned. ${dueIds().length} due for review.`;
    pct = Math.floor((100 * flags.learned.size) / terms.length);
    go.href = '#vocabulary';
    go.firstChild.textContent = 'Study words';
  }
  section.querySelector('strong').textContent = pct + '%';
  section.querySelector('.bar i').style.width = pct + '%';
  document.querySelector('.quickLinks .dueLink')?.remove();
  if (enabled.questions) document.querySelector('.quickLinks').insertAdjacentHTML('afterbegin', dueLink());
}
const quickPool = activeQuestions.filter((id) => {
  const q = question(id);
  return (
    q.type === 'mcq' &&
    !q.table &&
    !q.stimulus &&
    !q.image &&
    q.q.length < 165 &&
    q.options.every((x) => x.length < 69)
  );
});
function shuffleReview() {
  const questions = quickPool.length ? quickPool : activeQuestions;
  const concept = topicIds.length && (!questions.length || Math.random() >= 0.67);
  const pool = concept ? topicIds : questions;
  warmup = { concept: !!concept, key: pick(pool, warmup?.key) };
  homeResponse = {};
  showReview();
}
$('next').onclick = shuffleReview;
function showReview() {
  if (!warmup?.key) return;
  const prompt = $('prompt'),
    options = $('options'),
    topic = $('reviewTopic'),
    explain = $('explain');
  const { key, concept } = warmup,
    s = homeResponse;
  options.replaceChildren();
  explain.replaceChildren();
  topic.replaceChildren();
  $('next').hidden = topicIds.length + activeQuestions.length < 2;
  topic.hidden = !concept;
  prompt.lang = concept ? lessonLang() : 'en';
  if (concept) {
    prompt.dataset.ref = explain.dataset.ref = key;
    const lesson = topics[key];
    topic.textContent = topicName(key);
    prompt.textContent = tr(lesson.heading);
    markTerms(prompt);
    explain.innerHTML = `<button class="expandReason" aria-expanded="${!!s.open}" aria-controls="quickReason">${s.open ? 'Hide' : 'Show'} explanation ${ico('chevron')}</button>
   <div id="quickReason" ${s.open ? '' : 'hidden'}>${lesson.paragraphs.map((p) => '<p>' + esc(tr(p)) + '</p>').join('')}${topicLink(key)}</div>`;
    explain.querySelector('button').onclick = () => {
      s.open = !s.open;
      showReview();
      explain.querySelector('button').focus({ preventScroll: true });
    };
    markTerms($('quickReason'));
    return;
  }
  const q = question(key);
  prompt.dataset.ref = explain.dataset.ref = q.lesson;
  prompt.textContent = q.q;
  markTerms(prompt);
  if (q.table || q.image || q.stimulus || q.type !== 'mcq') {
    options.innerHTML = `<div class="fullReview">${q.stimulus ? `<p>${esc(q.stimulus)}</p>` : ''}${tableFor(q)}${responseMarkup(q, s, 'home')}</div>`;
  } else {
    options.innerHTML = q.options
      .map(
        (x, j) =>
          `<button class="option ${s.graded ? (j === q.answer ? 'good' : j === s.pick ? 'bad' : '') : ''}" data-choice="${j}" ${s.graded ? 'disabled' : ''}><b>${String.fromCharCode(65 + j)}</b>${esc(x)}</button>`
      )
      .join('');
  }
  if (s.graded) {
    explain.innerHTML = feedbackFor(key, s) + topicLink(lessonForAttempt(key));
    markTerms(explain);
  }
  bindResponse(options, key, s, () => {
    showReview();
    renderStats();
    renderContinue();
    if (explain.getBoundingClientRect().bottom > innerHeight) explain.scrollIntoView({ block: 'nearest' });
  });
}
