/* IceLog lake data: DNR info loaded from static files produced by tools/fetch_dnr.py.
   data/lakes-index.json         → [{dow,name,county,lat,lon,acres,maxDepthFt,hasSurvey,hasContours}]  (all MN lakes)
   data/lakes/<DOW>.json         → full record (survey CPUE + lengths, regs notes, links)
   data/lakes/<DOW>.contours.json→ GeoJSON depth contours (DNR bathymetry, ~1,900 lakes)
   data/boundaries/red-lake-nation.json → GeoJSON polygon (Census TIGER) for the no-go geofence
   Everything is fetched once, then cached by the service worker + IndexedDB → works offline. */
(function (IL) {
  const cacheJSON = async (url) => { try { const r = await fetch(url); if (!r.ok) throw 0; return await r.json(); } catch (e) { return null; } };

  IL.lakes = {
    index: null,
    async loadIndex() {
      if (IL.lakes.index) return IL.lakes.index;
      const idx = !window.IL_BUNDLED && (await cacheJSON('data/lakes-index.json'));
      IL.lakes.index = idx || (IL.LAKE_SEED || []).map(({ dow, name, county, lat, lon, acres, maxDepthFt }) => ({ dow, name, county, lat, lon, acres, maxDepthFt }));
      IL.lakes.indexSource = idx ? 'DNR index' : 'built-in seed';
      return IL.lakes.index;
    },
    search(q) {
      q = q.trim().toLowerCase(); if (!q) return [];
      // rank: name starts with query → name contains → DOW → county match; bigger lakes first within a rank
      const rank = (l) => { const n = l.name.toLowerCase(); return n.startsWith(q) ? 0 : n.includes(q) ? 1 : l.dow.startsWith(q) ? 2 : (l.county || '').toLowerCase().includes(q) ? 3 : 9; };
      return (IL.lakes.index || []).map((l) => [rank(l), l]).filter(([r]) => r < 9).sort((a, b) => a[0] - b[0] || (b[1].acres || 0) - (a[1].acres || 0)).slice(0, 30).map(([, l]) => l);
    },
    async info(dow) {
      let rec = await IL.db.get('lakeInfo', dow);
      if (!rec || rec.source === 'seed') {
        const fetched = !window.IL_BUNDLED && (await cacheJSON(`data/lakes/${dow}.json`));
        if (fetched) { rec = { ...fetched, dow }; await IL.db.put('lakeInfo', rec); }
      }
      return rec || (IL.LAKE_SEED || []).find((l) => l.dow === dow) || null;
    },
    // statewide species summary {dow:{d,s:[[code,cpue,avgWt]]}} — from DNR workflow, else built-in seed
    species: null,
    async loadSpecies() {
      if (IL.lakes.species) return IL.lakes.species;
      const j = !window.IL_BUNDLED && (await cacheJSON('data/lakes-species.json'));
      IL.lakes.species = j || IL.SPECIES_SEED || {};
      IL.lakes.speciesSource = j ? 'DNR surveys' : 'built-in (approximate)';
      return IL.lakes.species;
    },
    records: null,
    async loadRecords() {
      if (IL.lakes.records) return IL.lakes.records;
      const j = !window.IL_BUNDLED && (await cacheJSON('data/records.json'));
      IL.lakes.records = j || IL.RECORDS_SEED || []; IL.lakes.recordsSource = j ? 'DNR' : 'built-in';
      return IL.lakes.records;
    },
    // DNR depth contours + lake outline for ANY lake: bundled file → live DNR map service → cached on the phone for offline.
    // Returns GeoJSON, null if DNR has no map for the lake, undefined if it couldn't be loaded (no signal / DNR down).
    async contours(dow) { return dow ? IL.lakes.geo(dow, 'contours') : null; },
    async outline(dow) { return dow ? IL.lakes.geo(dow, 'outline') : null; },
    async geo(dow, kind) {
      const key = `${kind}:${dow}`;
      const hit = await IL.db.get('geo', key);
      // cached (incl. "none" = DNR has no map) — but a cached "none" for a lake the index says HAS contours was a
      // failed load from an older version, so try again when online
      const expected = (IL.lakes.index || []).find((l) => l.dow === dow)?.hasContours;
      if (hit && !(hit.data === null && expected && navigator.onLine)) return hit.data;
      if (window.IL_BUNDLED) return null;
      let data = await cacheJSON(`data/lakes/${dow}.${kind}.json`);
      // offline with nothing bundled/cached: undefined = "couldn't load, try again", never saved as "no map"
      if (!data) data = navigator.onLine ? await IL.lakes.dnrQuery(dow, kind) : undefined;
      if (data !== undefined) await IL.db.put('geo', { key, data, at: Date.now() });
      return data;
    },
    // returns GeoJSON, null if DNR has no data for the lake, undefined if the request failed (retry later)
    async dnrQuery(dow, kind) {
      const AGS = 'https://enterprise.gisdata.mn.gov/aghost/rest/services/us_mn_state_dnr';
      const q = async (url, params) => { const r = await fetch(url + '?' + new URLSearchParams({ outSR: 4326, f: 'geojson', ...params })); if (!r.ok) throw r.status; return r.json(); };
      try {
        if (kind === 'contours') {
          const feats = [];
          for (let off = 0; off < 20000; off += 2000) {
            const j = await q(`${AGS}/water_lake_bathymetry/MapServer/0/query`, { where: `dowlknum='${dow}'`, outFields: 'abs_depth', maxAllowableOffset: 0.00002, resultOffset: off, resultRecordCount: 2000 });
            const fs = j.features || []; fs.forEach((f) => (f.properties = { depth: Math.abs(f.properties.abs_depth ?? 0) })); feats.push(...fs);
            if (fs.length < 2000) break;
          }
          return feats.length ? { type: 'FeatureCollection', features: feats } : null;
        }
        // outline: bathymetry outline (has islands) → fallback to the fisheries lake polygon
        let j = await q(`${AGS}/water_lake_bathymetry/MapServer/1/query`, { where: `dowlknum='${dow}'`, outFields: 'island', maxAllowableOffset: 0.00003 });
        if (!j.features?.length) j = await q(`${AGS}/env_lakes_surveyed_by_mndnr/MapServer/0/query`, { where: `dowlknum='${dow}'`, outFields: 'dowlknum', maxAllowableOffset: 0.00003 });
        return j.features?.length ? j : null;
      } catch (e) { return undefined; }
    },
    async noGoZones() { return window.IL_BUNDLED ? null : cacheJSON('data/boundaries/red-lake-nation.json'); },
  };

  // point-in-polygon (GeoJSON [lon,lat] rings) for the geofence
  IL.geo = {
    inRing(pt, ring) { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c; } return c; },
    inFeature(lat, lon, f) {
      const g = f.geometry, polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      return polys.some((p) => IL.geo.inRing([lon, lat], p[0]) && !p.slice(1).some((h) => IL.geo.inRing([lon, lat], h)));
    },
    dist(a, b) { const R = 6371e3, r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r; const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); },
    bearing(a, b) { const r = Math.PI / 180, y = Math.sin((b[1] - a[1]) * r) * Math.cos(b[0] * r), x = Math.cos(a[0] * r) * Math.sin(b[0] * r) - Math.sin(a[0] * r) * Math.cos(b[0] * r) * Math.cos((b[1] - a[1]) * r); return (Math.atan2(y, x) / r + 360) % 360; },
    fmtDist(m) { const mi = m / 1609.34; return mi < 0.2 ? Math.round(m * 3.281) + ' ft' : mi.toFixed(2) + ' mi'; },
  };

  // Live GPS: one shared watcher; views subscribe via IL.on('gps', fn)
  IL.gps = {
    last: null, watchId: null, track: null,
    start() {
      if (IL.gps.watchId != null || !navigator.geolocation) return false;
      IL.gps.watchId = navigator.geolocation.watchPosition((p) => {
        const fix = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, heading: p.coords.heading, speed: p.coords.speed, at: p.timestamp };
        IL.gps.last = fix; IL.emit('gps', fix);
        if (IL.gps.track) { const prev = IL.gps.track.points.at(-1); if (!prev || IL.geo.dist(prev, [fix.lat, fix.lon]) > 8) { IL.gps.track.points.push([fix.lat, fix.lon, fix.at]); IL.db.put('tracks', IL.gps.track); } }
      }, (e) => IL.emit('gps:error', e), { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
      return true;
    },
    stop() { if (IL.gps.watchId != null) navigator.geolocation.clearWatch(IL.gps.watchId); IL.gps.watchId = null; },
    // where to turn location back on once it's been blocked — differs by phone and by browser tab vs installed app
    helpSteps() {
      const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
      const app = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
      const steps = ios
        ? ['Open the <b>Settings</b> app → <b>Privacy &amp; Security</b> → <b>Location Services</b>, and make sure it’s on.',
           'Scroll down to <b>Safari Websites</b> and pick <b>While Using the App</b>.',
           app ? 'Close IceLog fully (swipe it away) and open it again.' : 'In Safari, tap <b>aA</b> in the address bar → <b>Website Settings</b> → <b>Location</b> → <b>Allow</b>.']
        : /Android/.test(ua)
          ? ['Pull down from the top of the screen and make sure <b>Location</b> is on.',
             app ? 'Open <b>Chrome</b> → ⋮ → <b>Settings</b> → <b>Site settings</b> → <b>Location</b>, tap this site and pick <b>Allow</b>.'
                 : 'Tap the icon left of the web address → <b>Permissions</b> (or <b>Site settings</b>) → <b>Location</b> → <b>Allow</b>.']
          : ['Allow location for this site in your browser’s settings (usually the icon left of the web address).'];
      return '<ol style="margin:0;padding-left:20px">' + steps.map((t) => `<li style="margin:3px 0">${t}</li>`).join('') + '</ol><div style="margin-top:4px">Then tap Try again.</div>';
    },
    async record(sessionId) { IL.gps.track = (await IL.db.get('tracks', 'trk-' + sessionId)) || { id: 'trk-' + sessionId, sessionId, points: [] }; IL.gps.start(); },
  };
})(window.IL);

