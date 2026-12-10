/* Sharing: send one spot as a link (opens in IceLog, or Google Maps for anyone without it),
   export a lake's waypoints/spots/hazards/holes/tracks as GPX (Garmin, onX, Navionics, Google Earth all read it),
   and import GPX or KML from those apps. Imported points are filed under the lake they sit on. */
(function (IL) {
  const S = (IL.share = {});
  const b64u = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64u = (s) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));
  const x = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const r5 = (n) => Math.round(n * 1e5) / 1e5;
  const appUrl = () => location.origin + location.pathname;

  // ---------- one point → link ----------
  // compact: {v:1, p:[[name,lat,lon,kind,htype,note,line?]]}
  S.link = (items) => appUrl() + '#import?d=' + b64u(JSON.stringify({ v: 1, p: items.map((i) => [i.name, r5(i.lat), r5(i.lon), i.kind || 'spot', i.htype || null, i.note || null, i.line?.map((q) => [r5(q[0]), r5(q[1])]) || null]) }));
  S.decode = (d) => { const j = JSON.parse(unb64u(d)); return (j.p || []).map(([name, lat, lon, kind, htype, note, line]) => ({ name, lat, lon, kind, htype, note, line })).filter((p) => isFinite(p.lat) && isFinite(p.lon)); };
  S.point = async (p) => {
    const url = S.link([p]), text = `${p.name}\n${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}\nMap: https://maps.google.com/?q=${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;
    if (navigator.share && !window.IL_BUNDLED) { try { await navigator.share({ title: p.name, text, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(text + '\nIceLog: ' + url); IL.toast('Copied — paste it in a text'); } catch (e) { prompt('Copy this link', url); }
  };

  // ---------- export GPX ----------
  S.gpx = async (lakeId, inc = { waypoints: true, spots: true, hazards: true, holes: false, tracks: false }) => {
    const [lakes, wps, spots, holes, tracks, sessions] = await Promise.all(['lakes', 'waypoints', 'spots', 'holes', 'tracks', 'sessions'].map((s) => IL.db.all(s)));
    const lake = lakes.find((l) => l.id === lakeId), iso = (t) => new Date(t || Date.now()).toISOString();
    const wpt = (lat, lon, name, desc, type, sym, t) => `  <wpt lat="${r5(lat)}" lon="${r5(lon)}">${t ? `<time>${iso(t)}</time>` : ''}<name>${x(name)}</name>${desc ? `<desc>${x(desc)}</desc>` : ''}${sym ? `<sym>${sym}</sym>` : ''}<type>${type}</type></wpt>`;
    const out = [], here = (o) => o.lakeId === lakeId;
    if (inc.spots) spots.filter(here).forEach((s) => out.push(wpt(s.lat, s.lon, s.name, [s.depthFt != null && `${s.depthFt} ft`, s.structure].filter(Boolean).join(' · '), 'spot', 'Fishing Area', s.at)));
    if (inc.waypoints) wps.filter((w) => here(w) && w.kind !== 'hazard').forEach((w) => out.push(wpt(w.lat, w.lon, w.name, w.note, w.kind, { truck: 'Car', shack: 'Building', access: 'Parking Area', rock: 'Fishing Hot Spot Facility', hump: 'Summit', dropoff: 'Fishing Area', weeds: 'Fishing Area', water: 'Waypoint' }[w.kind] || 'Flag, Blue', w.at)));
    if (inc.hazards) wps.filter((w) => here(w) && w.kind === 'hazard').forEach((w) => {
      // the "last seen" date rides in <time> so a 40-day-old crack stays old when someone imports it
      const seen = iso(w.seenAt || w.at);
      if (w.line?.length > 1) out.push(`  <trk><name>⚠ ${x(w.name)}</name>${w.note ? `<desc>${x(w.note)}</desc>` : ''}<type>hazard:${w.htype || 'other'}</type><trkseg>${w.line.map((p) => `<trkpt lat="${r5(p[0])}" lon="${r5(p[1])}"><time>${seen}</time></trkpt>`).join('')}</trkseg></trk>`);
      else out.push(wpt(w.lat, w.lon, '⚠ ' + w.name, w.note, 'hazard:' + (w.htype || 'other'), 'Danger Area', w.seenAt || w.at));
    });
    if (inc.holes) holes.filter(here).forEach((h) => out.push(wpt(h.lat, h.lon, `${h.depthFt} ft`, h.bottom, 'hole', 'Circle, Blue', h.at).replace('<name>', `<ele>${(-h.depthFt * 0.3048).toFixed(2)}</ele><name>`)));
    if (inc.tracks) sessions.filter((s) => here(s) && s.endAt).forEach((s) => {
      const t = tracks.find((k) => k.sessionId === s.id); if (!t?.points.length) return;
      out.push(`  <trk><name>${x(lake?.name || '')} ${new Date(s.startAt).toLocaleDateString()}</name><type>track</type><trkseg>${t.points.map((p) => `<trkpt lat="${r5(p[0])}" lon="${r5(p[1])}"><time>${iso(p[2])}</time></trkpt>`).join('')}</trkseg></trk>`);
    });
    // GPX wants all <wpt> before <trk>
    out.sort((a, b) => (a.trim().startsWith('<wpt') ? 0 : 1) - (b.trim().startsWith('<wpt') ? 0 : 1));
    return { name: `IceLog ${lake?.name || 'lake'} ${new Date().toISOString().slice(0, 10)}.gpx`.replace(/[^\w .-]/g, ''), count: out.length,
      text: `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="IceLog" xmlns="http://www.topografix.com/GPX/1/1">\n  <metadata><name>${x(lake?.name || 'IceLog')}</name><time>${iso()}</time></metadata>\n${out.join('\n')}\n</gpx>\n` };
  };
  S.sendFile = async (name, text, type = 'application/gpx+xml') => {
    const file = new File([text], name, { type });
    if (navigator.canShare?.({ files: [file] }) && !window.IL_BUNDLED) { try { await navigator.share({ files: [file], title: name }); return 'shared'; } catch (e) { if (e.name === 'AbortError') return 'cancelled'; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click(); return 'downloaded';
  };

  // ---------- import GPX / KML ----------
  const kindOf = (type = '', sym = '', name = '') => {
    const s = `${type} ${sym} ${name}`.toLowerCase();
    if (/^hole$/i.test(type)) return ['hole'];
    const hm = type.match(/^hazard:(\w+)/); if (hm) return ['hazard', IL.hazards.TYPES[hm[1]] ? hm[1] : 'other'];
    if (/ridge/.test(s)) return ['hazard', 'ridge']; if (/crack/.test(s)) return ['hazard', 'crack']; if (/open water|thin|danger|hazard|avoid|⚠/.test(s)) return ['hazard', /open/.test(s) ? 'open' : /thin/.test(s) ? 'thin' : 'other'];
    if (/rock|boulder/.test(s)) return ['rock']; if (/hump|bar\b|reef/.test(s)) return ['hump']; if (/drop.?off|break\b|ledge/.test(s)) return ['dropoff'];
    if (/weed|cabbage|vegetation/.test(s)) return ['weeds']; if (/inflow|spring|current|creek|river mouth|neck/.test(s)) return ['water'];
    if (/\bcar\b|truck|vehicle/.test(s)) return ['truck']; if (/shack|house|building|shanty/.test(s)) return ['shack']; if (/parking|access|ramp|launch|road/.test(s)) return ['access'];
    return ['spot'];
  };
  S.parse = (text) => {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error('Not a GPX or KML file');
    const t = (el, tag) => el.getElementsByTagName(tag)[0]?.textContent?.trim() || '';
    const items = [];
    if (doc.documentElement.nodeName.toLowerCase() === 'gpx') {
      for (const w of [...doc.getElementsByTagName('wpt'), ...doc.getElementsByTagName('rtept')]) {
        const name = t(w, 'name') || 'Waypoint', [kind, htype] = kindOf(t(w, 'type'), t(w, 'sym'), name), ele = parseFloat(t(w, 'ele'));
        const time = Date.parse(t(w, 'time')) || null;
        items.push({ name: name.replace(/^⚠\s*/, ''), lat: +w.getAttribute('lat'), lon: +w.getAttribute('lon'), kind, htype, note: t(w, 'desc') || t(w, 'cmt') || null, at: time,
          // our own export names holes "12.3 ft" (exact); other apps → depth from negative elevation
          depthFt: kind === 'hole' ? (/^\d+(\.\d+)?\s*ft$/i.test(name) ? parseFloat(name) : isFinite(ele) && ele < 0 ? Math.round((-ele / 0.3048) * 10) / 10 : parseFloat(name)) : null });
      }
      for (const k of doc.getElementsByTagName('trk')) {
        const [kind, htype] = kindOf(t(k, 'type'), '', t(k, 'name')); if (kind !== 'hazard') continue;   // plain tracks aren't imported (yet)
        const pts = [...k.getElementsByTagName('trkpt')], line = pts.map((p) => [+p.getAttribute('lat'), +p.getAttribute('lon')]);
        if (line.length) items.push({ name: t(k, 'name').replace(/^⚠\s*/, '') || 'Hazard', lat: line[0][0], lon: line[0][1], kind, htype, note: t(k, 'desc') || null, line: line.length > 1 ? line : null, at: Date.parse(t(pts[0], 'time')) || null });
      }
    } else {   // KML: Placemarks with Point or LineString
      for (const pm of doc.getElementsByTagName('Placemark')) {
        const name = t(pm, 'name') || 'Waypoint', coords = t(pm, 'coordinates').split(/\s+/).filter(Boolean).map((c) => c.split(',').map(Number)).map(([lon, lat]) => [lat, lon]).filter((p) => isFinite(p[0]) && isFinite(p[1]));
        if (!coords.length) continue;
        const [kind, htype] = kindOf('', t(pm, 'styleUrl'), name + ' ' + t(pm, 'description'));
        if (coords.length > 1 && kind !== 'hazard') continue;
        items.push({ name: name.replace(/^⚠\s*/, ''), lat: coords[0][0], lon: coords[0][1], kind, htype, note: t(pm, 'description').replace(/<[^>]+>/g, ' ').trim().slice(0, 200) || null, line: coords.length > 1 ? coords : null });
      }
    }
    return items.filter((i) => isFinite(i.lat) && isFinite(i.lon) && Math.abs(i.lat) <= 90 && Math.abs(i.lon) <= 180);
  };

  // which lake is this point on? saved lakes first (within their size), else the nearest DNR lake within ~5 km
  S.lakeFor = async (p, lakes) => {
    const radius = (acres) => Math.sqrt(((acres || 500) * 4046.86) / Math.PI) * 1.5 + 800;
    let best = null;
    for (const l of lakes) { const d = IL.geo.dist([p.lat, p.lon], [l.lat, l.lon]), a = l.acres || IL.lakes.index?.find((q) => q.dow === (l.dow || l.id))?.acres; if (d < radius(a) && (!best || d < best.d)) best = { l, d }; }
    if (best) return { lake: best.l, isNew: false };
    for (const l of IL.lakes.index || []) { if (!l.lat) continue; const d = IL.geo.dist([p.lat, p.lon], [l.lat, l.lon]); if (d < Math.min(5000, radius(l.acres)) && (!best || d < best.d)) best = { l, d }; }
    return best ? { lake: { id: best.l.dow, dow: best.l.dow, name: best.l.name, county: best.l.county, lat: best.l.lat, lon: best.l.lon }, isNew: true } : null;
  };
  S.plan = async (items) => {
    const lakes = await IL.db.all('lakes'), out = [];
    for (const i of items) { const m = await S.lakeFor(i, lakes); if (m?.isNew && !lakes.some((l) => l.id === m.lake.id)) lakes.push(m.lake); out.push({ ...i, lake: m?.lake || null, newLake: m?.isNew || false }); }
    return out;
  };
  // save planned items; skips exact duplicates (same kind, name, ~same place)
  S.save = async (planned) => {
    const [wps, spots, holes, lakes] = await Promise.all(['waypoints', 'spots', 'holes', 'lakes'].map((s) => IL.db.all(s)));
    let saved = 0, dup = 0, skipped = 0;
    const near = (a, b) => IL.geo.dist([a.lat, a.lon], [b.lat, b.lon]) < 5;
    for (const p of planned) {
      if (!p.lake) { skipped++; continue; }
      if (!lakes.some((l) => l.id === p.lake.id)) { await IL.db.put('lakes', p.lake); lakes.push(p.lake); }
      const base = { lakeId: p.lake.id, lat: p.lat, lon: p.lon };
      if (p.kind === 'hole') { if (holes.some((h) => near(h, p) && h.depthFt === p.depthFt)) { dup++; continue; } if (!isFinite(p.depthFt)) { skipped++; continue; } await IL.db.put('holes', { ...base, depthFt: p.depthFt, bottom: p.note || '', at: p.at || Date.now() }); }
      else if (p.kind === 'spot') { if (spots.some((s) => near(s, p) && s.name === p.name) || wps.some((w) => near(w, p) && w.name === p.name)) { dup++; continue; } await IL.db.put('waypoints', { ...base, name: p.name, kind: 'spot', note: p.note, at: p.at || Date.now() }); }
      else { if (wps.some((w) => (near(w, p) || (w.line && near({ lat: w.line[0][0], lon: w.line[0][1] }, p))) && w.name === p.name && w.kind === p.kind)) { dup++; continue; }
        await IL.db.put('waypoints', { ...base, name: p.name, kind: p.kind, htype: p.htype, note: p.note, line: p.line || null, at: p.at || Date.now(), seenAt: p.kind === 'hazard' ? p.at || Date.now() : undefined }); }
      saved++;
    }
    IL.emit('waypoints');
    return { saved, dup, skipped };
  };
})(window.IL);

/* #import — preview + confirm for a shared link (#import?d=…) or a file picked in More (IL.state.importItems) */
(function (IL) {
  IL.views.import = {
    async render(el) {
      let items = IL.state.importItems, src = IL.state.importSrc || 'file';
      const d = new URLSearchParams(location.hash.split('?')[1] || '').get('d');
      if (d) { try { items = IL.share.decode(d); src = 'link'; } catch (e) { items = []; } }
      if (!items?.length) { el.innerHTML = IL.header('Import') + '<div class="wrap"><div class="card"><p class="muted" style="margin:0">Nothing to import — that link or file had no points in it.</p></div></div>'; return; }
      el.innerHTML = IL.header('Import', 'Checking which lake each point is on…');
      const planned = await IL.share.plan(items);
      const byLake = IL.groupBy(planned, (p) => p.lake?.name || '— not on a known lake —');
      const icon = (p) => (p.kind === 'hazard' ? IL.hazards.type(p)[1] : { truck: '🛻', shack: '🏠', access: '🅿', hole: '◦', spot: '●' }[p.kind] || '●');
      el.innerHTML = IL.header('Import', `${planned.length} point${planned.length === 1 ? '' : 's'} from ${src === 'link' ? 'a shared link' : IL.esc(IL.state.importName || 'a file')}`) + `
      <div class="wrap">
        ${Object.entries(byLake).map(([lk, ps]) => `<div class="card"><h3>${IL.esc(lk)}${ps[0].newLake ? ' <span class="act">new lake</span>' : ''}</h3><div class="list">${ps.slice(0, 60).map((p) => `
          <div class="it"><div class="sp" style="background:var(--bg2);color:${p.kind === 'hazard' ? 'var(--bad)' : 'var(--ice)'}">${icon(p)}</div>
            <div class="main"><b>${IL.esc(p.kind === 'hazard' ? IL.hazards.type(p)[0] + (p.name && p.name !== IL.hazards.type(p)[0] ? ': ' + p.name : '') : p.kind === 'hole' ? `Hole · ${p.depthFt} ft` : p.name)}</b>
            <span>${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}${p.line ? ` · line, ${p.line.length} pts` : ''}${p.note ? ' · ' + IL.esc(p.note.slice(0, 60)) : ''}</span></div></div>`).join('')}
          ${ps.length > 60 ? `<p class="sm muted">+ ${ps.length - 60} more</p>` : ''}</div></div>`).join('')}
        ${planned.some((p) => !p.lake) ? '<p class="sm warn">Points not on a Minnesota lake are skipped.</p>' : ''}
        <div class="grid2"><a class="btn" href="#more" style="text-align:center;text-decoration:none;line-height:36px">Cancel</a><button class="btn pri" id="impGo">Save ${planned.filter((p) => p.lake).length}</button></div>
      </div>`;
      IL.$('#impGo').onclick = async () => {
        const r = await IL.share.save(planned);
        IL.state.importItems = null;
        IL.toast(`Saved ${r.saved}${r.dup ? ` · ${r.dup} already had` : ''}${r.skipped ? ` · ${r.skipped} skipped` : ''}`);
        const first = planned.find((p) => p.lake);
        if (first) IL.state.mapLake = first.lake.dow || first.lake.id;
        IL.go('map');
      };
    },
  };
})(window.IL);
