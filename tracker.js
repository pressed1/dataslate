/* Battle Tracker */
{
const E = window.Engine;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const norm = (s) => String(s || '').toLowerCase().replace(/[’`]/g, "'").replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim();
const PHASES = ['Command', 'Movement', 'Shooting', 'Charge', 'Fight'];
const PH_SHORT = ['Cmd', 'Move', 'Shoot', 'Chg', 'Fight'];
const CHAPTERS = ['Dark Angels', 'Space Wolves', 'Blood Angels', 'Black Templars', 'Ultramarines', 'Salamanders', 'Iron Hands', 'Raven Guard', 'White Scars', 'Imperial Fists', 'Deathwatch', 'Crimson Fists', 'Space Marines'];
let DATA = null, byFac = {}, byName = new Map();
let db = null, uid = null, sample = null;
let games = {};          // id -> game
let G = null;            // current game
let undoStack = [];
let tick = null;

/* ---------------- storage ---------------- */
function localAll() { try { return JSON.parse(localStorage.getItem('bt-games') || '{}'); } catch (e) { return {}; } }
function localPut(g) { try { const a = localAll(); a[g.id] = g; localStorage.setItem('bt-games', JSON.stringify(a)); } catch (e) {} }
function localDel(id) { try { const a = localAll(); delete a[id]; localStorage.setItem('bt-games', JSON.stringify(a)); } catch (e) {} }
let saveTimer = null, saving = false, dirty = false;
function save() {
  if (!G) return; G.updated = Date.now(); games[G.id] = G; localPut(G);
  dirty = true; $('saveState').textContent = 'Saving…';
  clearTimeout(saveTimer); saveTimer = setTimeout(flush, 800);
}
async function flush() {
  if (!dirty || !G) return;
  if (!db || !uid) { $('saveState').textContent = 'Saved on this device'; dirty = false; return; }
  if (saving) { saveTimer = setTimeout(flush, 500); return; }
  saving = true; dirty = false;
  const snapshot = JSON.parse(JSON.stringify(G));
  try { await db.collection('data/users/' + uid).doc(snapshot.id).set(snapshot); $('saveState').textContent = 'Saved'; }
  catch (e) { $('saveState').textContent = e && e.code === 'quota_exceeded' ? 'Storage full: delete old games' : 'Saved on this device only'; }
  saving = false;
  if (dirty) flush();
}
async function loadGames() {
  games = localAll();
  if (db && uid) {
    try {
      const snap = await Promise.race([db.collection('data/users/' + uid).get(), new Promise((_, r) => setTimeout(() => r(new Error('timeout')), 10000))]);
      for (const d of snap.docs) { const g = d.data(); if (g && g.kind === 'game') { const loc = games[g.id]; if (!loc || (loc.updated || 0) <= (g.updated || 0)) games[g.id] = JSON.parse(JSON.stringify(g)); } }
      $('storeNote').textContent = 'Games are saved to your Claude account, so they follow you between devices.';
    } catch (e) { $('storeNote').textContent = 'Couldn’t reach your saved games, so showing the ones on this device.'; }
  } else $('storeNote').textContent = '';
}
async function deleteGame(id) {
  delete games[id]; localDel(id);
  if (db && uid) { try { await db.collection('data/users/' + uid).doc(id).delete(); } catch (e) {} }
}

/* ---------------- data ---------------- */
function ds(fac, name) { return (byFac[fac] || []).find((u) => u.n === name) || byName.get(norm(name)); }
function dsW(u) { return parseInt(u?.st?.W, 10) || 1; }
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
  const ptsRe = /[\(\[]\s*([\d,]+)\s*(?:points|pts|pt)\s*[\)\]]|[\s:]([\d,]+)\s*(?:points|pts)\s*$/i;
  let first = true, top = -1;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const isFirst = first; first = false;
    const indented = /^\s{2,}|^\s*[•◦\-\*·└├│┗┣╰]/.test(rawLine) || /^[•◦\-\*·└├│┗┣╰]/.test(line);
    let clean = line.replace(/^[•◦\-\*·+└├│┗┣╰─\s]+/, '');
    // "└ Leads: Allarus Custodians ×3 (270 pts)": a bodyguard unit led by the unit above
    const lm = clean.match(/^(?:leads?|leading|attached to|attached|bodyguard)\s*:\s*/i);
    if (lm) clean = clean.slice(lm[0].length);
    const pm = clean.match(ptsRe);
    const upgrade = pm && /[\(\[]\s*\+/.test(clean);
    let asUnit = pm && !upgrade && (!indented || lm) && !/^\+\+|^strike force|^incursion|^onslaught|army roster|^\+|^total|^battle size/i.test(clean);
    if (pm && !upgrade && indented && !lm) { const nm = clean.slice(0, pm.index).replace(/[:\-–]\s*$/, '').trim(); const x = matchUnit(nm, fac); if (x && norm(x.n) === norm(nm.replace(/^\d+\s*[x×]\s*/i, '').replace(/\s*[x×]\s*\d+\s*$/i, ''))) asUnit = true; }
    if (asUnit) {
      const pts = +(pm[1] || pm[2]).replace(/,/g, '');
      let name = clean.slice(0, pm.index).replace(/[:\-–]\s*$/, '').trim();
      const tail = clean.slice(pm.index + pm[0].length).replace(/^\s*[:\-–]\s*/, '');
      let models = null;
      const mult = name.match(/^(\d+)\s*[x×]\s*/i); if (mult) { models = +mult[1]; name = name.slice(mult[0].length); }
      const suf = name.match(/\s*[x×]\s*(\d+)\s*$/i); if (suf) { models = +suf[1]; name = name.slice(0, suf.index).trim(); }
      let u = matchUnit(name, fac);
      if (isFirst && u && (pts >= 500 || norm(u.n) !== norm(name))) { cur = null; continue; } // list title line
      if (u && u.n && norm(name) !== norm(fac) && pts < 3000) {
        cur = {name: u.n, typed: name, fac: u.f, pts, models, enh: '', warlord: false, gear: [], childCount: 0};
        if (lm && top >= 0) cur.ledBy = top;
        units.push(cur);
      } else if (!u && isFirst) { cur = null;
      } else if (!u && pts < 1000 && name.length > 2 && !/army|roster|list|points|strike force/i.test(name)) {
        cur = {name: '', typed: name, fac, pts, models, enh: '', warlord: false, gear: [], childCount: 0};
        units.push(cur);
      } else cur = null;
      if (cur && !lm) top = units.length - 1;
      if (cur && tail) parseChild(cur, tail);
      continue;
    }
    if (cur && (indented || !pm)) parseChild(cur, clean);
  }
  for (const u of units) {
    const d = u.name ? ds(u.fac, u.name) : null;
    if (!u.models) u.models = u.childCount || (d ? (modelsForPts(d, u.pts) || minModels(d)) : 1);
  }
  return {fac, det, units};
}
function parseChild(u, text) {
  for (const part of text.split(/,\s*(?![^()]*\))/)) {
    const t = part.replace(/^[\s·•◦\-\*]+/, '').trim(); if (!t) continue;
    if (/^warlord$/i.test(t)) { u.warlord = true; continue; }
    const em = t.match(/^enhancements?\s*:\s*(.+)$/i); if (em) { u.enh = em[1].replace(/\s*[\(\[].*$/, '').trim(); continue; }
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
async function parseWithClaude(text, fac) {
  if (!sample) throw new Error('unavailable');
  const names = (fac ? byFac[fac] : DATA.units).map((u) => u.n);
  const prompt = `You convert a Warhammer 40,000 army list into JSON. Reply with JSON only, no prose.
Format: {"faction": string, "detachment": string, "units": [{"datasheet": string, "models": number, "points": number, "enhancement": string, "warlord": boolean}]}
"datasheet" must be copied exactly from this list of valid datasheet names: ${JSON.stringify(names)}
Use "" for anything not stated. Count every unit entry separately, including duplicates.
Army list:
"""
${text.slice(0, 12000)}
"""`;
  const r = await sample.json(prompt, {modelTier: 'default'});
  const units = (r && Array.isArray(r.units) ? r.units : []).map((x) => {
    const d = matchUnit(String(x.datasheet || ''), fac || '');
    return {name: d ? d.n : '', typed: String(x.datasheet || ''), fac: d ? d.f : fac, pts: +x.points || 0, models: +x.models || (d ? minModels(d) : 1), enh: String(x.enhancement || ''), warlord: !!x.warlord, gear: []};
  });
  return {fac: byFac[r?.faction] ? r.faction : fac, det: String(r?.detachment || ''), units};
}

/* ---------------- game model ---------------- */
const uidGen = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
function newPlayer(i) { return {name: 'Player ' + (i + 1), faction: '', detachment: '', listText: '', units: [], cp: 0, vp: {p: [0, 0, 0, 0, 0], s: [0, 0, 0, 0, 0], o: 0}, clock: 0}; }
function newGame() {
  return {kind: 'game', id: 'g' + uidGen(), created: Date.now(), updated: Date.now(), name: '', limit: 2000, mission: '', deploy: '', first: 0,
    round: 1, half: 0, phase: 0, started: false, ended: false, cpAuto: true, clockOn: false, clockStart: 0, players: [newPlayer(0), newPlayer(1)], log: []};
}
function makeUnit(u) {
  const d = u.name ? ds(u.fac, u.name) : null;
  const W = d ? dsW(d) : 1; const models = Math.max(1, +u.models || 1);
  return {id: uidGen(), name: u.name || u.typed || 'Unit', ds: u.name || '', fac: u.fac || '', pts: +u.pts || 0, models, W, left: models * W,
    enh: u.enh || '', warlord: !!u.warlord, shock: false, dead: false, attach: '', gear: u.gear || []};
}
function applyList(p, list) {
  const X = window.Lists; if (!X || !list) return 0;
  p.faction = list.fac; p.detachment = list.dets.join(' + '); p.listText = X.toText(DATA, list);
  const ids = {};
  p.units = list.units.map((e) => { const u = makeUnit({name: e.n, fac: list.fac, pts: X.entryPts(DATA, list, e), models: X.entryModels(DATA, list, e), enh: e.enh, warlord: e.warlord, gear: X.wargear(DATA, list, e)}); ids[e.id] = u.id; return u; });
  list.units.forEach((e, i) => { if (e.lead && ids[e.lead]) p.units[i].attach = ids[e.lead]; });
  if (list.name && /^Player \d$/.test(p.name)) p.name = list.name;
  return p.units.length;
}
const activeP = () => (G.half === 0 ? G.first : 1 - G.first);
function alive(u) { return u.dead ? 0 : Math.ceil(Math.max(0, u.left) / u.W); }
function belowHalf(u) { if (u.dead) return false; return u.models === 1 ? u.left * 2 <= u.W && u.left < u.W : alive(u) * 2 < u.models; }
function vpTotal(p) { return p.vp.p.reduce((a, b) => a + b, 0) + p.vp.s.reduce((a, b) => a + b, 0) + (p.vp.o || 0); }
function log(text, pi) { G.log.push({t: Date.now(), r: G.round, ph: G.phase, h: G.half, p: pi ?? null, text}); if (G.log.length > 400) G.log.shift(); }
function snap() { undoStack.push(JSON.stringify(G)); if (undoStack.length > 40) undoStack.shift(); }
function undo() { const s = undoStack.pop(); if (!s) return; const keepClock = G.players.map((p) => p.clock); G = JSON.parse(s); games[G.id] = G; save(); renderBattle(); }
function toast(msg, withUndo) {
  const t = $('toast'); t.replaceChildren(); const s = document.createElement('span'); s.textContent = msg; t.append(s);
  if (withUndo) { const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Undo'; b.onclick = () => { undo(); t.hidden = true; }; t.append(b); }
  t.hidden = false; clearTimeout(toast.tm); toast.tm = setTimeout(() => { t.hidden = true; }, 4000);
}

/* ---------------- clock ---------------- */
function clockStop() { if (G && G.clockOn) { G.players[activeP()].clock += Date.now() - G.clockStart; G.clockOn = false; } }
function clockStart() { if (G && !G.clockOn && !G.ended) { G.clockOn = true; G.clockStart = Date.now(); } }
function clockVal(i) { let v = G.players[i].clock; if (G.clockOn && i === activeP()) v += Date.now() - G.clockStart; return v; }
const fmtClock = (ms) => { const s = Math.floor(ms / 1000); const h = Math.floor(s / 3600); const m = Math.floor(s / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };

/* ---------------- views ---------------- */
function show(view) { for (const v of ['vGames', 'vSetup', 'vBattle', 'vEnd']) $(v).hidden = v !== view; window.scrollTo(0, 0); }
function renderGames() {
  show('vGames'); stopTick();
  const list = Object.values(games).sort((a, b) => (b.updated || 0) - (a.updated || 0));
  if (!list.length) { $('gameList').innerHTML = '<div class="empty">No games yet. Start one with New game, then paste both army lists.</div>'; return; }
  $('gameList').innerHTML = list.map((g) => {
    const [a, b] = g.players; const st = g.ended ? 'Finished' : g.started ? `Round ${g.round}, ${PHASES[g.phase]}` : 'Setting up';
    return `<div class="card gcard"><div class="mut">${esc(g.name || 'Game')} · ${new Date(g.created).toLocaleDateString()} · ${esc(st)}</div>
      <div class="gscore"><span>${esc(a.name)}</span><b>${vpTotal(a)}</b></div><div class="gscore"><span>${esc(b.name)}</span><b>${vpTotal(b)}</b></div>
      <div class="row"><button class="btn pri sm" data-open="${esc(g.id)}" type="button">${g.ended ? 'View' : 'Continue'}</button><button class="btn ghost sm" data-del="${esc(g.id)}" type="button">Delete</button></div></div>`;
  }).join('');
}
function renderSetup() {
  show('vSetup'); stopTick();
  $('gName').value = G.name; $('gLimit').value = G.limit; $('gMission').value = G.mission; $('gDeploy').value = G.deploy; $('gFirst').value = String(G.first);
  $('gFirst').innerHTML = G.players.map((p, i) => `<option value="${i}"${i === G.first ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
  const savedLists = window.Lists ? window.Lists.all() : [];
  $('setupPlayers').innerHTML = G.players.map((p, i) => {
    const facs = Object.keys(byFac).sort();
    const total = p.units.reduce((z, u) => z + (+u.pts || 0), 0);
    const facUnits = (byFac[p.faction] || DATA.units);
    const pv = p.units.map((u, ui) => {
      const opts = `<option value="">Match a datasheet…</option>` + facUnits.slice().sort((x, y) => x.n.localeCompare(y.n)).map((d) => `<option value="${esc(d.n)}"${d.n === u.ds ? ' selected' : ''}>${esc(d.n)}</option>`).join('');
      return `<div class="pu${u.ds ? '' : ' bad'}"><div><div>${esc(u.ds || u.name)}${u.warlord ? ' <span class="mut">Warlord</span>' : ''}</div>${u.ds ? `<div class="mut">${u.models} model${u.models > 1 ? 's' : ''} · ${u.pts} pts${u.enh ? ' · ' + esc(u.enh) : ''}</div>` : `<select data-match="${i}:${ui}" aria-label="Match datasheet for ${esc(u.name)}">${opts}</select>`}</div>
        <input type="number" min="1" inputmode="numeric" value="${u.models}" data-models="${i}:${ui}" aria-label="Models"><button class="btn ghost sm" data-rm="${i}:${ui}" type="button" aria-label="Remove unit">✕</button></div>`;
    }).join('');
    return `<div class="card"><h2>Player ${i + 1}</h2>
      <div class="row"><label class="f" style="flex:1 1 160px">Name<input data-pname="${i}" value="${esc(p.name)}"></label>
      <label class="f" style="flex:1 1 180px">Faction<select data-pfac="${i}"><option value="">Pick or import…</option>${facs.map((f) => `<option${f === p.faction ? ' selected' : ''}>${esc(f)}</option>`).join('')}</select></label></div>
      <label class="f" style="margin-top:10px">Detachment<input data-pdet="${i}" value="${esc(p.detachment)}" placeholder="Filled in from the list"></label>
      <label class="f" style="margin-top:10px">Army list<textarea data-plist="${i}" placeholder="Paste the text export from the Warhammer app, New Recruit or another list builder">${esc(p.listText)}</textarea></label>
      ${savedLists.length ? `<label class="f" style="margin-top:10px">Use a saved list<select data-saved="${i}"><option value="">Pick one of your lists…</option>${savedLists.map((l) => `<option value="${esc(l.id)}">${esc(l.name || 'Untitled list')} · ${esc(l.fac)}</option>`).join('')}</select></label>` : ''}
      <div class="row" style="margin-top:8px"><button class="btn pri sm" data-import="${i}" type="button">Import list</button>${sample ? `<button class="btn sm" data-claude="${i}" type="button">Read it with Claude</button>` : ''}
      <select class="btn sm" data-add="${i}" aria-label="Add a unit by hand"><option value="">Add a unit…</option>${(byFac[p.faction] || []).slice().sort((x, y) => x.n.localeCompare(y.n)).map((d) => `<option>${esc(d.n)}</option>`).join('')}</select></div>
      <p class="note" data-pmsg="${i}"></p>
      <div class="row" style="justify-content:space-between;margin-top:10px"><span class="ptotal">${total} pts</span><span class="mut">${p.units.length} units${total > G.limit ? ' · over the limit' : ''}</span></div>
      <div class="preview">${pv || '<p class="note">No units yet.</p>'}</div></div>`;
  }).join('');
}

/* ---------------- battle ---------------- */
let armyTab = 0;
function renderBoard() {
  const ap = activeP();
  const side = (i) => {
    const p = G.players[i];
    return `<div class="side${i === 1 ? ' r' : ''}${i === ap && !G.ended ? ' on' : ''}">
      <div class="pname"><span>${esc(p.name)}</span></div>
      <div class="vp" aria-label="${esc(p.name)} victory points">${vpTotal(p)}</div>
      <div class="meta"><span class="cp" aria-label="Command points"><button type="button" data-cp="${i}:-1" aria-label="Spend a command point">−</button><b>${p.cp}</b><button type="button" data-cp="${i}:1" aria-label="Gain a command point">+</button></span><span>CP</span><span class="clock" data-clock="${i}">${fmtClock(clockVal(i))}</span></div></div>`;
  };
  $('board').innerHTML = `<div class="bin">${side(0)}<div class="mid">
      <div class="round">${G.ended ? 'Game over' : `Round ${G.round} of 5 · ${esc(G.players[ap].name)}’s turn`}</div>
      <div class="pips">${PHASES.map((ph, k) => `<span class="pip${k === G.phase && !G.ended ? ' on' : ''}" title="${ph}">${PH_SHORT[k]}</span>`).join('')}</div>
      ${G.ended ? '' : `<button class="next" id="nextPhase" type="button">Next: ${nextLabel()}</button>`}
      <div class="ctl"><button type="button" id="clockBtn">${G.clockOn ? 'Pause clock' : 'Start clock'}</button><button type="button" id="undoBtn">Undo</button></div>
    </div>${side(1)}</div>`;
}
function nextLabel() {
  if (G.phase < 4) return PHASES[G.phase + 1];
  if (G.half === 0) return `${G.players[1 - activeP()].name}’s turn`;
  return G.round >= 5 ? 'End game' : `Round ${G.round + 1}`;
}
function unitCard(u, pi) {
  const d = u.ds ? ds(u.fac, u.ds) : null; const a = alive(u); const pct = Math.max(0, u.left) / (u.models * u.W) * 100;
  const half = belowHalf(u);
  const others = G.players[pi].units.filter((x) => x.id !== u.id && !x.attach);
  const st = d?.st || {}; const df = d?.df || {};
  return `<div class="ucard${u.dead ? ' dead' : ''}${u.shock ? ' shock' : ''}" data-u="${pi}:${esc(u.id)}">
    <div class="uh"><div><div class="un">${esc(u.name)}${u.warlord ? ' <span class="tag">Warlord</span>' : ''}${u.attach ? ` <span class="mut">leading ${esc((G.players[pi].units.find((x) => x.id === u.attach) || {}).name || '')}</span>` : ''}</div>
      <div class="mut">${u.pts ? u.pts + ' pts · ' : ''}T${esc(st.T || '?')} Sv${esc(st.SV || '?')}${df.inv ? ' ' + df.inv + '++' : ''}${df.fnp ? ' FNP ' + df.fnp + '+' : ''} · W${u.W}${u.enh ? ' · ' + esc(u.enh) : ''}</div></div>
      <div class="ucount"><b>${a}</b>/${u.models}<span class="mut"> models</span></div></div>
    <div class="wbar" aria-hidden="true"><i style="width:${pct.toFixed(1)}%"></i></div>
    <div class="ub"><span class="mut wl">${Math.max(0, u.left)} of ${u.models * u.W} wounds${half ? ' · <b class="warnt">below half</b>' : ''}</span>
      <div class="row">
        <button class="btn sm" data-w="-1" type="button" aria-label="Lose a wound">−1</button>
        <button class="btn sm" data-w="-${u.W}" type="button" aria-label="Lose a model">−model</button>
        <button class="btn sm" data-w="1" type="button" aria-label="Heal a wound">+1</button>
        <button class="btn sm${u.shock ? ' pri' : ''}" data-tog="shock" type="button" aria-pressed="${u.shock}">Shocked</button>
        <button class="btn sm${u.dead ? ' pri' : ''}" data-tog="dead" type="button" aria-pressed="${u.dead}">${u.dead ? 'Destroyed' : 'Destroy'}</button>
        <button class="btn sm" data-calc type="button">Damage check</button>
      </div></div>
    <details class="ud"><summary>Weapons, notes and attach</summary>
      ${d ? `<div class="wtab">${d.w.map((w) => `<div><b>${esc(w.n)}</b> <span class="mut">${w.m ? 'Melee' : esc(w.r)} · A${esc(w.A)} ${w.k ? w.k + '+' : '—'} S${esc(w.S)} AP${esc(w.AP)} D${esc(w.D)}${w.kw ? ' · ' + esc(w.kw) : ''}</span></div>`).join('')}</div>` : '<p class="note">Not matched to a datasheet.</p>'}
      ${u.gear?.length ? `<p class="note">From the list: ${esc(u.gear.join(', '))}</p>` : ''}
      <label class="f" style="margin-top:8px">Leading<select data-attach><option value="">Not attached</option>${others.map((o) => `<option value="${esc(o.id)}"${o.id === u.attach ? ' selected' : ''}>${esc(o.name)}</option>`).join('')}</select></label>
    </details></div>`;
}
function renderBattle() {
  show('vBattle'); renderBoard(); startTick();
  const p0 = G.players[0], p1 = G.players[1];
  const army = (pi) => {
    const p = G.players[pi]; const units = p.units; const lost = units.filter((u) => u.dead).reduce((z, u) => z + u.pts, 0);
    return `<div class="army${armyTab === pi ? ' show' : ''}"><div class="ah"><h2>${esc(p.name)}</h2><span class="mut">${esc(p.faction)}${p.detachment ? ' · ' + esc(p.detachment) : ''} · ${lost} pts destroyed</span></div>
      ${units.map((u) => unitCard(u, pi)).join('') || '<p class="note">No units imported.</p>'}</div>`;
  };
  const scoreRows = [0, 1, 2, 3, 4].map((r) => `<tr${r + 1 === G.round && !G.ended ? ' class="now"' : ''}><th>R${r + 1}</th>${[0, 1].map((pi) => ['p', 's'].map((k) => `<td><span class="step"><button type="button" data-vp="${pi}:${k}:${r}:-1" aria-label="minus">−</button><b>${G.players[pi].vp[k][r]}</b><button type="button" data-vp="${pi}:${k}:${r}:1" aria-label="plus">+</button></span></td>`).join('')).join('')}</tr>`).join('');
  const shockList = G.players[activeP()].units.filter(belowHalf).map((u) => u.name);
  $('battleBody').innerHTML = `
    ${G.phase === 0 && !G.ended && shockList.length ? `<div class="alert">Battle-shock tests for ${esc(G.players[activeP()].name)}: ${esc(shockList.join(', '))}</div>` : ''}
    <div class="seg" role="tablist"><button type="button" data-tab="0" aria-pressed="${armyTab === 0}">${esc(p0.name)}</button><button type="button" data-tab="1" aria-pressed="${armyTab === 1}">${esc(p1.name)}</button></div>
    <div class="armies">${army(0)}${army(1)}</div>
    <div class="grid2" style="margin-top:16px">
      <div class="card"><h2>Victory points</h2><div class="scroll"><table class="score"><thead><tr><th></th><th colspan="2">${esc(p0.name)}</th><th colspan="2">${esc(p1.name)}</th></tr><tr><th></th><th>Primary</th><th>Secondary</th><th>Primary</th><th>Secondary</th></tr></thead>
        <tbody>${scoreRows}<tr><th>Other</th>${[0, 1].map((pi) => `<td colspan="2"><span class="step"><button type="button" data-vpo="${pi}:-1" aria-label="minus">−</button><b>${G.players[pi].vp.o || 0}</b><button type="button" data-vpo="${pi}:1" aria-label="plus">+</button></span> <span class="mut">painted army, bonuses</span></td>`).join('')}</tr>
        <tr class="tot"><th>Total</th><td colspan="2">${vpTotal(p0)}</td><td colspan="2">${vpTotal(p1)}</td></tr></tbody></table></div>
        <div class="row" style="margin-top:10px"><label class="chip"><input type="checkbox" id="cpAuto"${G.cpAuto ? ' checked' : ''}> Both players gain 1 CP each Command phase</label></div>
        <div class="row" style="margin-top:6px"><button class="btn sm" id="endNow" type="button">End game now</button><button class="btn sm" id="editSetup" type="button">Edit armies</button></div>
        <p class="note">${G.mission ? 'Mission: ' + esc(G.mission) : ''}${G.deploy ? ' · Deployment: ' + esc(G.deploy) : ''}</p></div>
      <div class="card"><h2>Game log</h2><ol class="log" reversed>${G.log.slice().reverse().slice(0, 80).map((l) => `<li><span class="mut">R${l.r} ${PH_SHORT[l.ph]}</span> ${esc(l.text)}</li>`).join('') || '<li class="mut">Nothing yet.</li>'}</ol></div>
    </div>`;
}
function nextPhase() {
  snap(); const before = activeP();
  if (G.phase < 4) G.phase++;
  else if (G.half === 0) { G.half = 1; G.phase = 0; }
  else if (G.round < 5) { G.round++; G.half = 0; G.phase = 0; }
  else { endGame(); return; }
  if (activeP() !== before && G.clockOn) { G.players[before].clock += Date.now() - G.clockStart; G.clockStart = Date.now(); }
  let msg = `${PHASES[G.phase]} phase`;
  if (G.phase === 0) {
    msg = `Round ${G.round}: ${G.players[activeP()].name}’s turn`;
    if (G.cpAuto) { G.players.forEach((p) => { p.cp++; }); msg += ' · +1 CP each'; log('Both players gained 1 CP'); }
  }
  log(msg); save(); renderBattle(); toast(msg, true);
}
function endGame() {
  clockStop(); G.ended = true; log('Game ended'); save(); renderEnd();
}
function renderEnd() {
  show('vEnd'); stopTick();
  const [a, b] = G.players; const va = vpTotal(a), vb = vpTotal(b);
  const res = va === vb ? 'Draw' : (va > vb ? a.name : b.name) + ' wins';
  const sum = `${G.name ? G.name + ': ' : ''}${a.name} ${va} – ${vb} ${b.name}. ${res}.`;
  $('vEnd').innerHTML = `<div class="card endc"><div class="mut">${esc(G.name || 'Game')} · ${new Date(G.created).toLocaleDateString()}</div><h2 class="cz endh">${esc(res)}</h2>
    <div class="ends">${[a, b].map((p) => `<div><div class="pname">${esc(p.name)}</div><div class="vp">${vpTotal(p)}</div><div class="mut">Primary ${p.vp.p.reduce((x, y) => x + y, 0)} · Secondary ${p.vp.s.reduce((x, y) => x + y, 0)}${p.vp.o ? ' · Other ' + p.vp.o : ''}</div><div class="mut">Clock ${fmtClock(p.clock)} · ${p.units.filter((u) => u.dead).length} units lost</div></div>`).join('')}</div>
    <div class="row" style="margin-top:14px"><button class="btn pri" id="copyRes" type="button">Copy result</button><button class="btn" id="reopen" type="button">Reopen game</button><button class="btn" id="toGames" type="button">All games</button></div></div>`;
  $('copyRes').onclick = async () => { try { await navigator.clipboard.writeText(sum); toast('Result copied'); } catch (e) { toast('Copy failed'); } };
  $('reopen').onclick = () => { G.ended = false; save(); renderBattle(); };
  $('toGames').onclick = () => renderGames();
}

/* ---------------- quick damage check ---------------- */
function loadoutProfiles(d, count, phase, tk) {
  const out = []; const lines = d.L || []; if (!lines.length) return out;
  const total = lines.reduce((z, l) => z + l.mx, 0) || 1;
  lines.forEach((l) => {
    const n = Math.max(0, Math.round(l.mx * count / total)) || (count && l.mn ? Math.min(l.mn, count) : 0); if (!n) return;
    let ws = l.d.slice(); for (const g of l.g) { const di = g.o.findIndex((o) => o.d); const o = di >= 0 ? g.o[di] : (g.mn > 0 ? g.o[0] : null); if (o) ws = ws.concat(o.w); }
    const recs = ws.map((i) => d.w[i]).filter(Boolean);
    if (phase === 'fight') {
      const mel = recs.filter((w) => w.m === 1); const main = mel.filter((w) => !/extra/i.test(w.kw)); const ex = mel.filter((w) => /extra/i.test(w.kw));
      if (main.length) out.push({rec: main[0], count: n, pick: main});
      ex.forEach((w) => out.push({rec: w, count: n}));
    } else {
      const rng = recs.filter((w) => w.m === 0); const groups = {}; for (const w of rng) (groups[w.n.split(/ [-–] /)[0]] ||= []).push(w);
      const mono = d.kw.some((k) => /^(monster|vehicle)$/i.test(k));
      let sel = Object.values(groups).map((g) => ({rec: g[0], count: n, pick: g}));
      if (!mono) { const non = sel.filter((x) => !/pistol/i.test(x.rec.n + x.rec.kw)); if (non.length) sel = non; }
      out.push(...sel);
    }
  });
  return out;
}
function openCalc(pi, uidv) {
  const me = G.players[pi], foe = G.players[1 - pi];
  const sheet = $('sheet');
  const opts = (arr, sel) => arr.map((u) => `<option value="${esc(u.id)}"${u.id === sel ? ' selected' : ''}>${esc(u.name)}${u.dead ? ' (destroyed)' : ''}</option>`).join('');
  const foes = foe.units.filter((u) => !u.dead);
  sheet.innerHTML = `<h2>Damage check</h2><div class="row"><label class="f" style="flex:1 1 200px">Attacker<select id="qA">${opts(me.units, uidv)}</select></label>
    <label class="f" style="flex:1 1 140px">Phase<select id="qP"><option value="shoot">Shooting</option><option value="fight"${G.phase === 4 ? ' selected' : ''}>Fight</option></select></label>
    <label class="f" style="flex:1 1 200px">Target<select id="qT">${opts(foes, foes[0]?.id)}</select></label></div>
    <div class="qres" id="qRes"></div><p class="note">Uses each datasheet's default wargear and the models still alive, with no buffs. For buffs and full wargear choices, use the damage calculator.</p>
    <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn" id="qFull" type="button">Open in calculator</button><button class="btn" id="qClose" type="button">Close</button></div>`;
  $('modal').hidden = false;
  const run = () => {
    const A = me.units.find((u) => u.id === $('qA').value), T = foe.units.find((u) => u.id === $('qT').value);
    const dA = A && ds(A.fac, A.ds), dT = T && ds(T.fac, T.ds);
    if (!dA || !dT) { $('qRes').innerHTML = '<p class="note">Both units need a matched datasheet.</p>'; return; }
    const st = dT.st || {}; const df = dT.df || {};
    const t = {N: Math.max(1, alive(T)), T: parseInt(st.T, 10) || 4, Sv: parseInt(st.SV, 10) || 7, Inv: df.inv || 7, W: T.W, Fnp: df.fnp || 7, FnpM: df.fnpm || 7, shield: !!df.sh, psy: !!df.psy, minusD: !!df.md, halfD: !!df.hd, apw: !!df.apw, minusHit: false, cover: false};
    const tk = E.kwSet(dT.kw); t.tkws = tk;
    const sit = {half: true, charged: true, stat: true}; const ph = $('qP').value;
    const lines = loadoutProfiles(dA, alive(A), ph, tk).map((x) => {
      const cands = (x.pick || [x.rec]).map((r) => E.baseProfile(r, tk));
      const p = cands.reduce((a, b) => (E.ev(b, t, sit) > E.ev(a, t, sit) ? b : a));
      return {p, count: x.count, name: p.name};
    });
    if (!lines.length) { $('qRes').innerHTML = `<p class="note">No ${ph === 'fight' ? 'melee' : 'ranged'} weapons.</p>`; return; }
    const r = E.simulate(lines, t, sit, 8000);
    const pc = (x) => (x * 100).toFixed(1) + '%';
    $('qRes').innerHTML = `<div class="qgrid"><div><div class="mut">Average damage</div><div class="qv">${r.avgD.toFixed(1)}</div></div><div><div class="mut">Models slain</div><div class="qv">${r.avgS.toFixed(1)}<span class="mut"> of ${t.N}</span></div></div><div><div class="mut">Wipe the unit</div><div class="qv">${pc(r.kill)}</div></div></div>
      <p class="note">${lines.map((l) => `${l.count}× ${esc(l.name)}`).join(', ')}</p>`;
  };
  ['qA', 'qP', 'qT'].forEach((id) => $(id).addEventListener('change', run));
  $('qClose').onclick = () => { $('modal').hidden = true; };
  $('qFull').onclick = () => {
    const A = me.units.find((u) => u.id === $('qA').value), T = foe.units.find((u) => u.id === $('qT').value);
    if (!A || !A.ds) { toast('Match the attacker to a datasheet first'); return; }
    const lead = me.units.find((u) => u.attach === A.id);
    try { localStorage.setItem('dataslate-handoff', JSON.stringify({fac: A.fac, unit: A.ds, leader: lead && lead.ds && lead.fac === A.fac ? lead.ds : '', phase: $('qP').value, tfac: T && T.fac, tunit: T && T.ds, tmodels: T ? alive(T) : 0, models: alive(A), detachment: me.detachment})); } catch (e) {}
    save(); flush(); location.href = 'calc.html';
  };
  run();
}

/* ---------------- tick ---------------- */
function startTick() { stopTick(); tick = setInterval(() => { if (!G) return; document.querySelectorAll('[data-clock]').forEach((el) => { el.textContent = fmtClock(clockVal(+el.dataset.clock)); }); }, 1000); }
function stopTick() { if (tick) clearInterval(tick); tick = null; }

/* ---------------- events ---------------- */
function bind() {
  $('navGames').onclick = () => { if (G && G.started && !G.ended) { clockStop(); save(); } renderGames(); };
  $('navNew').onclick = $('newGame').onclick = () => { G = newGame(); games[G.id] = G; undoStack = []; renderSetup(); };
  $('gameList').addEventListener('click', async (e) => {
    const o = e.target.closest('[data-open]'), d = e.target.closest('[data-del]');
    if (o) { G = games[o.dataset.open]; undoStack = []; armyTab = 0; G.ended ? renderEnd() : G.started ? renderBattle() : renderSetup(); }
    if (d) {
      if (d.dataset.armed) { await deleteGame(d.dataset.del); renderGames(); }
      else { d.dataset.armed = '1'; d.textContent = 'Tap again to delete'; setTimeout(() => { if (d.isConnected) { delete d.dataset.armed; d.textContent = 'Delete'; } }, 3000); }
    }
  });
  $('backup').onclick = () => {
    const blob = new Blob([JSON.stringify({kind: 'dataslate-backup', at: Date.now(), games: Object.values(games)})], {type: 'application/json'});
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `dataslate-games-${new Date().toLocaleDateString().replace(/\//g, '-')}.json`;
    document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  };
  $('restore').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    try { const d = JSON.parse(await f.text()); const gs = (d && d.games) || []; let n = 0;
      for (const g of gs) if (g && g.kind === 'game' && g.id && (!games[g.id] || (games[g.id].updated || 0) < (g.updated || 0))) { games[g.id] = g; localPut(g); n++; }
      toast(`Restored ${n} game${n === 1 ? '' : 's'}`); renderGames(); }
    catch (err) { toast('That isn’t a Dataslate backup file'); }
    e.target.value = '';
  });
  // setup
  for (const [id, k] of [['gName', 'name'], ['gMission', 'mission'], ['gDeploy', 'deploy']]) $(id).addEventListener('input', (e) => { G[k] = e.target.value; save(); });
  $('gLimit').addEventListener('input', (e) => { G.limit = +e.target.value || 0; save(); });
  $('gFirst').addEventListener('change', (e) => { G.first = +e.target.value; save(); });
  $('setupPlayers').addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.pname) { G.players[+t.dataset.pname].name = t.value; save(); }
    if (t.dataset.pdet) { G.players[+t.dataset.pdet].detachment = t.value; save(); }
    if (t.dataset.plist) { G.players[+t.dataset.plist].listText = t.value; save(); }
  });
  $('setupPlayers').addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.pfac !== undefined) { G.players[+t.dataset.pfac].faction = t.value; save(); renderSetup(); }
    if (t.dataset.models) { const [i, ui] = t.dataset.models.split(':').map(Number); const u = G.players[i].units[ui]; u.models = Math.max(1, +t.value || 1); u.left = u.models * u.W; save(); }
    if (t.dataset.match) { const [i, ui] = t.dataset.match.split(':').map(Number); const u = G.players[i].units[ui]; const d = ds(G.players[i].faction, t.value); if (d) { Object.assign(u, {ds: d.n, name: d.n, fac: d.f, W: dsW(d)}); u.left = u.models * u.W; } save(); renderSetup(); }
    if (t.dataset.saved) { const i = +t.dataset.saved; const n = applyList(G.players[i], window.Lists.get(t.value)); save(); renderSetup(); const m = document.querySelector(`[data-pmsg="${i}"]`); if (m) m.textContent = `Loaded ${n} units from your list.`; }
    if (t.dataset.add) { const i = +t.dataset.add; const d = ds(G.players[i].faction, t.value); if (d) { const m = minModels(d); G.players[i].units.push(makeUnit({name: d.n, fac: d.f, models: m, pts: d.p?.[0]?.[1] || 0})); save(); renderSetup(); } }
  });
  $('setupPlayers').addEventListener('click', async (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.import !== undefined) {
      const i = +t.dataset.import; const p = G.players[i]; const r = parseList(p.listText || '');
      const msg = document.querySelector(`[data-pmsg="${i}"]`);
      if (!r.units.length) { msg.textContent = 'No units found. Check the list has points next to each unit, or try Read it with Claude.'; return; }
      if (r.fac) p.faction = r.fac; if (r.det) p.detachment = r.det;
      p.units = r.units.map(makeUnit); r.units.forEach((x, k) => { if (x.ledBy != null && p.units[x.ledBy]) p.units[x.ledBy].attach = p.units[k].id; }); save(); renderSetup();
      const bad = r.units.filter((u) => !u.name).length;
      document.querySelector(`[data-pmsg="${i}"]`).textContent = `Imported ${r.units.length} units${bad ? `, ${bad} need matching to a datasheet below` : ''}.`;
    }
    if (t.dataset.claude !== undefined) {
      const i = +t.dataset.claude; const p = G.players[i]; const msg = document.querySelector(`[data-pmsg="${i}"]`);
      msg.textContent = 'Claude is reading the list…'; t.disabled = true;
      try { const r = await parseWithClaude(p.listText || '', p.faction || detectFaction((p.listText || '').split('\n'))); if (r.fac) p.faction = r.fac; if (r.det) p.detachment = r.det; p.units = r.units.map(makeUnit); save(); renderSetup(); document.querySelector(`[data-pmsg="${i}"]`).textContent = `Claude found ${r.units.length} units. Check them below.`; }
      catch (err) { msg.textContent = err && err.code === 'rate_limited' ? 'Claude is busy. Try again in a minute.' : 'Claude couldn’t read that list. Use Import list or add units by hand.'; t.disabled = false; }
    }
    if (t.dataset.rm) { const [i, ui] = t.dataset.rm.split(':').map(Number); G.players[i].units.splice(ui, 1); save(); renderSetup(); }
  });
  $('cancelSetup').onclick = () => { if (!G.started && !G.players.some((p) => p.units.length)) { delete games[G.id]; localDel(G.id); } renderGames(); };
  $('startGame').onclick = () => {
    if (!G.started) { G.started = true; G.round = 1; G.half = 0; G.phase = 0; G.players.forEach((p) => { p.cp = G.cpAuto ? 1 : 0; }); log(`Battle started. ${G.players[G.first].name} goes first.`); }
    save(); armyTab = activeP(); renderBattle();
  };
  // battle
  $('board').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'nextPhase') nextPhase();
    else if (b.id === 'clockBtn') { G.clockOn ? clockStop() : clockStart(); save(); renderBoard(); }
    else if (b.id === 'undoBtn') { if (undoStack.length) { undo(); toast('Undone'); } else toast('Nothing to undo'); }
    else if (b.dataset.cp) { const [i, d] = b.dataset.cp.split(':').map(Number); const p = G.players[i]; if (p.cp + d < 0) return; snap(); p.cp += d; log(`${p.name} ${d > 0 ? 'gained' : 'spent'} 1 CP (${p.cp} left)`, i); save(); renderBoard(); refreshLog(); }
  });
  $('battleBody').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.tab) { armyTab = +b.dataset.tab; renderBattle(); return; }
    if (b.dataset.vp) { const [i, k, r, d] = b.dataset.vp.split(':'); const p = G.players[+i]; const v = p.vp[k][+r] + +d; if (v < 0) return; snap(); p.vp[k][+r] = v; log(`${p.name} ${+d > 0 ? 'scored' : 'lost'} 1 ${k === 'p' ? 'primary' : 'secondary'} VP (round ${+r + 1})`, +i); save(); renderBattle(); return; }
    if (b.dataset.vpo) { const [i, d] = b.dataset.vpo.split(':').map(Number); const p = G.players[i]; if ((p.vp.o || 0) + d < 0) return; snap(); p.vp.o = (p.vp.o || 0) + d; save(); renderBattle(); return; }
    if (b.id === 'endNow') { if (b.dataset.armed) endGame(); else { b.dataset.armed = '1'; b.textContent = 'Tap again to end'; } return; }
    if (b.id === 'editSetup') { renderSetup(); return; }
    const card = b.closest('[data-u]'); if (!card) return;
    const [pi, id] = card.dataset.u.split(':'); const p = G.players[+pi]; const u = p.units.find((x) => x.id === id); if (!u) return;
    if (b.dataset.calc !== undefined) { openCalc(+pi, u.id); return; }
    snap();
    if (b.dataset.w) {
      const d = +b.dataset.w; const was = alive(u);
      u.left = Math.max(0, Math.min(u.models * u.W, u.left + (d === -u.W ? -(u.left - (alive(u) - 1) * u.W || u.W) : d)));
      if (u.left === 0 && !u.dead) { u.dead = true; log(`${u.name} destroyed (${p.name})`, +pi); toast(`${u.name} destroyed`, true); }
      else if (alive(u) < was) log(`${u.name} lost a model (${alive(u)} left)`, +pi);
      if (u.left > 0) u.dead = false;
    }
    if (b.dataset.tog === 'shock') { u.shock = !u.shock; log(`${u.name} ${u.shock ? 'is battle-shocked' : 'recovered from battle-shock'}`, +pi); }
    if (b.dataset.tog === 'dead') { u.dead = !u.dead; if (u.dead) { u.left = 0; log(`${u.name} destroyed (${p.name})`, +pi); } else { u.left = u.models * u.W; log(`${u.name} restored`, +pi); } }
    save(); renderBattle();
  });
  $('battleBody').addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'cpAuto') { G.cpAuto = t.checked; save(); return; }
    if (t.dataset.attach !== undefined) { const card = t.closest('[data-u]'); const [pi, id] = card.dataset.u.split(':'); const u = G.players[+pi].units.find((x) => x.id === id); u.attach = t.value; save(); renderBattle(); }
  });
  $('modal').addEventListener('click', (e) => { if (e.target.id === 'modal') $('modal').hidden = true; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('modal').hidden = true; });
  window.addEventListener('pagehide', () => { if (G) { localPut(G); flush(); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden && G) { localPut(G); flush(); } });
}
function refreshLog() { const ol = document.querySelector('.log'); if (ol) ol.innerHTML = G.log.slice().reverse().slice(0, 80).map((l) => `<li><span class="mut">R${l.r} ${PH_SHORT[l.ph]}</span> ${esc(l.text)}</li>`).join(''); }

