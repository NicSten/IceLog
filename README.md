# IceLog 🎣

Offline-first ice fishing app for Android (installable PWA). Built for **Upper Red Lake, MN**, works on any Minnesota lake.

- **On Ice** — session clock, tip-up flag timers, conditions + barometer trend, bite windows, catch list
- **Map** — opens in a clean *Look* mode (just the map, ◎ to center on you, ⚙ Tools for everything else; it remembers your choice). Live GPS, track, waypoints, distance back to the truck, depth map built from your drilled holes, DNR contours, Red Lake Nation no-go alarm, offline satellite/topo maps
  - **⇕ Depth range** — light up every spot between two depths (hole map + DNR contours); "Match this hole" finds more water like where you're sitting
  - **➤ Navigate** — tap any waypoint, spot, catch or access → arrow, distance and a buzz when you arrive (tap *to truck* to head back)
  - **📏 Measure** — tap two points for distance + bearing
  - **⚓ Public access** — DNR water access sites around the lake
  - **🛰 Recent satellite** — NASA Sentinel-2 / Landsat (30 m) and VIIRS daily imagery by date, to check ice-up and open water. Free, no key; saved offline with ⤓
- **Alerts** (On Ice) — keep the screen on, tip-up check alarm (15–45 min), vehicle-move timer (2 h, warns at 1 h 50), ice-hazard proximity alarm. Buzz + beep + notification; they work on any screen but only while the app is awake, so leave *Keep screen on* on and dim instead of locking
  - **⚠ Ice hazards** (Map → + Waypoint) — pressure ridges, cracks, thin ice, open water, slush; trace lines by tapping along them. Marks fade over 2 weeks (*Still there* refreshes), and the nav card warns if your straight line crosses one
- **Share & import** — ⤴ on any map pin sends a link (opens in IceLog, or Google Maps for friends without it); More → *Share & import* exports a lake as GPX (Garmin, onX, Navionics, Google Earth) and imports GPX/KML — points are filed under whichever lake they're on, duplicates skipped
- **Past trips** (More) — every session with its GPS track; tap to replay the day with catches popping up in order
- **Explore** — 📍 *Near me* (25/50/100 mi) ranks lakes by DNR catch rate for the species you pick, and lists each lake's public accesses
- **Log** — glove-friendly catch logger with Upper Red's limit check (4 walleye, only 1 over 17")
- **Moon** — phase, moonrise/set, solunar windows, 14-day outlook, and whether the moon actually matters in *your* catch log
- **Season** — species mix, bite-time heatmap, barometer, best lures, lakes, PBs
- **Ice / Lake info / Gear / Backup** under More

Everything is stored on the phone (IndexedDB). No account, no server. Full design notes in [`SPEC.md`](SPEC.md).


> **Right now (v0.9):** the app is stripped down to the map + DNR depth-chart overlay while that part gets polished. Every other feature below is switched off, not removed: see `js/features.js` to turn things back on.

## Install on your phone

1. Repo → **Settings → Pages** → Source: *Deploy from a branch* → Branch `main`, folder `/ (root)` → Save.
2. Wait ~1 min, open `https://<your-username>.github.io/<repo-name>/` in Chrome on the phone.
3. ⋮ menu → **Install app** (or *Add to Home screen*). Allow location when asked.
4. First launch: **Load demo data** to look around, or **Start fresh**.

Before each trip, on Wi-Fi: Map → zoom to your area → **⤓** to save the map offline.

## Load real DNR data (run on your PC)

```bash
python tools/fetch_dnr.py                                   # all-lake index + Upper Red survey + Red Lake Nation boundary + public access sites
python tools/fetch_dnr.py --lakes 04003501 39000200 --contours   # + DNR depth contours (pip install geopandas pyogrio)
python tools/fetch_dnr.py --all-surveys                     # survey detail for every surveyed lake (slow, throttled)
git add data && git commit -m "DNR refresh" && git push
```

Open the app once with signal afterward so it caches the new files. DNR endpoints are public but undocumented; if one changes, the script says which URL failed.
> DNR lake data is fine for personal use; commercial reuse requires the DNR license agreement.

## Run locally

```bash
python -m http.server 8000      # open http://localhost:8000
python build.py                 # → dist/demo.html, single-file demo with sample data (not committed)
```

## Update the app

Edit files → bump `VERSION` in `sw.js` → commit + push. The phone picks it up the next time it opens with signal (close and reopen once).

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
js/imagery.js     NASA GIBS satellite dates + coverage check
js/views/         ontheice, map, log, moon, season, ice, lake, more, trips, explore, plan
data/             DNR output from tools/fetch_dnr.py (+ built-in seed)
vendor/           Leaflet 1.9.4, SunCalc 1.9.0 (BSD-2)
tools/fetch_dnr.py
```

## Roadmap

BLE tip-up flag sensor (ESP32-C3 + hall switch, Web Bluetooth) · shanty node (BME280 + CO) · vehicle-move and heater timers · catch photos. See `SPEC.md`.
