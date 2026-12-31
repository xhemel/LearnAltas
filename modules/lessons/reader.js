function quoteMarkup(first, second, l) {
  const translation =
    second && second !== first
      ? `<details ${zh ? 'open' : ''}><summary>Translation</summary><div lang="zh-CN">${second.html}</div></details>`
      : '';
  const guide = second?.guide || first.guide;
  return `<div class="quoted" data-anchor="${first.id}">
  <div class="between"><small>Original text</small>${sourceButton(l.refs[first.ref])}</div>
  <blockquote lang="en">${first.html}</blockquote>${translation}
  ${guide ? `<details><summary>Reading guide</summary><div lang="zh-CN">${guide}</div></details>` : ''}
 </div>`;
}
function renderLesson(id) {
  const l = lessons[id],
    content = $('courseBody');
  stopPlayback();
  disposeCards(content);
  content.lang = lessonLang();
  content.dataset.lesson = content.dataset.ref = id;
  const en = l.document.en,
    cn = l.document.zh,
    story = choose(en, cn);
  let block = 0;
  const nodeHTML = (node, index) => {
    const citation = node.ref ? sourceButton(l.refs[node.ref]) : '';
    const anchor = `data-anchor="${node.id}"`;
    switch (node.kind) {
      case 'card':
      case 'question':
        return `<div data-card-slot="${index}"></div>`;
      case 'quote':
        return quoteMarkup(en[index], cn?.[index], l);
      case 'goals':
        return `<section class="goals" ${anchor}><h2>${$('goalIcon').innerHTML} Learning goals</h2>${node.html}</section>`;
      case 'figure':
        return `<figure class="still notesFigure" ${anchor}>${node.image}${node.html ? `<figcaption>${node.html}${citation}</figcaption>` : citation}</figure>`;
      case 'inset':
        return `<section class="prose sectionText illustrated" ${anchor}><figure class="sideFigure">${node.image}<figcaption>${node.caption}</figcaption></figure>${node.html}${citation}</section>`;
      case 'aside':
      case 'tip':
      case 'note':
        return `<aside class="prose lessonNote" ${anchor}><strong>${node.kind === 'tip' ? 'Tip' : 'Note'}</strong>${node.html}${citation}</aside>`;
      case 'reading':
        return `<div class="prose reasoning" ${anchor}>${node.html}${citation}</div>`;
      default:
        return `<section class="prose sectionText" data-block="${block++}" ${anchor}>${node.html}${citation}</section>`;
    }
  };
  const keyTerms = enabled.vocabulary ? l.terms.filter((k) => termById.has(k)) : [];
  const keyList = keyTerms.length
    ? `<h3>Key terms</h3><p class="keyList">${keyTerms.map((key) => `<button class="gloss" data-term-id="${key}" aria-expanded="false" aria-controls="termPop">${esc(termById.get(key).name)}</button>`).join('')}</p>`
    : '';
  const extra = l.guide
    ? `<div class="prose reasoning" lang="zh-CN" data-anchor="guide">${l.guide}</div>`
    : '';
  content.innerHTML =
    story.map(nodeHTML).join('') +
    (extra && !zh
      ? `<details class="reasonHelp"><summary>Step-by-step explanation in Chinese</summary>${extra}</details>`
      : extra) +
    keyList;
  markTerms(content);
  for (const slot of content.querySelectorAll('[data-card-slot]')) {
    const n = story[+slot.dataset.cardSlot],
      card = n.kind === 'card' ? l.cards[n.id] : questionCard(n.id);
    const el = mountCard(slot, card);
    el.dataset.anchor = 'card-' + card.id;
  }
  const next = topicIds[topicIds.indexOf(id) + 1];
  const tests = enabled.questions ? testItems(id) : [];
  const review = enabled.exams
    ? [...examEntries].filter(([, entry]) => entry.main?.includes(id) || entry.more?.includes(id))
    : [];
  const refs = Object.values(l.refs).map(sourceButton).filter(Boolean);
  const links = [
    tests.length
      ? `<a class="link" href="#practice/${id}">${ico('note')} Practice · ${tests.length}</a>`
      : '',
    enabled.vocabulary && topicTerms(id).length
      ? `<button class="link" id="lessonWords">${ico('book')} Learn terms</button>`
      : '',
    ...review.map(([k]) => `<a class="link" href="#ap/${k}">${esc(examLabel)} ${esc(k)} ${ico('arrow')}</a>`),
  ].filter(Boolean);
  $('moreReading').innerHTML = `${links.length ? `<div class="readingLinks">${links.join('')}</div>` : ''}
 ${refs.length ? `<details><summary>Sources</summary><div class="sourceList">${refs.join('')}</div></details>` : ''}
 <details id="myNotes"><summary>My notes</summary><textarea aria-label="Lesson notes" placeholder="Write a note for this lesson…" maxlength="12000" rows="5">${esc(profile.notes[id] || '')}</textarea></details>
 <div class="between chapterEnd"><button class="link" id="complete"></button>
 <a class="primary" href="${next ? '#lesson/' + next : '#catalog'}">${next ? 'Next lesson' : 'Catalog'} ${ico('arrow')}</a></div>`;
  $('myNotes').querySelector('textarea').oninput = (e) => {
    profile.notes[id] = e.target.value;
    saveStudy();
  };
  if ($('lessonWords'))
    $('lessonWords').onclick = () => {
      launch = { mode: 'learn', lesson: id };
      location.hash = 'vocabulary';
    };
  const status = () => {
    $('complete').innerHTML =
      ico(profile.completed[id] ? 'known' : 'tick') + (profile.completed[id] ? 'Completed' : 'Mark complete');
    $('complete').setAttribute('aria-pressed', !!profile.completed[id]);
  };
  $('complete').onclick = () => {
    profile.completed[id] = !profile.completed[id];
    status();
    saveStudy();
    updateCatalog();
  };
  status();
}

