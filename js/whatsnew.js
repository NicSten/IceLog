/* What's new — one entry per release, newest first. Shown once as a popup the first time the app opens after an update,
   and any time under More → What's new.
   RELEASE CHECKLIST: bump IL.VERSION here AND VERSION in sw.js ('icelog-v' + same number), and add an entry on top.
   build.py refuses to build if they don't match. */
(function (IL) {
  IL.VERSION = '0.20.2';
  IL.CREDIT_DNR = 'Depth data: MN DNR';   // shown in the map corner whenever DNR contours, outlines or charts are on (DNR data license asks for credit)
  IL.CHANGELOG = [
    {
      v: '0.20.2', date: '2026-12-30', title: 'More map behind the drops',
      items: [
        ['🌡', 'Shorter drop list', 'The 🌡 Drop sheet shows your last three drops so you can see the map above it. Tap Show all for the rest.'],
        ['🔄', 'Updates come through whole', 'If you opened IceLog just before an update, it could keep running the old version. Fixed.'],
      ],
    },
    {
      v: '0.20.0', date: '2026-12-30', title: 'Temperature by depth',
      items: [
        ['🌡', 'Drops', 'New 🌡 Drop button on the map. Lower a thermometer down the hole, tap Type one in, then say where the hole was. It goes on the map with its depth and water temperatures. No beacon needed.'],
        ['🗺', 'Your own depth map', 'Six drops on a lake color in the bottom depth or the bottom temperature. Handy where the DNR has no depth lines, like Upper Red.'],
        ['🐟', 'Where to try', 'Mark fish on three drops and it shows water like those holes in green. Before that it needs six drops with temperatures, and then it’s only a guess, and it says so.'],
        ['📡', 'Fathom beacon', 'For a home-built Bluetooth beacon that isn’t for sale: after your first drop, tap Connect and pick it from the list. From then on its drops load by themselves until you close IceLog, and land where you were standing. Wrong spot? Tap the pin to move it. Chrome on Android only.'],
      ],
    },
    {
      v: '0.19.0', date: '2026-12-15', title: 'Quicker lake switching',
      items: [
        ['🔁', 'Recent lakes', 'Tap the lake name at the top of the map: the lakes you had on the map lately are in a Recent row up top. One tap puts that lake back on the GPS map.'],
        ['◎', 'Map button up top', 'When you pick a lake, Open on GPS map is now the big button right under its name, no scrolling down.'],
        ['🔎', 'Straight from search', 'Lake search results have a ◎ Map button that opens the lake on the GPS map in one tap.'],
      ],
    },
    {
      v: '0.18.0', date: '2026-12-15', title: 'Help turning on location',
      items: [
        ['📍', 'Location explained first', 'Before the phone asks for your location, the map now says why IceLog wants it (to show where you are and the depth under you) and that it stays on your phone. Tap Turn on when you’re ready.'],
        ['🔓', 'Location blocked?', 'If location is blocked, the map says so under the lake name. Tap How to fix for the steps on your phone, then Try again. You can also tap the GPS chip at the top right to bring this back.'],
      ],
    },
    {
      v: '0.17.1', date: '2026-12-15', title: 'Easier-to-read links',
      items: [
        ['🔗', 'Brighter links', 'Links like the DNR ice thickness guide (welcome screen and What’s new → About) are now light blue instead of dark blue, so you can read them on the dark screen in bright sun.'],
      ],
    },
    {
      v: '0.17.0', date: '2026-12-15', title: 'A welcome for new people',
      items: [
        ['👋', 'Welcome screen', 'Someone opening IceLog for the first time now sees what it does and picks their lake, by name or with Lakes near me. That lake becomes their home lake and opens on the map. You won’t see it, since you already have the app.'],
      ],
    },
    {
      v: '0.16.3', date: '2026-12-15', title: 'No more blank lakes',
      items: [
        ['📶', 'Depth map retry', 'If the DNR depth map can’t load (no signal, or the DNR site is busy), the map now says so under the lake name, with a Try again button. Once it loads it stays on your phone.'],
      ],
    },
    {
      v: '0.16.2', date: '2026-12-14', title: 'Your spots stay put',
      items: [
        ['💾', 'Safer storage', 'The first time you save a waypoint, IceLog asks the phone to keep its data even when storage runs low, so your spots don’t get cleared.'],
        ['🔒', 'Privacy note', 'What’s new → About now spells out what stays on your phone and what the map asks other services for.'],
      ],
    },
    {
      v: '0.16.1', date: '2026-12-14', title: 'Streets map removed',
      items: [
        ['🗺', 'Two basemaps', 'The ▤ layer list now has Satellite and Topo. Streets is gone: its map server doesn’t allow offline use or apps like this. Topo already shows roads and landings.'],
      ],
    },
    {
      v: '0.16.0', date: '2026-12-14', title: 'Better install and link previews',
      items: [
        ['📲', 'Proper app icon', 'IceLog now has full app icons, so Android shows a clean icon on your home screen and offers “Install app”. iPhone gets its own icon too.'],
        ['🔗', 'Link previews', 'Send the IceLog link in a text or post it on Facebook and it shows a preview: the name, a line about the app and a depth map picture.'],
        ['🏠', 'Opens on the map', 'The installed app now always opens straight to the map.'],
      ],
    },
    {
      v: '0.15.0', date: '2026-12-11', title: 'Data credits & ice safety',
      items: [
        ['ℹ', 'About IceLog', 'Tap the version number in the bottom-right corner of the map to open What’s new. At the bottom: where every map layer and number comes from, and a short safety note.'],
        ['🏷', 'Credit where it’s due', 'The map corner now says “Depth data: MN DNR” whenever DNR contours, lake outlines or a depth chart are showing.'],
        ['⚠', 'Not for navigation', 'Depths and charts are estimates from old DNR surveys. IceLog can’t tell you if ice is safe: check it yourself as you go.'],
      ],
    },
    {
      v: '0.14.1', date: '2026-12-09', title: 'Fix: + Waypoint button sometimes ignored taps',
      items: [
        ['🛠', '+ Waypoint works every time', 'After an Undo bar disappeared, an invisible copy of it could sit on top of the + Waypoint button and swallow taps. Fixed.'],
      ],
    },
    {
      v: '0.14.0', date: '2026-12-09', title: 'Depth where you’re standing',
      items: [
        ['⬇', 'Depth from GPS', 'The top of the map shows the depth under you, e.g. “⬇ ~18 ft”, worked out from the DNR contour lines on either side of you. Tap it to see which lines it’s between.'],
        ['👆', 'Depth anywhere', 'Press and hold any spot on the map to see the depth there, and drop a waypoint on it if you like. Tapping a waypoint shows its depth too.'],
        ['✛', 'Place by depth', 'When placing a waypoint with “Pick on map”, the depth under the ✛ updates as you move the map.'],
        ['ℹ', 'How good is it?', 'It’s an estimate from the DNR survey lines (usually 5 ft apart), not sonar. Inside the deepest line it says “30+ ft”, on a hump top “under 10 ft”. Lakes without DNR contours (like Upper Red) don’t show it.'],
      ],
    },
    {
      v: '0.13.1', date: '2026-12-09', title: 'Mark structure',
      items: [
        ['🪨', 'Structure waypoints', 'New waypoint types under STRUCTURE: Rock pile, Hump, Drop-off, Weeds and Water feature (inflow, spring, current). They show in green on the map.'],
        ['✏', 'Change type any time', 'Tap a pin to switch it between any of the types, like turning a Spot into a Rock pile once you’ve found it.'],
      ],
    },
    {
      v: '0.13.0', date: '2026-12-09', title: 'Waypoints you can move',
      items: [
        ['➕', 'Add a waypoint', 'Tap + Waypoint, pick Spot / Truck / Shack / Access, then drop it where you’re standing or choose “Pick on map” and line up the ✛.'],
        ['✋', 'Drag to move', 'Press and drag any pin to put it exactly where it belongs. An Undo button pops up in case you bumped one.'],
        ['✏', 'Tap to edit', 'Tap a pin to rename it, change its type, or delete it (with Undo, no “are you sure” box).'],
        ['🛻', 'Back to the truck', 'With a Truck waypoint set, the top of the map shows how far and which way it is. Tap it to see you and the truck together.'],
      ],
    },
    {
      v: '0.12.1', date: '2026-12-09', title: 'Updates arrive right away',
      items: [
        ['⬆', 'Tap to update', 'When a new version has downloaded, a bar at the bottom says “New version ready — tap to update”. If the app is in the background it just updates itself. No more running an old version for days.'],
        ['🔢', 'Version on the map', 'The version you’re running is shown in the bottom-right corner of the map.'],
        ['🛰', 'No black gaps when zooming out', 'After you stop moving, the map quietly loads the zoomed-out view around you, so pulling back or letting go of a pinch shows imagery straight away.'],
      ],
    },
    {
      v: '0.12.0', date: '2026-12-09', title: 'Chart overlay moves with the map',
      items: [
        ['🗺', 'No more lag', 'The DNR chart overlay now pinches, zooms and pans together with the map instead of vanishing and jumping into place after you let go.'],
        ['⚡', 'Map loads while you move', 'Map tiles now load during a pan or zoom (and keep a wider area ready around the screen), so the basemap doesn’t fall behind the overlay.'],
      ],
    },
    {
      v: '0.11.0', date: '2026-12-08', title: 'The math behind the bite score',
      items: [
        ['🧮', 'See the math', 'Plan → tap a day → “Why this score” now shows the sum, e.g. 50 + 15 + 8 − 6 = 67.'],
        ['🔬', 'How it works', 'Just below that, “How the bite score works” explains every factor (pressure, light, temperature swings, snow, moon), the points each one is worth, the science behind it and how solid that science is.'],
        ['🧊', 'Ice & comfort explained', 'The same section covers how best times, the comfort rating and the ice-thickness estimate are worked out, and what the score can’t know.'],
      ],
    },
    {
      v: '0.10.0', date: '2026-12-08', title: 'Forecast & bite outlook are back',
      items: [
        ['📅', 'Plan tab', 'New tab next to Map: 16-day forecast with a bite score for each day. Tap a day for why it scored that way, the best times, pressure and temperature, and an ice-thickness estimate.'],
        ['🎣', 'Pick lake + species', 'Choose the lake and what you’re after (walleye, perch, crappie…) at the top of Plan. Save a day as a trip and it shows under Upcoming trips.'],
        ['📋', 'Surveyed lakes', 'Explore (tap the lake name on the map) → 📋 DNR surveyed shows only lakes the DNR has netted, so species and catch rates are on file.'],
        ['➡', 'Explore → Plan', 'On a lake in Explore, “Plan a trip here” jumps straight to its forecast.'],
      ],
    },
    {
      v: '0.9.0', date: '2026-12-08', title: 'Just the map, for now',
      items: [
        ['🗺', 'Map only', 'The app now opens straight to a full-screen map with no tab bar. Everything else is switched off (not deleted) while the map gets polished.'],
        ['📄', 'Depth chart overlay', 'Tap 📄 to fade the DNR chart or line it up with the shoreline. ▤ switches satellite / topo and layers.'],
        ['🔎', 'Change lakes', 'Tap the lake name at the top to search or pick another lake.'],
        ['✋', 'Fewer buttons', 'Navigate, sharing, holes, waypoints, measuring, satellite dates, depth range and alarms are hidden for now.'],
        ['🟩', 'Messages on top', 'Pop-up messages now show near the top of the screen instead of hiding under the map buttons.'],
      ],
    },
    {
      v: '0.8.0', date: '2026-12-08', title: 'Alerts, ice hazards, sharing & a cleaner map',
      items: [
        ['🗺', 'Cleaner map', 'Opens in Look mode: just the map, ◎ to center on you. Tap ⚙ Tools for every button. It remembers which you used.'],
        ['🔔', 'Alerts', 'On Ice → Alerts: keep the screen on, tip-up check alarm (15–45 min), and a vehicle-move timer (2 h). Buzz, beep and notification.'],
        ['⚠', 'Ice hazards', 'Map → Tools → + Waypoint → Ice hazard. Trace pressure ridges and cracks, mark thin ice. Marks fade over 2 weeks, you get a buzz when you walk up on one, and navigation warns if your line crosses one.'],
        ['⤴', 'Share spots', 'Tap ⤴ on any pin to text it. It opens in IceLog, or in Google Maps for anyone without the app.'],
        ['📁', 'GPX / KML', 'More → Share & import: export a lake for Garmin/onX/Navionics, or import their files. Points land on the right lake and duplicates are skipped.'],
        ['🆕', 'What’s new', 'This screen. It shows up once after each update; find it again under More.'],
      ],
    },
    {
      v: '0.7.0', date: '2026-12-08', title: 'Depth charts for every lake',
      items: [
        ['📄', 'DNR charts everywhere', 'Scanned DNR depth charts are found for every lake that has one, saved for offline, and laid over the GPS map.'],
        ['🔎', 'Better lake search', 'Ranked by name match, then size (Mille Lacs is no longer buried under county matches).'],
        ['🗺', 'Explore → map', 'Opening a lake from Explore shows the whole lake first. Tap ◎ to follow your GPS.'],
        ['⚡', 'Faster data updates', 'The DNR data job only fetches what’s missing, so updates take minutes, not hours.'],
      ],
    },
    {
      v: '0.5.0', date: '2026-12-08', title: 'Map tools',
      items: [
        ['⇕', 'Depth range', 'Light up every spot between two depths. “Match this hole” finds more water like where you’re sitting.'],
        ['➤', 'Navigate', 'Tap any pin → Navigate for an arrow, distance and a buzz when you arrive. Tap “to truck” to head back.'],
        ['📏', 'Measure', 'Tap two points for distance and bearing.'],
        ['⚓', 'Public accesses', 'All ~3,000 DNR water accesses on the map and on each lake in Explore.'],
        ['🛰', 'Recent satellite', 'NASA Sentinel-2/Landsat images by date, to see ice-up and open water.'],
        ['▶', 'Past trips', 'More → Past trips: replay any day on the map with catches popping up in order.'],
        ['📍', 'Lakes near me', 'Explore ranks lakes within 25/50/100 mi by DNR catch rate for your species.'],
      ],
    },
    {
      v: '0.4.0', date: '2026-12-07', title: 'Trip planner & lake explorer',
      items: [
        ['📅', 'Trip planner', '16-day bite outlook from weather, pressure and moon.'],
        ['🔎', 'Explore Minnesota', 'Every DNR lake: species and catch rates, records, depth maps.'],
      ],
    },
  ];

  const card = (e, open = true) => `<div class="card"><h3>${IL.esc(e.title)} <span class="act">v${e.v} · ${IL.fmtDate(e.date + 'T12:00')}</span></h3>
    ${open ? `<div class="list">${e.items.map(([ic, h, t]) => `<div class="it" style="align-items:flex-start"><div class="sp" style="background:var(--bg2);color:var(--ice)">${ic}</div><div class="main"><b>${IL.esc(h)}</b><span style="white-space:normal">${IL.esc(t)}</span></div></div>`).join('')}</div>` : ''}</div>`;

  // About: safety note + where every layer and number comes from (needed before sharing the app with anyone)
  const SOURCES = [
    ['Depth contours, lake outlines, scanned depth charts, lake surveys, public accesses', 'Minnesota Department of Natural Resources (MN DNR). Used under the MN DNR data license; IceLog is not made or endorsed by the DNR.'],
    ['Satellite and topo basemaps', 'USGS The National Map (public domain).'],
    ['Recent satellite dates', 'NASA GIBS: Sentinel-2, Landsat, VIIRS (public domain).'],
    ['Weather and pressure', 'Open-Meteo.com (CC BY 4.0).'],
    ['Red Lake Nation boundary', 'US Census Bureau TIGERweb.'],
    ['Sun and moon times', 'Worked out on your phone (SunCalc).'],
    ['Map engine', 'Leaflet (BSD-2).'],
  ];
  const about = () => `<div class="card"><h3>About IceLog</h3>
    <p class="sm" style="white-space:normal;margin:0 0 8px"><b>⚠ Not for navigation.</b> Depths, contours and charts are estimates from DNR surveys that can be decades old. IceLog can’t see the ice: check thickness yourself every few steps, and follow the <a href="https://www.dnr.state.mn.us/safety/ice/thickness.html" target="_blank" rel="noopener">DNR ice safety guidelines</a>.</p>
    <p class="sm" style="white-space:normal;margin:0 0 4px"><b>🔒 Privacy.</b> No account, no ads, no tracking. Your waypoints, drops, trips and settings are stored only on this phone.</p>
    <p class="sm muted" style="white-space:normal;margin:0 0 8px">To draw the map, IceLog asks these services for the area you’re looking at: USGS (map tiles), MN DNR (depth lines and outline for the lake), Open-Meteo (weather for the lake you plan) and NASA (satellite dates). They see the area or lake, not who you are or your waypoints.</p>
    <div class="list">${SOURCES.map(([h, t]) => `<div class="it" style="align-items:flex-start"><div class="main"><b>${IL.esc(h)}</b><span style="white-space:normal">${IL.esc(t)}</span></div></div>`).join('')}</div></div>`;

  IL.views.whatsnew = {
    async render(el) {
      const back = IL.viewAllowed('more') ? '<a class="pill" href="#more" style="text-decoration:none">‹ More</a>' : `<a class="pill" href="#${IL.FEATURES.home}" style="text-decoration:none">‹ Map</a>`;
      el.innerHTML = IL.header('What’s new', `You’re on v${IL.VERSION}`, back) +
        `<div class="wrap">${IL.CHANGELOG.map((e) => card(e)).join('')}${about()}</div>`;
      await IL.db.setting('seenVersion', IL.VERSION);
    },
  };

  // after boot: first open on a new version → popup with that release's notes. Brand-new installs skip it.
  IL.whatsNew = async () => {
    if (window.IL_BUNDLED) return;                         // single-file preview: no popup
    const seen = await IL.db.setting('seenVersion');
    if (seen === IL.VERSION) return;
    if (!seen && (await IL.db.setting('firstRun'))) return IL.db.setting('seenVersion', IL.VERSION);
    const e = IL.CHANGELOG[0], m = document.createElement('div');
    m.className = 'modal';
    m.innerHTML = `<div class="card modalcard"><div class="sm muted" style="margin-bottom:4px">Updated to v${IL.VERSION}</div><h2 style="margin:0 0 10px">${IL.esc(e.title)}</h2>
      <div class="list" style="max-height:52vh;overflow:auto">${e.items.map(([ic, h, t]) => `<div class="it" style="align-items:flex-start"><div class="sp" style="background:var(--bg2);color:var(--ice)">${ic}</div><div class="main"><b>${IL.esc(h)}</b><span style="white-space:normal">${IL.esc(t)}</span></div></div>`).join('')}</div>
      <div class="grid2" style="margin-top:12px"><button class="btn" data-w="all">All updates</button><button class="btn pri" data-w="ok">Got it</button></div></div>`;
    document.body.appendChild(m);
    m.onclick = async (ev) => {
      const b = ev.target.closest('[data-w]'); if (!b && ev.target !== m) return;
      await IL.db.setting('seenVersion', IL.VERSION); m.remove();    // save first so a quick close/reload can't bring it back
      if (b?.dataset.w === 'all') IL.go('whatsnew');
    };
  };
})(window.IL);
