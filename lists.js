/* Saved army lists, shared by the List Builder and the Battle Tracker. Stored on this device. */
(function () {
  const KEY = 'ds-lists';
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  function all() { try { const a = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function write(a) { localStorage.setItem(KEY, JSON.stringify(a)); }
  function get(id) { return all().find((l) => l.id === id) || null; }
  function put(list) { const a = all(); list.updated = Date.now(); const i = a.findIndex((l) => l.id === list.id); if (i >= 0) a[i] = list; else a.unshift(list); write(a); return list; }
  function remove(id) { write(all().filter((l) => l.id !== id)); }
  function blank(fac) { return {id: 'l' + uid(), name: '', fac: fac || '', chapter: '', limit: 2000, dets: [], units: [], created: Date.now(), updated: Date.now()}; }

  /* ---- datasheet lookups (DATA = the app's datasheet file) ---- */
  function index(DATA) {
    if (DATA._lx) return DATA._lx;
    const byFac = {}; for (const u of DATA.units) (byFac[u.f] ||= []).push(u);
    return (DATA._lx = {byFac});
  }
  const ds = (DATA, fac, n) => (index(DATA).byFac[fac] || []).find((u) => u.n === n) || null;
  /* chapter keyword of a unit, e.g. "DarkAngels" */
  function chapters(DATA, fac) { return [...new Set(((DATA.fac[fac] || {}).dets || []).map((d) => d.ch).filter((c) => c && c !== 'Codex'))]; }
  function unitChapter(DATA, fac, u) { const cs = chapters(DATA, fac); return cs.find((c) => u.kw.some((k) => norm(k) === norm(c))) || ''; }
  function unitsFor(DATA, list) {
    const us = index(DATA).byFac[list.fac] || [];
    if (!chapters(DATA, list.fac).length) return us;
    return us.filter((u) => { const c = unitChapter(DATA, list.fac, u); return !c || norm(c) === norm(list.chapter); });
  }
  function detsFor(DATA, list) {
    return ((DATA.fac[list.fac] || {}).dets || []).filter((d) => !d.ch || d.ch === 'Codex' || norm(d.ch) === norm(list.chapter));
  }
  const kwHas = (u, w) => u.kw.some((k) => norm(k) === norm(w));
  const isChar = (u) => !!u.ch;
  /* units this leader may join, from its Leader ability */
  function leadTargets(leader) {
    const out = [];
    for (const l of leader.ld || []) {
      if (l.length > 80 || /attach this/i.test(l)) continue;
      for (const part of l.split(/,| or | and /i)) { const p = norm(part); if (p) out.push(p); }
    }
    return out;
  }
  function canLead(leader, target) {
    if (Array.isArray(leader.lt)) return leader.lt.some(([f, n]) => f === target.f && n === target.n);
    const ts = leadTargets(leader); const n = norm(target.n);
    return ts.some((t) => n === t || n.startsWith(t) || t.startsWith(n));
  }
  const allowsSecondLeader = (leader) => (leader.ld || []).some((l) => /even if/i.test(l));
  function enhFor(DATA, list, u) {
    if (!u || !isChar(u) || u.epic) return [];
    const out = [];
    for (const d of detsFor(DATA, list).filter((d) => list.dets.includes(d.n))) {
      for (const e of d.e || []) {
        if (e.only && !e.only.every((w) => u.kw.some((k) => norm(k).includes(norm(w))))) continue;
        out.push({n: e.n, pts: +e.pts || 0, det: d.n});
      }
    }
    return out;
  }
  /* models per line for a squad size: minimums first, then fill the biggest lines, within group caps */
  function sizeLines(u, models) {
    const L = u.L || []; const c = L.map((l) => +l.mn || 0);
    const cap = {}; L.forEach((l) => { cap[l.a] = Math.max(cap[l.a] || 0, +l.cap || +l.mx || 0); });
    const gsum = (a) => L.reduce((z, l, i) => z + (l.a === a ? c[i] : 0), 0);
    let left = models - c.reduce((a, b) => a + b, 0);
    const order = L.map((l, i) => i).sort((i, j) => (L[j].mx - L[j].mn) - (L[i].mx - L[i].mn) || i - j);
    for (const pass of [0, 1]) for (const i of order) { if (left <= 0) break; const room = Math.min((pass ? cap[L[i].a] : L[i].mx) - c[i], cap[L[i].a] - gsum(L[i].a)); const add = Math.max(0, Math.min(room, left)); c[i] += add; left -= add; }
    return c;
  }
  /* price table for the k-th copy (1-based) of a datasheet */
  function tableFor(u, k) {
    if (!u.pc) return u.p || [];
    for (const c of u.pc) if (!c.to || k <= c.to) return c.t;
    return u.pc[u.pc.length - 1].t;
  }
  function priceFor(u, models, k) {
    const t = tableFor(u, k || 1); if (!t.length) return 0;
    const hit = t.find((x) => +x[0] >= models); return +(hit || t[t.length - 1])[1];
  }
  function copyIndex(list, e) { let k = 0; for (const x of list.units) { if (x.n === e.n) k++; if (x === e) break; } return k || 1; }
  function optChoice(u, e, li, gi) { const k = li + '|' + gi; const g = u.L[li].g[gi]; if (e.opts && k in e.opts) return e.opts[k]; const d = g.o.findIndex((o) => o.d); return d >= 0 ? d : (g.mn > 0 ? 0 : -1); }
  /* chosen wargear as text, e.g. ["3x Castellan Axe", "1x Vexilla"] */
  function wargear(DATA, list, e) {
    const u = ds(DATA, list.fac, e.n); if (!u) return [];
    const counts = sizeLines(u, entryModels(DATA, list, e)); const size = counts.reduce((a, b) => a + b, 0); const out = [];
    u.L.forEach((l, li) => {
      if (!counts[li]) return;
      l.g.forEach((g, gi) => {
        const ch = optChoice(u, e, li, gi); if (ch < 0) return;
        const o = g.o[ch]; let n = counts[li];
        if (o.cap) n = Math.min(n, o.cap); if (o.per) n = Math.min(n, Math.floor(size / o.per) * (o.pm || 1));
        if (n > 0) out.push(`${n}x ${o.n}`);
      });
    });
    return out;
  }
  function entryPts(DATA, list, e) {
    const u = ds(DATA, list.fac, e.n); if (!u) return 0;
    let p = priceFor(u, entryModels(DATA, list, e), copyIndex(list, e));
    if (e.enh) { const x = enhFor(DATA, list, u).find((x) => x.n === e.enh); if (x) p += x.pts; }
    return p;
  }
  function entryModels(DATA, list, e) {
    const u = ds(DATA, list.fac, e.n); if (!u) return 1;
    const tier = (u.p || [])[e.size || 0]; if (tier) return +tier[0];
    const g = {}; (u.L || []).forEach((l) => { g[l.a] = (g[l.a] || 0) + l.mn; }); return Math.max(1, Object.values(g).reduce((a, b) => a + b, 0));
  }
  const total = (DATA, list) => list.units.reduce((z, e) => z + entryPts(DATA, list, e), 0);
  const dpUsed = (DATA, list) => detsFor(DATA, list).filter((d) => list.dets.includes(d.n)).reduce((z, d) => z + (+d.dp || 0), 0);

  /* problems worth flagging; "check" items depend on the event pack */
  function check(DATA, list) {
    const out = []; const pts = total(DATA, list);
    if (!list.fac) return out;
    if (pts > list.limit) out.push({lvl: 'bad', t: `${pts - list.limit} points over the ${list.limit}-point limit.`});
    const dp = dpUsed(DATA, list);
    if (!list.dets.length) out.push({lvl: 'warn', t: 'No detachment picked.'});
    if (dp > 3) out.push({lvl: 'bad', t: `Detachments use ${dp} DP; the limit is 3.`});
    const counts = {};
    for (const e of list.units) counts[e.n] = (counts[e.n] || 0) + 1;
    for (const [n, c] of Object.entries(counts)) {
      const u = ds(DATA, list.fac, n); if (!u) { out.push({lvl: 'bad', t: `${n} isn’t in the current datasheets.`}); continue; }
      if (u.epic && c > 1) out.push({lvl: 'bad', t: `${n} is an Epic Hero and can only be taken once.`});
      const cap = kwHas(u, 'Battleline') || kwHas(u, 'Dedicated Transport') ? 6 : 3;
      if (!u.epic && c > cap) out.push({lvl: 'warn', t: `${c}× ${n}: more than ${cap} of one datasheet. Check your event pack.`});
    }
    const enh = {};
    for (const e of list.units) if (e.enh) {
      enh[e.enh] = (enh[e.enh] || 0) + 1;
      const u = ds(DATA, list.fac, e.n);
      if (u && !enhFor(DATA, list, u).some((x) => x.n === e.enh)) out.push({lvl: 'bad', t: `${e.enh} isn’t available to ${e.n} with these detachments.`});
    }
    for (const [n, c] of Object.entries(enh)) if (c > 1) out.push({lvl: 'bad', t: `${n} is taken ${c} times; each enhancement can only be taken once.`});
    const wl = list.units.filter((e) => e.warlord).length;
    if (list.units.length && !wl) out.push({lvl: 'warn', t: 'No Warlord chosen.'});
    if (wl > 1) out.push({lvl: 'bad', t: 'More than one Warlord.'});
    const led = {};
    for (const e of list.units) if (e.lead) {
      const L = ds(DATA, list.fac, e.n); const tgt = list.units.find((x) => x.id === e.lead); const T = tgt && ds(DATA, list.fac, tgt.n);
      if (!tgt) continue;
      if (L && T && !canLead(L, T)) out.push({lvl: 'warn', t: `${e.n} doesn’t list ${tgt.n} as a unit it can lead.`});
      (led[e.lead] ||= []).push(L);
    }
    for (const [id, ls] of Object.entries(led)) if (ls.length > 1 && !ls.slice(1).every((L) => L && allowsSecondLeader(L))) {
      const tgt = list.units.find((x) => x.id === id); out.push({lvl: 'warn', t: `${tgt ? tgt.n : 'A unit'} has ${ls.length} leaders. Check their Leader rules allow it.`});
    }
    return out;
  }

  const SIZE = (l) => (l <= 1000 ? 'Incursion' : l <= 2000 ? 'Strike Force' : 'Onslaught');
  /* text in the Warhammer-app style, which the tracker's importer also reads */
  function toText(DATA, list) {
    const L = [];
    L.push(`${list.name || 'Untitled list'} (${total(DATA, list)} Points)`, '');
    L.push(list.fac + (list.chapter ? ` (${list.chapter.replace(/([a-z])([A-Z])/g, '$1 $2')})` : ''));
    L.push(`${SIZE(list.limit)} (${list.limit} Points)`);
    for (const d of list.dets) L.push(d);
    L.push('');
    const groups = [['CHARACTERS', (u) => u && isChar(u)], ['BATTLELINE', (u) => u && !isChar(u) && kwHas(u, 'Battleline')], ['DEDICATED TRANSPORTS', (u) => u && !isChar(u) && kwHas(u, 'Dedicated Transport')], ['OTHER DATASHEETS', () => true]];
    const done = new Set();
    for (const [h, f] of groups) {
      const es = list.units.filter((e) => !done.has(e.id) && f(ds(DATA, list.fac, e.n)));
      if (!es.length) continue;
      L.push(h, '');
      for (const e of es) {
        done.add(e.id);
        const m = entryModels(DATA, list, e);
        L.push(`${e.n} (${entryPts(DATA, list, e)} Points)`);
        if (e.warlord) L.push('  • Warlord');
        if (m > 1) L.push(`  • ${m} models`);
        if (e.enh) L.push(`  • Enhancement: ${e.enh}`);
        for (const w of wargear(DATA, list, e)) L.push(`  • ${w}`);
        if (e.lead) { const t = list.units.find((x) => x.id === e.lead); if (t) L.push(`  • Leading: ${t.n}`); }
        L.push('');
      }
    }
    return L.join('\n').trim() + '\n';
  }
  window.Lists = {sizeLines, priceFor, tableFor, copyIndex, optChoice, wargear, all, get, put, remove, blank, uid, ds, chapters, unitsFor, detsFor, enhFor, canLead, entryPts, entryModels, total, dpUsed, check, toText, SIZE, isChar, kwHas, norm};
})();
