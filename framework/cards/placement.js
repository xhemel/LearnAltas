function challengeMarkup(q, s) {
  const labels = q.pairs.map((p) => p[0]);
  s.tokenOrder ??= shuffleIds(labels.map((_, i) => i));
  if (s.tokenOrder.join() === q.answer.join()) s.tokenOrder.reverse();
  const places = s.graded
    ? Array.isArray(s.pick)
      ? s.pick
      : previousPlacement(s.pick, q.answer.length)
    : (s.slots ??= Array(labels.length).fill(null));
  return `<div class="challenge">
 ${s.graded ? '' : `<div class="tokens">${s.tokenOrder.map((i) => `<button draggable="true" class="token" aria-pressed="${s.selected === i}" data-token="${i}">${esc(labels[i])}</button>`).join('')}</div>`}
 <div class="positions">${q.pairs
   .map((p, i) => {
     const a = places[i];
     return `<div class="targetRow"><button class="target ${s.graded ? (a === q.answer[i] ? 'good' : 'bad') : ''}" aria-label="Position ${i + 1} · ${esc(labels[a] || 'Empty')}" data-position="${i}" ${s.graded ? 'disabled' : ''}>${esc(labels[a] || 'Place here')}</button>
  <span>${esc(p[1])}${s.graded && a !== q.answer[i] ? `<strong>${esc(labels[q.answer[i]])}</strong>` : ''}</span></div>`;
   })
   .join('')}</div>
 ${s.graded ? '' : `<button class="primary checkPairs" ${places.includes(null) ? 'disabled' : ''}>Check answer</button>`}</div>`;
}
function bindChallenge(root, q, s, grade, track) {
  const wrapper = root.querySelector('.challenge'),
    tokens = [...wrapper.querySelectorAll('[data-token]')],
    rows = [...wrapper.querySelectorAll('[data-position]')];
  const check = wrapper.querySelector('.checkPairs');
  function paint() {
    for (const b of tokens) {
      const i = +b.dataset.token;
      b.setAttribute('aria-pressed', i === s.selected);
      b.classList.toggle('placed', s.slots.includes(i));
    }
    rows.forEach((b, i) => {
      b.textContent = q.pairs[s.slots[i]]?.[0] || 'Place here';
      b.setAttribute('aria-label', 'Position ' + (i + 1) + ' · ' + b.textContent);
    });
    check.disabled = s.slots.includes(null);
  }
  function assign(index, value) {
    const old = s.slots.indexOf(value);
    if (old >= 0) s.slots[old] = s.slots[index];
    s.slots[index] = value ?? null;
    s.selected = null;
    paint();
    track();
  }
  tokens.forEach((b) => {
    const i = +b.dataset.token;
    b.onclick = () => {
      s.selected = s.selected === i ? null : i;
      paint();
    };
    b.ondragstart = (e) => {
      e.dataTransfer.setData('text/plain', String(i));
      s.selected = i;
      paint();
    };
  });
  rows.forEach((b, i) => {
    b.onclick = () => assign(i, s.selected);
    b.ondragover = (e) => e.preventDefault();
    b.ondrop = (e) => {
      e.preventDefault();
      if (s.selected != null) assign(i, s.selected);
    };
  });
  check.onclick = () => {
    if (!s.slots.includes(null)) grade([...s.slots]);
  };
  paint();
}
// Legacy backups stored a zero-based permutation rank.
function previousPlacement(rank, count) {
  if (!Number.isInteger(rank) || rank < 0) return [];
  const remaining = Array.from({ length: count }, (_, i) => i),
    indices = [];
  for (let radix = 1; radix <= count; radix++) {
    indices.unshift(rank % radix);
    rank = Math.floor(rank / radix);
  }
  return rank ? [] : indices.map((i) => remaining.splice(i, 1)[0]);
}
