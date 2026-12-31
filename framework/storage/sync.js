// A single owner per entry point. Snapshot revisions belong to one browser.
// A server head is an opaque, compare-and-swap token and never a timestamp.
serverSync = (() => {
  const metadataKey = distribution.syncKey || studyKey + '.sync',
    legacyKey = distribution.legacyKey || studyKey + '.legacy';
  const maxFile = 180 * 1024 * 1024,
    maxTransfer = 64 * 1024 * 1024;
  let starting = true,
    applying = false,
    task = null,
    timer = 0,
    conflict = null;
  let status = 'busy',
    message = '',
    meta = { head: '0', rev: 0, at: 0 },
    cached = null;
  const validHead = (h) => typeof h === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(h);
  const checked = (v, why = 'Invalid progress response. No records were replaced.') => {
    if (!v) throw Error(why);
  };
  const stale = 'Another device has saved progress. Choose which version to keep.';
  const changed = 'Your local progress changed. Check both copies again.';
  const labels = {
    ready: 'Synced',
    local: 'Saved on this device',
    waiting: 'Waiting to sync',
    busy: 'Syncing…',
    conflict: 'Two versions found',
    offline: 'Sync paused',
  };
  const alertBox = document.createElement('div');
  alertBox.id = 'syncAlert';
  alertBox.hidden = true;
  alertBox.setAttribute('role', 'status');
  document.querySelector('header').after(alertBox);
  function action(parent, label, id, handler) {
    const button = document.createElement('button');
    button.className = 'link';
    button.textContent = label;
    if (id) button.id = id;
    button.onclick = handler;
    parent.append(button);
    return button;
  }
  function setStatus(state, note = '') {
    status = state;
    message = note;
    const problem = state === 'offline' || state === 'conflict';
    if (problem && !frozen) {
      alertBox.replaceChildren(document.createTextNode(note + ' '));
      const open = action(alertBox, 'Study data', 'syncDetails', () => {
        if (!$('transfer').open) dataPanel();
      });
      open.className = '';
    }
    alertBox.hidden = !problem || frozen;
    paint();
  }
  const when = (at) => new Date(at).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' });
  function blocked() {
    clearTimeout(timer);
    if (status === 'conflict') return;
    setStatus('offline', 'Device storage full or unavailable. Export your progress now.');
  }
  function localCopy() {
    checked(!writePending, 'Export unsaved progress before syncing.');
    checked(storageOK && !frozen, 'Reload to resume syncing.');
    const current = localStorage.getItem(progressSlot);
    if (current !== persistedText) {
      freezeWrites();
      throw Error(changed);
    }
    return JSON.parse(current || 'null');
  }
  function saveHead(head, rev, at, hasArchive = false) {
    localCopy();
    const next = { head, rev, at, hasArchive };
    localStorage.setItem(metadataKey, JSON.stringify(next));
    meta = next;
  }
  function markConflict(remote, why = stale) {
    conflict = remote;
    setStatus('conflict', why);
  }
  function statusError(err) {
    if (err.name === 'ConflictError') return markConflict(null);
    setStatus(
      'offline',
      err.name === 'Error' && err.message.length < 128
        ? err.message
        : 'Could not reach this site. Your device copy is safe.'
    );
  }
  async function request(path = '', opts = {}) {
    const ctrl = new AbortController(),
      cancel = setTimeout(() => ctrl.abort(), opts.method ? 90000 : starting ? 10000 : 25000);
    try {
      const r = await fetch('/api/progress' + path, {
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        ...opts,
        signal: ctrl.signal,
      });
      if (r.status === 409) {
        const e = Error(stale);
        e.name = 'ConflictError';
        throw e;
      }
      if (r.status === 401 || r.status === 403)
        throw Error('Reopen this site and sign in or pair this device again.');
      if (r.status === 413) throw Error('Backup exceeds the sync limit. Export a local copy.');
      checked(r.ok, 'Cannot read or save site progress. Try syncing again.');
      const source = r.headers.get(syncPrefix + '-Format');
      if (!source) return await r.json();
      checked(['json', 'gzip'].includes(source) && r.body);
      if (source === 'gzip')
        checked(
          typeof DecompressionStream !== 'undefined',
          'A browser with gzip support is required to open this backup.'
        );
      const stream = source === 'gzip' ? r.body.pipeThrough(new DecompressionStream('gzip')) : r.body;
      const reader = stream.getReader(),
        chunks = [];
      let size = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          checked(size <= maxFile, 'Backup exceeds the import limit.');
          chunks.push(value);
        }
      } finally {
        await reader.cancel().catch(() => {});
      }
      return { head: r.headers.get(syncPrefix + '-Version'), raw: JSON.parse(await new Blob(chunks).text()) };
    } finally {
      clearTimeout(cancel);
    }
  }
  async function head() {
    const h = await request('?head=1');
    checked(h && validHead(h.head) && Number.isSafeInteger(h.at));
    return h;
  }
  async function readVersion(h) {
    if (h === '0') return { head: h, archive: null };
    if (cached?.head === h) return cached;
    const { head, raw } = await request('?version=' + encodeURIComponent(h));
    checked(head === h && raw?.format === backupFormat && [1, 2].includes(raw.schema));
    const archive = raw.schema === 1 ? raw : (raw.previous ?? null);
    if (archive) checked(archive.schema === 1 && archive.format === backupFormat);
    const study = validateImport(raw.schema === 1 ? fromLegacy(raw) : raw.study);
    return (cached = { head, study, archive, legacy: raw.schema === 1 });
  }
  // Read v1 without creating or changing an IndexedDB database. The originals,
  // including review events and attachments, remain in their existing stores.
  async function readLegacy() {
    const fallback = JSON.parse(localStorage.getItem(legacyKey) || 'null');
    let local = fallback?.profile,
      checkpoint = null;
    if (typeof indexedDB !== 'undefined') {
      const record = await new Promise((resolve, reject) => {
        const req = indexedDB.open(legacyKey);
        let absent = false;
        req.onupgradeneeded = () => {
          absent = true;
          req.transaction.abort();
        };
        req.onerror = () =>
          absent ? resolve(null) : reject(Error('Could not check your earlier browser progress.'));
        req.onblocked = () => reject(Error('Close the older study tab and reload.'));
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('profiles')) {
            db.close();
            resolve(null);
            return;
          }
          const tx = db.transaction('profiles', 'readonly'),
            store = tx.objectStore('profiles');
          const profile = store.get('current'),
            point = store.get('checkpoint');
          tx.oncomplete = () => {
            db.close();
            resolve([profile.result, point.result]);
          };
          tx.onabort = () => {
            db.close();
            reject(Error('Could not read your earlier progress.'));
          };
        };
      });
      if (record?.[0]) [local, checkpoint] = record;
    }
    if (!local) return null;
    const studyRev = checkpoint?.rev === local.rev ? checkpoint?.studyRev : fallback?.studyRev;
    const rev = studyRev ?? local.rev ?? 1;
    const sync = JSON.parse(localStorage.getItem(distribution.syncLegacy || studyKey + '.sync-v1') || 'null');
    const synced =
      !!sync &&
      sync.head !== '0' &&
      rev <= sync.rev &&
      (!sync.epoch || !checkpoint || sync.epoch === checkpoint.epoch);
    if (!rev && !synced && !Object.keys(local.scores || {}).length && !Object.keys(local.notes || {}).length)
      return null;
    return { synced, study: validateImport(fromLegacy({ format: backupFormat, schema: 1, profile: local })) };
  }
  function assign(copy, remote, hasArchive) {
    const incoming = structuredClone(validateImport(copy));
    applying = true;
    try {
      checked(persist(incoming), 'Could not save a device copy. Export before reloading.');
      hydrateStudy(incoming);
      restoreSchedule();
      restoreMastery();
      if (remote) saveHead(remote.head, revision, remote.at, hasArchive);
    } finally {
      applying = false;
    }
  }
  async function upload(remote, copy) {
    const sent = copy.rev;
    const { archive } = await readVersion(remote.head);
    const raw = { format: backupFormat, schema: 2, study: validateImport(copy) };
    if (archive) raw.previous = archive;
    const data = new Blob([JSON.stringify(raw)]);
    checked(data.size <= maxFile, 'Backup is too large. Export it on this device.');
    const gzip =
      data.size > 8192 &&
      typeof CompressionStream !== 'undefined' &&
      typeof DecompressionStream !== 'undefined';
    const body = gzip
      ? await new Response(data.stream().pipeThrough(new CompressionStream('gzip'))).blob()
      : data;
    checked(body.size <= maxTransfer, 'Backup exceeds 64 MiB. Export it on this device.');
    localCopy();
    // New edits while compressing will be picked up by the next sync.
    if (revision !== sent) return false;
    const next = await request('', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/octet-stream',
        [syncPrefix + '-Base']: remote.head,
        [syncPrefix + '-Format']: gzip ? 'gzip' : 'json',
      },
      body,
      keepalive: body.size < 58000,
    });
    checked(validHead(next?.head) && next.head !== '0' && Number.isSafeInteger(next.at));
    saveHead(next.head, sent, next.at, !!archive);
    cached = { head: next.head, study: copy, archive };
    return true;
  }
  function scheduleSync() {
    clearTimeout(timer);
    if (frozen || !storageOK || status === 'conflict' || task) return;
    setStatus('waiting');
    timer = setTimeout(() => run(), 900);
  }
  function stored(recovered) {
    if (!applying && !starting && (status !== 'offline' || recovered)) scheduleSync();
  }
  function compareLocal(a, b) {
    const { rev, ...one } = a,
      { rev: other, ...two } = b;
    return JSON.stringify(one) === JSON.stringify(two);
  }
  async function reconcile(legacy, decision) {
    const before = revision,
      remote = await head();
    if (legacy && !revision && (!legacy.synced || remote.head === '0')) assign(legacy.study);
    const copy = localCopy();
    if (decision && (decision.remote.head !== remote.head || decision.rev !== revision)) {
      return markConflict(remote, decision.rev !== revision ? changed : stale);
    }
    const different = remote.head !== meta.head,
      edited = revision !== meta.rev;
    if (decision?.choice === 'device') {
      checked(copy, 'No local progress to upload.');
      await upload(remote, copy);
    } else if (different || decision?.choice === 'server') {
      if (remote.head === '0')
        return markConflict(remote, 'Site storage changed. Export your copy before syncing.');
      const next = await readVersion(remote.head);
      localCopy();
      if (before !== revision && !starting) return markConflict(remote, changed);
      if (copy && compareLocal(copy, next.study)) {
        saveHead(remote.head, revision, remote.at, !!next.archive);
      } else if (!decision && (edited || !starting)) {
        return markConflict(
          remote,
          edited ? stale : 'Newer progress is available. Reload or compare copies in Study data.'
        );
      } else {
        assign(next.study, remote, !!next.archive);
        if (!starting) {
          frozen = true;
          location.reload();
          return;
        }
      }
    } else if (copy && edited) await upload(remote, copy);
    conflict = null;
    setStatus(revision !== meta.rev ? 'waiting' : meta.head === '0' ? 'local' : 'ready');
  }
  async function run(legacy = null, decision = null) {
    if (frozen || !storageOK || task) return;
    if (writePending) return blocked();
    clearTimeout(timer);
    setStatus('busy');
    try {
      task = reconcile(legacy, decision);
      await task;
    } catch (error) {
      if (legacy && !revision && storageOK && !frozen) {
        try {
          assign(legacy.study);
        } catch {}
      }
      statusError(error);
    } finally {
      task = null;
      paint();
      if (status === 'waiting') scheduleSync();
    }
  }
  function flush() {
    if (!starting && !task && revision !== meta.rev && status !== 'conflict' && status !== 'offline') run();
  }
  async function start() {
    document.body.classList.add('syncStarting');
    document.body.inert = true;
    const opening = document.createElement('div');
    opening.id = 'syncOpening';
    opening.textContent = 'Opening your study progress…';
    document.body.append(opening);
    try {
      if (!storageOK) return;
      const old = JSON.parse(localStorage.getItem(metadataKey) || 'null');
      if (
        old &&
        validHead(old.head) &&
        Number.isSafeInteger(old.rev) &&
        old.rev >= 0 &&
        old.rev <= revision &&
        revision
      )
        meta = old;
      await run(!revision ? await readLegacy() : null);
    } catch (e) {
      statusError(e);
    } finally {
      opening.remove();
      document.body.inert = false;
      document.body.classList.remove('syncStarting');
      starting = false;
    }
  }
  window.addEventListener('online', () => {
    if (status === 'offline') run();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flush();
  });
  function exportRecord(obj, name) {
    downloadFile(new Blob([JSON.stringify(obj)], { type: 'application/json' }), name + '.json');
  }
  function busyLink(root, label, fn) {
    const button = action(root, label, '', async () => {
      button.disabled = true;
      try {
        await fn();
      } catch {
        button.textContent = 'Could not download. Try again.';
      } finally {
        button.disabled = false;
      }
    });
  }
  async function history(el) {
    const root = el.lastElementChild;
    root.textContent = 'Loading saved versions…';
    try {
      const { versions } = await request('?history=1');
      checked(Array.isArray(versions));
      root.replaceChildren();
      if (!versions.length) {
        root.textContent = 'No versions saved here yet.';
        return;
      }
      const message = document.createElement('p');
      message.textContent = 'Download a copy, then choose Import backup to restore it.';
      root.append(message);
      for (const [i, v] of versions.slice(0, 5).entries()) {
        checked(validHead(v.head) && Number.isSafeInteger(v.at));
        busyLink(root, when(v.at) + (i === 0 ? ' · Latest' : ''), async () => {
          const data = await readVersion(v.head);
          exportRecord(data.legacy ? data.archive : data.study, platform.name + '-' + v.at);
        });
      }
    } catch {
      root.textContent = 'Versions unavailable. Reopen to retry.';
    }
  }
  function decide(choice, remote) {
    const local = choice === 'device',
      next = local ? 'on this site' : 'on this device';
    const copy = local ? 'this device' : 'the site';
    if (
      !confirm(
        'Replace progress ' +
          next +
          ' with the copy from ' +
          copy +
          '? Export any changes you want to keep first.'
      )
    )
      return;
    run(null, { remote, choice, rev: revision });
  }
  function paint() {
    const panel = $('syncPanel');
    if (!panel) return;
    panel.dataset.state = status;
    $('syncState').textContent = labels[status];
    $('syncNote').textContent =
      message ||
      (meta.at ? 'Last synced ' + when(meta.at) + '. ' : '') +
        'Only devices using this site share progress. Export to move between sites.';
    const links = $('syncLinks');
    const key = [status === 'conflict', conflict?.head, meta.hasArchive].join('|');
    if (links.dataset.key !== key) {
      links.dataset.key = key;
      links.replaceChildren();
      if (status === 'conflict' && conflict) {
        if (conflict.head !== '0') {
          action(links, 'Use site copy', 'syncPull', () => decide('server', conflict));
          busyLink(links, 'Export site copy', async () =>
            exportRecord((await readVersion(conflict.head)).study, platform.name + '-site')
          );
        }
        if (revision) action(links, 'Keep this device', 'syncPush', () => decide('device', conflict));
      } else action(links, 'Sync now', 'syncNow', () => run());
      if (meta.hasArchive)
        busyLink(links, 'Download original 1.x backup', async () => {
          const rec = await readVersion(meta.head);
          checked(rec.archive);
          exportRecord(rec.archive, platform.name + '-1.x-original');
        });
    }
    if ($('syncNow')) $('syncNow').disabled = !!task || status === 'busy' || !storageOK || frozen;
  }
  function mount(box) {
    const panel = document.createElement('div');
    panel.id = 'syncPanel';
    panel.innerHTML = `<div role="status"><span class="syncTitle" id="syncState"></span><p id="syncNote"></p></div>
    <div class="syncLinks" id="syncLinks"></div>
    <details id="syncVersions"><summary>Saved versions</summary><div class="syncHistory"></div></details>`;
    box.querySelector('p').replaceWith(panel);
    $('syncVersions').ontoggle = (e) => {
      if (e.target.open) history(e.target);
    };
    paint();
  }
  return {
    get starting() {
      return starting;
    },
    get status() {
      return status;
    },
    start,
    mount,
    stored,
    blocked,
    flush,
  };
})();
