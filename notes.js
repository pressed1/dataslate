/* Patch notes: what changed in the app, and what changed in the datasheets on this phone */
const APP_NOTES = [
  {when: '9 Dec 2026 · Build 25', items: ['List Builder and Calculator: wargear options use a plus and minus sign with a count, not a dropdown', 'List Builder: support characters: a bodyguard can have a leader and a support character, shown as “Led by” and “Supported by”', 'List Builder: World Eaters Terminators show their chainfists, power fists, reaper autocannons and other loadouts, each with its own count', 'List Builder: Wolf-Touched lets the Chaplain on Bike lead Wulfen and Wulfen with Storm Shields', 'List Builder: a Thunderwolf Cavalry Storm Shield loadout costs 5 pts per model (added by hand; the dataset omits it)', 'List Builder: Listhammer imports read counted wargear (e.g. 7x Storm Shield and Thunder Hammer) and totals match the list', 'Weapon profiles: tap a keyword such as Sustained Hits or Devastating Wounds to read its rule']},
  {when: '8 Dec 2026 · Build 24', items: ['List Builder: wargear that costs points is added to the unit, e.g. Forgefiend ectoplasma cannons (+5 each); the option list shows each cost', 'List Builder: a weapon named with a plural in a pasted list (e.g. “2× Ectoplasma Cannon”) picks the matching option', 'Datasheet data is rebuilt on the phone once after this update']},
  {when: '8 Dec 2026 · Build 23', items: ['List Builder: wargear that only adds a rule can be taken, e.g. Vexilla, banners, icons, shields, drones and grenade launchers', 'List Builder: every datasheet shows its invulnerable save (Inv); a conditional one is marked *', 'List Builder: a stat that wargear or an enhancement improves shows the new value in green, e.g. Vexilla takes OC from 2 to 3', 'Datasheet data is rebuilt on the phone once after this update']},
  {when: '8 Dec 2026 · Build 22', items: ['List Builder: each datasheet lists its keywords, and its abilities stay open by default', 'List Builder: the battle size sets the limits (Incursion 1,000 pts, 2 detachment points, 2 enhancements, 2 copies of a unit; Strike Force 2,000 pts, 3 detachment points, 4 enhancements, 3 copies of a unit), and the list is checked against them', 'List Builder: search the units in your list by name or keyword', 'List Builder: copy a unit’s weapon profile table to the clipboard', 'List Builder: enhancements and upgrades count together toward the battle size’s enhancement limit', 'Battle Tracker: datasheet cards show the unit’s abilities', 'Battle Tracker: leaders stay attached to their unit when a list is brought in as text', 'Battle Tracker: Exalted Eightbound (Slaughterband) shows a Reactive move warning, not Shoots back, because its Brazen Fury move is made after an enemy shoots']},
  {when: '8 Dec 2026 · Build 21', items: ['List Builder: each unit type has its own category (Characters, Attached characters, Battleline, Infantry, Mounted, Beasts, Swarms, Monsters, Vehicles, Titanic, Dedicated transports, Other); tap a category header to open or close it', 'List Builder: a datasheet lists its abilities; an enhancement or upgrade shows its rules text on the unit', 'List Builder: a leader and the unit it leads are grouped together under Attached characters']},
  {when: '8 Dec 2026 · Build 20', items: ['List Builder: tap the arrow on a unit to minimise it to its name, points and classification (Monster, Vehicle, Infantry, Character, Attached); weapon profiles open by default', 'List Builder: the points progress bar is removed; the total and limit still show']},
  {when: '7 Dec 2026 · Build 19', items: ['List Builder: each unit shows a weapon profile table (BS/WS, Range, A, S, AP, D, keywords) for its current wargear, and its characteristics (M, T, Sv, W, Ld, OC)', 'Home: the build number shows correctly again (it had been showing the map cache name)']},
  {when: '7 Dec 2026 · Build 18', items: ['Calculator: the result banner stays flush under the status bar when you scroll on iPhone, no more thin dark strip']},
  {when: '7 Dec 2026 · Build 17', items: ['List Builder: a leader’s Leading menu only lists units it can actually lead']},
  {when: '7 Dec 2026 · Build 16', items: ['List Builder: detachments sharing a keyword (e.g. Shield Host) can’t be combined; others grey out once you pick one', 'Every detachment shows its force disposition; each list has a force disposition that sets the primary mission and map when you deploy', 'Calculator: the same detachment keyword rule']},
  {when: '7 Dec 2026 · Build 15', items: ['Fixed a dark strip under the bottom tab bar on short pages']},
  {when: '7 Dec 2026 · Build 14', items: [
    'Battle Tracker: stratagems you can use in the current phase for both players, colour-coded by phase, tap to spend CP',
    'Missions: primary mission from both dispositions, secondary cards (tactical or fixed) with tap-to-score VP',
    'Phase reminders, keep the screen on during games, deployment maps with layouts A, B and C (saved for offline)',
    'Best attacker ranking against any enemy unit, and a full datasheet card for every unit',
    'Events and your win–loss–draw record by opponent’s faction and by list',
    'Pre-game checklist built from both armies',
    'Gotcha warnings: ⚠ badges on units with reactive moves, shooting back, Fights First, hard to hit or target, damage protection, coming back and more, plus a “watch out” list each phase and the opponent’s army rule',
    'List Builder: share a list as a QR code, a link or a picture',
    'Patch notes (this page), including what changed each time the datasheets update']},
  {when: '7 Dec 2026 · Build 13', items: ['More space below the phone’s status bar on every page']},
  {when: '7 Dec 2026 · Build 12', items: ['Reload app button and build number on the home screen; updates show up straight away']},
  {when: '7 Dec 2026', items: [
    'Trash button on every saved list, with a confirmation every time',
    'Round + button: adds a unit inside a list; New list or Import a list on the Lists screen',
    'Content kept clear of the status bar and Dynamic Island',
    'Deploy button sends a list straight into a new game',
    'List Builder: import lists from Warhammer app, Warmind, New Recruit or Dataslate text; every enhancement and unit upgrade',
    'Battle Tracker import reads Warmind lists, including leaders and several detachments',
    'Leaders attach correctly everywhere (e.g. Khârn to Khorne Berzerkers), including cross-faction leaders',
    'Squad-size buttons with points for every unit, wargear choices, and higher prices for extra copies',
    'List Builder added; calculator shows every weapon profile (strike/sweep); P1 logo',
    'Home screen with Calculator, Battle Tracker and List Builder; datasheets update from IRONBUILT on request']},
];
(async function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  $('appNotes').innerHTML = APP_NOTES.map((n) => `<div class="note-entry"><h3>${esc(n.when)}</h3><ul>${n.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>`).join('');
  let meta = {}, DATA = null; try { meta = await window.DataStore.meta(); DATA = await window.DataStore.read(); } catch (e) {}
  const hist = meta.history || [];
  const mine = new Set(); try { for (const l of window.Lists.all()) for (const e of l.units) mine.add(l.fac + '|' + e.n); } catch (e) {}
  const listsWith = (f, n) => { try { return window.Lists.all().filter((l) => l.fac === f && l.units.some((e) => e.n === n)).map((l) => l.name || 'Untitled list'); } catch (e) { return []; } };
  const tiers = (p) => (p || []).map((t) => `${t[0]} model${t[0] > 1 ? 's' : ''} ${t[1]}`).join(', ') || 'no points';
  const label = (v) => (window.DataStore.label ? window.DataStore.label(v) : v);
  if (!hist.length) {
    $('dataNotes').innerHTML = `<p class="note">${DATA ? `Your datasheets are the ${esc(label(DATA.v))} dataset.` : ''} Changes appear here after <b>Check for updates</b> on the home screen installs a newer dataset: points changes, new and removed datasheets, and anything that affects your saved lists.</p>`;
    return;
  }
  $('dataNotes').innerHTML = hist.map((h) => {
    const yours = h.points.filter((x) => mine.has(x.f + '|' + x.n));
    const byFac = {}; for (const x of h.points) (byFac[x.f] ||= []).push(x);
    const pc = (x) => `<li><b>${esc(x.n)}</b>: ${esc(tiers(x.before))} → <b>${esc(tiers(x.after))}</b>${mine.has(x.f + '|' + x.n) ? ` <span class="yours">in ${esc(listsWith(x.f, x.n).join(', '))}</span>` : ''}</li>`;
    const none = !h.points.length && !h.added.length && !h.removed.length && !h.dets.length;
    return `<details class="dn"${h === hist[0] ? ' open' : ''}><summary><b>${esc(label(h.to))}</b> <span class="mut">updated ${new Date(h.at).toLocaleDateString()} · from ${esc(label(h.from))}</span></summary>
      ${none ? '<p class="note">No points or datasheet changes; only app data was refreshed.</p>' : ''}
      ${yours.length ? `<div class="hl"><h4>Affects your lists</h4><ul>${yours.map(pc).join('')}</ul></div>` : (h.points.length ? '<p class="note">None of the points changes affect your saved lists.</p>' : '')}
      ${h.points.length ? `<h4>Points changes (${h.points.length})</h4>${Object.entries(byFac).sort().map(([f, xs]) => `<details class="fx"><summary>${esc(f)} <span class="mut">${xs.length}</span></summary><ul>${xs.map(pc).join('')}</ul></details>`).join('')}` : ''}
      ${h.added.length ? `<h4>New datasheets (${h.added.length})</h4><ul>${h.added.map((x) => `<li>${esc(x.n)} <span class="mut">${esc(x.f)}</span></li>`).join('')}</ul>` : ''}
      ${h.removed.length ? `<h4>Removed datasheets (${h.removed.length})</h4><ul>${h.removed.map((x) => `<li>${esc(x.n)} <span class="mut">${esc(x.f)}</span>${mine.has(x.f + '|' + x.n) ? ' <span class="yours">in your lists</span>' : ''}</li>`).join('')}</ul>` : ''}
      ${h.dets.length ? `<h4>New detachments (${h.dets.length})</h4><ul>${h.dets.map((x) => `<li>${esc(x.n)} <span class="mut">${esc(x.f)}</span></li>`).join('')}</ul>` : ''}
    </details>`;
  }).join('');
})();
