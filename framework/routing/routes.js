const shortScreen = matchMedia('(max-width:740px)');
let activeIndex = -1,
  currentLesson = '',
  savedPosition = null;
const catalog = $('catalogView');
const blocks = [],
  unitButtons = [],
  outlines = [],
  lessonLinks = new Map();

// Expand inline without changing the current lesson or collapsing other units.
function setOpen(section, open, animate = false) {
  const list = section.lastElementChild;
  const button = section.querySelector('button');
  button.setAttribute('aria-expanded', String(open));
  list.hidden = !open;
  list.classList.toggle('unfold', animate && open);
}
function chapterName(ch) {
  const c = data.chapters[ch];
  return 'Chapter ' + c.number + ' · ' + choose(c.en, c.zh);
}
function buildUnit(i, compact) {
  const [name, topics] = units[i],
    n = i + 1;
  const section = document.createElement('section');
  section.className = compact ? 'outlineUnit' : 'unitBlock';
  const listId = (compact ? 'outline-' : 'lessons-') + n;
  const heading =
    '<button aria-controls="' +
    listId +
    '" aria-expanded="true"><span>Unit ' +
    n +
    '</span>' +
    esc(name) +
    '</button>';
  section.innerHTML = compact
    ? '<h2 class="smallUnit">' + heading + '</h2>'
    : '<div class="unitHead"><h2 class="unitName">' + heading + '</h2></div>';
  const list = document.createElement('div');
  list.id = listId;
  topics.forEach((title, j) => {
    const id = data.unitIds[i][j],
      ch = lessons[id].chapter,
      link = document.createElement('a');
    if (j === 0 || lessons[data.unitIds[i][j - 1]].chapter !== ch) {
      const tag = document.createElement('h3');
      tag.className = 'chapterTag';
      tag.dataset.chapter = ch;
      tag.textContent = chapterName(ch);
      list.append(tag);
    }
    link.href = '#lesson/' + id;
    link.className = compact ? 'topicBtn' : 'lessonRow';
    link.innerHTML = compact
      ? '<span>' + esc(numberOf(id)) + '</span>' + esc(title)
      : '<span class="no">' + esc(numberOf(id)) + '</span><strong>' + esc(title) + '</strong>';
    if (!compact && link.hash === '#lesson/' + profile.last) {
      link.classList.add('resume');
      link.insertAdjacentHTML('beforeend', '<span class="resumeLabel" lang="en">Continue</span>');
    }
    if (compact) {
      lessonLinks.set(id, link);
      link.onclick = collapseRail;
    }
    list.append(link);
  });
  section.append(list);
  section.querySelector('button').onclick = () => {
    setOpen(section, list.hidden, true);
    if (!compact) followScroll();
  };
  return section;
}
units.forEach(([name], i) => {
  const button = document.createElement('button');
  button.className = 'unitBtn';
  button.setAttribute('aria-label', 'Unit ' + (i + 1) + ' ' + name);
  button.innerHTML = '<span>Unit ' + (i + 1) + '</span>';
  button.onclick = () => (currentLesson ? locateUnit(i) : jumpToUnit(i));
  $('unitLinks').append(button);
  unitButtons.push(button);
  blocks.push(buildUnit(i, false));
  outlines.push(buildUnit(i, true));
});
$('unitOverview').append(...blocks);
$('topicLinks').append(...outlines);
function collapseRail() {
  $('mobileMenu').setAttribute('aria-expanded', 'false');
}
$('mobileMenu').onclick = () => {
  const menu = $('mobileMenu'),
    open = menu.getAttribute('aria-expanded') !== 'true';
  menu.setAttribute('aria-expanded', String(open));
  if (open && currentLesson) locateUnit(activeIndex);
};
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') collapseRail();
});
document.addEventListener('click', (event) => {
  if (!$('rail').contains(event.target)) collapseRail();
});
function highlightUnit(i) {
  if (i === activeIndex) return;
  activeIndex = i;
  unitButtons.forEach((b, j) => {
    if (j === i) b.setAttribute('aria-current', 'location');
    else b.removeAttribute('aria-current');
    if (currentLesson) b.title = b.getAttribute('aria-label');
    else b.removeAttribute('title');
  });
  if (!currentLesson) $('mobileLabel').textContent = 'Unit ' + (i + 1) + ' · ' + choose(units, unitsCN)[i][0];
  const rail = $('unitsNav'),
    btn = unitButtons[i];
  if (!shortScreen.matches) {
    const b = btn.getBoundingClientRect(),
      r = rail.getBoundingClientRect();
    if (b.top < r.top || b.bottom > r.bottom) rail.scrollTop += b.top - r.top - r.height / 2;
  }
}
function jumpToUnit(i) {
  collapseRail();
  setOpen(blocks[i], true);
  blocks[i].scrollIntoView({ block: 'start', behavior: 'instant' });
  highlightUnit(i);
}
function followScroll() {
  if (catalog.hidden || currentLesson) return;
  const limit = document.querySelector('header').offsetHeight + (shortScreen.matches ? 125 : 115);
  let index = 0;
  for (const [i, block] of blocks.entries()) {
    if (block.getBoundingClientRect().top > limit) break;
    index = i;
  }
  highlightUnit(index);
}
window.addEventListener('scroll', followScroll, { passive: true });
window.addEventListener('resize', followScroll);
function enter(el) {
  el.classList.remove('enter');
  void el.offsetWidth;
  el.classList.add('enter');
}

