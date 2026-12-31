// All user-supplied code runs in a separate opaque origin. A MessagePort is
// transferred only to this instance, never shared between cards or lessons.
cardRenderers.set('custom', (root, card, state, persist) => {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('referrerpolicy', 'no-referrer');
  frame.setAttribute(
    'allow',
    "camera 'none'; microphone 'none'; geolocation 'none'; fullscreen 'none'; clipboard-read 'none'; clipboard-write 'none'"
  );
  frame.title = localized(card.title);
  frame.className = 'customCard';
  let disposed = false,
    started = false,
    ready = false;
  const channel = new MessageChannel(),
    port = channel.port1;
  const send = (kind, detail) => port.postMessage({ kind, detail });
  const controls = card.frames?.length
    ? timeline(root, card, state, persist, (i) => {
        if (ready) send('frame', i);
      })
    : null;
  const items = {},
    termLabels = {};
  if (enabled.vocabulary)
    for (const key of card.terms || []) {
      const term = termById.get(key);
      if (term) termLabels[key] = [term.name, ...term.aliases];
    }
  let proxy;
  function lookup(detail) {
    if (
      !detail ||
      !Object.hasOwn(termLabels, detail.id) ||
      ![detail.left, detail.top, detail.width, detail.height].every(Number.isFinite)
    )
      return;
    const box = frame.getBoundingClientRect();
    if (detail.left < 0 || detail.top < 0 || detail.left > box.width || detail.top > box.height) return;
    proxy?.remove();
    proxy = document.createElement('button');
    proxy.className = 'gloss frameAnchor';
    proxy.tabIndex = -1;
    proxy.setAttribute('aria-hidden', 'true');
    proxy.dataset.key = wordKey(termIndex.get(detail.id));
    const bounds = root.getBoundingClientRect();
    Object.assign(proxy.style, {
      top: box.top - bounds.top + detail.top + 'px',
      left: box.left - bounds.left + detail.left + 'px',
      width: Math.min(box.width - detail.left, detail.width) + 'px',
      height: Math.min(box.height - detail.top, detail.height) + 'px',
    });
    root.append(proxy);
    proxy.click();
  }
  for (const id of card.items || []) {
    const q = question(id);
    items[id] = {
      id,
      prompt: q.q,
      type: q.type,
      options: q.options,
      labels: q.labels,
      slots: q.slots,
      stimulus: q.stimulus,
      table: q.table,
    };
  }
  const libs = (card.libraries || []).map((k) => data.libraries[k]);
  const failure = () => {
    if (disposed) return;
    frame.hidden = true;
    let hint = root.querySelector('.unavailable');
    if (!hint) {
      hint = document.createElement('p');
      hint.className = 'unavailable';
      root.prepend(hint);
    }
    hint.textContent = 'This interactive activity could not load. You can continue reading.';
  };
  let lastSave = 0,
    flush = 0;
  function save() {
    clearTimeout(flush);
    flush = 0;
    lastSave = Date.now();
    persist();
  }
  function acceptMessage({ data: message }) {
    if (disposed || !root.isConnected || !message) return;
    const { kind, detail } = message;
    if (kind === 'ready') {
      ready = true;
      frame.dataset.ready = 'true';
      clearTimeout(timer);
      if (controls && frame.dataset.pos !== String(state.pos)) send('frame', state.pos);
    } else if (kind === 'resize' && Number.isFinite(detail)) {
      frame.style.height = Math.min(3200, Math.max(42, Math.ceil(detail))) + 'px';
    } else if (kind === 'save') {
      if (!detail || typeof detail !== 'object' || Array.isArray(detail)) return;
      try {
        const raw = JSON.stringify(detail);
        if (raw.length > 60000) return;
        const value = JSON.parse(raw);
        safeTree(value);
        state.custom = value;
        if (Date.now() - lastSave > 150) save();
        else {
          // Keep snapshots current even when a slider or a quick answer is
          // followed by pagehide before the trailing disk write.
          persist(true);
          if (!flush) flush = setTimeout(save, 160);
        }
      } catch {}
    } else if (kind === 'lookup') {
      lookup(detail);
    } else if (
      kind === 'caption' &&
      controls &&
      typeof detail?.title === 'string' &&
      typeof detail.body === 'string'
    ) {
      controls.caption(detail.title.slice(0, 400), detail.body.slice(0, 16000));
    } else if (
      kind === 'seek' &&
      controls &&
      Number.isInteger(detail) &&
      card.frames[detail] &&
      detail !== state.pos
    ) {
      controls.draw(detail);
    } else if (kind === 'status' && typeof detail === 'string') {
      root.closest('.lessonCard').querySelector('.step').textContent = detail.slice(0, 80);
    } else if (kind === 'submit' && Number.isInteger(detail?.token) && typeof detail.id === 'string') {
      const { id, selection, token } = detail;
      if (!Object.hasOwn(items, id) || !validSelection(question(id), selection)) {
        send('result', { failed: true, token });
        return;
      }
      const { correct } = scoreQuestion(id, selection);
      const q = question(id);
      send('result', { token, correct, answer: q.answer, explanation: q.why });
    } else if (kind === 'error') failure();
  }
  port.onmessage = acceptMessage;
  const timer = setTimeout(() => {
    if (!ready) failure();
  }, 20000);
  frame.onload = () => {
    if (disposed || started) return;
    started = true;
    const shared = (type) =>
      libs
        .filter((item) => item.type === type)
        .map((item) => item.text)
        .join('\n');
    frame.dataset.pos = String(state.pos);
    const input = {
      format: 'learn-card/1',
      language: zh ? 'zh' : 'en',
      position: state.pos || 0,
      params: card.params || {},
      capabilities: {
        questions: Object.keys(items).length > 0,
        mistakes: !!enabled.mistakes && Object.keys(items).length > 0,
        vocabulary: Object.keys(termLabels).length > 0,
      },
      state: state.custom || {},
      items,
      terms: termLabels,
      assets: card.resources || {},
      style: shared('text/css') + '\n' + (card.css || ''),
      code: shared('text/javascript') + '\n' + card.script,
    };
    frame.contentWindow.postMessage(input, '*', [channel.port2]);
  };
  if (typeof cardFrameURL === 'string') frame.src = cardFrameURL;
  else frame.srcdoc = CARD_FRAME;
  root.prepend(frame);
  return () => {
    if (flush) save();
    clearTimeout(timer);
    disposed = true;
    port.close();
    controls?.stop();
  };
});
