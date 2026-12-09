/* List Builder */
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const X = window.Lists;
  let DATA = null, L = null, filter = 'all', unitQ = '';
  const chName = (c) => String(c || '').replace(/([a-z])([A-Z])/g, '$1 $2');
  const facs = () => Object.keys(DATA.fac).filter((f) => DATA.units.some((u) => u.f === f)).sort();
  const D = (n) => X.ds(DATA, L.fac, n);
  function toast(m) { const t = $('toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, 1800); }
  function save() { if (L) X.put(L); }
  function show(v) { for (const id of ['vLists', 'vEdit']) $(id).hidden = id !== v; $('addUnit').hidden = v !== 'vEdit'; $('listFab').hidden = v !== 'vLists'; fabMenu(false); window.scrollTo(0, 0); }
  const role = (u) => (!u ? 'other' : X.isChar(u) ? 'char' : X.kwHas(u, 'Battleline') ? 'line' : X.kwHas(u, 'Dedicated Transport') ? 'trans' : 'other');
  const ROLES = [['char', 'Characters'], ['line', 'Battleline'], ['trans', 'Dedicated transports'], ['other', 'Other datasheets']];

  /* ---------- saved lists ---------- */
  function renderLists() {
    show('vLists');
    const ls = X.all();
    $('lists').innerHTML = ls.length ? ls.map((l) => {
      const pts = X.total(DATA, l);
      return `<div class="li" role="button" tabindex="0" data-open="${esc(l.id)}"><h3>${esc(l.name || 'Untitled list')}</h3><span class="pts">${pts}<small style="font-size:14px;color:var(--mut)">/${l.limit}</small></span>
        <span class="mut">${esc(l.fac || 'No faction')}${l.chapter ? ' · ' + esc(chName(l.chapter)) : ''}${l.dets.length ? ' · ' + esc(l.dets.join(' + ')) : ''}${X.dispOf(DATA, l) ? ' · ' + esc(X.dispOf(DATA, l)) : ''} · ${l.units.length} unit${l.units.length === 1 ? '' : 's'}</span>
        <div class="lact">${l.units.length ? `<button class="deploy sm" type="button" data-deploy="${esc(l.id)}">Deploy ›</button>` : '<span></span>'}<button class="trash" type="button" data-del="${esc(l.id)}" aria-label="Delete ${esc(l.name || 'Untitled list')}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12.5A1.5 1.5 0 0 0 8.5 21h7a1.5 1.5 0 0 0 1.5-1.5L18 7M9 7V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V7"/></svg></button></div></div>`;
    }).join('') : '<div class="empty">No lists yet. Tap the <b>+</b> button to build a new list or import one you already have.</div>';
  }
  $('lists').addEventListener('click', (e) => {
    const d = e.target.closest('[data-deploy]'); if (d) { deploy(X.get(d.dataset.deploy)); return; }
    const del = e.target.closest('[data-del]'); if (del) { const l = X.get(del.dataset.del); if (l) askDelete(l, () => { X.remove(l.id); renderLists(); toast('List deleted'); }); return; }
    const b = e.target.closest('[data-open]'); if (b) { L = X.get(b.dataset.open); if (L) renderEdit(); }
  });
  $('lists').addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-open]')) { e.preventDefault(); e.target.click(); } });
  function fabMenu(open) { $('fabMenu').hidden = $('fabBack').hidden = !open; $('listFab').setAttribute('aria-expanded', open); if (open) $('newList').focus(); }
  $('listFab').onclick = () => fabMenu($('fabMenu').hidden);
  $('fabBack').onclick = () => fabMenu(false);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('fabMenu').hidden) { fabMenu(false); $('listFab').focus(); } });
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


  /* ---------- import from text ---------- */
  function fromText(text) {
    const P = window.ListParse.make(DATA); const r = P.parseList(text);
    const n = X.norm;
    const got = r.units.filter((u) => u.name);
    if (!got.length) throw new Error('No units found. Check the list has a points value next to each unit.');
    let fac = r.fac;
    if (!fac || !DATA.fac[fac]) { const c = {}; for (const u of got) c[u.fac] = (c[u.fac] || 0) + 1; fac = Object.keys(c).sort((a, b) => c[b] - c[a])[0]; }
    const l = X.blank(fac);
    const lines = text.replace(/\r/g, '').split('\n').map((x) => x.trim()).filter(Boolean);
    const title = (lines[0] || '').replace(/[\(\[].*$/, '').trim();
    const tu = title && P.matchUnit(title, fac);
    l.name = title && !(tu && n(tu.n) === n(title)) && !/strike force|incursion|onslaught|faction/i.test(title) ? title : '';
    const sizeLine = lines.find((x) => /strike force|incursion|onslaught|battle size/i.test(x)) || '';
    const lim = sizeLine.match(/(\d[\d,]{2,4})\s*(?:points|pts)/i);
    l.limit = lim ? +lim[1].replace(/,/g, '') : /incursion/i.test(sizeLine) ? 1000 : /onslaught/i.test(sizeLine) ? 3000 : 2000;
    if (![1000, 2000, 3000].includes(l.limit)) l.limit = l.limit <= 1000 ? 1000 : l.limit <= 2000 ? 2000 : 3000;
    const chs = X.chapters(DATA, fac);
    if (chs.length) {
      const flat = n(text);
      l.chapter = chs.find((c) => flat.includes(n(c))) || '';
      if (!l.chapter) for (const u of got) { const d = X.ds(DATA, fac, u.name); const c = d && chs.find((c) => d.kw.some((k) => n(k) === n(c))); if (c) { l.chapter = c; break; } }
    }
    const detNames = X.detsFor(DATA, l).map((d) => d.n);
    l.dets = (r.det ? r.det.split(' + ') : []).filter((d) => detNames.includes(d));
    const dispNames = (DATA.mis && DATA.mis.disp) || ['Take and Hold', 'Purge the Foe', 'Disruption', 'Reconnaissance', 'Priority Assets'];
    const fdLine = lines.find((x) => /disposition/i.test(x)) || ''; l.disp = dispNames.find((d) => n(fdLine).includes(n(d))) || '';
    const map = {}; const missed = [];
    r.units.forEach((u, k) => {
      const d = u.name ? X.ds(DATA, fac, u.name) : null;
      if (!d) { missed.push(u.typed || u.name || 'a unit'); return; }
      const e = {id: X.uid(), n: d.n, size: 0, warlord: !!u.warlord, enh: '', lead: '', opts: {}, oc: {}, lc: null};
      const tiers = d.p || [];
      let si = tiers.findIndex((t) => +t[0] === +u.models);
      if (si < 0) si = tiers.findIndex((t) => +t[1] === +u.pts);
      if (si < 0 && tiers.length) { let best = 0; tiers.forEach((t, i) => { if (Math.abs(t[0] - u.models) < Math.abs(tiers[best][0] - u.models)) best = i; }); si = best; }
      e.size = Math.max(0, si);
      l.units.push(e); map[k] = e;
      // wargear: pick the option named in the list's gear lines. An option named "A and B" is picked when the list names both parts
      const gear = (u.gear || []).map(n).join(' | ');
      // words keep their spaces here so "A and B" can be split; singular/plural don't matter ("2x Ectoplasma Cannon" = "2 ectoplasma cannons")
      const nw = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/s\b/g, '');
      const rawGear = (u.gear || []).map((x) => String(x).toLowerCase().replace(/\s+/g, ' ').trim());
      const gearW = nw(rawGear.join(' | '));
      const hasPart = (on) => gearW.includes(on) || (on.includes(' and ') && on.split(' and ').every((p) => gearW.includes(p.trim())));
      d.L.forEach((ln, li) => ln.g.forEach((g, gi) => {
        let pick = -1, len = 0;
        g.o.forEach((o, oi) => { const on = nw(o.n); if (on.length > len && hasPart(on)) { pick = oi; len = on.length; } });
        if (pick >= 0) e.opts[li + '|' + gi] = pick;
      }));
      // counts from the list: "7x Storm Shield and Thunder Hammer" (one line), "Thunder Hammer x7" + "Storm Shield x7" (parts),
      // or "3x Thunderwolf Cavalry w/ Boltgun and Storm Shield" (a loadout line). Each count is used once.
      const rem = {};
      for (const item of rawGear) {
        const m1 = item.match(/^(\d+)\s*[x×]\s*(.+)$/), m2 = item.match(/^(.+?)\s*[x×]\s*(\d+)$/);
        const k = m1 ? +m1[1] : m2 ? +m2[2] : 0; const name = nw(m1 ? m1[2] : m2 ? m2[1] : '');
        if (!k || !name) continue;
        rem[name] = (rem[name] || 0) + k;
        // a loadout line named in the list is fixed to that many models
        d.L.forEach((ln, li) => { if (!ln.g.length && n(ln.n) === n(name)) e.lc = Object.assign({}, e.lc || {}, {[li]: k}); });
      }
      const lineN = X.sizeLines(d, u.models || 0);
      d.L.forEach((ln, li) => ln.g.forEach((g, gi) => {
        const k = li + '|' + gi; if (!(k in e.opts)) return;
        const on = nw(g.o[e.opts[k]].n);
        const names = rem[on] != null ? [on] : on.includes(' and ') ? on.split(' and ').map((x) => x.trim()) : [];
        if (!names.length || names.some((x) => !(rem[x] > 0))) return;
        const c = Math.min(lineN[li] || 0, ...names.map((x) => rem[x]));
        if (c <= 0) return;
        names.forEach((x) => { rem[x] -= c; });
        const arr = e.oc[k] || new Array(g.o.length + 1).fill(0); arr[e.opts[k]] += c; e.oc[k] = arr;
      }));
      e._enh = u.enh; e._gear = gear;
    });
    // enhancements need the detachments set first
    for (const e of l.units) {
      const d = X.ds(DATA, fac, e.n); const av = X.enhFor(DATA, l, d);
      const want = n(e._enh || ''); const g = e._gear || '';
      const hit = av.find((x) => want && (n(x.n) === want || want.includes(n(x.n)) || n(x.n).includes(want))) || av.find((x) => g.includes(n(x.n)));
      if (hit) e.enh = hit.n;
      delete e._enh; delete e._gear;
    }
    r.units.forEach((u, k) => { if (u.ledBy != null && map[u.ledBy] && map[k]) map[u.ledBy].lead = map[k].id; });
    r.units.forEach((u, k) => { if (u.supOf != null && map[u.supOf] && map[k]) { map[k].lead = map[u.supOf].id; map[k].sup = true; } });
    if (!l.units.some((e) => e.warlord)) { const c = l.units.find((e) => X.isChar(X.ds(DATA, fac, e.n) || {})); if (c) c.warlord = true; }
    const listed = r.units.reduce((z, u) => z + (+u.pts || 0), 0);
    return {list: l, missed, listed};
  }
  function impMsg(t, ok) { $('impMsg').innerHTML = t ? `<p class="imsg${ok ? ' ok' : ''}">${t}</p>` : ''; }
  $('impOpen').onclick = () => { fabMenu(false); $('impCard').hidden = false; impMsg(''); $('impTxt').focus(); $('impCard').scrollIntoView({block: 'start'}); };
  $('impCancel').onclick = () => { $('impCard').hidden = true; $('impTxt').value = ''; };
  $('impPaste').onclick = async () => { try { $('impTxt').value = await navigator.clipboard.readText(); } catch (e) { impMsg('Your browser blocked reading the clipboard. Press and hold in the box and choose Paste.'); } };
  $('impGo').onclick = () => {
    let res; try { res = fromText($('impTxt').value); } catch (e) { impMsg(esc(e.message)); return; }
    L = X.put(res.list); $('impCard').hidden = true; $('impTxt').value = '';
    renderEdit();
    const pts = X.total(DATA, L); const notes = [`Imported ${L.units.length} unit${L.units.length === 1 ? '' : 's'}.`];
    if (res.missed.length) notes.push(`Couldn’t match: ${res.missed.map(esc).join(', ')}.`);
    if (res.listed && res.listed !== pts) notes.push(`The pasted list totals ${res.listed} pts; here it comes to ${pts} pts with the current datasheets. Check unit sizes, enhancements and upgrades.`);
    if (!L.dets.length) notes.push('No detachment recognised; pick one below.');
    $('impNote').innerHTML = notes.join(' '); $('impNote').hidden = false;
  };

  /* ---------- editor ---------- */
  function renderEdit() {
    show('vEdit'); $('impNote').hidden = true;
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
      <span class="chip"><b>${dp}</b>/3 DP</span><span class="chip"><b>${L.units.length}</b> units</span>
      <span class="chip">${bad ? `<b style="color:#ffb4a8">${bad}</b> to fix` : 'Legal so far'}</span>
      <button class="deploy" id="deployTop" type="button"${L.units.length ? '' : ' disabled'}>Deploy <span aria-hidden="true">›</span></button>`;
    $('back').onclick = () => { save(); renderLists(); };
    $('deployTop').onclick = () => deploy(L);
  }
  function renderDets() {
    const ds = X.detsFor(DATA, L), dp = X.dpUsed(DATA, L);
    const chosen = ds.filter((d) => L.dets.includes(d.n));
    $('dpNote').textContent = `${dp} of 3 DP used`;
    $('dets').innerHTML = ds.length ? ds.map((d) => {
      const on = L.dets.includes(d.n);
      const clash = !on && d.u && chosen.some((c) => c.u === d.u);
      const over = !on && dp + (+d.dp || 0) > 3;
      const why = clash ? `${d.u} already taken` : over ? 'Not enough DP' : '';
      return `<label class="det${on ? ' on' : ''}${why ? ' dim' : ''}"><input type="checkbox" data-det="${esc(d.n)}"${on ? ' checked' : ''}${why ? ' disabled' : ''}>
        <span class="dn"><span class="dname">${esc(d.n)} <span class="dp">${d.dp} DP</span></span>
        <span class="dmeta"><span class="fd">${esc(d.fd || 'No disposition')}${d.fa ? ` or ${esc(d.fa)}` : ''}</span>${d.u ? `<span class="uq">${esc(d.u)}</span>` : ''}${why ? `<span class="why">${esc(why)}</span>` : ''}</span></span></label>`;
    }).join('') : '<p class="note">No detachments in the datasheets for this faction.</p>';
    const opts = X.dispOptions(DATA, L); const cur = X.dispOf(DATA, L);
    if (cur && L.disp !== cur) { L.disp = cur; save(); }
    $('dispWrap').hidden = !L.dets.length;
    $('lDisp').innerHTML = opts.map((o) => `<option${o === cur ? ' selected' : ''}>${esc(o)}</option>`).join('');
    $('lDisp').disabled = opts.length < 2;
  }
  function renderWarns() {
    const w = X.check(DATA, L);
    $('warns').innerHTML = w.length ? w.map((x) => `<li class="${x.lvl}">${esc(x.t)}</li>`).join('') : '<li class="ok" style="border-color:var(--ok)">No problems found.</li>';
  }
  /* weapon profiles this unit carries with its current wargear choices */
  function weaponTable(u, e) {
    const wpOpen = e.wpc ? '' : ' open';
    const counts = X.sizeLines(u, X.entryModels(DATA, L, e), e.lc); const idx = [];
    const add = (i) => { if (!idx.includes(i)) idx.push(i); };
    u.L.forEach((l, li) => {
      if (!counts[li]) return;
      (l.d || []).forEach(add);
      l.g.forEach((g, gi) => { const cs = X.optCounts(u, e, li, gi, counts[li], X.entryModels(DATA, L, e)); g.o.forEach((o, oi) => { if (cs[oi] > 0) (o.w || []).forEach(add); }); });
    });
    const ws = idx.map((i) => u.w[i]).filter(Boolean);
    if (!ws.length) return '';
    const rows = ws.map((w) => `<tr><td><b>${esc(w.n)}</b>${w.kw ? `<div class="mut wkw">${window.Keywords.html(w.kw)}</div>` : ''}</td><td>${esc(w.r || '—')}</td><td>${esc(w.A)}</td><td>${w.k ? w.k + '+' : '—'}</td><td>${esc(w.S)}</td><td>${esc(w.AP)}</td><td>${esc(w.D)}</td></tr>`).join('');
    return `<details class="gear wp"${wpOpen}><summary><span>Weapon profiles</span><span class="mut">${ws.length} profile${ws.length > 1 ? 's' : ''}</span></summary><div class="wtw"><table class="wt"><thead><tr><th>Weapon</th><th>Range</th><th>A</th><th>BS/WS</th><th>S</th><th>AP</th><th>D</th></tr></thead><tbody>${rows}</tbody></table></div><div class="row" style="margin-top:8px"><button type="button" class="btn ghost sm" data-a="copywp">Copy weapons</button></div></details>`;
  }
  /* a unit's own characteristics: M, T, Sv, W (per model), Ld, OC */
  /* characteristics as this entry has them: wargear and enhancement changes applied, improved values in green */
  function statRow(u, mods = []) {
    const r = X.applyStats(u.st || {}, mods, (u.df || {}).inv);
    const cell = (k, l) => `<div class="sv"><span>${l}</span><b${r.up[k] ? ' class="up"' : ''}>${esc(r.txt[k])}</b></div>`;
    return `<div class="stats" aria-label="Unit characteristics">${cell('M', 'M')}${cell('T', 'T')}${cell('SV', 'Sv')}${cell('W', 'W')}${cell('LD', 'Ld')}${cell('OC', 'OC')}${cell('INV', 'Inv')}</div>`;
  }
  /* classification tag: the first of these keywords the datasheet carries */
  function classOf(u) {
    if (!u) return '';
    const kw = (u.kw || []).map((k) => String(k).toLowerCase());
    const hit = ['character', 'titanic', 'monster', 'vehicle', 'mounted', 'beast', 'swarm', 'infantry'].find((c) => kw.includes(c));
    return hit ? hit.replace(/^./, (c) => c.toUpperCase()) : '';
  }
  function stepRow(label, n, key) {
    return `<div class="opt-row"><span class="ol">${label}</span><span class="stp"><button type="button" class="btn ghost sm" data-a="ostep" data-k="${key}" data-d="-1" aria-label="Remove one">−</button><b class="sn">${n}</b><button type="button" class="btn ghost sm" data-a="ostep" data-k="${key}" data-d="1" aria-label="Add one">+</button></span></div>`;
  }
  function unitCard(e) {
    const u = D(e.n); const pts = X.entryPts(DATA, L, e); const m = X.entryModels(DATA, L, e);
    const leader = L.units.find((x) => x.lead === e.id && !x.sup);
    const support = L.units.find((x) => x.lead === e.id && x.sup);
    const ch = u && X.isChar(u);
    const k = X.copyIndex(L, e);
    const sizes = (u && u.p || []).map((t, i) => `<button type="button" class="size${i === (e.size || 0) ? ' on' : ''}" aria-pressed="${i === (e.size || 0)}" data-a="size" data-i="${i}"><b>${t[0]}</b> model${t[0] > 1 ? 's' : ''}<span>${X.priceFor(u, +t[0], k)} pts</span></button>`).join('');
    const counts = u ? X.sizeLines(u, m, e.lc) : [];
    const gearRows = u ? u.L.map((l, li) => {
      if (!l.g.length && l.mn !== 0) return '';
      if (!counts[li] && l.mn !== 0) return '';
      const lineRow = l.mn === 0 ? stepRow(`${esc(l.n)}`, counts[li], `L|${li}`) : `<div class="gln">${esc(l.n)} <span class="mut">×${counts[li]}</span></div>`;
      const groups = l.g.map((g, gi) => {
        const cs = X.optCounts(u, e, li, gi, counts[li], m);
        const rows = g.o.map((o, oi) => stepRow(`${esc(o.n)}${o.p && !o.d ? ` <span class="mut">+${o.p} pts</span>` : ''}${o.cap ? ` <span class="mut">max ${o.cap}</span>` : o.per ? ` <span class="mut">${o.pm || 1} per ${o.per}</span>` : ''}`, cs[oi], `${li}|${gi}|${oi}`));
        if (g.mn <= 0) rows.push(stepRow('None', cs[g.o.length], `${li}|${gi}|${g.o.length}`));
        return `<div class="grp-opts"><div class="mut">${esc(g.n)}</div>${rows.join('')}</div>`;
      }).join('');
      return `<div class="gl">${lineRow}${groups}</div>`;
    }).join('') : '';
    const gearTxt = u ? X.wargear(DATA, L, e) : [];
    const wpTable = u ? weaponTable(u, e) : '';
    const enh = u ? X.enhFor(DATA, L, u) : [];
    const enhOpts = `<option value="">None</option>` + enh.map((x) => `<option value="${esc(x.n)}"${x.n === e.enh ? ' selected' : ''}>${esc(x.n)} · +${x.pts} pts${x.up ? ' (upgrade)' : ''}</option>`).join('') + (e.enh && !enh.some((x) => x.n === e.enh) ? `<option selected value="${esc(e.enh)}">${esc(e.enh)} (not available)</option>` : '');
    const canLeadAny = ch && ((u.lt && u.lt.length) || (u.ld && u.ld.length));
    const targets = canLeadAny ? L.units.filter((x) => x.id !== e.id && !X.isChar(D(x.n) || {})) : [];
    const leadable = targets.filter((x) => { const T = D(x.n); return T && X.canLead(u, T, e.enh); });
    const curBad = e.lead && !leadable.some((x) => x.id === e.lead) ? L.units.find((x) => x.id === e.lead) : null;
    const dupNo = (x) => L.units.filter((y) => y.n === x.n).length > 1 ? ` (${L.units.filter((y) => y.n === x.n).indexOf(x) + 1})` : '';
    const leadOpts = `<option value="">${e.sup ? 'Not supporting a unit' : 'Not leading a unit'}</option>` + leadable.map((x) => `<option value="${esc(x.id)}"${x.id === e.lead ? ' selected' : ''}>${esc(x.n)}${dupNo(x)}</option>`).join('') + (curBad ? `<option value="${esc(curBad.id)}" selected>${esc(curBad.n)} (can’t lead)</option>` : '');
    const sub = [m > 1 ? `${m} models` : '', u ? u.kw.filter((k) => /^(Infantry|Vehicle|Monster|Mounted|Beast|Swarm|Epic Hero|Battleline|Dedicated Transport|Fly|Titanic)$/i.test(k)).join(' · ') : 'Not in the current datasheets',
      leader ? `Led by ${leader.n}` : '', support ? `Supported by ${support.n}` : '', e.lead ? `${e.sup ? 'Supporting' : 'Leading'} ${(L.units.find((x) => x.id === e.lead) || {}).n || ''}` : ''].filter(Boolean).join(' · ');
    const min = !!e.min; const cls = classOf(u);
    const eh = e.enh ? enh.find((x) => x.n === e.enh) : null;
    const abRows = (u && u.as ? u.as : []).map((a) => `<div class="ab"><b>${esc(a.n)}</b>${a.d ? `<p>${esc(a.d)}</p>` : ''}</div>`).join('');
    const enhBlock = eh && eh.d ? `<div class="ab enh-ab"><b>${esc(eh.n)}</b> <span class="mut">+${eh.pts} pts</span><p>${esc(eh.d)}</p></div>` : '';
    const abTable = abRows || enhBlock ? `<details class="gear abil"${e.abc ? '' : ' open'}><summary><span>Abilities</span><span class="mut">${enhBlock ? 'with enhancement' : `${(u && u.as ? u.as.length : 0)}`}</span></summary>${enhBlock}${abRows}</details>` : '';
    return `<div class="u${e.lead ? ' led' : ''}${min ? ' min' : ''}" data-u="${esc(e.id)}">
      <div class="uh"><div class="n">${esc(e.n)}${cls ? `<span class="tag" style="background:var(--line);color:var(--ink)">${esc(cls)}</span>` : ''}${leader ? '<span class="tag" style="background:var(--line);color:var(--ink)">Attached</span>' : ''}${e.warlord ? '<span class="tag">Warlord</span>' : ''}${e.enh ? '<span class="tag" style="background:var(--line);color:var(--ink)">Enhanced</span>' : ''}</div><div class="p">${pts}<button type="button" class="chev" data-a="min" aria-expanded="${!min}" aria-label="${min ? 'Expand' : 'Minimise'} ${esc(e.n)}">${min ? '▾' : '▴'}</button></div><div class="sub">${esc(sub)}</div></div>
      ${u ? statRow(u, X.effectsFor(DATA, L, u, e)) : ''}
      ${u && u.kw && u.kw.length ? `<p class="kws"><b>Keywords</b> ${esc(u.kw.join(', '))}</p>` : ''}
      ${u && u.p && u.p.length > 1 ? `<div class="sizes" role="group" aria-label="Unit size">${sizes}</div>` : ''}
      <div class="uc">
        ${canLeadAny && (leadable.length || curBad) ? `<label class="f">Leading<select data-k="lead">${leadOpts}</select></label><label class="f" style="flex:0 0 auto"><input type="checkbox" data-k="sup"${e.sup ? ' checked' : ''}> Support</label>` : canLeadAny ? '<p class="note" style="margin:0;align-self:end">No unit in this list it can lead yet.</p>' : ''}
        ${enh.length || e.enh ? `<label class="f">${ch && !u.epic ? 'Enhancement' : 'Upgrade'}<select data-k="enh">${enhOpts}</select></label>` : ''}
      </div>
      ${gearRows ? `<details class="gear"><summary><span>Wargear</span><span class="mut">${esc(gearTxt.join(', ') || 'none')}</span></summary>${gearRows}</details>` : ''}
      ${wpTable}
      ${abTable}
      <div class="ua">${ch ? `<label class="chk"><input type="checkbox" data-k="warlord"${e.warlord ? ' checked' : ''}>Warlord</label>` : ''}
        <span style="flex:1"></span>
        <button class="btn ghost sm" type="button" data-a="calc">Calculator</button>
        <button class="btn ghost sm" type="button" data-a="copy" aria-label="Add another ${esc(e.n)}">+1</button>
        <button class="btn ghost sm" type="button" data-a="rm" aria-label="Remove ${esc(e.n)}">Remove</button></div>
    </div>`;
  }
  /* every unit goes in one category by its main type; Battleline and Infantry are separate */
  const CATS = [['char', 'Characters'], ['attached', 'Attached characters'], ['battleline', 'Battleline'], ['infantry', 'Infantry'],
    ['mounted', 'Mounted'], ['beast', 'Beasts'], ['swarm', 'Swarms'], ['monster', 'Monsters'], ['vehicle', 'Vehicles'],
    ['titanic', 'Titanic'], ['trans', 'Dedicated transports'], ['other', 'Other datasheets']];
  function catOf(u) {
    if (!u) return 'other';
    if (X.isChar(u)) return 'char';
    if (X.kwHas(u, 'Battleline')) return 'battleline';
    if (X.kwHas(u, 'Dedicated Transport')) return 'trans';
    for (const k of ['titanic', 'monster', 'vehicle', 'mounted', 'beast', 'swarm', 'infantry']) if (X.kwHas(u, k.charAt(0).toUpperCase() + k.slice(1))) return k;
    return 'other';
  }
  function renderUnits() {
    if (!L.units.length) { $('units').innerHTML = '<div class="empty" style="margin-top:12px">No units yet. Pick a detachment, then tap the <b>+</b> button.</div>'; return; }
    // a leader and the unit it leads are shown together under Attached characters, right under Characters
    const byId = new Map(L.units.map((x) => [x.id, x]));
    const hit = (e) => !unitQ || `${e.n} ${((D(e.n) || {}).kw || []).join(' ')}`.toLowerCase().includes(unitQ);
    const pairs = []; const paired = new Set();
    for (const c of L.units) {
      const b = c.lead ? byId.get(c.lead) : null;
      if (!b || b.id === c.id) continue;
      if (!hit(c) && !hit(b)) { paired.add(c.id); paired.add(b.id); continue; }
      pairs.push(c, b); paired.add(c.id); paired.add(b.id);
    }
    const closed = new Set(L.closed || []);
    const head = (k, label, es) => {
      const pts = es.reduce((z, e) => z + X.entryPts(DATA, L, e), 0);
      return `<button type="button" class="grp-t" data-g="${k}" aria-expanded="${!closed.has(k)}"><span>${label} <span class="mut">${es.length}</span></span><span class="mut">${pts} pts ${closed.has(k) ? '▸' : '▾'}</span></button>`;
    };
    const body = (k, es) => (closed.has(k) ? '' : es.map(unitCard).join(''));
    const by = {};
    for (const e of L.units) if (!paired.has(e.id) && hit(e)) (by[catOf(D(e.n))] ||= []).push(e);
    let h = '';
    for (const [k, label] of CATS) {
      if (k === 'attached') {
        if (pairs.length) h += head(k, label, pairs) + body(k, pairs);
        continue;
      }
      const es = by[k] || [];
      if (es.length) h += head(k, label, es) + body(k, es);
    }
    $('units').innerHTML = h;
  }
  $('lName').addEventListener('input', (e) => { L.name = e.target.value; save(); });
  $('uq').addEventListener('input', (e) => { unitQ = e.target.value.trim().toLowerCase(); renderUnits(); });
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
  $('lDisp').addEventListener('change', (e) => { L.disp = e.target.value; save(); renderBody(); });
  $('dets').addEventListener('change', (e) => {
    const n = e.target.dataset.det; if (!n) return;
    if (e.target.checked) L.dets.push(n); else L.dets = L.dets.filter((d) => d !== n);
    save(); renderBody();
  });
  $('units').addEventListener('change', (e) => {
    const card = e.target.closest('[data-u]'); const k = e.target.dataset.k; if (!card || !k) return;
    const en = L.units.find((x) => x.id === card.dataset.u);
    if (k === 'enh') en.enh = e.target.value;
    if (k === 'lead') en.lead = e.target.value;
    if (k === 'sup') en.sup = e.target.checked;
    if (k === 'warlord') { for (const x of L.units) x.warlord = false; en.warlord = e.target.checked; }
    save(); renderBody();
  });
  $('units').addEventListener('toggle', (ev) => {
    const d = ev.target; if (!d.classList) return;
    const isWp = d.classList.contains('wp'), isAb = d.classList.contains('abil'); if (!isWp && !isAb) return;
    const en = L.units.find((x) => x.id === (d.closest('[data-u]') || {}).dataset?.u); if (!en) return;
    if (isWp) en.wpc = !d.open; else en.abc = !d.open;
    save();
  }, true);
  $('units').addEventListener('click', (e) => {
    const g = e.target.closest('[data-g]');
    if (g) { const set = new Set(L.closed || []); const k = g.dataset.g; set.has(k) ? set.delete(k) : set.add(k); L.closed = [...set]; save(); renderBody(); return; }
    const b = e.target.closest('[data-a]'); if (!b) return;
    const id = b.closest('[data-u]').dataset.u; const i = L.units.findIndex((x) => x.id === id); const en = L.units[i];
    if (b.dataset.a === 'copywp') {
      const tbl = b.closest('details').querySelector('table.wt');
      const rows = [...tbl.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => c.innerText.replace(/\s+/g, ' ').trim()).join('\t')).join('\n');
      navigator.clipboard.writeText(`${en.n}\n${rows}`).then(() => toast('Weapons copied'), () => toast('Could not copy on this device'));
      return;
    }
    if (b.dataset.a === 'size') { en.size = +b.dataset.i; save(); renderBody(); return; }
    if (b.dataset.a === 'ostep') { const parts = b.dataset.k.split('|'); if (parts[0] === 'L') X.stepLine(DATA, L, en, +parts[1], +b.dataset.d); else { const [li, gi, oi] = parts.map(Number); X.stepOpt(DATA, L, en, li, gi, oi, +b.dataset.d); } save(); renderBody(); const g = document.querySelector(`[data-u="${id}"] .gear`); if (g) g.open = true; return; }
    if (b.dataset.a === 'min') { en.min = !en.min; save(); renderBody(); return; }
    if (b.dataset.a === 'rm') { L.units.splice(i, 1); for (const x of L.units) if (x.lead === id) x.lead = ''; toast(`Removed ${en.n}`); }
    if (b.dataset.a === 'copy') { L.units.splice(i + 1, 0, {id: X.uid(), n: en.n, size: en.size || 0, opts: Object.assign({}, en.opts || {}), warlord: false, enh: '', lead: ''}); toast(`Added another ${en.n}`); }
    if (b.dataset.a === 'calc') {
      const leader = L.units.find((x) => x.lead === id);
      const u = D(en.n); const tgt = u && X.isChar(u) && en.lead ? L.units.find((x) => x.id === en.lead) : null;
      const unit = tgt ? tgt.n : en.n, lead = tgt ? en.n : (leader ? leader.n : '');
      try { localStorage.setItem('dataslate-handoff', JSON.stringify({fac: L.fac, unit, leader: lead, phase: 'shoot', models: X.entryModels(DATA, L, tgt || en), detachment: L.dets.join(' + '), opts: Object.fromEntries([tgt || en, tgt ? en : leader].filter(Boolean).map((x) => [x.n, x.opts || {}])), oc: Object.fromEntries([tgt || en, tgt ? en : leader].filter(Boolean).map((x) => [x.n, x.oc || {}]))})); } catch (err) {}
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
  function deploy(list) { if (!list || !list.units.length) { toast('Add some units first'); return; } X.put(list); try { localStorage.setItem('dataslate-newgame', list.id); } catch (e) {} location.href = 'battle.html'; }
  $('play').onclick = () => deploy(L);
  $('dup').onclick = () => { const c = JSON.parse(JSON.stringify(L)); c.id = X.blank().id; c.name = (L.name || 'Untitled list') + ' (copy)'; c.created = Date.now(); L = X.put(c); renderEdit(); toast('Duplicated'); };
  /* delete confirmation: asked every time */
  let onConfirm = null, lastFocus = null;
  function askDelete(list, ok) {
    lastFocus = document.activeElement; onConfirm = ok;
    $('cfText').textContent = `Delete “${list.name || 'Untitled list'}”? This can’t be undone.`;
    $('confirm').hidden = false; $('cfNo').focus();
  }
  function closeConfirm() { $('confirm').hidden = true; onConfirm = null; if (lastFocus && document.contains(lastFocus)) lastFocus.focus(); }
  $('cfNo').onclick = closeConfirm;
  $('cfYes').onclick = () => { const f = onConfirm; closeConfirm(); if (f) f(); };
  $('confirm').addEventListener('click', (e) => { if (e.target.id === 'confirm') closeConfirm(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('confirm').hidden) closeConfirm(); });
  $('del').onclick = () => askDelete(L, () => { X.remove(L.id); L = null; renderLists(); toast('List deleted'); });


  /* ---------- share: QR, link, picture ---------- */
  let shareUrl = '';
  async function openShare() {
    save(); $('shImg').style.display = 'none';
    const packed = await X.pack(L); shareUrl = X.shareLink(packed);
    try { $('qrBox').innerHTML = window.QR.svg(shareUrl, shareUrl.length > 1200 ? 'L' : 'M', 280); }
    catch (e) { $('qrBox').innerHTML = '<p class="note">This list is too big for a QR code. Use Share link or Share picture instead.</p>'; }
    $('shareModal').hidden = false;
  }
  function listPicture() {
    const W = 1080, pad = 64, c = document.createElement('canvas'), g = c.getContext('2d');
    const serif = '"Cinzel", Georgia, serif', sans = 'Inter, system-ui, sans-serif';
    const groups = [['Characters', (u) => u && X.isChar(u)], ['Battleline', (u) => u && !X.isChar(u) && X.kwHas(u, 'Battleline')], ['Dedicated transports', (u) => u && !X.isChar(u) && X.kwHas(u, 'Dedicated Transport')], ['Other datasheets', () => true]];
    const rows = []; const done = new Set();
    for (const [h, f] of groups) {
      const es = L.units.filter((e) => !done.has(e.id) && f(D(e.n))); if (!es.length) continue;
      rows.push({h});
      for (const e of es) {
        done.add(e.id); const m = X.entryModels(DATA, L, e); const subs = [];
        if (e.warlord) subs.push('Warlord'); if (m > 1) subs.push(m + ' models'); if (e.enh) subs.push(e.enh);
        if (e.lead) { const t = L.units.find((x) => x.id === e.lead); if (t) subs.push('Leading ' + t.n); }
        const gear = X.wargear(DATA, L, e).join(', '); rows.push({n: e.n, p: X.entryPts(DATA, L, e), s: subs.join(' · '), g: gear});
      }
    }
    const wrap = (text, font, max) => { g.font = font; const words = String(text).split(' '); const out = []; let line = '';
      for (const w of words) { const t = line ? line + ' ' + w : w; if (g.measureText(t).width > max && line) { out.push(line); line = w; } else line = t; } if (line) out.push(line); return out; };
    // measure
    let H = 300; const f1 = `600 34px ${sans}`, f2 = `400 26px ${sans}`;
    for (const r of rows) { if (r.h) H += 78; else { H += 52; if (r.s) H += wrap(r.s, f2, W - pad * 2 - 140).length * 34; if (r.g) H += wrap(r.g, f2, W - pad * 2 - 140).length * 34; H += 12; } }
    H += 170; c.width = W; c.height = H;
    g.fillStyle = '#faf7f5'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#7a1018'; g.fillRect(0, 0, W, 250); g.fillStyle = '#c99a2e'; g.fillRect(0, 250, W, 8);
    g.fillStyle = '#f2c75c'; g.font = `700 24px ${sans}`; g.fillText((L.fac + (L.chapter ? ' · ' + L.chapter.replace(/([a-z])([A-Z])/g, '$1 $2') : '') + ' · ' + X.SIZE(L.limit)).toUpperCase(), pad, 78, W - pad * 2);
    g.textAlign = 'right'; g.font = `700 72px ${serif}`; const tot = String(X.total(DATA, L)); g.font = `400 32px ${sans}`; const limW = g.measureText('/' + L.limit).width;
    g.fillStyle = '#e7cfb6'; g.fillText('/' + L.limit, W - pad, 156); g.fillStyle = '#f5ecdc'; g.font = `700 72px ${serif}`; g.fillText(tot, W - pad - limW - 4, 156); const totW = g.measureText(tot).width + limW + 4; g.textAlign = 'left';
    g.fillStyle = '#f5ecdc'; g.font = `700 64px ${serif}`; g.fillText(L.name || 'Untitled list', pad, 156, W - pad * 2 - totW - 30);
    g.font = `400 28px ${sans}`; g.fillStyle = '#e7cfb6'; g.fillText(L.dets.join(' + ') || 'No detachment', pad, 212, W - pad * 2);
    let y = 300;
    for (const r of rows) {
      if (r.h) { y += 40; g.fillStyle = '#9d1822'; g.font = `700 24px ${sans}`; g.fillText(r.h.toUpperCase(), pad, y); g.fillStyle = '#e3dcd8'; g.fillRect(pad, y + 14, W - pad * 2, 2); y += 38; continue; }
      y += 40; g.fillStyle = '#1d1a1b'; g.font = f1; g.fillText(r.n, pad, y, W - pad * 2 - 160);
      g.textAlign = 'right'; g.font = `700 36px ${serif}`; g.fillText(String(r.p), W - pad, y); g.textAlign = 'left';
      g.fillStyle = '#6b6265';
      for (const t of [r.s, r.g]) if (t) for (const ln of wrap(t, f2, W - pad * 2 - 140)) { y += 34; g.font = f2; g.fillText(ln, pad, y); }
      y += 12;
    }
    y = H - 110; g.fillStyle = '#e3dcd8'; g.fillRect(pad, y, W - pad * 2, 2);
    g.fillStyle = '#6b6265'; g.font = `400 24px ${sans}`; g.fillText(`${L.units.length} units · ${X.dpUsed(DATA, L)}/3 DP · Made with Dataslate (P1)`, pad, y + 56);
    return new Promise((res) => c.toBlob(res, 'image/png'));
  }
  $('shareBtn').onclick = () => openShare();
  $('shClose').onclick = () => { $('shareModal').hidden = true; };
  $('shareModal').addEventListener('click', (e) => { if (e.target.id === 'shareModal') $('shareModal').hidden = true; });
  $('shCopy').onclick = async () => { try { await navigator.clipboard.writeText(shareUrl); toast('Link copied'); } catch (e) { toast('Couldn’t copy the link'); } };
  $('shLink').onclick = async () => { if (navigator.share) { try { await navigator.share({title: L.name || 'Army list', url: shareUrl}); } catch (e) {} } else $('shCopy').click(); };
  $('shPic').onclick = async () => {
    const blob = await listPicture(); if (!blob) { toast('Couldn’t draw the picture'); return; }
    const name = (L.name || 'army-list').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') + '.png';
    const file = new File([blob], name, {type: 'image/png'});
    const url = URL.createObjectURL(blob); $('shImg').src = url; $('shImg').style.display = 'block';
    if (navigator.canShare && navigator.canShare({files: [file]})) { try { await navigator.share({files: [file], title: L.name || 'Army list'}); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); toast('Picture saved');
  };
  async function openSharedFromLink() {
    const m = location.hash.match(/^#share=([01][A-Za-z0-9_-]+)$/); if (!m) return false;
    history.replaceState(null, '', location.pathname);
    try { const l = await X.unpack(m[1]); L = X.put(l); renderEdit(); $('impNote').innerHTML = `Shared list added to your lists: ${esc(L.name || 'Untitled list')}, ${X.total(DATA, L)} pts.`; $('impNote').hidden = false; return true; }
    catch (e) { toast(e.message || 'Couldn’t open that shared list'); return false; }
  }

  /* ---------- boot ---------- */
  (async () => {
    try { DATA = await window.DataStore.ensure($('loading')); }
    catch (e) { $('loading').textContent = 'Couldn’t open this device’s storage. Check the browser isn’t in private mode, then reopen the app.'; return; }
    $('loading').hidden = true;
    if (await openSharedFromLink()) return;
    const id = new URLSearchParams(location.search).get('list');
    L = id ? X.get(id) : null;
    if (L) renderEdit(); else renderLists();
  })();
})();
