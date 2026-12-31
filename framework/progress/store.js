let serverSync = null,
  saved = {},
  frozen = false,
  revision = 0,
  storageOK = true,
  persistedText = null,
  writePending = false;
function storageProblem(text) {
  const warning = $('storageIssue');
  warning.hidden = false;
  warning.textContent = text + ' ';
  const button = document.createElement('button');
  button.textContent = 'Export progress';
  button.onclick = downloadBackup;
  warning.append(button);
}
try {
  const current = localStorage.getItem(progressSlot);
  const inherited = current === null && progressSlot !== studyKey ? localStorage.getItem(studyKey) : null;
  persistedText = current;
  saved = JSON.parse(current || inherited || '{}');
  if (
    !saved ||
    typeof saved !== 'object' ||
    Array.isArray(saved) ||
    (!saved.format && Object.keys(saved).length)
  )
    throw Error();
  if (saved.format) {
    const previous = saved.schema !== STATE_VERSION;
    saved = validateImport(saved);
    if (inherited !== null) {
      // Freeze the initial copy after validation. An older client can no
      // longer overwrite or downgrade subsequent study data on this origin.
      if (localStorage.getItem(progressSlot) !== null) throw Error();
      localStorage.setItem(progressSlot, inherited);
      persistedText = inherited;
    }
    if (previous) checkpoint('Before upgrade');
  }
  revision = saved.rev || 0;
} catch {
  saved = {};
  storageOK = false;
  storageProblem('Storage unavailable. This session is temporary.');
}
const flags = {},
  profile = {},
  attempts = new Map();
