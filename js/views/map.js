/* MAP — live GPS, depth (DNR contours + your own drilled-hole depth map), catches, track, waypoints, no-go geofence */
(function (IL) {
  const TILE_SOURCES = {
    // USGS National Map = public domain, OK to cache for offline. OSM is view-only (no bulk prefetch).
    Satellite: { url: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}', attr: 'USGS The National Map', max: 16, cacheable: true },
    Topo: { url: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}', attr: 'USGS The National Map', max: 16, cacheable: true },
    Streets: { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attr: '© OpenStreetMap', max: 19, cacheable: false },
  };
  const DEPTH_COLORS = ['#cfeefe', '#9fdcf6', '#6cc2ec', '#3e9bd0', '#2a78b0', '#1d5a8f', '#14406d', '#0c2b4d'];

  // IDW interpolation of your drilled holes → color-banded depth image (1-ft bands = contour look)
  function depthImage(holes, bandFt = 1) {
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
      const v = Math.floor(num / den / bandFt) * bandFt;
      const k = Math.min(DEPTH_COLORS.length - 1, Math.max(0, Math.round(((v - dmin) / (dmax - dmin || 1)) * (DEPTH_COLORS.length - 1))));
      const hex = DEPTH_COLORS[k]; img.data[i] = parseInt(hex.slice(1, 3), 16); img.data[i + 1] = parseInt(hex.slice(3, 5), 16); img.data[i + 2] = parseInt(hex.slice(5, 7), 16); img.data[i + 3] = 190;
    }
    ctx.putImageData(img, 0, 0);
    return { url: c.toDataURL(), bounds: [[b.s, b.w], [b.n, b.e]], dmin, dmax };
  }

  // tile prefetch for offline (USGS sources only) — service worker caches every tile request
  async function downloadArea(map, src, onProgress) {
    const bnd = map.getBounds(), tiles = [];
    const t = (lat, lon, z) => [Math.floor(((lon + 180) / 360) * 2 ** z), Math.floor(((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z)];
    for (let z = Math.max(10, map.getZoom() - 2); z <= Math.min(src.max, map.getZoom() + 3); z++) {
      const [x0, y0] = t(bnd.getNorth(), bnd.getWest(), z), [x1, y1] = t(bnd.getSouth(), bnd.getEast(), z);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) tiles.push(src.url.replace('{z}', z).replace('{x}', x).replace('{y}', y));
    }
    if (tiles.length > 4000) return onProgress(`Too big (${tiles.length} tiles) — zoom in`);
    let done = 0;
    for (let i = 0; i < tiles.length; i += 6) { await Promise.all(tiles.slice(i, i + 6).map((u) => fetch(u, { mode: 'no-cors' }).catch(() => {}))); done = Math.min(tiles.length, i + 6); onProgress(`Saving map ${done}/${tiles.length}`); }
    onProgress(`Saved ${tiles.length} tiles for offline`);
  }

  IL.views.map = {
    async render(el) {
      const sid = await IL.db.setting('activeSession');
      const session = sid && (await IL.db.get('sessions', sid));
      const lakes = await IL.db.all('lakes');
      // lake picked from Explore ("Open on GPS map") wins, then the active session's lake, then home lake
      const picked = IL.state.mapLake && lakes.find((l) => l.dow === IL.state.mapLake || l.id === IL.state.mapLake);
      const lake = picked || (session && lakes.find((l) => l.id === session.lakeId)) || lakes.find((l) => l.primary) || lakes[0];
      const [holes, catches, waypoints, tracks, spots] = await Promise.all(['holes', 'catches', 'waypoints', 'tracks', 'spots'].map((s) => IL.db.all(s)));
      const lakeHoles = holes.filter((h) => h.lakeId === lake.id);
      const track = tracks.find((t) => t.sessionId === sid);
      const truck = waypoints.find((w) => w.kind === 'truck' && w.lakeId === lake.id);
      const demo = await IL.db.setting('demo');

      el.innerHTML = `
      <div id="map" style="position:fixed;inset:0 0 70px 0;background:#0e1d2b"></div>
      <div style="position:fixed;top:calc(10px + env(safe-area-inset-top));left:10px;right:10px;z-index:500;display:flex;gap:8px;align-items:flex-start">
        <div class="card" style="margin:0;padding:10px 12px;flex:1;background:#152130ee">
          <div class="row between"><b>${IL.esc(lake.name)}</b><span class="pill"><span class="dot" id="gpsDot"></span><span id="gpsTxt">GPS off</span></span></div>
          <div class="grid3 sm" style="margin-top:8px;text-align:center">
            <div><b id="dTruck" style="font-size:17px">–</b><div class="muted">to truck</div></div>
            <div><b id="dDepth" style="font-size:17px">–</b><div class="muted">est. depth</div></div>
            <div><b id="dSpeed" style="font-size:17px">–</b><div class="muted">mph</div></div>
          </div>
          <div id="geoWarn" class="sm bad" style="margin-top:6px;display:none"></div>
        </div>
      </div>
      <div style="position:fixed;right:10px;bottom:86px;z-index:500;display:flex;flex-direction:column;gap:8px">
        <a class="btn" href="#explore" title="Explore MN lakes" style="text-decoration:none;text-align:center">MN</a>
        <button class="btn" id="bChart" title="DNR depth chart">📄</button>
        <button class="btn" id="bFollow" title="Follow me">◎</button>
        <button class="btn" id="bLayers" title="Layers">▤</button>
        <button class="btn" id="bOffline" title="Save area offline">⤓</button>
      </div>
      <div style="position:fixed;left:10px;bottom:86px;z-index:500;display:flex;gap:8px">
        <button class="btn pri" id="bHole">+ Hole depth</button>
        <button class="btn" id="bWp">+ Waypoint</button>
      </div>
      <div id="sheet" class="card" style="position:fixed;left:10px;right:10px;bottom:140px;z-index:600;display:none;background:#152130f5"></div>`;

      const map = L.map('map', { zoomControl: false, attributionControl: true }).setView([lake.lat, lake.lon], 13);
      const bases = {}; let curBase;
      Object.entries(TILE_SOURCES).forEach(([k, s]) => (bases[k] = L.tileLayer(s.url, { maxZoom: 19, maxNativeZoom: s.max, attribution: s.attr })));
      if (!window.IL_BUNDLED) curBase = bases.Satellite.addTo(map); // preview sandbox can't load remote tiles

      // --- my depth map (from holes) ---
      const overlays = {};
      if (lakeHoles.length >= 6) {
        const di = depthImage(lakeHoles);
        overlays['My depth map'] = L.layerGroup([L.imageOverlay(di.url, di.bounds, { opacity: 0.85 }),
          ...lakeHoles.map((h) => L.circleMarker([h.lat, h.lon], { radius: 2.5, color: '#fff', weight: 0, fillOpacity: 0.7 }).bindTooltip(`${h.depthFt} ft · ${h.bottom || ''}`))]).addTo(map);
        IL.state.depthRange = [di.dmin, di.dmax];
      }
      // --- DNR contours (if fetch script produced them) ---
      const ldow = lakes.find((l) => l.id === lake.id)?.dow;
      const [dnr, outl] = await Promise.all([IL.lakes.contours(ldow), IL.lakes.outline(ldow)]);
      if (outl) overlays['Lake outline'] = IL.mapkit.outline(outl).addTo(map);
      if (dnr) { overlays['DNR depth map'] = IL.mapkit.contours(dnr).addTo(map); }
      // --- no-go zones (Red Lake Nation waters) ---
      const nogo = await IL.lakes.noGoZones();
      if (nogo) overlays['No-go (tribal waters)'] = L.geoJSON(nogo, { style: { color: '#ff5468', weight: 2, fillColor: '#ff5468', fillOpacity: 0.12, dashArray: '6 6' } }).addTo(map);
      // --- catches ---
      overlays['Catches'] = L.layerGroup(catches.filter((c) => c.lakeId === lake.id && c.lat).map((c) => {
        const s = IL.sp(c.species);
        return L.circleMarker([c.lat + (Math.random() - 0.5) * 0.0015, c.lon + (Math.random() - 0.5) * 0.002], { radius: 6, color: '#0b1118', weight: 1.5, fillColor: s.color, fillOpacity: 1 })
          .bindPopup(`<b>${s.name} ${c.lengthIn}"</b><br>${IL.esc(c.lure)}<br>${IL.fmtDate(c.at)} ${IL.fmtTime(c.at)} · ${c.depthFt} ft`);
      })).addTo(map);
      // --- spots + waypoints ---
      const pin = (txt, color) => L.divIcon({ className: '', html: `<div style="background:${color};color:#04121d;font:700 11px system-ui;padding:3px 6px;border-radius:8px;white-space:nowrap;box-shadow:0 2px 6px #0008;transform:translate(-50%,-120%)">${txt}</div>` });
      overlays['Spots & waypoints'] = L.layerGroup([
        ...spots.filter((s) => s.lakeId === lake.id).map((s) => L.marker([s.lat, s.lon], { icon: pin('★ ' + IL.esc(s.name), '#f2c14e') })),
        ...waypoints.filter((w) => w.lakeId === lake.id).map((w) => L.marker([w.lat, w.lon], { icon: pin((w.kind === 'truck' ? '🛻 ' : w.kind === 'hazard' ? '⚠ ' : '● ') + IL.esc(w.name), w.kind === 'hazard' ? '#ff7a2f' : '#e8f1f8') })),
      ]).addTo(map);
      // --- track ---
      let trackLine = null;
      if (track?.points.length) { trackLine = L.polyline(track.points.map((p) => [p[0], p[1]]), { color: '#ff7a2f', weight: 3, dashArray: '2 6' }); overlays['Today’s track'] = trackLine.addTo(map); }
      // --- scanned DNR chart laid over the map (auto-aligned by the data job, or aligned by hand) ---
      const chart = await IL.lakes.chart(lake.dow || lake.id);
      let chartLayer = null, chartKey = null, corners = null, align = null;
      if (chart.pngs.length) {
        const png = chart.pngs[0]; chartKey = png.split('/').pop().replace('.png', '');
        align = await IL.chartAlign.get(chartKey);
        if (!align) { const im = await new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = png; }); align = IL.chartAlign.guess(lake, im?.naturalWidth || 1600, im?.naturalHeight || 1100, outl); }
        corners = { tl: align.tl, tr: align.tr, bl: align.bl };
        chartLayer = new IL.AffineImage(png, corners, { opacity: 0.6 });
        overlays['DNR chart overlay'] = chartLayer.addTo(map);
      }
      L.control.layers(Object.fromEntries(Object.entries(bases)), overlays, { position: 'topright', collapsed: false }).addTo(map);
      const layerCtl = IL.$('.leaflet-control-layers', el); if (layerCtl) { layerCtl.style.marginTop = '130px'; layerCtl.style.display = 'none'; }
      L.control.scale({ imperial: true, metric: false, position: 'bottomleft' }).addTo(map);
      const fitPts = [...lakeHoles, ...waypoints.filter((w) => w.lakeId === lake.id)].map((p) => [p.lat, p.lon]);
      const sp0 = spots.find((x) => x.id === session?.spotId);
      if (sp0) map.setView([sp0.lat + 0.004, sp0.lon + 0.012], 13); else if (fitPts.length) map.fitBounds(L.latLngBounds(fitPts), { paddingTopLeft: [10, 120], paddingBottomRight: [60, 120] });
      if (IL.state.depthRange) {
        const lg = L.control({ position: 'bottomleft' });
        lg.onAdd = () => { const d = L.DomUtil.create('div'); d.style.cssText = 'background:#152130e0;border:1px solid #24364b;border-radius:10px;padding:6px 8px;font-size:11px;color:#9fb3c6;margin-bottom:64px';
          d.innerHTML = `My depth map (ft)<div style="display:flex;margin-top:4px">${DEPTH_COLORS.map((c) => `<span style="width:16px;height:10px;background:${c}"></span>`).join('')}</div><div style="display:flex;justify-content:space-between"><span>${IL.state.depthRange[0]}</span><span>${IL.state.depthRange[1]}</span></div>`; return d; };
        lg.addTo(map);
      }

      // --- live GPS dot ---
      const me = L.circleMarker([0, 0], { radius: 8, color: '#fff', weight: 3, fillColor: '#3e9bd0', fillOpacity: 1 });
      const acc = L.circle([0, 0], { radius: 10, color: '#3e9bd0', weight: 1, fillOpacity: 0.12 });
      // opened from Explore → show the whole lake first; tap ◎ to follow your GPS
      let follow = !picked;
      if (picked) { const fb = outl ? L.geoJSON(outl).getBounds() : chartLayer ? L.latLngBounds([corners.tl, corners.tr, corners.bl]) : null; if (fb?.isValid()) map.fitBounds(fb, { paddingTopLeft: [10, 130], paddingBottomRight: [60, 150] }); }
      const estDepth = (lat, lon) => {
        if (!lakeHoles.length) return null; let num = 0, den = 0;
        lakeHoles.forEach((h) => { const w = 1 / ((h.lat - lat) ** 2 + ((h.lon - lon) * 0.67) ** 2 + 1e-9) ** 1.5; num += w * h.depthFt; den += w; });
        return num / den;
      };
      const onFix = (f) => {
        const ll = [f.lat, f.lon];
        if (!map.hasLayer(me)) { acc.addTo(map); me.addTo(map); }
        me.setLatLng(ll); acc.setLatLng(ll).setRadius(f.acc || 10);
        if (follow) map.panTo(ll, { animate: true });
        if (trackLine && IL.gps.track) trackLine.setLatLngs(IL.gps.track.points.map((p) => [p[0], p[1]]));
        IL.$('#gpsDot').className = 'dot live'; IL.$('#gpsTxt').textContent = `±${Math.round((f.acc || 0) * 3.281)} ft${f.sim ? ' · sim' : ''}`;
        if (truck) { const d = IL.geo.dist(ll, [truck.lat, truck.lon]); IL.$('#dTruck').textContent = IL.geo.fmtDist(d) + ' ' + IL.weather.compass(IL.geo.bearing(ll, [truck.lat, truck.lon])); }
        const ed = estDepth(...ll); IL.$('#dDepth').textContent = ed ? ed.toFixed(1) + "'" : '–';
        IL.$('#dSpeed').textContent = f.speed != null ? (f.speed * 2.237).toFixed(1) : '0.0';
        const inNoGo = nogo?.features?.some((ft) => IL.geo.inFeature(f.lat, f.lon, ft));
        const w = IL.$('#geoWarn'); w.style.display = inNoGo ? 'block' : 'none'; if (inNoGo) { w.textContent = '⛔ You are inside Red Lake Nation waters — closed to non-band members'; navigator.vibrate?.([400, 200, 400]); }
        IL.state.lastFix = f;
      };
      IL.onView('gps', (f) => { if (document.body.contains(IL.$('#map'))) onFix(f); });

      if (demo || window.IL_BUNDLED) {
        // SIMULATED GPS for the demo: wander around the current spot
        let k = 0; const c0 = spots.find((s) => s.id === session?.spotId) || lake;
        const tick = () => { k++; IL.emit('gps', { lat: c0.lat + 0.0022 * Math.sin(k / 9), lon: c0.lon + 0.0035 * Math.cos(k / 13), acc: 4 + (k % 5), speed: 0.6, at: Date.now(), sim: true }); };
        tick(); IL.every(1500, tick);
      } else {
        await IL.gps.record(sid || 'adhoc'); if (IL.gps.last) onFix(IL.gps.last);
        IL.onView('gps:error', (e) => { IL.$('#gpsTxt').textContent = e.code === 1 ? 'GPS blocked' : 'No fix'; });
      }
      map.on('dragstart', () => { follow = false; IL.$('#bFollow').style.color = ''; });
      IL.$('#bFollow').onclick = () => { follow = true; IL.$('#bFollow').style.color = 'var(--ice)'; if (IL.state.lastFix) map.panTo([IL.state.lastFix.lat, IL.state.lastFix.lon]); };
      // chart button: with an overlay → opacity / align panel; without → full-screen chart viewer
      IL.$('#bChart').onclick = () => {
        if (!chartLayer) return IL.openChart(lake.dow || lake.id, lake.name);
        const p = IL.$('#chartPanel'); p.style.display = p.style.display === 'none' ? 'block' : 'none';
      };
      if (chartLayer) {
        const label = { manual: 'aligned by you', auto: 'auto-aligned', 'auto-low': 'auto-aligned — check it', guess: 'rough placement — align it' }[align.source];
        el.insertAdjacentHTML('beforeend', `<div id="chartPanel" class="card" style="position:fixed;left:10px;right:64px;bottom:140px;z-index:650;background:#152130f5;display:${align.source === 'auto' || align.source === 'manual' ? 'none' : 'block'}">
          <div class="row between"><b>DNR chart overlay</b><span class="sm ${align.source === 'manual' || align.source === 'auto' ? 'good' : 'warn'}" id="alSrc">${label}</span></div>
          <label class="f">Opacity</label><input type="range" id="chOp" min="0.15" max="1" step="0.05" value="0.6" style="padding:0">
          <div class="grid3" style="margin-top:10px"><button class="btn sm" id="chAlign">Align</button><button class="btn sm" id="chFull">Full screen</button><button class="btn sm" id="chReset">Reset</button></div>
          <p class="sm faint" id="alHelp" style="margin:8px 0 0;display:none">Drag <b>✥</b> to slide the chart, <b>⟳</b> to turn + resize it. Line up the shoreline with the satellite/DNR outline, then tap Done.</p></div>`);
        IL.$('#chOp').oninput = (e) => chartLayer.setOpacity(+e.target.value);
        IL.$('#chFull').onclick = () => IL.openChart(lake.dow || lake.id, lake.name);
        IL.$('#chReset').onclick = async () => { await IL.chartAlign.reset(chartKey); IL.toast('Back to automatic placement'); IL.render(); };
        let hMove = null, hRot = null;
        const icon = (t) => L.divIcon({ className: '', html: `<div class="alh">${t}</div>`, iconSize: [44, 44], iconAnchor: [22, 22] });
        const syncHandles = () => { hMove.setLatLng(IL.chartAlign.centre(corners)); hRot.setLatLng(IL.chartAlign.handle(corners)); };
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
        if (!src.cacheable) return IL.toast('Switch to Satellite or Topo to save offline');
        if (window.IL_BUNDLED) return IL.toast('Preview can’t load map tiles — works in the installed app');
        downloadArea(map, src, (m) => IL.toast(m));
      };

      // --- bottom sheet: drop a hole with flasher depth / mark waypoint ---
      const sheet = IL.$('#sheet');
      IL.$('#bHole').onclick = () => {
        const f = IL.state.lastFix; if (!f) return IL.toast('Waiting for GPS…');
        let d = Math.round((estDepth(f.lat, f.lon) || 12) * 2) / 2, bottom = 'mud';
        sheet.style.display = 'block';
        const draw = () => sheet.innerHTML = `<h3>New hole <span class="act" id="xs">close</span></h3>
          <div class="stepper"><button id="dm">−</button><div class="val">${d}'</div><button id="dp">+</button></div>
          <div class="chips" style="margin:10px 0">${['mud', 'sand', 'gravel', 'rock', 'weeds'].map((b) => `<button class="chip ${b === bottom ? 'on' : ''}" data-b="${b}">${b}</button>`).join('')}</div>
          <button class="btn pri full" id="hs">Save hole @ ${f.lat.toFixed(5)}, ${f.lon.toFixed(5)}</button>`;
        draw();
        sheet.onclick = async (e) => {
          const t = e.target;
          if (t.id === 'xs') sheet.style.display = 'none';
          if (t.id === 'dm') { d = Math.max(0, d - 0.5); draw(); }
          if (t.id === 'dp') { d += 0.5; draw(); }
          if (t.dataset.b) { bottom = t.dataset.b; draw(); }
          if (t.id === 'hs') { await IL.db.put('holes', { lakeId: lake.id, sessionId: sid, lat: f.lat, lon: f.lon, depthFt: d, bottom, at: Date.now() }); IL.toast(`Hole saved · ${d} ft`); IL.render(); }
        };
      };
      IL.$('#bWp').onclick = () => {
        const f = IL.state.lastFix; if (!f) return IL.toast('Waiting for GPS…');
        sheet.style.display = 'block';
        sheet.innerHTML = `<h3>Waypoint <span class="act" id="xs">close</span></h3><input id="wn" placeholder="Name (e.g. Shack, Rock pile)">
          <div class="chips" style="margin:10px 0">${[['spot', '● Spot'], ['truck', '🛻 Truck'], ['hazard', '⚠ Hazard'], ['shack', '🏠 Shack']].map(([k, l]) => `<button class="chip" data-k="${k}">${l}</button>`).join('')}</div>`;
        sheet.onclick = async (e) => {
          if (e.target.id === 'xs') sheet.style.display = 'none';
          if (e.target.dataset.k) { await IL.db.put('waypoints', { lakeId: lake.id, name: IL.$('#wn').value || e.target.textContent, kind: e.target.dataset.k, lat: f.lat, lon: f.lon, at: Date.now() }); IL.toast('Waypoint saved'); IL.render(); }
        };
      };
      if (window.IL_BUNDLED) IL.toast('Preview: map tiles + real GPS work in the installed app');
    },
  };
})(window.IL);
