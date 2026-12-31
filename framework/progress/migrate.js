// Schema 3 is additive. A transport envelope may have a different version.
const STATE_VERSION = 3;
const studyKey = platform.storageKey || platform.id + '.study';
// A host can run two reader generations on one origin. Keep portable
// backup identifiers independent from the browser storage slot.
const progressSlot = typeof localStudySlot === 'string' ? localStudySlot : studyKey;
const archiveKey = progressSlot + '.restore';
const badKeys = new Set(['__proto__', 'prototype', 'constructor']);
function safeTree(value, depth = 0) {
  if (depth > 40) throw Error('Progress is too deeply nested.');
  if (!value || typeof value !== 'object') return;
  for (const [key, item] of Object.entries(value)) {
    if (badKeys.has(key)) throw Error('Invalid progress key.');
    safeTree(item, depth + 1);
  }
}
function mappedKey(kind, key) {
  const table = data.aliases?.[kind] || {};
  const next = Object.hasOwn(table, key) ? table[key] : key;
  if (kind === 'term' && termIndex.has(next)) return wordKey(termIndex.get(next));
  return next;
}
function remap(value, kind) {
  const entries = Object.entries(value || {}).map(([k, v]) => [mappedKey(kind, k), v]);
  const result = Object.fromEntries(entries);
  if (Object.keys(result).length !== entries.length) throw Error('Overlapping progress identities.');
  return result;
}
function migrateRecord(p) {
  safeTree(p);
  if (typeof p !== 'object' || !p || Array.isArray(p) || (p.schema != null && ![2, 3].includes(p.schema)))
    throw Error('Unsupported progress version.');
  if (p.format !== studyKey && !platform.legacyKeys?.includes(p.format)) throw Error('Different platform.');
  const out = { ...p, schema: STATE_VERSION, format: studyKey };
  const lesson = (x) => mappedKey('lesson', x),
    term = (x) => mappedKey('term', x),
    question = (x) => mappedKey('question', x);
  if (p.last) out.last = lesson(p.last);
  if (p.lastQuestion) out.lastQuestion = question(p.lastQuestion);
  const ids = (a) => a.map(question);
  if (p.examRuns)
    out.examRuns = p.examRuns.map((r) => ({
      ...r,
      ...(r.items ? { items: ids(r.items) } : {}),
      ...(r.missed ? { missed: ids(r.missed) } : {}),
    }));
  if (p.examSession)
    out.examSession = {
      ...p.examSession,
      items: ids(p.examSession.items),
      answers: remap(p.examSession.answers, 'question'),
      revisions: remap(p.examSession.revisions, 'question'),
    };
  for (const k of ['notes', 'read', 'position', 'completed']) out[k] = remap(p[k], 'lesson');
  for (const k of ['schedule', 'progress']) out[k] = remap(p[k], 'term');
  for (const k of ['learned', 'queued', 'starred']) out[k] = [...new Set(p[k].map(term))];
  out.errors = p.errors.map(([key, value]) => [question(key), value]);
  out.cards = remap(p.cards, 'card');
  for (const [id, value] of Object.entries(out.cards)) {
    const q = value?.value?.question;
    if (q) out.cards[id] = { ...value, value: { ...value.value, question: question(q) } };
  }
  out.scores = remap(p.scores, 'question');
  out.days = Object.fromEntries(
    Object.entries(p.days || {}).map(([key, value]) => [key, { ...value, terms: value.terms.map(term) }])
  );
  // Old backups contain counts and the last wrong option, but no timestamps.
  // Keep these aggregates distinct from actual timestamped retrieval events.
  const errors = new Map(out.errors);
  for (const [key, score] of Object.entries(out.scores)) {
    if (score.history) continue;
    const missed = errors.get(key);
    out.scores[key] = {
      ...score,
      legacy: { n: score.n, right: score.right, lastWrong: missed?.last ?? null },
      history: [],
      wrongOptions: [],
      misses: score.n - score.right,
      streak: 0,
      delayedStreak: 0,
      corrected: missed ? !!missed.done : true,
      mastery: missed ? (missed.done ? 'corrected' : 'retry') : 'learning',
      step: 0,
      due: localDay() + Number(!missed || missed.done),
    };
  }
  return out;
}
function validateImport(value) {
  const test = (ok) => {
    if (!ok) throw Error('Invalid backup');
  };
  const int = (n) => Number.isSafeInteger(n) && n >= 0;
  const obj = (o) => o && typeof o === 'object' && !Array.isArray(o);
  const id = (s) =>
    typeof s === 'string' &&
    /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(s) &&
    !Object.hasOwn(Object.prototype, s);
  const fields = (o, valid) =>
    test(o === undefined || (obj(o) && Object.entries(o).every(([k, v]) => valid(k, v))));
  const word = (w) => typeof w === 'string' && w.length > 0 && w.length <= 256 && !badKeys.has(w);
  const selection = (s) =>
    s === null ||
    int(s) ||
    (typeof s === 'string' && s.length <= 160) ||
    (Array.isArray(s) && s.length <= 24 && s.every(int));
  const checkFlags = (a) => Array.isArray(a) && a.every(word);
  test(
    value && [value.learned, value.queued, value.starred].every(checkFlags) && Array.isArray(value.errors)
  );
  for (const field of [
    'days',
    'progress',
    'schedule',
    'notes',
    'position',
    'read',
    'completed',
    'cards',
    'scores',
  ]) {
    test(value[field] === undefined || obj(value[field]));
  }
  const p = migrateRecord(value);
  test(
    (p.rev == null || int(p.rev)) &&
      (!p.last || id(p.last)) &&
      (!p.lastQuestion || id(p.lastQuestion)) &&
      ['en', 'zh'].includes(p.language)
  );
  fields(p.notes, (k, v) => id(k) && typeof v === 'string' && v.length <= 12000);
  fields(p.completed, (k, v) => id(k) && typeof v === 'boolean');
  fields(p.read, (k, v) => id(k) && int(v) && v <= 100);
  fields(
    p.position,
    (k, v) => id(k) && obj(v) && int(v.index) && Number.isFinite(v.offset) && Math.abs(v.offset) < 100000
  );
  fields(p.schedule, (k, v) => word(k) && obj(v) && int(v.due) && int(v.step) && v.step < 64);
  const types = (v) => Array.isArray(v) && v.every((f) => ['meaning', 'term', 'context'].includes(f));
  fields(
    p.progress,
    (k, v) =>
      word(k) &&
      obj(v) &&
      types(v.passed) &&
      (!v.review || (obj(v.review) && types(v.review.plan) && types(v.review.passed)))
  );
  fields(
    p.scores,
    (k, v) =>
      id(k) &&
      obj(v) &&
      int(v.n) &&
      int(v.right) &&
      v.right <= v.n &&
      int(v.due) &&
      int(v.step) &&
      v.step < 64 &&
      int(v.streak) &&
      int(v.delayedStreak) &&
      int(v.misses) &&
      v.misses === v.n - v.right &&
      typeof v.corrected === 'boolean' &&
      Array.isArray(v.wrongOptions) &&
      v.wrongOptions.every(selection) &&
      Array.isArray(v.history) &&
      v.history.every(
        (a) =>
          obj(a) &&
          int(a.at) &&
          selection(a.selection) &&
          typeof a.correct === 'boolean' &&
          (a.delayed === undefined || typeof a.delayed === 'boolean') &&
          (a.revision === undefined || int(a.revision))
      ) &&
      (v.legacy == null ||
        (obj(v.legacy) && int(v.legacy.n) && int(v.legacy.right) && v.legacy.right <= v.legacy.n)) &&
      (v.lastAt == null || int(v.lastAt)) &&
      (v.correctedAt == null || int(v.correctedAt)) &&
      v.wrongOptions.length === v.history.filter((a) => !a.correct).length &&
      ['retry', 'learning', 'retaining', 'corrected', 'mastered'].includes(v.mastery) &&
      v.history.length + (v.legacy?.n || 0) === v.n &&
      v.history.filter((a) => a.correct).length + (v.legacy?.right || 0) === v.right
  );
  fields(
    p.days,
    (k, v) =>
      /^\d+$/.test(k) &&
      obj(v) &&
      int(v.ms) &&
      checkFlags(v.terms) &&
      int(v.n) &&
      int(v.right) &&
      v.right <= v.n
  );
  const validState = (state) =>
    obj(state) &&
    JSON.stringify(state).length <= 65536 &&
    (state.pos == null || int(state.pos)) &&
    (state.index == null || int(state.index)) &&
    (state.question == null || id(state.question)) &&
    (state.custom == null || obj(state.custom)) &&
    (state.response == null ||
      (obj(state.response) &&
        ['tokenOrder', 'slots'].every(
          (k) =>
            state.response[k] == null ||
            (Array.isArray(state.response[k]) &&
              state.response[k].length <= 24 &&
              state.response[k].every((x) => int(x) || x === null))
        )));
  fields(
    p.cards,
    (k, v) =>
      (id(k) || (k.startsWith('inline-') && id(k.slice(7)))) &&
      obj(v) &&
      int(v.version) &&
      validState(v.value)
  );
  test(
    p.errors.every(
      ([key, v]) => id(key) && obj(v) && int(v.count) && typeof v.done === 'boolean' && selection(v.last)
    )
  );
  test(new Set(p.errors.map(([k]) => k)).size === p.errors.length);
  const ids = (a) => Array.isArray(a) && a.every(id) && a.length === new Set(a).size;
  if (p.examRuns)
    test(
      Array.isArray(p.examRuns) &&
        p.examRuns.every(
          (r) =>
            int(r.at) &&
            int(r.total) &&
            int(r.right) &&
            r.right <= r.total &&
            (!r.items || (ids(r.items) && r.items.length === r.total)) &&
            (!r.missed || (ids(r.missed) && r.missed.length === r.total - r.right))
        )
    );
  if (p.examSession) {
    const e = p.examSession;
    test(
      ids(e.items) &&
        e.items.length &&
        validState(e.state) &&
        int(e.state.pos) &&
        e.state.pos < e.items.length &&
        obj(e.answers)
    );
    fields(e.answers, (k, v) => e.items.includes(k) && typeof v === 'boolean');
    fields(e.revisions, (k, v) => e.items.includes(k) && int(v));
  }
  return p;
}
function archiveRecords() {
  try {
    const list = JSON.parse(localStorage.getItem(archiveKey) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
function checkpoint(reason) {
  try {
    const current = localStorage.getItem(progressSlot);
    if (!current) return;
    const data = JSON.parse(current);
    if (data.format !== studyKey) return;
    const records = [{ reason, at: Date.now(), data }, ...archiveRecords()].slice(0, 3);
    while (records.length) {
      try {
        localStorage.setItem(archiveKey, JSON.stringify(records));
        return true;
      } catch {
        records.pop();
      }
    }
  } catch {}
  return false;
}
function historyControls(box) {
  const area = document.createElement('section'),
    save = document.createElement('button');
  save.className = 'link';
  save.textContent = 'Save local version';
  save.onclick = () => {
    if (!saveStudy() || !checkpoint('Manual save')) {
      $('statusText').textContent = 'Version not saved. Export your current progress before leaving.';
      storageProblem('Version could not be saved. Export a backup.');
      return;
    }
    $('statusText').textContent = 'Version saved on this device.';
    historyControls(box);
  };
  area.id = 'localVersions';
  area.append(save);
  const list = document.createElement('details');
  list.innerHTML = '<summary>Previous local versions</summary>';
  for (const row of archiveRecords()) {
    const b = document.createElement('button');
    b.className = 'link';
    b.textContent = 'Restore · ' + new Date(row.at).toLocaleString('en-US') + ' · ' + row.reason;
    b.onclick = () => {
      const apply = $('replace');
      try {
        const p = validateImport(row.data);
        $('statusText').textContent =
          'Restore this saved version? This replaces the current progress' +
          (serverSync ? ' and syncs to this site.' : '.');
        apply.hidden = false;
        apply.onclick = () => replaceStudy(p);
        apply.focus();
      } catch {
        $('statusText').textContent = 'This version is unreadable. Your progress is unchanged.';
        apply.hidden = true;
      }
    };
    list.append(b);
  }
  if (list.querySelector('button')) area.append(list);
  if ($('localVersions')) $('localVersions').replaceWith(area);
  else box.append(area);
}
function replaceStudy(incoming) {
  if (writePending || !storageOK || frozen) {
    $('statusText').textContent = 'Export your unsaved progress before reloading to restore a version.';
    return;
  }
  checkpoint('Before restore');
  if (persist(incoming)) {
    frozen = true;
    location.reload();
  } else $('statusText').textContent = 'Could not replace data. Export and reload.';
}