/* ---------------- boot ---------------- */
async function boot() {
  $('gameList').innerHTML = '<div class="empty" id="bootMsg">Loading datasheets…</div>';
  show('vGames');
  $('housekeeping').hidden = true;
  try { DATA = await window.DataStore.ensure($('gameList')); }
  catch (e) { $('gameList').innerHTML = '<div class="empty">Couldn’t open this device’s storage. Check the browser isn’t in private mode, then reopen the app.</div>'; return; }
  $('housekeeping').hidden = false;
  $('dataNote').textContent = `Datasheets loaded: ${DATA.units.length} units (dataset ${window.DataStore.label(DATA.v)}).`;
  for (const u of DATA.units) { (byFac[u.f] ||= []).push(u); if (!byName.has(norm(u.n))) byName.set(norm(u.n), u); }
  bind();
  await loadGames(); renderGames();
  let ng = null; try { ng = localStorage.getItem('dataslate-newgame'); localStorage.removeItem('dataslate-newgame'); } catch (e) {}
  const nl = ng && window.Lists ? window.Lists.get(ng) : null;
  if (nl) { G = newGame(); games[G.id] = G; undoStack = []; G.limit = nl.limit; applyList(G.players[0], nl); G.name = nl.name || ''; save(); renderSetup(); const m = document.querySelector('[data-pmsg="0"]'); if (m) m.textContent = `Loaded ${G.players[0].units.length} units from your list. Add your opponent’s list, then start.`; }
  // capabilities light up later
  (async () => {
    try {
      const [d, us, sm] = await Promise.all([window.claude?.use?.('db'), window.claude?.use?.('user'), window.claude?.use?.('sample')]);
      sample = sm || null;
      if (d && us) { const id = await us.id(); if (id) { db = d; uid = id; await loadGames(); if (!$('vGames').hidden) renderGames(); if (!$('vSetup').hidden) renderSetup(); } }
      else $('storeNote').textContent = '';
    } catch (e) {}
  })();
}
boot();
}
