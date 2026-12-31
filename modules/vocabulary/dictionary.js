let anchor = null,
  lookupY = 0;
const pop = $('termPop');
function hideTerm() {
  if (anchor) {
    anchor.setAttribute('aria-expanded', 'false');
    anchor
      .closest('.quoted')
      ?.querySelectorAll('.paired')
      .forEach((b) => b.classList.remove('paired'));
  }
  anchor = null;
  pop.hidden = true;
}
// Keep the entire sentence visible when there is room. On small screens
// reserve the current line before reducing the height of the lookup.
function sentenceBox(term, rect) {
  const root = term.closest('p,blockquote,li,h2,h3,figcaption');
  if (!root || root.querySelector('svg,textarea,select')) return rect;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const sentence = document.createRange();
  sentence.selectNodeContents(root);
  let pastTerm = false;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (term.contains(node)) {
      pastTerm = true;
      continue;
    }
    const marks = node.data.matchAll(/[。！？!?]|\.(?=\s|$)/g);
    for (const match of marks) {
      if (pastTerm) {
        sentence.setEnd(node, match.index + 1);
        return sentence.getBoundingClientRect();
      }
      sentence.setStart(node, match.index + 1);
    }
  }
  return pastTerm ? sentence.getBoundingClientRect() : rect;
}
function positionTerm() {
  if (!anchor) return;
  pop.classList.remove('compact');
  pop.style.maxHeight = '';
  const a = anchor.getBoundingClientRect(),
    w = pop.offsetWidth,
    h = pop.offsetHeight;
  const left = Math.max(
    16,
    Math.min(a.left + a.width / 2 - w / 2, document.documentElement.clientWidth - w - 16)
  );
  const ceiling = document.querySelector('header').offsetHeight + (shortScreen.matches ? 46 : 0);
  const sentence = sentenceBox(anchor, a);
  const area = sentence.top - h - 16 >= ceiling || sentence.bottom + 20 + h <= innerHeight ? sentence : a;
  const below = area.top - h - 16 < ceiling;
  if (h >= window.innerHeight - 31 || (below && area.bottom + 12 + h > window.innerHeight - 8)) {
    pop.classList.add('compact');
    pop.style.left = left + 'px';
    const above = a.top - ceiling,
      under = innerHeight - a.bottom;
    const onTop = above > under;
    const room = Math.max(80, (onTop ? above : under) - 22);
    pop.style.maxHeight = room + 'px';
    pop.style.top = (onTop ? a.top - pop.offsetHeight - 12 : a.bottom + 12) + 'px';
    return;
  }
  pop.classList.toggle('below', below);
  pop.style.left = left + 'px';
  pop.style.top = (below ? area.bottom + 12 : area.top - h - 12) + 'px';
  pop.style.setProperty('--anchor', Math.min(w - 24, Math.max(24, a.left + a.width / 2 - left)) + 'px');
}

// A compact lookup above the selected word and a full dictionary entry on the right.
let lookupId = null,
  backTo = null,
  places = [];
function figureFor(i) {
  const item = terms[i];
  return item.illustration
    ? `<figure class="termFigure"><img alt="${esc(item.name)}" src="${item.illustration}"></figure>`
    : '';
}
function dockDefinition() {
  detail.classList.remove('fromLeft', 'sheet', 'above');
  if (!backTo?.isConnected) return;
  const source = backTo.getBoundingClientRect(),
    bubble = anchor === backTo && !pop.hidden ? pop.getBoundingClientRect() : source;
  const w = document.documentElement.clientWidth,
    h = innerHeight;
  const left = Math.min(source.left, bubble.left),
    right = Math.max(source.right, bubble.right);
  if (w - right >= 476) return;
  if (left >= 476) {
    detail.classList.add('fromLeft');
    return;
  }
  const top = Math.min(source.top, bubble.top),
    bottom = h - Math.max(source.bottom, bubble.bottom);
  let above = top > bottom,
    room = Math.max(top, bottom) - 10;
  if (room < Math.min(245, h * 0.36)) {
    above = source.top > h - source.bottom;
    room = Math.max(source.top, h - source.bottom) - 14;
  }
  detail.classList.add('sheet');
  detail.classList.toggle('above', above);
  detail.style.setProperty('--room', Math.max(135, room) + 'px');
}
// Follow terms inside an example without losing the original lookup or scroll.
let detailTrail = [],
  initialWord = null;
