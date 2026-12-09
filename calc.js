/* 40K calculator UI */
{
const E = window.Engine;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const pct = (x) => (x * 100 >= 99.95 ? '100%' : x > 0 && x * 100 < 0.05 ? '<0.1%' : (x * 100).toFixed(1) + '%');
const TRIALS = 20000;
let DATA = null, byFac = {}, last = null;

const S = {
  fac: 'Imperial Knights', unit: 'Knight Gallant', leader: '', phase: 'fight',
  lines: {}, opts: {}, oc: {}, off: {}, on: {},
  dets: [], army: {}, auras: [], ab: {}, strat: '', enh: '', situ: false,
  tfac: 'Adeptus Astartes', tunit: "Lion El'Jonson", t: null,
  sit: {half: true, charged: true, stat: true}
};

/* ---------- data access ---------- */
const unitsOf = (f) => byFac[f] || [];
const findUnit = (f, n) => unitsOf(f).find((u) => u.n === n);
/* every leader (any faction) whose Leader rule lists this unit */
const leadersFor = (f, unit) => DATA.units.filter((u) => u !== unit && (Array.isArray(u.lt) ? u.lt.some(([lf, ln]) => lf === unit.f && ln === unit.n) : u.f === f && (u.ld || []).some((l) => E.norm(l) === E.norm(unit.n))));
function parts() {
  const u = findUnit(S.fac, S.unit); if (!u) return [];
  const L = S.leader ? (leadersFor(S.fac, u).find((x) => x.n === S.leader) || null) : null;
  return L ? [[L, 'leader'], [u, 'unit']] : [[u, u.ch ? 'leader' : 'unit']];
}
function kwsOf(ps) { const s = new Set(); ps.forEach(([u]) => u.kw.forEach((k) => s.add(E.norm(k)))); return s; }

/* ---------- target ---------- */
function targetFromUnit(u) {
  const st = u.st || {}; const df = u.df || {};
  const N = (u.L || []).reduce((acc, l, i, arr) => acc, 0);
  const caps = {}; (u.L || []).forEach((l) => { caps[l.a] = l.cap; });
  const models = Object.values(caps).reduce((a, b) => a + (+b || 0), 0) || 1;
  const sv = parseInt(st.SV, 10) || 7;
  return {N: models, T: parseInt(st.T, 10) || 4, Sv: sv, Inv: df.inv || 7, W: parseInt(st.W, 10) || 1, Fnp: df.fnp || 7,
    FnpM: df.fnpm || 7, shield: !!df.sh, psy: !!df.psy, minusD: !!df.md, halfD: !!df.hd, minusHit: false, cover: false, apw: !!df.apw,
    kw: u.kw.slice()};
}
function tgt() { const t = Object.assign({}, S.t); t.tkws = E.kwSet(t.kw); return t; }

/* ---------- loadout ---------- */
function lineCount(u, li) { const k = u.n + '|' + li; return S.lines[k] ?? u.L[li].mx; }
function optChoice(u, li, gi) { const k = u.n + '|' + li + '|' + gi; const g = u.L[li].g[gi]; if (k in S.opts) return S.opts[k]; const d = g.o.findIndex((o) => o.d); return d >= 0 ? d : (g.mn > 0 ? 0 : -1); }
function unitModels(u) { const tot = {}; u.L.forEach((l, i) => { tot[l.a] = (tot[l.a] || 0) + lineCount(u, i); }); return Object.values(tot).reduce((a, b) => a + b, 0); }

/* per-option counts for one unit, in the shape Lists.optCounts reads */
function unitEnt(u) {
  const e = {opts: {}, oc: {}};
  u.L.forEach((l, li) => l.g.forEach((g, gi) => { const k = u.n + '|' + li + '|' + gi, kk = li + '|' + gi; if (k in S.opts) e.opts[kk] = S.opts[k]; if (S.oc && S.oc[k]) e.oc[kk] = S.oc[k]; }));
  return e;
}
/* weapons each model of a line carries: each group's option counts split the line's models */
function lineSlots(u, li) {
  const l = u.L[li]; const n = lineCount(u, li); const size = unitModels(u); const ent = unitEnt(u);
  let slots = [{c: n, w: l.d.slice()}];
  l.g.forEach((g, gi) => {
    const take = window.Lists.optCounts(u, ent, li, gi, n, size);
    const home = g.o.findIndex((o) => o.d); const hw = home >= 0 ? g.o[home].w : [];
    const next = [];
    for (const s of slots) {
      let left = s.c;
      for (let oi = 0; oi <= g.o.length && left > 0; oi++) {
        const t = Math.min(left, take[oi]);
        if (t > 0) { take[oi] -= t; left -= t; next.push({c: t, w: s.w.concat(oi < g.o.length ? g.o[oi].w : [])}); }
      }
      if (left > 0) next.push({c: left, w: s.w.concat(hw)});
    }
    slots = next;
  });
  return slots;
}
/* choose which weapons fire / strike for each slot */
function phaseLines(buffs) {
  const ps = parts(); const t = tgt(); const out = [];
  const tk = t.tkws;
  for (const [u, role] of ps) {
    const mono = u.kw.some((k) => /^(monster|vehicle)$/i.test(k));
    u.L.forEach((l, li) => {
      for (const s of lineSlots(u, li)) {
        if (!s.c) continue;
        const sig = u.n + '|' + li + '|' + s.w.slice().sort((a, b) => a - b).join('.');
        const ws = s.w.map((i) => ({i, rec: u.w[i]})).filter((x) => x.rec);
        const prof = (x) => { const p = E.baseProfile(x.rec, tk); applyBuffs(p, buffs, role, t); return p; };
        const score = (x) => E.ev(prof(x), t, S.sit);
        const best = (g) => g.reduce((a, b) => (score(b) > score(a) ? b : a));
        // every profile is listed; profiles in one group are alternatives (a model uses one of them)
        const groups = [];
        if (S.phase === 'fight') {
          const melee = ws.filter((x) => x.rec.m === 1);
          const main = melee.filter((x) => !/extra/i.test(x.rec.kw)), extra = melee.filter((x) => /extra/i.test(x.rec.kw));
          if (main.length) groups.push({gk: 'M|' + sig, xs: main, def: [best(main)]});
          for (const x of extra) groups.push({gk: 'X|' + sig + '|' + x.i, xs: [x], def: [x]});
        } else {
          const ranged = ws.filter((x) => x.rec.m === 0);
          const byName = {}; for (const x of ranged) (byName[x.rec.n.split(/ [-–] /)[0]] ||= []).push(x);
          const gs = Object.entries(byName).map(([b, xs]) => ({gk: 'R|' + sig + '|' + b, xs, top: best(xs)}));
          let on = gs;
          if (!mono) {
            const isP = (g) => /pistol/i.test(g.top.rec.kw) || /pistol/i.test(g.top.rec.n);
            const pis = gs.filter(isP), non = gs.filter((g) => !isP(g));
            const sum = (a) => a.reduce((z, g) => z + score(g.top), 0);
            on = non.length && sum(non) >= sum(pis) ? non : pis;
          }
          for (const g of gs) groups.push({gk: g.gk, xs: g.xs, def: on.includes(g) ? [g.top] : []});
        }
        for (const g of groups) {
          const pick = S.on[g.gk];
          for (const x of g.xs) {
            const active = pick === undefined ? g.def.includes(x) : pick === String(x.i);
            out.push({key: g.gk + '#' + x.i, gk: g.gk, wi: x.i, alts: g.xs.length, unit: u.n, role, name: x.rec.n, rec: x.rec, count: s.c, p: prof(x), off: !active});
          }
        }
      }
    });
  }
  const merged = {}; for (const o of out) { if (merged[o.key]) merged[o.key].count += o.count; else merged[o.key] = o; }
  return Object.values(merged);
}

/* ---------- buffs ---------- */
function ctx() {
  const ps = parts(); const kws = kwsOf(ps);
  return {kws, names: ps.map(([u]) => u.n), tkws: tgt().tkws, target: S.tunit, leaderKws: E.kwSet(ps[0] ? ps[0][0].kw : [])};
}
function available() {
  const F = DATA.fac[S.fac] || {army: [], dets: []}; const c = ctx(); const ok = (b) => E.buffOk(b, c);
  const dets = F.dets.filter((d) => E.chapterOk([d], c.kws));
  const ab = []; for (const [u, role] of parts()) for (const b of u.ab || []) if (b.ld === (role === 'leader' ? 1 : 0) && ok(b)) ab.push(Object.assign({role}, b));
  const army = F.army.filter((b) => b.c === 'army-rule' && ok(b));
  const auras = F.army.filter((b) => b.c === 'character-aura' && ok(b));
  const chosen = dets.filter((d) => S.dets.includes(d.n));
  const rules = chosen.flatMap((d) => d.r.filter(ok));
  const strats = chosen.flatMap((d) => d.s.filter(ok).map((s) => Object.assign({det: d.n}, s)));
  strats.push({i: 'core:cmd', n: 'Command Re-roll', c: 'strat', e: {woundRerollOne: true}, s: 'all', cp: 1, det: 'Core'});
  const canEnh = parts().some(([u]) => u.ch && !u.epic);
  const enh = canEnh ? chosen.flatMap((d) => d.e.filter(ok).map((s) => Object.assign({det: d.n}, s))) : [];
  return {dets, ab, army, auras, rules, strats, enh, canEnh};
}
const scopeOk = (b, p) => !b.s || b.s === 'all' || (b.s === 'melee') === p.melee;
function applyBuffs(p, buffs, role, t) {
  for (const b of buffs) {
    if (!scopeOk(b, p)) continue;
    if (b.so && role !== 'leader') continue;
    if (b.role && b.so && b.role !== role) continue;
    if (b.wn && !b.wn.some((n) => p.name.toLowerCase().includes(n.toLowerCase()))) continue;
    E.applyEffect(p, b.e || {}, t.tkws, t.T);
  }
}
function groupKey(b) { if (b.i.startsWith('bok-')) return 'bok'; if (b.g) return b.g; if (b.n.includes(':')) return 'army:' + b.n.split(':')[0]; return b.i; }
function activeBuffs(av) {
  av = av || available(); const out = [];
  for (const b of av.ab) if (S.ab[b.i] !== false && (S.situ || !b.cd || S.ab[b.i] === true)) out.push(b);
  for (const b of av.army) if (S.army[b.i]) out.push(b);
  for (const b of av.auras) if (S.auras.includes(b.i)) out.push(b);
  const rg = {}; for (const b of av.rules) { const g = groupKey(b); if (S.army['r:' + b.i] === false) continue; if (b.cd && !S.situ && S.army['r:' + b.i] !== true) continue; if (b.g && rg[g]) continue; rg[g] = 1; out.push(b); }
  const st = av.strats.find((s) => s.i === S.strat); if (st) out.push(st);
  const en = av.enh.find((s) => s.i === S.enh); if (en) out.push(en);
  return out;
}

/* ---------- best-buff search (analytic EV) ---------- */
function totalEV(buffs) { const t = tgt(); return phaseLines(buffs).filter((l) => !l.off).reduce((z, l) => z + E.ev(l.p, t, S.sit) * l.count, 0); }
function pickBest() {
  const save = JSON.stringify({dets: S.dets, army: S.army, auras: S.auras, strat: S.strat, enh: S.enh});
  const c = ctx(); const F = DATA.fac[S.fac];
  const allow = (b) => S.situ || !b.cd;
  S.dets = []; S.army = {}; S.auras = []; S.strat = ''; S.enh = '';
  let av = available();
  // army options greedily, one per group (Blessings: two)
  let base = totalEV(activeBuffs(av)); const used = {};
  for (let pass = 0; pass < 4; pass++) {
    let best = null;
    for (const b of av.army.filter(allow)) {
      if (S.army[b.i]) continue; const g = groupKey(b);
      if ((used[g] || 0) >= (g === 'bok' ? 2 : 1)) continue;
      S.army[b.i] = true; const v = totalEV(activeBuffs(av)); delete S.army[b.i];
      if (v > base + 1e-6 && (!best || v > best[0])) best = [v, b];
    }
    if (!best) break; S.army[best[1].i] = true; used[groupKey(best[1])] = (used[groupKey(best[1])] || 0) + 1; base = best[0];
  }
  // one aura
  let bestA = null;
  for (const b of av.auras.filter(allow)) { S.auras = [b.i]; const v = totalEV(activeBuffs(av)); if (v > base + 1e-6 && (!bestA || v > bestA[0])) bestA = [v, b]; }
  S.auras = bestA ? [bestA[1].i] : []; if (bestA) base = bestA[0];
  // detachments: score solo, then combos of the top 7 within 3 DP
  const solo = [];
  for (const d of av.dets) {
    S.dets = [d.n]; const a2 = available(); let v = totalEV(activeBuffs(a2));
    for (const s of a2.strats.filter(allow)) { S.strat = s.i; v = Math.max(v, totalEV(activeBuffs(a2))); } S.strat = '';
    solo.push([v, d]);
  }
  solo.sort((a, b) => b[0] - a[0]);
  const pool = solo.slice(0, 7).map((x) => x[1]);
  let best = [base, [], '', ''];
  const combos = [];
  for (let i = 0; i < pool.length; i++) { combos.push([pool[i]]); for (let j = i + 1; j < pool.length; j++) { combos.push([pool[i], pool[j]]); for (let k = j + 1; k < pool.length; k++) combos.push([pool[i], pool[j], pool[k]]); } }
  for (const cb of combos) {
    if (cb.reduce((z, d) => z + d.dp, 0) > 3 || !E.chapterOk(cb, c.kws)) continue;
    S.dets = cb.map((d) => d.n); S.strat = ''; S.enh = ''; const a2 = available();
    let localBest = [totalEV(activeBuffs(a2)), '', ''];
    for (const s of [{i: ''}, ...a2.strats.filter(allow)]) {
      S.strat = s.i; S.enh = '';
      let v = totalEV(activeBuffs(a2)); let e1 = '';
      for (const e of a2.enh.filter(allow)) { S.enh = e.i; const v2 = totalEV(activeBuffs(a2)); if (v2 > v) { v = v2; e1 = e.i; } }
      S.enh = '';
      if (v > localBest[0]) localBest = [v, s.i, e1];
    }
    if (localBest[0] > best[0] + 1e-6) best = [localBest[0], S.dets.slice(), localBest[1], localBest[2]];
  }
  S.dets = best[1]; S.strat = best[2]; S.enh = best[3];
  // either/or detachment rule options: keep the best one in each group
  const a3 = available(); const groups = {};
  for (const b of a3.rules) if (b.g) (groups[b.g] ||= []).push(b);
  for (const opts of Object.values(groups)) {
    if (opts.length < 2) continue;
    let bestO = null;
    for (const o of opts) { for (const x of opts) S.army['r:' + x.i] = x === o; const v = totalEV(activeBuffs(a3)); if (!bestO || v > bestO[0]) bestO = [v, o]; }
    for (const x of opts) S.army['r:' + x.i] = x === bestO[1];
  }
  renderBuffs(); run();
}

/* ---------- rendering ---------- */
const opt = (v, label, sel) => `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(label)}</option>`;
function renderAttacker() {
  const facs = Object.keys(byFac).sort();
  $('aFac').innerHTML = facs.map((f) => opt(f, f, f === S.fac)).join('');
  const us = unitsOf(S.fac).slice().sort((a, b) => a.n.localeCompare(b.n));
  if (!findUnit(S.fac, S.unit)) S.unit = us[0]?.n || '';
  $('aUnit').innerHTML = us.map((u) => opt(u.n, u.n, u.n === S.unit)).join('');
  const u = findUnit(S.fac, S.unit);
  const ls = u ? leadersFor(S.fac, u) : [];
  if (!ls.some((l) => l.n === S.leader)) S.leader = '';
  $('aLead').innerHTML = opt('', ls.length ? 'No leader' : 'No leader can join this unit', !S.leader) + ls.map((l) => opt(l.n, l.f !== S.fac ? `${l.n} (${l.f})` : l.n, l.n === S.leader)).join('');
  $('aLead').disabled = !ls.length;
  document.querySelectorAll('[data-phase]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.phase === S.phase)));
  renderLoadout();
}
function renderLoadout() {
  const html = [];
  for (const [u, role] of parts()) {
    html.push(`<div class="lhead">${esc(u.n)}${role === 'leader' && S.leader ? ' <span class="tag">leader</span>' : ''}${ptsOf(u) ? ` <span class="mut">${ptsOf(u)} pts</span>` : ''}</div>`);
    if (u.p && u.p.length > 1) {
      const cur = unitModels(u);
      html.push(`<div class="sizes" role="group" aria-label="${esc(u.n)} unit size">${u.p.map(([m, p]) => `<button type="button" class="size${+m === cur ? ' on' : ''}" aria-pressed="${+m === cur}" data-size="${esc(u.n)}|${m}"><b>${m}</b> model${m > 1 ? 's' : ''}<span>${p} pts</span></button>`).join('')}</div>`);
    }
    u.L.forEach((l, li) => {
      const n = lineCount(u, li);
      const groups = l.g.map((g, gi) => {
        const cs = window.Lists.optCounts(u, unitEnt(u), li, gi, n, unitModels(u));
        const rows = g.o.map((o, oi) => cRow(`${o.n}${o.cap ? ` (max ${o.cap})` : o.per ? ` (${o.pm || 1} per ${o.per})` : ''}`, cs[oi], `${u.n}|${li}|${gi}|${oi}`)).join('');
        const none = g.mn > 0 ? '' : cRow('None', cs[g.o.length], `${u.n}|${li}|${gi}|${g.o.length}`);
        return `<div class="grp-opts"><div class="mut">${esc(g.n)}</div>${rows}${none}</div>`;
      }).join('');
      html.push(`<div class="mline"><label class="f cnt"><span>${esc(l.n)}</span><input type="number" min="${l.mn}" max="${l.mx}" value="${n}" data-u="${esc(u.n)}" data-li="${li}" data-cnt></label>${groups}</div>`);
    });
  }
  $('loadout').innerHTML = html.join('');
}
function cRow(label, c, key) {
  return `<div class="opt-row"><span class="ol">${label}</span><span class="stp"><button type="button" class="btn ghost sm" data-cstep="${esc(key)}" data-d="-1" aria-label="Remove one">−</button><b class="sn">${c}</b><button type="button" class="btn ghost sm" data-cstep="${esc(key)}" data-d="1" aria-label="Add one">+</button></span></div>`;
}
function ptsOf(u) { if (!u.p || !u.p.length) return ''; return window.Lists.priceFor(u, unitModels(u), 1); }
function setSize(u, models) { const cs = window.Lists.sizeLines(u, models); cs.forEach((n, li) => { S.lines[u.n + '|' + li] = n; }); }
function renderBuffs() {
  const av = available();
  const dp = av.dets.filter((d) => S.dets.includes(d.n)).reduce((z, d) => z + d.dp, 0);
  $('dpUsed').textContent = `${dp} of 3 detachment points`;
  $('dets').innerHTML = av.dets.map((d) => {
    const on = S.dets.includes(d.n); const clash = !on && d.u && av.dets.some((x) => x.u === d.u && S.dets.includes(x.n)); const dis = !on && (dp + d.dp > 3 || clash);
    const has = d.r.length + d.s.length + d.e.length;
    return `<label class="chip${dis ? ' dim' : ''}"><input type="checkbox" data-det="${esc(d.n)}"${on ? ' checked' : ''}${dis ? ' disabled' : ''}>${esc(d.n)} <span class="mut">${d.dp} DP${d.u ? ' · ' + esc(d.u) : ''}${clash ? ' (taken)' : ''}${has ? '' : ' · no attack buffs'}</span></label>`;
  }).join('') || '<p class="note">No detachments found for this faction.</p>';
  const chip = (b, on, attr) => `<label class="chip${b.cd ? ' sit' : ''}" title="${esc(describe(b))}"><input type="checkbox" ${attr}${on ? ' checked' : ''}>${esc(b.n)}${b.cd ? ' <span class="mut">situational</span>' : ''}</label>`;
  $('rulesBox').innerHTML = av.rules.map((b) => chip(b, S.army['r:' + b.i] !== false && (S.situ || !b.cd || S.army['r:' + b.i] === true), `data-rule="${esc(b.i)}"`)).join('') || '<p class="note">Pick a detachment to see its rule.</p>';
  $('abBox').innerHTML = av.ab.map((b) => chip(b, S.ab[b.i] !== false && (S.situ || !b.cd || S.ab[b.i] === true), `data-ab="${esc(b.i)}"`)).join('') || '<p class="note">No attack-boosting abilities on these datasheets.</p>';
  $('armyBox').innerHTML = av.army.map((b) => chip(b, !!S.army[b.i], `data-army="${esc(b.i)}"`)).join('') || '<p class="note">No army-rule options for this unit.</p>';
  $('auraBox').innerHTML = av.auras.map((b) => chip(b, S.auras.includes(b.i), `data-aura="${esc(b.i)}"`)).join('') || '<p class="note">No auras from other characters apply.</p>';
  const SQ = ['🟨', '🟦', '🟩', '🟧', '🟥'];
  const phSq = (s) => { const d = (DATA.fac[S.fac]?.dets || []).find((x) => x.n === s.det); const x = d && (d.sx || []).find((y) => y.n === s.n); return x && x.ph && x.ph.length ? x.ph.map((p) => SQ[p]).join('') + ' ' : ''; };
  $('strat').innerHTML = opt('', 'No stratagem', !S.strat) + av.strats.map((s) => opt(s.i, `${phSq(s)}${s.n} (${s.cp || 1} CP, ${s.det})${s.cd ? ' · situational' : ''}`, s.i === S.strat)).join('');
  $('enh').innerHTML = av.canEnh ? opt('', 'No enhancement', !S.enh) + av.enh.map((s) => opt(s.i, `${s.n}${s.pts ? ' (' + s.pts + ' pts)' : ''}, ${s.det}`, s.i === S.enh)).join('') : opt('', 'No eligible character (Epic Heroes can’t take them)', true);
  $('enh').disabled = !av.canEnh;
  $('situ').checked = S.situ;
}
function describe(b) {
  const e = b.e || {}; const p = [];
  const m = {hitMod: 'to hit', woundMod: 'to wound', attacksMod: 'Attacks', damageMod: 'Damage', apMod: 'AP', sMod: 'Strength', bsMod: 'BS', wsMod: 'WS'};
  for (const [k, l] of Object.entries(m)) if (e[k]) p.push(`${e[k] > 0 ? '+' : ''}${e[k]} ${l}`);
  if (e.addsLethal) p.push('Lethal Hits'); if (e.addsSustained) p.push('Sustained Hits ' + e.addsSustained); if (e.addsDevastating) p.push('Devastating Wounds'); if (e.addsLance) p.push('Lance');
  if (e.critHitOn) p.push('crits on ' + e.critHitOn + '+'); if (e.hitRerollFull) p.push('re-roll hits'); else if (e.hitRerollOnes) p.push('re-roll hit 1s'); else if (e.hitRerollOne) p.push('re-roll one hit');
  if (e.woundRerollFull) p.push('re-roll wounds'); else if (e.woundRerollOnes) p.push('re-roll wound 1s'); else if (e.woundRerollOne || e.rerollOneBest) p.push('re-roll one wound');
  if (e.ignoreHitMods || e.ignoreWoundMods) p.push('ignore modifiers'); if (e.addsAnti) p.push('Anti-' + Object.entries(e.addsAnti).map(([k, v]) => k + ' ' + v + '+').join('/'));
  return (p.join(', ') || 'effect') + (b.s && b.s !== 'all' ? ` (${b.s})` : '') + (b.so ? ', bearer only' : '');
}
function renderTarget() {
  const facs = Object.keys(byFac).sort();
  $('tFac').innerHTML = facs.map((f) => opt(f, f, f === S.tfac)).join('');
  const us = unitsOf(S.tfac).slice().sort((a, b) => a.n.localeCompare(b.n));
  $('tUnit').innerHTML = opt('', 'Custom target', !S.tunit) + us.map((u) => opt(u.n, u.n, u.n === S.tunit)).join('');
  const t = S.t;
  $('tN').value = t.N; $('tT').value = t.T; $('tSv').value = t.Sv; $('tInv').value = t.Inv; $('tW').value = t.W; $('tFnp').value = t.Fnp; $('tFnpM').value = t.FnpM;
  for (const [id, k] of [['tShield', 'shield'], ['tPsy', 'psy'], ['tMinusD', 'minusD'], ['tHalf', 'halfD'], ['tMinusHit', 'minusHit'], ['tCover', 'cover'], ['tApw', 'apw']]) $(id).checked = !!t[k];
}
function renderAll() { renderAttacker(); renderBuffs(); renderTarget(); for (const k of ['half', 'charged', 'stat']) $('s_' + k).checked = S.sit[k]; run(); }

/* ---------- results ---------- */
let timer = null;
function run() {
  clearTimeout(timer); $('result').classList.add('busy');
  timer = setTimeout(() => {
    const av = available(); const buffs = activeBuffs(av); const t = tgt();
    const lines = phaseLines(buffs);
    $('wlist').innerHTML = lines.length ? lines.map((l, j) => `${l.alts > 1 && (j === 0 || lines[j - 1].gk !== l.gk) ? `<p class="altn">${l.alts} profiles, pick one (or none)</p>` : ''}<label class="wl${l.off ? ' off' : ''}${l.alts > 1 ? ' alt' : ''}"><input type="checkbox" data-gk="${esc(l.gk)}" data-wi="${l.wi}"${l.off ? '' : ' checked'}><span><b>${l.count}×</b> ${esc(l.name)}</span><span class="mut">A${esc(l.rec.A)} ${l.rec.k ? l.rec.k + '+' : 'auto'} S${esc(l.rec.S)} AP${esc(l.rec.AP)} D${esc(l.rec.D)}${l.rec.kw ? ' · ' + window.Keywords.html(l.rec.kw) : ''}</span></label>`).join('') : `<p class="note">No ${S.phase === 'fight' ? 'melee' : 'ranged'} weapons in this loadout.</p>`;
    const r = E.simulate(lines.filter((l) => !l.off).map((l) => ({p: l.p, count: l.count})), t, S.sit, TRIALS);
    last = Object.assign(r, {buffs});
    show(r);
    $('active').innerHTML = buffs.length ? buffs.map((b) => `<li><b>${esc(b.n)}</b> <span>${esc(describe(b))}</span></li>`).join('') : '<li>No buffs active</li>';
    try { localStorage.setItem('wh40k-calc2', JSON.stringify(S)); } catch (e) {}
    $('result').classList.remove('busy');
  }, 90);
}
function show(r) {
  $('rKill').textContent = pct(r.kill);
  $('rKillS').textContent = `${r.N} model${r.N > 1 ? 's' : ''} · ${r.totalW} wounds`;
  $('rDmg').textContent = r.avgD.toFixed(1);
  $('rDmgS').textContent = `${pct(Math.min(1, r.avgD / r.totalW))} of its wounds`;
  $('rSlain').textContent = r.avgS.toFixed(1); $('rSlainS').textContent = `of ${r.N}`;
  $('rOne').textContent = pct(r.one);
  const steps = [['Attacks', r.fA], ['Hits', r.fH], ['Wounds', r.fW], ['Unsaved', r.fU], ['Damage', r.avgD]];
  const mx = Math.max(...steps.map((x) => x[1]), 1);
  $('funnel').innerHTML = steps.map(([k, v]) => `<span>${k}</span><span class="bar"><i style="width:${(v / mx * 100).toFixed(1)}%"></i></span><span class="n">${v.toFixed(1)}</span>`).join('');
  drawChart();
}
function drawChart() {
  const s = $('chart'); if (!last) return;
  const W = s.clientWidth, H = s.clientHeight; if (W < 40 || H < 50) return; const h = last.hist; const max = h.length - 1;
  let hi = max; while (hi > 0 && h[hi] === 0) hi--; hi = Math.max(hi, 1);
  const top = Math.max(...h.slice(0, hi + 1)); const pl = 4, pr = 4, pb = 18, ph = H - pb - 16; const bw = (W - pl - pr) / (hi + 1);
  let o = '';
  for (let i = 0; i <= hi; i++) { const bh = top ? h[i] / top * ph : 0; o += `<rect x="${(pl + i * bw).toFixed(1)}" y="${(16 + ph - bh).toFixed(1)}" width="${Math.max(1, bw - Math.min(2, bw * .2)).toFixed(1)}" height="${bh.toFixed(1)}" fill="${i === max ? '#f2c75c' : 'rgba(245,236,220,.55)'}"><title>${i} damage: ${pct(h[i] / last.trials)}</title></rect>`; }
  const step = Math.max(1, Math.ceil((hi + 1) / (W < 380 ? 4 : 8)));
  for (let i = 0; i <= hi; i += step) o += `<text x="${(pl + (i + .5) * bw).toFixed(1)}" y="${H - 3}" text-anchor="middle">${i}</text>`;
  o += `<text x="${W - pr}" y="11" text-anchor="end">Damage dealt (gold = target wiped)</text>`;
  s.innerHTML = o;
}

/* ---------- events ---------- */
function bind() {
  $('aFac').addEventListener('change', (e) => { S.fac = e.target.value; S.unit = ''; S.leader = ''; S.dets = []; S.army = {}; S.auras = []; S.strat = ''; S.enh = ''; renderAttacker(); renderBuffs(); run(); });
  $('aUnit').addEventListener('change', (e) => { S.unit = e.target.value; S.leader = ''; S.enh = ''; renderAttacker(); renderBuffs(); run(); });
  $('loadout').addEventListener('click', (e) => { const b = e.target.closest('[data-size]'); if (!b) return; const [n, m] = b.dataset.size.split('|'); const u = parts().map(([x]) => x).find((x) => x.n === n); if (u) { setSize(u, +m); renderLoadout(); run(); } });
  $('aLead').addEventListener('change', (e) => { S.leader = e.target.value; S.enh = ''; renderLoadout(); renderBuffs(); run(); });
  document.querySelectorAll('[data-phase]').forEach((b) => b.addEventListener('click', () => { S.phase = b.dataset.phase; S.strat = ''; renderAttacker(); renderBuffs(); run(); }));
  $('loadout').addEventListener('change', (e) => {
    const el = e.target; const k = el.dataset.u + '|' + el.dataset.li;
    if ('cnt' in el.dataset) S.lines[k] = Math.max(+el.min, Math.min(+el.max, +el.value || 0));
    renderLoadout(); run();
  });
  $('loadout').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cstep]'); if (!b) return;
    const [un, li, gi, oi] = b.dataset.cstep.split('|');
    const hit = parts().find(([x]) => x.n === un); if (!hit) return;
    const u = hit[0]; const ent = unitEnt(u);
    const next = window.Lists.stepOptU(u, ent, +li, +gi, +oi, +b.dataset.d, lineCount(u, +li), unitModels(u));
    if (next) { S.oc = S.oc || {}; S.oc[`${un}|${li}|${gi}`] = next; renderLoadout(); run(); }
  });
  $('wlist').addEventListener('change', (e) => { const g = e.target.dataset.gk; if (g) { S.on[g] = e.target.checked ? e.target.dataset.wi : ''; run(); } });
  $('buffs').addEventListener('change', (e) => {
    const d = e.target.dataset;
    if (d.det) { S.dets = e.target.checked ? S.dets.concat(d.det) : S.dets.filter((x) => x !== d.det); S.strat = ''; S.enh = ''; }
    else if (d.rule) S.army['r:' + d.rule] = e.target.checked;
    else if (d.ab) S.ab[d.ab] = e.target.checked;
    else if (d.army) { const av = available(); const b = av.army.find((x) => x.i === d.army); if (e.target.checked && b) { const g = groupKey(b); const lim = g === 'bok' ? 2 : 1; const same = av.army.filter((x) => groupKey(x) === g && S.army[x.i]); if (same.length >= lim) delete S.army[same[0].i]; } S.army[d.army] = e.target.checked; }
    else if (d.aura) S.auras = e.target.checked ? [d.aura] : [];
    else if (e.target.id === 'strat') S.strat = e.target.value;
    else if (e.target.id === 'enh') S.enh = e.target.value;
    else if (e.target.id === 'situ') { S.situ = e.target.checked; }
    renderBuffs(); run();
  });
  $('best').addEventListener('click', () => { $('best').textContent = 'Searching…'; setTimeout(() => { pickBest(); $('best').textContent = 'Pick best buffs'; }, 30); });
  $('clear').addEventListener('click', () => { S.dets = []; S.army = {}; S.auras = []; S.strat = ''; S.enh = ''; S.ab = {}; renderBuffs(); run(); });
  $('tFac').addEventListener('change', (e) => { S.tfac = e.target.value; const u = unitsOf(S.tfac)[0]; S.tunit = u ? u.n : ''; if (u) S.t = targetFromUnit(u); renderTarget(); renderBuffs(); run(); });
  $('tUnit').addEventListener('change', (e) => { S.tunit = e.target.value; const u = findUnit(S.tfac, S.tunit); if (u) S.t = targetFromUnit(u); renderTarget(); renderBuffs(); run(); });
  $('target').addEventListener('input', (e) => {
    if (e.target.id === 'tFac' || e.target.id === 'tUnit') return;
    const t = S.t; const n = (id, d) => Math.max(1, +$(id).value || d);
    t.N = n('tN', 1); t.T = n('tT', 4); t.Sv = +$('tSv').value; t.Inv = +$('tInv').value; t.W = n('tW', 1); t.Fnp = +$('tFnp').value; t.FnpM = +$('tFnpM').value;
    t.shield = $('tShield').checked; t.psy = $('tPsy').checked; t.minusD = $('tMinusD').checked; t.halfD = $('tHalf').checked; t.minusHit = $('tMinusHit').checked; t.cover = $('tCover').checked; t.apw = $('tApw').checked;
    run();
  });
  $('situation').addEventListener('change', () => { for (const k of ['half', 'charged', 'stat']) S.sit[k] = $('s_' + k).checked; run(); });
  $('tog').addEventListener('click', () => { const o = $('result').classList.toggle('open'); $('tog').textContent = o ? 'Hide details' : 'Show details'; });
  $('copy').addEventListener('click', async () => {
    if (!last) return; const ps = parts().map(([u]) => u.n).join(' + ');
    const txt = `${ps} (${S.phase}) vs ${S.tunit || 'custom target'}: avg ${last.avgD.toFixed(1)} damage, ${last.avgS.toFixed(1)} slain, ${pct(last.kill)} to wipe. Buffs: ${last.buffs.map((b) => b.n).join(', ') || 'none'}.`;
    try { await navigator.clipboard.writeText(txt); $('copy').textContent = 'Copied'; } catch (e) { $('copy').textContent = 'Copy failed'; }
    setTimeout(() => { $('copy').textContent = 'Copy summary'; }, 1500);
  });
  $('reset').addEventListener('click', () => { try { localStorage.removeItem('wh40k-calc2'); } catch (e) {} location.reload(); });
  const ro = new ResizeObserver(drawChart); ro.observe($('fig'));
}

