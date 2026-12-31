const practice = $('practice');
let practiceFilter = '',
  practiceTopic = null,
  practiceState = {},
  practiceItems = [];
function dueLink() {
  const count = dueQuestions().length;
  return count
    ? `<a class="link dueLink" href="#practice/due">Review due · ${count} ${ico('arrow')}</a>`
    : '';
}
function reviewDate(key) {
  const score = profile.scores[key];
  if (!score?.corrected) return '';
  const days = score.due - localDay();
  return `<span class="nextReview">${days < 1 ? 'Due today' : days === 1 ? 'Review tomorrow' : 'Review in ' + days + ' days'}</span>`;
}
function reviewNote(key) {
  const score = profile.scores[key];
  if (!score) return '';
  const related = reviewService.variant(key, bank, profile.scores);
  const action = reviewService.isVariant(bank.get(key), bank.get(related))
    ? 'Try a variation'
    : 'Try a related question';
  return `<div class="reviewNote">${hubIs('mistakes') ? '' : reviewDate(key)}
 ${related ? `<a class="link" href="#practice/one/${related}">${action} ${ico('arrow')}</a>` : ''}
 <details><summary>Attempt history · ${score.right} / ${score.n} correct</summary>
 <small>${score.streak} in a row · ${score.delayedStreak} delayed checks · ${esc(score.mastery)}</small>
 ${score.legacy ? `<p>Earlier version · ${score.legacy.right} / ${score.legacy.n} correct</p>` : ''}
 ${score.history
   .slice()
   .reverse()
   .map(
     (a) =>
       `<p>${esc(new Date(a.at).toLocaleString('en-US'))} · ${a.correct ? 'Correct' : 'Incorrect'} · ${esc(answerLabel(key, a.selection))}</p>`
   )
   .join('')}</details></div>`;
}
function answerLabel(key, s) {
  const q = question(key);
  if (q.type === 'mcq') return String.fromCharCode(65 + s);
  if (Array.isArray(s)) return s.map((i) => q.pairs?.[i]?.[0] || i).join(' → ');
  return s ?? '';
}
const groupOf = (q) => q.group || q.type;
const groupLabels = platform.questionGroups || {};
const rank = (q) => {
  const i = Object.keys(groupLabels).indexOf(groupOf(q));
  return i < 0 ? 100 : i;
};
function showPractice(reset = false) {
  const path = location.hash.slice(10);
  const isExam = path.startsWith('ap/') && examEntries.has(path.slice(3));
  const due = path === 'due',
    one = path.startsWith('one/') && bank.has(path.slice(4));
  const concept =
    path.startsWith('concept/') && activeQuestions.some((k) => bank.get(k).concepts.includes(path.slice(8)));
  const topic = isExam || due || one || concept || topicIds.includes(path) ? path : '';
  const label = isExam
    ? examLabel + ' ' + topic.slice(3)
    : due
      ? 'Review due'
      : one
        ? 'Related question'
        : concept
          ? topic.slice(8)
          : topic
            ? topicName(topic)
            : subject;
  if (practiceTopic !== topic) {
    practiceFilter = '';
    practiceTopic = topic;
    reset = true;
  }
  const base = testItems(topic);
  const groups = [...new Set(base.map((k) => groupOf(bank.get(k))))];
  if (reset || !practiceItems.length) {
    practiceState = {};
    practiceItems = base.filter((k) => !practiceFilter || groupOf(bank.get(k)) === practiceFilter);
    if (!due)
      practiceItems.sort(
        (a, b) =>
          (profile.scores[a]?.n || 0) - (profile.scores[b]?.n || 0) || rank(bank.get(a)) - rank(bank.get(b))
      );
    if (!topic && !practiceFilter && practiceItems.includes(profile.lastQuestion)) {
      const n = practiceItems.indexOf(profile.lastQuestion);
      practiceItems = practiceItems.slice(n).concat(practiceItems.slice(0, n));
    }
  }
  const dest = isExam
    ? '#' + topic
    : lessons[topic]
      ? '#lesson/' + topic
      : due || one || concept
        ? '#practice'
        : enabled.lessons
          ? '#catalog'
          : '#';
  const back = isExam
    ? label
    : lessons[topic]
      ? 'Lesson ' + numberOf(topic)
      : due || one || concept
        ? 'Practice'
        : enabled.lessons
          ? 'Catalog'
          : 'Home';
  const scopes = topicIds
    .filter((id) => testItems(id).length)
    .map((id) => [id, numberOf(id) + ' ' + topicName(id)]);
  if (!enabled.lessons)
    for (const tag of new Set(activeQuestions.flatMap((k) => bank.get(k).concepts)))
      scopes.push(['concept/' + tag, tag]);
  if (isExam) scopes.push([topic, label + ' · ' + examEntries.get(topic.slice(3)).title]);
  practice.innerHTML = `<a href="${esc(dest)}" class="link">← ${esc(back)}</a>
 <h1>${due ? 'Review due' : 'Practice'}</h1><div class="practiceTools">
 ${!due && !one && scopes.length ? `<select aria-label="Topic" id="scope"><option value="">All ${enabled.lessons ? 'lessons' : 'topics'}</option>${scopes.map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('')}</select>` : ''}
 ${!due && !one && groups.length > 1 ? `<select id="typeFilter" aria-label="Question type"><option value="">All questions</option>${groups.map((k) => `<option value="${esc(k)}">${esc(groupLabels[k] || k)}</option>`).join('')}</select>` : ''}
 ${practiceItems.length > 1 ? `<button class="link" id="mix">${ico('shuffle')} Shuffle</button>` : ''}
 ${!topic ? dueLink() : ''}
 ${enabled.exams && !topic ? '<a class="link" href="#exam">Mock exam</a>' : ''}</div>
 <div id="bankCard"></div>`;
  if ($('scope')) {
    $('scope').value = topic;
    $('scope').onchange = (e) => (location.hash = 'practice' + (e.target.value ? '/' + e.target.value : ''));
  }
  if ($('typeFilter')) {
    $('typeFilter').value = practiceFilter;
    $('typeFilter').onchange = (e) => {
      practiceFilter = e.target.value;
      showPractice(true);
    };
  }
  if ($('mix'))
    $('mix').onclick = () => {
      practiceItems = shuffleIds(practiceItems);
      practiceState = {};
      showPractice();
    };
  if (!practiceItems.length) {
    $('bankCard').innerHTML = due
      ? '<p>All caught up. Your next review will appear here.</p>'
      : '<p>No questions for this filter.</p>';
    return;
  }
  const options = {
    type: 'question',
    title: label,
    id: 'practiceCard',
    mode: 'practice',
    items: practiceItems,
    review: true,
    move: (key) => {
      if (!topic && !practiceFilter) {
        profile.lastQuestion = key;
        saveStudy();
      }
    },
  };
  if (due) options.end = () => showPractice(true);
  mountCard($('bankCard'), options, practiceState);
}