function drawDetail(i) {
  lookupId = i;
  detail.innerHTML = entryMarkup(i, 'drawer');
  const main = detail.querySelector('.entry');
  main.dataset.ref = terms[i].lesson;
  linkTermButtons(main);
  for (const el of main.querySelectorAll('.entryExample p,.entryMeaning p,.termReading p')) markTerms(el);
  for (const link of main.querySelectorAll('.gloss')) {
    if (link.dataset.key === wordKey(i)) {
      link.replaceWith(link.textContent);
      continue;
    }
    link.removeAttribute('aria-controls');
    link.removeAttribute('aria-expanded');
    link.dataset.related = link.dataset.key;
  }
  if (detailTrail.length) {
    const back = document.createElement('button');
    back.className = 'link wordBack';
    back.textContent = '← ' + wordName(detailTrail.at(-1).i);
    main.querySelector('.eyebrow').replaceWith(back);
    back.onclick = returnDefinition;
  }
}
function returnDefinition() {
  const prev = detailTrail.pop();
  drawDetail(prev.i);
  detail.scrollTop = prev.scroll;
  const focus = detail.querySelectorAll('[data-related]')[prev.index];
  focus?.focus({ preventScroll: true });
}
function openDetail(i, origin) {
  initialWord = i;
  detailTrail = [];
  backTo = origin;
  if (anchor !== origin) hideTerm();
  drawDetail(i);
  dockDefinition();
  detail.showModal();
  detail.scrollTop = 0;
}
detail.addEventListener('cancel', (e) => {
  if (detailTrail.length) {
    e.preventDefault();
    returnDefinition();
  }
});
detail.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b?.dataset.related) {
    e.stopPropagation();
    const index = [...detail.querySelectorAll('[data-related]')].indexOf(b);
    detailTrail.push({ i: lookupId, scroll: detail.scrollTop, index });
    drawDetail(wordIds.get(b.dataset.related));
    detail.scrollTop = 0;
    detail.querySelector('.wordBack').focus({ preventScroll: true });
    return;
  }
  if (b?.dataset.location != null) {
    hideTerm();
    jumpWord(places[+b.dataset.location]);
    return;
  }
  const r = detail.getBoundingClientRect();
  const outside =
    e.target === detail &&
    (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
  if (b?.hasAttribute('data-close') || outside) detail.close();
});
detail.addEventListener('close', () => {
  lookupId = initialWord;
  detailTrail = [];
  if (backTo?.isConnected) backTo.focus({ preventScroll: true });
  if (hubIs('vocabulary') && !deck && wordFilter !== 'All' && backTo) {
    const filter = { Starred: 'starred', 'In review': 'queued', Learned: 'learned' }[wordFilter];
    if (!hasWord(lookupId, filter)) {
      hideTerm();
      renderRows();
    }
  }
  backTo = null;
});
window.addEventListener('resize', () => {
  if (detail.open) dockDefinition();
});

