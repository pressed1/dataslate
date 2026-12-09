/* Builds the app's compact datasheet file from the IRONBUILT 11th-edition dataset, on the device.
   A line-for-line port of the converter used to make dataslate-data.json. */
(function (root) {
  'use strict';
  const LION_KW = ['monster', 'character', 'epic hero', 'imperium', 'mobile', 'primarch', 'adeptus astartes', 'dark angels'];
  const SKIP_FACTIONS = new Set(['Adeptus Astartes', 'Adeptus Custodes']);

  // ---- Python-compatible helpers ----
  const has = (o, k) => o != null && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
  const get = (o, k, d) => (has(o, k) ? o[k] : d === undefined ? null : d);
  const T = (x) => !(x == null || x === false || x === 0 || x === '' || (Array.isArray(x) && !x.length) ||
    (typeof x === 'object' && !Array.isArray(x) && !Object.keys(x).length) || Number.isNaN(x));
  const or = (...xs) => { for (const x of xs) if (T(x)) return x; return xs[xs.length - 1]; };
  const S = (x) => (x == null ? 'None' : x === true ? 'True' : x === false ? 'False' : String(x));
  const nl = (x) => (x === undefined ? null : x);
  const caps = (s) => s.replace(/\^\^\*\*(.+?)\^\^\*\*/g, (_, a) => a.toUpperCase());
  const STRIP = (s) => (s || '').replace(/[\^\*]/g, '');
  const norm = (s) => S(s).toLowerCase().replace(/[^a-z0-9 \/\-]/g, '').trim();
  const isDict = (v) => v != null && typeof v === 'object' && !Array.isArray(v);

  function kwOk(applies, unitKw, unitName) {
    if (!T(applies)) return true;
    const ukw = new Set(unitKw.map((k) => norm(k).split('faction ').join('')));
    ukw.add(norm(unitName));
    const any = (get(applies, 'keywordsAny', []) || []).map(norm);
    const all = (get(applies, 'keywordsAll', []) || []).map(norm);
    const none = (get(applies, 'keywordsNone', []) || []).map(norm);
    const names = (has(applies, 'nameAny') ? applies.nameAny : get(applies, 'unitAny', [])) || [];
    const nn = names.map(norm);
    if (any.length && !any.some((k) => ukw.has(k))) return false;
    if (all.length && !all.every((k) => ukw.has(k))) return false;
    if (none.length && none.some((k) => ukw.has(k))) return false;
    if (nn.length && !nn.includes(norm(unitName))) return false;
    return true;
  }
  function targetOk(t) {
    if (!T(t)) return true;
    const lk = new Set(LION_KW.map(norm));
    const any = (get(t, 'keywordsAny', []) || []).map(norm);
    const none = (get(t, 'keywordsNone', []) || []).map(norm);
    if (any.length && !any.some((k) => lk.has(k))) return false;
    if (none.length && none.some((k) => lk.has(k))) return false;
    return true;
  }

  const TARGET_WORDS = '(INFANTRY|PSYKER|VEHICLE|MONSTER|CHARACTER|FLY|DAEMON|BEAST|SWARM|MOUNTED|TITANIC|WALKER|AIRCRAFT|EPIC HERO|BATTLELINE|TYRANIDS|ORKS|CHAOS|NECRONS|AELDARI|DRUKHARI)';
  const FRIENDLY = () => /friendly ((?:[A-Z][A-Z'\-]+\s?)+?)\s?(?:units?|models?)(?:\s*\(excluding ([^)]*)\))?/g;
  const splitEx = (s) => s.replace(/units?|models?/g, '').split(/[\/,]| and | or /);

  function friendlyOk(t, unitKw) {
    if (unitKw == null) return true;
    const ks = unitKw.map((k) => norm(k).split('faction ').join('')).join(' ');
    const ksw = ks.split(/\s+/).filter(Boolean);
    for (const m of t.matchAll(FRIENDLY())) {
      const words = m[1].split(/\s+/).filter(Boolean).map((w) => w.toLowerCase()).filter((w) => w !== 'your');
      if (words.length && !words.every((w) => ks.includes(w))) return false;
      if (m[2]) {
        const ex = splitEx(m[2]).map((w) => w.trim().toLowerCase());
        if (ex.some((w) => w && ksw.includes(w))) return false;
      }
    }
    return true;
  }
  const SITU = /objective|below (half|starting)|no other friendly|lone|disembark|destroyed this|was destroyed|terrain|defensive line|within range of your vowed|above starting/;
  const situational = (txt) => SITU.test(S(txt).toLowerCase());

  function parseAbility(text, unitKw) {
    const t = caps(text).replace(/[\^\*]/g, '');
    const tl = t.toLowerCase();
    if (tl.includes('bondsman') || /select one other|another friendly/.test(tl)) return null;
    if (!friendlyOk(t, unitKw)) return null;
    if (/(attack|attacks) (that )?targets? (this|your|the bearer)|targets this unit|subtract 1 from the (hit|wound)/.test(tl)) return null;
    if (/enemy unit.*(must|cannot)|battle-shock|objective control|\bmove\b|advance|fall back|charge roll/.test(tl) && !/wound roll|hit roll|\[/.test(tl)) return null;
    const eff = {};
    let m;
    if (/add 1 to the wound roll|\+1 to (the )?wound/.test(tl)) eff.woundMod = 1;
    if (/add 1 to the hit roll|\+1 to (the )?hit/.test(tl)) eff.hitMod = 1;
    if (/re-roll (the|a) hit roll(?! of 1)|re-roll hit rolls(?! of 1)/.test(tl)) eff.hitRerollFull = true;
    else if (/hit rolls? of 1/.test(tl)) eff.hitRerollOnes = true;
    if (/re-roll (the|a) wound roll(?! of 1)|re-roll wound rolls(?! of 1)/.test(tl)) eff.woundRerollFull = true;
    else if (/wound rolls? of 1/.test(tl)) eff.woundRerollOnes = true;
    if (tl.includes('lethal hits')) eff.addsLethal = true;
    if ((m = tl.match(/sustained hits (\d)/))) eff.addsSustained = parseInt(m[1], 10);
    if (tl.includes('devastating wounds')) eff.addsDevastating = true;
    if (tl.includes('[lance]')) eff.addsLance = true;
    if ((m = tl.match(/\+(\d) a\b/))) eff.attacksMod = parseInt(m[1], 10);
    else if (/(add|\+)\s?1 to the attacks|attacks characteristic .* by 1/.test(tl)) eff.attacksMod = 1;
    if (/(add|\+)\s?1 to the damage|damage characteristic .* by 1|\+1 d\b/.test(tl)) eff.damageMod = 1;
    if (/armour penetration characteristic .* by 1|improve .*ap.* by 1|\+1 ap\b/.test(tl)) eff.apMod = 1;
    if (/(add|\+)\s?1 to the strength|strength characteristic .* by 1/.test(tl)) eff.sMod = 1;
    if ((m = tl.match(/unmodified hit roll of (\d)\+ scores a critical hit/))) eff.critHitOn = parseInt(m[1], 10);
    if (!Object.keys(eff).length) return null;
    const scope = tl.includes('melee') && !tl.includes('ranged') ? 'melee'
      : ((tl.includes('ranged') || tl.includes('shoot')) && !tl.includes('melee') ? 'ranged' : 'all');
    let targ = [...t.matchAll(new RegExp('(?:targets?|against) (?:an? |one or more )?(?:enemy )?' + TARGET_WORDS, 'g'))].map((x) => x[1]);
    const cond = situational(tl);
    if (tl.includes('higher t') || tl.includes('toughness characteristic is greater') || tl.includes('greater than this unit')) targ = ['MONSTER'];
    const okT = new Set([...LION_KW, 'monster']);
    if (targ.length && !targ.some((x) => okT.has(x.toLowerCase()))) return null;
    const selfOnly = ((tl.includes('this model') || tl.includes('the bearer')) && !tl.split('this unit').join('').includes('unit')) || /character models/.test(tl);
    return {effect: eff, scope, cond, self_only: selfOnly};
  }
  function parseOptions(text, unitKw) {
    const t = caps(text).replace(/[\^\*]/g, '');
    if (/one of|choose|select one|\nor:|- or/.test(t.toLowerCase())) {
      const parts = t.split('\n');
      const head = parts[0];
      const lines = parts.slice(1).filter((l) => /^[-■•]/.test(l.trim()) || l.toLowerCase().trim().startsWith('- or'));
      const opts = lines.map((l) => parseAbility(head + ' ' + l, unitKw)).filter(Boolean);
      if (opts.length) return opts;
    }
    const r = parseAbility(t, unitKw);
    return r ? [r] : [];
  }

  function Buff(id, name, cat, effect, scope, o) {
    o = o || {};
    return {id, name, cat, effect, scope, group: nl(o.group), cond: o.cond || false, weapon: nl(o.weapon), self_only: o.self_only || false};
  }
  function effClean(e) {
    const out = {};
    for (const [k, v] of Object.entries(T(e) ? e : {})) {
      if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string' || (k === 'addsAnti' && isDict(v))) out[k] = v;
    }
    return out;
  }
  function bufrec(b, at, tt, fw) {
    const r = {i: b.id, n: b.name, c: b.cat, e: effClean(b.effect), s: or(b.scope, 'all')};
    if (T(b.group)) r.g = b.group;
    if (T(b.cond)) r.cd = 1;
    if (T(b.self_only)) r.so = 1;
    if (T(b.weapon)) r.wn = get(b.weapon, 'nameAny', []);
    if (T(at)) r.at = at;
    if (T(tt)) r.tt = tt;
    if (T(fw)) r.fw = fw;
    return r;
  }
  function friendlyWords(text) {
    const t = caps(text || '').replace(/[\^\*]/g, '');
    const m = FRIENDLY().exec(t);
    if (!m) return null;
    const w = m[1].split(/\s+/).filter(Boolean).map((x) => x.toLowerCase());
    const ex = splitEx(m[2] || '').map((x) => x.trim().toLowerCase()).filter(Boolean);
    return {w, x: ex};
  }
  function defense(u) {
    let apw = 0, inv = null, fnp = null, fnpm = null, shield = false, minusd = false, halfd = false, psy = false, m;
    for (const c of or(get(u, 'coreRules', []), [])) {
      if (get(c, 'name') === 'Invulnerable Save') { m = S(get(c, 'value')).match(/(\d)\+/); inv = m ? +m[1] : null; }
      if (get(c, 'name') === 'Feel No Pain') { m = S(get(c, 'value')).match(/(\d)\+/); fnp = m ? +m[1] : null; }
    }
    for (const a of get(u, 'abilities', [])) {
      const t = STRIP(get(a, 'desc', '')).toLowerCase(); const nm = get(a, 'name', '').toLowerCase();
      if (nm.startsWith('invulnerable') && inv == null && !t.includes('ranged attacks only')) {
        m = t.match(/(\d)\+ invulnerable/); inv = m ? +m[1] : inv;
      }
      const own = !t.includes('friendly') && !t.includes('once per') && !t.includes('objective') && !t.slice(0, 12).includes('while');
      m = t.match(/feel no pain (\d)\+/);
      if (m && t.includes('mortal') && own) { fnpm = +m[1]; psy = psy || t.includes('psychic'); }
      else if (m && own && !T(fnp) && !t.includes('against')) fnp = +m[1];
      if (own && /\b(s|strength)\b[^.]*(higher|greater|exceeds|more)[^.]*\b(t|toughness)\b/.test(t) && /(-1|subtract 1)[^.]*wound/.test(t) && t.includes('targets this unit')) shield = true;
      if (own && /(subtract 1 from the damage|-1 d\b|-1 damage)/.test(t) && (t.includes('allocated') || t.includes('targets this') || t.includes('this model'))) minusd = true;
      if (own && t.includes('targets this unit') && /-1 ap|worsen the armour penetration/.test(t)) apw = 1;
      if (t.includes('halve the damage')) halfd = true;
    }
    return {inv, fnp, fnpm, sh: +shield, md: +minusd, hd: +halfd, psy: +psy, apw};
  }
  function flattenGroups(models) {
    const out = [];
    for (const m of models) {
      if (T(get(m, 'isGroup'))) {
        let leaves = [];
        for (const k of m.models) {
          if (T(get(k, 'isGroup'))) { for (const [, sub] of flattenGroups([k])) leaves = leaves.concat(sub); }
          else leaves.push({model: k, max: or(get(k, 'max'), get(k, 'min'), 1), min: or(get(k, 'min'), 0)});
        }
        const cap = or(get(m, 'max'), leaves.reduce((a, x) => a + x.max, 0));
        out.push([cap, leaves]);
      } else out.push([or(get(m, 'max'), get(m, 'min'), 1), [{model: m, max: or(get(m, 'max'), get(m, 'min'), 1), min: or(get(m, 'min'), 0)}]]);
    }
    return out;
  }
  function weaponRec(w) {
    const melee = S(get(w, 'type', '')).includes('Melee') || S(get(w, 'Range', '')).toLowerCase().startsWith('melee');
    const sk = S(melee ? get(w, 'WS') : get(w, 'BS')).match(/(\d)\+/);
    const kwRaw = get(w, 'Keywords', '');
    return {n: get(w, 'name', '?').replace(/^[➤\s]+/, ''), m: melee ? 1 : 0, r: S(get(w, 'Range', '')),
      A: S(get(w, 'A', '1')), k: sk ? +sk[1] : 0, S: S(get(w, 'S', '')), AP: S(get(w, 'AP', '0')),
      D: S(get(w, 'D', '1')), kw: ['-', 'None'].includes(S(kwRaw).trim()) ? '' : S(or(kwRaw, ''))};
  }
  const wkey = (w) => JSON.stringify([get(w, 'name'), get(w, 'Range'), get(w, 'A'), has(w, 'BS') ? w.BS : get(w, 'WS'), get(w, 'S'), get(w, 'AP'), get(w, 'D'), get(w, 'Keywords')]);

  function unitAbilityBuffs(C, unit, leader) {
    const out = [];
    const ctx = has(C.factions, unit.faction + ' (Codex)') ? C.factions[unit.faction + ' (Codex)'] : get(C.factions, unit.faction, {});
    const covered = new Set();
    const names = new Set(unit.abilities.map((a) => norm(get(a, 'name', ''))));
    const names2 = new Set([...names].map((n) => n.split(' (')[0]));
    for (const e of get(ctx, 'offence', [])) {
      const s = get(e, 'source', {});
      if ((get(e, 'name', '') + get(s, 'ability', '')).toLowerCase().includes('bondsman')) continue;
      if (get(s, 'kind') === 'datasheet' && kwOk(get(e, 'appliesTo'), unit.kw, unit.name) && targetOk(get(e, 'appliesToTarget'))) {
        const ab = norm(get(s, 'ability', ''));
        if (names.has(ab) || names2.has(ab.split(' (')[0])) {
          out.push(Buff(e.id, e.name, 'ability', get(e, 'effect', {}), get(e, 'scope', 'all'),
            {group: get(e, 'group'), cond: or(get(e, 'cond', false), situational(get(e, 'name', '') + get(e, 'desc', ''))), weapon: get(e, 'appliesToWeapon')}));
          covered.add(ab);
        }
      }
    }
    for (const a of unit.abilities) {
      const nm = get(a, 'name', '');
      if (nm.toLowerCase().includes('bondsman')) continue;
      if (covered.has(norm(nm)) || ['leader', 'invulnerable', 'damaged', 'feel no pain', 'deadly demise'].some((p) => nm.toLowerCase().startsWith(p))) continue;
      parseOptions(get(a, 'desc', ''), unit.kw).forEach((r, j) => {
        out.push(Buff(`abil:${nm}:${j}`, nm, 'ability', r.effect, r.scope, {cond: r.cond, self_only: r.self_only && leader, group: 'abil:' + nm}));
      });
    }
    return out;
  }

  /* Units a Leader can join, plus any extra attach notes ("...even if..."), from the Leader rule text.
     Handles both "following units:" followed by bullet lines and names given on the same line. */
  function leaderTargets(desc) {
    const t = STRIP(String(desc || '').replace(/\u00a0/g, ' '));
    const out = [], notes = [];
    const add = (s) => {
      for (let p of s.split(/,|;|\band\b|\bor\b|■|•/i)) {
        p = p.replace(/^[\s\-\*]+|[\s.;:]+$/g, '').trim();
        if (!p || p.length > 70 || /^this (model|unit)/i.test(p)) continue;
        if (!out.includes(p)) out.push(p);
      }
    };
    const lines = t.split('\n').map((l) => l.trim()).filter(Boolean);
    lines.forEach((l, i) => {
      if (i === 0) { const m = l.match(/following units?\s*:?\s*(.*)$/i); if (m && m[1]) add(m[1]); return; }
      if (/^[■\-\*•]/.test(l) || (l.length <= 70 && !/[.]\s/.test(l) && !/^(you can|if |while )/i.test(l))) add(l);
      else notes.push(l);
    });
    return out.concat(notes);
  }


  /* ---- leader -> bodyguard links: lt = [[faction, unit name], ...] ---- */
  const FMT = 12;
  const words = (s) => String(s).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean)
    .map((w) => w.replace(/men$/, 'man').replace(/(?<=..)(es|s)$/, ''));
  function nameMatch(target, name) {
    const a = words(target), b = words(name);
    if (!a.length || a.length > b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return a.length === b.length || b[a.length] === 'with' || b[a.length] === 'on' || a.length >= 2;
  }
  function links(units) {
    for (const u of units) {
      const ts = (u.ld || []).filter((l) => l.length <= 70);
      if (!ts.length) { delete u.lt; continue; }
      const out = [];
      const addU = (x) => { if (x !== u && !x.ch && !out.some((o) => o[0] === x.f && o[1] === x.n)) out.push([x.f, x.n]); };
      for (const t of ts) {
        let hits = units.filter((x) => x.f === u.f && nameMatch(t, x.n));
        if (!hits.length) hits = units.filter((x) => nameMatch(t, x.n));
        if (!hits.length) { const a = words(t); hits = units.filter((x) => x.f === u.f && (words(x.n).join('') === a.join('') || (a.length === 1 && words(x.n)[0] === a[0]))); }
        if (!hits.length) {
          // keyword target, e.g. "IMPERIUM BATTLELINE INFANTRY": units carrying every keyword
          const ws = String(t).toLowerCase().split(/\s+/);
          hits = units.filter((x) => { const k = x.kw.map((y) => y.toLowerCase()); return ws.length > 1 && ws.every((w) => k.includes(w)); });
        }
        hits.forEach(addU);
      }
      u.lt = out;
    }
    return units;
  }


  /* "Your Shooting phase or your opponent's Fight phase" -> {ph:[2,4], who:['y','o']} */
  const PH = [['command', 0], ['movement', 1], ['shooting', 2], ['charge', 3], ['fight', 4]];
  function stratTiming(when) {
    const t = when.toLowerCase(); const ph = [], who = [];
    if (/\bany phase\b|\beach phase\b|\bany of your\b/.test(t)) return {ph: [0, 1, 2, 3, 4], who: /opponent/.test(t) && !/your/.test(t.replace(/your opponent/g, '')) ? ['o'] : /opponent|either/.test(t) ? ['y', 'o'] : ['y']};
    for (const [nm, i] of PH) {
      const re = new RegExp('(your opponent\'s|opponent\'s|either player\'s|your|the)\\s+' + nm + ' phase', 'g'); let m;
      while ((m = re.exec(t))) { if (!ph.includes(i)) ph.push(i); const w = /opponent/.test(m[1]) ? 'o' : /either|the/.test(m[1]) ? 'b' : 'y'; if (!who.includes(w)) who.push(w); }
      if (!ph.includes(i) && new RegExp('\\b' + nm + ' phase').test(t)) { ph.push(i); if (!who.includes('b')) who.push('b'); }
    }
    if (!ph.length) { if (/end of (your|the|either|your opponent's) turn|end of (a|the) phase/.test(t)) return {ph: [4], who: [/opponent/.test(t) ? 'o' : /either|the/.test(t) ? 'b' : 'y'], end: 1}; return {ph: [], who: ['b']}; }
    return {ph: ph.sort(), who};
  }


  /* ---- "gotchas": rules that catch opponents out, with the phases they matter in ---- */
  const GOTCHA = [
    ['react', /(in|during) your opponent'?s (movement|charge|shooting|fight) phase[^.]*\b(normal move|can move|move up to|make a move|make an? [^.]{0,40}move|surge|redeploy|fall back|advance|set up)|when an enemy unit ends (a|its) [^.]{0,30}move within|ends? (a|its|their) (normal |charge |advance |fall back )?move within[^.]*\b(can|may) (make|move|use)|reactive move|agile manoeuvre/],
    ['shoot', /overwatch|(after|when|each time) an enemy unit [^.]{0,60}\b(shot|selected (its|their) targets|declares a charge|ends a charge move)[^.]*\b(can|may) (shoot|make (an? )?(ranged )?attacks?)|in your opponent'?s (shooting|charge|movement) phase[^.]*\bshoot/],
    ['first', /fights first|fight on death|when (this|a) model (in this unit )?is destroyed[^.]*\b(fight|shoot)|(can|may) fight[^.]*\bbefore\b/],
    ['hit', /subtract 1 from the hit roll|-1 to (the )?hit|worsen the ballistic skill/],
    ['target', /cannot be (selected as the )?target|can only be (selected as the )?target|cannot be targeted|can only be targeted/],
    ['dmg', /subtract 1 from the damage|halve the damage|-1 damage|subtract 1 from the wound roll/],
    ['mobile', /eligible to (shoot|declare a charge)[^.]*\b(advanced|fell back)|can (shoot|charge)[^.]*after (advancing|falling back)/],
    ['hurt', /enemy (models|units?)[^.]{0,40}have the \[hazardous\]|(each time|when) an enemy unit [^.]{0,60}(within engagement range|fights|targets)[^.]*mortal wound/],
    ['back', /return (one|d3|\d+) destroyed|reanimat|resurrect|set (it|this unit|this model) up again|add (one|d3|\d+) destroyed model|return to the battlefield|back to the battlefield|rises again/],
  ];
  function gotchas(text) { const t = String(text || '').toLowerCase(); return GOTCHA.filter(([, re]) => re.test(t)).map(([k]) => k); }
  function unitGotchas(u, cr, df) {
    const out = [];
    for (const a of get(u, 'abilities', []) || []) {
      const nm = S(get(a, 'name', '')); if (/^(leader|invulnerable|damaged|deadly demise)/i.test(nm)) continue;
      const d = STRIP(caps(S(get(a, 'desc', '')))).replace(/ /g, ' ').trim();
      const g = gotchas(nm + ' ' + d); if (g.length) out.push({n: nm, g, d: d.length > 700 ? d.slice(0, 700) + '…' : d});
    }
    for (const r of cr || []) {
      const g = /^fights first/i.test(r) ? 'first' : /^lone operative/i.test(r) ? 'target' : /^stealth/i.test(r) ? 'hit' : /^deadly demise/i.test(r) ? 'boom' : '';
      if (g && !out.some((x) => x.n === r)) out.push({n: r, g: [g], d: ''});
    }
    if (df && (df.md || df.hd || df.sh) && !out.some((x) => x.g.includes('dmg'))) out.push({n: df.hd ? 'Halves damage' : df.md ? '−1 Damage' : '−1 to wound vs higher Strength', g: ['dmg'], d: ''});
    return out;
  }

  function build(D, C, onProgress, M, MAPS) {
    const units = [], facOut = {};
    const facNames = Object.keys(D.factions);
    const gateFix = get(C.stratagems, 'gateFix', {}) || {};
    facNames.forEach((fname, fi) => {
      if (onProgress) onProgress(fi / facNames.length);
      if (SKIP_FACTIONS.has(fname)) return;
      const f = D.factions[fname];
      const fac = fname.replace(' (Codex)', '');
      for (const u of f.data.units) {
        const wtab = [], widx = new Map();
        const W = (w) => { const k = wkey(w); if (!widx.has(k)) { widx.set(k, wtab.length); wtab.push(weaponRec(w)); } return widx.get(k); };
        const lines = [];
        flattenGroups(get(u, 'models', [])).forEach(([cap, leaves], gi) => {
          for (const lf of leaves) {
            const m = lf.model;
            const dflt = get(m, 'default', []).filter((w) => isDict(w) && T(get(w, 'A'))).map(W);
            const groups = [];
            for (const g of or(get(m, 'groups', []), [])) {
              const opts = [];
              for (const o of get(g, 'options', [])) {
                if (get(o, 'max') === 0 || get(o, 'unitMax') === 0) continue;
                const ws = or(get(o, 'weapons'), []).filter((w) => isDict(w) && T(get(w, 'A'))).map(W);
                const od = {n: get(o, 'name'), w: ws};
                if (+get(o, 'pts', 0) > 0) od.p = +get(o, 'pts');
                if (T(get(o, 'ability'))) od.a = get(o, 'ability');
                if (T(get(o, 'unitMax')) || T(get(o, 'max'))) od.cap = or(get(o, 'unitMax'), get(o, 'max'));
                if (T(get(o, 'per'))) { od.per = o.per; od.pm = or(get(o, 'perMax'), 1); }
                if (get(o, 'id') === get(g, 'default')) od.d = 1;
                opts.push(od);
              }
              if (opts.some((o) => o.w.length || o.a)) groups.push({n: get(g, 'name'), o: opts, mn: get(g, 'min', 0)});
            }
            const st = or(get(m, 'stats'), get(u, 'stats', {}));
            lines.push({n: get(m, 'name'), a: gi, cap, mn: lf.min, mx: lf.max, d: dflt, g: groups, T: get(st, 'T'), Sv: get(st, 'SV'), W: get(st, 'W')});
          }
        });
        let leads = [];
        for (const a of get(u, 'abilities', [])) {
          if (get(a, 'name', '').toLowerCase().startsWith('leader')) leads = leaderTargets(get(a, 'desc', ''));
        }
        const kws = get(u, 'keywords', []);
        const unitLike = {faction: fac, name: u.name, kw: kws.map((k) => k.toLowerCase()), abilities: get(u, 'abilities', [])};
        const seen = new Set(), abl = [];
        for (const lf of [false, true]) {
          for (const b of unitAbilityBuffs(C, unitLike, lf)) {
            const r = bufrec(b); r.ld = +lf;
            const k = JSON.stringify([r.i, r.so || 0, r.ld]);
            if (seen.has(k)) continue; seen.add(k); abl.push(r);
          }
        }
        const pts = [...or(get(u, 'ptsTiers'), [])].sort((a, b) => a[0] - b[0]);
        const as = get(u, 'abilities', []).map((a) => ({n: S(get(a, 'name', '')), d: STRIP(caps(S(get(a, 'desc', '')))).replace(/\u00a0/g, ' ').trim()})).filter((a) => a.n !== 'None' && (a.n || a.d));
        const urec = {f: fac, n: u.name, kw: kws, st: get(u, 'stats', {}), df: defense(u), L: lines, w: wtab, ld: leads, p: pts, ab: abl, as,
          epic: +kws.includes('Epic Hero'), ch: +kws.includes('Character')};
        const cr = (or(get(u, 'coreRules', []), []) || []).map((r) => (S(get(r, 'name', '')) + (T(get(r, 'value')) && !/save|feel no pain/i.test(S(get(r, 'name', ''))) ? ' ' + S(get(r, 'value')) : '')).trim()).filter((n) => n && !/^(invulnerable save|feel no pain|leader|damaged)/i.test(n));
        if (cr.length) urec.cr = cr;
        const gx = unitGotchas(u, cr, urec.df); if (gx.length) urec.gx = gx;
        const pc = get(u, 'ptsCopies');
        if (Array.isArray(pc) && pc.length > 1) urec.pc = pc.map((c) => ({to: c.to || 0, t: [...(c.t || [])].sort((a, b) => a[0] - b[0])}));
        units.push(urec);
      }
      const ctx = or(get(C.factions, fname), get(C.factions, fac, {}));
      const army = [];
      for (const e of get(ctx, 'offence', [])) {
        const s = get(e, 'source', {}); const kind = get(s, 'kind');
        if (kind !== 'army-rule' && kind !== 'character-aura') continue;
        const txt = get(e, 'name', '') + ' ' + get(e, 'desc', '');
        if (txt.toLowerCase().includes('bondsman')) continue;
        const src = or(get(s, 'unit'), '');
        const b = Buff(e.id, e.name, kind, get(e, 'effect', {}), get(e, 'scope', 'all'),
          {group: get(e, 'group'), cond: or(get(e, 'cond', false), situational(txt)), weapon: get(e, 'appliesToWeapon')});
        const r = bufrec(b, get(e, 'appliesTo'), get(e, 'appliesToTarget'));
        if (T(src)) r.src = src;
        if (kind === 'character-aura' && /led by|leading|attached/.test(txt.toLowerCase())) r.att = 1;
        if (txt.toLowerCase().includes('disembark')) r.dis = 1;
        army.push(r);
      }
      const ctxrules = {};
      for (const e of get(ctx, 'offence', [])) {
        const k = get(get(e, 'source', {}), 'kind');
        if ((k === 'detachment-rule' || k === 'stratagem') && T(get(e, 'detachment'))) (ctxrules[e.detachment] = ctxrules[e.detachment] || []).push(e);
      }
      const dets = [];
      for (const [dn, dd] of Object.entries(f.detData)) {
        if (dn.startsWith('_') || !isDict(dd)) continue;
        const d = {n: dn, dp: get(dd, 'dp', 2), ch: get(dd, 'chapter'), r: [], s: [], e: []};
        if (T(get(dd, 'unique'))) d.u = S(dd.unique); if (T(get(dd, 'fd'))) d.fd = S(dd.fd); if (T(get(dd, 'fdAlt'))) d.fa = S(dd.fdAlt);
        if ((get(dd, 'rule', '') + dn).toLowerCase().includes('deathwatch') && fac === 'Adeptus Astartes') d.ch = 'Deathwatch';
        for (const e of ctxrules[dn] || []) {
          const txt = get(e, 'name', '') + ' ' + get(e, 'desc', '');
          const b = Buff(e.id, e.name, e.source.kind, get(e, 'effect', {}), get(e, 'scope', 'all'),
            {group: get(e, 'group'), cond: or(get(e, 'cond', false), situational(txt)), weapon: get(e, 'appliesToWeapon')});
          const r = bufrec(b, get(e, 'appliesTo'), get(e, 'appliesToTarget'));
          if (txt.toLowerCase().includes('disembark')) r.dis = 1;
          (e.source.kind === 'detachment-rule' ? d.r : d.s).push(r);
        }
        if (!d.r.length && T(get(dd, 'rule'))) {
          parseOptions(dd.rule, null).forEach((rr, j) => {
            const b = Buff(`det:${dn}:${j}`, get(dd, 'ruleName', dn), 'detachment-rule', rr.effect, rr.scope, {cond: rr.cond, group: `det:${dn}`, self_only: rr.self_only});
            d.r.push(bufrec(b, null, null, friendlyWords(dd.rule)));
          });
        }
        for (const s of get(dd, 'stratagems', [])) {
          let mb = get(s, 'mathBuff');
          const gf = or(get(gateFix, s.name), get(gateFix, `${dn}::${s.name}`));
          if (T(mb) && T(gf)) {
            mb = Object.assign({}, mb);
            for (const [k, v] of Object.entries(gf)) if (['appliesTo', 'appliesToTarget', 'effect', 'scope'].includes(k)) mb[k] = v;
          }
          if (!T(mb)) { const co = get(C.stratagems.offence, `${dn}::${s.name}`); if (T(co)) mb = co; }
          if (!T(mb)) continue;
          const txt = get(s, 'target', '') + ' ' + get(s, 'effect', '') + ' ' + or(get(mb, 'note', ''), '');
          const b = Buff(`${dn}::${s.name}`, s.name, 'strat', get(mb, 'effect', {}), get(mb, 'scope', 'all'),
            {weapon: get(mb, 'appliesToWeapon'), cond: T(get(mb, 'requiresCondition')) || situational(txt), self_only: get(mb, 'selfModelOnly', false)});
          const r = bufrec(b, get(mb, 'appliesTo'), get(mb, 'appliesToTarget'),
            !T(get(mb, 'appliesTo')) ? friendlyWords(get(s, 'target', '').split('your army').join('')) : null);
          r.cp = get(s, 'cp', 1);
          if (txt.toLowerCase().includes('disembark')) r.dis = 1;
          if (d.s.some((x) => x.n === r.n)) continue;
          d.s.push(r);
        }
        const EO = C.enhancements.offence;
        for (const e of f.data.enhancements) {
          if (get(e, 'detachment') !== dn) continue;
          const ce = or(get(EO, `${fname}::${e.name}`), get(EO, `${fac}::${e.name}`), get(EO, e.name));
          if (!T(ce)) continue;
          const desc = caps(get(e, 'desc', ''));
          const m = desc.replace(/[\^\*]/g, '').match(/^\s*((?:[A-Z][A-Z'\-]+\s?)+) models? only/);
          const unitwide = /bearer's unit|models in (the bearer's|its|that|this) unit|while the bearer is leading/.test(desc.toLowerCase());
          const b = Buff('enh:' + e.name, e.name, 'enh', get(ce, 'effect', {}), get(ce, 'scope', 'all'),
            {cond: get(ce, 'cond', false), self_only: !unitwide, weapon: get(ce, 'appliesToWeapon')});
          const r = bufrec(b); r.pts = get(e, 'pts');
          if (m) r.only = m[1].split(/\s+/).filter(Boolean).map((w) => w.toLowerCase());
          d.e.push(r);
        }
        // every stratagem with when it can be used (for the battle tracker)
        d.sx = (get(dd, 'stratagems', []) || []).map((x) => {
          const when = STRIP(caps(S(get(x, 'when', '')))).replace(/\u00a0/g, ' ').trim();
          return {n: get(x, 'name', '?'), cp: +get(x, 'cp', 1) || 0, ty: S(or(get(x, 'type', ''), '')).replace(/\s*Stratagem$/i, '').replace(/^None$/, ''),
            w: when, tg: STRIP(caps(S(get(x, 'target', '')))).trim(), e: STRIP(caps(S(get(x, 'effect', '')))).trim(), ...stratTiming(when)};
        });
        // every enhancement and upgrade, with who may take it (for the list builder)
        d.en = f.data.enhancements.filter((e) => get(e, 'detachment') === dn).map((e) => {
          const txt = STRIP(caps(get(e, 'desc', ''))).replace(/\u00a0/g, ' ');
          const m = txt.match(/^\s*([^.:]{1,90}?)\s+(?:models?|units?)\s+only\b(?:\s*\(excluding ([^)]*)\))?/i);
          const r = {n: e.name, pts: +get(e, 'pts', 0) || 0};
          if (m) {
            let phrase = m[1]; const exs = [];
            phrase = phrase.replace(/\(excluding ([^)]*)\)/gi, (_, x) => { exs.push(x); return ' '; });
            if (m[2]) exs.push(m[2]);
            r.req = phrase.replace(/\s+/g, ' ').trim().toLowerCase();
            const ex = exs.join('/').replace(/\b(models?|units?)\b/gi, '').split('/').map((x) => x.trim().toLowerCase()).filter(Boolean);
            if (ex.length) r.ex = ex;
          }
          if (txt) r.d = txt.trim();
          if (T(get(e, 'upgrade'))) r.up = 1;
          if (T(get(e, 'perArmy')) || /one per army/i.test(txt)) r.pa = 1;
          return r;
        });
        dets.push(d);
      }
      const AR = get(f.detData, '_armyRule');
      const ar = isDict(AR) && T(get(AR, 'rule')) ? {n: S(get(AR, 'name', 'Army rule')), d: STRIP(caps(S(AR.rule))).replace(/\u00a0/g, ' ').trim(), g: gotchas(S(AR.rule))} : null;
      facOut[fac] = ar ? {army, dets, ar} : {army, dets};
    });
    links(units);
    const out = {v: S(get(D, 'version', 'unknown')), fmt: FMT, units, fac: facOut};
    if (M && M.primaries && M.secondaries) out.mis = {v: S(get(M, 'version', '')), disp: M.primaries.dispositions || [], matrix: M.primaries.matrix || {}, cards: M.secondaries.cards || []};
    if (MAPS && Array.isArray(MAPS.layouts)) out.maps = {v: S(get(MAPS, 'version', '')), key: get(get(MAPS, 'key', {}), 'image', ''), layouts: MAPS.layouts.map((l) => ({a: get(get(l, 'attacker', {}), 'disposition', ''), d: get(get(l, 'defender', {}), 'disposition', ''), l: get(l, 'layout', ''), img: get(l, 'image', '')})).filter((l) => l.img)};
    return out;
  }

  root.DataGen = {build, links, FMT, nameMatch};
  if (typeof module !== 'undefined') module.exports = {build, links, FMT, nameMatch};
})(typeof self !== 'undefined' ? self : this);
