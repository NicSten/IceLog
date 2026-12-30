# IceLog roadmap

From a personal Upper Red Lake map app to a free public app that Minnesota anglers find on Facebook, trust on the ice, and that earns some money.

Written 2026-12-11, last updated 2026-12-15. Update this file whenever a phase ends or a decision is made: tick the boxes, and add the date (and version / PR) after the item.

---

## Contents

1. [Where IceLog is today](#1-where-icelog-is-today)
2. [Where it's going](#2-where-its-going)
3. [Rules for every change](#3-rules-for-every-change)
4. [Phase 0: set up so helpers can ship safely](#phase-0-set-up-so-helpers-can-ship-safely)
5. [Phase 1: Nic's own winter on Upper Red](#phase-1-nics-own-winter-on-upper-red)
6. [Phase 2: ready for strangers (public beta)](#phase-2-ready-for-strangers-public-beta)
7. [Phase 3: launch on Facebook](#phase-3-launch-on-facebook)
8. [Phase 4: making money](#phase-4-making-money)
9. [Phase 5: after the first season](#phase-5-after-the-first-season)
10. [Licenses and terms that limit what IceLog can do](#10-licenses-and-terms-that-limit-what-icelog-can-do)
11. [Small-task backlog for helper sessions](#11-small-task-backlog-for-helper-sessions)
12. [Risks](#12-risks)
13. [Decisions Nic needs to make](#13-decisions-nic-needs-to-make)
14. [Release checklist](#14-release-checklist)

---

## 1. Where IceLog is today

**Live version:** v0.17.0 on GitHub Pages (`main`), as of 2026-12-15; v0.17.1 (readable link colour) and v0.18.0 (location explainer + how to unblock) are on branch `claude/upbeat-pascal-0vyprd`. Since v0.14.1: DNR data credits + About card + not-for-navigation note (v0.15.0), app icons + link preview + manifest fixes (v0.16.0), OSM Streets removed (v0.16.1), persistent storage + privacy note (v0.16.2), a message + Try again when DNR depth can't load (v0.16.3), welcome screen on first open (v0.17.0). The Check workflow and PR template run on every PR.

**What a user sees now** (switches in `js/features.js`):

| On | Built but switched off |
|---|---|
| Full-screen map (USGS satellite / topo) | On Ice dashboard, tip-up timers, alerts |
| DNR depth contours + lake outline | Catch log, Season insights, Moon screen |
| Scanned DNR depth chart overlay with hand alignment | + Hole depth (your own depth map from drilled holes) |
| Depth under your GPS / any pressed point (from contours) | Save area offline (⤓), recent satellite dates |
| Draggable waypoints incl. structure types, truck distance chip | Navigate, measure, depth-range highlight |
| Plan tab: 16-day forecast + bite score with "how it works" | Ice hazards, sharing, GPX import/export, past trips |
| Explore: lake search, near me, DNR-surveyed filter | Ice log, Lake info, Gear, Backup screens |
| Red Lake Nation no-go boundary + alarm | Public access sites layer |
| What's new popup + version on the map | |
| Welcome screen on first open (pick your lake / lakes near me) | |
| About card: data credits, privacy, not-for-navigation | |

**Data coverage**

| Data | Coverage | How it reaches the phone |
|---|---|---|
| Lake list | 4,383 DNR-surveyed lakes (`data/lakes-index.json`) | Bundled |
| Species / catch rates | 3,775 lakes (`data/lakes-species.json`) | Bundled |
| Depth contours + outlines | 5 lakes bundled; ~1,750 lakes have DNR contours | Bundled file first, otherwise the phone asks the DNR map service live and caches the answer (`IL.lakes.geo` in `js/lakes.js`) |
| Scanned DNR charts (PNG overlay) | 7 lakes rendered (`data/charts/`), 2 auto-aligned well | Bundled; other lakes get a link to the DNR PDF |
| Public accesses | ~3,025 sites | Bundled |
| Weather | Anywhere | Open-Meteo, live |
| Upper Red Lake depth | No DNR contours exist | Only from your own drilled holes (switched off) |

**Size:** `data/` is 17 MB. GitHub Pages allows 1 GB per site.

**Not yet checked:** that the live DNR contour query works from a phone for a lake that isn't bundled, with no CORS error. This is the single most important thing to confirm before going public (task S1 below).

---

## 2. Where it's going

**Goal:** a free, installable app any Minnesota ice angler can open from a Facebook link, pick their lake, see depth on a GPS map, plan a trip, and mark spots. It works with no signal on the ice. It brings in money without breaking the data licenses it depends on.

**What "done" looks like for the first public season (target: before late January 2027, while the ice season still has 6+ weeks):**

- [ ] A stranger can open the link, install it, and see depth on their own lake within 2 minutes, without help.
- [ ] Every data source is credited and the app says plainly it's not for navigation or ice safety.
- [ ] Works on a mid-range Android phone and on an iPhone (Safari) with gloves, in the cold, offline once saved.
- [ ] A short landing page/README for strangers, a way to report bugs, and a privacy note.
- [ ] Facebook post written, tested link preview, posted by Nic.
- [ ] One way of earning money switched on that the licenses allow (most likely donations + a local sponsor).

---

## 3. Rules for every change

These already apply (see `CLAUDE.md`), and every helper session must follow them:

1. **One feature per release.** Each release is one PR, one version bump, one What's new entry.
2. **What's new entry** at the top of `IL.CHANGELOG` in `js/whatsnew.js`, written for someone standing on the ice: what changed and where to find it.
3. **Version bump** in `js/whatsnew.js` (`IL.VERSION`) and `sw.js` (`VERSION = 'icelog-v…'`). `python3 build.py` fails if they don't match.
4. **Feature switches.** New UI gets `data-f="<switch>"` and a switch in `js/features.js`. Don't switch on features Nic hasn't asked for.
5. **Offline first.** New JS files go in `index.html` and in `SHELL` in `sw.js`.
6. **Glove-friendly.** Tap targets 56 px or more. No small text inputs where a stepper or chip works.
7. **Look mode.** Map controls that aren't needed for looking around get class `tool`.
8. **No accounts, no tracking** unless Nic decides otherwise (see Phase 4).
9. **Safety.** Never present a depth, contour or ice estimate as certain. Keep the Red Lake Nation no-go layer on.

---

## Phase 0: set up so helpers can ship safely

Goal: any session, including smaller models, can take one task, open a PR, and Nic can trust that it was tested.

- [x] **0.1 Merge PR #11** (v0.15.0 data credits + safety note). *Nic.* Done 2026-12-14.
- [x] **0.2 CI check on every PR** — GitHub Action that runs `python3 build.py`, `node --check` on every JS file, and a JSON validity check on `data/**/*.json`. Size S. Backlog T1. Done 2026-12-14 (#30, `.github/workflows/check.yml`).
- [x] **0.3 Smoke test in a real browser** — Playwright in the Action: open `index.html` from a local server, wait for the map, fail on any console error, save a phone-size screenshot as an artifact. Size M. Backlog T2. Done 2026-12-15 (`tools/smoke.js`, run in the Check workflow; outside hosts are blocked so it tests the offline path).
- [x] **0.4 PR template** — `.github/pull_request_template.md` with Before / After / How / "What's new entry added" / "Tested on phone?". Size S. Backlog T3. Done 2026-12-14 (#30).
- [ ] **0.5 Issue labels** — `good-small-task`, `needs-nic`, `phase-1`…`phase-5`. *Nic, or a session with his OK.*
- [ ] **0.6 Decide auto-merge** — once 0.2 and 0.3 exist, Nic can turn on auto-merge for PRs that pass checks (repo Settings → General → Allow auto-merge). *Nic.*

---

## Phase 1: Nic's own winter on Upper Red

Goal: the app Nic actually uses every trip. Features come back one at a time, in this order, each tested on the ice before the next.

| # | Release | Why it's next | Switches / files |
|---|---|---|---|
| 1.1 | **+ Hole depth back on** | Upper Red has no DNR contours, so drilled holes are the only depth map there | `holes`, `myDepth` in `features.js`; `js/views/map.js` |
| 1.1b | **Ice hole drops** ✅ v0.20.0 | Temperature and bottom depth by hole, typed in or from a Fathom Bluetooth beacon; six drops color in a map. Nic asked for it Dec 30, 2026 | `drops`; `js/drops.js`, `js/beacon.js`, `js/dropbook.js`, `data/sample-drops.json` |
| 1.2 | **Save area offline (⤓)** | No signal on Upper Red; the map must be saved at home | `offline`; check USGS tiles only, never OSM |
| 1.3 | **Track + past trips** | Find the same spot again, replay a day | `track`; `trips` view |
| 1.4 | **Navigate to waypoint / truck** | Whiteouts; getting back to the truck | `navigate` (currently commented-out code) |
| 1.5 | **Catch log (2-tap)** | Data for the bite score to learn from | `log` view + tab |
| 1.6 | **Alerts: tip-up check + vehicle move** | Real on-ice use | `alerts` |
| 1.7 | **Ice hazards** | Safety, and useful to share later | `hazards` |
| 1.8 | **Backup / export** | Before strangers trust it with their spots | `more` → Backup |

**Field test checklist for each trip** (copy into an issue per trip):

- [ ] Opened with no signal: map, contours/holes, waypoints all show
- [ ] GPS dot accurate to the hole you're standing at
- [ ] Battery use over 4 hours, screen on, at the temperature that day
- [ ] Everything usable with gloves
- [ ] Anything confusing, slow or wrong → new issue

---

## Phase 2: ready for strangers (public beta)

Goal: someone who has never heard of IceLog can use it without Nic explaining anything.

### 2A. First open

- [x] **2.1 Welcome screen** (first open only): one line on what IceLog does, "Find my lake" (search) and "Lakes near me" buttons, and why it asks for location. Saves the chosen lake as home. Replaces opening on Upper Red. Size M. Backlog T6. Done v0.17.0 (#36).
- [x] **2.2 Location permission explainer** shown before the browser prompt; a clear message and a "Try again" if it's denied. Size S. Done v0.18.0 (`gpsHelp` switch; steps for iPhone / Android in `IL.gps.helpSteps` in `js/lakes.js`).
- [ ] **2.3 Empty states**: lake with no contours ("The DNR hasn't mapped this lake. Drill holes and IceLog builds a depth map"), no signal on first open, DNR service down. Size S. *DNR down / no signal on the map done in v0.16.3 (#35); "not mapped" and first-open-offline still to do.*
- [ ] **2.4 Short tips** on first use of each control (overlay, waypoint, press-and-hold depth), shown once. Size S.

### 2B. Data for every lake

- [ ] **2.5 Confirm live contours from a phone** for a lake that isn't bundled (e.g. a metro lake). If the DNR service refuses browser requests, fall back to 2.6. Size S. Backlog S1/T4.
- [ ] **2.6 Bundle simplified contours for all ~1,750 mapped lakes**: extend `tools/fetch_dnr.py` to simplify geometry (e.g. 2–3 m tolerance) and write one file per lake, loaded on demand. Target under 150 KB per lake (under ~250 MB total, inside the 1 GB Pages limit). Removes the dependence on the DNR service being up and keeps load off it. Size L. Backlog T10.
- [ ] **2.7 Scanned charts for more lakes**: run the DNR data workflow with the most-fished lakes (Mille Lacs, Lake of the Woods, Leech, Winnibigoshish, Red, Vermilion, Minnetonka, Gull, Cass, Otter Tail, metro lakes). Improve auto-alignment in `tools/georef_charts.py`; only 2 of 5 aligned well. Size M.
- [ ] **2.8 "Save this lake for offline"** button on the lake: contours, outline, chart and USGS tiles for its bounding box in one tap. Size M.

### 2C. Install and share

- [x] **2.9 PNG app icons** 192 px and 512 px, plus a maskable version, in `manifest.webmanifest`; Apple touch icon. Size S. Backlog T7. Done v0.16.0 (#31).
- [x] **2.10 Link preview for Facebook**: `og:title`, `og:description`, `og:image` (1200×630 screenshot of the map on a real lake), `og:url`; check with Facebook's Sharing Debugger. Size S. Backlog T8. Done v0.16.0 (#31): tags and `og.png` in place; still check once in Facebook's Sharing Debugger before launch.
- [ ] **2.11 Install help**: Android (Chrome menu → Install app) and iPhone (Safari Share → Add to Home Screen) as a small card on the welcome screen and in README. Size S. *README part done (#34); welcome-screen card still to do.*
- [x] **2.12 Manifest**: `start_url` should open the map, not `#/ontheice`; add `description`, `scope`, `id`. Size S. Done v0.16.0 (#31).

### 2D. Basemaps

- [x] **2.13 Drop or replace the OSM "Streets" layer.** The OSM tile policy forbids offline use and warns that apps seeking donations can lose access. Options: remove it (USGS Topo already shows roads), or use a provider with a free tier and clear terms. Size S. Backlog T9. Done v0.16.1 (#32): removed.
- [ ] **2.14 Check USGS tile reliability** on the ice and when many users load at once; keep prefetch to small areas.

### 2E. Phones and quality

- [ ] **2.15 iPhone pass**: Safari standalone mode, GPS, IndexedDB persistence (ask for persistent storage), what's missing (Web Bluetooth, vibration). Fix or hide what doesn't work. Size M.
- [ ] **2.16 Low-end Android pass**: map speed with contours on big lakes (Mille Lacs), memory, battery. Size M.
- [x] **2.17 Request persistent storage** (`navigator.storage.persist()`) so the phone doesn't wipe waypoints. Size S. Backlog T11. Done v0.16.2 (#33, `js/db.js`).
- [ ] **2.18 Error reporting without tracking**: catch errors into a local log the user can send from About. Size S.
- [ ] **2.19 Contrast and text size check** in bright snow glare. Size S.

### 2F. Public-facing pages

- [x] **2.20 README for strangers**: what it does, screenshots, install steps, data sources, safety note, how to report a bug. Move developer notes lower. Size S. Backlog T12. Done 2026-12-14 (#34).
- [x] **2.21 Privacy note** (About + README): everything stays on the phone, what goes to Open-Meteo/DNR/USGS (location of the lake you view). Size S. Done v0.16.2 (#33).
- [ ] **2.22 Terms / disclaimer**: not for navigation, no guarantee of ice safety, data "as is". Have someone qualified look at it before charging money. *Nic.*
- [ ] **2.23 Bug reports and ideas**: link to GitHub Issues, or a simple form for people without GitHub. *Nic picks.*
- [ ] **2.24 Name check**: search app stores and Facebook for other "IceLog" apps before the launch post. *Nic.*
- [ ] **2.25 Optional own domain** (about $12/year) so the link is short and survives a move off GitHub Pages. *Nic.*

### 2G. Beta

- [ ] **2.26 Private beta** with 5–10 people Nic fishes with, on different phones and lakes. One week. Collect issues.
- [ ] **2.27 Fix the top 5 beta problems** before launch.

---

## Phase 3: launch on Facebook

- [ ] **3.1 Launch post** (Nic writes or approves every word): what it is, that it's free, 2–3 screenshots or a 20-second screen recording, the link, "not for navigation" line, how to send feedback.
- [ ] **3.2 Where to post**: Nic's own page first, then Minnesota ice fishing groups and Upper Red groups. Read each group's rules on self-promotion first; ask admins where needed.
- [ ] **3.3 Screen recording**: open link → pick lake → depth under you → drop a waypoint. Under 30 seconds.
- [ ] **3.4 Launch week watch**: answer comments, log every bug as an issue, ship small fixes fast (one per release still).
- [ ] **3.5 Count users without tracking people** (optional): a privacy-friendly page counter, disclosed in the privacy note. *Nic decides.*

Posting anything publicly is Nic's step. Helpers draft; Nic posts.

---

## Phase 4: making money

### What the licenses allow

- **MN DNR data** (contours, charts, outlines, surveys, accesses) is under the MN DNR data license: a personal, non-transferable license; the data "in its entirety may not be resold, distributed or displayed for commercial purposes"; derivative works are allowed with credit to MNDNR; the DNR name and logos can't be used; map data is "not for navigational purposes". **Don't charge for the DNR layers or put them behind a paywall without written OK from the DNR.**
- **Open-Meteo** free API is for non-commercial use only. Apps "that have subscriptions or display advertisements" are commercial. **Any subscription or ads means a paid Open-Meteo plan or another weather source.**
- **OSM tiles**: services that seek donations "should be especially aware that access may be withdrawn". Drop the layer before asking for donations (2.13).
- **GitHub Pages** is "not intended for or allowed to be used as a free web-hosting service to run your online business". A free app with a tip link is probably fine; a paid product should move to other hosting (Cloudflare Pages, Netlify; low or no cost).
- **USGS and NASA** imagery: public domain, fine for any use with credit.

### Options, best first

| # | Option | Effort | Money | License fit |
|---|---|---|---|---|
| 4.1 | **Tip jar** (Ko-fi, Buy Me a Coffee or GitHub Sponsors) linked from About and the welcome screen | S | Small, starts day one | Fine for DNR; check Open-Meteo's view of donations; drop OSM first |
| 4.2 | **Local sponsors**: Upper Red resorts, bait shops, outfitters on a "Lake partners" card shown on that lake, flat fee per season | M (selling is Nic's) | $100s–low $1,000s per season | Doesn't charge for DNR data. Counts as advertising for Open-Meteo → paid plan or other weather source |
| 4.3 | **Hardware through Stenlund Industries**: Bluetooth tip-up flag sensor and shanty sensor (temp/pressure/CO) that pair with the free app | L | Best margin, ties to Nic's business | App stays free; no data license issue |
| 4.4 | **IceLog Pro for Nic's own features**: catch-log insights, bite score that learns from your catches, unlimited trip replay, multi-phone sync | L (needs payments + license check) | Steady if the user base grows | DNR layers must stay free; ask DNR first anyway; Open-Meteo paid plan; move off GitHub Pages |
| 4.5 | **Guides and resorts**: a white-label version showing their lake, spots and booking link | L | Larger per deal | Ask DNR before including DNR layers |
| 4.6 | Ads in the app | M | Very small for a niche audience, hurts trust | Open-Meteo paid plan needed; not recommended |

**Suggested order:** 4.1 at launch → 4.2 for next season → 4.3 when the sensor prototype works → 4.4 only if usage justifies it.

### Before any money comes in

- [ ] **4.7 Email the MN DNR** describing IceLog and asking whether a free app with tips or sponsors, and a paid tier for other features, is OK with their data license. Keep the answer in `docs/`. *Nic sends.*
- [ ] **4.8 Weather source decision**: Open-Meteo paid plan vs. NOAA/NWS API (public domain, US only) for Plan. Size M if switching. Backlog T13 (research only).
- [ ] **4.9 Business side**: run it under Stenlund Industries; check Minnesota sales tax for hardware and digital sales; keep records. *Nic.*
- [ ] **4.10 Disclaimer reviewed** (see 2.22) before charging anyone.

---

## Phase 5: after the first season

- **Play Store listing** via a Trusted Web Activity (Bubblewrap). One-time Google Play developer fee. Makes it searchable and easier to install.
- **App Store**: needs a paid Apple developer account and a native wrapper; only if iPhone users ask for it.
- **Sharing spots with friends**: today it's a link; a shared group needs a server and accounts. Careful with privacy: people guard their spots.
- **Bluetooth tip-up sensor and shanty node** (SPEC.md P2), Android Chrome only (no Web Bluetooth on iPhone).
- **Season insights and a bite score that learns** from the user's own catches.
- **Other states**: Wisconsin and others publish lake data under their own licenses; check each.
- **Ice reports from users**: valuable but a safety and moderation burden; only with clear warnings.

---

## 10. Licenses and terms that limit what IceLog can do

| Source | Used for | Terms in short | What IceLog must do |
|---|---|---|---|
| MN DNR | Contours, outlines, charts, surveys, accesses | Personal license; no commercial resale/display of the data; derivatives OK with credit; not for navigation | Credit "MN DNR" on the map (v0.15.0); no paywall on DNR layers; ask DNR before money |
| USGS The National Map | Satellite and topo tiles | Public domain | Credit; keep offline saves reasonable |
| NASA GIBS | Recent satellite | Public domain | Credit |
| OpenStreetMap tile server | Streets layer | No offline use; donation-seeking apps may lose access; attribution must be visible | Remove or replace before launch |
| Open-Meteo | Weather, pressure | Free = non-commercial; under 10,000 calls/day | Paid plan or other source before ads/subscriptions |
| US Census TIGERweb | Red Lake Nation boundary | Public domain | Credit; keep no-go layer on |
| Leaflet, SunCalc | Map, sun/moon math | BSD-2 | Keep license text in `vendor/` |
| GitHub Pages | Hosting | 1 GB site, 100 GB/month soft bandwidth; not for running an online business | Move hosting before charging |

Sources: [MN DNR data license](https://www.dnr.state.mn.us/sitetools/data_software_license_print.html), [Open-Meteo terms](https://open-meteo.com/en/terms), [OSM tile usage policy](https://operations.osmfoundation.org/policies/tiles/), [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits).

---

## 11. Small-task backlog for helper sessions

Each task is one PR, sized for a smaller model. Each must follow section 3 (What's new entry + version bump if users see a change; `python3 build.py` passes). Not filed as GitHub issues yet; Nic decides whether to file them.

| ID | Task | Files | Done when | Size |
|---|---|---|---|---|
| S1 | Check on a phone that a lake without a bundled contour file (e.g. Lake Minnetonka, Hennepin County, DOW 27013300; Snail Lake is bundled, so it doesn't test this) loads DNR contours live; report the result | none (testing) | Result written in an issue or this file | S (Nic or a session with a browser) |
| T1 | ✅ Done (#30). GitHub Action: `build.py`, `node --check js/**/*.js`, JSON validity check on PRs | `.github/workflows/check.yml` | Action runs green on a PR | S |
| T2 | ✅ Done (`tools/smoke.js`). Playwright smoke test: serve repo, open app at 390×844, wait for map, fail on console errors, upload screenshot | `.github/workflows/check.yml`, `tools/smoke.mjs` | Fails when a JS error is introduced, passes on main | M |
| T3 | ✅ Done (#30). PR template with Before / After / How / What's new / tested on phone | `.github/pull_request_template.md` | Template shows on new PRs | S |
| T4 | ✅ Done (v0.16.3). Error message + retry when the live DNR query fails, instead of silently showing no contours | `js/lakes.js`, `js/views/map.js` | Offline or blocked request shows a clear message | S |
| T5 | ✅ Done (v0.16.0). Fix `manifest.webmanifest`: `start_url` to the map, add `id`, `scope`, `description` | `manifest.webmanifest` | Lighthouse PWA install check passes | S |
| T6 | ✅ Done (v0.17.0). Welcome screen on first open: what it is, find my lake, lakes near me, why location | new `js/views/welcome.js`, `features.js`, `index.html`, `sw.js` | Fresh install shows it once; chosen lake opens on the map | M |
| T7 | ✅ Done (v0.16.0). PNG icons 192/512 + maskable + Apple touch icon generated from `icon.svg` | `icons/`, `manifest.webmanifest`, `index.html`, `sw.js` | Android shows a proper icon and install prompt | S |
| T8 | ✅ Done (v0.16.0). Open Graph + Twitter tags and a 1200×630 preview image | `index.html`, `og.png` | Facebook Sharing Debugger shows title, text, image | S |
| T9 | ✅ Done (v0.16.1). Remove the OSM Streets basemap (or swap to an allowed provider Nic picks) | `js/views/map.js` | No requests to tile.openstreetmap.org | S |
| T10 | Simplify and bundle contours for every DNR-mapped lake, loaded on demand | `tools/fetch_dnr.py`, workflow | Files under ~150 KB each, site under 1 GB, app loads them | L |
| T11 | ✅ Done (v0.16.2). Ask for persistent storage on first waypoint save | `js/db.js` | `navigator.storage.persisted()` true after saving | S |
| T12 | ✅ Done (#34). README rewrite for strangers (keep dev notes below) | `README.md` | A non-developer can install from it | S |
| T13 | Research only: NOAA/NWS API vs Open-Meteo paid plan for Plan tab; write findings | `docs/weather-options.md` | Comparison with costs and limits | S |
| T14 | "Save this lake for offline" button (contours, outline, chart, USGS tiles in bbox) | `js/views/map.js`, `sw.js` | Lake works in airplane mode after one tap | M |
| T15 | Tip jar link in About and welcome screen (after Nic makes the account) | `js/whatsnew.js`, welcome view | Link opens; behind a feature switch | S |
| T16 | ✅ Done (v0.16.2). Privacy note in About and README | `js/whatsnew.js`, `README.md` | Lists what leaves the phone and to whom | S |

---

## 12. Risks

| Risk | Effect | What to do |
|---|---|---|
| DNR map service blocks browser requests or goes down | No contours for non-bundled lakes | S1 now; T10 bundles everything |
| Many users load DNR/USGS live | Slow or blocked | Bundle data (T10); cache aggressively; small prefetch areas |
| Someone trusts a depth or goes through bad ice | Injury; liability | Safety note (v0.15.0, done), disclaimer (2.22), never show ice as "safe" |
| Phone wipes app storage | Lost waypoints | Persistent storage (T11, done), backup/export (1.8) |
| iPhone PWA limits | Half the audience has a worse app | iPhone pass (2.15); hide what doesn't work |
| License problem after launch | Forced to remove layers or income | DNR email (4.7) before any money; OSM dropped (T9, done) |
| Spot privacy | Users angry if spots leak | No server-side spots in season one |
| Launch in a dead part of the season | Few users | Aim for late January at the latest |

---

## 13. Decisions Nic needs to make

1. ~~Merge PR #11 (v0.15.0).~~ Done.
2. File the backlog in section 11 as GitHub issues (public), or keep it here only?
3. Turn on auto-merge for PRs that pass checks (after T1/T2)?
4. ~~Streets layer: remove, or pay for a provider?~~ Removed in v0.16.1.
5. Bug reports: GitHub Issues or a simple form?
6. Own domain or keep `nicsten.github.io/IceLog`?
7. Which money option first (suggested: tip jar at launch, sponsors next season)?
8. Send the DNR email (4.7)?
9. Launch date for the Facebook post.

---

## 14. Release checklist

Copy into every PR description:

- [ ] One feature only
- [ ] What's new entry written for someone on the ice
- [ ] `IL.VERSION` and `sw.js` `VERSION` bumped; `python3 build.py` passes
- [ ] New UI behind a `data-f` switch; nothing else switched on
- [ ] New JS files in `index.html` and `SHELL` in `sw.js`
- [ ] Tested on a phone (or say it wasn't)
- [ ] Any new data source added to the About card and section 10
