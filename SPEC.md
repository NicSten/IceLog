# IceLog — Ice Fishing Companion (Spec v0.2)

Home water: **Upper Red Lake** (DOW 04003501).

Personal, offline-first ice fishing app. Installs on Android as a PWA (same pattern as Daily Three:
static files on GitHub Pages, all data on-device in IndexedDB). Designed to be used with gloves,
in the cold, with zero cell signal.

---

## 1. Design principles

| Principle | What it means in practice |
|---|---|
| **Offline-first** | Every screen works with no signal. Weather/forecast is fetched when online and cached; sun/moon/solunar is computed on-device. |
| **Glove-friendly** | 56px+ tap targets, big stepper buttons instead of keyboards, 2-tap catch logging. |
| **Battery-aware** | Dark UI (OLED), no background GPS polling, GPS only on "Drop pin" or "Log catch". Cold kills batteries. |
| **Fast logging, rich analysis** | Logging a fish on the ice must take < 10 s. Detail can be filled in later from the truck/couch. |
| **Own your data** | JSON export/import + CSV export. No account, no server. |

---

## 2. Feature list

### P0 — MVP (first trip)
1. **Trip / session** — start/stop a session on a lake; tracks duration, party, shelter type, holes drilled.
2. **Catch log** — species, length, weight (optional), depth, lure/bait, color, jig vs. tip-up vs. deadstick, hole, kept/released, time, GPS, photo, notes.
3. **Tip-up tracker** — up to N tip-ups (MN: 2 lines/person by default, configurable). Each shows depth, bait, time since last check, flag state. Big "FLAG!" button logs a flag event with timestamp; "Check" resets the timer; optional reminder to re-check every X minutes.
4. **Ice thickness log** — readings per lake/spot with clear vs. white ice; color-coded against MN DNR guidelines (white ice ⇒ double the requirement). Per-lake trend over the season.
5. **Conditions strip** — air temp, wind, barometric pressure + 6-hr trend (rising/steady/falling), cloud cover, snow. Captured automatically onto every catch so you can analyze later.
6. **Sun / moon / solunar** — sunrise/sunset, moon phase, major/minor feeding windows, computed offline.
7. **Spots / waypoints** — named spots with GPS, depth, structure (break, flat, weed edge, hump, basin), notes, ice history and catch history.
8. **Gear checklist** — pre-trip checklist (safety items pinned at top: picks, rope, spud bar, float suit, CO detector).
9. **Backup** — export/import JSON; CSV export of catches.

### P1 — After a few trips
10. **Season insights dashboard** — catches by species, bite-time heatmap (hour × weekday or hour × pressure trend), best lures by species, catch rate per hour fished, PBs, lake comparison.
11. **Regulations quick-ref** — user-editable bag/possession/size limits per species & lake (special regs lakes). Warn when logging a kept fish over the limit. *Data is user-entered; app does not ship regs.*
12. **Fuel / heater log** — propane tank hours, heater run time; CO detector check reminder.
13. **Shelter/vehicle parking timer** — DNR recommends moving parked vehicles every 2 hours; timer + reminder.
14. **Photo measure** — snap fish on a bump board; photo stored with catch.
15. **Map view** — offline-cached lake contour tiles (optional; heavy — can defer to Navionics/LakeMaster for real contours and just store waypoints here).

### P2 — Hardware tie-ins (Stenlund-style projects)
16. **BLE tip-up flag sensor** — ESP32-C3 + reed/hall switch on the tip-up spool or flag. Web Bluetooth (works in Chrome on Android) → app gets a push "FLAG on #3" with timestamp. Logs flag-to-check latency.
17. **Shanty sensor node** — ESP32 + BME280 (temp/pressure/humidity) + MQ-7/CO sensor over BLE → live inside-shelter temp + CO alarm + true local barometric trend without signal.
18. **Flasher depth import** — manual for now; future: read depth from a sonar via NMEA if the unit supports it.
19. **Hole temp probe** — DS18B20 on a cable for water temp at depth.

---

## 3. Data model (IndexedDB stores)

```
lakes        { id, name, county, dowId?, notes, regsNote }
spots        { id, lakeId, name, lat, lon, depthFt, structure, notes, createdAt }
sessions     { id, lakeId, spotId?, startAt, endAt?, party[], shelter, holes, notes, conditionsAtStart }
tipups       { id, sessionId, label, depthFt, bait, setAt, lastCheckAt, state: 'set'|'flag'|'pulled' }
events       { id, sessionId, tipupId?, type: 'flag'|'check'|'rebait'|'move', at }
catches      { id, sessionId, spotId?, species, lengthIn, weightLb?, depthFt, method: 'jig'|'tipup'|'deadstick'|'spear',
               lure, color, bait, kept, at, lat?, lon?, photoId?, notes, conditions: {tempF, windMph, pressureHpa, pressureTrend, cloud, moonPhase} }
ice          { id, lakeId, spotId?, at, clearIn, whiteIn, snowIn, notes }
weatherCache { key: "lat,lon", fetchedAt, hourly[] }
gear         { id, name, category, pinned, checked }
regs         { id, lakeId?, species, dailyLimit, possession, minIn?, maxIn?, protectedSlot?, notes }
settings     { key, value }
photos       { id, blob }
```

Conditions are **snapshotted onto each catch** (not referenced) so insights still work years later
when the weather cache is gone.

---

## 4. Architecture