// Dots jump through the outline. The active dot tracks the open lesson.
function locateUnit(i) {
  const rail = $('topicsNav');
  const unit = outlines[i];
  setOpen(unit, true);
  if (!rail.clientHeight) return;
  rail.scrollTop += unit.getBoundingClientRect().top - rail.getBoundingClientRect().top - (i === 0 ? 72 : 46);
  if (activeIndex === i) revealLesson(true);
}
function revealLesson(opening = false) {
  const rail = $('topicsNav'),
    link = lessonLinks.get(currentLesson);
  if (!link || !rail.clientHeight) return;
  const box = rail.getBoundingClientRect(),
    target = link.getBoundingClientRect();
  if (opening && target.bottom > box.bottom) {
    const tag = rail.querySelector('[data-chapter="' + lessons[currentLesson].chapter + '"]');
    const start = tag.getBoundingClientRect().top;
    const offset = target.bottom - start < box.height - 85 ? start - 50 : target.top - box.height / 2;
    rail.scrollTop += offset - box.top;
    return;
  }
  if (target.bottom > box.bottom) rail.scrollTop += target.bottom - box.bottom + 16;
  if (target.top < box.top + 38) rail.scrollTop += target.top - box.top - 48;
}
function showLesson(id) {
  const i = lessons[id].unit - 1,
    j = data.unitIds[i].indexOf(id),
    topics = choose(units, unitsCN)[i][1];
  const first = !currentLesson;
  if (first && activeIndex >= 0) {
    savedPosition = { unit: i, offset: blocks[i].getBoundingClientRect().top, side: $('unitsNav').scrollTop };
  }
  lessonLinks.get(currentLesson)?.removeAttribute('aria-current');
  currentLesson = id;
  catalog.classList.add('reading');
  $('unitOverview').hidden = true;
  $('topicsNav').hidden = $('selectedCourse').hidden = false;
  $('mobileLabel').textContent = numberOf(id) + ' · ' + topics[j];
  if (first) {
    activeIndex = -1;
    $('unitsNav').scrollTop = 0;
  }
  highlightUnit(i);
  outlines.forEach((unit, k) => unit.classList.toggle('current', k === i));
  setOpen(outlines[i], true);
  lessonLinks.get(id).setAttribute('aria-current', 'page');
  $('lessonTitle').innerHTML = '<span>' + esc(numberOf(id)) + '</span>' + esc(topics[j]);

  document.title = numberOf(id) + ' ' + topics[j] + ' · ' + platform.name;
  window.scrollTo({ top: 0, behavior: 'instant' });
  if (first) locateUnit(i);
  else revealLesson();
  enter($('selectedCourse'));
  profile.last = id;
  renderLesson(id);
  updateCatalog();
  $('lessonTitle').focus({ preventScroll: true });
  if (pendingWord) focusWord();
  else restoreReading(profile.position[id]);
  saveStudy();
}
$('unitsNav').addEventListener('transitionend', (e) => {
  if (e.propertyName === 'width' && currentLesson) revealLesson();
});
function showOverview() {
  const previous = currentLesson;
  currentLesson = '';
  activeIndex = -1;
  catalog.classList.remove('reading');
  $('unitOverview').hidden = false;
  $('topicsNav').hidden = $('selectedCourse').hidden = true;
  document.title = 'Catalog · ' + platform.name;
  const i = previous ? lessons[previous].unit - 1 : 0;
  const position = savedPosition;
  savedPosition = null;
  if (previous && position?.unit === i) {
    window.scrollBy({ top: blocks[i].getBoundingClientRect().top - position.offset, behavior: 'instant' });
    $('unitsNav').scrollTop = position.side;
  } else if (previous) {
    setOpen(blocks[i], true);
    $('unitOverview')
      .querySelector('[href="#lesson/' + previous + '"]')
      .scrollIntoView({ block: 'center', behavior: 'instant' });
  } else jumpToUnit(i);
  followScroll();
  if (previous) {
    const link = $('unitOverview').querySelector('[href="#lesson/' + previous + '"]');
    link?.focus({ preventScroll: true });
    enter($('unitOverview'));
  }
}
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
function route() {
  stopPlayback();
  if (currentLesson) {
    clearTimeout(readingTimer);
    saveStudy();
    if (location.hash !== '#lesson/' + currentLesson) disposeCards($('courseBody'));
  }
  tick();
  if (material.open) material.close();
  if ($('transfer').open) $('transfer').close();
  hideTerm();
  catalog.classList.remove('focusMode');
  $('toggleOutline').setAttribute('aria-expanded', 'true');
  $('toggleOutline').title = 'Hide outline';
  const hash = location.hash;
  const previous = data.aliases?.lesson?.[hash.slice(8)];
  if (hash.startsWith('#lesson/') && previous) {
    location.replace('#lesson/' + previous);
    return;
  }
  const id = hash.slice(8),
    lesson = hash.startsWith('#lesson/') && topicIds.includes(id);
  const inCatalog = enabled.lessons && (hash === '#catalog' || lesson);
  collapseRail();
  if (detail.open) detail.close();
  const inHub = (enabled.vocabulary && hubIs('vocabulary')) || (enabled.mistakes && hubIs('mistakes'));
  const inExam = enabled.exams && (hash === '#ap' || hash.startsWith('#ap/') || hash === '#exam');
  const inPractice = inExam || (enabled.questions && (hash === '#practice' || hash.startsWith('#practice/')));
  practice.hidden = !inPractice;
  hubEl.hidden = !inHub;
  retry = null;
  document.querySelectorAll('[data-panel]').forEach((btn) => {
    if (hubIs(btn.dataset.panel.toLowerCase())) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
  const wasHidden = catalog.hidden;
  $('dashboard').hidden = inCatalog || inHub || inPractice;
  document.body.classList.toggle('browsing', inCatalog || inHub || inPractice);
  catalog.hidden = !inCatalog;
  if (inCatalog) {
    $('catalogTab').setAttribute('aria-current', 'page');
    if (wasHidden) {
      activeIndex = -1;
      currentLesson = '';
      savedPosition = null;
    }
    if (lesson) showLesson(id);
    else showOverview();
  } else {
    $('catalogTab').removeAttribute('aria-current');
    currentLesson = '';
    if (inExam && hash === '#exam') {
      document.title = 'Mock exam · ' + platform.name;
      showMock();
      return;
    }
    if (inExam) {
      document.title = examTitle + ' · ' + platform.name;
      showExam();
      return;
    }
    if (inPractice) {
      document.title = 'Practice · ' + platform.name;
      showPractice();
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    if (inHub) {
      document.title = (hubIs('vocabulary') ? 'Vocabulary' : 'Mistakes') + ' · ' + platform.name;
      if (openShortcut()) return;
      showHub();
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    renderContinue();
    renderStats();
    showReview();
    document.title = platform.name + ' · ' + subject;
    const target = hash === '#stats' ? $('stats') : hash === '#review' ? $('prompt') : null;
    if (target && !target.hidden) target.scrollIntoView({ block: 'center', behavior: 'instant' });
    else window.scrollTo({ top: 0, behavior: 'instant' });
  }
}
$('catalogTab').onclick = () => {
  if (location.hash === '#catalog') jumpToUnit(0);
  else location.hash = 'catalog';
};
$('toggleOutline').onclick = () => {
  const hidden = catalog.classList.toggle('focusMode');
  $('toggleOutline').setAttribute('aria-expanded', String(!hidden));
  $('toggleOutline').title = hidden ? 'Show outline' : 'Hide outline';
  if (!hidden) revealLesson();
};
function updateTitles(oldTop) {
  const data = choose(units, unitsCN);
  for (const [i, [name, titles]] of data.entries()) {
    const label = 'Unit ' + (i + 1) + ' ' + name;
    unitButtons[i].setAttribute('aria-label', label);
    if (currentLesson) unitButtons[i].title = label;
    for (const section of [blocks[i], outlines[i]]) {
      section.lang = lessonLang();
      section.querySelector('button').lastChild.textContent = name;
      section
        .querySelectorAll('.chapterTag')
        .forEach((tag) => (tag.textContent = chapterName(tag.dataset.chapter)));
      [...section.querySelectorAll('a')].forEach((link, j) => {
        (link.querySelector('strong') || link.lastChild).textContent = titles[j];
      });
    }
  }
  if (currentLesson) {
    const u = lessons[currentLesson].unit,
      title = topicName(currentLesson);
    $('lessonTitle').lang = lessonLang();
    $('lessonTitle').lastChild.textContent = title;
    $('mobileLabel').textContent = numberOf(currentLesson) + ' · ' + title;
    document.title = numberOf(currentLesson) + ' ' + title + ' · ' + platform.name;
    if (oldTop != null) $('topicsNav').scrollTop += outlines[u - 1].getBoundingClientRect().top - oldTop;
    revealLesson();
  } else if (activeIndex >= 0)
    $('mobileLabel').textContent = 'Unit ' + (activeIndex + 1) + ' · ' + data[activeIndex][0];
}