/* ---------- boot ---------- */
const svs = [[2, '2+'], [3, '3+'], [4, '4+'], [5, '5+'], [6, '6+'], [7, 'None']];
$('tSv').innerHTML = svs.map(([v, l]) => opt(v, l)).join('');
for (const id of ['tInv', 'tFnp', 'tFnpM']) $(id).innerHTML = [[7, 'None'], [2, '2+'], [3, '3+'], [4, '4+'], [5, '5+'], [6, '6+']].map(([v, l]) => opt(v, l)).join('');
async function load() {
  DATA = await window.DataStore.ensure($('loading'));
  for (const u of DATA.units) (byFac[u.f] ||= []).push(u);
  try { const s = JSON.parse(localStorage.getItem('wh40k-calc2') || 'null'); if (s && findUnit(s.fac, s.unit)) Object.assign(S, s); } catch (e) {}
  S.oc = S.oc || {};
  let ho = null; try { ho = JSON.parse(localStorage.getItem('dataslate-handoff') || 'null'); localStorage.removeItem('dataslate-handoff'); } catch (e) {}
  if (ho && findUnit(ho.fac, ho.unit)) {
    Object.assign(S, {fac: ho.fac, unit: ho.unit, leader: ho.leader || '', phase: ho.phase === 'fight' ? 'fight' : 'shoot', dets: [], army: {}, auras: [], strat: '', enh: '', lines: {}, opts: {}, oc: {}, off: {}, on: {}});
    const u = findUnit(ho.fac, ho.unit); if (u && ho.models) { if (u.L.length === 1) S.lines[u.n + '|0'] = Math.max(u.L[0].mn, Math.min(u.L[0].mx, ho.models)); else setSize(u, ho.models); }
    if (ho.opts) for (const [un, o] of Object.entries(ho.opts)) for (const [k, v] of Object.entries(o || {})) S.opts[un + '|' + k] = v;
    if (ho.oc) for (const [un, o] of Object.entries(ho.oc)) for (const [k, v] of Object.entries(o || {})) S.oc[un + '|' + k] = v;
    const F = DATA.fac[ho.fac]; if (F && ho.detachment) S.dets = F.dets.filter((d) => ho.detachment.split('+').some((x) => x.trim() === d.n)).map((d) => d.n);
    const tu = findUnit(ho.tfac, ho.tunit); if (tu) { S.tfac = ho.tfac; S.tunit = ho.tunit; S.t = targetFromUnit(tu); if (ho.tmodels) S.t.N = ho.tmodels; }
  }
  if (!S.t) { const tu = findUnit(S.tfac, S.tunit); S.t = tu ? targetFromUnit(tu) : {N: 1, T: 4, Sv: 3, Inv: 7, W: 2, Fnp: 7, FnpM: 7, kw: []}; }
  window.__calc = {leadersFor, setSize, unitModels, ptsOf, S, DATA};
  $('loading').hidden = true; $('app').hidden = false;
  bind(); renderAll();
}
load().catch((e) => { $('loading').textContent = 'Couldn’t open this device’s storage. Check the browser isn’t in private mode, then reopen the app.'; });
}
