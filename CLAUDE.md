# IceLog — notes for anyone (or any AI) updating this app

Offline ice-fishing PWA, plain JS, no build step. Hosted on GitHub Pages from `main`.

## Every release that changes what the user sees
1. Add an entry at the top of `IL.CHANGELOG` in `js/whatsnew.js` — plain-language, one line per change, written for Nic on the ice (what it does + where to find it).
2. Bump `IL.VERSION` in `js/whatsnew.js` and `VERSION` in `sw.js` (`'icelog-v' + same number`).
3. Run `python3 build.py` — it fails if those three don't match.
4. Run `node tools/smoke.js` — opens the app in headless Chromium at phone size, clicks through welcome → map → Plan → Explore → What's new, fails on any JS error. Screenshots go to `tools/.cache/smoke/`. The Check workflow runs both on every PR.
The app shows the new entry once as a popup on first open after the update, and always under More → What's new.

## Feature switches
`js/features.js` decides which tabs, screens, map buttons and layers are on. Mark new UI with `data-f="<switch>"` so it can be switched off. As of v0.13 the map + DNR chart overlay + Plan (forecast/bite) + waypoints (draggable) + depth readout from DNR contours + location help (`gpsHelp`, v0.18) + ice hole drops (`drops`, v0.20) are on — Nic is adding features back one at a time; don't turn others on unless asked.

## Other conventions
- New JS files go in `index.html` (script order matters) and in `SHELL` in `sw.js` so they work offline.
- The database only goes up. Once a release has raised `VERSION` in `js/db.js`, older code can't open it and looks empty, so never roll the site back past it: fix forward. (v0.20.0 raised it to 5.)
- Ice hole drops: `node tools/drops-test.js` checks the arithmetic, `tools/smoke-drops.js` the screens with a pretend beacon. A drop is only confirmed to the beacon after it's in IndexedDB.
- Changing `tools/fetch_dnr.py` on `main` triggers the DNR data workflow (incremental, usually minutes).
- Map: anything that isn't needed for just looking around gets class `tool` so it hides in Look mode.
