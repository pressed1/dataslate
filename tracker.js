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

/* ---------------- list import (listparse.js) ---------------- */
let LP = null;
const parseList = (text) => LP.parseList(text);
const detectFaction = (lines) => LP.detectFaction(lines);
const matchUnit = (text, fac) => LP.matchUnit(text, fac);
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
  p.faction = list.fac; p.detachment = list.dets.join(' + '); p.listText = X.toText(DATA, list); p.listName = list.name || '';
  const fdp = X.dispOf ? X.dispOf(DATA, list) : ''; if (fdp) p.disp = fdp;
  const ids = {};
  p.units = list.units.map((e) => { const u = makeUnit({name: e.n, fac: list.fac, pts: X.entryPts(DATA, list, e), models: X.entryModels(DATA, list, e), enh: e.enh, warlord: e.warlord, gear: X.wargear(DATA, list, e)}); ids[e.id] = u.id; return u; });
  list.units.forEach((e, i) => { if (e.lead && ids[e.lead]) p.units[i].attach = ids[e.lead]; });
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
  show('vGames'); stopTick(); wake(false);
  $('recordBox').innerHTML = recordHTML();
  const list = Object.values(games).sort((a, b) => (b.updated || 0) - (a.updated || 0));
  if (!list.length) { $('gameList').innerHTML = '<div class="empty">No games yet. Start one with New game, then paste both army lists.</div>'; return; }
  $('gameList').innerHTML = list.map((g) => {
    const [a, b] = g.players; const st = g.ended ? 'Finished' : g.started ? `Round ${g.round}, ${PHASES[g.phase]}` : 'Setting up';
    const ev = g.eventId ? evAll()[g.eventId] : null; const rs = resultOf(g);
    return `<div class="card gcard"><div class="mut">${esc(g.name || 'Game')}${ev ? ' · ' + esc(ev.name) : ''} · ${new Date(g.created).toLocaleDateString()} · ${esc(st)}${rs ? ` <span class="res r${rs}">${rs}</span>` : ''}</div>
      <div class="gscore"><span>${esc(a.name)}</span><b>${vpTotal(a)}</b></div><div class="gscore"><span>${esc(b.name)}</span><b>${vpTotal(b)}</b></div>
      <div class="row"><button class="btn pri sm" data-open="${esc(g.id)}" type="button">${g.ended ? 'View' : 'Continue'}</button><button class="btn ghost sm" data-del="${esc(g.id)}" type="button">Delete</button></div></div>`;
  }).join('');
}
function renderEventPick() {
  if ($('gLayout')) $('gLayout').value = G.layout || 'A';
  const evs = Object.values(evAll()).sort((a, b) => (b.created || 0) - (a.created || 0));
  $('gEvent').innerHTML = `<option value="">No event</option>${evs.map((e) => `<option value="${esc(e.id)}"${e.id === G.eventId ? ' selected' : ''}>${esc(e.name)}</option>`).join('')}<option value="__new">+ New event…</option>`;
  $('gMe').innerHTML = G.players.map((p, i) => `<option value="${i}"${i === (G.me || 0) ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
}
function newEventPrompt() {
  const name = (prompt('Event name (e.g. Local GT)') || '').trim(); if (!name) return null;
  const ev = {id: 'e' + uidGen(), name, date: new Date().toLocaleDateString(), created: Date.now()}; evPut(ev); return ev;
}
function renderSetup() {
  show('vSetup'); stopTick(); wake(false);
  renderEventPick();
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
      ${DATA.mis ? `<div class="row" style="margin-top:10px"><label class="f" style="flex:1 1 160px">Primary disposition<select data-pdisp="${i}"><option value="">Pick…</option>${DATA.mis.disp.map((d) => `<option${d === p.disp ? ' selected' : ''}>${esc(d)}</option>`).join('')}</select></label>
        <label class="f" style="flex:1 1 140px">Secondaries<select data-psm="${i}"><option value="tactical"${secState(p).mode === 'tactical' ? ' selected' : ''}>Tactical</option><option value="fixed"${secState(p).mode === 'fixed' ? ' selected' : ''}>Fixed</option></select></label></div>` : ''}
      <label class="f" style="margin-top:10px">Army list<textarea data-plist="${i}" placeholder="Paste the text export from the Warhammer app, New Recruit or another list builder">${esc(p.listText)}</textarea></label>
      ${savedLists.length ? `<label class="f" style="margin-top:10px">Use a saved list<select data-saved="${i}"><option value="">Pick one of your lists…</option>${savedLists.map((l) => `<option value="${esc(l.id)}">${esc(l.name || 'Untitled list')} · ${esc(l.fac)}</option>`).join('')}</select></label>` : ''}
      <div class="row" style="margin-top:8px"><button class="btn pri sm" data-import="${i}" type="button">Import list</button>${sample ? `<button class="btn sm" data-claude="${i}" type="button">Read it with Claude</button>` : ''}
      <select class="btn sm" data-add="${i}" aria-label="Add a unit by hand"><option value="">Add a unit…</option>${(byFac[p.faction] || []).slice().sort((x, y) => x.n.localeCompare(y.n)).map((d) => `<option>${esc(d.n)}</option>`).join('')}</select></div>
      <p class="note" data-pmsg="${i}"></p>
      <div class="row" style="justify-content:space-between;margin-top:10px"><span class="ptotal">${total} pts</span><span class="mut">${p.units.length} units${total > G.limit ? ' · over the limit' : ''}</span></div>
      <div class="preview">${pv || '<p class="note">No units yet.</p>'}</div></div>`;
  }).join('');
  renderChecklist();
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
    ${gxBadges(u)}
    <div class="wbar" aria-hidden="true"><i style="width:${pct.toFixed(1)}%"></i></div>
    <div class="ub"><span class="mut wl">${Math.max(0, u.left)} of ${u.models * u.W} wounds${half ? ' · <b class="warnt">below half</b>' : ''}</span>
      <div class="row">
        <button class="btn sm" data-w="-1" type="button" aria-label="Lose a wound">−1</button>
        <button class="btn sm" data-w="-${u.W}" type="button" aria-label="Lose a model">−model</button>
        <button class="btn sm" data-w="1" type="button" aria-label="Heal a wound">+1</button>
        <button class="btn sm${u.shock ? ' pri' : ''}" data-tog="shock" type="button" aria-pressed="${u.shock}">Shocked</button>
        <button class="btn sm${u.dead ? ' pri' : ''}" data-tog="dead" type="button" aria-pressed="${u.dead}">${u.dead ? 'Destroyed' : 'Destroy'}</button>
        <button class="btn sm" data-calc type="button">Damage check</button>
        <button class="btn sm" data-best type="button">Best attacker</button>
        <button class="btn sm" data-sheet type="button">Datasheet</button>
      </div></div>
    <details class="ud"><summary>Weapons, notes and attach</summary>
      ${d ? `<div class="wtab">${d.w.map((w) => `<div><b>${esc(w.n)}</b> <span class="mut">${w.m ? 'Melee' : esc(w.r)} · A${esc(w.A)} ${w.k ? w.k + '+' : '—'} S${esc(w.S)} AP${esc(w.AP)} D${esc(w.D)}${w.kw ? ' · ' + window.Keywords.html(w.kw) : ''}</span></div>`).join('')}</div>` : '<p class="note">Not matched to a datasheet.</p>'}
      ${u.gear?.length ? `<p class="note">From the list: ${esc(u.gear.join(', '))}</p>` : ''}
      <label class="f" style="margin-top:8px">Leading<select data-attach><option value="">Not attached</option>${others.map((o) => `<option value="${esc(o.id)}"${o.id === u.attach ? ' selected' : ''}>${esc(o.name)}</option>`).join('')}</select></label>
    </details></div>`;
}
function renderBattle() {
  show('vBattle'); renderBoard(); startTick(); wake(!G.ended);
  const p0 = G.players[0], p1 = G.players[1];
  const army = (pi) => {
    const p = G.players[pi]; const units = p.units; const lost = units.filter((u) => u.dead).reduce((z, u) => z + u.pts, 0);
    return `<div class="army${armyTab === pi ? ' show' : ''}"><div class="ah"><h2>${esc(p.name)}</h2><span class="mut">${esc(p.faction)}${p.detachment ? ' · ' + esc(p.detachment) : ''} · ${lost} pts destroyed</span></div>
      ${units.map((u) => unitCard(u, pi)).join('') || '<p class="note">No units imported.</p>'}</div>`;
  };
  const scoreRows = [0, 1, 2, 3, 4].map((r) => `<tr${r + 1 === G.round && !G.ended ? ' class="now"' : ''}><th>R${r + 1}</th>${[0, 1].map((pi) => ['p', 's'].map((k) => `<td><span class="step"><button type="button" data-vp="${pi}:${k}:${r}:-1" aria-label="minus">−</button><b>${G.players[pi].vp[k][r]}</b><button type="button" data-vp="${pi}:${k}:${r}:1" aria-label="plus">+</button></span></td>`).join('')).join('')}</tr>`).join('');
  const shockList = G.players[activeP()].units.filter(belowHalf).map((u) => u.name);
  $('battleBody').innerHTML = `
    ${phasePanel()}
    <div class="seg" role="tablist"><button type="button" data-tab="0" aria-pressed="${armyTab === 0}">${esc(p0.name)}</button><button type="button" data-tab="1" aria-pressed="${armyTab === 1}">${esc(p1.name)}</button></div>
    <div class="armies">${army(0)}${army(1)}</div>
    ${missionsCard() ? `<div style="margin-top:16px">${missionsCard()}</div>` : ''}
    <div class="grid2" style="margin-top:16px">
      <div class="card"><h2>Victory points</h2><div class="scroll"><table class="score"><thead><tr><th></th><th colspan="2">${esc(p0.name)}</th><th colspan="2">${esc(p1.name)}</th></tr><tr><th></th><th>Primary</th><th>Secondary</th><th>Primary</th><th>Secondary</th></tr></thead>
        <tbody>${scoreRows}<tr><th>Other</th>${[0, 1].map((pi) => `<td colspan="2"><span class="step"><button type="button" data-vpo="${pi}:-1" aria-label="minus">−</button><b>${G.players[pi].vp.o || 0}</b><button type="button" data-vpo="${pi}:1" aria-label="plus">+</button></span> <span class="mut">painted army, bonuses</span></td>`).join('')}</tr>
        <tr class="tot"><th>Total</th><td colspan="2">${vpTotal(p0)}</td><td colspan="2">${vpTotal(p1)}</td></tr></tbody></table></div>
        <div class="row" style="margin-top:10px"><label class="chip"><input type="checkbox" id="cpAuto"${G.cpAuto ? ' checked' : ''}> Both players gain 1 CP each Command phase</label><label class="chip"><input type="checkbox" id="keepAwake"${wakePref() ? ' checked' : ''}> Keep screen on during games</label></div>
        <div class="row" style="margin-top:6px"><button class="btn sm" id="endNow" type="button">End game now</button><button class="btn sm" id="editSetup" type="button">Edit armies</button>${DATA.maps ? '<button class="btn sm" type="button" data-map>Deployment map</button>' : ''}</div>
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
  show('vEnd'); stopTick(); wake(false);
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
function openCalc(pi, uidv, tid, phase) {
  const me = G.players[pi], foe = G.players[1 - pi];
  const sheet = $('sheet');
  const opts = (arr, sel) => arr.map((u) => `<option value="${esc(u.id)}"${u.id === sel ? ' selected' : ''}>${esc(u.name)}${u.dead ? ' (destroyed)' : ''}</option>`).join('');
  const foes = foe.units.filter((u) => !u.dead);
  sheet.innerHTML = `<h2>Damage check</h2><div class="row"><label class="f" style="flex:1 1 200px">Attacker<select id="qA">${opts(me.units, uidv)}</select></label>
    <label class="f" style="flex:1 1 140px">Phase<select id="qP"><option value="shoot">Shooting</option><option value="fight"${(phase ? phase === 'fight' : G.phase === 4) ? ' selected' : ''}>Fight</option></select></label>
    <label class="f" style="flex:1 1 200px">Target<select id="qT">${opts(foes, tid || foes[0]?.id)}</select></label></div>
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

/* ---------------- stratagems, missions, reminders ---------------- */
const splitDets = (s) => String(s || '').split(/\s*\+\s*/).filter(Boolean);
function stratsFor(p) {
  const F = DATA.fac[p.faction]; if (!F) return [];
  const names = splitDets(p.detachment);
  return F.dets.filter((d) => names.includes(d.n)).flatMap((d) => (d.sx || []).map((x) => Object.assign({det: d.n}, x)));
}
function stratsNow(pi) {
  const mine = pi === activeP();
  return stratsFor(G.players[pi]).filter((x) => (x.ph || []).includes(G.phase) && (x.who || ['b']).some((w) => w === 'b' || (w === 'y') === mine));
}
const phaseKey = () => `${G.round}.${G.half}.${G.phase}`;
function usedNow(pi) { return ((G.used || {})[phaseKey()] || {})[pi] || []; }
function useStrat(pi, name, cp) {
  const p = G.players[pi];
  if (p.cp < cp) { toast(`${p.name} needs ${cp} CP for ${name}`); return; }
  snap(); p.cp -= cp;
  const k = phaseKey(); G.used = G.used || {}; G.used[k] = G.used[k] || {}; (G.used[k][pi] = G.used[k][pi] || []).push(name);
  log(`${p.name} used ${name}${cp ? ` (−${cp} CP, ${p.cp} left)` : ''}`, pi);
  save(); renderBattle(); toast(`${name}${cp ? `: −${cp} CP` : ''}`, true);
}
const PH_COL = ['ph-cmd', 'ph-move', 'ph-shoot', 'ph-chg', 'ph-fight'];
function phaseDots(x) { const ps = (x.ph || []).length ? x.ph : []; return `<span class="phd" aria-label="${ps.length ? ps.map((p) => PHASES[p]).join(', ') + ' phase' : 'Other timing'}">${ps.length ? ps.map((p) => `<i class="${PH_COL[p]}" title="${PHASES[p]}"></i>`).join('') : '<i class="ph-other" title="Other timing"></i>'}</span>`; }
const phaseKeyHTML = () => `<div class="phkey" aria-hidden="true">${PHASES.map((n, i) => `<span><i class="${PH_COL[i]}"></i>${n}</span>`).join('')}</div>`;
function stratRow(x, pi) {
  const used = usedNow(pi).includes(x.n); const can = G.players[pi].cp >= x.cp;
  return `<details class="strat${used ? ' used' : ''}"><summary>${phaseDots(x)}<span class="sn">${esc(x.n)}</span>${used ? '<span class="tag">used</span>' : ''}<span class="cpb">${x.cp} CP</span></summary>
    <div class="sd"><div class="mut">${x.ty ? esc(x.ty) + ' · ' : ''}${esc(x.det)}</div>
    <p><b>When:</b> ${esc(x.w)}</p>${x.tg ? `<p><b>Target:</b> ${esc(x.tg)}</p>` : ''}${x.e ? `<p><b>Effect:</b> ${esc(x.e)}</p>` : ''}
    <button class="btn sm pri" type="button" data-strat="${pi}" data-sn="${esc(x.n)}" data-scp="${x.cp}"${can ? '' : ' disabled'}>${can ? `Use${x.cp ? ` (−${x.cp} CP)` : ''}` : `Needs ${x.cp} CP`}</button></div></details>`;
}
/* primary mission for a player from both dispositions */
function primaryFor(pi) {
  const M = DATA.mis; if (!M) return null;
  const a = G.players[pi].disp, b = G.players[1 - pi].disp; if (!a || !b) return null;
  return (M.matrix[a] || {})[b] || null;
}
/* does a scoring note like "R2+ (Cmd phase)" or "End of your turn" apply right now? */
function timingNow(when, pi) {
  const w = String(when || '').toLowerCase(); const r = G.round;
  let okR = true; const m = w.match(/r(\d)\s*(?:[–-]\s*(\d)|(\+))?/);
  if (m) { const a = +m[1]; const b = m[2] ? +m[2] : m[3] ? 5 : a; okR = r >= a && r <= b; }
  const mine = pi === activeP();
  if (/cmd|command/.test(w) && G.phase === 0 && (mine || /either|any/.test(w))) return okR;
  if (/end of (your|either player|the|each)|end of turn/.test(w) && G.phase === 4 && (mine || /either|each|the battle round/.test(w))) return okR;
  if (/end of (your opponent|the opponent)/.test(w) && G.phase === 4 && !mine) return okR;
  return false;
}
const vpNum = (v) => parseInt(String(v).replace(/[^0-9-]/g, ''), 10) || 0;
function secState(p) { if (!p.sec) p.sec = {mode: 'tactical', hand: [], done: [], gone: []}; return p.sec; }
const cardBy = (n) => (DATA.mis?.cards || []).find((c) => c.name === n);
function tierOf(card, mode) { const ts = card.score || []; return ts.find((t) => String(t.mode || '').toLowerCase() === mode) || ts[0]; }
function reminders() {
  const ap = activeP(), A = G.players[ap], out = [];
  if (G.phase === 0) {
    if (G.cpAuto) out.push('Both players gain 1 CP (added automatically).');
    const sh = A.units.filter(belowHalf).map((u) => u.name); if (sh.length) out.push(`<b>Battle-shock tests</b> for ${esc(A.name)}: ${esc(sh.join(', '))}`);
    const sk = A.units.filter((u) => u.shock && !u.dead).map((u) => u.name); if (sk.length) out.push(`Battle-shocked now: ${esc(sk.join(', '))}`);
  }
  for (const pi of [0, 1]) {
    const pm = primaryFor(pi); const p = G.players[pi];
    if (pm) for (const s of pm.score || []) if (timingNow(s.when, pi)) out.push(`<b>Primary</b> for ${esc(p.name)} (${esc(pm.mission)}): ${esc(s.when)}`);
    if (DATA.mis) { const st = secState(p); for (const n of st.hand) { const c = cardBy(n); const t = c && tierOf(c, st.mode); if (t && timingNow(t.when, pi)) out.push(`<b>Secondary</b> for ${esc(p.name)}: ${esc(n)} (${esc(t.when)})`); } }
  }
  if (G.phase === 4) out.push('End of turn next: check primary and secondary scoring before you tap Next.');
  return out;
}
function phasePanel() {
  if (G.ended) return '';
  const ap = activeP(); const rem = reminders();
  const block = (pi, label) => { const xs = stratsNow(pi); return `<div class="sblock"><h3>${esc(G.players[pi].name)} <span class="mut">${label} · ${G.players[pi].cp} CP</span></h3>${xs.length ? xs.map((x) => stratRow(x, pi)).join('') : `<p class="note">${G.players[pi].detachment ? 'No detachment stratagems for this phase.' : 'No detachment set for this player.'}</p>`}</div>`; };
  return `<div class="card phase"><div class="row" style="justify-content:space-between;align-items:flex-start;flex-wrap:nowrap"><h2>${esc(PHASES[G.phase])} phase <span class="mut">· ${esc(G.players[ap].name)}’s turn</span></h2>${DATA.maps ? '<button class="btn sm" type="button" data-map>Map</button>' : ''}</div>
    ${rem.length ? `<ul class="rem">${rem.map((r) => `<li>${r}</li>`).join('')}</ul>` : ''}
    ${gxPanel()}
    <details class="sgroup" open><summary>Stratagems you can use now</summary><div class="grid2 sgrid">${block(ap, 'active player')}${block(1 - ap, 'opponent')}</div>
    ${phaseKeyHTML()}<p class="note">Detachment stratagems only; core stratagems aren’t in the datasheets.</p></details></div>`;
}
function missionsCard() {
  if (!DATA.mis) return '';
  const col = (pi) => {
    const p = G.players[pi]; const pm = primaryFor(pi); const st = secState(p);
    const prim = pm ? `<div class="mh"><b>${esc(pm.mission)}</b> <span class="mut">primary</span></div>` + (pm.score || []).map((s, si) => `<div class="msc"><div class="mut">${esc(s.when)}</div>${(s.items || []).map((it, ii) => `<button class="vpbtn" type="button" data-pvp="${pi}:${si}:${ii}"><b>${esc(String(it.vp).startsWith('+') ? it.vp : '+' + it.vp)}</b><span>${esc(it.text)}</span></button>`).join('')}</div>`).join('')
      : `<p class="note">Pick both players’ primary dispositions under Edit armies to see this player’s primary mission.</p>`;
    const deck = DATA.mis.cards.filter((c) => !st.hand.includes(c.name) && !st.done.includes(c.name) && !st.gone.includes(c.name) && (st.mode !== 'fixed' || (c.score || []).some((t) => /fixed/i.test(t.mode))));
    const hand = st.hand.map((n) => { const c = cardBy(n); const t = c && tierOf(c, st.mode); if (!c) return '';
      return `<div class="scard"><div class="row" style="justify-content:space-between"><b>${esc(n)}</b><button class="btn sm ghost" type="button" data-sdis="${pi}" data-card="${esc(n)}">${st.mode === 'fixed' ? 'Remove' : 'Discard'}</button></div>
        ${t ? `<div class="mut">${esc(t.when)}${t.max ? ` · max ${esc(t.max)}` : ''}</div>${(t.items || []).map((it, ii) => `<button class="vpbtn" type="button" data-svp="${pi}" data-card="${esc(n)}" data-ii="${ii}"><b>${esc(String(it.vp).startsWith('+') ? it.vp : '+' + it.vp)}</b><span>${esc(it.text)}</span></button>`).join('')}` : ''}
        ${c.whenDrawn ? `<p class="note">${esc(c.whenDrawn)}</p>` : ''}</div>`; }).join('');
    return `<div class="mcol"><h3>${esc(p.name)}</h3>${prim}
      <div class="mh" style="margin-top:12px"><b>Secondaries</b> <select data-smode="${pi}" aria-label="Secondary mode"><option value="tactical"${st.mode === 'tactical' ? ' selected' : ''}>Tactical</option><option value="fixed"${st.mode === 'fixed' ? ' selected' : ''}>Fixed</option></select></div>
      ${hand || '<p class="note">No cards in hand.</p>'}
      <div class="row" style="margin-top:8px">${st.mode === 'tactical' ? `<button class="btn sm" type="button" data-sdraw="${pi}"${deck.length ? '' : ' disabled'}>Draw a card</button>` : ''}
        <select class="btn sm" data-sadd="${pi}" aria-label="Add a secondary"><option value="">${st.mode === 'fixed' ? 'Choose a fixed secondary…' : 'Add a specific card…'}</option>${deck.map((c) => `<option>${esc(c.name)}</option>`).join('')}</select></div>
      ${st.done.length || st.gone.length ? `<p class="note">Scored: ${esc(st.done.join(', ') || 'none')}${st.gone.length ? ` · Discarded: ${esc(st.gone.join(', '))}` : ''}</p>` : ''}</div>`;
  };
  return `<div class="card"><h2>Missions</h2><div class="grid2">${col(0)}${col(1)}</div><p class="note">Tapping a score adds it to this round’s VP. Tap again for each objective or unit it counts.</p></div>`;
}
function addVP(pi, kind, n, why) {
  const p = G.players[pi]; const r = Math.max(0, Math.min(4, G.round - 1));
  snap(); p.vp[kind][r] = Math.max(0, p.vp[kind][r] + n);
  log(`${p.name} scored ${n} ${kind === 'p' ? 'primary' : 'secondary'} VP: ${why}`, pi); save(); renderBattle(); renderBoard(); toast(`+${n} VP · ${p.name}`, true);
}

/* ---------------- keep screen on ---------------- */
let wakeLock = null, wantWake = false;
const wakePref = () => { try { return localStorage.getItem('ds-wake') !== '0'; } catch (e) { return true; } };
async function wake(on) {
  wantWake = !!on && wakePref();
  try {
    if (wantWake && !wakeLock && 'wakeLock' in navigator && !document.hidden) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); }
    else if (!wantWake && wakeLock) { const w = wakeLock; wakeLock = null; await w.release(); }
  } catch (e) { wakeLock = null; }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && wantWake) wake(true); });

/* ---------------- targets, best attacker, datasheet card ---------------- */
function targetOf(T, dT) {
  const st = dT.st || {}; const df = dT.df || {};
  const t = {N: Math.max(1, alive(T)), T: parseInt(st.T, 10) || 4, Sv: parseInt(st.SV, 10) || 7, Inv: df.inv || 7, W: T.W, Fnp: df.fnp || 7, FnpM: df.fnpm || 7, shield: !!df.sh, psy: !!df.psy, minusD: !!df.md, halfD: !!df.hd, apw: !!df.apw, minusHit: false, cover: false};
  t.tkws = E.kwSet(dT.kw); return t;
}
const SIT = {half: true, charged: true, stat: true};
function profLines(dA, A, ph, t) {
  return loadoutProfiles(dA, alive(A), ph, t.tkws).map((x) => {
    const cands = (x.pick || [x.rec]).map((r) => E.baseProfile(r, t.tkws));
    const p = cands.reduce((a, b) => (E.ev(b, t, SIT) > E.ev(a, t, SIT) ? b : a));
    return {p, count: x.count, name: p.name};
  });
}
function openBest(pi, id) {
  const T = G.players[pi].units.find((u) => u.id === id); const dT = T && ds(T.fac, T.ds); const ai = 1 - pi; const me = G.players[ai];
  if (!dT) { toast('Match this unit to a datasheet first'); return; }
  $('sheet').innerHTML = `<h2>Best attacker vs ${esc(T.name)}</h2>
    <div class="row"><label class="f" style="flex:1 1 160px">Phase<select id="bP"><option value="shoot">Shooting</option><option value="fight"${G.phase === 4 || G.phase === 3 ? ' selected' : ''}>Fight</option></select></label></div>
    <div id="bRes" class="bres"><p class="note">Working it out…</p></div>
    <p class="note">${esc(me.name)}’s units with the models still alive, default wargear and no buffs, ${alive(T)} model${alive(T) === 1 ? '' : 's'} left in the target. Tap one for the full damage check.</p>
    <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn" id="bClose" type="button">Close</button></div>`;
  $('modal').hidden = false;
  const run = () => {
    const ph = $('bP').value; const t = targetOf(T, dT); const rows = [];
    for (const A of me.units) {
      if (A.dead || !A.ds) continue; const dA = ds(A.fac, A.ds); if (!dA) continue;
      const lines = profLines(dA, A, ph, t); if (!lines.length) continue;
      const r = E.simulate(lines, t, SIT, 2500); rows.push({A, r, lines});
    }
    rows.sort((x, y) => y.r.kill - x.r.kill || y.r.avgD - x.r.avgD);
    const pc = (x) => (x * 100).toFixed(x < 0.1 ? 1 : 0) + '%';
    $('bRes').innerHTML = rows.length ? `<ol class="best">${rows.map(({A, r}, i) => `<li><button type="button" class="bestrow" data-ba="${esc(A.id)}"><span class="bn">${i + 1}. ${esc(A.name)}</span><span class="bk"><b>${pc(r.kill)}</b> wipe</span><span class="mut">${alive(A)} model${alive(A) === 1 ? '' : 's'} · ${r.avgD.toFixed(1)} dmg · ${r.avgS.toFixed(1)} slain</span></button></li>`).join('')}</ol>`
      : `<p class="note">None of ${esc(me.name)}’s units have ${ph === 'fight' ? 'melee' : 'ranged'} weapons left.</p>`;
  };
  $('bP').addEventListener('change', () => { $('bRes').innerHTML = '<p class="note">Working it out…</p>'; setTimeout(run, 20); });
  $('bRes').addEventListener('click', (e) => { const b = e.target.closest('[data-ba]'); if (b) openCalc(ai, b.dataset.ba, T.id, $('bP').value); });
  $('bClose').onclick = () => { $('modal').hidden = true; };
  setTimeout(run, 20);
}
function openSheet(pi, id) {
  const u = G.players[pi].units.find((x) => x.id === id); const d = u && ds(u.fac, u.ds);
  if (!d) { toast('This unit isn’t matched to a datasheet'); return; }
  const st = d.st || {}; const df = d.df || {};
  const stat = (k, l) => `<div class="sv"><span>${l}</span><b>${esc(st[k] ?? '–')}</b></div>`;
  const wl = (m) => d.w.filter((w) => w.m === m);
  const wt = (ws, melee) => ws.length ? `<table class="wt"><thead><tr><th>${melee ? 'Melee' : 'Ranged'}</th>${melee ? '' : '<th>Range</th>'}<th>A</th><th>${melee ? 'WS' : 'BS'}</th><th>S</th><th>AP</th><th>D</th></tr></thead><tbody>${ws.map((w) => `<tr><td><b>${esc(w.n)}</b>${w.kw ? `<div class="mut">${window.Keywords.html(w.kw)}</div>` : ''}</td>${melee ? '' : `<td>${esc(w.r)}</td>`}<td>${esc(w.A)}</td><td>${w.k ? w.k + '+' : 'N/A'}</td><td>${esc(w.S)}</td><td>${esc(w.AP)}</td><td>${esc(w.D)}</td></tr>`).join('')}</tbody></table>` : '';
  const extras = [df.inv ? `Invulnerable save ${df.inv}+` : '', df.fnp ? `Feel No Pain ${df.fnp}+` : '', df.fnpm ? `Feel No Pain ${df.fnpm}+ vs mortal wounds${df.psy ? ' and psychic attacks' : ''}` : '', df.sh ? '−1 to wound vs higher-Strength attacks' : '', df.md ? '−1 Damage to attacks against it' : '', df.hd ? 'Halves damage' : ''].filter(Boolean);
  $('sheet').innerHTML = `<h2>${esc(d.n)}</h2><div class="mut">${esc(d.f)} · ${esc(G.players[pi].name)}${u.pts ? ` · ${u.pts} pts` : ''} · ${alive(u)}/${u.models} models · ${Math.max(0, u.left)}/${u.models * u.W} wounds</div>
    <div class="stats">${stat('M', 'M')}${stat('T', 'T')}${stat('SV', 'Sv')}${stat('W', 'W')}${stat('LD', 'Ld')}${stat('OC', 'OC')}</div>
    ${extras.length ? `<p><b>${extras.map(esc).join(' · ')}</b></p>` : ''}
    ${wt(wl(0), false)}${wt(wl(1), true)}
    ${d.ld && d.ld.some((l) => l.length <= 70) ? `<p class="note"><b>Can lead:</b> ${esc(d.ld.filter((l) => l.length <= 70).join(', '))}</p>` : ''}
    ${d.as && d.as.length ? `<details class="abil-d" open><summary><b>Abilities</b> <span class="mut">${d.as.length}</span></summary>${d.as.map((a) => `<p><b>${esc(a.n)}</b>${a.d ? ` ${esc(a.d)}` : ''}</p>`).join('')}</details>` : ''}
    <p class="note"><b>Keywords:</b> ${esc(d.kw.filter((k) => !/^faction:/i.test(k)).join(', '))}</p>
    <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn" type="button" id="dBest">Best attacker vs this</button><button class="btn" id="dClose" type="button">Close</button></div>`;
  $('modal').hidden = false;
  $('dClose').onclick = () => { $('modal').hidden = true; };
  $('dBest').onclick = () => openBest(pi, id);
}

