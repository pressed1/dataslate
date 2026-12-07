/* On-device datasheet store. The app ships with no game data: each phone downloads the
   IRONBUILT dataset itself when asked (or loads a file), converts it, and keeps it in IndexedDB. */
(function () {
  const DBN = 'dataslate', ST = 'kv';
  const DEFAULT_SOURCE = 'https://raw.githubusercontent.com/IRONBUILT-LLC/ironbuilt-data/main/datasets/';
  function open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(DBN, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(ST);
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  }
  async function get(key) {
    const db = await open();
    return new Promise((res, rej) => { const t = db.transaction(ST).objectStore(ST).get(key); t.onsuccess = () => res(t.result); t.onerror = () => rej(t.error); });
  }
  async function put(key, val) {
    const db = await open();
    return new Promise((res, rej) => { const tx = db.transaction(ST, 'readwrite'); tx.objectStore(ST).put(val, key); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
  }
  function valid(d) { return d && Array.isArray(d.units) && d.units.length > 10 && d.fac && typeof d.fac === 'object'; }
  async function read() {
    try { const s = await get('data'); if (!s) return null; const d = JSON.parse(s); return valid(d) ? d : null; } catch (e) { return null; }
  }
  async function save(text) {
    const d = JSON.parse(text);
    if (!valid(d)) throw new Error('That file isn’t a datasheet file for this app.');
    await put('data', text);
    return d;
  }
  async function meta() { try { return (await get('meta')) || {}; } catch (e) { return {}; } }
  async function setMeta(m) { await put('meta', Object.assign(await meta(), m)); }
  async function source() { return (await meta()).source || DEFAULT_SOURCE; }

  /* "2026.12.05-stable-…" -> "5 Dec 2026" */
  function label(v) {
    const m = String(v || '').match(/(\d{4})[.\-](\d{2})[.\-](\d{2})/);
    if (!m) return v || 'version unknown';
    return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(undefined, {day: 'numeric', month: 'short', year: 'numeric'});
  }

  async function fetchJson(url, step, onStatus) {
    let r;
    try { r = await fetch(url + (url.includes('?') ? '&' : '?') + 't=' + Date.now(), {cache: 'no-store'}); }
    catch (e) { throw new Error('No connection. Connect to the internet and try again.'); }
    if (!r.ok) throw new Error(`The data source answered “${r.status}”. It may have moved; check the source address.`);
    onStatus && onStatus(step);
    try { return await r.json(); } catch (e) { throw new Error('The download wasn’t a valid dataset file.'); }
  }
  /* What changed between two datasheet files: points, new and removed units, detachments */
  function diff(a, b) {
    const key = (u) => u.f + '|' + u.n; const A = new Map(a.units.map((u) => [key(u), u])), B = new Map(b.units.map((u) => [key(u), u]));
    const pts = (u) => (u.p || []).map((t) => `${t[0]}:${t[1]}`).join(',');
    const out = {at: Date.now(), from: a.v, to: b.v, points: [], added: [], removed: [], dets: []};
    for (const [k, u] of B) { const o = A.get(k); if (!o) out.added.push({f: u.f, n: u.n}); else if (pts(o) !== pts(u)) out.points.push({f: u.f, n: u.n, before: o.p || [], after: u.p || []}); }
    for (const [k, u] of A) if (!B.has(k)) out.removed.push({f: u.f, n: u.n});
    for (const f of Object.keys(b.fac)) { const was = new Set(((a.fac[f] || {}).dets || []).map((d) => d.n)); for (const d of b.fac[f].dets) if (!was.has(d.n) && a.fac[f]) out.dets.push({f, n: d.n}); }
    return out;
  }
  /* Download the latest IRONBUILT dataset, convert it, and store it. */
  async function update(onStatus) {
    const base = (await source()).replace(/\/?$/, '/');
    const cur = await read();
    onStatus && onStatus('Downloading datasheets…');
    const D = await fetchJson(base + 'wh40k-11e.json', 'Downloading rules context…', onStatus);
    const C = await fetchJson(base + 'wh40k-11e-context.json', 'Converting…', onStatus);
    let M = null; try { M = await fetchJson(base + 'wh40k-11e-missions.json', 'Converting…', onStatus); } catch (e) { M = null; }
    let MP = null; try { MP = await fetchJson(base + 'wh40k-11e-maps.json', 'Converting…', onStatus); } catch (e) { MP = null; }
    if (!D || !D.factions || !C || !C.factions) throw new Error('The download wasn’t an 11th-edition dataset.');
    await new Promise((r) => setTimeout(r, 30));
    let out;
    try { out = window.DataGen.build(D, C, null, M, MP); }
    catch (e) { throw new Error('The dataset format has changed and this app can’t read it yet. Your current datasheets are untouched.'); }
    if (!valid(out)) throw new Error('The new dataset looks incomplete, so it wasn’t installed. Your current datasheets are untouched.');
    const changed = !cur || cur.v !== out.v || cur.fmt !== out.fmt || (!!out.mis !== !!cur.mis) || (!!out.maps !== !!cur.maps);
    if (changed && cur) { try { const ch = diff(cur, out); const m = await meta(); const hist = [ch].concat(m.history || []).slice(0, 8); await setMeta({history: hist}); } catch (e) {} }
    if (changed) await save(JSON.stringify(out));
    await setMeta({checked: Date.now(), updated: changed ? Date.now() : (await meta()).updated});
    return {changed, v: out.v, units: out.units.length, prev: cur && cur.v};
  }

  /* Panel shown inside a page when no datasheets are stored yet; resolves once data is loaded. */
  function prompt(host, note) {
    return new Promise((resolve) => {
      host.innerHTML = `<div class="ds-imp">
        <h2>Get your datasheets</h2>
        <p>This app doesn’t include any game data. Download the latest datasheets once and they stay on this device, including offline.</p>
        ${note ? `<p class="ds-err">${note}</p>` : ''}
        <button type="button" class="ds-btn" data-dl>Download datasheets</button>
        <p class="ds-small" data-st></p>
        <label class="ds-link">Or load a datasheet file<input type="file" accept=".json,application/json" hidden></label>
        <p class="ds-small">Datasheets come from the community-made IRONBUILT 11th-edition dataset (CC BY-SA 4.0). This app is unofficial and not affiliated with or endorsed by Games Workshop.</p>
      </div>`;
      const st = host.querySelector('[data-st]');
      host.querySelector('[data-dl]').addEventListener('click', async (ev) => {
        ev.target.disabled = true;
        try { await update((m) => { st.textContent = m; }); resolve(await read()); }
        catch (e) { prompt(host, e.message).then(resolve); }
      });
      const inp = host.querySelector('input');
      inp.addEventListener('change', async () => {
        const f = inp.files && inp.files[0]; if (!f) return;
        st.textContent = 'Loading…';
        try { const d = await save(await f.text()); resolve(d); }
        catch (e) { prompt(host, (e && e.message) || 'Couldn’t read that file.').then(resolve); }
      });
    });
  }
  /* Data built by an older version of the app is rebuilt once (needs a connection); offline it still works. */
  async function ensure(host) {
    const d = await read();
    if (!d) return prompt(host);
    if (window.DataGen && d.fmt !== window.DataGen.FMT) {
      const was = host.innerHTML; host.hidden = false;
      host.innerHTML = '<div class="ds-imp"><h2>Upgrading datasheets</h2><p data-st>Getting the latest datasheets for the new features…</p></div>';
      try { await update((m) => { const p = host.querySelector('[data-st]'); if (p) p.textContent = m; }); host.innerHTML = was; return await read(); }
      catch (e) { host.innerHTML = was; window.DataGen.links(d.units); return d; }
    }
    return d;
  }
  async function replace(host) { return prompt(host); }
  window.DataStore = {diff, read, save, ensure, replace, update, meta, setMeta, source, label, DEFAULT_SOURCE};
})();
