hubEl.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) {
    const title = e.target.closest('[data-expand]');
    if (title) retryAction(title.dataset.expand);
    return;
  }
  const d = b.dataset;
  if (d.filter) {
    if (hubIs('vocabulary')) {
      wordFilter = d.filter;
      showVocabulary();
    } else {
      retry = null;
      missFilter = d.filter;
      showMistakes();
    }
  } else if (d.rate) rateTerm(d.rate);
  else if (d.pick != null) pickTerm(+d.pick);
  else if (d.location != null && deck) {
    lookupId = deck.queue[0];
    jumpWord(deck.sources[+d.location]);
  } else if (d.study) studyAction(d.study);
  else if (d.retry) retryAction(d.retry);
  else if (d.detail != null) openDetail(+d.detail, b);
});
function showHub() {
  if (hubIs('vocabulary')) showVocabulary();
  else if (hubIs('mistakes')) showMistakes();
}
document.querySelectorAll('[data-panel]').forEach(
  (button) =>
    (button.onclick = () => {
      const dest = button.dataset.panel.toLowerCase();
      if (hubIs(dest)) {
        deck = retry = null;
        showHub();
        window.scrollTo(0, 0);
      } else location.hash = dest;
    })
);
function applyLanguage() {
  hideTerm();
  const rail = $('topicsNav');
  const top =
    currentLesson && rail.clientHeight
      ? outlines[lessons[currentLesson].unit - 1].getBoundingClientRect().top
      : null;
  document.body.classList.toggle('chinese', zh);
  $('language').value = zh ? 'zh' : 'en';
  updateTitles(top);
  if (currentLesson) renderLesson(currentLesson);
  if (!$('dashboard').hidden) {
    renderContinue();
    renderWord();
    showReview();
  }
  if (!practice.hidden)
    location.hash === '#exam'
      ? showMock()
      : location.hash.startsWith('#ap')
        ? showExam(true)
        : showPractice();
  if (!hubEl.hidden) showHub();
}
$('language').onchange = () => {
  const pos = currentLesson ? bookmark() : null;
  const ref =
    !catalog.hidden && !currentLesson
      ? [...document.querySelectorAll('.lessonRow')].find((el) => el.getBoundingClientRect().bottom > 160)
      : null;
  const y = ref?.getBoundingClientRect().top;
  zh = $('language').value === 'zh';
  applyLanguage();
  saveStudy();
  if (pos) restoreReading(pos);
  if (ref) window.scrollBy({ top: ref.getBoundingClientRect().top - y, behavior: 'instant' });
};
function startStudy() {
  configureShell();
  swapWord();
  shuffleReview();
  updateCatalog();
  $('language').value = zh ? 'zh' : 'en';
  document.body.classList.toggle('chinese', zh);
  updateTitles();
  renderWord();
  if (data.preview?.lesson && !location.hash)
    history.replaceState(null, '', '#lesson/' + data.preview.lesson);
  if (data.preview?.term && !location.hash) history.replaceState(null, '', '#vocabulary');
  window.addEventListener('hashchange', route);
  route();
  if (data.preview?.term && termIndex.has(data.preview.term))
    openDetail(termIndex.get(data.preview.term), null);

  document.body.dataset.ready = 'true';
}
if (serverSync) serverSync.start().then(startStudy);
else startStudy();