function readingAnchors() {
  return [
    ...$('selectedCourse').querySelectorAll(
      '.lessonHead,.goals,.sectionText,.still,.quoted,.lessonCard,.reasoning,.keyList,#moreReading,.chapterEnd'
    ),
  ].filter((el) => el.getClientRects().length);
}
function bookmark() {
  const nodes = readingAnchors(),
    limit = document.querySelector('header').offsetHeight + (shortScreen.matches ? 48 : 0);
  let index = nodes.findIndex((el) => el.getBoundingClientRect().bottom > limit);
  if (index < 0) index = nodes.length - 1;
  return { index, key: nodes[index]?.dataset.anchor, offset: nodes[index]?.getBoundingClientRect().top || 0 };
}
function restoreReading(pos) {
  if (!pos) return;
  const nodes = readingAnchors(),
    el =
      (pos.key && nodes.find((el) => el.dataset.anchor === pos.key)) ||
      nodes[Math.min(nodes.length - 1, pos.index)];
  if (el) window.scrollBy({ top: el.getBoundingClientRect().top - pos.offset, behavior: 'instant' });
}
let readingTimer;
function captureReading() {
  const id = currentLesson;
  if (!id || catalog.hidden || location.hash !== '#lesson/' + id) return;
  const mark = bookmark();
  profile.position[id] = mark;
  const distance = Math.max(1, document.documentElement.scrollHeight - innerHeight);
  profile.read[id] = Math.max(profile.read[id] || 0, Math.min(99, Math.round((scrollY / distance) * 100)));
}
window.addEventListener(
  'scroll',
  () => {
    if (!currentLesson) return;
    captureReading();
    clearTimeout(readingTimer);
    readingTimer = setTimeout(saveStudy, 500);
  },
  { passive: true }
);
function updateCatalog() {
  for (const link of document.querySelectorAll('.lessonRow')) {
    const id = link.hash.slice(8),
      last = profile.last === id;
    link.querySelector('.resumeLabel')?.remove();
    link.classList.toggle('resume', last);
    if (last || profile.completed[id])
      link.insertAdjacentHTML(
        'beforeend',
        `<span class="resumeLabel" lang="en">${profile.completed[id] ? 'Completed' : 'Continue'}</span>`
      );
  }
}