/* DNR scanned depth charts (LakeFinder "Lake depth map" PDFs). data/lakemaps.json = {pattern, ids:{dow:[mapid]}},
   data/charts/index.json = {dow:[png...]} for charts the workflow rendered for offline use. */
(function (IL) {
  let maps = null, local = null;
  const j = async (u) => { try { const r = await fetch(u); return r.ok ? r.json() : null; } catch (e) { return null; } };
  IL.lakes.chart = async (dow) => {
    if (window.IL_BUNDLED) return { pngs: [], pdfs: [] };
    maps ||= (await j('data/lakemaps.json')) || { ids: {} };
    local ||= (await j('data/charts/index.json')) || {};
    // exact PDF names for your main lakes (checked by the workflow); for other lakes, best guess = sheet 01, revision 0
    const ids = maps.ids?.[dow] || [];
    const pdfs = maps.urls?.[dow]?.length ? maps.urls[dow]
      : ids.map((id) => { id = String(id).toLowerCase().replace('.pdf', ''); return (maps.dir || 'https://files.dnr.state.mn.us/lakefind/data/lakemaps/') + (id.length >= 8 ? id : id + '010') + '.pdf'; });
    return { pngs: local[dow] || [], pdfs };
  };
})(window.IL);
// warm the offline cache with every chart the workflow rendered (a few MB) so they open on the ice with no signal
IL.lakes.prefetchCharts = async () => {
  if (window.IL_BUNDLED || !navigator.onLine) return;
  try { const r = await fetch('data/charts/index.json'); if (!r.ok) return; const idx = await r.json();
    for (const f of Object.values(idx).flat()) await fetch(f).catch(() => {}); } catch (e) {}
};

