/* List Builder */
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const X = window.Lists;
  let DATA = null, L = null, filter = 'all';
  const chName = (c) => String(c || '').replace(/([a-z])([A-Z])/g, '$1 $2');
  const facs = () => Object.keys(DATA.fac).filter((f) => DATA.units.some((u) => u.f === f)).sort();
  const D = (n) => X.ds(DATA, L.fac, n);
  function toast(m) { const t = $('toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, 1800); }
  function save() { if (L) X.put(L); }
  function show(v) { for (const id of ['vLists', 'vEdit']) $(id).hidden = id !== v; window.scrollTo(0, 0); }
  const role = (u) => (!u ? 'other' : X.isChar(u) ? 'char' : X.kwHas(u, 'Battleline') ? 'line' : X.kwHas(u, 'Dedicated Transport') ? 'trans' : 'other');
  const ROLES = [['char', 'Characters'], ['line', 'Battleline'], ['trans', 'Dedicated transports'], ['other', 'Other datasheets']];

  /* ---------- saved lists ---------- */
  function renderLists() {
    show('vLists');
    const ls = X.all();
    $('lists').innerHTML = ls.length ? ls.map((l) => {
      const pts = X.total(DATA, l);
      return `<button class="li" type="button" data-open="${esc(l.id)}"><h3>${esc(l.name || 'Untitled list')}</h3><span class="pts">${pts}<small style="font-size:14px;color:var(--mut)">/${l.limit}</small></span>
        <span class="mut">${esc(l.fac || 'No faction')}${l.chapter ? ' · ' + esc(chName(l.chapter)) : ''}${l.dets.length ? ' · ' + esc(l.dets.join(' + ')) : ''} · ${l.units.length} unit${l.units.length === 1 ? '' : 's'}</span></button>`;
    }).join('') : '<div class="empty">No lists yet. Tap <b>New list</b> to build one.</div>';
  }
  $('lists').addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) { L = X.get(b.dataset.open); if (L) renderEdit(); } });
  $('newList').onclick = () => { L = X.blank(facs()[0]); L.name = ''; X.put(L); renderEdit(); };
  $('bk').onclick = () => {
    const blob = new Blob([JSON.stringify({kind: 'dataslate-lists', v: 1, lists: X.all()}, null, 1)], {type: 'application/json'});
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `dataslate-lists-${new Date().toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  $('rs').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const j = JSON.parse(await f.text()); const ls = j.lists || []; let n = 0; for (const l of ls) if (l && l.id && Array.isArray(l.units)) { X.put(l); n++; } toast(`Restored ${n} list${n === 1 ? '' : 's'}`); }
    catch (err) { toast('That isn’t a lists backup'); }
    e.target.value = ''; renderLists();
  });

  /* ---------- editor ---------- */
  function renderEdit() {
    show('vEdit');
    $('lName').value = L.name || '';
    $('lFac').innerHTML = facs().map((f) => `<option${f === L.fac ? ' selected' : ''}>${esc(f)}</option>`).join('');
    const chs = X.chapters(DATA, L.fac);
    $('chWrap').hidden = !chs.length;
    $('lCh').innerHTML = `<option value="">No chapter (Codex only)</option>` + chs.map((c) => `<option value="${esc(c)}"${c === L.chapter ? ' selected' : ''}>${esc(chName(c))}</option>`).join('');
    $('lLim').value = String(L.limit);
    renderBody();
  }
  function renderBody() {
    renderTally(); renderDets(); renderWarns(); renderUnits();
  }
  function renderTally() {
    const pts = X.total(DATA, L), over = pts > L.limit, dp = X.dpUsed(DATA, L);
    const bad = X.check(DATA, L).filter((w) => w.lvl === 'bad').length;
    $('tally').innerHTML = `<button class="back" id="back" type="button">‹ Lists</button>
      <span class="big${over ? ' over' : ''}">${pts}<small>/${L.limit}</small></span>
      <span class="meter" aria-hidden="true"><i class="${over ? 'over' : ''}" style="width:${Math.min(100, pts / L.limit * 100).toFixed(1)}%"></i></span>
      <span class="chip"><b>${dp}</b>/3 DP</span><span class="chip"><b>${L.units.length}</b> units</span>
      <span class="chip">${bad ? `<b style="color:#ffb4a8">${bad}</b> to fix` : 'Legal so far'}</span>`;
    $('back').onclick = () => { save(); renderLists(); };
  }
  function renderDets() {
    const ds = X.detsFor(DATA, L), dp = X.dpUsed(DATA, L);
    $('dpNote').textContent = `${dp} of 3 DP used`;
    $('dets').innerHTML = ds.length ? ds.map((d) => {
      const on = L.dets.includes(d.n);
      return `<label class="det${on ? ' on' : ''}"><input type="checkbox" data-det="${esc(d.n)}"${on ? ' checked' : ''}>${esc(d.n)} <span class="dp">${d.dp} DP</span></label>`;
    }).join('') : '<p class="note">No detachments in the datasheets for this faction.</p>';
  }
  function renderWarns() {
    const w = X.check(DATA, L);
    $('warns').innerHTML = w.length ? w.map((x) => `<li class="${x.lvl}">${esc(x.t)}</li>`).join('') : '<li class="ok" style="border-color:var(--ok)">No problems found.</li>';
  }
  function unitCard(e) {
    const u = D(e.n); const pts = X.entryPts(DATA, L, e); const m = X.entryModels(DATA, L, e);
    const leader = L.units.find((x) => x.lead === e.id);
    const ch = u && X.isChar(u);
    const k = X.copyIndex(L, e);
    const sizes = (u && u.p || []).map((t, i) => `<button type="button" class="size${i === (e.size || 0) ? ' on' : ''}" aria-pressed="${i === (e.size || 0)}" data-a="size" data-i="${i}"><b>${t[0]}</b> model${t[0] > 1 ? 's' : ''}<span>${X.priceFor(u, +t[0], k)} pts</span></button>`).join('');
    const counts = u ? X.sizeLines(u, m) : [];
    const gearRows = u ? u.L.map((l, li) => (!counts[li] || !l.g.length) ? '' : `<div class="gl"><div class="gln">${esc(l.n)} <span class="mut">×${counts[li]}</span></div><div class="uc" style="margin-top:4px">${l.g.map((g, gi) => {
      const ch = X.optChoice(u, e, li, gi);
      const opts = (g.mn > 0 ? '' : `<option value="-1"${ch < 0 ? ' selected' : ''}>None</option>`) + g.o.map((o, oi) => `<option value="${oi}"${oi === ch ? ' selected' : ''}>${esc(o.n)}${o.cap ? ` (max ${o.cap})` : o.per ? ` (${o.pm || 1} per ${o.per})` : ''}</option>`).join('');
      return `<label class="f">${esc(g.n)}<select data-k="opt" data-o="${li}|${gi}">${opts}</select></label>`;
    }).join('')}</div></div>`).join('') : '';
    const gearTxt = u ? X.wargear(DATA, L, e) : [];
    const enh = ch && !u.epic ? X.enhFor(DATA, L, u) : [];
    const enhOpts = `<option value="">None</option>` + enh.map((x) => `<option value="${esc(x.n)}"${x.n === e.enh ? ' selected' : ''}>${esc(x.n)} · +${x.pts} pts</option>`).join('') + (e.enh && !enh.some((x) => x.n === e.enh) ? `<option selected value="${esc(e.enh)}">${esc(e.enh)} (not available)</option>` : '');
    const canLeadAny = ch && ((u.lt && u.lt.length) || (u.ld && u.ld.length));
    const targets = canLeadAny ? L.units.filter((x) => x.id !== e.id && !X.isChar(D(x.n) || {})) : [];
    const leadOpts = `<option value="">Not leading a unit</option>` + targets.map((x) => { const T = D(x.n); const ok = T && X.canLead(u, T); const n = L.units.filter((y) => y.n === x.n).length > 1 ? ` (${L.units.filter((y) => y.n === x.n).indexOf(x) + 1})` : ''; return `<option value="${esc(x.id)}"${x.id === e.lead ? ' selected' : ''}${!ok && x.id !== e.lead ? ' disabled' : ''}>${esc(x.n)}${n}${ok ? '' : ' (can’t lead)'}</option>`; }).join('');
    const sub = [m > 1 ? `${m} models` : '', u ? u.kw.filter((k) => /^(Infantry|Vehicle|Monster|Mounted|Beast|Swarm|Epic Hero|Battleline|Dedicated Transport|Fly|Titanic)$/i.test(k)).join(' · ') : 'Not in the current datasheets',
      leader ? `Led by ${leader.n}` : '', e.lead ? `Leading ${(L.units.find((x) => x.id === e.lead) || {}).n || ''}` : ''].filter(Boolean).join(' · ');
    return `<div class="u${e.lead ? ' led' : ''}" data-u="${esc(e.id)}">
      <div class="uh"><div class="n">${esc(e.n)}${e.warlord ? '<span class="tag">Warlord</span>' : ''}${e.enh ? '<span class="tag" style="background:var(--line);color:var(--ink)">Enhanced</span>' : ''}</div><div class="p">${pts}</div><div class="sub">${esc(sub)}</div></div>
      ${u && u.p && u.p.length > 1 ? `<div class="sizes" role="group" aria-label="Unit size">${sizes}</div>` : ''}
      <div class="uc">
        ${canLeadAny ? `<label class="f">Leading<select data-k="lead">${leadOpts}</select></label>` : ''}
        ${ch && !u.epic ? `<label class="f">Enhancement<select data-k="enh">${enhOpts}</select></label>` : ''}
      </div>
      ${gearRows ? `<details class="gear"><summary><span>Wargear</span><span class="mut">${esc(gearTxt.join(', ') || 'none')}</span></summary>${gearRows}</details>` : ''}
      <div class="ua">${ch ? `<label class="chk"><input type="checkbox" data-k="warlord"${e.warlord ? ' checked' : ''}>Warlord</label>` : ''}
        <span style="flex:1"></span>
        <button class="btn ghost sm" type="button" data-a="calc">Calculator</button>
        <button class="btn ghost sm" type="button" data-a="copy" aria-label="Add another ${esc(e.n)}">+1</button>
        <button class="btn ghost sm" type="button" data-a="rm" aria-label="Remove ${esc(e.n)}">Remove</button></div>
    </div>`;
  }
  function renderUnits() {
    if (!L.units.length) { $('units').innerHTML = '<div class="empty" style="margin-top:12px">No units yet. Pick a detachment, then tap <b>Add unit</b>.</div>'; return; }
    let h = '';
    for (const [r, label] of ROLES) {
      const es = L.units.filter((e) => role(D(e.n)) === r);
      if (es.length) h += `<p class="grp">${label} · ${es.reduce((z, e) => z + X.entryPts(DATA, L, e), 0)} pts</p>` + es.map(unitCard).join('');
    }
    $('units').innerHTML = h;
  }
  $('lName').addEventListener('input', (e) => { L.name = e.target.value; save(); });
  $('lFac').addEventListener('change', (e) => {
    if (L.units.length && !confirm('Changing faction removes the units and detachments in this list. Continue?')) { e.target.value = L.fac; return; }
    L.fac = e.target.value; L.chapter = ''; L.units = []; L.dets = []; save(); renderEdit();
  });
  $('lCh').addEventListener('change', (e) => {
    L.chapter = e.target.value;
    const okU = new Set(X.unitsFor(DATA, L).map((u) => u.n)); const drop = L.units.filter((x) => !okU.has(x.n));
    if (drop.length && !confirm(`${drop.length} unit${drop.length > 1 ? 's' : ''} from another chapter will be removed. Continue?`)) { e.target.value = ''; L.chapter = ''; return; }
    L.units = L.units.filter((x) => okU.has(x.n));
    const okD = new Set(X.detsFor(DATA, L).map((d) => d.n)); L.dets = L.dets.filter((d) => okD.has(d));
    save(); renderBody();
  });
  $('lLim').addEventListener('change', (e) => { L.limit = +e.target.value; save(); renderBody(); });
  $('dets').addEventListener('change', (e) => {
    const n = e.target.dataset.det; if (!n) return;
    if (e.target.checked) L.dets.push(n); else L.dets = L.dets.filter((d) => d !== n);
    save(); renderBody();
  });
  $('units').addEventListener('change', (e) => {
    const card = e.target.closest('[data-u]'); const k = e.target.dataset.k; if (!card || !k) return;
    if (k === 'opt') { const en = L.units.find((x) => x.id === card.dataset.u); (en.opts ||= {})[e.target.dataset.o] = +e.target.value; save(); renderBody(); const g = document.querySelector(`[data-u="${card.dataset.u}"] .gear`); if (g) g.open = true; return; }
    const en = L.units.find((x) => x.id === card.dataset.u);
    if (k === 'opt') { (en.opts ||= {})[e.target.dataset.o] = +e.target.value; }
    if (k === 'enh') en.enh = e.target.value;
    if (k === 'lead') en.lead = e.target.value;
    if (k === 'warlord') { for (const x of L.units) x.warlord = false; en.warlord = e.target.checked; }
    save(); renderBody();
  });
  $('units').addEventListener('click', (e) => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const id = b.closest('[data-u]').dataset.u; const i = L.units.findIndex((x) => x.id === id); const en = L.units[i];
    if (b.dataset.a === 'size') { en.size = +b.dataset.i; save(); renderBody(); return; }
    if (b.dataset.a === 'rm') { L.units.splice(i, 1); for (const x of L.units) if (x.lead === id) x.lead = ''; toast(`Removed ${en.n}`); }
    if (b.dataset.a === 'copy') { L.units.splice(i + 1, 0, {id: X.uid(), n: en.n, size: en.size || 0, opts: Object.assign({}, en.opts || {}), warlord: false, enh: '', lead: ''}); toast(`Added another ${en.n}`); }
    if (b.dataset.a === 'calc') {
      const leader = L.units.find((x) => x.lead === id);
      const u = D(en.n); const tgt = u && X.isChar(u) && en.lead ? L.units.find((x) => x.id === en.lead) : null;
      const unit = tgt ? tgt.n : en.n, lead = tgt ? en.n : (leader ? leader.n : '');
      try { localStorage.setItem('dataslate-handoff', JSON.stringify({fac: L.fac, unit, leader: lead, phase: 'shoot', models: X.entryModels(DATA, L, tgt || en), detachment: L.dets.join(' + '), opts: Object.fromEntries([tgt || en, tgt ? en : leader].filter(Boolean).map((x) => [x.n, x.opts || {}]))})); } catch (err) {}
      save(); location.href = 'calc.html'; return;
    }
    save(); renderBody();
  });

  /* ---------- add sheet ---------- */
  function renderPick() {
    const q = X.norm($('q').value);
    const us = X.unitsFor(DATA, L).filter((u) => (filter === 'all' || role(u) === filter) && (!q || X.norm(u.n).includes(q))).sort((a, b) => a.n.localeCompare(b.n));
    const have = {}; for (const e of L.units) have[e.n] = (have[e.n] || 0) + 1;
    $('pick').innerHTML = us.length ? us.map((u) => {
      const p = u.p && u.p.length ? (u.p.length > 1 ? `${u.p[0][1]}+` : u.p[0][1]) : '—';
      const kw = u.kw.filter((k) => /^(Infantry|Vehicle|Monster|Mounted|Beast|Swarm|Epic Hero|Battleline|Dedicated Transport|Fly)$/i.test(k)).join(' · ');
      return `<button class="pk" type="button" data-add="${esc(u.n)}"><b>${esc(u.n)}${have[u.n] ? ` <span class="tag" style="font-family:Inter,sans-serif">${have[u.n]} in list</span>` : ''}</b><span>${p}</span><small>${esc(kw)}${u.p && u.p.length > 1 ? ` · ${u.p.map((t) => t[0]).join(' or ')} models` : ''}</small></button>`;
    }).join('') : '<p class="note" style="padding:16px">No datasheets match.</p>';
  }
  $('addUnit').onclick = () => {
    $('filt').innerHTML = [['all', 'All'], ...ROLES].map(([k, l]) => `<button type="button" data-f="${k}" aria-pressed="${k === filter}">${l.replace('Dedicated transports', 'Transports').replace('Other datasheets', 'Other')}</button>`).join('');
    $('q').value = ''; renderPick(); $('modal').hidden = false; setTimeout(() => $('q').focus(), 50);
  };
  $('filt').addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (!b) return; filter = b.dataset.f; for (const x of $('filt').children) x.setAttribute('aria-pressed', x === b); renderPick(); });
  $('q').addEventListener('input', renderPick);
  $('pick').addEventListener('click', (e) => {
    const b = e.target.closest('[data-add]'); if (!b) return;
    const u = D(b.dataset.add);
    const en = {id: X.uid(), n: u.n, size: 0, warlord: false, enh: '', lead: ''};
    if (X.isChar(u) && !L.units.some((x) => x.warlord)) en.warlord = true;
    L.units.push(en); save(); renderPick(); renderBody(); toast(`Added ${u.n}`);
  });
  $('closeAdd').onclick = () => { $('modal').hidden = true; };
  $('modal').addEventListener('click', (e) => { if (e.target.id === 'modal') $('modal').hidden = true; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('modal').hidden = true; });

  /* ---------- use the list ---------- */
  $('copy').onclick = async () => {
    const t = X.toText(DATA, L); const o = $('outTxt'); o.value = t; o.hidden = false;
    try { await navigator.clipboard.writeText(t); toast('List copied'); } catch (e) { o.select(); toast('Select the text below to copy it'); }
  };
  $('play').onclick = () => { save(); try { localStorage.setItem('dataslate-newgame', L.id); } catch (e) {} location.href = 'battle.html'; };
  $('dup').onclick = () => { const c = JSON.parse(JSON.stringify(L)); c.id = X.blank().id; c.name = (L.name || 'Untitled list') + ' (copy)'; c.created = Date.now(); L = X.put(c); renderEdit(); toast('Duplicated'); };
  $('del').onclick = () => { if (!confirm(`Delete “${L.name || 'Untitled list'}”? This can’t be undone.`)) return; X.remove(L.id); L = null; renderLists(); };

  /* ---------- boot ---------- */
  (async () => {
    try { DATA = await window.DataStore.ensure($('loading')); }
    catch (e) { $('loading').textContent = 'Couldn’t open this device’s storage. Check the browser isn’t in private mode, then reopen the app.'; return; }
    $('loading').hidden = true;
    const id = new URLSearchParams(location.search).get('list');
    L = id ? X.get(id) : null;
    if (L) renderEdit(); else renderLists();
  })();
})();