let zh = false;
const cardStates = new Map();
function hydrateStudy(value) {
  saved = value;
  revision = value.rev || 0;
  for (const key of ['starred', 'learned', 'queued']) {
    flags[key] = new Set((Array.isArray(saved[key]) ? saved[key] : []).filter((x) => wordIds.has(x)));
  }
  profile.last = topicIds.includes(saved.last) ? saved.last : null;
  for (const key of ['position', 'scores', 'notes', 'days', 'completed', 'read', 'cards'])
    profile[key] = saved[key] || {};
  profile.lastQuestion = saved.lastQuestion || null;
  profile.examRuns = saved.examRuns || [];
  profile.examSession = saved.examSession || null;
  cardStates.clear();
  zh = platform.languages.includes('zh') && (saved.language || platform.locale) === 'zh';
  attempts.clear();
  for (const [k, v] of Array.isArray(saved.errors) ? saved.errors : []) attempts.set(k, v);
}
hydrateStudy(saved);
function snapshot() {
  const keep = (object, kind) =>
    Object.fromEntries(Object.entries(object || {}).filter(([k]) => !kind.has(k)));
  const history = Object.fromEntries(
    Object.entries(progress).filter(([, p]) => p.passed.length || p.misses || p.review)
  );
  const preserved = Object.fromEntries(
    Object.entries(flags).map(([k, v]) => [k, [...v, ...(saved[k] || []).filter((x) => !wordIds.has(x))]])
  );
  return {
    ...saved,
    format: studyKey,
    schema: STATE_VERSION,
    rev: revision,
    language: zh ? 'zh' : 'en',
    ...profile,
    last: profile.last || saved.last || null,
    ...preserved,
    errors: [...attempts],
    schedule: { ...keep(saved.schedule, wordIds), ...schedule },
    progress: { ...keep(saved.progress, wordIds), ...history },
  };
}
function freezeWrites() {
  frozen = true;
  storageProblem('Progress changed in a different tab. Reload before continuing.');
}
function persist(value, currentStudy = false) {
  if (frozen || !storageOK) return false;
  try {
    if (localStorage.getItem(progressSlot) !== persistedText) {
      freezeWrites();
      return false;
    }
    value.rev = revision + 1;
    const encoded = JSON.stringify(value);
    localStorage.setItem(progressSlot, encoded);
    persistedText = encoded;
    revision = value.rev;
    const recovered = currentStudy && writePending;
    if (recovered) {
      writePending = false;
      $('storageIssue').hidden = true;
    }
    serverSync?.stored(recovered);
    return true;
  } catch {
    if (currentStudy) {
      writePending = true;
      serverSync?.blocked();
    }
    storageProblem('Progress could not be saved. Export before leaving or free space and try again.');
    return false;
  }
}
function saveStudy() {
  return persist(snapshot(), true);
}
// A browser may deliver an earlier page's events after a reload. Compare
// the live slot with the last value this page read or saved. This also
// notices two concurrent writers that chose the same revision number.
function checkOtherWriter() {
  if (frozen || !storageOK) return;
  try {
    if (localStorage.getItem(progressSlot) !== persistedText) freezeWrites();
  } catch {
    storageOK = false;
    storageProblem('Storage unavailable. This session is temporary.');
  }
}
window.addEventListener('storage', (event) => {
  if (event.key === null || event.key === progressSlot) checkOtherWriter();
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) checkOtherWriter();
});
function dayRecord() {
  return (profile.days[localDay()] ??= { ms: 0, terms: [], n: 0, right: 0 });
}
function countAttempt(correct) {
  const day = dayRecord();
  day.n++;
  if (correct) day.right++;
}
function recordVocab(i, correct, mode) {
  const day = dayRecord(),
    key = wordKey(i);
  if (!day.terms.includes(key)) day.terms.push(key);
  if (['meaning', 'term', 'context'].includes(mode)) countAttempt(correct);
}
function recordAnswer(key, selected, correct) {
  const surface = hubIs('mistakes')
    ? 'mistakes'
    : currentLesson
      ? 'lesson'
      : location.hash === '#exam'
        ? 'exam'
        : location.hash === '#practice/due'
          ? 'review'
          : location.hash.startsWith('#practice')
            ? 'practice'
            : 'home';
  profile.scores[key] = reviewService.answer(
    profile.scores[key],
    selected,
    correct,
    Date.now(),
    surface,
    bank.get(key)?.revision || 1
  );
  if (surface === 'practice') profile.lastQuestion = key;
  countAttempt(correct);
  const prev = attempts.get(key);
  if ((enabled.mistakes || prev) && (!correct || prev)) {
    attempts.delete(key);
    attempts.set(key, {
      last: correct ? prev.last : selected,
      count: (prev?.count || 0) + (correct ? 0 : 1),
      done: correct,
    });
  }
  saveStudy();
}
// Count visible study with a 90 s inactivity cutoff. Idle tabs never catch up.
let lastActivity = 0,
  lastTick = 0,
  dirty = false;