document.addEventListener('click', (e) => {
  const b = e.target.closest('.gloss');
  if (!b) return;
  if (anchor === b) {
    hideTerm();
    return;
  }
  hideTerm();
  const i = wordIds.get(b.dataset.key);
  if (i == null) return;
  anchor = b;
  lookupId = i;
  lookupY = scrollY;
  b.closest('.quoted')
    ?.querySelectorAll('.gloss')
    .forEach((term) => {
      if (term !== b && term.dataset.key === b.dataset.key) term.classList.add('paired');
    });
  $('termName').textContent = wordName(i);
  const ref = b.closest('[data-ref]')?.dataset.ref || topics[currentLesson]?.lessons[0];
  $('termDef').innerHTML =
    '<strong>' +
    esc(terms[i].zh || wordName(i)) +
    '</strong>' +
    esc(localeText(terms[i].contexts?.[ref], 'zh') || definition(i));
  $('popActions').innerHTML =
    flagBtn(i, 'starred') +
    `<button class="toolBtn" id="closeTerm" aria-label="Close definition">${ico('close')}</button>`;
  $('closeTerm').onclick = () => {
    anchor?.focus({ preventScroll: true });
    hideTerm();
  };
  $('popQueue').innerHTML = flagBtn(i, 'queued', true);
  b.setAttribute('aria-expanded', 'true');
  pop.hidden = false;
  positionTerm();
});
$('moreTerm').onclick = () => openDetail(lookupId, anchor);
document.addEventListener('click', (e) => {
  if (
    anchor &&
    !detail.open &&
    !e.composedPath().includes(detail) &&
    !e.composedPath().includes(pop) &&
    !e.target.closest('.gloss')
  )
    hideTerm();
});
document.addEventListener('keydown', (e) => {
  if (!anchor || detail.open) return;
  if (e.key === 'Escape') {
    anchor.focus({ preventScroll: true });
    hideTerm();
  } else if (e.key === 'Tab' && e.target === anchor && !e.shiftKey) {
    e.preventDefault();
    $('popActions').firstElementChild.focus({ preventScroll: true });
  } else if (e.key === 'Tab' && e.target === $('moreTerm') && !e.shiftKey) {
    anchor.focus({ preventScroll: true });
    hideTerm();
  }
});
window.addEventListener('resize', positionTerm);
window.addEventListener(
  'scroll',
  () => {
    if (!anchor || detail.open) return;
    if (Math.abs(scrollY - lookupY) > 14) hideTerm();
    else positionTerm();
  },
  { passive: true }
);

function locationsFor(i) {
  const term = terms[i],
    key = wordKey(i),
    list = [];
  const add = (id, ref, snippet, at) =>
    list.push({
      id,
      ref,
      key,
      at,
      label: numberOf(id) + ' ' + topicName(id),
      snippet: snippet.replaceAll('//', ' ').slice(0, 220),
    });
  if (!wordTopics.has(i))
    wordTopics.set(
      i,
      topicIds.filter((id) => topicTerms(id).includes(i))
    );
  const ids = [
    ...new Set([
      currentLesson,
      ...(wordTopics.get(i).includes(profile.last) ? [profile.last] : []),
      ...wordTopics.get(i),
      ...(term.lessons || []),
    ]),
  ].filter(Boolean);
  for (const id of ids) {
    const t = topics[id],
      sample = [...t.goals, ...t.paragraphs, ...t.quotes.map((q) => [q.en, q.zh])]
        .map(tr)
        .map(plain)
        .find((s) => [...vocabularyIn(s, lessons[t.lessons[0]])].some((v) => v.t === term));
    if (id === currentLesson) {
      const hits = Array.from($('selectedCourse').querySelectorAll('button.gloss')).filter(
        (b) => b.dataset.key === key && b.getClientRects().length
      );
      for (const [at, b] of hits.slice(0, 2).entries())
        add(id, null, b.closest('p,li,h2,figcaption,blockquote')?.textContent || sample || term.usage.en, at);
      if (hits.length) continue;
    }
    if (sample || (topicTerms(id).includes(i) && figureFor(i))) add(id, null, sample || term.usage.en, 0);
    else {
      const ref = t.lessons.find((k) => term.lessons?.includes(k) || lessons[k].terms.includes(term.id));
      if (ref) add(id, ref, term.usage.en, 0);
    }
    if (list.length >= 6) break;
  }
  return list;
}
let pendingWord;
function jumpWord(place) {
  if (!place) return;
  if (detail.open) detail.close();
  hideTerm();
  pendingWord = place;
  if (currentLesson === place.id) focusWord();
  else location.hash = 'lesson/' + place.id;
}
function focusWord() {
  const target = pendingWord;
  if (!target) return;
  pendingWord = null;
  const area = $('selectedCourse');
  const hits = Array.from(area.querySelectorAll('.gloss')).filter(
    (b) => b.dataset.key === target.key && b.getClientRects().length
  );
  const b = hits[target.at] || hits[0] || $('lessonTitle');
  b.scrollIntoView({ block: 'center', behavior: 'instant' });
  b.focus({ preventScroll: true });
  b.classList.add('found');
  setTimeout(() => b.classList.remove('found'), 2200);
}
