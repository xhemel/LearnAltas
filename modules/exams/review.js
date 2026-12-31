function showExam(keep = false) {
  const opened = keep ? [...practice.querySelectorAll('.examRow[open]')].map((el) => el.id.slice(5)) : [];
  const reading = keep
    ? [...practice.querySelectorAll('.examRow')].find((el) => el.getBoundingClientRect().bottom > 105)
    : null;
  const offset = reading?.getBoundingClientRect().top;
  const focus = location.hash.slice(4),
    studied = (id) => !!profile.completed[id];
  const entries = [...examEntries.values()];
  const count = (exam.topics || []).filter((t) => t.main?.length && t.main.every(studied)).length;
  let previous = '';
  const rows = entries
    .map((t) => {
      const { id, main = [], more = [], targets = [] } = t;
      const link = (k) =>
        `<a class="lessonRow" href="#lesson/${k}"><span class="no">${esc(numberOf(k))}</span><strong>${esc(topicName(k))}</strong>${studied(k) ? ico('known') : ''}</a>`;
      const keys = testItems('ap/' + id);
      const attempts = keys.reduce((n, k) => n + (profile.scores[k]?.n || 0), 0);
      const right = keys.reduce((n, k) => n + (profile.scores[k]?.right || 0), 0);
      const heading =
        t.section && previous !== t.section ? `<h2 class="unitName">${esc(t.section)}</h2>` : '';
      previous = t.section;
      return `${heading}<details class="examRow" id="exam-${id}" ${(keep ? opened.includes(id) : focus === id) ? 'open' : ''}>
   <summary>${id} · ${esc(choose(t.title, t.zh))} ${main.length ? `<small>${main.filter(studied).length} / ${main.length}</small>` : ''}</summary>
   <p lang="${lessonLang()}">${esc(choose(t.objective, t.goal ? [t.goal, t.scope].filter(Boolean).join(' ') : t.objective))}</p>
   ${t.en ? `<p><small>Key terms · ${esc(t.en)}</small></p>` : ''}
   ${targets.length ? `<small>Learning objectives · ${esc(targets.join(' · '))}</small>` : ''}
   ${main.map(link).join('')}
   ${more.length ? `<details><summary>Related lessons</summary>${more.map(link).join('')}</details>` : ''}
   ${keys.length ? `<p>${attempts ? right + ' of ' + attempts + ' correct' : 'No attempts yet'}</p>` : ''}
   <div class="between">${keys.length ? `<a class="primary" href="#practice/ap/${id}">Practice · ${keys.length} ${ico('arrow')}</a>` : ''}
   ${exam.url && t.page ? `<a class="source" rel="noopener noreferrer" target="_blank" href="${esc(exam.url)}#page=${esc(t.page)}">Course description · p. ${esc(t.page)} ↗</a>` : ''}</div>
  </details>`;
    })
    .join('');
  practice.innerHTML = `<a href="${enabled.lessons ? '#catalog' : '#'}" class="link">← ${enabled.lessons ? 'Catalog' : 'Home'}</a><h1>${esc(examTitle)}</h1>
 ${enabled.lessons && exam.topics?.length ? `<p>${count} of ${exam.topics.length} topics have all core lessons completed.</p>` : ''}
 ${exam.note ? `<p>${esc(exam.note)}</p>` : ''}
 ${enabled.questions ? `<p><a class="link" href="#exam">Mock exam ${ico('arrow')}</a></p>` : ''}
 <div class="examRows">${rows}</div>`;
  const el = document.getElementById('exam-' + focus);
  if (reading && $(reading.id)) {
    window.scrollBy({ top: $(reading.id).getBoundingClientRect().top - offset, behavior: 'instant' });
    return;
  }
  if (el) el.scrollIntoView({ block: 'start', behavior: 'instant' });
  else window.scrollTo({ top: 0, behavior: 'instant' });
}
let mock = null;
function showMock() {
  if (!enabled.questions) {
    showExam();
    return;
  }
  const length = Math.min(platform.exams?.length || 10, activeQuestions.length);
  const prior = profile.examRuns.at(-1);
  const savedExam = profile.examSession;
  const compatible =
    savedExam &&
    savedExam.items.every((id) => bank.has(id) && (bank.get(id).revision || 1) === savedExam.revisions[id]);
  if (!mock && compatible) mock = savedExam;
  const back = examEntries.size ? '#ap' : '#practice';
  practice.innerHTML = `<a class="link" href="${back}">← ${esc(examEntries.size ? examTitle : 'Practice')}</a><h1>Mock exam</h1><div id="mockBody"></div>`;
  const area = $('mockBody');
  if (!mock) {
    area.innerHTML = `${savedExam && !compatible ? '<p>The question bank changed. Your previous attempts are saved. Start a new exam to use the updated questions.</p>' : ''}
   <p>${length} automatically scored questions. Each response counts once.</p>
   ${prior ? `<p>Last result · ${prior.right} of ${prior.total} correct</p>` : ''}
   <button class="primary">Start exam ${ico('arrow')}</button>`;
    area.querySelector('button').onclick = () => {
      const sample = shuffleIds(activeQuestions).sort((a, b) => rank(bank.get(a)) - rank(bank.get(b)));
      const items = sample.slice(0, length);
      mock = profile.examSession = {
        items,
        state: { pos: 0 },
        answers: {},
        revisions: Object.fromEntries(items.map((k) => [k, bank.get(k).revision || 1])),
      };
      saveStudy();
      showMock();
    };
  } else {
    mountCard(
      area,
      {
        id: 'examCard',
        title: subject,
        mode: 'practice',
        type: 'question',
        items: mock.items,
        change: () => saveStudy(),
        scored: (key, s) => {
          mock.answers[key] = s.correct;
        },
        end: () => {
          const right = Object.values(mock.answers).filter(Boolean).length,
            missed = mock.items.filter((k) => !mock.answers[k]);
          const total = mock.items.length;
          profile.examRuns.push({ at: Date.now(), total, right, items: mock.items, missed });
          mock = profile.examSession = null;
          saveStudy();
          area.innerHTML = `<h2 tabindex="-1">${right} of ${total} correct</h2>
     ${missed.length ? `<p>${missed.length} to review.</p>${enabled.mistakes ? '<a class="link" href="#mistakes">Review mistakes</a>' : ''}` : ''}
     <p><button class="primary">Finish</button></p>`;
          area.querySelector('button').onclick = () => (location.hash = back);
          area.querySelector('h2').focus();
        },
      },
      mock.state
    );
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
}