/* ---------------- events and record ---------------- */
function evAll() { try { return JSON.parse(localStorage.getItem('bt-events') || '{}'); } catch (e) { return {}; } }
function evPut(ev) { const a = evAll(); a[ev.id] = ev; try { localStorage.setItem('bt-events', JSON.stringify(a)); } catch (e) {} }
function evDel(id) { const a = evAll(); delete a[id]; try { localStorage.setItem('bt-events', JSON.stringify(a)); } catch (e) {} }
function resultOf(g) {
  if (!g.ended) return null; const me = g.me || 0; const a = vpTotal(g.players[me]), b = vpTotal(g.players[1 - me]);
  return a > b ? 'W' : a < b ? 'L' : 'D';
}
const recStr = (gs) => { const r = {W: 0, L: 0, D: 0}; gs.forEach((g) => { const x = resultOf(g); if (x) r[x]++; }); return `${r.W}–${r.L}–${r.D}`; };
function recordHTML() {
  const done = Object.values(games).filter((g) => g.ended);
  const evs = Object.values(evAll()).sort((a, b) => (b.created || 0) - (a.created || 0));
  let h = '';
  if (done.length) {
    const by = (key) => { const m = {}; for (const g of done) { const k = key(g) || 'Unknown'; (m[k] ||= []).push(g); } return Object.entries(m).sort((a, b) => b[1].length - a[1].length); };
    const tbl = (title, rows) => `<div><h3>${title}</h3><table class="rec"><tbody>${rows.map(([k, gs]) => `<tr><td>${esc(k)}</td><td class="rr">${recStr(gs)}</td></tr>`).join('')}</tbody></table></div>`;
    h += `<div class="card rcard"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Your record</h2><span class="recbig">${recStr(done)}</span></div><p class="note" style="margin:2px 0 10px">Wins–losses–draws from finished games, as the player marked “you”.</p>
      <div class="grid2">${tbl('By opponent’s faction', by((g) => g.players[1 - (g.me || 0)].faction))}${tbl('By your list', by((g) => { const p = g.players[g.me || 0]; return p.listName || p.faction; }))}</div></div>`;
  }
  h += `<div class="card" style="margin-top:12px"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Events</h2><button class="btn sm" id="newEvent" type="button">New event</button></div>
    ${evs.length ? evs.map((ev) => { const gs = Object.values(games).filter((g) => g.eventId === ev.id).sort((a, b) => a.created - b.created);
      return `<details class="evc"><summary><b>${esc(ev.name)}</b> <span class="mut">${ev.date ? esc(ev.date) + ' · ' : ''}${gs.length} game${gs.length === 1 ? '' : 's'} · ${recStr(gs)}</span></summary>
        ${gs.length ? `<ol class="evg">${gs.map((g) => { const me = g.me || 0; const r = resultOf(g); return `<li><button type="button" class="evrow" data-open="${esc(g.id)}"><span>${esc(g.players[1 - me].name)} <span class="mut">${esc(g.players[1 - me].faction || '')}</span></span><span>${vpTotal(g.players[me])}–${vpTotal(g.players[1 - me])} ${r ? `<span class="res r${r}">${r}</span>` : '<span class="mut">in progress</span>'}</span></button></li>`; }).join('')}</ol>` : '<p class="note">No games yet. Pick this event when you set up a game.</p>'}
        <div class="row"><button class="btn sm pri" type="button" data-evnew="${esc(ev.id)}">New game in this event</button><button class="btn sm ghost" type="button" data-evdel="${esc(ev.id)}">Delete event</button></div></details>`; }).join('') : '<p class="note">Group your games at a tournament or league into an event to track your record round by round.</p>'}</div>`;
  return h;
}


