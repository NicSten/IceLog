/* EXPLORE — every surveyed MN lake on a map: filter by species, tap for fish, best times, records, plan a trip */
(function (IL) {
  const FILTERS = ['walleye', 'perch', 'crappie', 'sunfish', 'pike', 'muskie', 'eelpout', 'tullibee', 'bass', 'trout'];
  const REC_KEYS = { walleye: /walleye/i, perch: /perch/i, crappie: /crappie/i, sunfish: /bluegill|sunfish|pumpkinseed/i, pike: /northern pike/i, muskie: /muskellunge|muskie/i,
    eelpout: /burbot|eelpout/i, tullibee: /tullibee|cisco|whitefish/i, bass: /bass/i, trout: /trout|splake/i, sauger: /sauger/i };
  const norm = (s) => (s || '').toLowerCase().replace(/\b(lake|lakes|the|of)\b/g, '').replace(/[^a-z]/g, '');

  IL.views.explore = {
    async render(el) {
      const [idx, sp, recs] = await Promise.all([IL.lakes.loadIndex(), IL.lakes.loadSpecies(), IL.lakes.loadRecords()]);
      const st = (IL.state.explore ||= { filter: null });
      const lakes = idx.filter((l) => l.lat && l.lon);
      const recent = ((await IL.db.setting('recentLakes')) || []).slice(1);   // [0] is the lake on the map now (◎ My lake)

      el.innerHTML = `
      <div id="xmap" style="position:fixed;inset:0 0 var(--navh) 0;background:#0e1d2b"></div>
      <div style="position:fixed;top:calc(8px + env(safe-area-inset-top));left:8px;right:8px;z-index:500">
        <div class="card" style="margin:0;padding:10px;background:#152130ee">
          <div class="row"><a class="btn sm" href="#map" style="text-decoration:none">◎ My lake</a><input id="xq" placeholder="Search ${lakes.length.toLocaleString()} lakes" autocomplete="off" style="padding:9px 12px"></div>
          ${recent.length ? `<div class="chips" id="xrecent" style="flex-wrap:nowrap;overflow-x:auto;margin-top:8px;gap:6px"><span class="sm muted" style="align-self:center;flex:none">Recent</span>${recent.map((r) => `<button class="chip" data-key="${IL.esc(r.key)}" style="min-height:36px;padding:6px 10px;flex:none">◎ ${IL.esc(r.name)}</button>`).join('')}</div>` : ''}
          <div class="chips" id="xf" style="flex-wrap:nowrap;overflow-x:auto;margin-top:8px;gap:6px"><button class="chip ${st.near ? 'on' : ''}" data-f="nearMe" data-near="1" id="xnear" style="min-height:36px;padding:6px 10px;flex:none">📍 ${st.near ? 'Within ' + st.near + ' mi' : 'Near me'}</button><button class="chip ${st.surveyed ? 'on' : ''}" data-f="surveyedFilter" data-surveyed="1" style="min-height:36px;padding:6px 10px;flex:none">📋 DNR surveyed</button><button class="chip ${st.depth ? 'on' : ''}" data-depth="1" style="min-height:36px;padding:6px 10px;flex:none">🗺 Depth map</button>${FILTERS.map((f) => `<button class="chip ${st.filter === f ? 'on' : ''}" data-f="${f}" style="min-height:36px;padding:6px 10px;flex:none">${IL.sp(f).name}</button>`).join('')}</div>
          <div class="list" id="xres" style="max-height:40vh;overflow:auto"></div>
        </div>
      </div>
      <div id="xleg" style="position:fixed;left:8px;bottom:calc(var(--navh) + 10px);z-index:500" class="pill"></div>
      <div id="xrank" class="card xsheet" style="display:none;max-height:34vh"></div>
      <div id="xsheet" class="card xsheet" style="display:none"></div>`;

      const map = L.map('xmap', { zoomControl: false, preferCanvas: true }).setView([46.4, -94.3], 6);
      if (!window.IL_BUNDLED) L.tileLayer('https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 16, maxZoom: 18, attribution: 'USGS The National Map' }).addTo(map);
      // preview has no basemap tiles → rough state outline for context only (not survey-accurate)
      if (window.IL_BUNDLED) L.polyline([[49,-97.23],[49,-95.15],[49.38,-95.15],[49.0,-94.95],[48.7,-94.6],[48.6,-93.4],[48.35,-92.0],[48.1,-90.0],[48.0,-89.5],[47.3,-91.0],[46.75,-92.1],[46.65,-92.3],[46.07,-92.29],[45.57,-92.75],[45.0,-92.8],[44.75,-92.75],[44.55,-92.3],[44.35,-91.9],[43.85,-91.25],[43.5,-91.22],[43.5,-96.45],[45.3,-96.45],[45.6,-96.56],[46.0,-96.6],[46.9,-96.78],[47.6,-96.85],[48.0,-97.0],[48.5,-97.15],[49,-97.23]], { color: '#3b5470', weight: 1.5, interactive: false }).addTo(map);
      const layer = L.layerGroup().addTo(map), nearLayer = L.layerGroup().addTo(map);

      const cpueOf = (dow, f) => { const e = sp[dow]; if (!e) return null; const rows = e.s.filter((r) => IL.DNR_CODES[r[0]] === f); if (!rows.length) return null; return IL.sum(rows, (r) => r[1] || 0) || 0.0001; };
      const draw = () => {
        layer.clearLayers();
        let shown = lakes, vals = [];
        if (st.depth) shown = shown.filter((l) => l.hasContours || l.hasChart);
        if (st.surveyed) shown = shown.filter((l) => l.hasSurvey || sp[l.dow]);      // DNR has netted/surveyed it (species + catch rates on file)
        const distMi = (l) => (st.pos ? IL.geo.dist(st.pos, [l.lat, l.lon]) / 1609.34 : null);
        if (st.near && st.pos) shown = shown.filter((l) => distMi(l) <= st.near);
        if (st.filter) { shown = shown.filter((l) => cpueOf(l.dow, st.filter) != null); vals = shown.map((l) => cpueOf(l.dow, st.filter)).sort((a, b) => a - b); }
        const q = (v) => (vals.length ? vals.findIndex((x) => x >= v) / vals.length : 0.5);
        shown.forEach((l) => {
          const z = map.getZoom(), r = Math.max(2, Math.min(12, Math.log10((l.acres || 100) + 1) * (z <= 6 ? 0.9 : z <= 8 ? 1.5 : 2.4)));
          const c = st.filter ? cpueOf(l.dow, st.filter) : null, k = c != null ? q(c) : null;
          const color = st.filter ? (k > 0.75 ? '#4fd18b' : k > 0.4 ? '#f2c14e' : '#ff9f5a') : sp[l.dow] ? '#7cc8f0' : '#6c8299';
          L.circleMarker([l.lat, l.lon], { radius: r, color: '#0b1118', weight: 1, fillColor: color, fillOpacity: 0.9 }).on('click', () => open(l)).bindTooltip(l.name).addTo(layer);
        });
        IL.$('#xleg').innerHTML = st.filter
          ? `<span style="color:#4fd18b">●</span> top 25% &nbsp;<span style="color:#f2c14e">●</span> mid &nbsp;<span style="color:#ff9f5a">●</span> low — ${IL.sp(st.filter).name} per net · ${shown.length} lakes`
          : `${shown.length.toLocaleString()} lakes${[st.surveyed && 'DNR surveyed', st.depth && 'with DNR depth maps'].filter(Boolean).map((t) => ' · ' + t).join('')} · <span style="color:#7cc8f0">●</span> surveyed <span style="color:#6c8299">●</span> not`;
        nearLayer.clearLayers();
        const rk = IL.$('#xrank');
        if (!st.near || !st.pos) { rk.style.display = 'none'; IL.$('#xleg').style.display = sel ? 'none' : ''; return; }
        L.circle(st.pos, { radius: st.near * 1609.34, color: '#7cc8f0', weight: 1.5, dashArray: '6 6', fill: false, interactive: false }).addTo(nearLayer);
        L.circleMarker(st.pos, { radius: 7, color: '#fff', weight: 3, fillColor: '#3e9bd0', fillOpacity: 1, interactive: false }).addTo(nearLayer);
        // ranked: best catch rate for the chosen species (ties → closer), else just closest
        const ranked = shown.map((l) => ({ l, d: distMi(l), c: st.filter ? cpueOf(l.dow, st.filter) : null }))
          .sort((a, b) => (st.filter ? b.c - a.c || a.d - b.d : a.d - b.d)).slice(0, 40);
        IL.$('#xleg').style.display = 'none';
        rk.style.display = sel ? 'none' : 'block';
        rk.innerHTML = `<h3>${st.filter ? `Best ${IL.sp(st.filter).name} lakes` : 'Closest lakes'} within ${st.near} mi <span class="act">${shown.length} lakes · ${st.posSrc}</span></h3>
          <div class="list">${ranked.map(({ l, d, c }, i) => `<div class="it" data-dow="${l.dow}" style="cursor:pointer"><div class="sp" style="background:var(--bg2);color:var(--ice)">${i + 1}</div>
            <div class="main"><b>${IL.esc(l.name)}</b><span>${IL.esc(l.county || '')} · ${d.toFixed(0)} mi${l.acres ? ' · ' + Math.round(l.acres).toLocaleString() + ' ac' : ''}${l.hasContours || l.hasChart ? ' · 🗺' : ''}</span></div>
            <div class="r">${c != null ? `<b>${c >= 10 ? c.toFixed(0) : c.toFixed(1)}</b>per net` : ''}</div></div>`).join('') || '<p class="sm muted">No lakes match — widen the radius.</p>'}</div>`;
      };

      // ---- selected lake: hide the other dots, outline it, dim everything else, draw DNR depth contours ----
      let sel = null, before = null;
      const clearSel = () => {
        if (sel) { map.removeLayer(sel.group); if (sel.legend) map.removeControl(sel.legend); sel = null; }
        if (!map.hasLayer(layer)) layer.addTo(map);
        if (!map.hasLayer(nearLayer)) nearLayer.addTo(map);
        IL.$('#xleg').style.display = '';
      };
      // put an index lake into the saved lakes (the GPS map only opens saved ones), then show it there
      const ensureLake = async (l) => { if (!(await IL.db.get('lakes', l.dow)) && !(await IL.db.all('lakes')).some((x) => x.dow === l.dow)) await IL.db.put('lakes', { id: l.dow, dow: l.dow, name: l.name, county: l.county, lat: l.lat, lon: l.lon }); return (await IL.db.all('lakes')).find((x) => x.dow === l.dow); };
      const gps = async (l) => { await ensureLake(l); IL.state.mapLake = l.dow; IL.go('map'); };
      const open = async (l) => {
        if (!sel) before = { c: map.getCenter(), z: map.getZoom() };
        clearSel(); map.removeLayer(layer); map.removeLayer(nearLayer); IL.$('#xleg').style.display = 'none'; IL.$('#xrank').style.display = 'none';
        const group = L.layerGroup().addTo(map); sel = { group, dow: l.dow }; st.open = l.dow;
        const ring = L.circleMarker([l.lat, l.lon], { radius: 14, color: '#e8f1f8', weight: 3, fill: false }).addTo(group);
        map.setView([l.lat, l.lon], l.acres > 20000 ? 10 : l.acres > 2000 ? 12 : 14);
        const e = sp[l.dow], info = await IL.lakes.info(l.dow);
        const rows = (e?.s || []).filter((r) => IL.DNR_NAMES[r[0]] || IL.DNR_CODES[r[0]]);
        const maxC = Math.max(1, ...rows.map((r) => r[1] || 0));
        const now = new Date(), sun = IL.astro.sun(now, l.lat, l.lon), ds = IL.astro.dayScore(now, l.lat, l.lon), mp = IL.astro.moonPhase(now);
        const majors = ds.sol.filter((w) => w.type === 'major');
        const here = recs.filter((r) => norm(r.place) && norm(r.place) === norm(l.name));
        const spHere = [...new Set(rows.map((r) => IL.DNR_CODES[r[0]]).filter(Boolean))];
        const stateRecs = spHere.flatMap((s) => recs.filter((r) => REC_KEYS[s]?.test(r.fish) && !/ x |saugeye|hybrid|tiger/i.test(r.fish) && r.category !== 'catch-release').slice(0, 1).map((r) => ({ ...r, s })));
        const fmtRec = (r) => `${r.lbs != null ? `${r.lbs} lb ${r.oz || 0} oz` : `${r.inches}"`}`;
        const sheet = IL.$('#xsheet'); sheet.style.display = 'block'; sheet.classList.remove('full');
        sheet.innerHTML = `
          <div class="grab" id="xgrab"></div>
          <div class="row between"><div><h2 style="font-size:20px">${IL.esc(l.name)}</h2><div class="sm muted">${IL.esc(l.county || '')} County · DOW ${l.dow}</div></div><button class="btn sm" id="xclose">✕</button></div>
          <button class="btn pri full" id="xgps" style="margin-top:10px">◎ Open on GPS map</button>
          <div class="sm" id="xdepth" style="margin-top:8px;color:var(--ice)">Loading DNR depth map…</div>
          <div class="grid3" style="margin-top:10px;text-align:center">
            <div class="stat"><div class="v" style="font-size:20px">${l.acres ? Math.round(l.acres).toLocaleString() : info?.acres ? Math.round(info.acres).toLocaleString() : '–'}</div><div class="k">acres</div></div>
            <div class="stat"><div class="v" style="font-size:20px" id="xmax">${l.maxDepthFt ?? info?.maxDepthFt ?? '–'}<small>ft</small></div><div class="k">max depth</div></div>
            <div class="stat"><div class="v" style="font-size:20px">${e?.d ? new Date(e.d).getFullYear() : '–'}</div><div class="k">DNR survey</div></div>
          </div>
          ${here.length ? `<div class="card" style="background:#f2c14e14;border-color:var(--warn);margin:10px 0 0">${here.map((r) => `🏆 <b>State record ${IL.esc(r.fish)}</b> came from here — ${fmtRec(r)}${r.date ? ', ' + IL.esc(r.date) : ''}${/^(12|[123])\//.test(r.date || '') ? ' ❄ through the ice' : ''}`).join('<br>')}</div>` : ''}
          <h3 style="margin-top:14px">Fish here <span class="act">${e?.src === 'built-in' ? 'species only — DNR numbers after data run' : 'DNR catch per net'}</span></h3>
          ${rows.length ? `<div class="bars">${rows.slice(0, 10).map((r) => { const id = IL.DNR_CODES[r[0]], c = IL.sp(id || 'other').color; return `<div class="b"><span>${IL.esc(IL.DNR_NAMES[r[0]] || r[0])}</span><div class="track"><div class="fill" style="width:${r[1] ? (r[1] / maxC) * 100 : 100}%;background:${c};${r[1] ? '' : 'opacity:.35'}"></div></div><b style="text-align:right">${r[1] != null ? (+r[1]).toFixed(1) : '✓'}</b></div>`; }).join('')}</div>
            ${rows.some((r) => r[2]) ? `<p class="sm faint" style="margin:4px 0 0">Avg weight: ${rows.filter((r) => r[2]).slice(0, 4).map((r) => `${IL.DNR_NAMES[r[0]] || r[0]} ${(+r[2]).toFixed(2)} lb`).join(' · ')}</p>` : ''}`
            : `<p class="sm muted">No survey data loaded for this lake yet.</p>`}
          <h3 style="margin-top:14px">Today's best times</h3>
          <div class="list">
            <div class="it"><div class="main"><b>Dawn ${IL.fmtTime(new Date(+sun.rise - 45 * 60e3))} – ${IL.fmtTime(new Date(+sun.rise + 90 * 60e3))}</b><span>Sunrise ${IL.fmtTime(sun.rise)}</span></div></div>
            <div class="it"><div class="main"><b>Dusk ${IL.fmtTime(new Date(+sun.set - 90 * 60e3))} – ${IL.fmtTime(new Date(+sun.set + 45 * 60e3))}</b><span>Sunset ${IL.fmtTime(sun.set)}</span></div></div>
            <div class="it"><div class="main"><b>${mp.icon} Majors ${majors.map((w) => IL.fmtTime(w.center)).join(' & ') || '—'}</b><span>${mp.name} · moon day ${ds.score} ${ds.label}</span></div></div>
          </div>
          ${stateRecs.length ? `<h3 style="margin-top:14px">MN records for fish here</h3><div class="list">${stateRecs.map((r) => `<div class="it">${IL.spIcon(r.s)}<div class="main"><b>${fmtRec(r)}${r.verify ? ' *' : ''}</b><span>${IL.esc(r.fish)} · ${IL.esc(r.place || '')}${r.date ? ', ' + IL.esc(r.date) : ''}</span></div></div>`).join('')}</div>` : ''}
          <div class="row" style="margin-top:12px;gap:8px"><button class="btn" style="flex:1" id="xchart">📄 DNR depth chart</button><button class="btn" data-f="planTrip" style="flex:1" id="xplan">Plan a trip here</button></div>
          <div class="row" data-f="lakeDetails" style="margin-top:8px;gap:8px"><button class="btn" style="flex:1" id="xinfo">Lake details</button></div>
          <div data-f="access_list"><h3 style="margin-top:14px">Public access</h3><div class="list" id="xacc"><p class="sm muted" style="margin:0">Looking up DNR accesses…</p></div></div>
          <a class="sm ice" style="display:block;margin-top:10px" href="https://www.dnr.state.mn.us/lakefind/lake.html?id=${l.dow}" target="_blank" rel="noopener">Open in DNR LakeFinder ↗</a>`;
        IL.$('#xclose').onclick = () => { sheet.style.display = 'none'; st.open = null; clearSel(); if (before) map.setView(before.c, before.z); draw(); };
        IL.$('#xgrab').onclick = () => sheet.classList.toggle('full');

        const [outline, contours] = await Promise.all([IL.lakes.outline(l.dow), IL.lakes.contours(l.dow)]);
        if (sel?.group !== group) return;                       // user already picked another lake
        if (outline) { group.removeLayer(ring); IL.mapkit.mask(outline).addTo(group); IL.mapkit.outline(outline).addTo(group); }
        let cl = null;
        if (contours) { cl = IL.mapkit.contours(contours).addTo(group); sel.legend = IL.mapkit.legend(cl.maxDepth).addTo(map); if (!(l.maxDepthFt ?? info?.maxDepthFt)) IL.$('#xmax').innerHTML = `${cl.maxDepth}+<small>ft</small>`; }
        const b = outline ? L.geoJSON(outline).getBounds() : cl?.bounds;
        if (b?.isValid()) map.fitBounds(b, { paddingTopLeft: [12, 150], paddingBottomRight: [12, sheet.offsetHeight + 16] });
        IL.$('#xdepth').innerHTML = contours ? `🗺 DNR depth map · contours to ${cl.maxDepth} ft · saved for offline`
          : contours === null ? `No DNR depth map for this lake${l.dow === '04003501' ? ' (Upper Red was never mapped by DNR)' : ''} — drill holes + log depth to build your own on the Map tab.`
          : window.IL_BUNDLED ? 'Depth maps load from the DNR in the installed app (preview is offline).' : `Couldn't reach the DNR map service — open this lake again with signal.`;
        if (IL.feat('access_list')) IL.lakes.accessFor(l, outline).then((pts) => {
          if (sel?.group !== group) return;
          (pts || []).forEach((p) => L.marker([p.lat, p.lon], { icon: L.divIcon({ className: '', html: '<div class="accpin">⚓</div>', iconSize: [28, 28], iconAnchor: [14, 14] }) }).bindPopup(IL.lakes.accessHtml(p)).addTo(group));
          IL.$('#xacc').innerHTML = pts == null ? `<p class="sm muted" style="margin:0">${window.IL_BUNDLED ? 'Access sites load from the DNR in the installed app.' : 'Couldn’t reach the DNR — open with signal once.'}</p>`
            : !pts.length ? '<p class="sm muted" style="margin:0">No DNR public access listed here — resorts and plowed roads aren’t in the DNR list; save yours as a 🅿 waypoint.</p>'
            : pts.slice(0, 8).map((p, i) => `<div class="it"><div class="main"><b>⚓ ${IL.esc(p.name.replace(/ Public Water Access Site$/i, ''))}</b><span>${IL.esc(p.launch || '')}${p.trailer ? ` · ${p.trailer} trailer spots` : ''}${p.alerts ? ' · ⚠ ' + IL.esc(p.alerts) : ''}</span></div><button class="btn sm" data-acc="${i}">➤ Go</button></div>`).join('');
          IL.$('#xacc').onclick = async (e) => { const b = e.target.closest('[data-acc]'); if (!b) return; const p = pts[+b.dataset.acc], rec = await ensure();
            IL.state.nav = { name: p.name.replace(/ Public Water Access Site$/i, ''), lat: p.lat, lon: p.lon, lakeId: rec.id }; IL.state.mapLake = l.dow; IL.go('map'); };
        });
        const ensure = () => ensureLake(l);
        IL.$('#xplan').onclick = async () => { const rec = await ensure(); IL.state.plan = { lakeId: rec.id, species: spHere[0] && ['walleye', 'perch', 'crappie', 'sunfish', 'pike', 'eelpout'].includes(spHere[0]) ? spHere[0] : 'walleye' }; IL.go('plan'); };
        IL.$('#xinfo').onclick = () => { IL.state.lakeDow = l.dow; IL.go('lake'); };
        IL.$('#xchart').onclick = () => IL.openChart(l.dow, l.name);
        IL.$('#xgps').onclick = () => gps(l);
        IL.lakes.chart(l.dow).then((c) => { const b = IL.$('#xchart'); if (b && !c.pngs.length && !c.pdfs.length && !window.IL_BUNDLED) { b.textContent = 'No DNR chart'; b.disabled = true; b.style.opacity = .5; } else if (b && c.pngs.length) b.textContent = '📄 DNR depth chart · offline'; });
      };

      IL.$('#xf').onclick = (e) => { const b = e.target.closest('.chip'); if (!b) return;
        if (b.dataset.depth) { st.depth = !st.depth; b.classList.toggle('on', st.depth); return draw(); }
        if (b.dataset.surveyed) { st.surveyed = !st.surveyed; b.classList.toggle('on', st.surveyed); return draw(); }
        if (b.dataset.near) return toggleNear();
        st.filter = st.filter === b.dataset.f ? null : b.dataset.f; IL.$$('#xf .chip[data-f]').forEach((c) => c.classList.toggle('on', c.dataset.f === st.filter)); draw(); };
      IL.$('#xq').oninput = (e) => { IL.$('#xres').innerHTML = IL.lakes.search(e.target.value).slice(0, 8).map((l) => `<div class="it" data-dow="${l.dow}" style="cursor:pointer"><div class="main"><b>${IL.esc(l.name)}</b><span>${IL.esc(l.county || '')}</span></div><button class="btn sm" data-gps="1" style="flex:none">◎ Map</button></div>`).join(''); };
      IL.$('#xres').onclick = (e) => { const it = e.target.closest('[data-dow]'); if (!it) return; IL.$('#xres').innerHTML = ''; IL.$('#xq').value = ''; const l = lakes.find((x) => x.dow === it.dataset.dow); if (!l) return; e.target.closest('[data-gps]') ? gps(l) : open(l); };
      IL.$('#xrecent') && (IL.$('#xrecent').onclick = (e) => { const b = e.target.closest('[data-key]'); if (b) { IL.state.mapLake = b.dataset.key; IL.go('map'); } });
      // "Near me": GPS fix → one-shot location → home lake. Cycles 25 → 50 → 100 mi → off.
      const where = () => new Promise((res) => {
        const f = IL.state.lastFix || IL.gps.last;
        if (f && !f.sim) return res([[f.lat, f.lon], 'GPS']);
        const home = async () => { const h = (await IL.db.all('lakes')).find((x) => x.primary) || (await IL.db.all('lakes'))[0]; res(h ? [[h.lat, h.lon], 'from ' + h.name] : null); };
        if (!navigator.geolocation || window.IL_BUNDLED) return home();
        navigator.geolocation.getCurrentPosition((p) => res([[p.coords.latitude, p.coords.longitude], 'GPS']), home, { timeout: 8000, maximumAge: 600000 });
      });
      const toggleNear = async () => {
        const next = { 0: 25, 25: 50, 50: 100, 100: 0 }[st.near || 0];
        if (next && !st.pos) { IL.$('#xnear').textContent = '📍 Finding you…'; const w = await where(); if (!w) { IL.toast('No location — allow GPS or set a home lake'); IL.$('#xnear').textContent = '📍 Near me'; return; } [st.pos, st.posSrc] = w; }
        st.near = next;
        IL.$('#xnear').textContent = '📍 ' + (next ? `Within ${next} mi` : 'Near me'); IL.$('#xnear').classList.toggle('on', !!next);
        if (next) map.fitBounds(L.latLng(st.pos).toBounds(next * 1609.34 * 2), { paddingTopLeft: [10, 130], paddingBottomRight: [10, window.innerHeight * 0.36] });
        draw();
      };
      IL.$('#xrank').onclick = (e) => { const it = e.target.closest('[data-dow]'); if (!it) return; const l = lakes.find((x) => x.dow === it.dataset.dow); if (l) open(l); };
      map.on('zoomend', () => { if (!sel) draw(); });
      draw();
      if (!IL.state.exploreOpen && st.open) IL.state.exploreOpen = st.open;
      if (IL.state.exploreOpen) { const l = lakes.find((x) => x.dow === IL.state.exploreOpen); IL.state.exploreOpen = null; if (l) open(l); }
      if (window.IL_BUNDLED) IL.toast('Preview: 6 built-in lakes — the DNR run adds ~4,500');
    },
  };
})(window.IL);
