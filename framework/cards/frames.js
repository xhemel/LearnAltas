// The controls and caption stay in the parent document so keyboard navigation,
// word lookup and the reader's typography are shared by every frame source.
function timeline(root, card, state, persist, change) {
  const frames = card.frames;
  const control = document.createElement('div');
  control.className = 'frameStepper';
  control.innerHTML = `<button class="link" aria-label="Previous step">←</button>
 <input type="range" aria-label="Figure step" min="0" max="${frames.length - 1}">
 <button class="link" aria-label="Next step">→</button>`;
  root.append(control);
  const [prev, next] = control.querySelectorAll('button'),
    slider = control.querySelector('input');
  const text = document.createElement('div');
  text.className = 'frameText';
  text.setAttribute('aria-live', 'polite');
  root.append(text);
  control.hidden = frames.length < 2;
  function caption(title, body) {
    text.innerHTML =
      (title ? '<h4>' + esc(title) + '</h4>' : '') +
      (body || '')
        .split('//')
        .filter(Boolean)
        .map((x) => '<p>' + esc(x) + '</p>')
        .join('');
    markTerms(text);
    if (state.pos >= 0) slider.setAttribute('aria-valuetext', title || `Step ${state.pos + 1}`);
  }
  function draw(i, save = true) {
    if (!frames[i]) i = 0;
    state.pos = i;
    slider.value = i;
    prev.disabled = i === 0;
    next.disabled = i === frames.length - 1;
    root.closest('.lessonCard').querySelector('.step').textContent = `Step ${i + 1} of ${frames.length}`;
    const frame = frames[i];
    caption(localized(frame.label), localized(frame.caption));
    change(i, frame);
    if (save) persist();
  }
  prev.onclick = () => draw(state.pos - 1);
  next.onclick = () => draw(state.pos + 1);
  slider.oninput = () => draw(+slider.value);
  let stop = () => {};
  if (card.type === 'animation' && frames.length > 1) {
    const play = document.createElement('button');
    play.className = 'link playSteps';
    play.textContent = 'Play';
    play.type = 'button';
    control.insertBefore(play, slider);
    let timer;
    stop = () => {
      clearInterval(timer);
      timer = null;
      play.textContent = 'Play';
      play.setAttribute('aria-pressed', 'false');
    };
    play.onclick = () => {
      if (timer) {
        stop();
        return;
      }
      stopPlayback();
      stopPlayback = stop;
      if (state.pos === frames.length - 1) draw(0);
      play.textContent = 'Pause';
      play.setAttribute('aria-pressed', 'true');
      timer = setInterval(() => {
        if (
          !root.isConnected ||
          document.hidden ||
          document.querySelector('dialog[open]') ||
          anchor ||
          state.pos >= frames.length - 1
        ) {
          stop();
          return;
        }
        draw(state.pos + 1);
        if (state.pos === frames.length - 1) stop();
      }, card.durationMs || 2600);
    };
    root.addEventListener(
      'click',
      (e) => {
        if (!play.contains(e.target)) stop();
      },
      true
    );
    root.addEventListener('input', stop, true);
  }
  draw(Number.isInteger(state.pos) ? state.pos : 0, false);
  return { caption, stop, draw };
}
cardRenderers.set('frames', (root, card, state, persist) => {
  const figure = document.createElement('div');
  figure.className = 'notesFigure';
  root.append(figure);
  return timeline(root, card, state, persist, (_, frame) => {
    figure.hidden = !frame.image;
    if (frame.image)
      figure.innerHTML = `<img alt="${esc(localized(frame.alt || frame.caption))}" src="${frame.image}">`;
  }).stop;
});
cardRenderers.set('model', (root, card, state, persist) => {
  const model = card.model,
    states = model.states;
  root.innerHTML = `<div class="modelFigure"><p class="modelPrompt">${esc(localized(card.prompt))}</p>
 <div class="modelArt"></div><div><div class="modelTools" role="group" aria-label="${esc(localized(card.prompt))}"></div>
 <p class="modelWhy" aria-live="polite"></p></div></div>`;
  const tools = root.querySelector('.modelTools'),
    caption = root.querySelector('.modelWhy');
  const labels = states.map((v) => localized(v.label)),
    min = model.min ?? 0,
    step = model.step ?? 1;
  const presets =
    model.control === 'range'
      ? model.presets || []
      : labels.map((label, i) => ({ label, value: min + i * step }));
  tools.innerHTML = presets
    .map((item, i) => `<button data-preset="${i}">${esc(localized(item.label))}</button>`)
    .join('');
  tools
    .querySelectorAll('button')
    .forEach((b, i) => (b.onclick = () => draw(Math.round((presets[i].value - min) / step), true)));
  if (model.control === 'range') {
    const axis = esc(localized(model.axis || 'Value'));
    tools.insertAdjacentHTML(
      'afterend',
      `<label class="modelDial"><span>${axis}</span><output></output>
   <input type="range" aria-label="${axis}" min="${min}" max="${min + (states.length - 1) * step}" step="${step}"></label>`
    );
    root.querySelector('input').oninput = (e) =>
      draw(Math.round((Number(e.target.value) - min) / step), true);
  }
  function draw(index, save) {
    if (!Number.isInteger(index) || !states[index]) index = 0;
    state.index = index;
    const item = states[index];
    root.querySelector('.modelArt').innerHTML =
      `<img alt="${esc(labels[index])}" src="${esc(localized(item.image))}">`;
    tools
      .querySelectorAll('button')
      .forEach((b, i) =>
        b.setAttribute('aria-pressed', String(Math.abs(presets[i].value - min - index * step) < 1e-9))
      );
    if (model.control === 'range') {
      root.querySelector('input').value = min + index * step;
      root.querySelector('input').setAttribute('aria-valuetext', labels[index]);
      root.querySelector('output').textContent = labels[index];
    }
    caption.textContent = localized(item.caption);
    markTerms(caption);
    if (save) persist();
  }
  draw(Number.isInteger(state.index) ? state.index : model.initial || 0, false);
  markTerms(root.querySelector('.modelPrompt'));
});
