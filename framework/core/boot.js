const $ = (id) => document.getElementById(id);
const pick = (pool, previous) => {
  const choices = pool.filter((item) => item !== previous);
  return choices[Math.floor(Math.random() * choices.length)] ?? previous;
};
const hubEl = $('studyHub'),
  detail = $('termDetail');
const escapeCardText = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
let noticeTimer;
function notice(s) {
  $('studyNotice').textContent = s;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => ($('studyNotice').textContent = ''), 1700);
}
const ico = (name) => `<svg class="icon" aria-hidden="true"><use href="#${name}"/></svg>`;
const sprout = '<svg class="sprout" aria-hidden="true" viewBox="0 0 230 180"><use href="#sprout"/></svg>';
function showChoiceMarks(group) {
  group.querySelectorAll('button.good,button.bad,button.correct,button.wrong').forEach((button) => {
    const ok = button.matches('.good,.correct');
    const label = Array.from(button.childNodes, (node) => node.textContent.trim())
      .filter(Boolean)
      .join(' ');
    button.insertAdjacentHTML('beforeend', ico(ok ? 'tick' : 'close'));
    button.setAttribute('aria-label', label + (ok ? ' · Correct answer' : ' · Your answer, incorrect'));
  });
}
function resultText(ok) {
  return `<div class="cardResult ${ok ? '' : 'missed'}">${ico(ok ? 'known' : 'close')}${ok ? 'Correct' : 'Incorrect' + (enabled.mistakes ? '<span>Saved to Mistakes</span>' : '') + ''}</div>`;
}
const data = JSON.parse($('course-data').textContent);
$('course-data').remove();