/* Public water access sites (DNR "Water Access Sites", ~3,000 statewide).
   data/access.json = {fields:[...], rows:[[lat,lon,name,launch,admin,lake,trailerSpots,alerts]]} from tools/fetch_dnr.py.
   No file yet → ask the DNR map service for just this lake's area and cache it on the phone.
   DNR's lake ID on these points is spotty (Upper Red has none), so we match by location, not DOW. */
(function (IL) {
  const AGS = 'https://enterprise.gisdata.mn.gov/aghost/rest/services/us_mn_state_dnr/struc_water_access_sites/MapServer/0/query';
  const toObj = ([lat, lon, name, launch, admin, lake, trailer, alerts]) => ({ lat, lon, name, launch, admin, lake, trailer, alerts });
  let all;

  IL.lakes.loadAccess = async () => {
    if (all !== undefined) return all;
    if (window.IL_BUNDLED) return (all = IL.ACCESS_SEED || null);
    try { const r = await fetch('data/access.json'); all = r.ok ? (await r.json()).rows.map(toObj) : null; } catch (e) { all = null; }
    return all;
  };

  // bounding box around a lake: its outline if we have it, else a circle sized from acreage
  IL.lakes.bbox = (lake, outline, padDeg = 0.012) => {
    if (outline?.features?.length) {
      const b = L.geoJSON(outline).getBounds();
      return { s: b.getSouth() - padDeg, w: b.getWest() - padDeg * 1.5, n: b.getNorth() + padDeg, e: b.getEast() + padDeg * 1.5 };
    }
    const acres = lake.acres || IL.lakes.index?.find((x) => x.dow === (lake.dow || lake.id))?.acres || 500;
    const r = (Math.sqrt((acres * 4046.86) / Math.PI) * 1.6) / 111000 + padDeg;
    return { s: lake.lat - r, n: lake.lat + r, w: lake.lon - r / 0.67, e: lake.lon + r / 0.67 };
  };
  const inBox = (p, b) => p.lat >= b.s && p.lat <= b.n && p.lon >= b.w && p.lon <= b.e;

  // access sites on/around one lake (sorted by name). [] = none, null = unknown (offline, never fetched)
  IL.lakes.accessFor = async (lake, outline) => {
    const b = IL.lakes.bbox(lake, outline);
    const list = await IL.lakes.loadAccess();
    if (list) return list.filter((p) => inBox(p, b)).sort((a, c) => a.name.localeCompare(c.name));
    const key = `access:${lake.dow || lake.id}`, hit = await IL.db.get('geo', key);
    if (hit) return hit.data;
    if (!navigator.onLine) return null;
    try {
      const r = await fetch(AGS + '?' + new URLSearchParams({ geometry: `${b.w},${b.s},${b.e},${b.n}`, geometryType: 'esriGeometryEnvelope', inSR: 4326, spatialRel: 'esriSpatialRelIntersects',
        outFields: 'access_name,launch_type,administrator,lake_name,trailer_parking_spaces_non_ada,alerts', outSR: 4326, f: 'json' }));
      const j = await r.json(); if (j.error) throw j.error;
      const data = (j.features || []).map(({ attributes: a, geometry: g }) => toObj([+g.y.toFixed(5), +g.x.toFixed(5), a.access_name || 'Public access', a.launch_type, a.administrator, a.lake_name, a.trailer_parking_spaces_non_ada, a.alerts]))
        .sort((a, c) => a.name.localeCompare(c.name));
      await IL.db.put('geo', { key, data, at: Date.now() });
      return data;
    } catch (e) { return null; }
  };

  IL.lakes.accessHtml = (p) => `<b>⚓ ${IL.esc(p.name.replace(/ Public Water Access Site$/i, ''))}</b><br>
    <span class="sm">${IL.esc(p.launch || 'Access')}${p.admin ? ' · ' + IL.esc(p.admin) : ''}${p.trailer ? ` · ${p.trailer} trailer spots` : ''}</span>
    ${p.alerts ? `<br><span class="sm warn">⚠ ${IL.esc(p.alerts)}</span>` : ''}`;
})(window.IL);
