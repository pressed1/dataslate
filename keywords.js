/* Weapon keyword rules (Core Rules, Core Abilities 24.xx), paraphrased. Tap a keyword to read its rule. */
(function () {
  const DEFS = {
    'anti': 'Critical wound on an unmodified roll of the listed value or better, against the keyword named (e.g. Anti-Vehicle 4+).',
    'assault': 'Units with an Assault weapon can shoot after they Advance (assault shooting).',
    'blast': 'Add one attack for every five models in the target unit when you gather attacks. Blast X adds X per five models.',
    'cleave': 'If you picked one target for all of the weapon’s attacks, add X attacks for every five models in that target.',
    'close-quarters': 'Units with this weapon can shoot at enemies within Engagement Range, choosing one enemy unit to target. Same as Pistol.',
    'devastating wounds': 'A critical wound skips normal damage and inflicts mortal wounds equal to the weapon’s D. Each mortal wound can kill at most one model.',
    'extra attacks': 'In a fight, these attacks are made in addition to the model’s other melee weapons.',
    'hazardous': 'After the unit attacks or fights, make a hazard roll for each Hazardous weapon used.',
    'heavy': 'Add 1 to the hit roll if the unit is unengaged, was not set up this turn and moved no more than 3".',
    'ignores cover': 'The target gets no benefit of cover against this weapon’s attacks.',
    'indirect fire': 'Can shoot over or around obstacles, using indirect shooting (10.07).',
    'lance': 'Add 1 to the wound roll if the unit made a charge move this turn.',
    'lethal hits': 'Each critical hit can automatically wound the target (you choose). The wound roll is skipped for that attack.',
    'melta': 'If the target is within half range, add X to the weapon’s D while resolving its attacks.',
    'one shot': 'Can only be used to make attacks once per battle.',
    'pistol': 'Can be shot while the bearer is in Engagement Range, but only at an enemy unit in that range. Cannot be fired with other non-Pistol weapons (except by a Monster or Vehicle). Same as Close-Quarters.',
    'precision': 'Can choose a visible CHARACTER in the target unit as the allocation group for these attacks.',
    'psychic': 'Ignore any or all modifiers to the BS/WS and to the hit roll. Attacks are psychic attacks.',
    'rapid fire': 'Add X attacks when the target is within half range.',
    'sustained hits': 'Each critical hit scores X extra hits on the target.',
    'torrent': 'Each attack with this weapon automatically hits.',
    'twin-linked': 'You can re-roll the wound roll for each attack with this weapon.'
  };
  // "Anti-Infantry 4+" -> anti, "Rapid Fire 1" -> rapid fire, "Lethal Hits: non-Monster/Vehicle" -> lethal hits
  const keyOf = (tok) => {
    const t = tok.toLowerCase().replace(/[‑‐]/g, '-').trim();
    if (t.startsWith('anti-')) return 'anti';
    return t.replace(/\(.*$/, '').replace(/:.*$/, '').replace(/\s+(\d+\+?|d\d+(\+\d+)?|[xX]\b.*|\d.*)$/i, '').trim();
  };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  /* a weapon's keyword string as tappable terms; keywords without a rule here show as plain text */
  function html(kw) {
    if (!kw) return '';
    return String(kw).split(/,\s*(?![^()]*\))/).map((tok) => tok.trim()).filter(Boolean).map((tok) => {
      const k = keyOf(tok);
      return DEFS[k] ? `<span class="kw" role="button" tabindex="0" data-kw="${esc(k)}">${esc(tok)}</span>` : `<span class="kw plain">${esc(tok)}</span>`;
    }).join(', ');
  }
  function tip(el) {
    closeTip();
    const d = document.createElement('div'); d.id = 'kwtip'; d.className = 'kwtip';
    d.innerHTML = `<b>${esc(el.dataset.kw.replace(/\b\w/g, (c) => c.toUpperCase()))}</b><p>${esc(DEFS[el.dataset.kw])}</p>`;
    document.body.appendChild(d);
  }
  function closeTip() { const t = document.getElementById('kwtip'); if (t) t.remove(); }
  document.addEventListener('click', (e) => {
    const k = e.target.closest && e.target.closest('.kw[data-kw]');
    if (k) { e.preventDefault(); e.stopPropagation(); const open = document.getElementById('kwtip'); if (open && open.dataset.k === k.dataset.kw) closeTip(); else { tip(k); const t = document.getElementById('kwtip'); if (t) t.dataset.k = k.dataset.kw; } return; }
    if (!(e.target.closest && e.target.closest('#kwtip'))) closeTip();
  }, true);
  window.Keywords = {html, defs: DEFS, keyOf};
})();
