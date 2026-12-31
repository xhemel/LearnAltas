const missedKeys = () => [...attempts.keys()].filter((k) => bank.has(k)).reverse();
function retryAction(key) {
  if (key === 'practice') {
    location.hash = 'practice';
    return;
  }
  retry = key === 'close' ? null : { key, order: missedKeys() };
  if (retry && missFilter === 'Corrected' && !attempts.get(key).done) missFilter = 'All';
  showMistakes();
  if (retry) keepRetryVisible(key);
}
function keepRetryVisible(key) {
  const row = $('miss-' + key);
  if (!row) return;
  const box = row.getBoundingClientRect();
  if (box.top < document.querySelector('header').offsetHeight || box.bottom > innerHeight)
    row.scrollIntoView({ block: 'start', behavior: 'instant' });
}
function showMistakes() {
  const keys = missedKeys(),
    pending = keys.filter((k) => !attempts.get(k).done);
  const shown = keys.filter(
    (k) =>
      k === retry?.key ||
      missFilter === 'All' ||
      (attempts.get(k).done ? missFilter === 'Corrected' : missFilter === 'To retry')
  );
  if (retry) shown.sort((a, b) => retry.order.indexOf(a) - retry.order.indexOf(b));
  const recent = retry?.key || pending[0] || keys[0];
  hubEl.innerHTML = `<h1>Mistakes</h1>
  <div class="studyBand mistakeBand">
   <div><div class="missMetric"><small>To retry</small><span>${pending.length}${keys.length ? ' <span class="outOf">/ ' + keys.length + '</span>' : ''}</span></div>
   <button class="primary" data-retry="${pending[0] || 'practice'}">${pending.length ? 'Retry' : 'Practice'} ${ico('arrow')}</button></div>
   ${sprout}
   <div><div class="missMetric"><small>Corrected</small><span>${keys.length - pending.length}</span><div class="bar" aria-hidden="true"><i style="width:${keys.length ? (100 * (keys.length - pending.length)) / keys.length : 0}%"></i></div></div>
   ${topicLink(recent ? lessonForAttempt(recent) : profile.last || topicIds[0])}</div>
  </div>
  ${keys.length ? `<div class="studyTools">${tabs(['All', 'To retry', 'Corrected'], missFilter)}<small>${shown.length} ${shown.length === 1 ? 'question' : 'questions'}</small></div>` : ''}
  ${dueLink()}<div id="mistakeList">${
    shown
      .map((k) => {
        const record = attempts.get(k),
          q = question(k),
          open = retry?.key === k;
        const other = pending.find((x) => x !== k);
        return `<section class="missRow" data-ref="${q.lesson}" id="miss-${k}">
    <div class="missTitle" data-expand="${open ? 'close' : k}">
    <span class="missCopy">
    ${q.stimulus ? `<span class="missContext">${esc(q.stimulus)}</span>` : ''}
    <strong id="question-${k}">${esc(q.q)}</strong>
    <small class="missMeta"><span class="missState ${record.done ? 'corrected' : ''}">${record.done ? 'Corrected' : 'To retry'}</span>${lessonForAttempt(k) ? `<span>Lesson ${esc(numberOf(lessonForAttempt(k)))}</span>` : ''}<span>${record.count} ${record.count === 1 ? 'miss' : 'misses'}</span>${reviewDate(k)}</small></span>
    <button class="link" data-retry="${open ? 'close' : k}" aria-expanded="${open}" aria-describedby="question-${k}">${open ? 'Close' : record.done ? 'Revisit' : 'Retry'} ${ico('chevron')}</button></div>
    ${
      open
        ? `<div class="retryContent">${tableFor(q)}${responseMarkup(q, retry, 'retry')}
    ${
      retry.graded
        ? `<div class="retryResult" role="status">${feedbackFor(k, retry)}</div>
     <div class="missFoot">${!retry.correct ? `<button class="primary" data-retry="${k}">Try again</button>` : ''}
      <button class="${retry.correct ? 'primary' : 'link'}" data-retry="${other || 'close'}">${other ? 'Next question' : 'Done'} ${ico('arrow')}</button>
      ${topicLink(lessonForAttempt(k))}</div>${reviewNote(k)}`
        : `<div class="missFoot"><button class="link" data-solution>${record.last == null ? 'Show explanation' : 'Show previous answer & explanation'}</button></div>`
    }</div>`
        : ''
    }
   </section>`;
      })
      .join('') ||
    `<div class="nothing">${ico('known')}<h2>${!keys.length ? 'No mistakes yet' : missFilter === 'Corrected' ? 'No corrections yet' : 'All caught up'}</h2><p>${!keys.length ? 'Missed questions will appear here.' : missFilter === 'Corrected' ? 'Retry a missed question to move it here.' : 'You’ve corrected every missed question.'}</p></div>`
  }</div>`;
  hubEl.querySelectorAll('.missTitle strong,.missContext,.reason').forEach(markTerms);
  if (!retry) return;
  const key = retry.key,
    root = hubEl.querySelector('.retryContent');
  bindResponse(root, key, retry, (graded) => {
    showMistakes();
    keepRetryVisible(key);
    nextFocus(hubEl, '.missFoot button');
  });
  const view = root.querySelector('[data-solution]');
  if (view)
    view.onclick = () => {
      const last = attempts.get(key).last;
      Object.assign(retry, { pick: last, viewing: true, graded: true });
      showMistakes();
      keepRetryVisible(key);
    };
}
