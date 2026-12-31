// Calendar days avoid 23/25 hour errors at daylight-saving transitions.
// A same-day correction closes a mistake. Only later retrievals advance the ladder.
function localDay(time = Date.now()) {
  const d = new Date(time);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
}
function createReviewService(options = {}) {
  const terms = Object.freeze(options.terms || [1, 3, 7, 14, 30]);
  const questions = Object.freeze(options.questions || [1, 3, 7, 14, 30, 60]);
  function advance(previous, correct, intervals, today = localDay()) {
    if (correct && previous?.due > today) return { step: previous.step, due: previous.due };
    const step = correct && previous ? Math.min(intervals.length - 1, previous.step + 1) : 0;
    return { step, due: today + intervals[step] };
  }
  function answer(previous, selection, correct, time = Date.now(), source = 'practice', revision = 1) {
    const day = localDay(time);
    const old = previous || {},
      correcting = old.corrected === false;
    const delayed = !!(
      correct &&
      !correcting &&
      old.due != null &&
      old.due <= day &&
      old.lastAt != null &&
      localDay(old.lastAt) < day
    );
    const next = correct
      ? advance(correcting ? null : old.due != null ? old : null, true, questions, day)
      : { step: 0, due: day };
    const delayedStreak = correct ? (old.delayedStreak || 0) + Number(delayed) : 0;
    const right = (old.right || 0) + Number(correct),
      n = (old.n || 0) + 1,
      misses = n - right;
    const mastery = !correct
      ? 'retry'
      : delayedStreak >= 3
        ? 'mastered'
        : delayedStreak
          ? 'retaining'
          : misses
            ? 'corrected'
            : 'learning';
    const event = { at: time, selection, correct, delayed, source, revision };
    return {
      ...old,
      ...next,
      n,
      right,
      misses,
      lastAt: time,
      lastSelection: selection,
      history: [...(old.history || []), event],
      wrongOptions: correct ? old.wrongOptions || [] : [...(old.wrongOptions || []), selection],
      corrected: correct,
      correctedAt: correct && correcting ? time : correct ? old.correctedAt : null,
      streak: correct ? (old.streak || 0) + 1 : 0,
      delayedStreak,
      mastery,
    };
  }
  function due(scores, allowed, today = localDay()) {
    return allowed
      .filter((key) => scores[key]?.due <= today)
      .sort((a, b) => scores[a].due - scores[b].due || (scores[a].lastAt || 0) - (scores[b].lastAt || 0));
  }
  function isVariant(a, b) {
    return !!a?.id && !!b?.id && a.id !== b.id && (a.variantOf || a.id) === (b.variantOf || b.id);
  }
  // Banks are immutable within an edition. Index each bank only once so
  // opening a long notebook does not scan every question for every row.
  const indexes = new WeakMap();
  function variant(key, questions, scores) {
    const q = questions.get(key);
    if (!q) return null;
    let catalog = indexes.get(questions);
    if (!catalog || catalog.size !== questions.size) {
      const tags = new Map();
      for (const [id, item] of questions) {
        if (item.scope === 'embedded') continue;
        for (const tag of item.concepts) {
          if (!tags.has(tag)) tags.set(tag, []);
          tags.get(tag).push(id);
        }
      }
      catalog = { tags, size: questions.size };
      indexes.set(questions, catalog);
    }
    const candidates = new Set(q.concepts.flatMap((tag) => catalog.tags.get(tag) || []));
    let best = null,
      priority = -1,
      overlap = -1,
      tried = Infinity;
    for (const id of candidates) {
      const v = questions.get(id);
      if (id === key || v.prompt === q.prompt) continue;
      const direct = Number((v.variantOf || id) === (q.variantOf || key));
      const shared =
        v.concepts.filter((k) => q.concepts.includes(k)).length +
        Number(v.concepts[0] === q.concepts[0]) +
        Number(v.lessons?.some((k) => q.lessons?.includes(k))) * 2;
      const n = scores[id]?.n || 0;
      if (
        direct > priority ||
        (direct === priority && (shared > overlap || (shared === overlap && n < tried)))
      ) {
        best = id;
        priority = direct;
        overlap = shared;
        tried = n;
      }
    }
    return best;
  }
  return Object.freeze({ advance, terms, questions, answer, due, isVariant, variant });
}
const reviewService = createReviewService(platform.scheduler);
function dueQuestions() {
  return enabled.questions ? reviewService.due(profile.scores, [...bank.keys()]) : [];
}
