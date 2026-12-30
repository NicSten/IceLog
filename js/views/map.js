/* MAP — live GPS, depth (DNR contours + your own drilled-hole depth map), catches, track, waypoints, no-go geofence,
   depth-range highlight, navigate-to, measure, public access, recent satellite imagery, and trip replay (#map?replay=<sessionId>) */
(function (IL) {
  const TILE_SOURCES = {
    // USGS National Map = public domain, OK to cache for offline. (OSM streets removed in v0.16.1: its tile server forbids offline use.)
    Satellite: { url: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}', attr: 'USGS The National Map', max: 16, cacheable: true },
    Topo: { url: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}', attr: 'USGS The National Map', max: 16, cacheable: true },
  };
  const DEPTH_COLORS = ['#cfeefe', '#9fdcf6', '#6cc2ec', '#3e9bd0', '#2a78b0', '#1d5a8f', '#14406d', '#0c2b4d'];
  const ZONE = [79, 209, 139];             // depth-range highlight color (#4fd18b)
  const ARRIVE_M = 9.1;                    // 30 ft
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const compass16 = (b) => ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'][Math.round(b / 22.5) % 16];

  // IDW interpolation of your drilled holes → color-banded depth image (1-ft bands = contour look).
  // With a depth band on, water inside the band is painted bright green and everything else fades back.
  IL.DEPTH_COLORS = DEPTH_COLORS;
  function depthImage(holes, band, bandFt = 1, colors = DEPTH_COLORS) {
    const lats = holes.map((h) => h.lat), lons = holes.map((h) => h.lon);
    const b = { s: Math.min(...lats), n: Math.max(...lats), w: Math.min(...lons), e: Math.max(...lons) };
    const W = 160, H = Math.round(W * ((b.n - b.s) / ((b.e - b.w) * Math.cos(48 * Math.PI / 180)))) || 160;
    const c = document.createElement('canvas'); c.width = W; c.height = H; const ctx = c.getContext('2d'), img = ctx.createImageData(W, H);
    const dmin = Math.min(...holes.map((h) => h.depthFt)), dmax = Math.max(...holes.map((h) => h.depthFt));
    const maxR = ((b.n - b.s) + (b.e - b.w)) / 9;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const lat = b.n - (y / H) * (b.n - b.s), lon = b.w + (x / W) * (b.e - b.w);
      let num = 0, den = 0, near = Infinity;
      for (const h of holes) { const d2 = (h.lat - lat) ** 2 + ((h.lon - lon) * 0.67) ** 2; near = Math.min(near, d2); const wgt = 1 / (d2 + 1e-9) ** 1.5; num += wgt * h.depthFt; den += wgt; }
      const i = (y * W + x) * 4;
      if (Math.sqrt(near) > maxR) { img.data[i + 3] = 0; continue; }       // don't extrapolate far from real data
      const raw = num / den, v = Math.floor(raw / bandFt) * bandFt;
      const k = Math.min(colors.length - 1, Math.max(0, Math.round(((v - dmin) / (dmax - dmin || 1)) * (colors.length - 1))));
      const inZone = band && raw >= band.min && raw <= band.max;
      const rgb = inZone ? ZONE : hex(colors[k]);
      img.data[i] = rgb[0]; img.data[i + 1] = rgb[1]; img.data[i + 2] = rgb[2]; img.data[i + 3] = !band ? 190 : inZone ? 215 : 70;
    }
    ctx.putImageData(img, 0, 0);
    return { url: c.toDataURL(), bounds: [[b.s, b.w], [b.n, b.e]], dmin, dmax };
  }

  // tile prefetch for offline — the service worker caches every tile request it sees
  const PREFETCHED = new Set();
  const tileXY = (lat, lon, z) => [Math.floor(((lon + 180) / 360) * 2 ** z), Math.floor(((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z)];
  async function downloadArea(map, layers, onProgress) {
    const bnd = map.getBounds(), tiles = [];
    for (const { url, max, min = 10, all = false } of layers) {
      // basemap: a few levels around the current zoom; coarse imagery (max z9–12): every level it has for this view
      const lo = all ? min : Math.max(min, map.getZoom() - 2), hi = all ? max : Math.min(max, map.getZoom() + 3);
      for (let z = lo; z <= hi; z++) {
        const [x0, y0] = tileXY(bnd.getNorth(), bnd.getWest(), z), [x1, y1] = tileXY(bnd.getSouth(), bnd.getEast(), z);
        for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) tiles.push(url.replace('{z}', z).replace('{x}', x).replace('{y}', y));
      }
    }
    if (tiles.length > 4000) return onProgress(`Too big (${tiles.length} tiles) — zoom in`);
    for (let i = 0; i < tiles.length; i += 6) { await Promise.all(tiles.slice(i, i + 6).map((u) => fetch(u, { mode: 'no-cors' }).catch(() => {}))); onProgress(`Saving map ${Math.min(tiles.length, i + 6)}/${tiles.length}`); }
    onProgress(`Saved ${tiles.length} tiles for offline`);
  }

  // position along a [lat,lon,t] track at time t (linear between points)
  const posAt = (pts, t) => {
    if (!pts.length) return null;
    if (t <= pts[0][2]) return pts[0]; if (t >= pts.at(-1)[2]) return pts.at(-1);
    const i = pts.findIndex((p) => p[2] > t), a = pts[i - 1], b = pts[i], f = (t - a[2]) / (b[2] - a[2] || 1);
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, t];
  };
  // "➤ Navigate here" + "⤴ Share" in pin popups — commented out for now (switches: navigate / share in js/features.js).
  // const navBtn = (name, lat, lon, kind = 'spot') => `<div class="row" style="gap:6px;margin-top:8px"><button class="btn sm pri" style="flex:1" data-nav="${lat},${lon}" data-name="${IL.esc(name)}">➤ Navigate here</button><button class="btn sm" title="Share" data-share="${lat},${lon}" data-name="${IL.esc(name)}" data-kind="${kind}">⤴</button></div>`;
  const navBtn = (name, lat, lon, kind = 'spot') => {
    const nav = IL.feat('navigate') ? `<button class="btn sm pri" style="flex:1" data-nav="${lat},${lon}" data-name="${IL.esc(name)}">➤ Navigate here</button>` : '';
    const share = IL.feat('share') ? `<button class="btn sm" title="Share" data-share="${lat},${lon}" data-name="${IL.esc(name)}" data-kind="${kind}">⤴</button>` : '';
    return nav || share ? `<div class="row" style="gap:6px;margin-top:8px">${nav}${share}</div>` : '';
  };

  IL.views.map = {
    async render(el) {
      const replayId = new URLSearchParams(location.hash.split('?')[1] || '').get('replay');
      const sid = await IL.db.setting('activeSession');
      const session = sid && (await IL.db.get('sessions', sid));
      const replay = replayId && (await IL.db.get('sessions', replayId));
      const lakes = await IL.db.all('lakes');
      // replay wins, then lake picked from Explore ("Open on GPS map"), then the active session's lake, then home lake
      const picked = IL.state.mapLake && lakes.find((l) => l.dow === IL.state.mapLake || l.id === IL.state.mapLake);
      const lake = (replay && lakes.find((l) => l.id === replay.lakeId)) || picked || (session && lakes.find((l) => l.id === session.lakeId)) || lakes.find((l) => l.primary) || lakes[0];
      if (!replay && lake) {                                   // remember it for the Recent row in Explore (quick lake swap)
        const key = lake.dow || lake.id, rec = (await IL.db.setting('recentLakes')) || [];
        if (rec[0]?.key !== key) IL.db.setting('recentLakes', [{ key, name: lake.name }, ...rec.filter((r) => r.key !== key)].slice(0, 6));
      }
      const [holes, allCatches, waypoints, tracks, spots] = await Promise.all(['holes', 'catches', 'waypoints', 'tracks', 'spots'].map((s) => IL.db.all(s)));
      const lakeHoles = holes.filter((h) => h.lakeId === lake.id);
      const catches = allCatches.filter((c) => (c.lakeId || spots.find((s) => s.id === c.spotId)?.lakeId) === lake.id && c.lat && (!replay || c.sessionId === replay.id));
      const track = tracks.find((t) => t.sessionId === (replay ? replay.id : sid));
      let truck = waypoints.find((w) => w.kind === 'truck' && w.lakeId === lake.id);
      const demo = await IL.db.setting('demo');
      const bandKey = 'depthBand:' + lake.id;
      let band = (await IL.db.setting(bandKey)) || null;          // {on,min,max}
      let nav = !replay && IL.feat('navigate') && IL.state.nav?.lakeId === lake.id ? IL.state.nav : null;

      // Look mode = just the map (pan/zoom, locate, Tools). Tools mode = every button. Remembered between visits.
      let mode = replay || !IL.feat('lookToggle') ? 'tools' : (await IL.db.setting('mapMode')) || 'look';
      el.innerHTML = `<div id="mapui" class="mapui ${mode}">
      <div id="map" style="position:fixed;inset:0 0 var(--navh) 0;background:#0e1d2b"></div>
      <div style="position:fixed;top:calc(10px + env(safe-area-inset-top));left:10px;right:10px;z-index:500;display:flex;flex-direction:column;gap:8px">
        <div class="card topcard" style="margin:0;padding:10px 12px;background:#152130ee">
          ${replay ? `<div class="row between"><b>▶ Replay · ${IL.esc(lake.name)}</b><a class="btn sm" href="#trips" style="text-decoration:none">✕ Exit</a></div>
            <div class="sm muted" style="margin-top:4px">${new Date(replay.startAt).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} · ${IL.fmtTime(replay.startAt)}–${IL.fmtTime(replay.endAt)} · ${catches.length} fish</div>`
          : `<div class="row between" style="gap:8px"><a href="#explore" style="color:inherit;text-decoration:none;font-weight:700;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${IL.esc(lake.name)} <span class="muted">›</span></a>
            <span class="row" style="gap:6px;flex:none"><button class="pill" id="depthChip" data-f="depthReadout" style="display:none;border:0;cursor:pointer;font-weight:700"></button><button class="pill" id="truckChip" data-f="truckChip" style="display:none;border:0;cursor:pointer;font-weight:700"></button><button class="pill" id="gpsChip" style="border:0;cursor:pointer"><span class="dot" id="gpsDot"></span><span id="gpsTxt">GPS off</span></button></span></div>
          <div class="grid3 sm tool" data-f="readouts" style="margin-top:8px;text-align:center">
            <div id="tTruck" style="cursor:pointer"><b id="dTruck" style="font-size:17px">–</b><div class="muted">to truck${truck ? ' ›' : ''}</div></div>
            <div><b id="dDepth" style="font-size:17px">–</b><div class="muted" id="dDepthK">est. depth</div></div>
            <div><b id="dSpeed" style="font-size:17px">–</b><div class="muted">mph</div></div>
          </div>
          <div id="geoWarn" class="sm bad" style="margin-top:6px;display:none"></div>
          <div id="gpsWarn" data-f="gpsHelp" class="sm" style="margin-top:6px;display:none"><div class="row between" style="gap:8px"><span id="gpsWarnTxt"></span><button class="btn sm" id="gpsAct" style="flex:none"></button></div><div id="gpsHow" class="muted" style="display:none;margin-top:6px"></div></div>
          <div id="dnrWarn" class="row between sm" data-f="contours" style="margin-top:6px;gap:8px;display:none"><span class="bad" id="dnrWarnTxt"></span><button class="btn sm" id="dnrRetry" style="flex:none">Try again</button></div>`}
        </div>
        <div class="card" id="navCard" style="margin:0;padding:10px 12px;background:#10301fee;border-color:var(--good);display:none">
          <div class="row" style="gap:12px">
            <svg id="navArrow" viewBox="0 0 40 40" width="54" height="54" style="flex:none;transition:transform .4s"><circle cx="20" cy="20" r="19" fill="#0b1118" stroke="#4fd18b" stroke-width="2"/><path d="M20 5 L29 31 L20 25 L11 31 Z" fill="#4fd18b"/></svg>
            <div style="flex:1;min-width:0"><div class="sm muted" id="navName" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis"></div>
              <div style="font-size:22px;font-weight:800" id="navDist">–</div><div class="sm" id="navHint">Waiting for GPS…</div></div>
            <button class="btn sm" id="navX">✕</button>
          </div>
        </div>
      </div>
      <div style="position:fixed;right:10px;bottom:calc(var(--navh) + ${replay ? 80 : 16}px);z-index:500;display:flex;flex-direction:column;gap:7px" class="mapbtns">
        <a class="btn tool" data-f="mnButton" href="#explore" title="Explore MN lakes" style="text-decoration:none;text-align:center">MN</a>
        <button class="btn tool" data-f="chart" id="bChart" title="DNR depth chart">📄</button>
        <button class="btn tool" data-f="satellite" id="bSat" title="Recent satellite">🛰</button>
        <button class="btn tool" data-f="depthBand" id="bBand" title="Depth range">⇕</button>
        <button class="btn tool" data-f="layers" id="bLayers" title="Layers">▤</button>
        <button class="btn tool" data-f="offline" id="bOffline" title="Save area offline">⤓</button>
        <button class="btn" id="bFollow" title="Center on me">◎</button>
        ${replay ? '' : '<button class="btn" data-f="lookToggle" id="bMode" title="Tools"></button>'}
      </div>
      ${replay ? `<div class="card" id="replayBar" style="position:fixed;left:10px;right:10px;bottom:calc(var(--navh) + 10px);z-index:600;margin:0;padding:10px 12px;background:#152130f5">
          <div class="row" style="gap:10px"><button class="btn sm pri" id="rPlay" style="width:52px">▶</button>
            <input type="range" id="rT" min="${replay.startAt}" max="${replay.endAt || Date.now()}" step="60000" value="${replay.startAt}" style="flex:1;padding:0">
            <b id="rLbl" style="width:58px;text-align:right">${IL.fmtTime(replay.startAt)}</b></div>
          <div class="sm muted" id="rInfo" style="margin-top:6px"></div></div>`
      : `<div class="tool" style="position:fixed;left:10px;bottom:calc(var(--navh) + 16px);z-index:500;display:flex;gap:8px">
        <button class="btn pri" data-f="holes" id="bHole">+ Hole depth</button>
        <button class="btn" data-f="waypoints" id="bWp">+ Waypoint</button>
        <button class="btn" data-f="drops" id="bDrop" title="Ice hole drops">🌡 Drop</button>
        <button class="btn" data-f="measure" id="bMeasure" title="Measure">📏</button>
      </div>`}
      <div id="xhair" class="xhair" style="display:none">✛</div>
      <div id="sheet" class="card tool" style="position:fixed;left:10px;right:64px;bottom:calc(var(--navh) + 70px);z-index:650;display:none;background:#152130f5;max-height:55vh;overflow:auto"></div></div>`;

      IL.applyFeatures(el);
      const map = L.map('map', { zoomControl: false, attributionControl: true }).setView([lake.lat, lake.lon], 13);
      const bases = {};
      // phones default to loading tiles only after a gesture ends (updateWhenIdle) → the basemap lagged behind the
      // chart overlay. Load while panning/zooming and keep a wider ring of tiles around the screen.
      const TILE_OPTS = { updateWhenIdle: false, updateWhenZooming: true, keepBuffer: 4 };
      Object.entries(TILE_SOURCES).forEach(([k, s]) => (bases[k] = L.tileLayer(s.url, { maxZoom: 19, maxNativeZoom: s.max, attribution: s.attr, ...TILE_OPTS })));
      if (!window.IL_BUNDLED) bases.Satellite.addTo(map); // preview sandbox can't load remote tiles
      map.attributionControl.setPrefix(`<a href="#whatsnew">IceLog v${IL.VERSION} · About</a>`);     // version you're running; tap → What's new + data credits + safety
      // when you stop moving, quietly load the next two zoomed-out levels around the view, so pulling back
      // (or the snap after a pinch) shows imagery straight away instead of black gaps. USGS tiles only (OK to cache).
      let prefetchT = null;
      map.on('moveend', () => {
        clearTimeout(prefetchT);
        prefetchT = setTimeout(() => {
          const name = Object.keys(bases).find((k) => map.hasLayer(bases[k])), src = TILE_SOURCES[name];
          if (!src?.cacheable || !navigator.onLine || window.IL_BUNDLED || replay) return;
          const b = map.getBounds().pad(0.75), z = Math.round(map.getZoom()), urls = [];
          for (const zz of [z - 1, z - 2]) {
            if (zz < 3 || zz > src.max) continue;
            const [x0, y0] = tileXY(b.getNorth(), b.getWest(), zz), [x1, y1] = tileXY(b.getSouth(), b.getEast(), zz);
            for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) urls.push(src.url.replace('{z}', zz).replace('{x}', x).replace('{y}', y));
          }
          urls.filter((u) => !PREFETCHED.has(u)).slice(0, 60).forEach((u) => { PREFETCHED.add(u); fetch(u, { mode: 'no-cors' }).catch(() => PREFETCHED.delete(u)); });
        }, 700);
      });
      map.createPane('imagery').style.zIndex = 250;        // recent satellite sits over the basemap, under depth + markers

      // --- my depth map (from holes) ---
      const overlays = {};
      let holeImg = null;
      const bandOn = () => (IL.feat('depthBand') && band?.on ? band : null);
      if (lakeHoles.length >= 6 && IL.feat('myDepth')) {
        const di = depthImage(lakeHoles, bandOn());
        holeImg = L.imageOverlay(di.url, di.bounds, { opacity: 0.85 });
        overlays['My depth map'] = L.layerGroup([holeImg,
          ...lakeHoles.map((h) => L.circleMarker([h.lat, h.lon], { radius: 2.5, color: '#fff', weight: 0, fillOpacity: 0.7 }).bindTooltip(`${h.depthFt} ft · ${h.bottom || ''}`))]).addTo(map);
        IL.state.depthRange = [di.dmin, di.dmax];
      } else IL.state.depthRange = null;
      // --- DNR contours (if fetch script produced them) ---
      const ldow = lakes.find((l) => l.id === lake.id)?.dow;
      const [dnr, outl] = await Promise.all([IL.lakes.contours(ldow), IL.lakes.outline(ldow)]);
      // depth at any point, read off the DNR contour lines (js/depthcalc.js) — null on lakes without contours (e.g. Upper Red)
      const dm = IL.feat('depthReadout') && dnr ? IL.depthModel(dnr, ldow) : null;
      const depthHere = (lat, lon) => { const r = dm?.at(lat, lon); return r ? { r, label: dm.label(r), detail: dm.detail(r) } : null; };
      // the depth map couldn't be loaded (no signal, or the DNR site is down): say so and offer a retry instead of a blank lake
      if (ldow && (dnr === undefined || outl === undefined) && IL.feat('contours') && IL.$('#dnrWarn')) {
        IL.$('#dnrWarnTxt').textContent = navigator.onLine ? 'Couldn’t load the DNR depth map — the DNR site may be busy.' : 'No signal — the DNR depth map loads once you’re online, then stays on your phone.';
        IL.$('#dnrWarn').style.display = '';
        IL.$('#dnrRetry').onclick = () => { IL.toast('Trying again…'); IL.render(); };
      }
      if (outl && IL.feat('outline')) overlays['Lake outline'] = IL.mapkit.outline(outl).addTo(map);
      let dnrLayer = null;
      if (dnr && IL.feat('contours')) { dnrLayer = IL.mapkit.contours(dnr); overlays['DNR depth map'] = dnrLayer.addTo(map); if (bandOn()) dnrLayer.setBand(band); }
      const lakeMaxDepth = Math.max(dnrLayer?.maxDepth || 0, IL.state.depthRange?.[1] || 0, lake.maxDepthFt || 0) || 30;
      // --- no-go zones (Red Lake Nation waters) ---
      const nogo = await IL.lakes.noGoZones();
      if (nogo && IL.feat('nogo')) overlays['No-go (tribal waters)'] = L.geoJSON(nogo, { attribution: 'Boundary: US Census', style: { color: '#ff5468', weight: 2, fillColor: '#ff5468', fillOpacity: 0.12, dashArray: '6 6' } }).addTo(map);
      // --- public water access (DNR) ---
      const accessLayer = L.layerGroup();
      if (IL.feat('access')) overlays['Public access'] = accessLayer.addTo(map);
      if (IL.feat('access')) IL.lakes.accessFor(lake, outl).then((pts) => (pts || []).forEach((p) =>
        L.marker([p.lat, p.lon], { icon: L.divIcon({ className: '', html: '<div class="accpin">⚓</div>', iconSize: [28, 28], iconAnchor: [14, 14] }) })
          .bindPopup(IL.lakes.accessHtml(p) + navBtn(p.name.replace(/ Public Water Access Site$/i, ''), p.lat, p.lon, 'access')).addTo(accessLayer)));
      // --- catches ---
      const catchLayer = L.layerGroup();
      const catchMarkers = catches.map((c) => {
        const s = IL.sp(c.species);
        const m = L.circleMarker([c.lat + (Math.random() - 0.5) * 0.0015, c.lon + (Math.random() - 0.5) * 0.002], { radius: 6, color: '#0b1118', weight: 1.5, fillColor: s.color, fillOpacity: 1 })
          .bindPopup(`<b>${s.name} ${c.lengthIn}"</b><br>${IL.esc(c.lure)}<br>${IL.fmtDate(c.at)} ${IL.fmtTime(c.at)} · ${c.depthFt} ft${navBtn(`${s.name} ${c.lengthIn}"`, c.lat, c.lon)}`);
        m.at = c.at; return m;
      });
      if (!replay) catchMarkers.forEach((m) => m.addTo(catchLayer));
      if (IL.feat('catches')) overlays['Catches'] = catchLayer.addTo(map);
      // --- spots + waypoints ---
      // --- spots + waypoints: a dot on the exact spot with its label above. Drag to move (Undo offered),
      //     tap to rename / change type / delete (Undo offered). Changes save in place — the map never jumps. ---
      const WP = { spot: ['●', 'Spot', '#e8f1f8'], truck: ['🛻', 'Truck', '#7cc8f0'], shack: ['🏠', 'Shack', '#e8f1f8'], access: ['🅿', 'Access', '#c9a4ff'],
        // structure — what's under the ice (green so it stands apart from camp/vehicle pins)
        rock: ['🪨', 'Rock pile', '#9be38a'], hump: ['⛰', 'Hump', '#9be38a'], dropoff: ['↘', 'Drop-off', '#9be38a'], weeds: ['🌿', 'Weeds', '#9be38a'], water: ['💧', 'Water feature', '#9be38a'] };
      const STRUCT = ['rock', 'hump', 'dropoff', 'weeds', 'water'];
      // type chips in two groups (General / Structure); attr = data-kind (popup) or data-k (new-waypoint sheet)
      const typeChips = (sel, attr, pad = '4px 9px', h = 34) => {
        const chip = (k) => `<button class="chip ${k === sel ? 'on' : ''}" data-${attr}="${k}" style="min-height:${h}px;padding:${pad}">${WP[k][0]} ${WP[k][1]}</button>`;
        return `<div class="chips" style="gap:5px">${Object.keys(WP).filter((k) => !STRUCT.includes(k)).map(chip).join('')}</div>
          <div class="sm muted" style="margin:8px 0 4px;font-weight:700;letter-spacing:.04em">STRUCTURE</div><div class="chips" style="gap:5px">${STRUCT.map(chip).join('')}</div>`;
      };
      const look = (w, store) => (store === 'spots' ? ['★', 'Spot', '#f2c14e'] : WP[w.kind] || WP.spot);
      const wpIcon = (w, store) => { const [ic, , col] = look(w, store);
        return L.divIcon({ className: 'wpicon', iconSize: [0, 0], html: `<div class="wplabel" style="background:${col}">${ic} ${IL.esc(w.name)}</div><div class="wpdot" style="background:${col}"></div>` }); };
      const pinLayer = L.layerGroup(), pins = new Map();       // id → marker (marker.w = record, marker.store = 'waypoints' | 'spots')
      const wpPopup = (w, store) => `<div class="wpedit" data-id="${w.id}">
        <input class="wpname" value="${IL.esc(w.name)}" placeholder="Name" enterkeyhint="done">
        ${store === 'waypoints' ? `<div style="margin:8px 0 4px">${typeChips(w.kind, 'kind')}</div>`
          : `<div class="sm muted" style="margin:6px 0 2px">${w.depthFt != null ? w.depthFt + ' ft' : ''}${w.structure ? ' · ' + IL.esc(w.structure) : ''}</div>`}
        ${(() => { const d = depthHere(w.lat, w.lon); return d ? `<div class="sm" style="margin:6px 0 0"><b>⬇ ${d.label}</b> <span class="muted">· ${d.detail}</span></div>` : ''; })()}
        <div class="sm faint" style="margin:4px 0 8px">Press and drag the pin to move it.</div>
        ${navBtn(w.name, w.lat, w.lon, w.kind)}
        <button class="btn sm" data-wpdel="1" style="width:100%;color:var(--bad)">🗑 Delete</button></div>`;
      const pinsChanged = () => {
        truck = [...pins.values()].find((m) => m.store === 'waypoints' && m.w.kind === 'truck')?.w || null;
        updTruck(IL.state.lastFix);
        IL.emit('waypoints');
      };
      const updTruck = (f) => {          // 🛻 chip: distance + direction from you to the truck waypoint
        const tc = IL.$('#truckChip'); if (!tc) return;
        tc.style.display = truck ? '' : 'none'; if (!truck) return;
        tc.textContent = f ? `🛻 ${IL.geo.fmtDist(IL.geo.dist([f.lat, f.lon], [truck.lat, truck.lon]))} ${IL.weather.compass(IL.geo.bearing([f.lat, f.lon], [truck.lat, truck.lon]))}` : '🛻 Truck';
      };
      let topZ = 1000;
      const toFront = (m) => m.setZIndexOffset((topZ += 10));    // the pin you just added / moved / edited sits on top of its neighbours
      const addPin = (w, store) => {
        const m = L.marker([w.lat, w.lon], { icon: wpIcon(w, store), draggable: !replay, autoPan: true, autoPanPadding: [60, 120] }).addTo(pinLayer);
        m.w = w; m.store = store;
        m.bindPopup(() => wpPopup(m.w, store), { minWidth: 230, offset: [0, -26], autoPanPaddingTopLeft: [10, 90] });
        m.on('dragstart', () => { m.closePopup(); follow = false; toFront(m); });
        m.on('popupopen', () => toFront(m));     // don't let follow-me move the map under your finger
        m.on('dragend', async () => {
          const prev = { lat: m.w.lat, lon: m.w.lon }, ll = m.getLatLng();
          m.w = { ...m.w, lat: +ll.lat.toFixed(6), lon: +ll.lng.toFixed(6) }; await IL.db.put(store, m.w); pinsChanged();
          IL.snack(`Moved ${m.w.name}`, 'Undo', async () => { m.w = { ...m.w, ...prev }; m.setLatLng([prev.lat, prev.lon]); await IL.db.put(store, m.w); pinsChanged(); });
        });
        pins.set(w.id, m); return m;
      };
      const removePin = async (m) => {
        const { w, store } = m; m.closePopup(); pinLayer.removeLayer(m); pins.delete(w.id); await IL.db.del(store, w.id); pinsChanged();
        IL.snack(`Deleted ${w.name}`, 'Undo', async () => { await IL.db.put(store, w); addPin(w, store); pinsChanged(); });
      };
      if (IL.feat('pins')) {
        spots.filter((s) => s.lakeId === lake.id).forEach((s) => addPin(s, 'spots'));
        waypoints.filter((w) => w.lakeId === lake.id && w.kind !== 'hazard').forEach((w) => addPin(w, 'waypoints'));
        overlays['Spots & waypoints'] = pinLayer.addTo(map);
      }
      updTruck(IL.state.lastFix);
      // --- ice hazards: fade with age (ice changes daily); 30 d+ only on the "old" layer ---
      const hazards = waypoints.filter((w) => w.lakeId === lake.id && w.kind === 'hazard');
      const hazPopup = (h) => `<b>${IL.hazards.type(h)[1]} ${IL.esc(IL.hazards.label(h))}</b><br><span class="sm ${IL.hazards.fresh(h) ? 'warn' : 'muted'}">Seen ${IL.hazards.ageText(h)}${h.line ? ` · ${IL.geo.fmtDist(h.line.reduce((m, p, i) => (i ? m + IL.geo.dist(h.line[i - 1], p) : 0), 0))} long` : ''}</span>${h.note ? `<br><span class="sm">${IL.esc(h.note)}</span>` : ''}
        <div class="row" style="gap:6px;margin-top:8px"><button class="btn sm pri" style="flex:1" data-seen="${h.id}">Still there</button><button class="btn sm" data-sharewp="${h.id}">⤴</button><button class="btn sm" data-delwp="${h.id}">🗑</button></div>`;
      const hazDraw = (h) => {
        const op = IL.hazards.opacity(h), [name, ic] = IL.hazards.type(h), tag = `${ic} ${IL.esc(h.name && h.name !== name ? h.name : name)} · ${IL.hazards.ageText(h).replace(' ago', '')}`;
        const lbl = L.marker(h.line ? h.line[Math.floor(h.line.length / 2)] : [h.lat, h.lon], { icon: L.divIcon({ className: '', html: `<div class="hzpin" style="opacity:${op}">${tag}</div>` }) }).bindPopup(hazPopup(h));
        return h.line ? L.layerGroup([L.polyline(h.line, { color: '#ff5468', weight: 6, opacity: op, dashArray: h.htype === 'crack' ? '3 9' : null }).bindPopup(hazPopup(h)), lbl]) : lbl;
      };
      if (IL.feat('hazards')) {
        overlays['Ice hazards'] = L.layerGroup(hazards.filter((h) => !IL.hazards.old(h)).map(hazDraw)).addTo(map);
        overlays['Old hazards (30 d+)'] = L.layerGroup(hazards.filter(IL.hazards.old).map(hazDraw));
      }
      const freshHaz = hazards.filter(IL.hazards.fresh);
      // --- track ---
      let trackLine = null;
      if (track?.points.length && (replay || IL.feat('track'))) { trackLine = L.polyline(track.points.map((p) => [p[0], p[1]]), { color: '#ff7a2f', weight: 3, dashArray: '2 6' }); overlays[replay ? 'Track' : 'Today’s track'] = trackLine.addTo(map); }
      // --- scanned DNR chart laid over the map (auto-aligned by the data job, or aligned by hand) ---
      const chart = await IL.lakes.chart(lake.dow || lake.id);
      let chartLayer = null, chartKey = null, corners = null, align = null;
      if (chart.pngs.length && IL.feat('chartOverlay')) {
        const png = chart.pngs[0]; chartKey = png.split('/').pop().replace('.png', '');
        align = await IL.chartAlign.get(chartKey);
        if (!align) { const im = await new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = png; }); align = IL.chartAlign.guess(lake, im?.naturalWidth || 1600, im?.naturalHeight || 1100, outl); }
        corners = { tl: align.tl, tr: align.tr, bl: align.bl };
        chartLayer = new IL.AffineImage(png, corners, { opacity: 0.6 });
        overlays['DNR chart overlay'] = chartLayer.addTo(map);
      }
      L.control.layers(Object.fromEntries(Object.entries(bases)), overlays, { position: 'topright', collapsed: false }).addTo(map);
      const layerCtl = IL.$('.leaflet-control-layers', el); if (layerCtl) { layerCtl.style.marginTop = '130px'; layerCtl.style.display = 'none'; layerCtl.classList.add('tool'); }
      const scale = L.control.scale({ imperial: true, metric: false, position: 'bottomleft' }).addTo(map);
      const bottomRow = ['holes', 'waypoints', 'measure', 'drops'].some(IL.feat);
      const placeScale = () => (scale.getContainer().style.marginBottom = replay ? '128px' : mode === 'tools' && bottomRow ? '62px' : '6px');   // clear the bottom button row
      placeScale();
      const fitPts = replay && track?.points.length ? track.points.map((p) => [p[0], p[1]]) : [...lakeHoles, ...waypoints.filter((w) => w.lakeId === lake.id)].map((p) => [p.lat, p.lon]);
      const sp0 = spots.find((x) => x.id === session?.spotId);
      if (!replay && sp0 && sp0.lakeId === lake.id) map.setView([sp0.lat + 0.004, sp0.lon + 0.012], 13);
      else if (fitPts.length) map.fitBounds(L.latLngBounds(fitPts), { paddingTopLeft: [10, 140], paddingBottomRight: [60, 160] });

      // --- depth legend (holes) / zone legend ---
      const legend = L.control({ position: 'bottomleft' }); let legendEl = null;
      legend.onAdd = () => (legendEl = L.DomUtil.create('div', 'zlegend tool'));
      const drawLegend = () => {
        if (!legendEl) return;
        const b = bandOn();
        legendEl.style.display = b || IL.state.depthRange ? '' : 'none';
        legendEl.innerHTML = b ? `<span style="display:inline-block;width:14px;height:10px;background:#4fd18b;vertical-align:middle"></span> Zone ${b.min}–${b.max} ft`
          : IL.state.depthRange ? `My depth map (ft)<div style="display:flex;margin-top:4px">${DEPTH_COLORS.map((c) => `<span style="width:16px;height:10px;background:${c}"></span>`).join('')}</div><div style="display:flex;justify-content:space-between"><span>${IL.state.depthRange[0]}</span><span>${IL.state.depthRange[1]}</span></div>` : '';
      };
      legend.addTo(map); legendEl.style.marginBottom = '6px'; drawLegend();

      // --- depth estimate under a point: your holes first, else nearest DNR contour ---
      const estDepth = (lat, lon) => {
        if (lakeHoles.length) { let num = 0, den = 0; lakeHoles.forEach((h) => { const w = 1 / ((h.lat - lat) ** 2 + ((h.lon - lon) * 0.67) ** 2 + 1e-9) ** 1.5; num += w * h.depthFt; den += w; }); return num / den; }
        return null;
      };

      // ================= depth-range highlight =================
      const applyBand = async () => {
        const b = bandOn();
        if (holeImg) holeImg.setUrl(depthImage(lakeHoles, b).url);
        dnrLayer?.setBand(b);
        drawLegend(); IL.$('#bBand').classList.toggle('pri', !!b);
        await IL.db.setting(bandKey, band);
      };
      IL.$('#bBand').classList.toggle('pri', !!bandOn());
      const sheet = IL.$('#sheet');
      const openSheet = (html, onClick) => { document.getElementById('snack')?.classList.remove('show'); sheet.style.display = 'block'; sheet.innerHTML = html; sheet.onclick = onClick; };
      IL.$('#bBand').onclick = () => {
        if (sheet.style.display === 'block' && sheet.dataset.k === 'band') { sheet.style.display = 'none'; return; }
        sheet.dataset.k = 'band';
        band ||= { on: true, min: Math.round(lakeMaxDepth * 0.45), max: Math.round(lakeMaxDepth * 0.75) };
        band.on = true; applyBand();
        const here = IL.state.lastFix && estDepth(IL.state.lastFix.lat, IL.state.lastFix.lon);
        const draw = () => openSheet(`<h3>Depth range <span class="act" id="xs">close</span></h3>
          <p class="sm muted" style="margin:0 0 10px">Lights up every spot between these depths — on your hole map${dnrLayer ? ' and the DNR contours' : ''}.</p>
          <label class="f">Shallow edge</label><div class="stepper"><button data-s="min:-1">−</button><div class="val">${band.min}'</div><button data-s="min:1">+</button></div>
          <label class="f">Deep edge</label><div class="stepper"><button data-s="max:-1">−</button><div class="val">${band.max}'</div><button data-s="max:1">+</button></div>
          ${here ? `<button class="btn full" style="margin-top:10px" data-here="1">Match this hole: ${Math.max(0, Math.round(here) - 1)}–${Math.round(here) + 1} ft</button>` : ''}
          <button class="btn full" style="margin-top:10px" data-off="1">Turn off</button>`, async (e) => {
            const t = e.target.closest('button,[id]'); if (!t) return;
            if (t.id === 'xs') { sheet.style.display = 'none'; return; }
            if (t.dataset.off) { band.on = false; await applyBand(); sheet.style.display = 'none'; return; }
            if (t.dataset.here) { band.min = Math.max(0, Math.round(here) - 1); band.max = Math.round(here) + 1; }
            if (t.dataset.s) { const [k, d] = t.dataset.s.split(':'); band[k] = Math.max(0, band[k] + +d); if (band.min > band.max) band[k === 'min' ? 'max' : 'min'] = band[k]; }
            await applyBand(); draw();
          });
        draw();
      };

      // ================= ice hole drops (js/dropbook.js) =================
      if (!replay && IL.feat('drops')) await IL.dropBook.attach({ map, lake, sheet, openSheet, depthImage, dnrLayer, restoreBand: () => dnrLayer?.setBand(bandOn()), setFollow: (v) => { follow = v; } });

      // ================= navigate to a point =================
      const navLine = L.polyline([], { color: '#4fd18b', weight: 3, dashArray: '8 8', interactive: false });
      const navDot = L.circleMarker([0, 0], { radius: 10, color: '#4fd18b', weight: 3, fillOpacity: 0.15, interactive: false });
      let course = null, prevFix = null, arrived = false;
      const setNav = (t) => {
        nav = t; IL.state.nav = t; arrived = false;
        IL.$('#navCard').style.display = t ? 'block' : 'none';
        if (!t) { map.removeLayer(navLine); map.removeLayer(navDot); return; }
        IL.$('#navName').textContent = '➤ ' + t.name;
        navDot.setLatLng([t.lat, t.lon]).addTo(map); navLine.addTo(map);
        if (IL.state.lastFix) updateNav(IL.state.lastFix); else if (replay) IL.$('#navHint').textContent = 'Live GPS is off during replay';
        map.closePopup();
      };
      const updateNav = (f) => {
        if (!nav) return;
        const me = [f.lat, f.lon], to = [nav.lat, nav.lon], d = IL.geo.dist(me, to), brg = IL.geo.bearing(me, to);
        navLine.setLatLngs([me, to]);
        IL.$('#navDist').textContent = IL.geo.fmtDist(d);
        const rel = course == null ? null : ((brg - course + 540) % 360) - 180;
        IL.$('#navArrow').style.transform = `rotate(${rel == null ? brg : rel}deg)`;
        IL.$('#navHint').innerHTML = d < ARRIVE_M ? '<b class="good">You’re here</b>'
          : rel == null ? `Head <b>${compass16(brg)}</b> (${Math.round(brg)}°) · arrow is north-up until you move`
          : Math.abs(rel) < 15 ? `Straight ahead · ${compass16(brg)}` : `Turn <b>${rel < 0 ? 'left' : 'right'}</b> ${Math.round(Math.abs(rel))}° · ${compass16(brg)}`;
        const hit = d > ARRIVE_M && IL.hazards.onRoute(freshHaz, me, to);
        if (hit) IL.$('#navHint').innerHTML += `<div class="bad" style="margin-top:3px">⚠ Straight line crosses ${IL.esc(IL.hazards.label(hit.h))} in ${IL.geo.fmtDist(hit.at)} — go around</div>`;
        IL.$('#navCard').style.borderColor = hit ? 'var(--bad)' : 'var(--good)';
        if (d < ARRIVE_M && !arrived) { arrived = true; navigator.vibrate?.([300, 120, 300, 120, 600]); IL.toast(`Arrived · ${nav.name}`); }
        if (d > ARRIVE_M * 2.5) arrived = false;
      };
      IL.$('#navX').onclick = () => setNav(null);
      IL.$('#map').addEventListener('click', async (e) => {      // #map is rebuilt each render → no stacked handlers
        const b = e.target.closest('[data-nav]');
        if (b) { const [lat, lon] = b.dataset.nav.split(',').map(Number); setNav({ name: b.dataset.name, lat, lon, lakeId: lake.id }); return; }
        const wh = e.target.closest('[data-wphere]');
        if (wh) { map.closePopup(); const [lat, lon] = wh.dataset.wphere.split(',').map(Number); return newWp('spot', '', lat, lon); }
        const ed = e.target.closest('.wpedit'), pm = ed && pins.get(ed.dataset.id);
        if (pm) {
          if (e.target.closest('[data-wpdel]')) return removePin(pm);
          const kb = e.target.closest('[data-kind]');
          if (kb) { pm.w = { ...pm.w, kind: kb.dataset.kind }; await IL.db.put(pm.store, pm.w); pm.setIcon(wpIcon(pm.w, pm.store)); IL.$$('[data-kind]', ed).forEach((c) => c.classList.toggle('on', c === kb)); pinsChanged(); }
          return;
        }
        const sh = e.target.closest('[data-share]');
        if (sh) { const [lat, lon] = sh.dataset.share.split(',').map(Number); return IL.share.point({ name: sh.dataset.name, lat, lon, kind: sh.dataset.kind }); }
        const shw = e.target.closest('[data-sharewp]');
        if (shw) { const w = waypoints.find((x) => x.id === shw.dataset.sharewp); return w && IL.share.point({ ...w, name: IL.hazards.label(w) }); }
        const seen = e.target.closest('[data-seen]');
        if (seen) { const w = waypoints.find((x) => x.id === seen.dataset.seen); w.seenAt = Date.now(); await IL.db.put('waypoints', w); IL.emit('waypoints'); IL.toast('Marked as still there today'); return IL.render(); }
        const del = e.target.closest('[data-delwp]');
        if (del && IL.confirm('Delete this?')) { await IL.db.del('waypoints', del.dataset.delwp); IL.emit('waypoints'); IL.render(); }
      });
      IL.$('#map').addEventListener('change', async (e) => {           // rename from the popup
        const inp = e.target.closest('.wpname'), pm = inp && pins.get(inp.closest('.wpedit').dataset.id); if (!pm) return;
        pm.w = { ...pm.w, name: inp.value.trim() || look(pm.w, pm.store)[1] }; await IL.db.put(pm.store, pm.w); pm.setIcon(wpIcon(pm.w, pm.store)); pinsChanged(); IL.toast('Renamed');
      });
      IL.$('#map').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.classList.contains('wpname')) e.target.blur(); });
      if (IL.$('#depthChip')) IL.$('#depthChip').onclick = () => IL.toast(`${IL.$('#depthChip').dataset.detail || ''} · DNR map estimate`);
      if (IL.$('#truckChip')) IL.$('#truckChip').onclick = () => { if (!truck) return; const f = IL.state.lastFix; follow = false;
        f ? map.fitBounds(L.latLngBounds([[f.lat, f.lon], [truck.lat, truck.lon]]), { paddingTopLeft: [30, 120], paddingBottomRight: [70, 120], maxZoom: 17 }) : map.setView([truck.lat, truck.lon], Math.max(map.getZoom(), 15)); };
      if (truck && IL.$('#tTruck') && IL.feat('navigate')) IL.$('#tTruck').onclick = () => setNav({ name: truck.name, lat: truck.lat, lon: truck.lon, lakeId: lake.id });
      if (nav) setNav(nav);

      // ================= recent satellite imagery =================
      let imgLayer = null;
      const img = (IL.state.imagery ||= { src: 's2', date: null, op: 0.9, on: false });
      const showImagery = () => {
        if (imgLayer) { map.removeLayer(imgLayer); imgLayer = null; }
        IL.$('#bSat').classList.toggle('pri', img.on && !!img.date);
        if (!img.on || !img.date || window.IL_BUNDLED) return;
        const s = IL.imagery.SOURCES[img.src];
        imgLayer = L.tileLayer(IL.imagery.url(img.src, img.date), { pane: 'imagery', updateWhenIdle: false, keepBuffer: 4, maxZoom: 19, maxNativeZoom: s.max, minZoom: 3, opacity: img.op, attribution: `NASA GIBS · ${s.name} ${img.date}` }).addTo(map);
      };
      showImagery();
      IL.$('#bSat').onclick = async () => {
        if (sheet.style.display === 'block' && sheet.dataset.k === 'sat') { sheet.style.display = 'none'; return; }
        sheet.dataset.k = 'sat';
        const draw = async () => {
          const s = IL.imagery.SOURCES[img.src];
          openSheet(`<h3>Recent satellite <span class="act" id="xs">close</span></h3><p class="sm muted">Loading dates…</p>`, null);
          const dates = await IL.imagery.dates(img.src, s.sparse ? 30 : 14);
          if (!img.date || !dates.includes(img.date)) img.date = dates[0];
          img.on = true; showImagery();
          openSheet(`<h3>Recent satellite <span class="act" id="xs">close</span></h3>
            <div class="chips" style="gap:6px">${Object.entries(IL.imagery.SOURCES).map(([k, x]) => `<button class="chip ${k === img.src ? 'on' : ''}" data-src="${k}" style="min-height:38px;padding:6px 10px">${x.name} <small class="muted">${x.res}</small></button>`).join('')}</div>
            <div class="chips" id="imgDates" style="flex-wrap:nowrap;overflow-x:auto;gap:6px;margin-top:10px">${dates.map((d) => `<button class="chip ${d === img.date ? 'on' : ''}" data-date="${d}" style="min-height:38px;padding:6px 10px;flex:none">${new Date(d + 'T12:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}<span class="cov"></span></button>`).join('')}</div>
            <label class="f">Opacity</label><input type="range" id="imgOp" min="0.2" max="1" step="0.05" value="${img.op}" style="padding:0">
            <p class="sm faint" style="margin:8px 0 0">${s.sparse ? '30 m passes every 2–3 days; ● = got a picture of this lake that day, ○ = no pass. Clouds look white like snow-covered ice — dark = open water.' : 'Daily, but only 250 m — good for “is the big lake locked up?”, not for spots.'} Satellite can’t tell you ice is safe.</p>
            <button class="btn full" style="margin-top:10px" data-off="1">Hide imagery</button>`, async (e) => {
              const t = e.target.closest('button,[id]'); if (!t) return;
              if (t.id === 'xs') { sheet.style.display = 'none'; return; }
              if (t.dataset.off) { img.on = false; showImagery(); sheet.style.display = 'none'; return; }
              if (t.dataset.src) { img.src = t.dataset.src; img.date = null; return draw(); }
              if (t.dataset.date) { img.date = t.dataset.date; IL.$$('#imgDates .chip').forEach((c) => c.classList.toggle('on', c === t)); showImagery(); }
            });
          IL.$('#imgOp').oninput = (e) => { img.op = +e.target.value; imgLayer?.setOpacity(img.op); };
          // label which dates actually covered this lake (HLS only; quietly skipped if GIBS blocks pixel reads)
          if (s.sparse && !window.IL_BUNDLED && navigator.onLine) {
            const c = map.getCenter(), src = img.src;
            for (const chip of IL.$$('#imgDates .chip')) {
              if (img.src !== src || !document.body.contains(chip)) break;
              const f = await IL.imagery.coverage(src, chip.dataset.date, c.lat, c.lng);
              if (f != null) { chip.querySelector('.cov').textContent = f > 0.15 ? ' ●' : ' ○'; chip.style.opacity = f > 0.15 ? 1 : 0.5; }
            }
          }
        };
        draw();
      };

      // ================= measure =================
      let measuring = false, mPts = [];
      const mLine = L.polyline([], { color: '#f2c14e', weight: 3, interactive: false }), mDots = L.layerGroup();
      const mClear = () => { mPts = []; mLine.setLatLngs([]); mDots.clearLayers(); mLine.unbindTooltip(); };
      if (IL.$('#bMeasure')) IL.$('#bMeasure').onclick = () => {
        measuring = !measuring; IL.$('#bMeasure').classList.toggle('pri', measuring); mClear();
        if (measuring) { mLine.addTo(map); mDots.addTo(map); IL.toast('Tap two points to measure'); } else { map.removeLayer(mLine); map.removeLayer(mDots); }
      };
      let drawing = null;                                     // {htype, note, pts} while tracing a ridge/crack
      const drawLine = L.polyline([], { color: '#ff5468', weight: 6, dashArray: '10 6', interactive: false });
      map.on('click', (e) => {
        if (drawing) { drawing.pts.push([+e.latlng.lat.toFixed(6), +e.latlng.lng.toFixed(6)]); drawLine.setLatLngs(drawing.pts).addTo(map); drawing.redraw(); return; }
        if (!measuring) return;
        if (mPts.length === 2) mClear();
        mPts.push([e.latlng.lat, e.latlng.lng]);
        L.circleMarker(e.latlng, { radius: 5, color: '#0b1118', weight: 2, fillColor: '#f2c14e', fillOpacity: 1, interactive: false }).addTo(mDots);
        mLine.setLatLngs(mPts);
        if (mPts.length === 2) {
          const d = IL.geo.dist(mPts[0], mPts[1]), brg = IL.geo.bearing(mPts[0], mPts[1]);
          mLine.bindTooltip(`${IL.geo.fmtDist(d)} · ${Math.round(d * 1.0936)} yd · ${compass16(brg)} ${Math.round(brg)}°`, { permanent: true, direction: 'center', className: 'mtip' }).openTooltip();
        }
      });

      // ================= live GPS dot =================
      const me = L.circleMarker([0, 0], { radius: 8, color: '#fff', weight: 3, fillColor: '#3e9bd0', fillOpacity: 1 });
      const acc = L.circle([0, 0], { radius: 10, color: '#3e9bd0', weight: 1, fillOpacity: 0.12 });
      // replay follows the track; opened from Explore → show the whole lake first (tap ◎ to follow GPS)
      let follow = !replay && !picked;
      if (picked && !replay) { const fb = outl ? L.geoJSON(outl).getBounds() : chartLayer ? L.latLngBounds([corners.tl, corners.tr, corners.bl]) : null; if (fb?.isValid()) map.fitBounds(fb, { paddingTopLeft: [10, 130], paddingBottomRight: [60, 150] }); }
      const onFix = (f) => {
        const ll = [f.lat, f.lon];
        if (!map.hasLayer(me)) { acc.addTo(map); me.addTo(map); }
        me.setLatLng(ll); acc.setLatLng(ll).setRadius(f.acc || 10);
        if (follow) map.panTo(ll, { animate: true });
        if (trackLine && IL.gps.track) trackLine.setLatLngs(IL.gps.track.points.map((p) => [p[0], p[1]]));
        // direction of travel: phone heading when moving, else from the last fix ≥ 6 m away
        if (f.heading != null && !isNaN(f.heading) && (f.speed || 0) > 0.6) course = f.heading;
        else if (prevFix && IL.geo.dist([prevFix.lat, prevFix.lon], ll) > 6) course = IL.geo.bearing([prevFix.lat, prevFix.lon], ll);
        if (!prevFix || IL.geo.dist([prevFix.lat, prevFix.lon], ll) > 6) prevFix = f;
        IL.$('#gpsDot').className = 'dot live'; IL.$('#gpsTxt').textContent = `±${Math.round((f.acc || 0) * 3.281)} ft${f.sim ? ' · sim' : ''}`;
        updTruck(f);
        if (dm) { const d = depthHere(f.lat, f.lon), dc = IL.$('#depthChip'); dc.style.display = d ? '' : 'none'; if (d) { dc.textContent = `⬇ ${d.label}`; dc.dataset.detail = d.detail; } }
        if (truck) { const d = IL.geo.dist(ll, [truck.lat, truck.lon]); IL.$('#dTruck').textContent = IL.geo.fmtDist(d) + ' ' + IL.weather.compass(IL.geo.bearing(ll, [truck.lat, truck.lon])); }
        const ed = estDepth(...ll), b = bandOn(), inZ = ed != null && b && ed >= b.min && ed <= b.max;
        IL.$('#dDepth').textContent = ed ? ed.toFixed(1) + "'" : '–'; IL.$('#dDepth').className = inZ ? 'good' : '';
        IL.$('#dDepthK').textContent = inZ ? 'in your zone' : 'est. depth';
        IL.$('#dSpeed').textContent = f.speed != null ? (f.speed * 2.237).toFixed(1) : '0.0';
        const inNoGo = nogo?.features?.some((ft) => IL.geo.inFeature(f.lat, f.lon, ft));
        const w = IL.$('#geoWarn'); w.style.display = inNoGo ? 'block' : 'none'; if (inNoGo) { w.textContent = '⛔ You are inside Red Lake Nation waters — closed to non-band members'; navigator.vibrate?.([400, 200, 400]); }
        IL.state.lastFix = f;
        updateNav(f);
      };

      if (replay) {
        // ================= trip replay =================
        const pts = track?.points || [];
        const t0 = replay.startAt, t1 = replay.endAt || Date.now();
        const done = L.polyline([], { color: '#ff7a2f', weight: 4 }).addTo(map);
        const ghost = L.circleMarker([0, 0], { radius: 9, color: '#fff', weight: 3, fillColor: '#ff7a2f', fillOpacity: 1 });
        trackLine?.setStyle({ opacity: 0.35 });
        let playing = null;
        const step = (t) => {
          IL.$('#rT').value = t; IL.$('#rLbl').textContent = IL.fmtTime(t);
          done.setLatLngs(pts.filter((p) => p[2] <= t).map((p) => [p[0], p[1]]));
          const p = posAt(pts, t); if (p) ghost.setLatLng([p[0], p[1]]).addTo(map);
          catchMarkers.forEach((m) => (m.at <= t ? catchLayer.addLayer(m) : catchLayer.removeLayer(m)));
          const n = catchMarkers.filter((m) => m.at <= t).length;
          IL.$('#rInfo').textContent = `${IL.fmtMin(t - t0)} in · ${n} fish so far${pts.length ? '' : ' · no GPS track saved for this trip'}`;
        };
        IL.$('#rT').oninput = (e) => step(+e.target.value);
        IL.$('#rPlay').onclick = () => {
          if (playing) { clearInterval(playing); playing = null; IL.$('#rPlay').textContent = '▶'; return; }
          let t = +IL.$('#rT').value; if (t >= t1) t = t0;
          const dt = Math.max(60e3, (t1 - t0) / 240);            // whole trip in ~24 s
          IL.$('#rPlay').textContent = '❚❚';
          playing = IL.every(100, () => { t = Math.min(t1, t + dt); step(t); if (t >= t1) { clearInterval(playing); playing = null; IL.$('#rPlay').textContent = '▶'; } });
        };
        step(t0);
      } else if (demo || window.IL_BUNDLED) {
        IL.onView('gps', (f) => { if (document.body.contains(IL.$('#map'))) onFix(f); });
        // SIMULATED GPS for the demo: wander around the current spot
        let k = 0; const c0 = spots.find((s) => s.id === session?.spotId && s.lakeId === lake.id) || lake;
        const tick = () => { k++; IL.emit('gps', { lat: c0.lat + 0.0022 * Math.sin(k / 9), lon: c0.lon + 0.0035 * Math.cos(k / 13), acc: 4 + (k % 5), speed: 0.6, at: Date.now(), sim: true }); };
        tick(); IL.every(1500, tick);
      } else {
        IL.onView('gps', (f) => { if (document.body.contains(IL.$('#map'))) onFix(f); });
        // location: explain before the browser asks; if it's blocked, say how to turn it back on (feature `gpsHelp`)
        const startGps = async () => { await IL.gps.record(sid || 'adhoc'); if (IL.gps.last) onFix(IL.gps.last); };
        const help = IL.feat('gpsHelp');
        const gw = IL.$('#gpsWarn');
        const hideGw = () => { gw.style.display = 'none'; IL.$('#gpsHow').style.display = 'none'; };
        const askGps = () => {             // the browser hasn't asked yet: say why first, then let them tap to get the browser's prompt
          IL.$('#gpsWarnTxt').textContent = 'Turn on location to see where you are on the lake and the depth under you. It stays on your phone.';
          IL.$('#gpsAct').textContent = 'Turn on';
          IL.$('#gpsAct').onclick = () => { hideGw(); IL.$('#gpsTxt').textContent = 'Finding you…'; startGps(); };
          gw.style.display = '';
        };
        const blockedGps = () => {         // denied: browsers won't ask again, so explain where to allow it for this phone
          IL.$('#gpsTxt').textContent = 'GPS blocked';
          if (!help) return;
          IL.$('#gpsWarnTxt').innerHTML = '<span class="bad">Location is blocked, so IceLog can’t show where you are.</span>';
          IL.$('#gpsAct').textContent = 'How to fix';
          IL.$('#gpsAct').onclick = () => { const h = IL.$('#gpsHow'); h.style.display = h.style.display === 'none' ? '' : 'none'; };
          IL.$('#gpsHow').innerHTML = IL.gps.helpSteps() + '<button class="btn sm" id="gpsRetry" style="margin-top:8px">Try again</button>';
          IL.$('#gpsRetry').onclick = () => { IL.toast('Trying again…'); IL.$('#gpsTxt').textContent = 'Finding you…'; hideGw(); IL.gps.stop(); startGps(); };
          gw.style.display = '';
        };
        IL.onView('gps', () => { if (document.body.contains(gw)) hideGw(); });
        IL.onView('gps:error', (e) => { if (e.code === 1) blockedGps(); else IL.$('#gpsTxt').textContent = 'No fix'; });
        // ask the browser what it would do (Chrome, Safari 16+, Firefox); without the API, just start like before
        const perm = help ? await navigator.permissions?.query({ name: 'geolocation' }).catch(() => null) : null;
        if (perm) perm.onchange = () => { if (perm.state === 'granted' && document.body.contains(gw)) { hideGw(); IL.gps.stop(); startGps(); } };
        if (perm?.state === 'denied') { IL.gps.stop(); blockedGps(); }
        else if (perm?.state === 'prompt' && IL.gps.watchId == null) askGps();
        else await startGps();
        IL.$('#gpsChip').onclick = () => {   // tap the GPS chip to bring the explainer / fix steps back
          if (!help) return;
          if (gw.style.display !== 'none') return hideGw();
          if (IL.$('#gpsTxt').textContent === 'GPS blocked') { blockedGps(); IL.$('#gpsHow').style.display = ''; }
          else if (IL.gps.watchId == null) askGps();
        };
      }
      map.on('dragstart', () => { follow = false; IL.$('#bFollow').style.color = ''; });
      IL.$('#bFollow').onclick = () => { follow = !replay; IL.$('#bFollow').style.color = 'var(--ice)'; if (IL.state.lastFix && !replay) map.panTo([IL.state.lastFix.lat, IL.state.lastFix.lon]); };
      // chart button: with an overlay → opacity / align panel; without → full-screen chart viewer
      IL.$('#bChart').onclick = () => {
        if (!chartLayer) return IL.openChart(lake.dow || lake.id, lake.name);
        const p = IL.$('#chartPanel'); p.style.display = p.style.display === 'none' ? 'block' : 'none';
      };
      if (chartLayer) {
        const label = { manual: 'aligned by you', auto: 'auto-aligned', 'auto-low': 'auto-aligned — check it', guess: 'rough placement — align it' }[align.source];
        IL.$('#mapui').insertAdjacentHTML('beforeend', `<div id="chartPanel" class="card tool" style="position:fixed;left:10px;right:64px;bottom:calc(var(--navh) + ${bottomRow ? 70 : 16}px);z-index:650;background:#152130f5;display:${align.source === 'auto' || align.source === 'manual' ? 'none' : 'block'}">
          <div class="row between"><b>DNR chart overlay</b><span class="sm ${align.source === 'manual' || align.source === 'auto' ? 'good' : 'warn'}" id="alSrc">${label}</span></div>
          <label class="f">Opacity</label><input type="range" id="chOp" min="0.15" max="1" step="0.05" value="0.6" style="padding:0">
          <div class="grid3" style="margin-top:10px"><button class="btn sm" id="chAlign">Align</button><button class="btn sm" id="chFull">Full screen</button><button class="btn sm" id="chReset">Reset</button></div>
          <p class="sm faint" id="alHelp" style="margin:8px 0 0;display:none">Drag <b>✥</b> to slide the chart, <b>⟳</b> to turn + resize it. Line up the shoreline with the satellite/DNR outline, then tap Done.</p></div>`);
        IL.$('#chOp').oninput = (e) => chartLayer.setOpacity(+e.target.value);
        IL.$('#chFull').onclick = () => IL.openChart(lake.dow || lake.id, lake.name);
        IL.$('#chReset').onclick = async () => { await IL.chartAlign.reset(chartKey); IL.toast('Back to automatic placement'); IL.render(); };
        let hMove = null, hRot = null;
        const icon = (t) => L.divIcon({ className: '', html: `<div class="alh">${t}</div>`, iconSize: [44, 44], iconAnchor: [22, 22] });
        IL.$('#chAlign').onclick = async () => {
          if (hMove) {                                   // Done
            map.removeLayer(hMove); map.removeLayer(hRot); hMove = hRot = null; follow = true;
            await IL.chartAlign.save(chartKey, corners); IL.$('#chAlign').textContent = 'Align'; IL.$('#alHelp').style.display = 'none';
            IL.$('#alSrc').textContent = 'aligned by you'; IL.$('#alSrc').className = 'sm good'; IL.toast('Chart alignment saved'); return;
          }
          follow = false; IL.$('#chAlign').textContent = 'Done'; IL.$('#alHelp').style.display = 'block';
          map.fitBounds(L.latLngBounds([corners.tl, corners.tr, corners.bl]), { padding: [30, 30] });
          let last;
          hMove = L.marker(IL.chartAlign.centre(corners), { draggable: true, icon: icon('✥'), zIndexOffset: 1000 }).addTo(map)
            .on('dragstart', (e) => (last = e.target.getLatLng())).on('drag', (e) => { const n = e.target.getLatLng(); corners = IL.chartAlign.move(corners, [last.lat, last.lng], [n.lat, n.lng]); last = n; chartLayer.setCorners(corners); hRot.setLatLng(IL.chartAlign.handle(corners)); });
          hRot = L.marker(IL.chartAlign.handle(corners), { draggable: true, icon: icon('⟳'), zIndexOffset: 1000 }).addTo(map)
            .on('dragstart', (e) => (last = e.target.getLatLng())).on('drag', (e) => { const n = e.target.getLatLng(); corners = IL.chartAlign.rotScale(corners, [last.lat, last.lng], [n.lat, n.lng]); last = n; chartLayer.setCorners(corners); hMove.setLatLng(IL.chartAlign.centre(corners)); });
        };
      }
      IL.$('#bLayers').onclick = () => { if (layerCtl) layerCtl.style.display = layerCtl.style.display === 'none' ? 'block' : 'none'; };
      IL.$('#bOffline').onclick = () => {
        const name = Object.keys(bases).find((k) => map.hasLayer(bases[k])), src = TILE_SOURCES[name];
        if (!src?.cacheable) return IL.toast('Switch to Satellite or Topo to save offline');
        if (window.IL_BUNDLED) return IL.toast('Preview can’t load map tiles — works in the installed app');
        const jobs = [{ url: src.url, max: src.max }];
        if (imgLayer) { const s = IL.imagery.SOURCES[img.src]; jobs.push({ url: IL.imagery.url(img.src, img.date), max: s.max, min: Math.max(6, s.max - 4), all: true }); }
        downloadArea(map, jobs, (m) => IL.toast(m));
      };

      // ================= Look / Tools =================
      const setMode = async (m) => {
        mode = m; IL.$('#mapui').className = 'mapui ' + m; placeScale();
        IL.$('#bMode').innerHTML = m === 'look' ? '⚙<small style="display:block;font-size:10px;margin-top:-2px">Tools</small>' : '✕<small style="display:block;font-size:10px;margin-top:-2px">Done</small>';
        IL.$('#bMode').classList.toggle('pri', m === 'tools');
        if (m === 'look') {                      // leaving tools: close panels, stop measuring / tracing
          sheet.style.display = 'none'; if (layerCtl) layerCtl.style.display = 'none';
          if (measuring) IL.$('#bMeasure').click();
          if (drawing) { drawing = null; map.removeLayer(drawLine); }
        }
        await IL.db.setting('mapMode', m);
      };
      if (!replay) { IL.$('#bMode').onclick = () => setMode(mode === 'look' ? 'tools' : 'look'); setMode(mode); }

      if (replay) return;
      // --- bottom sheet: drop a hole with flasher depth / mark waypoint ---
      IL.$('#bHole').onclick = () => {
        const f = IL.state.lastFix; if (!f) return IL.toast('Waiting for GPS…');
        let d = Math.round((estDepth(f.lat, f.lon) || 12) * 2) / 2, bottom = 'mud';
        sheet.dataset.k = 'hole';
        const draw = () => openSheet(`<h3>New hole <span class="act" id="xs">close</span></h3>
          <div class="stepper"><button id="dm">−</button><div class="val">${d}'</div><button id="dp">+</button></div>
          <div class="chips" style="margin:10px 0">${['mud', 'sand', 'gravel', 'rock', 'weeds'].map((b) => `<button class="chip ${b === bottom ? 'on' : ''}" data-b="${b}">${b}</button>`).join('')}</div>
          <button class="btn pri full" id="hs">Save hole @ ${f.lat.toFixed(5)}, ${f.lon.toFixed(5)}</button>`, async (e) => {
            const t = e.target;
            if (t.id === 'xs') sheet.style.display = 'none';
            if (t.id === 'dm') { d = Math.max(0, d - 0.5); draw(); }
            if (t.id === 'dp') { d += 0.5; draw(); }
            if (t.dataset.b) { bottom = t.dataset.b; draw(); }
            if (t.id === 'hs') { await IL.db.put('holes', { lakeId: lake.id, sessionId: sid, lat: f.lat, lon: f.lon, depthFt: d, bottom, at: Date.now() }); IL.toast(`Hole saved · ${d} ft`); IL.render(); }
          });
        draw();
      };
      const saveWp = async (w) => { await IL.db.put('waypoints', { lakeId: lake.id, at: Date.now(), ...w }); IL.emit('waypoints'); IL.render(); };
      const hazardSheet = () => {
        let htype = 'ridge';
        const draw = () => openSheet(`<h3>Ice hazard <span class="act" id="xs">close</span></h3>
          <div class="chips" style="gap:6px">${Object.entries(IL.hazards.TYPES).map(([k, [n, ic]]) => `<button class="chip ${k === htype ? 'on' : ''}" data-ht="${k}" style="min-height:38px;padding:6px 10px">${ic} ${n}</button>`).join('')}</div>
          <input id="hn" placeholder="Note (optional) — e.g. heaved 2 ft, wet" style="margin-top:10px">
          <div class="grid2" style="margin-top:10px"><button class="btn" data-hpt="1">📍 Mark where I am</button><button class="btn pri" data-hline="1">✎ Trace a line</button></div>
          <p class="sm faint" style="margin:8px 0 0">Trace ridges and cracks by tapping along them on the map. Marks fade over 2 weeks — tap “Still there” to refresh one.</p>`, async (e) => {
            const t = e.target.closest('button,[id]'); if (!t) return;
            if (t.id === 'xs') { sheet.style.display = 'none'; return; }
            if (t.dataset.ht) { htype = t.dataset.ht; IL.$$('[data-ht]', sheet).forEach((c) => c.classList.toggle('on', c === t)); return; }
            const note = IL.$('#hn').value.trim() || null, base = { kind: 'hazard', htype, name: IL.hazards.TYPES[htype][0], note, seenAt: Date.now() };
            if (t.dataset.hpt) { const f = IL.state.lastFix; if (!f) return IL.toast('Waiting for GPS… or trace it on the map'); IL.toast('Hazard saved'); return saveWp({ ...base, lat: f.lat, lon: f.lon }); }
            if (t.dataset.hline) startDraw(base);
          });
        draw();
      };
      const startDraw = (base) => {
        follow = false; drawing = { ...base, pts: [] };
        if (measuring) IL.$('#bMeasure').click();
        drawing.redraw = () => openSheet(`<h3>Tracing ${IL.esc(base.name.toLowerCase())}</h3>
          <p class="sm muted" style="margin:0 0 10px">Tap along it on the map · ${drawing.pts.length} point${drawing.pts.length === 1 ? '' : 's'}${drawing.pts.length > 1 ? ' · ' + IL.geo.fmtDist(drawing.pts.reduce((m, p, i) => (i ? m + IL.geo.dist(drawing.pts[i - 1], p) : 0), 0)) : ''}</p>
          <div class="grid3"><button class="btn sm" data-dx="cancel">Cancel</button><button class="btn sm" data-dx="undo" ${drawing.pts.length ? '' : 'disabled'}>Undo</button><button class="btn sm pri" data-dx="save" ${drawing.pts.length > 1 ? '' : 'disabled'}>Save</button></div>`, async (e) => {
            const a = e.target.closest('[data-dx]')?.dataset.dx; if (!a) return;
            if (a === 'undo') { drawing.pts.pop(); drawLine.setLatLngs(drawing.pts); return drawing.redraw(); }
            const d = drawing; drawing = null; map.removeLayer(drawLine); sheet.style.display = 'none';
            if (a === 'save') { const { pts, redraw, ...w } = d; IL.toast('Hazard saved'); saveWp({ ...w, lat: pts[0][0], lon: pts[0][1], line: pts }); }
          });
        drawing.redraw();
      };
      // + Waypoint: pick a type, then drop it where you're standing or put it under the crosshair. Drag to fine-tune after.
      const newWp = async (kind, name, lat, lon) => {
        const w = { id: IL.uid(), lakeId: lake.id, kind, name: name || WP[kind][1], lat: +lat.toFixed(6), lon: +lon.toFixed(6), at: Date.now() };
        await IL.db.put('waypoints', w); const m = addPin(w, 'waypoints'); toFront(m); pinsChanged();
        IL.snack(`Added ${w.name} — drag it to adjust`, 'Undo', () => removePin(m));
      };
      const pickOnMap = (kind, name) => {
        follow = false; IL.$('#xhair').style.display = 'block';
        let lastT = 0, pend = null;
        const calc = () => { lastT = Date.now(); const el = IL.$('#pxDepth'), c = map.getCenter(), d = depthHere(c.lat, c.lng); if (el) el.textContent = d ? `⬇ ${d.label} under the ✛` : ''; };
        // ~8 updates/s while the map slides (a lookup on a big lake like Mille Lacs takes ~15 ms), exact on release
        const showDepth = (e) => { clearTimeout(pend); if (e?.type === 'moveend' || Date.now() - lastT > 120) calc(); else pend = setTimeout(calc, 120); };
        const done = () => { IL.$('#xhair').style.display = 'none'; sheet.style.display = 'none'; clearTimeout(pend); map.off('move moveend', showDepth); };
        map.on('move moveend', showDepth);
        openSheet(`<h3>Place ${IL.esc(name || WP[kind][1])}</h3><p class="sm muted" style="margin:0 0 6px">Move the map so the ✛ is on the spot.</p><p class="good" id="pxDepth" style="margin:0 0 10px;font-weight:800"></p>
          <div class="grid2"><button class="btn" data-px="cancel">Cancel</button><button class="btn pri" data-px="place">Place here</button></div>`, (e) => {
            const a = e.target.closest('[data-px]')?.dataset.px; if (!a) return;
            done(); if (a === 'place') { const c = map.getCenter(); newWp(kind, name, c.lat, c.lng); }
          });
        showDepth();
      };
      // press and hold anywhere → depth there (+ drop a waypoint on it)
      map.on('contextmenu', (e) => {
        const d = depthHere(e.latlng.lat, e.latlng.lng);
        if (!d && !IL.feat('waypoints')) return;
        L.popup({ offset: [0, -4] }).setLatLng(e.latlng).setContent(`${d ? `<b style="font-size:16px">⬇ ${d.label}</b><div class="sm muted">${d.detail}</div>` : '<span class="sm muted">No DNR depth map for this lake</span>'}
          ${IL.feat('waypoints') ? `<button class="btn sm" style="width:100%;margin-top:8px" data-wphere="${e.latlng.lat},${e.latlng.lng}">＋ Waypoint here</button>` : ''}`).openOn(map);
      });
      IL.$('#bWp').onclick = () => {
        if (sheet.style.display === 'block' && sheet.dataset.k === 'wp') { sheet.style.display = 'none'; return; }
        sheet.dataset.k = 'wp'; let kind = 'spot';
        openSheet(`<h3>New waypoint <span class="act" id="xs">close</span></h3>
          ${typeChips(kind, 'k', '6px 10px', 38)}<div class="chips" style="gap:5px;margin-top:5px"><button class="chip" data-f="hazards" data-k="hazard" style="min-height:38px;padding:6px 10px">⚠ Ice hazard…</button></div>
          <input id="wn" placeholder="Name (optional) — e.g. Rock pile" style="margin-top:10px">
          <div class="grid2" style="margin-top:10px"><button class="btn" data-at="gps">📍 Where I am</button><button class="btn pri" data-at="map">✛ Pick on map</button></div>`, (e) => {
            const t = e.target.closest('button,[id]'); if (!t) return;
            if (t.id === 'xs') { sheet.style.display = 'none'; return; }
            if (t.dataset.k === 'hazard') return hazardSheet();
            if (t.dataset.k) { kind = t.dataset.k; IL.$$('[data-k]', sheet).forEach((c) => c.classList.toggle('on', c === t)); return; }
            const name = IL.$('#wn').value.trim();
            if (t.dataset.at === 'gps') { const f = IL.state.lastFix; if (!f) return IL.toast('No GPS fix yet — use Pick on map'); sheet.style.display = 'none'; newWp(kind, name, f.lat, f.lon); }
            if (t.dataset.at === 'map') pickOnMap(kind, name);
          });
      };
      if (window.IL_BUNDLED) IL.toast('Preview: map tiles + real GPS work in the installed app');
    },
  };
})(window.IL);
