// A card renderer never owns the study record or page navigation.
const cardRenderers = new Map(),
  cardCleanup = new Map();
let stopPlayback = () => {};
function disposeCards(area) {
  for (const [el, dispose] of cardCleanup) {
    if (!el.isConnected || area?.contains(el)) {
      dispose();
      cardCleanup.delete(el);
    }
  }
}
function cardState(card) {
  const key = card.id,
    version = card.stateVersion || card.revision || 1;
  const prior = profile.cards[key];
  if (!cardStates.has(key))
    cardStates.set(key, prior?.version === version ? structuredClone(prior.value) : {});
  return cardStates.get(key);
}
function saveCard(card, value, defer = false) {
  safeTree(value);
  const raw = JSON.stringify(value);
  if (raw.length > 65536) return false;
  profile.cards[card.id] = { version: card.stateVersion || card.revision || 1, value: JSON.parse(raw) };
  return defer || saveStudy();
}
function mountCard(slot, card, instance, append = false) {
  const render = cardRenderers.get(card.mode),
    interactive = card.mode !== 'practice';
  if (!render) throw Error('Unknown card renderer ' + card.mode);
  if (!append) disposeCards(slot);
  const el = document.createElement('section');
  const name = document.getElementById(card.id) ? 'slot-' + card.id + '-' + slot.dataset.cardSlot : card.id;
  el.id = name;
  el.className = 'card lessonCard ' + (interactive ? 'interactive' : 'question');
  el.dataset.type = card.type;
  el.dataset.kind = card.mode;
  el.dataset.cardId = card.id;
  el.setAttribute('aria-labelledby', name + '-title');
  el.innerHTML = `<div class="labHeading"><span class="labType" title="${interactive ? 'Interactive' : 'Question'}">${ico(interactive ? 'sliders' : 'note')}</span>
  <h2 class="labTitle" id="${name}-title">${esc(localized(card.title))}</h2><span class="step"></span></div><div class="cardContent cardBody"></div>`;
  if (append) slot.append(el);
  else slot.replaceChildren(el);
  const state = instance || cardState(card);
  const persist = (defer = false) => (instance ? card.change?.(state) : saveCard(card, state, defer));
  const cleanup = render(el.querySelector('.cardContent'), card, state, persist);
  if (typeof cleanup === 'function') cardCleanup.set(el, cleanup);
  return el;
}
function questionCard(key) {
  const item = bank.get(key);
  return {
    mode: 'practice',
    id: 'inline-' + key,
    type: item.type,
    title: 'Try it yourself',
    items: [key],
    revision: item.revision || 1,
  };
}
cardRenderers.set('practice', (root, card, state, persist) => {
  const { items } = card;
  if (!Number.isSafeInteger(state.pos) || !items[state.pos]) state.pos = 0;
  state.response ??= {};
  function draw() {
    const key = items[state.pos],
      q = question(key),
      more = state.pos + 1 < items.length;
    if (state.question !== key || state.revision !== (q.revision || 1)) {
      state.question = key;
      state.response = {};
      state.revision = q.revision || 1;
    }
    const s = state.response;
    root.dataset.ref = q.lesson;
    root.closest('.lessonCard').querySelector('.step').textContent =
      `Question ${state.pos + 1} of ${items.length}`;
    root.innerHTML =
      questionIntro(q) +
      responseMarkup(q, s, 'card') +
      `<div role="status">${feedbackFor(key, s)}</div>
  ${s.graded ? `<div class="cardFoot">${root.closest('#practice') ? topicLink(q.lesson) : ''}<button class="${more ? 'primary' : 'link restart'}">${more ? 'Next question' : card.end ? 'Finish' : 'Start over'} ${ico(more ? 'arrow' : 'again')}</button></div>${card.review ? reviewNote(key) : ''}` : ''}`;
    root.querySelectorAll('.stimulus,.cardPrompt,.reason,.examGuide p').forEach(markTerms);
    bindResponse(
      root,
      key,
      s,
      () => {
        card.scored?.(key, s);
        persist();
        draw();
        nextFocus(root, '.cardFoot button');
      },
      persist
    );
    if (s.graded)
      root.querySelector('.cardFoot button').onclick = () => {
        if (!more && card.end) {
          card.end();
          return;
        }
        state.pos = more ? state.pos + 1 : 0;
        state.response = {};
        state.question = items[state.pos];
        card.move?.(items[state.pos]);
        draw();
        persist();
        root.querySelector('.cardPrompt').focus({ preventScroll: true });
        if (root.getBoundingClientRect().top < 150)
          root.closest('.lessonCard').scrollIntoView({ block: 'start', behavior: 'instant' });
      };
  }
  draw();
});