```
icelog/
  index.html            app shell + bottom nav
  manifest.webmanifest  PWA install
  sw.js                 cache-first service worker (offline)
  css/app.css           dark, high-contrast, glove-sized UI
  js/
    core.js             namespace, router, event bus, helpers, UI kit (cards, sparkline, bars)
    db.js               IndexedDB wrapper (+ in-memory fallback)
    rules.js            ice-thickness ladder, species list, regs check
    astro.js            sun times, moon phase, solunar windows (offline math)
    weather.js          Open-Meteo fetch + cache + pressure trend
    demo.js             seed data for demo mode
    views/
      ontheice.js       Live session dashboard  (DEMO)
      season.js         Season insights         (DEMO)
      ice.js            Ice safety dashboard    (DEMO)
      log.js            Quick catch logger      (working form)
      more.js           Spots, gear, regs, settings/backup (stubs)
  build.py              bundles everything into one demo.html
```

* **No build step to run** — plain JS loaded via `<script>` tags, same deploy story as Daily Three (push to GitHub Pages).
* **Router** — hash-based (`#/ice`, `#/season` …); each view is `IL.views.<name> = { title, render(el) }`.
* **Weather** — Open-Meteo (free, no API key): hourly `temperature_2m, surface_pressure, wind_speed_10m, cloud_cover`. Fetched on session start + every 30 min when online; trend = Δpressure over 3–6 h (±1.5 hPa threshold).
* **Solunar** — majors ≈ moon overhead/underfoot (±1 h), minors ≈ moonrise/moonset (±30 min). v0.1 uses an approximation from moon age; swap in a full lunar ephemeris later.

---

## 5. Screens

| Tab | Purpose |
|---|---|
| **On Ice** | Live session: timer, ice badge, conditions + pressure trend, solunar timeline, tip-up grid w/ flag timers, today's catches, big + button. |
| **Log** | 2-tap catch logger: species chips → length stepper → save. Everything else optional. |
| **Ice** | Ice safety: latest reading vs. DNR ladder, per-lake trend chart, reading log, safety checklist. |
| **Season** | Insights: totals, species mix, bite-time heatmap, best lures, pressure-trend vs. catch rate, PBs. |
| **More** | Spots, gear checklist, regs, settings, backup/export, demo reset. |

---

## 5b. Real data — where everything comes from (v0.2)

| Data | Source | How it gets in | Offline? |
|---|---|---|---|
| Your catches, holes, tracks, ice | You (GPS + logger) | IndexedDB on the phone | ✅ |
| Weather + pressure trend | Open-Meteo API (free, no key) | Fetched live when you have signal; snapshotted onto each catch | cached 48 h |
| Sun, moon, solunar | SunCalc math | Computed on the phone | ✅ |
| Lake list (every surveyed MN lake) | DNR ArcGIS REST (`env_lakes_surveyed_by_mndnr`) | `tools/fetch_dnr.py` → `data/lakes-index.json` → git push | ✅ |
| Survey CPUE / sizes | DNR LakeFinder JSON | fetch script → `data/lakes/<DOW>.json` | ✅ |
| Depth contours (~1,900 lakes) | DNR Lake Bathymetry (Geospatial Commons) | fetch script `--contours` (geopandas) | ✅ |
| Upper Red depth | **Your drilled holes** (flasher depth + GPS) → IDW depth map | Map → “+ Hole depth” | ✅ |
| Red Lake Nation boundary | Census TIGERweb reservation polygon | fetch script → geofence alarm | ✅ |
| Basemap | USGS National Map imagery/topo (public domain) | “Save area offline” prefetches tiles into a separate SW cache | ✅ once saved |
| Public water access | DNR ArcGIS `struc_water_access_sites` (~3,000 points) | fetch script → `data/access.json`; until then the app asks DNR for the lake's area and caches it. Matched by location (Upper Red's accesses have no lake ID) | ✅ |
| Recent satellite | NASA GIBS WMTS — HLS Sentinel-2 / Landsat 30 m, VIIRS 250 m daily (public domain, no key) | tiles by date; date list from GIBS DescribeDomains | ✅ once saved |
| Regs | Hand-entered (DNR changes them; Upper Red is set each fall) | Lake seed + your regs table | ✅ |

Why a fetch script instead of calling DNR from the phone: DNR endpoints aren't built for browser apps (CORS, uptime), and there's no signal on the ice anyway. Pull once at home, ship as static JSON.

## 5c. Moon
- Phase/illumination, moonrise/set, overhead/underfoot transits (scanned from moon altitude).
- Majors = 2 h around transits, minors = 1 h around rise/set. “Moon day” score = closeness to new/full + windows that line up with sunrise/sunset.
- Every catch snapshots moonFrac + moonUp. Moon screen compares **fish per hour fished** by phase and inside vs. outside windows — your data decides if it matters.

## 6. Milestones

1. **v0.1 (this)** — shell, data layer, demo data, 3 demo dashboards, working catch logger.
2. **v0.2 (this)** — Map tab (live GPS, track, waypoints, back-to-truck, drilled-hole depth map, DNR contours, no-go geofence, offline tiles), Moon screen, Lake/DNR screen, DNR fetch pipeline, Upper Red regs logic (1 over 17").
3. **v0.3** — live weather + cached forecast; conditions snapshot on catches; reminders (tip-up checks, vehicle move).
4. **v0.4** — season insights on real data; CSV export; regs quick-ref.
5. **v1.0** — BLE tip-up sensor + shanty node (Web Bluetooth).

## 7. Open questions for Nic
- Main species/lakes this winter (drives default species chips and preset spots)?
- Mostly portable/flip-over, or a wheelhouse? (changes ice-ladder default and parking timer).
- How many tip-ups do you usually run? Fishing with others (shared session sync later)?
- Want photos stored on device (storage heavy) or just a path to the phone gallery?
