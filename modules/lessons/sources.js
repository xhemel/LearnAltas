let pdfEngine = null,
  docPromises = new Map();
function pdfAPI() {
  if (!pdfEngine)
    pdfEngine = import(resource('pdf', 'text/javascript')).then((m) => {
      m.GlobalWorkerOptions.workerSrc = resource('worker', 'text/javascript');

      // In a local file, PDF.js normally starts a wrapper that imports a second
      // blob URL. Some engines reject that nested import on opaque file origins.
      // Start the bundled worker directly and wait for PDF.js to announce readiness.
      // We own one port for the page. Each document destroys its own transport.
      if (location.protocol === 'file:')
        return (async () => {
          const src = m.GlobalWorkerOptions.workerSrc;
          let port;
          try {
            port = new Worker(src, { type: 'module' });
            await new Promise((resolve, reject) => {
              const stop = () => {
                clearTimeout(timer);
                port.removeEventListener('message', ready);
                port.removeEventListener('error', fail);
              };
              function ready(e) {
                if (e.data?.action !== 'ready') return;
                stop();
                resolve();
              }
              function fail() {
                stop();
                reject(new Error('PDF worker unavailable'));
              }
              const timer = setTimeout(fail, 4500);
              port.addEventListener('message', ready);
              port.addEventListener('error', fail);
            });
            const worker = new m.PDFWorker({ port, verbosity: 0 });
            return { getDocument: (options) => m.getDocument({ ...options, worker }) };
          } catch {
            port?.terminate();
            // Use the built-in local decoder on the main thread if workers are disabled.
            await import(src);
            return m;
          }
        })();
      return m;
    });
  return pdfEngine;
}
async function openPDF(a) {
  const pdf = await pdfAPI();
  const task = pdf.getDocument({
    data: a,
    useSystemFonts: true,
    isEvalSupported: false,
    enableScripting: false,
    useWasm: false,
    stopAtErrors: false,
    verbosity: 0,
  });
  try {
    return await task.promise;
  } catch (err) {
    await task.destroy().catch(() => {});
    throw err;
  }
}
// In the bundled PDF.js 6 the loading task owns the worker.
const closePDF = (doc) => doc.loadingTask.destroy();
// Evict workers as well as document data, but let visible, in-flight pages
// finish. Entries are retired by object identity, including after a restore.
function retirePDF(record) {
  record.retired = true;
  if (!record.refs && !record.closing) {
    record.closing = true;
    record.ready.then(closePDF).catch(() => {});
  }
}
function clearBooks() {
  for (const v of docPromises.values()) retirePDF(v);
  docPromises.clear();
}
function borrowPDF(k) {
  let rec = docPromises.get(k);
  if (rec) docPromises.delete(k);
  else {
    rec = { refs: 0, retired: false, closing: false };
    rec.ready = sourceBytes(k)
      .then(openPDF)
      .catch((e) => {
        if (docPromises.get(k) === rec) docPromises.delete(k);
        throw e;
      });
  }
  rec.refs++;
  docPromises.set(k, rec);
  while (docPromises.size > 4) {
    const [old, doc] = docPromises.entries().next().value;
    docPromises.delete(old);
    retirePDF(doc);
  }
  return rec;
}
async function drawPage(el) {
  const item = borrowPDF(el.dataset.pdf);
  try {
    const pdf = await item.ready;
    if (!el.isConnected) return;
    const p = await pdf.getPage(+el.dataset.page);
    const v = p.getViewport({ scale: 1 });
    const target = el.dataset.big
      ? Math.min(3600, Math.max(1150, el.parentNode.clientWidth * Math.min(2, devicePixelRatio || 1)))
      : Math.min(880, Math.max(420, el.parentNode.clientWidth * 1.8));
    // Course figures may select a rectangle in page coordinates. Crop at
    // render time to keep the same original in the reader and the lab.
    const [x, y, w, h] = el.dataset.box ? el.dataset.box.split(',').map(Number) : [0, 0, v.width, v.height];
    if (!(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= v.width + 0.01 && y + h <= v.height + 0.01))
      throw Error('超出原图范围');
    const scale = target / w;
    const vp = p.getViewport({ scale, offsetX: -x * scale, offsetY: -y * scale });
    el.width = Math.round(w * scale);
    el.height = Math.round(h * scale);
    await p.render({ canvasContext: el.getContext('2d'), viewport: vp, background: 'white' }).promise;
    el.classList.add('loaded');
    el.parentNode.classList.add('ready');
  } finally {
    if (--item.refs === 0 && item.retired) retirePDF(item);
  }
}
const docLabel = (d) => esc(data.docs[d].label);
function sourceButton(ref) {
  if (!ref) return '';
  if (ref.length === 2)
    return `<a class="source" target="_blank" rel="noopener noreferrer" href="${esc(ref[1])}">${esc(ref[0])} ↗</a>`;
  const [d, p, e] = ref;
  if (!data.docs?.[d]) {
    if (!data.sourceLabels?.[d]) return '';
    return `<small class="printSource" lang="en">${esc(data.sourceLabels[d])} · p. ${p}${e && e !== p ? '–' + e : ''}</small>`;
  }
  return `<button class="source" data-source="${d}:${p}" lang="en" aria-label="Open ${docLabel(d)}, page ${p}">${ico('book')} ${docLabel(d)} · p. ${p}${e && e !== p ? '–' + e : ''}</button>`;
}
const material = $('material');
function openPage(d, p) {
  const doc = data.docs[d],
    n = doc.pages;
  const guide = data.figures[d + ':' + p];
  const corrections = data.corrections.filter((c) => c.ref[0] === d && c.ref[1] <= p && c.ref[2] >= p);
  material.innerHTML = `<div class="between"><h2 id="bookTitle">${docLabel(d)}</h2><button class="toolBtn" aria-label="Close source">${ico('close')}</button></div>
 <div class="between pager"><button class="link" ${p <= 1 ? 'disabled' : ''}>← Previous</button>
 <label>Page <input type="number" value="${p}" min="1" max="${n}"> / ${n}</label>
 <button class="link" ${p === n ? 'disabled' : ''}>Next →</button></div>
 <div class="paper"><small>Opening page…</small><canvas aria-label="${docLabel(d)} · Page ${p}" data-big="1" data-pdf="${d}" data-page="${p}"></canvas></div>
 ${guide ? `<details><summary>Check your understanding</summary><p lang="zh-CN">${esc(guide.q)}</p><details><summary>Show answer</summary><p lang="zh-CN">${esc(guide.a)}</p></details></details>` : ''}
 ${corrections.map((c) => `<details open><summary>Source note · ${esc(c.title)}</summary><p lang="zh-CN">${esc(c.text)}</p><a target="_blank" rel="noopener noreferrer" href="${esc(c.url)}">${esc(c.check)} ↗</a></details>`).join('')}
 <button class="link download">Download PDF ${ico('arrow')}</button>`;
  if (!material.open) material.showModal();
  material.scrollTop = 0;
  material.querySelector('.toolBtn').onclick = () => material.close();
  const [prev, next] = material.querySelectorAll('.pager button');
  prev.onclick = () => openPage(d, p - 1);
  next.onclick = () => openPage(d, p + 1);
  const input = material.querySelector('input');
  input.onchange = () => {
    if (input.value && input.validity.valid) openPage(d, +input.value);
    else input.value = p;
  };
  input.onkeydown = (e) => {
    if (e.key === 'Enter') input.blur();
  };
  material.querySelector('.download').onclick = () => downloadMaterial(d, doc);
  const canvas = material.querySelector('canvas'),
    status = canvas.previousElementSibling;
  drawPage(canvas)
    .then(() => status.remove())
    .catch(() => (status.textContent = 'Preview unavailable. Use Download PDF below.'));
}
document.addEventListener('click', (event) => {
  const cite = event.target.closest('[data-citation]');
  if (cite) {
    const item = cite.dataset.termRef
      ? termById.get(cite.dataset.termRef)
      : lessons[cite.dataset.lessonRef || currentLesson];
    const r = item?.refs[cite.dataset.citation];
    if (r?.length === 3 && data.docs?.[r[0]]) openPage(r[0], r[1]);
    else if (r?.length === 2) window.open(r[1], '_blank', 'noopener,noreferrer');
    return;
  }
  const b = event.target.closest('button[data-source]');
  if (!b) return;
  const [d, p] = b.dataset.source.split(':');
  openPage(d, Number(p));
});
for (const modal of [material, $('transfer')])
  modal.addEventListener('click', (e) => {
    const r = modal.getBoundingClientRect();
    if (
      e.target === modal &&
      (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
    )
      modal.close();
  });