/* ---------------- deployment maps ---------------- */
function mapFor(a, b, l) { return (DATA.maps?.layouts || []).find((x) => x.l === l && ((x.a === a && x.d === b) || (x.a === b && x.d === a))) || null; }
function openMap() {
  const M = DATA.maps;
  if (!M || !M.layouts.length) { toast('Maps aren’t in your datasheets yet. Tap Check for updates on the home screen.'); return; }
  const disps = DATA.mis?.disp || [...new Set(M.layouts.flatMap((x) => [x.a, x.d]))];
  let a = G.players[0].disp || '', b = G.players[1].disp || '', l = G.layout || 'A', zoom = false;
  const sel = (id, v, who) => `<label class="f" style="flex:1 1 140px">${esc(who)}<select id="${id}"><option value="">Disposition…</option>${disps.map((d) => `<option${d === v ? ' selected' : ''}>${esc(d)}</option>`).join('')}</select></label>`;
  const draw = () => {
    const m = a && b ? mapFor(a, b, l) : null;
    $('mapImg').innerHTML = m ? `<img src="${esc(m.img)}" alt="Deployment map: ${esc(a)} vs ${esc(b)}, layout ${esc(l)}" class="${zoom ? 'z' : ''}">` : `<p class="note" style="padding:20px">Pick both players’ dispositions to see the map.</p>`;
    for (const x of document.querySelectorAll('[data-lay]')) x.setAttribute('aria-pressed', x.dataset.lay === l);
    const img = $('mapImg').querySelector('img'); if (img) img.onerror = () => { $('mapImg').innerHTML = '<p class="note" style="padding:20px">Couldn’t load this map. Connect to the internet once to view it; after that it works offline.</p>'; };
  };
  $('modal').classList.add('full');
  $('sheet').innerHTML = `<div class="row" style="justify-content:space-between"><h2 style="margin:0">Deployment map</h2><button class="btn" id="mClose" type="button">Close</button></div>
    <div class="row" style="margin-top:8px">${sel('mA', a, G.players[0].name)}${sel('mB', b, G.players[1].name)}
      <div class="f" style="flex:1 1 150px">Layout<div class="seg lay" role="group" aria-label="Layout">${['A', 'B', 'C'].map((x) => `<button type="button" data-lay="${x}" aria-pressed="${x === l}">${x}</button>`).join('')}</div></div></div>
    <div class="mapwrap" id="mapImg"></div>
    <p class="note">Tap the map to zoom; drag to move around. Map artwork © Games Workshop, from the IRONBUILT dataset.</p>
    <div class="row"><button class="btn sm" id="mKey" type="button">Map key</button><button class="btn sm" id="mSave" type="button">Save all maps for offline</button><span class="note" id="mMsg" style="margin:0"></span></div>`;
  $('modal').hidden = false; draw();
  $('mA').onchange = (e) => { a = e.target.value; if (!G.players[0].disp && a) { G.players[0].disp = a; save(); } draw(); };
  $('mB').onchange = (e) => { b = e.target.value; if (!G.players[1].disp && b) { G.players[1].disp = b; save(); } draw(); };
  $('sheet').querySelector('.lay').onclick = (e) => { const x = e.target.closest('[data-lay]'); if (!x) return; l = x.dataset.lay; G.layout = l; save(); draw(); };
  $('mapImg').onclick = (e) => { if (e.target.tagName === 'IMG') { zoom = !zoom; e.target.classList.toggle('z', zoom); } };
  $('mKey').onclick = () => { if (M.key) $('mapImg').innerHTML = `<img src="${esc(M.key)}" alt="Map key">`; };
  $('mSave').onclick = async () => {
    const urls = [...new Set(M.layouts.map((x) => x.img).concat(M.key ? [M.key] : []))]; let done = 0, bad = 0; $('mSave').disabled = true;
    for (let i = 0; i < urls.length; i += 4) { await Promise.all(urls.slice(i, i + 4).map((u) => fetch(u).then((r) => { if (!r.ok) bad++; }).catch(() => { bad++; }))); done = Math.min(urls.length, i + 4); $('mMsg').textContent = `Saving ${done} of ${urls.length}…`; }
    $('mMsg').textContent = bad ? `Saved ${urls.length - bad} of ${urls.length}; ${bad} failed. Try again with a better connection.` : `All ${urls.length} maps saved for offline.`; $('mSave').disabled = false;
  };
  $('mClose').onclick = () => { $('modal').hidden = true; if (!$('vSetup').hidden) renderSetup(); };
}