function tick(force = false) {
  const now = Date.now(),
    delta = Math.min(now, lastActivity + 90000) - lastTick;
  if (lastTick && delta > 0 && delta < 30000) {
    dayRecord().ms += delta;
    dirty = true;
  }
  lastTick = document.hidden ? 0 : now;
  if (force && dirty) {
    dirty = false;
    saveStudy();
  }
}
for (const name of ['pointerdown', 'keydown', 'wheel', 'touchmove']) {
  document.addEventListener(
    name,
    () => {
      if (!lastTick || Date.now() - lastActivity > 90000) lastTick = Date.now();
      lastActivity = Date.now();
    },
    { passive: true }
  );
}
document.addEventListener('visibilitychange', () => tick(true));
window.addEventListener('pagehide', () => {
  if (frozen || serverSync?.starting) return;
  tick();
  if (currentLesson) captureReading();
  if (dirty || currentLesson) saveStudy();
  serverSync?.flush();
});
setInterval(() => {
  tick(true);
  if (!$('dashboard').hidden) renderStats();
}, 10000);
function downloadFile(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
function downloadBackup() {
  tick();
  downloadFile(
    new Blob([JSON.stringify(snapshot())], { type: 'application/json' }),
    platform.name + '-' + new Date().toISOString().slice(0, 10) + '.json'
  );
}
function fromLegacy(input) {
  const old = input.profile;
  if (input.format !== backupFormat || input.schema !== 1 || old?.version !== 1 || !old.scores) throw Error();
  const out = {
    format: studyKey,
    language: 'en',
    last: byLesson.get(old.last)?.[0] || null,
    notes: {},
    completed: {},
    starred: [],
    queued: [],
    learned: [],
    progress: {},
    scores: {},
    errors: [],
  };
  for (const id of topicIds) {
    if (topics[id].lessons.every((ref) => old.done?.[ref])) out.completed[id] = true;
    const notes = topics[id].lessons
      .map((ref) => old.notes?.['lesson_' + ref])
      .filter((n) => typeof n === 'string' && n);
    if (notes.length) out.notes[id] = notes.join('\n\n').slice(0, 12000);
  }
  for (const i of allIds) {
    const key = wordKey(i),
      w = wordName(i);
    if (old.stars?.[w]) out.starred.push(key);
    const passed = [];
    for (const dim of [0, 1]) {
      const k = dim + '|' + w;
      if (old.scores[k]?.grade >= 2) passed.push(dim ? 'context' : 'meaning');
      if (old.pin?.[k] || old.cards?.[k] || (old.errors?.[k] && !old.errors[k].fixed)) out.queued.push(key);
    }
    if (passed.length) out.progress[key] = { passed };
  }
  out.queued = [...new Set(out.queued)];
  for (const [id, q] of bank) {
    const k = '4|' + (q.legacyKey || id);
    const s = old.scores[k],
      err = old.errors?.[k];
    if (s) out.scores[id] = { n: s.n, right: s.hit };
    if (err) out.errors.push([id, { count: err.tries || 1, last: null, done: !!err.fixed }]);
  }
  return out;
}
function dataPanel() {
  const box = $('transfer');
  box.innerHTML = `<div class="between"><h2 id="backupTitle">Study data</h2><button class="toolBtn" aria-label="Close">${ico('close')}</button></div>
 <p>Progress is stored in this browser. Export a backup before moving your file or changing devices.</p>
 <section><button class="link" id="backup">Export progress ${ico('arrow')}</button></section>
 <section><label class="link">Import backup <input type="file" accept=".json,application/json" id="importFile"></label>
 <p id="statusText" role="status"></p><button id="replace" class="primary" hidden>Replace local progress</button></section>`;
  box.querySelector('.toolBtn').onclick = () => box.close();
  $('backup').onclick = downloadBackup;
  const apply = $('replace'),
    status = $('statusText');
  $('importFile').onchange = async (e) => {
    const f = e.target.files[0];
    apply.hidden = true;
    if (!f) return;
    try {
      if (f.size > 180 * 1024 * 1024) throw Error();
      const raw = JSON.parse(await f.text()),
        legacy = raw.format === backupFormat;
      if (legacy && ![1, 2].includes(raw.schema)) throw Error('Unknown backup version');
      const incoming = validateImport(legacy ? (raw.schema === 1 ? fromLegacy(raw) : raw.study) : raw);
      status.textContent =
        (legacy && raw.schema === 1
          ? 'Version 1.x. Transfers matching lesson notes, completion, word flags, passed types and built-in question scores. Attachments, custom questions, schedules, exam history and old activity charts stay in your original backup. '
          : '') +
        `${incoming.learned.length} learned terms and ${incoming.errors.length} mistakes. This will replace progress in this browser. ${serverSync ? 'The change will also sync to this site. ' : ''} Export your current data first.`;
      apply.hidden = false;
      apply.onclick = () => replaceStudy(incoming);
    } catch {
      status.textContent = 'This file is not a valid study backup. Your progress is unchanged.';
    }
  };
  historyControls(box);
  serverSync?.mount(box);
  if (typeof mountCourseStorage === 'function') mountCourseStorage(box);
  box.showModal();
}
$('dataTools').onclick = dataPanel;
