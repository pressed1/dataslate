# Dataslate — project guide for Claude

Personal, unofficial Warhammer 40,000 (11th edition) companion app for **Preston (GitHub: pressed1)**.
Installable web app (PWA) hosted on GitHub Pages: **https://pressed1.github.io/dataslate/** (branch `main`, root).
Free, non-commercial, shared only with friends. Not affiliated with Games Workshop.

## How we work
- Preston reports issues/ideas as he finds them. Fix and test each straight away, but **batch publishing**:
  publish when he says "publish", or immediately only for something that breaks a game/list.
  GitHub Pages has a soft limit of ~10 builds/hour (we hit it once).
- Work on a local `features` branch; fast-forward `main` and push once per publish.
- **Before starting work and before every publish, `git fetch origin main` and rebase onto it.** Other chats may have
  pushed (one did: build 18 came from another session). Never force-push. Only one chat should publish at a time.
- Every publish: bump `CACHE` in `sw.js` (`dataslate-vN`; the home screen shows "App build N"),
  add an entry at the top of `APP_NOTES` in `notes.js`, then push. He updates with **Reload app** on the home screen.
- Check the Pages run after pushing: `gh api "repos/pressed1/dataslate/actions/runs?per_page=3"`.
- He uses an iPhone home-screen install (dark mode). Mind safe areas (status bar / Dynamic Island).
- Keep replies short and phone-friendly.

## Data (no GW data is stored in this repo)
- The app ships with **no game data**. Each phone downloads the community **IRONBUILT** dataset
  (`https://raw.githubusercontent.com/IRONBUILT-LLC/ironbuilt-data/main/datasets/`):
  `wh40k-11e.json`, `wh40k-11e-context.json`, `wh40k-11e-missions.json`, `wh40k-11e-maps.json` (has a UTF-8 BOM).
- `datagen.js` converts them on the phone into the app's compact format, stored in IndexedDB by `data.js`.
  `DataGen.FMT` is the format version: **bump it whenever the converter output changes**;
  phones with an older format rebuild automatically (`DataStore.ensure`).
- Map images load from IRONBUILT's jsDelivr CDN and are cached on the device (`sw.js`, cache `dataslate-maps`).
- `data.js` `diff()` records points/datasheet changes per update for the Patch notes page.

## Files
- `index.html` home (tool tiles, Patch notes link, datasheet updates, Reload app)
- `calc.html` + `calc.js` + `engine.js` damage calculator (Monte Carlo; leaders, detachments, stratagems, sizes, every weapon profile)
- `builder.html` + `builder.js` List Builder (sizes, wargear, leaders via `lt` links, enhancements + 11e upgrades,
  detachment keyword lock `d.u`, force disposition `d.fd`/`d.fa`, checks, import, share QR/link/picture, Deploy)
- `battle.html` + `tracker.js` Battle Tracker (CP/VP/rounds, phase panel with stratagems by phase and colour,
  missions/secondaries, reminders, gotcha warnings, best attacker, datasheet cards, maps, events/record, pre-game checklist)
- `lists.js` saved lists + list maths shared by builder/tracker/calc; `listparse.js` text list reader (Warhammer app, Warmind, New Recruit)
- `notes.html` + `notes.js` Patch notes; `qr.js` QR encoder (Kazuhiko Arase, MIT); `nav.css` shared chrome; `sw.js` offline cache

## Converter fields worth knowing (per unit `u`)
`p` size tiers [[models, pts]], `pc` per-copy price tables, `L` model lines (`g` wargear groups), `w` weapons,
`ld` leader text, `lt` resolved leader→bodyguard links [[faction, name]], `ab` buffs, `df` defensive stats,
`cr` core rule names, `gx` gotchas. Per faction: `dets[]` with `r/s/e` buffs, `sx` all stratagems (phase timing),
`en` all enhancements/upgrades with `req/ex/up/pa`, `u`, `fd`, `fa`; `ar` army rule. Top level: `mis`, `maps`.

## Testing
Headless Playwright with `python3 -m http.server` in this folder; route `raw.githubusercontent.com` to local
IRONBUILT files (clone `IRONBUILT-LLC/ironbuilt-data` or `pressed1/ironbuilt-data`). Previously verified:
all 1,008 leader pairs, all 1,357 squad sizes/points (Canis Rex is a dataset quirk), imports of his Warmind list (2000 pts).
