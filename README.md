# IceLog 🎣

**A free ice fishing map for Minnesota lakes.** DNR depth lines on your GPS map, your own spots, and a 16-day bite outlook. Works on the ice with no signal. No account, no ads.

**Open it:** https://nicsten.github.io/IceLog/

![IceLog](og.png)

## What it does

- **Depth on your GPS map**: MN DNR depth contours over satellite or topo maps for lakes the DNR has mapped, plus the scanned DNR lake chart for a few big lakes so far.
- **Depth where you're standing**: the top of the map shows the estimated depth under your GPS dot. Press and hold anywhere for the depth there.
- **Waypoints**: drop spots, rock piles, humps, drop-offs, weeds, your truck and shack. Drag to move, tap to rename or delete. The map shows how far it is back to the truck.
- **Ice hole drops**: type in water temperatures by depth, or load them from a home-built [Fathom](js/beacon.js) beacon over Bluetooth (Chrome on Android). Six drops color in a depth or temperature map.
- **Plan**: 16-day forecast with a bite score for each day, and how that score is worked out.
- **Explore**: search every DNR-surveyed lake, see lakes near you, filter to lakes the DNR has netted.
- **Upper Red Lake**: Red Lake Nation waters are marked on the map.

## Install it on your phone

**Android (Chrome):** open the link, tap ⋮ → **Install app** (or **Add to Home screen**), allow location.

**iPhone (Safari):** open the link, tap **Share** → **Add to Home Screen**, then open IceLog from the home screen and allow location.

**Before you head out:** open IceLog at home on Wi-Fi and look at your lake once. The depth lines and chart are saved on the phone for when there's no signal.

## ⚠ Safety

IceLog is **not for navigation** and **can't tell you if ice is safe**. Depths and charts are estimates from DNR surveys that can be decades old. Check ice thickness yourself as you go and follow the [DNR ice thickness guidelines](https://www.dnr.state.mn.us/safety/ice/thickness.html).

## Privacy

No account, no ads, no tracking. Your waypoints, drops, trips and settings are stored only on your phone. To draw the map, IceLog asks USGS (map tiles), MN DNR (depth lines and outline for the lake), Open-Meteo (weather for the lake you plan) and NASA (satellite dates) for the area you're looking at. They see the area or lake, not who you are or your waypoints.

## Found a bug or have an idea?

Open an issue: https://github.com/NicSten/IceLog/issues

## Data and credits

Depth contours, lake outlines, scanned depth charts, lake surveys and public accesses: **Minnesota Department of Natural Resources**, used under the MN DNR data license. IceLog is not made or endorsed by the DNR. Basemaps: USGS The National Map. Satellite dates: NASA GIBS. Weather: Open-Meteo.com (CC BY 4.0). Red Lake Nation boundary: US Census TIGERweb. Map engine: Leaflet. Sun and moon: SunCalc.

Plans for the app: [ROADMAP.md](ROADMAP.md).

---

# For developers

Plain JavaScript PWA, no build step, hosted on GitHub Pages from `main`. Read [`CLAUDE.md`](CLAUDE.md) before changing anything (What's new entry + version bump on every user-visible release; feature switches in `js/features.js`). Every PR runs the **Check** workflow. Design notes: [`SPEC.md`](SPEC.md). Plan and task list: [`ROADMAP.md`](ROADMAP.md).

> **Right now:** the app is stripped down to the map, DNR depth, waypoints, Plan and Explore while those get polished. Other features (On Ice dashboard, catch log, alerts, tracks, navigate, offline area save…) are switched off, not removed: see `js/features.js`.

## Host your own copy

1. Fork the repo → **Settings → Pages** → Source: *Deploy from a branch* → Branch `main`, folder `/ (root)` → Save.
2. Wait about a minute, then open `https://<your-username>.github.io/<repo-name>/`.

## Load real DNR data (run on your PC)

```bash
python tools/fetch_dnr.py                                   # all-lake index + Upper Red survey + Red Lake Nation boundary + public access sites
python tools/fetch_dnr.py --lakes 04003501 39000200 --contours   # + DNR depth contours (pip install geopandas pyogrio)
python tools/fetch_dnr.py --all-surveys                     # survey detail for every surveyed lake (slow, throttled)
git add data && git commit -m "DNR refresh" && git push
```

Open the app once with signal afterward so it caches the new files. DNR endpoints are public but undocumented; if one changes, the script says which URL failed.
> MN DNR data license: credit MNDNR on anything derived from it; the data may not be resold or displayed for commercial purposes. See ROADMAP.md section 10.

## Run locally

```bash
python -m http.server 8000      # open http://localhost:8000
python build.py                 # → dist/demo.html, single-file demo with sample data (not committed)
```

## Update the app

Edit files → add a What's new entry and bump `IL.VERSION` (`js/whatsnew.js`) and `VERSION` (`sw.js`) → `python3 build.py` → open a PR. The phone picks it up the next time it opens with signal.

## Layout

```
index.html  manifest.webmanifest  sw.js  icon.svg
css/app.css
js/core.js        router, events, chart kit
js/db.js          IndexedDB stores + backup/CSV
js/rules.js       ice ladder, species, limit checks
js/astro.js       sun/moon/solunar (SunCalc)
js/weather.js     Open-Meteo + pressure trend
js/lakes.js       DNR data loader, geofence math, live GPS
js/demo.js        defaults + demo data
js/drops.js       ice hole drops: beacon packet decoding, suggestions (tested by tools/drops-test.js)
js/beacon.js      Web Bluetooth link to a Fathom beacon
js/dropbook.js    drops on the map + the 🌡 Drop sheet
js/imagery.js     NASA GIBS satellite dates + coverage check
js/views/         ontheice, map, log, moon, season, ice, lake, more, trips, explore, plan
data/             DNR output from tools/fetch_dnr.py (+ built-in seed)
vendor/           Leaflet 1.9.4, SunCalc 1.9.0 (BSD-2)
tools/fetch_dnr.py
```

## Roadmap

BLE tip-up flag sensor (ESP32-C3 + hall switch, Web Bluetooth) · shanty node (BME280 + CO) · vehicle-move and heater timers · catch photos. See `SPEC.md`.