/* ---------------- pre-game checklist ---------------- */
function crOf(u) { const d = u.ds ? ds(u.fac, u.ds) : null; return (d && d.cr) || []; }
const hasCr = (u, re) => crOf(u).some((r) => re.test(r));
const isTransport = (u) => { const d = u.ds ? ds(u.fac, u.ds) : null; return !!d && d.kw.some((k) => /^transport$/i.test(k)); };
function checklistItems() {
  const items = []; const add = (k, html, ok) => items.push({k, html, ok});
  const names = (arr) => esc(arr.map((u) => u.name).join(', '));
  if (DATA.mis) {
    const a = G.players[0].disp, b = G.players[1].disp;
    add('disp', a && b ? `Primary missions: ${esc(G.players[0].name)} <b>${esc((primaryFor(0) || {}).mission || a)}</b>, ${esc(G.players[1].name)} <b>${esc((primaryFor(1) || {}).mission || b)}</b>` : 'Pick both players’ primary dispositions (in each player’s card below)', !!(a && b));
    add('sec', `Secondaries: ${G.players.map((p) => `${esc(p.name)} ${secState(p).mode}`).join(', ')}${G.players.some((p) => secState(p).mode === 'fixed') ? '. Choose fixed cards once the game starts' : ''}`);
  }
  if (DATA.maps) add('map', `Set up terrain and objectives for <b>layout ${esc(G.layout || 'A')}</b> <button class="btn sm" type="button" data-clmap>View map</button>`);
  add('first', `Who goes first: <b>${esc(G.players[G.first].name)}</b>`);
  G.players.forEach((p, i) => {
    const us = p.units.filter((u) => !u.dead); if (!us.length) return;
    const P = `<b>${esc(p.name)}</b>`;
    const wl = us.find((u) => u.warlord); add(`wl${i}`, wl ? `${P} Warlord: ${esc(wl.name)}` : `${P}: no Warlord marked`, !!wl);
    const att = us.filter((u) => u.attach).map((u) => `${esc(u.name)} → ${esc((us.find((x) => x.id === u.attach) || {}).name || '?')}`);
    if (att.length) add(`att${i}`, `${P} leaders attached: ${att.join('; ')}`);
    const enh = us.filter((u) => u.enh); if (enh.length) add(`enh${i}`, `${P} enhancements and upgrades: ${enh.map((u) => `${esc(u.enh)} (${esc(u.name)})`).join('; ')}`);
    const ds_ = us.filter((u) => hasCr(u, /^deep strike/i)); if (ds_.length) add(`ds${i}`, `${P} decide which units start in reserves. Deep Strike: ${names(ds_)}`);
    const tr = us.filter(isTransport); if (tr.length) add(`tr${i}`, `${P} decide who starts embarked in: ${names(tr)}`);
    const inf = us.filter((u) => hasCr(u, /^infiltrators/i)); if (inf.length) add(`inf${i}`, `${P} Infiltrators deploy forward: ${names(inf)}`);
    const sc = us.filter((u) => hasCr(u, /^scouts/i)); if (sc.length) add(`sc${i}`, `${P} Scouts moves before the first turn: ${esc(sc.map((u) => `${u.name} (${crOf(u).find((r) => /^scouts/i.test(r))})`).join(', '))}`);
    const know = [['Lone Operative', /^lone operative/i], ['Stealth', /^stealth/i], ['Fights First', /^fights first/i]].map(([l, re]) => [l, us.filter((u) => hasCr(u, re))]).filter(([, x]) => x.length);
    if (know.length) add(`know${i}`, `${P} good to know: ${know.map(([l, x]) => `${l}: ${names(x)}`).join(' · ')}`);
    const ar = DATA.fac[p.faction]?.ar; const arg = ar && (ar.g || []).length ? ar : null;
    const gxu = us.filter((u) => gxCats(u).some((c) => c !== 'boom'));
    if (arg || gxu.length) add(`gx${i}`, `${P} gotchas: ${arg ? `army rule <b>${esc(arg.n)}</b> (${esc(arg.g.map((c) => GX[c] ? GX[c][0] : c).join(', '))}); ` : ''}${esc(gxu.map((u) => `${u.name} (${gxCats(u).filter((c) => c !== 'boom').map((c) => GX[c] ? GX[c][0] : c).join(', ')})`).join('; '))}`);
    const pre = stratsFor(p).filter((x) => !(x.ph || []).length); if (pre.length) add(`pre${i}`, `${P} stratagems used outside the normal phases: ${esc(pre.map((x) => `${x.n} (${x.cp} CP)`).join(', '))}`);
  });
  return items;
}
function renderChecklist() {
  const box = $('checklist'); if (!box) return;
  const items = checklistItems(); G.check = G.check || {};
  const done = items.filter((x) => G.check[x.k]).length;
  box.innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Pre-game checklist</h2><span class="mut">${done} of ${items.length} done</span></div>
    <ul class="clist">${items.map((x) => `<li class="${G.check[x.k] ? 'done' : ''}${x.ok === false ? ' warn' : ''}"><label><input type="checkbox" data-ck="${esc(x.k)}"${G.check[x.k] ? ' checked' : ''}><span>${x.html}</span></label></li>`).join('')}</ul>
    <p class="note">Built from both armies. Tick things off as you set up; the game starts whenever you tap Start battle.</p></div>`;
}


/* ---------------- gotchas ---------------- */
const GX = {react: ['Reactive move', [1, 2, 3]], shoot: ['Shoots back', [1, 3]], first: ['Fights first', [3, 4]], hit: ['Hard to hit', [2, 4]], target: ['Hard to target', [2, 4]],
  dmg: ['Damage protection', [2, 4]], hurt: ['Hurts attackers', [2, 4]], back: ['Comes back', [2, 4]], boom: ['Explodes', [2, 4]], mobile: ['Falls back and still acts', [1, 3]]};
function gxOf(u) { const d = u.ds ? ds(u.fac, u.ds) : null; return (d && d.gx) || []; }
const gxCats = (u) => [...new Set(gxOf(u).flatMap((x) => x.g))];
function gxBadges(u) {
  const cats = gxCats(u); if (!cats.length) return '';
  return `<details class="gxd"><summary><span class="gxw" aria-hidden="true">⚠</span>${cats.map((c) => `<span class="gx gx-${c}">${esc(GX[c] ? GX[c][0] : c)}</span>`).join('')}</summary>
    <ul class="gxl">${gxOf(u).map((x) => `<li><b>${esc(x.n)}</b> <span class="mut">${esc(x.g.map((c) => GX[c] ? GX[c][0] : c).join(', '))}</span>${x.d ? `<div>${esc(x.d)}</div>` : ''}</li>`).join('')}</ul></details>`;
}
/* the non-active player's units whose gotchas matter in this phase */
function gxNow() {
  const pi = 1 - activeP(); const p = G.players[pi]; const out = [];
  for (const u of p.units) { if (u.dead) continue; const cs = gxCats(u).filter((c) => GX[c] && GX[c][1].includes(G.phase) && c !== 'boom'); if (cs.length) out.push({u, cs}); }
  const ar = DATA.fac[p.faction]?.ar; const arNow = ar && (ar.g || []).some((c) => GX[c] && GX[c][1].includes(G.phase)) ? ar : null;
  return {pi, out, ar: arNow};
}
function gxPanel() {
  const {pi, out, ar} = gxNow(); if (!out.length && !ar) return '';
  return `<details class="gxnow"><summary>⚠ Watch out: ${esc(G.players[pi].name)}’s gotchas this phase <span class="mut">${out.length + (ar ? 1 : 0)}</span></summary><ul>
    ${ar ? `<li><b>Army rule: ${esc(ar.n)}</b> ${(ar.g || []).map((c) => `<span class="gx gx-${c}">${esc(GX[c] ? GX[c][0] : c)}</span>`).join('')}<details class="arx"><summary>Show the rule</summary><div>${esc(ar.d)}</div></details></li>` : ''}
    ${out.map(({u, cs}) => `<li><b>${esc(u.name)}</b> ${cs.map((c) => `<span class="gx gx-${c}">${esc(GX[c][0])}</span>`).join('')}<div class="mut">${esc(gxOf(u).filter((x) => x.g.some((c) => cs.includes(c))).map((x) => x.n).join(', '))}</div></li>`).join('')}</ul></details>`;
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
  $('gMe').addEventListener('change', (e) => { G.me = +e.target.value; save(); });
  $('gLayout').addEventListener('change', (e) => { G.layout = e.target.value; save(); renderChecklist(); });
  $('gFirst').addEventListener('change', () => renderChecklist());
  $('checklist').addEventListener('change', (e) => { const k = e.target.dataset.ck; if (!k) return; G.check = G.check || {}; G.check[k] = e.target.checked; save(); renderChecklist(); });
  $('checklist').addEventListener('click', (e) => { if (e.target.closest('[data-clmap]')) { e.preventDefault(); openMap(); } });
  $('setupMap').onclick = () => openMap();
  $('gEvent').addEventListener('change', (e) => {
    if (e.target.value === '__new') { const ev = newEventPrompt(); G.eventId = ev ? ev.id : (G.eventId || ''); renderEventPick(); }
    else G.eventId = e.target.value;
    if (G.eventId && !G.name) { const ev = evAll()[G.eventId]; const n = Object.values(games).filter((g) => g.eventId === G.eventId && g.id !== G.id).length + 1; G.name = `${ev.name}, round ${n}`; $('gName').value = G.name; }
    save();
  });
  $('recordBox').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'newEvent') { if (newEventPrompt()) renderGames(); return; }
    if (b.dataset.open) { G = games[b.dataset.open]; undoStack = []; armyTab = 0; G.ended ? renderEnd() : G.started ? renderBattle() : renderSetup(); return; }
    if (b.dataset.evnew) { G = newGame(); G.eventId = b.dataset.evnew; const ev = evAll()[G.eventId]; const n = Object.values(games).filter((g) => g.eventId === G.eventId).length + 1; G.name = `${ev.name}, round ${n}`; games[G.id] = G; undoStack = []; renderSetup(); return; }
    if (b.dataset.evdel) { if (b.dataset.armed) { evDel(b.dataset.evdel); for (const g of Object.values(games)) if (g.eventId === b.dataset.evdel) { g.eventId = ''; localPut(g); } renderGames(); } else { b.dataset.armed = '1'; b.textContent = 'Tap again: games are kept'; } }
  });
  $('setupPlayers').addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.pname) { G.players[+t.dataset.pname].name = t.value; save(); }
    if (t.dataset.pdet) { G.players[+t.dataset.pdet].detachment = t.value; save(); }
    if (t.dataset.plist) { G.players[+t.dataset.plist].listText = t.value; save(); }
  });
  $('setupPlayers').addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.pdisp !== undefined) { G.players[+t.dataset.pdisp].disp = t.value; save(); renderChecklist(); return; }
    if (t.dataset.psm !== undefined) { secState(G.players[+t.dataset.psm]).mode = t.value; save(); renderChecklist(); return; }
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
    if (b.dataset.map !== undefined) { openMap(); return; }
    if (b.dataset.strat !== undefined) { useStrat(+b.dataset.strat, b.dataset.sn, +b.dataset.scp || 0); return; }
    if (b.dataset.pvp) { const [pi, si, ii] = b.dataset.pvp.split(':').map(Number); const pm = primaryFor(pi); const it = pm && pm.score[si] && pm.score[si].items[ii]; if (it) addVP(pi, 'p', vpNum(it.vp), `${pm.mission}, ${it.text}`); return; }
    if (b.dataset.svp !== undefined) { const pi = +b.dataset.svp; const p = G.players[pi]; const st = secState(p); const c = cardBy(b.dataset.card); const tr = c && tierOf(c, st.mode); const it = tr && tr.items[+b.dataset.ii];
      if (it) { if (st.mode === 'tactical') { st.hand = st.hand.filter((n) => n !== c.name); st.done.push(c.name); } addVP(pi, 's', vpNum(it.vp), `${c.name}, ${it.text}`); } return; }
    if (b.dataset.sdis !== undefined) { const pi = +b.dataset.sdis; const p = G.players[pi]; const st = secState(p); snap(); st.hand = st.hand.filter((n) => n !== b.dataset.card); if (st.mode === 'tactical') st.gone.push(b.dataset.card); log(`${p.name} ${st.mode === 'tactical' ? 'discarded' : 'removed'} ${b.dataset.card}`, pi); save(); renderBattle(); return; }
    if (b.dataset.sdraw !== undefined) { const pi = +b.dataset.sdraw; const p = G.players[pi]; const st = secState(p); const deck = DATA.mis.cards.filter((c) => !st.hand.includes(c.name) && !st.done.includes(c.name) && !st.gone.includes(c.name)); if (!deck.length) return; const c = deck[Math.floor(Math.random() * deck.length)]; snap(); st.hand.push(c.name); log(`${p.name} drew ${c.name}`, pi); save(); renderBattle(); toast(`${p.name} drew ${c.name}`, true); return; }
    const card = b.closest('[data-u]'); if (!card) return;
    const [pi, id] = card.dataset.u.split(':'); const p = G.players[+pi]; const u = p.units.find((x) => x.id === id); if (!u) return;
    if (b.dataset.calc !== undefined) { openCalc(+pi, u.id); return; }
    if (b.dataset.best !== undefined) { openBest(+pi, u.id); return; }
    if (b.dataset.sheet !== undefined) { openSheet(+pi, u.id); return; }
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
    if (t.id === 'keepAwake') { try { localStorage.setItem('ds-wake', t.checked ? '1' : '0'); } catch (err) {} wake(t.checked && !G.ended); toast(t.checked ? 'Screen will stay on' : 'Screen can sleep'); return; }
    if (t.dataset.smode !== undefined) { const st = secState(G.players[+t.dataset.smode]); st.mode = t.value; save(); renderBattle(); return; }
    if (t.dataset.sadd !== undefined && t.value) { const pi = +t.dataset.sadd; const p = G.players[pi]; snap(); secState(p).hand.push(t.value); log(`${p.name} took ${t.value}`, pi); save(); renderBattle(); return; }
    if (t.dataset.attach !== undefined) { const card = t.closest('[data-u]'); const [pi, id] = card.dataset.u.split(':'); const u = G.players[+pi].units.find((x) => x.id === id); u.attach = t.value; save(); renderBattle(); }
  });
  $('modal').addEventListener('click', (e) => { if (e.target.id === 'modal') $('modal').hidden = true; });
  new MutationObserver(() => { if ($('modal').hidden) $('modal').classList.remove('full'); }).observe($('modal'), {attributes: true, attributeFilter: ['hidden']});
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
  LP = window.ListParse.make(DATA);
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
