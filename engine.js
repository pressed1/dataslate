/* 40K calculator engine: data helpers, buff filtering, profiles, analytic EV, Monte Carlo. No DOM. */
(function (G) {
  const norm = (s) => String(s || '').toLowerCase().replace(/^faction:\s*/, '').replace(/[^a-z0-9 /\-']/g, '').trim();
  const kwSet = (arr) => new Set((arr || []).map(norm));
  const CHAPTERS = ['dark angels', 'space wolves', 'blood angels', 'black templars', 'ultramarines', 'salamanders', 'iron hands',
    'raven guard', 'white scars', 'imperial fists', 'deathwatch', 'crimson fists', 'death spectres'];

  function parseDice(s) {
    const t = String(s || '').toUpperCase().replace(/\s/g, '');
    let m = t.match(/^(\d*)D(\d+)(?:\+(\d+))?$/);
    if (m) return {n: +(m[1] || 1), d: +m[2], add: +(m[3] || 0)};
    m = t.match(/^(\d+)/);
    return m ? {n: 0, d: 0, add: +m[1]} : null;
  }
  const meanD = (p) => (p ? p.n * (p.d + 1) / 2 + p.add : 0);
  const rollD = (p) => { let s = p.add; for (let k = 0; k < p.n; k++) s += (Math.random() * p.d | 0) + 1; return s; };
  const d6 = () => (Math.random() * 6 | 0) + 1;
  const woundNeed = (S, T) => (S >= 2 * T ? 2 : S > T ? 3 : S === T ? 4 : 2 * S <= T ? 6 : 5);

  /* weapon record -> base profile */
  function baseProfile(w, targetKw) {
    const kw = {}; const s = String(w.kw || '');
    for (const raw of s.split(',')) {
      const k = raw.trim().toLowerCase(); if (!k) continue;
      if (k.startsWith('lethal')) kw.lethal = true;
      else if (k.startsWith('sustained')) { const m = k.match(/sustained hits\s*(d?\d)/); kw.sus = m ? m[1].toUpperCase() : '1'; }
      else if (k.startsWith('devastating')) kw.dev = true;
      else if (k.startsWith('twin')) kw.twin = true;
      else if (k.startsWith('torrent')) kw.torrent = true;
      else if (k.startsWith('lance')) kw.lance = true;
      else if (k.startsWith('heavy')) kw.heavy = true;
      else if (k.startsWith('psychic')) kw.psychic = true;
      else if (k.startsWith('pistol')) kw.pistol = true;
      else if (k.startsWith('extra')) kw.extra = true;
      else if (k.startsWith('blast')) kw.blast = true;
      else if (k.startsWith('rapid')) { const m = k.match(/(d?\d+)/); kw.rapid = m ? m[1].toUpperCase() : '1'; }
      else if (k.startsWith('melta')) { const m = k.match(/(d?\d+)/); kw.melta = m ? m[1].toUpperCase() : '1'; }
      else if (k.startsWith('anti')) {
        const m = k.match(/anti-(.+?)\s+(\d)\+/);
        if (m) { const tg = m[1].split('/').map((x) => x.trim()); if (!tg.some((x) => x.startsWith('non-')) && tg.some((x) => targetKw.has(norm(x)))) kw.anti = Math.min(kw.anti || 7, +m[2]); }
      }
    }
    if (/pistol/i.test(w.n) && !w.m) kw.pistol = true;
    return {name: w.n, melee: !!w.m, A: parseDice(w.A) || {n: 0, d: 0, add: 1}, skill: w.k || 2, S: parseInt(w.S, 10) || 1,
      AP: parseInt(w.AP, 10) || 0, D: parseDice(w.D) || {n: 0, d: 0, add: 1}, kw, hitmod: 0, woundmod: 0, apmod: 0, dmod: 0, amod: 0, smod: 0,
      skillmod: 0, rrHit: null, rrWound: null, critH: 6, critW: 6, ignW: false, ignH: false, rrDmg: false};
  }
  const RANK = {null: 0, one: 1, ones: 2, all: 3};
  function applyEffect(p, e, targetKw, T) {
    p.hitmod += e.hitMod || 0; p.woundmod += e.woundMod || 0; p.apmod += e.apMod || 0; p.dmod += e.damageMod || 0;
    p.amod += e.attacksMod || 0; p.smod += e.sMod || 0; p.skillmod += (p.melee ? e.wsMod : e.bsMod) || 0;
    if (e.woundModIfSltT && p.S + p.smod < T) p.woundmod += 1;
    if (e.woundModIfSleT && p.S + p.smod <= T) p.woundmod += 1;
    if (e.addsLethal) p.kw.lethal = true;
    if (e.addsDevastating) p.kw.dev = true;
    if (e.addsLance) p.kw.lance = true;
    if (e.addsHeavy) p.kw.heavy = true;
    if (e.addsSustained) { const v = e.addsSustained === true ? '1' : String(e.addsSustained).toUpperCase(); const cur = p.kw.sus; if (!cur || (/^\d$/.test(cur) && /^\d$/.test(v) && +v > +cur)) p.kw.sus = v; }
    if (e.addsAnti) for (const [k, v] of Object.entries(e.addsAnti)) if (targetKw.has(norm(k))) p.kw.anti = Math.min(p.kw.anti || 7, +v);
    if (e.critHitOn) p.critH = Math.min(p.critH, +e.critHitOn);
    if (e.critWoundOn) p.critW = Math.min(p.critW, +e.critWoundOn);
    for (const [k, l] of [['hitRerollOne', 'one'], ['hitRerollOnes', 'ones'], ['hitRerollFull', 'all']]) if (e[k] && RANK[l] > RANK[p.rrHit]) p.rrHit = l;
    for (const [k, l] of [['woundRerollOne', 'one'], ['woundRerollOnes', 'ones'], ['woundRerollFull', 'all'], ['rerollOneBest', 'one']]) if (e[k] && RANK[l] > RANK[p.rrWound]) p.rrWound = l;
    if (e.ignoreHitMods) p.ignH = true;
    if (e.ignoreWoundMods) p.ignW = true;
    if (e.damageRerollOne || e.damageRerollFull) p.rrDmg = true;
    if (e.addsRapid && !p.melee) p.kw.rapid = String((parseInt(p.kw.rapid, 10) || 0) + 1);
  }

  /* resolve a profile against a target + situation into numbers the dice need */
  function resolve(p, t, sit) {
    const S = p.S + p.smod;
    const pos = p.woundmod + (p.kw.lance && p.melee && sit.charged ? 1 : 0);
    let wm = pos - (t.shield && S > t.T ? 1 : 0);
    if (p.ignW) wm = Math.max(pos, 0);
    wm = Math.max(-1, Math.min(1, wm));
    let hpos = p.hitmod + (p.kw.heavy && !p.melee && sit.stat ? 1 : 0);
    let hm = hpos - (t.minusHit ? 1 : 0);
    if (p.ignH) hm = Math.max(hpos, 0);
    hm = Math.max(-1, Math.min(1, hm));
    let ap = p.AP - p.apmod; if (t.apw && ap < 0) ap += 1;
    let sv = t.Sv - ap + (t.cover && !p.melee && !(t.Sv <= 3 && ap === 0) ? -1 : 0);
    sv = Math.max(2, sv);
    const save = Math.min(sv, t.Inv);
    return {wt: woundNeed(S, t.T), wm, hm, save, skill: Math.max(2, p.skill - p.skillmod),
      critW: Math.min(p.critW, p.kw.anti || 7), rapid: p.kw.rapid && !p.melee && sit.half ? parseDice(p.kw.rapid) : null,
      melta: p.kw.melta && !p.melee && sit.half ? parseDice(p.kw.melta) : null, sus: p.kw.sus ? parseDice(p.kw.sus) : null,
      blast: p.kw.blast ? Math.floor(t.N / 5) : 0};
  }
  function fnpKeep(f) { return f < 7 ? (f - 1) / 6 : 1; }
  function useLethal(p, r, t) {
    if (!p.kw.lethal) return false;
    if (!p.kw.dev) return true;
    const pf = r.save > 6 ? 1 : (r.save - 1) / 6;
    const need = Math.max(2, Math.min(6, r.wt - r.wm));
    const pN = Math.max(0, Math.min(r.critW, 7) - need) / 6;
    return pf > pN * pf + ((7 - r.critW) / 6) * fnpKeep(Math.min(t.Fnp, t.FnpM));
  }
  /* analytic expected damage per model of this weapon (ignores overkill) — for ranking */
  function ev(p, t, sit) {
    const r = resolve(p, t, sit);
    const att = Math.max(0, meanD(p.A) + p.amod + (r.rapid ? meanD(r.rapid) : 0) + r.blast);
    let ph, pc;
    if (p.kw.torrent) { ph = 1; pc = 0; } else {
      const need = Math.max(2, Math.min(6, r.skill - r.hm)); const c = p.critH;
      ph = Math.max((7 - need) / 6, (7 - c) / 6); pc = (7 - c) / 6;
      const miss = 1 - ph;
      if (p.rrHit === 'all') { pc += miss * pc; ph += miss * ph; } else if (p.rrHit === 'ones') { pc += pc / 6; ph += ph / 6; } else if (p.rrHit === 'one') { ph += Math.min(1, 1 / Math.max(1, att)) * miss * ph; }
    }
    const lethal = useLethal(p, r, t);
    const sus = r.sus ? meanD(r.sus) : 0;
    const autos = lethal ? pc : 0;
    const rolls = ph - autos + pc * sus;
    const needW = Math.max(2, Math.min(6, r.wt - r.wm)); const cw = r.critW;
    let pw = Math.max((7 - needW) / 6, (7 - cw) / 6), pcw = (7 - cw) / 6;
    const rrw = p.kw.twin ? 'all' : p.rrWound;
    if (rrw === 'all') { pcw += (1 - pw) * pcw; pw += (1 - pw) * pw; } else if (rrw === 'ones') { pcw += pcw / 6; pw += pw / 6; }
    const dev = p.kw.dev ? pcw : 0;
    const reg = autos + rolls * (pw - dev);
    const pf = r.save > 6 ? 1 : (r.save - 1) / 6;
    let dm = meanD(p.D) + p.dmod + (r.melta ? meanD(r.melta) : 0);
    if (t.halfD) dm = Math.ceil(dm / 2);
    if (t.minusD) dm = Math.max(1, dm - 1);
    dm = Math.min(Math.max(0, dm), t.W);
    const kReg = fnpKeep(p.kw.psychic && t.psy ? Math.min(t.Fnp, t.FnpM) : t.Fnp);
    const kM = fnpKeep(Math.min(t.Fnp, t.FnpM));
    return att * (reg * pf * dm * kReg + rolls * dev * dm * kM);
  }

  /* Monte Carlo over a list of {p, count} lines */
  function simulate(lines, t, sit, trials) {
    const totalW = t.N * t.W; const hist = new Float64Array(totalW + 1);
    let sD = 0, sS = 0, kills = 0, one = 0, fA = 0, fH = 0, fW = 0, fU = 0;
    const R = lines.map((l) => { const r = resolve(l.p, t, sit); r.lethal = useLethal(l.p, r, t); return r; });
    const hp = new Int32Array(t.N);
    for (let tr = 0; tr < trials; tr++) {
      hp.fill(t.W); let cur = 0, dealt = 0;
      for (let li = 0; li < lines.length; li++) {
        const {p, count} = lines[li], r = R[li];
        if (!count) continue;
        let att = 0;
        for (let m = 0; m < count; m++) { att += rollD(p.A) + p.amod; if (r.rapid) att += rollD(r.rapid); att += r.blast; }
        att = Math.max(0, att); fA += att;
        const okH = (x) => x >= p.critH || (x !== 1 && x + r.hm >= r.skill);
        const okW = (x) => x >= r.critW || (x !== 1 && x + r.wm >= r.wt);
        let hits = 0, autos = 0, usedH = false;
        if (p.kw.torrent) hits = att;
        else for (let a = 0; a < att; a++) {
          let x = d6();
          if (!okH(x) && (p.rrHit === 'all' || (p.rrHit === 'ones' && x === 1) || (p.rrHit === 'one' && !usedH))) { if (p.rrHit === 'one') usedH = true; x = d6(); }
          if (!okH(x)) continue;
          if (x >= p.critH) { if (r.lethal) autos++; else hits++; if (r.sus) hits += rollD(r.sus); } else hits++;
        }
        fH += hits + autos;
        let nReg = autos, nDev = 0, usedW = false;
        const rrw = p.kw.twin ? 'all' : p.rrWound;
        for (let h = 0; h < hits; h++) {
          let x = d6();
          if (!okW(x) && (rrw === 'all' || (rrw === 'ones' && x === 1) || (rrw === 'one' && !usedW))) { if (rrw === 'one') usedW = true; x = d6(); }
          if (!okW(x)) continue;
          if (p.kw.dev && x >= r.critW) nDev++; else nReg++;
        }
        fW += nReg + nDev;
        const fReg = p.kw.psychic && t.psy ? Math.min(t.Fnp, t.FnpM) : t.Fnp;
        const fM = Math.min(t.Fnp, t.FnpM);
        const dmg = () => {
          let d = rollD(p.D);
          if (p.rrDmg && p.D.n && d < meanD(p.D)) d = rollD(p.D);
          d += p.dmod + (r.melta ? rollD(r.melta) : 0);
          if (t.halfD) d = Math.ceil(d / 2);
          if (t.minusD) d = Math.max(1, d - 1);
          return Math.max(0, d);
        };
        for (let k = 0; k < nReg && cur < t.N; k++) {
          if (r.save <= 6 && d6() >= r.save) continue;
          fU++;
          let d = dmg();
          while (d-- > 0 && hp[cur] > 0) { if (fReg < 7 && d6() >= fReg) continue; hp[cur]--; dealt++; }
          if (hp[cur] <= 0) cur++;
        }
        for (let k = 0; k < nDev && cur < t.N; k++) {
          fU++;
          let d = dmg();
          while (d-- > 0 && hp[cur] > 0) { if (fM < 7 && d6() >= fM) continue; hp[cur]--; dealt++; }
          if (hp[cur] <= 0) cur++;
        }
      }
      hist[dealt]++; sD += dealt; sS += cur; if (cur >= t.N) kills++; if (cur >= 1) one++;
    }
    const n = trials;
    return {hist, totalW, avgD: sD / n, avgS: sS / n, kill: kills / n, one: one / n, fA: fA / n, fH: fH / n, fW: fW / n, fU: fU / n, N: t.N, trials};
  }

  /* -------- buff gating -------- */
  function gateKw(at, kws, names) {
    if (!at) return true;
    const any = (at.keywordsAny || []).map(norm), all = (at.keywordsAll || []).map(norm), none = (at.keywordsNone || []).map(norm);
    const nm = (at.nameAny || at.unitAny || []).map(norm);
    if (any.length && !any.some((k) => kws.has(k))) return false;
    if (all.length && !all.every((k) => kws.has(k))) return false;
    if (none.length && none.some((k) => kws.has(k))) return false;
    if (nm.length && !names.some((n) => nm.includes(norm(n)))) return false;
    return true;
  }
  function gateWords(fw, kws) {
    if (!fw) return true;
    const s = ' ' + Array.from(kws).join(' ') + ' ';
    if (fw.w && fw.w.length && !fw.w.every((w) => s.includes(w))) return false;
    if (fw.x && fw.x.some((w) => w && kws.has(w))) return false;
    return true;
  }
  function buffOk(b, ctx) {
    if (!gateKw(b.at, ctx.kws, ctx.names)) return false;
    if (b.tt && !gateKw(b.tt, ctx.tkws, [])) return false;
    if (!gateWords(b.fw, ctx.kws)) return false;
    if (b.dis && !ctx.kws.has('infantry')) return false;
    if (b.att && !(b.src && ctx.names.map(norm).includes(norm(b.src)))) return false;
    if (b.src && ctx.target && norm(b.src) === norm(ctx.target)) return false;
    if (b.only && !b.only.every((w) => Array.from(ctx.leaderKws).join(' ').includes(w))) return false;
    return true;
  }
  function chapterOk(dets, kws) {
    const chs = new Set(dets.map((d) => (d.ch || '').toLowerCase()).filter((c) => c && c !== 'codex'));
    if (chs.size > 1) return false;
    const own = CHAPTERS.filter((c) => kws.has(c));
    if (own.length && chs.size && ![...chs].every((c) => own.includes(c))) return false;
    return true;
  }

  G.Engine = {norm, kwSet, parseDice, meanD, baseProfile, applyEffect, resolve, ev, simulate, buffOk, chapterOk, CHAPTERS};
})(typeof window !== 'undefined' ? window : globalThis);
