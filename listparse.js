/* Army-list text reader shared by the Battle Tracker and the List Builder.
   Reads Warhammer app, New Recruit, Warmind and Dataslate exports. */
(function () {
  function make(DATA) {
const norm = (s) => String(s || '').toLowerCase().replace(/[’`]/g, "'").replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim();
const CHAPTERS = ['Dark Angels', 'Space Wolves', 'Blood Angels', 'Black Templars', 'Ultramarines', 'Salamanders', 'Iron Hands', 'Raven Guard', 'White Scars', 'Imperial Fists', 'Deathwatch', 'Crimson Fists', 'Space Marines'];
const byFac = {}, byName = new Map();
for (const u of DATA.units) { (byFac[u.f] ||= []).push(u); if (!byName.has(norm(u.n))) byName.set(norm(u.n), u); }
function ds(fac, name) { return (byFac[fac] || []).find((u) => u.n === name) || byName.get(norm(name)); }
function minModels(u) { if (u?.p?.length) return u.p[0][0]; const g = {}; (u?.L || []).forEach((l) => { g[l.a] = (g[l.a] || 0) + l.mn; }); return Math.max(1, Object.values(g).reduce((a, b) => a + b, 0)); }
function modelsForPts(u, pts) { if (!u?.p) return null; const t = u.p.find((x) => +x[1] === +pts); return t ? t[0] : null; }
/* ---------------- list import ---------------- */
function detectFaction(lines) {
  const facs = Object.keys(byFac);
  for (const l of lines.slice(0, 25)) {
    const n = norm(l);
    for (const f of facs) if (n === norm(f) || n.includes('(' + norm(f) + ')') || n.includes(norm(f))) return f;
    for (const c of CHAPTERS) if (n.includes(norm(c))) return 'Adeptus Astartes';
  }
  return '';
}
function detectDetachment(lines, fac) {
  const dets = (DATA.fac[fac]?.dets || []).map((d) => d.n);
  const found = [];
  for (const l of lines) for (const part of l.replace(/^\s*detachments?\s*:?/i, '').split(/,|\+|\/|;/)) { const n = norm(part); if (!n) continue; for (const d of dets) if ((n === norm(d) || n.startsWith(norm(d))) && !found.includes(d)) found.push(d); }
  return found.join(' + ');
}
function matchUnit(text, fac) {
  const n = norm(text.replace(/^\d+\s*[x×]\s*/i, '').replace(/\s*[x×]\s*\d+\s*$/i, ''));
  if (!n) return null;
  const pool = fac ? (byFac[fac] || []) : DATA.units;
  let best = pool.find((u) => norm(u.n) === n) || DATA.units.find((u) => norm(u.n) === n);
  if (best) return best;
  let cand = null;
  for (const u of pool) { const un = norm(u.n); if ((n.startsWith(un + ' ') || n === un || un.startsWith(n)) && (!cand || un.length > norm(cand.n).length)) cand = u; }
  if (!cand) for (const u of pool) { const un = norm(u.n); if (un.length > 4 && n.includes(un) && (!cand || un.length > norm(cand.n).length)) cand = u; }
  return cand;
}
function parseList(text) {
  const raw = text.replace(/\r/g, '').split('\n');
  const lines = raw.map((l) => l.replace(/\t/g, '  '));
  const fac = detectFaction(lines);
  const det = fac ? detectDetachment(lines, fac) : '';
  const units = []; let cur = null;
  let attachPending = false, pendingChars = [];
  const ptsRe = /[\(\[]\s*([\d,]+)\s*(?:points|pts|pt)\s*[\)\]]|[\s:]([\d,]+)\s*(?:points|pts)\s*$|\[\s*([\d,]{2,})\s*\]\s*$/i;
  let first = true, top = -1;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const isFirst = first; first = false;
    const indented = /^\s{2,}|^\s*[•◦\-\*·└├│┗┣╰]/.test(rawLine) || /^[•◦\-\*·└├│┗┣╰]/.test(line);
    let clean = line.replace(/^[•◦\-\*·+└├│┗┣╰─\s]+/, '');
    // "└ Leads: Allarus Custodians ×3 (270 pts)": a bodyguard unit led by the unit above
    const lm = clean.match(/^(?:supporting|supports|leads?|leading|attached to|attached|bodyguard)\s*:\s*/i);
    // "• Leading: Bloodletters" under a leader names the unit it leads
    if (lm && /^supporting|^supports/i.test(lm[0]) && cur && !ptsRe.test(clean)) { cur.supLeads = clean.slice(lm[0].length).replace(/\s*[\(\[].*$/, '').trim(); continue; }
    if (lm && /^leading/i.test(lm[0]) && cur && !ptsRe.test(clean)) { cur.leads = clean.slice(lm[0].length).replace(/\s*[\(\[].*$/, '').trim(); continue; }
    if (lm) clean = clean.slice(lm[0].length);
    if (/^[↳>]\s*attached to\s*:?\s*$/i.test(clean)) { attachPending = true; continue; }
    let tagInfo = null, warl = false, tm;
    if (/\[warlord\]/i.test(clean)) { warl = true; clean = clean.replace(/\[warlord\]/i, '').replace(/\s{2,}/g, ' '); }
    while ((tm = clean.match(/^\[([A-Z]\d*)\]\s*/))) { if (tm[1] === 'W') warl = true; else tagInfo = tm[1]; clean = clean.slice(tm[0].length); }
    const pm = clean.match(ptsRe);
    const upgrade = pm && /[\(\[]\s*\+\s*[\d,]+\s*(?:pts|points|pt)\s*[\)\]]/i.test(clean);
    let asUnit = pm && !upgrade && (!indented || lm) && !/^\+\+|^strike force|^incursion|^onslaught|army roster|^\+|^total|^battle size/i.test(clean);
    if (pm && !upgrade && indented && !lm) { const nm = clean.slice(0, pm.index).replace(/[:\-–]\s*$/, '').replace(/\s*\(.*\)\s*$/, '').trim(); const x = matchUnit(nm, fac); if (x && norm(x.n) === norm(nm.replace(/^\d{1,2}\s*(?:[x×]\s*|\s+(?=[A-Za-z]))/i, '').replace(/\s*[x×]\s*\d+\s*$/i, ''))) asUnit = true; }
    if (asUnit) {
      const pts = +(pm[1] || pm[2] || pm[3]).replace(/,/g, '');
      let name = clean.slice(0, pm.index).replace(/[:\-–]\s*$/, '').trim();
      let tail = clean.slice(pm.index + pm[0].length).replace(/^\s*[:\-–]\s*/, '');
      // "Rhino (HKM)" or "10 Terminator Assault Squad (U: FA (+10), 7x SSaTH)": the brackets are the unit's gear
      const pp = name.match(/\s*\((.*)\)\s*$/);
      if (pp && matchUnit(name.slice(0, pp.index), fac)) { name = name.slice(0, pp.index).trim(); tail = pp[1] + (tail ? ', ' + tail : ''); }
      let models = null;
      const mult = name.match(/^(\d{1,2})\s*(?:[x×]\s*|\s+(?=[A-Za-z]))/i); if (mult) { models = +mult[1]; name = name.slice(mult[0].length); }
      const suf = name.match(/\s*[x×]\s*(\d+)\s*$/i); if (suf) { models = +suf[1]; name = name.slice(0, suf.index).trim(); }
      let u = matchUnit(name, fac);
      if (isFirst && u && (pts >= 500 || norm(u.n) !== norm(name))) { cur = null; continue; } // list title line
      if (u && u.n && norm(name) !== norm(fac) && pts < 3000) {
        cur = {name: u.n, typed: name, fac: u.f, pts, models, enh: '', warlord: warl, gear: [], childCount: 0, tag: tagInfo};
        if (lm && top >= 0) cur.ledBy = top;
        units.push(cur);
        const idx = units.length - 1;
        // "Attached to:" closes a block: the characters above it join this unit (leader or support, by datasheet)
        if (attachPending) { for (const c of pendingChars) { if (c.sup) { units[c.idx].supOf = idx; units[c.idx].sup = true; } else cur.ledBy = c.idx; } pendingChars = []; attachPending = false; }
        else if (u.ch) pendingChars.push({idx, sup: pendingChars.length > 0}); // first character in a block leads, the next one supports
      } else if (!u && isFirst) { cur = null;
      } else if (!u && pts < 1000 && name.length > 2 && !/army|roster|list|points|strike force/i.test(name)) {
        cur = {name: '', typed: name, fac, pts, models, enh: '', warlord: warl, gear: [], childCount: 0, tag: tagInfo};
        units.push(cur);
      } else cur = null;
      if (cur && !lm) top = units.length - 1;
      if (cur && tail) parseChild(cur, tail);
      continue;
    }
    if (cur && (indented || !pm)) parseChild(cur, clean);
  }
  // a leader's "Leading: X" line marks X as the unit it leads (same as "Leads:" on the bodyguard's line)
  units.forEach((u, i) => {
    if (!u.leads) return;
    const want = norm(u.leads);
    const j = units.findIndex((v, k) => k !== i && v.name && norm(v.name) === want && v.ledBy == null);
    if (j >= 0) units[j].ledBy = i;
  });
  units.forEach((u, i) => {
    if (!u.supLeads) return;
    const want = norm(u.supLeads);
    const j = units.findIndex((v, k) => k !== i && v.name && norm(v.name) === want);
    if (j >= 0) u.supOf = j;
  });
  units.forEach((u) => {
    const m = u.tag && u.tag.match(/^B(\d+)$/); if (!m || u.ledBy != null) return;
    const j = units.findIndex((v) => v.tag === 'L' + m[1]); if (j >= 0) u.ledBy = j;
  });
  units.forEach((u) => {
    const m = u.tag && u.tag.match(/^S(\d+)$/); if (!m || u.supOf != null) return;
    const j = units.findIndex((v) => v.tag === 'B' + m[1]); if (j >= 0) { u.supOf = j; u.sup = true; }
  });
  for (const u of units) {
    const d = u.name ? ds(u.fac, u.name) : null;
    if (!u.models) u.models = u.childCount || (d ? (modelsForPts(d, u.pts) || minModels(d)) : 1);
  }
  return {fac, det, units};
}
function parseChild(u, text) {
  for (const part of text.split(/,\s*(?![^()]*\))/)) {
    const t = part.replace(/^[\s·•◦\-\*]+/, '').replace(/^(?:gear|wargear|weapons?)\s*:\s*/i, '').trim(); if (!t) continue;
    if (/^warlord$/i.test(t)) { u.warlord = true; continue; }
    const em = t.match(/^(?:enhancements?|upgrades?)\s*:\s*(.+)$/i); if (em) { u.enh = em[1].replace(/\s*[\(\[].*$/, '').trim(); continue; }
    const cm = t.match(/^(\d+)\s*[x×]\s*(.+)$/i);
    if (cm) {
      const d = u.name ? ds(u.fac, u.name) : null;
      const what = norm(cm[2]);
      const isModel = d && (d.L || []).some((l) => { const ln = norm(l.n); return what === ln || what.startsWith(ln) || ln.startsWith(what) || what.includes(ln); });
      if (isModel) u.childCount += +cm[1];
    }
    if (u.gear.length < 12) u.gear.push(t);
  }
}

    return {parseList, detectFaction, detectDetachment, matchUnit, CHAPTERS, norm};
  }
  window.ListParse = {make};
})();
