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
  /* manual rules the dataset misses: enhancements that let the bearer lead units the datasheet doesn't list */
  const ENH_LEADS = {'Wolf-Touched': [/^wulfen/i]};
  function canLead(leader, target, enh) {
    if (enh && ENH_LEADS[enh] && ENH_LEADS[enh].some((re) => re.test(target.n))) return true;
    if (Array.isArray(leader.lt)) return leader.lt.some(([f, n]) => f === target.f && n === target.n);
    const ts = leadTargets(leader); const n = norm(target.n);
    return ts.some((t) => n === t || n.startsWith(t) || t.startsWith(n));
  }
  const allowsSecondLeader = (leader) => (leader.ld || []).some((l) => /even if/i.test(l));
  /* enhancements (characters) and upgrades (any eligible unit) from the chosen detachments */
  function wordSet(u) {
    const kws = u.kw.map((k) => String(k).toLowerCase().replace(/^faction:\s*/, ''));
    return {kws, words: new Set(kws.flatMap((k) => k.split(/\s+/)).concat(kws, String(u.n).toLowerCase().split(/\s+/)))};
  }
  function reqOk(x, u) {
    if (!x.req) return true;
    const {words} = wordSet(u);
    const req = Array.isArray(x.req) ? x.req.join(' ') : x.req;
    return req.split(/\s+\/\s+/).some((alt) => alt.split(/\s+/).filter(Boolean).every((w) => w.split('/').some((a) => words.has(a))));
  }
  function exOk(x, u) {
    if (!x.ex) return true;
    const {kws, words} = wordSet(u);
    return !x.ex.some((p) => kws.includes(p) || p.split(/\s+/).every((w) => words.has(w)));
  }
  /* a written restriction no unit in the faction meets (e.g. a Chaos mark) is ignored rather than hiding the enhancement */
  const reqUsable = (DATA, fac, x) => { const k = fac + '|' + x.n; const c = (DATA._rq ||= {}); if (!(k in c)) c[k] = (index(DATA).byFac[fac] || []).some((u) => (x.up || isChar(u) || /war dog|unit/.test(x.req)) && reqOk(x, u)); return c[k]; };
  function eligible(DATA, fac, x, u) {
    if (u.epic && !(x.req && reqOk(x, u) && !/^(adeptus|heretic|chaos|imperium)\b/.test(x.req))) return false;
    if (!exOk(x, u)) return false;
    if (x.req && reqUsable(DATA, fac, x)) return reqOk(x, u) && (x.up || isChar(u) || !!x.req);
    return x.up ? true : isChar(u);
  }
  function enhFor(DATA, list, u) {
    if (!u) return [];
    const out = [];
    for (const d of detsFor(DATA, list).filter((d) => list.dets.includes(d.n))) {
      if (Array.isArray(d.en)) { for (const x of d.en) if (eligible(DATA, list.fac, x, u)) out.push({n: x.n, pts: x.pts, det: d.n, up: !!x.up, pa: !!x.pa, d: x.d}); continue; }
      if (!isChar(u) || u.epic) continue;
      for (const e of d.e || []) {
        if (e.only && !e.only.every((w) => u.kw.some((k) => norm(k).includes(norm(w))))) continue;
        out.push({n: e.n, pts: +e.pts || 0, det: d.n});
      }
    }
    return out;
  }
  /* models per line for a squad size: minimums first, then fill the biggest lines, within group caps */
  /* models per line. lc (optional, per entry) fixes the count of a line the player set with +/-; other lines share the rest */
  function sizeLines(u, models, lc) {
    const L = u.L || []; const c = L.map((l) => +l.mn || 0);
    const cap = {}; L.forEach((l) => { cap[l.a] = Math.max(cap[l.a] || 0, +l.cap || +l.mx || 0); });
    const fixed = L.map((l, i) => lc && lc[i] != null);
    let room0 = models;
    L.forEach((l, i) => { if (!fixed[i]) return; c[i] = Math.min(Math.max(+lc[i] || 0, +l.mn || 0), +l.mx || 0, room0); room0 -= c[i]; });
    const gsum = (a) => L.reduce((z, l, i) => z + (l.a === a ? c[i] : 0), 0);
    let left = models - c.reduce((a, b) => a + b, 0);
    const order = L.map((l, i) => i).filter((i) => !fixed[i]).sort((i, j) => (L[j].mx - L[j].mn) - (L[i].mx - L[i].mn) || i - j);
    for (const pass of [0, 1]) for (const i of order) { if (left <= 0) break; const room = Math.min((pass ? cap[L[i].a] : L[i].mx) - c[i], cap[L[i].a] - gsum(L[i].a)); const add = Math.max(0, Math.min(room, left)); c[i] += add; left -= add; }
    return c;
  }
  /* +1 / -1 models on a loadout line: accepted only when the unit keeps its model count */
  function stepLine(DATA, list, e, li, delta) {
    const u = ds(DATA, list.fac, e.n); if (!u) return e;
    const models = entryModels(DATA, list, e); const cur = sizeLines(u, models, e.lc);
    const want = cur[li] + delta; if (want < 0) return e;
    const lc = Object.assign({}, e.lc || {}); lc[li] = want;
    const next = sizeLines(u, models, lc);
    if (next[li] !== want || next.reduce((a, b) => a + b, 0) !== models) return e;
    e.lc = lc; return e;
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
  /* chosen wargear with the number of models each choice covers */
  /* how many of a line's models take each option of a group; the last slot is "None".
     e.oc[line|group] holds explicit counts set with +/- (and by import); without it the single pick takes every model */
  function optCounts(u, e, li, gi, n, size) {
    const g = u.L[li].g[gi]; const k = li + '|' + gi; const nO = g.o.length; const none = nO;
    const capOf = (oi) => { const o = g.o[oi]; let c = n; if (o.cap) c = Math.min(c, o.cap); if (o.per) c = Math.min(c, Math.floor(size / o.per) * (o.pm || 1)); return c; };
    const base = g.o.findIndex((o) => o.d);
    const home = base >= 0 ? base : none;
    const out = new Array(nO + 1).fill(0);
    const oc = e && e.oc && e.oc[k];
    if (oc && oc.length === nO + 1) {
      let left = n;
      for (let i = 0; i < nO; i++) { if (i === home) continue; const c = Math.max(0, Math.min(+oc[i] || 0, capOf(i), left)); out[i] = c; left -= c; }
      if (home !== none) { const c = Math.max(0, Math.min(+oc[none] || 0, left)); out[none] = c; left -= c; }
      out[home] = left;
      return out;
    }
    const ch = optChoice(u, e, li, gi);
    if (ch >= 0 && ch < nO) { out[ch] = Math.min(n, capOf(ch)); }
    else if (ch === -1 || ch === nO) out[none] = 0;
    const got = out.reduce((a, b) => a + b, 0);
    out[home] += n - got;
    return out;
  }
  /* manual points the dataset doesn't carry, per model, on a loadout line (keyed by the line's name) */
  const MANUAL_LINE_PTS = {'Thunderwolf Cavalry w/ Boltgun and Storm Shield': 5};
  /* +1 / -1 on one option of a group: the change moves a model to or from the option's home row */
  /* returns the new per-option counts for the group, or null when the step isn't allowed */
  function stepOptU(u, e, li, gi, oi, delta, n, size) {
    const g = u.L[li].g[gi]; const nO = g.o.length; const cur = optCounts(u, e, li, gi, n, size);
    const base = g.o.findIndex((o) => o.d); const home = base >= 0 ? base : nO;
    const next = cur.slice();
    if (delta > 0) {
      const o = oi < nO ? g.o[oi] : null;
      if (o && o.cap && next[oi] + 1 > o.cap) return null;
      if (o && o.per && next[oi] + 1 > Math.floor(size / o.per) * (o.pm || 1)) return null;
      // a model moves from the home row when there is one, otherwise from any other row that has models
      const src = oi !== home && next[home] > 0 ? home : next.findIndex((x, i) => i !== oi && x > 0);
      if (src < 0) return null;
      next[src]--; next[oi]++;
    } else {
      if (oi === home || next[oi] <= 0) return null;
      next[oi]--; next[home]++;
    }
    return next;
  }
  function stepOpt(DATA, list, e, li, gi, oi, delta) {
    const u = ds(DATA, list.fac, e.n); if (!u) return e;
    const counts = sizeLines(u, entryModels(DATA, list, e), e.lc); const size = counts.reduce((a, b) => a + b, 0);
    const next = stepOptU(u, e, li, gi, oi, delta, counts[li], size);
    if (next) { e.oc = e.oc || {}; e.oc[li + '|' + gi] = next; }
    return e;
  }
  function gearLines(DATA, list, e) {
    const u = ds(DATA, list.fac, e.n); if (!u) return [];
    const counts = sizeLines(u, entryModels(DATA, list, e), e.lc); const size = counts.reduce((a, b) => a + b, 0); const out = [];
    u.L.forEach((l, li) => {
      if (!counts[li]) return;
      // a loadout line the player sized with +/- (min 0, no option groups) is its own wargear
      if (l.mn === 0 && !l.g.length) { out.push({n: counts[li], o: {n: l.n, p: MANUAL_LINE_PTS[l.n] || 0}, d: false}); return; }
      l.g.forEach((g, gi) => {
        const cs = optCounts(u, e, li, gi, counts[li], size);
        g.o.forEach((o, oi) => { const n = cs[oi]; if (n > 0) out.push({n, o, d: !!o.d}); });
      });
    });
    return out;
  }
  /* chosen wargear as text, e.g. ["3x Castellan Axe", "1x Vexilla"] */
  /* chosen wargear with the number of models each choice covers */
  /* chosen wargear as text, e.g. ["3x Castellan Axe", "1x Vexilla"] */
  function wargear(DATA, list, e) { return gearLines(DATA, list, e).map((x) => `${x.n}x ${x.o.n}`); }
  /* points for wargear changes: each option's points for each model that takes it; a default loadout is already in the base points */
  function gearPts(DATA, list, e) { return gearLines(DATA, list, e).reduce((z, x) => z + (x.d || !x.o.p ? 0 : x.o.p * x.n), 0); }
  function entryPts(DATA, list, e) {
    const u = ds(DATA, list.fac, e.n); if (!u) return 0;
    let p = priceFor(u, entryModels(DATA, list, e), copyIndex(list, e));
    p += gearPts(DATA, list, e);
    if (e.enh) { const x = enhFor(DATA, list, u).find((x) => x.n === e.enh); if (x) p += x.pts; }
    return p;
  }
  function entryModels(DATA, list, e) {
    const u = ds(DATA, list.fac, e.n); if (!u) return 1;
    const tier = (u.p || [])[e.size || 0]; if (tier) return +tier[0];
    const g = {}; (u.L || []).forEach((l) => { g[l.a] = (g[l.a] || 0) + l.mn; }); return Math.max(1, Object.values(g).reduce((a, b) => a + b, 0));
  }
  /* force dispositions the chosen detachments allow */
  function dispOptions(DATA, list) {
    const out = []; for (const d of detsFor(DATA, list).filter((d) => list.dets.includes(d.n))) for (const x of [d.fd, d.fa]) if (x && !out.includes(x)) out.push(x);
    return out;
  }
  function dispOf(DATA, list) { const o = dispOptions(DATA, list); return o.includes(list.disp) ? list.disp : (o[0] || ''); }
  const total = (DATA, list) => list.units.reduce((z, e) => z + entryPts(DATA, list, e), 0);
  const dpUsed = (DATA, list) => detsFor(DATA, list).filter((d) => list.dets.includes(d.n)).reduce((z, d) => z + (+d.dp || 0), 0);

  /* problems worth flagging; "check" items depend on the event pack */
  /* 11th-edition battle-size limits (Warhammer Community): Detachment Points, enhancements, unit limit */
  const SIZE_LIMITS = {Incursion: {dp: 2, enh: 2, unit: 2}, 'Strike Force': {dp: 3, enh: 4, unit: 3}};
  function check(DATA, list) {
    const out = []; const pts = total(DATA, list);
    if (!list.fac) return out;
    if (pts > list.limit) out.push({lvl: 'bad', t: `${pts - list.limit} points over the ${list.limit}-point limit.`});
    const size = list.limit <= 1000 ? 'Incursion' : list.limit <= 2000 ? 'Strike Force' : null;
    const lim = size ? SIZE_LIMITS[size] : null;
    if (!lim) out.push({lvl: 'warn', t: `Limits for ${list.limit}-point games aren’t in the app yet. Check the battle size rules.`});
    const dp = dpUsed(DATA, list);
    if (!list.dets.length) out.push({lvl: 'warn', t: 'No detachment picked.'});
    if (lim && dp > lim.dp) out.push({lvl: 'bad', t: `Detachments use ${dp} DP; the ${size} limit is ${lim.dp}.`});
    const uq = {}; for (const d of detsFor(DATA, list).filter((d) => list.dets.includes(d.n))) if (d.u) (uq[d.u] ||= []).push(d.n);
    for (const [k, ns] of Object.entries(uq)) if (ns.length > 1) out.push({lvl: 'bad', t: `Only one ${k} detachment is allowed: ${ns.join(', ')}.`});
    if (list.dets.length && !dispOf(DATA, list)) out.push({lvl: 'warn', t: 'No force disposition set.'});
    const counts = {};
    for (const e of list.units) counts[e.n] = (counts[e.n] || 0) + 1;
    for (const [n, c] of Object.entries(counts)) {
      const u = ds(DATA, list.fac, n); if (!u) { out.push({lvl: 'bad', t: `${n} isn’t in the current datasheets.`}); continue; }
      if (u.epic && c > 1) out.push({lvl: 'bad', t: `${n} is an Epic Hero and can only be taken once.`});
      const cap = lim ? (kwHas(u, 'Battleline') ? lim.unit * 2 : lim.unit) : null;
      if (lim && !u.epic && c > cap) out.push({lvl: 'bad', t: `${c}× ${n}: the ${size} limit is ${cap} of one datasheet${kwHas(u, 'Battleline') ? ' (Battleline doubles it)' : ''}.`});
    }
    const enh = {};
    for (const e of list.units) if (e.enh) {
      enh[e.enh] = (enh[e.enh] || 0) + 1;
      const u = ds(DATA, list.fac, e.n);
      if (u && !enhFor(DATA, list, u).some((x) => x.n === e.enh)) out.push({lvl: 'bad', t: `${e.enh} isn’t available to ${e.n} with these detachments.`});
    }
    for (const [n, c] of Object.entries(enh)) if (c > 1) {
      const any = list.units.find((e) => e.enh === n); const u = any && ds(DATA, list.fac, any.n); const x = u && enhFor(DATA, list, u).find((y) => y.n === n);
      if (!x || !x.up || x.pa) out.push({lvl: 'bad', t: `${n} is taken ${c} times; it can only be taken once per army.`});
    }
    if (lim) {
      // an Upgrade counts as one choice however many units carry it; its second and third copies don't count
      let count = 0; const seenUp = new Set();
      for (const e of list.units) if (e.enh) {
        const u = ds(DATA, list.fac, e.n); const x = u && enhFor(DATA, list, u).find((y) => y.n === e.enh);
        if (x && x.up) { if (seenUp.has(e.enh)) continue; seenUp.add(e.enh); }
        count++;
      }
      if (count > lim.enh) out.push({lvl: 'bad', t: `${count} enhancements and upgrades: the ${size} limit is ${lim.enh}.`});
    }
    const wl = list.units.filter((e) => e.warlord).length;
    if (list.units.length && !wl) out.push({lvl: 'warn', t: 'No Warlord chosen.'});
    if (wl > 1) out.push({lvl: 'bad', t: 'More than one Warlord.'});
    const led = {}, sup = {};
    for (const e of list.units) if (e.lead) {
      const L = ds(DATA, list.fac, e.n); const tgt = list.units.find((x) => x.id === e.lead); const T = tgt && ds(DATA, list.fac, tgt.n);
      if (!tgt) continue;
      const isSup = !!e.sup;
      if (L && T && !canLead(L, T, e.enh)) out.push({lvl: 'warn', t: `${e.n} doesn’t list ${tgt.n} as a unit it can ${isSup ? 'support' : 'lead'}.`});
      ((isSup ? sup : led)[e.lead] ||= []).push(L);
    }
    for (const [id, ls] of Object.entries(sup)) if (ls.length > 1) {
      const tgt = list.units.find((x) => x.id === id); out.push({lvl: 'bad', t: `${tgt ? tgt.n : 'A unit'} has ${ls.length} Support characters; one is the limit.`});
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
    const fdisp = dispOf(DATA, list); if (fdisp) L.push(`Force Disposition: ${fdisp}`);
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
        if (e.enh) { const u0 = ds(DATA, list.fac, e.n); const x = u0 && enhFor(DATA, list, u0).find((y) => y.n === e.enh); L.push(`  • ${x && x.up ? 'Upgrade' : 'Enhancement'}: ${e.enh}${x ? ` (+${x.pts} pts)` : ''}`); }
        for (const w of wargear(DATA, list, e)) L.push(`  • ${w}`);
        if (e.lead) { const t = list.units.find((x) => x.id === e.lead); if (t) L.push(`  • ${e.sup ? 'Supporting' : 'Leading'}: ${t.n}`); }
        L.push('');
      }
    }
    return L.join('\n').trim() + '\n';
  }

  /* ---- sharing: a list packed into a link (deflate + base64url) ---- */
  const b64u = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const unb64u = (s) => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  async function pipe(bytes, stream) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer()); }
  async function pack(list) {
    const o = {v: 1, n: list.name || '', f: list.fac, c: list.chapter || '', l: list.limit, d: list.dets, p: list.disp || '', u: list.units.map((e) => {
      const a = [e.n, e.size || 0]; const x = {};
      if (e.opts && Object.keys(e.opts).length) x.o = e.opts; if (e.warlord) x.w = 1; if (e.enh) x.e = e.enh;
      if (e.lead) { const k = list.units.findIndex((y) => y.id === e.lead); if (k >= 0) x.l = k; }
      if (e.sup) x.s = 1;
      if (e.lc && Object.keys(e.lc).length) x.m = e.lc;
      if (e.oc && Object.keys(e.oc).length) x.n = e.oc;
      if (Object.keys(x).length) a.push(x); return a; })};
    const raw = new TextEncoder().encode(JSON.stringify(o));
    if (typeof CompressionStream === 'function') { try { return '1' + b64u(await pipe(raw, new CompressionStream('deflate-raw'))); } catch (e) {} }
    return '0' + b64u(raw);
  }
  async function unpack(s) {
    let bytes = unb64u(s.slice(1));
    if (s[0] === '1') { if (typeof DecompressionStream !== 'function') throw new Error('This browser can’t open compressed lists.'); bytes = await pipe(bytes, new DecompressionStream('deflate-raw')); }
    const o = JSON.parse(new TextDecoder().decode(bytes));
    if (!o || o.v !== 1 || !Array.isArray(o.u)) throw new Error('That link doesn’t contain a Dataslate list.');
    const l = blank(o.f); l.name = o.n || ''; l.chapter = o.c || ''; l.limit = +o.l || 2000; l.dets = Array.isArray(o.d) ? o.d : []; l.disp = o.p || '';
    l.units = o.u.map((a) => { const x = a[2] || {}; return {id: uid(), n: a[0], size: +a[1] || 0, opts: x.o || {}, warlord: !!x.w, enh: x.e || '', lead: '', sup: !!x.s, oc: x.n || {}, lc: x.m || null, _l: x.l}; });
    l.units.forEach((e) => { if (e._l != null && l.units[e._l]) e.lead = l.units[e._l].id; delete e._l; });
    return l;
  }
  function shareLink(packed) { return new URL('builder.html', location.href).href.split('#')[0] + '#share=' + packed; }
  /* stat changes a rule makes to the unit it's on (wargear or enhancement), read from its rules text.
     Only sentences about the bearer or this unit count; enemy-facing rules are ignored. */
  const STAT_WORDS = {'objective control': 'OC', oc: 'OC', leadership: 'LD', ld: 'LD', toughness: 'T', t: 'T', wounds: 'W', w: 'W', move: 'M', m: 'M', save: 'SV', sv: 'SV'};
  const LOWER_BETTER = {LD: 1, SV: 1, INV: 1};
  const numOf = (v) => { const m = String(v ?? '').match(/-?\d+(\.\d+)?/); return m ? +m[0] : null; };
  function statMods(text) {
    const out = [];
    for (let s of String(text || '').split(/[\n.]+/)) {
      s = s.replace(/^\s*[-•]\s*/, '').trim();
      if (!s || !/bearer|this unit|this model|these models/i.test(s) || /enemy|opponent|until the end|once per|at the start|at the end|heal|regain|leading a unit/i.test(s)) continue;
      const cond = /against ranged/i.test(s);
      for (const m of s.matchAll(/\+(\d+)\s*(objective control|oc|leadership|ld|toughness|wounds|move|save|w|t|m|sv)\b|\badd (\d+) to (?:the )?(objective control|leadership|toughness|wounds|move|save)\b/gi)) {
        const w = (m[2] || m[4]).toLowerCase(); out.push({k: STAT_WORDS[w], d: +(m[1] || m[3])});
      }
      for (const m of s.matchAll(/\b(?:has|have)\s+(?:an?\s+)?(move|wounds|toughness|save|leadership|objective control)\s+characteristic\s+of\s+([\d+"]+)/gi)) {
        out.push({k: STAT_WORDS[m[1].toLowerCase()], set: numOf(m[2])});
      }
      for (const m of s.matchAll(/\b(\d)\+\s*(?:invulnerable save|insv)\b/gi)) out.push({k: 'INV', set: +m[1], cond});
    }
    return out.filter((m) => m.k && (m.set != null || m.d));
  }
  /* every stat change from the wargear and enhancement this unit entry has selected */
  function effectsFor(DATA, list, u, e) {
    const out = [];
    const counts = sizeLines(u, entryModels(DATA, list, e), e.lc);
    u.L.forEach((l, li) => { if (!counts[li]) return; l.g.forEach((g, gi) => { const ch = optChoice(u, e, li, gi); if (ch >= 0 && g.o[ch].a) out.push(...statMods(g.o[ch].a)); }); });
    const eh = e.enh ? enhFor(DATA, list, u).find((x) => x.n === e.enh) : null;
    if (eh && eh.d) out.push(...statMods(eh.d));
    return out;
  }
  /* base characteristics with the changes applied; `up` marks a stat that got better (green on the datasheet) */
  function applyStats(st, mods, inv) {
    const base = {M: numOf(st.M), T: numOf(st.T), SV: numOf(st.SV), W: numOf(st.W), LD: numOf(st.LD), OC: numOf(st.OC), INV: inv ?? null};
    const v = {...base};
    let star = false;
    const setSeen = {};
    for (const m of mods) {
      if (m.set != null) {
        const prev = setSeen[m.k];
        v[m.k] = setSeen[m.k] = prev == null ? m.set : (LOWER_BETTER[m.k] ? Math.min(prev, m.set) : Math.max(prev, m.set));
        if (m.k === 'INV' && m.cond) star = true;
      }
      else if (v[m.k] != null) v[m.k] += LOWER_BETTER[m.k] ? -m.d : m.d;
    }
    const orig = {M: st.M, T: st.T, SV: st.SV, W: st.W, LD: st.LD, OC: st.OC};
    const txt = {}, up = {};
    for (const k of Object.keys(base)) {
      const sfx = k === 'M' ? '"' : (k === 'SV' || k === 'LD' || k === 'INV') ? '+' : '';
      const changed = v[k] !== base[k];
      txt[k] = v[k] == null ? (orig[k] ?? '–') : (changed ? v[k] + sfx : (k === 'INV' ? (v[k] + '+') : (orig[k] ?? v[k] + sfx)));
      if (k === 'INV' && v[k] != null && !changed) txt[k] = v[k] + '+';
      up[k] = changed && (base[k] == null || (LOWER_BETTER[k] ? v[k] < base[k] : v[k] > base[k]));
    }
    txt.INV = v.INV == null ? '–' : v.INV + '+' + (star ? '*' : '');
    return {txt, up};
  }
  window.Lists = {optCounts, stepOptU, stepOpt, stepLine, sizeLines, dispOptions, dispOf, pack, unpack, shareLink, priceFor, tableFor, copyIndex, optChoice, wargear, gearLines, gearPts, all, get, put, remove, blank, uid, ds, chapters, unitsFor, detsFor, enhFor, canLead, entryPts, entryModels, total, dpUsed, check, toText, SIZE, isChar, kwHas, norm, statMods, effectsFor, applyStats};
})();
