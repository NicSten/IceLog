/* Drops on the phone and on the map: saving, the 🌡 Drop sheet, the pins and the three map pictures.
   js/views/map.js calls IL.dropBook.attach() once per map; everything here sits behind the `drops` switch. */
(function (IL) {
  const D = IL.drops;
  const T_COLORS = ['#dff3ff', '#b7e0f7', '#8cc4ea', '#7f9fd8', '#9a7cc4', '#c25f9e', '#e0566d', '#f07a3c'];
  let sample = null, view = null;             // sample = made-up drops, only ever in memory
  const deg = (x) => `${x.toFixed(1)} °F`, ft = (x) => `${(Math.round(x * 10) / 10).toString()} ft`;
  const goodFix = (maxAge = 60e3) => { const g = IL.state.lastFix; return g && !g.sim && Date.now() - (g.at || 0) < maxAge && (g.acc || 0) <= 50 ? g : null; };

  // Where the phone has been lately, kept only while IceLog is open. A drop goes where the phone was when it came up, not where it is now.
  const trail = [];
  IL.on('gps', (g) => { if (!g.sim && (g.acc || 0) <= 50) { trail.push(g); while (trail.length > 3000 || (trail.length && g.at - trail[0].at > 36e5)) trail.shift(); } });
  const placeAt = (t) => trail.filter((g) => g.at > t - 60e3 && g.at < t + 20e3).sort((a, b) => Math.abs(a.at - t) - Math.abs(b.at - t))[0] || null;

  const Bk = IL.dropBook = {
    // true once it's safely on the phone. Only then may the beacon forget it.
    async fromBeacon(rec) {
      const safe = IL.db.mode === 'indexeddb';                           // otherwise it's gone when IceLog closes
      if (await IL.db.get('drops', rec.id)) return safe;                 // already have it: the "saved" message got lost last time
      const { ageS, ...d } = rec, g = ageS != null && !(d.flags & D.FLAGS.cutShort) ? placeAt(Date.now() - ageS * 1000) : null;
      const lake = view?.lake || (await IL.db.all('lakes')).find((l) => l.primary) || (await IL.db.all('lakes'))[0];
      d.lakeId = lake?.id; d.at = ageS == null ? Date.now() : Date.now() - ageS * 1000;
      if (g) Object.assign(d, { lat: +g.lat.toFixed(6), lon: +g.lon.toFixed(6), acc: Math.round(g.acc || 0) });
      await IL.db.put('drops', d);
      navigator.vibrate?.([120, 60, 120]);
      const s = D.summary(d);
      IL.toast(`Drop saved · ${ft(d.bottomFt)}${s.temps ? ` · ${deg(s.bottomF)} at the bottom` : ''}${g ? '' : ' · needs a spot'}`);
      view?.refresh();
      return safe;
    },
    async lakeDrops(lakeId) { return sample || (await IL.db.all('drops')).filter((d) => d.lakeId === lakeId).sort((a, b) => b.at - a.at); },
    _sample: () => sample,
  };

  // temperature against depth, depth going down like a flasher
  Bk.chart = (d) => {
    const p = d.profile; if (!p.length) return '<p class="sm muted">Only the bottom depth on this one.</p>';
    const W = 260, H = 190, l = 34, t = 8, b = 26, r = 10, deep = Math.max(d.bottomFt || 0, p.at(-1)[0]) || 1, fs = p.map((x) => D.cToF(x[1]));
    const lo = Math.min(31.5, Math.floor(Math.min(...fs))), hi = Math.max(36, Math.ceil(Math.max(...fs))), x = (v) => l + ((v - lo) / (hi - lo)) * (W - l - r), y = (v) => t + (v / deep) * (H - t - b);
    const step = [1, 2, 5, 10, 20].find((s) => deep / s <= 6) || 20; let g = '';
    for (let v = 0; v <= deep; v += step) g += `<line x1="${l}" x2="${W - r}" y1="${y(v)}" y2="${y(v)}" stroke="#24364b"/><text x="${l - 5}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
    for (let v = Math.ceil(lo); v <= hi; v += hi - lo > 8 ? 2 : 1) g += `<text x="${x(v)}" y="${H - 10}" text-anchor="middle">${v}°</text>`;
    g += `<line x1="${x(33.8)}" x2="${x(33.8)}" y1="${t}" y2="${H - b}" stroke="#4fd18b" stroke-dasharray="3 4" opacity=".7"/>`;
    if (d.fishFt != null) g += `<text x="${W - r - 14}" y="${y(d.fishFt) + 5}" font-size="16">🐟</text>`;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Temperature by depth" style="font:10px system-ui;fill:#9fb3c6;display:block">${g}<path d="${p.map((q, i) => `${i ? 'L' : 'M'}${x(fs[i]).toFixed(1)} ${y(q[0]).toFixed(1)}`).join('')}" fill="none" stroke="#ff7a2f" stroke-width="2.5"/>${p.length < 12 ? p.map((q, i) => `<circle cx="${x(fs[i])}" cy="${y(q[0])}" r="3" fill="#ff7a2f"/>`).join('') : ''}</svg>`;
  };

  Bk.attach = async ({ map, lake, sheet, openSheet, depthImage, dnrLayer, restoreBand, setFollow }) => {
    const layer = L.layerGroup().addTo(map); let img = null, list = [], mode = 'depth', open = null, every = false;
    const legend = L.control({ position: 'bottomleft' }); let lg = null;
    legend.onAdd = () => (lg = L.DomUtil.create('div', 'zlegend droplegend')); legend.addTo(map); lg.style.display = 'none';

    const placed = () => list.filter((d) => d.lat != null);
    const draw = () => {
      layer.clearLayers(); if (img) { map.removeLayer(img); img = null; }
      const pts = placed(), sug = D.suggest(list); lg.style.display = 'none';
      const val = { depth: D.bottom, temp: (d) => { const s = D.summary(d); return s.temps && D.touched(d) ? s.bottomF : null; }, try: D.bottom }[mode];
      const use = pts.map((d) => ({ lat: d.lat, lon: d.lon, depthFt: val(d) })).filter((h) => h.depthFt != null);
      const wide = new Set(use.map((h) => h.lat.toFixed(5))).size > 2 && new Set(use.map((h) => h.lon.toFixed(5))).size > 2;
      const band = mode === 'try' && sug.min != null ? { min: sug.min, max: sug.max } : null;
      if (use.length >= 6 && wide && (mode !== 'try' || band)) {
        const di = depthImage(use, band, mode === 'temp' ? 0.25 : 1, mode === 'temp' ? T_COLORS : undefined);
        img = L.imageOverlay(di.url, di.bounds, { opacity: 0.8, className: 'dropimg' }).addTo(map);
        const bar = (cs, a, b, u) => `<div style="display:flex;margin-top:4px">${cs.map((c) => `<span style="width:14px;height:10px;background:${c}"></span>`).join('')}</div><div style="display:flex;justify-content:space-between"><span>${a}</span><span>${b}${u}</span></div>`;
        lg.style.display = '';
        lg.innerHTML = (sample ? '<b class="warn">SAMPLE · </b>' : '') + (mode === 'try' ? '<span style="display:inline-block;width:14px;height:10px;background:#4fd18b;vertical-align:middle"></span> Worth trying' : mode === 'temp' ? 'Bottom temperature' + bar(T_COLORS, di.dmin.toFixed(1), di.dmax.toFixed(1), ' °F') : 'Bottom depth' + bar(IL.DEPTH_COLORS, di.dmin.toFixed(1), di.dmax.toFixed(1), ' ft'));
      }
      if (dnrLayer && !sample) band ? dnrLayer.setBand(band) : restoreBand();        // on lakes the DNR has mapped, light up the whole lake
      pts.forEach((d) => {
        const s = D.summary(d), txt = mode === 'temp' && s.temps ? `${s.bottomF.toFixed(1)}°` : `${(d.bottomFt ?? 0).toFixed(1)}′${D.touched(d) ? '' : '+'}`;
        L.marker([d.lat, d.lon], { icon: L.divIcon({ className: 'wpicon', iconSize: [0, 0], html: `<div class="droppin">${d.fishFt != null ? '🐟 ' : ''}${txt}</div>` }), title: `Drop ${txt}` }).on('click', () => detail(d)).addTo(layer);
      });
    };
    const refresh = async () => { list = await Bk.lakeDrops(lake.id); if (!document.body.contains(sheet)) return; draw(); if (sheet.style.display === 'block' && sheet.dataset.k === 'drops' && open === 'home') home(); };
    const show = (html, fn, name) => { open = name; sheet.dataset.k = 'drops'; openSheet(html, fn); };
    const close = () => { sheet.style.display = 'none'; open = null; };
    const head = (t, back) => `<h3>${t} <span class="act" data-a="${back ? 'home' : 'x'}">${back ? '‹ back' : 'close'}</span></h3>`;

    const link = () => {
      const B = IL.beacon;
      if (!B.supported()) return '<p class="sm muted" style="margin:0 0 10px">This browser can’t reach a beacon. Chrome on an Android phone can. You can still type drops in.</p>';
      if (B.state === 'off') return '<button class="btn full" data-a="connect">Connect a Fathom beacon</button>';
      return `<p class="sm" style="margin:0 0 4px"><span class="dot ${B.state === 'on' ? 'live' : ''}" style="display:inline-block"></span> <b>${IL.esc(B.name)}</b> ${B.state === 'on' ? 'connected.' : 'is out of range or under water.'} Drops load by themselves while IceLog is open.</p><p class="sm muted" style="margin:0 0 10px">Hold it just under the ice for 10 seconds, lower it a foot every two seconds, and rest it on the bottom for 3.</p>`;
    };
    const home = () => {
      const sug = list.length ? D.suggest(list) : null, n = placed().filter(D.touched).length;
      const chip = (k, t) => `<button class="chip ${mode === k ? 'on' : ''}" data-m="${k}" style="min-height:40px;padding:6px 10px">${t}</button>`;
      show(`${head('Ice hole drops')}
        ${sample ? '<p class="sm" style="margin:0 0 10px"><b class="warn">Sample data.</b> A made-up lake bottom with made-up temperatures and fish. Nothing here is real or saved.</p>' : link()}
        ${list.length ? `<div class="chips" style="gap:6px;margin:10px 0">${chip('depth', 'Bottom depth')}${chip('temp', 'Bottom temp')}${chip('try', 'Where to try')}</div>
          ${mode === 'try' ? `<p style="margin:0 0 4px"><b>${IL.esc(sug.title)}</b></p><p class="sm muted" style="margin:0 0 10px">${IL.esc(sug.why)}</p>` : ''}
          ${n < 6 ? `<p class="sm muted" style="margin:0 0 10px">${n} of 6 drops with a spot and a bottom, to color in the map.</p>` : ''}
          <div class="list">${[...list].sort((a, b) => (a.lat != null) - (b.lat != null)).slice(0, every ? 999 : 3).map((d) => { const s = D.summary(d); return `<div class="it" data-d="${d.id}" style="cursor:pointer"><div class="main"><b>${ft(d.bottomFt ?? 0)}${s.temps ? ` · ${deg(s.bottomF)}` : ''}${d.fishFt != null ? ' · 🐟' : ''}</b><span>${sample ? 'Sample' : `${IL.fmtDate(d.at)} ${IL.fmtTime(d.at)}`}${d.lat == null ? ' · <span class="warn">needs a spot</span>' : ''}</span></div><div class="r">›</div></div>`; }).join('')}</div>${list.length > 3 && !every ? `<button class="btn sm" data-a="every" style="width:100%;margin-top:8px">Show all ${list.length}</button>` : ''}`
          : `<p class="sm muted" style="margin:10px 0">Lower a thermometer or a Fathom beacon down the hole. Each drop goes on the map with its depth and temperature, and six or more color it in.</p>`}
        <div class="grid2" style="margin-top:10px">${sample ? '<button class="btn pri" data-a="nosample" style="grid-column:1/-1">Remove the sample</button>' : `<button class="btn pri" data-a="type">Type one in</button>${list.length ? '' : '<button class="btn" data-a="sample">See an example</button>'}`}</div>`, async (e) => {
          const t = e.target.closest('[data-a],[data-m],[data-d]'); if (!t) return;
          if (t.dataset.m) { mode = t.dataset.m; draw(); return home(); }
          if (t.dataset.d) return detail(list.find((d) => d.id === t.dataset.d));
          const a = t.dataset.a;
          if (a === 'x') return close();
          if (a === 'every') { every = true; return home(); }
          if (a === 'type') return typeIn();
          if (a === 'connect') { try { await IL.beacon.connect(); home(); } catch (err) { if (err.name !== 'NotFoundError') IL.toast(err.name === 'SecurityError' ? 'Bluetooth is blocked for this site' : 'Couldn’t open Bluetooth. Is it on?'); else IL.toast('No beacon picked. Dip it 6 in. in water to wake it.'); } return; }
          if (a === 'sample') { try { await loadSample(); } catch (err) { return IL.toast('Couldn’t load the example'); } mode = 'try'; list = sample; draw(); setFollow(false); home(); const h = map.getSize().y, low = Math.min(sheet.offsetHeight + 90, h - 220);          // fit the drops in the part of the map the sheet leaves open
            return map.fitBounds(L.latLngBounds(sample.map((d) => [d.lat, d.lon])), { paddingTopLeft: [40, 110], paddingBottomRight: [40, low] }); }
          if (a === 'nosample') { sample = null; mode = 'depth'; await refresh(); return home(); }
        }, 'home');
    };
    const loadSample = async () => {
      const j = await (await fetch('data/sample-drops.json')).json();   // in the offline shell (sw.js)
      sample = j.drops.map((s, i) => {
        const b = Uint8Array.from(s.packet.match(/../g), (h) => parseInt(h, 16)), { ageS, ...d } = D.decode(new DataView(b.buffer));
        return { ...d, id: 'sample-' + i, source: 'sample', lakeId: lake.id, at: Date.now(), lat: lake.lat + (s.north_m - 180) / 111320, lon: lake.lon + (s.east_m - 200) / (111320 * Math.cos(lake.lat * Math.PI / 180)), fishFt: s.fish_ft ?? null };
      });
    };

    const detail = (d) => {
      if (!d) return home();
      const s = D.summary(d), fl = d.flags || 0, notes = [];
      if (fl & D.FLAGS.tooFast) notes.push('It went down fast, so the temperatures are rough. Aim for a foot a second or slower.');
      if (fl & D.FLAGS.cutShort) notes.push('This one was cut short.');
      if (d.bottomFt != null && !D.touched(d)) notes.push('It may not have reached bottom, so it’s left out of the depth map.');
      if (fl & D.FLAGS.pastRange) notes.push('Deeper than 60 ft, where the beacon stops reading temperature.');
      if (fl & D.FLAGS.lowBattery) notes.push('The beacon’s battery is low. Charge it indoors.');
      let fish = d.fishFt, moving = d.lat == null;
      const save = async (ch) => { Object.assign(d, ch); if (!sample) await IL.db.put('drops', d); draw(); };
      const paint = () => show(`${head(ft(d.bottomFt ?? 0) + ' of water', true)}
        ${sample ? '<p class="sm" style="margin:0 0 6px"><b class="warn">Sample data.</b></p>' : ''}${Bk.chart({ ...d, fishFt: fish })}
        ${s.temps ? `<p class="sm" style="margin:6px 0">${deg(s.bottomF)} at the bottom, ${deg(s.topF)} at ${ft(s.topFt)}.${s.warmFt != null && !s.allWarm ? ` Above 34 °F (green line) from ${ft(s.warmFt)} down.` : ''}</p>` : ''}
        ${notes.map((n) => `<p class="sm warn" style="margin:4px 0">${n}</p>`).join('')}
        ${moving ? '<p class="sm warn" style="margin:8px 0 6px">Where was this hole?</p><div class="grid2"><button class="btn sm" data-a="here">Where I’m standing</button><button class="btn sm" data-a="mid">Middle of the map</button></div>' : ''}
        ${sample ? '' : `<div class="grid2" style="margin-top:8px">${moving ? '' : '<button class="btn sm" data-a="move">Wrong spot? Move it</button>'}${d.bottomFt == null ? '' : `<button class="btn sm" data-a="touch">${D.touched(d) ? 'Didn’t reach bottom' : 'It did reach bottom'}</button>`}</div>`}
        <label class="f">Fish caught here, how deep?</label>
        ${fish == null ? '<button class="btn full" data-a="fish">🐟 Mark fish</button>' : `<div class="stepper"><button data-a="up">−</button><div class="val">${ft(fish)}</div><button data-a="down">+</button></div><button class="btn sm" data-a="nofish" style="margin-top:8px">No fish here</button>`}
        ${sample ? '' : '<button class="btn sm" data-a="del" style="width:100%;color:var(--bad);margin-top:12px">🗑 Delete</button>'}`, async (e) => {
          const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
          if (a === 'home') return home();
          if (a === 'move') { moving = true; return paint(); }
          if (a === 'touch') { await save({ noBottom: D.touched(d) }); return detail(d); }
          if (a === 'fish') fish = Math.max(0, Math.round((d.bottomFt ?? 1) - 1));
          if (a === 'up') fish = Math.max(0, fish - 0.5);
          if (a === 'down') fish = Math.min(d.bottomFt ?? 200, fish + 0.5);
          if (a === 'nofish') fish = null;
          if (['fish', 'up', 'down', 'nofish'].includes(a)) { await save({ fishFt: fish }); return paint(); }
          if (a === 'here') { const g = goodFix(); if (!g) return IL.toast('No good GPS spot yet. Give it a few seconds outside.'); await save({ lat: +g.lat.toFixed(6), lon: +g.lon.toFixed(6), acc: Math.round(g.acc || 0) }); moving = false; return paint(); }
          if (a === 'mid') { const c = map.getCenter(); await save({ lat: +c.lat.toFixed(6), lon: +c.lng.toFixed(6), acc: null }); moving = false; return paint(); }
          if (a === 'del') { await IL.db.del('drops', d.id); close(); await refresh(); IL.snack('Deleted the drop', 'Undo', async () => { await IL.db.put('drops', d); refresh(); }); }
        }, 'detail');
      paint();
    };

    const typeIn = () => {
      const rows = [2, 4, 6, 8, 10].map((x) => [x, '']); let ice = 32, bottom = '';
      const num = (v) => (v === '' ? NaN : +v);
      const inp = (attrs, v) => `<input type="number" inputmode="decimal" step="0.1" value="${v}" ${attrs} style="padding:10px;text-align:center">`;
      const keep = () => { IL.$$('[data-r]', sheet).forEach((n) => { rows[+n.dataset.r][+n.dataset.c] = n.value; }); ice = IL.$('#dIce').value; bottom = IL.$('#dBot').value; };
      const paint = () => show(`${head('Type a drop in', true)}
        <div class="grid2"><label class="sm muted">Bottom, ft${inp('id="dBot"', bottom)}</label><label class="sm muted">In ice water it read, °F${inp('id="dIce"', ice)}</label></div>
        <p class="sm muted" style="margin:6px 0 0">Type what it showed. IceLog takes the ice water difference off for you.</p>
        <div class="grid2 sm muted" style="margin-top:10px"><span>Depth from the top of the water, ft</span><span>Temperature, °F</span></div>
        ${rows.map((r, i) => `<div class="grid2" style="margin-top:6px">${inp(`data-r="${i}" data-c="0" aria-label="Depth ${i + 1}"`, r[0])}${inp(`data-r="${i}" data-c="1" aria-label="Temperature ${i + 1}"`, r[1])}</div>`).join('')}
        <div class="grid2" style="margin-top:10px"><button class="btn" data-a="row">+ Row</button><button class="btn pri" data-a="save">Save</button></div>`, async (e) => {
          const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
          if (a === 'home') return home();
          keep();
          if (a === 'row') { rows.push([(num(rows.at(-1)[0]) || 0) + 2, '']); return paint(); }
          const zero = num(ice), typed = rows.map((r) => r.map(num)).filter((r) => isFinite(r[1])), b = num(bottom);
          if (!isFinite(zero) || zero < 25 || zero > 40) return IL.toast('Ice water should read near 32 °F');
          if (typed.some((r) => !isFinite(r[0]) || r[0] < 0 || r[0] > 400)) return IL.toast('Check the depths');
          if (typed.some((r) => r[1] - zero < -3 || r[1] - zero > 60)) return IL.toast('A temperature looks off. Water can’t be under 32 °F.');
          if (!typed.length && !(b > 0)) return IL.toast('Type the bottom depth or a temperature');
          if (b <= 0 || b > 400 || typed.some((r) => r[0] > b)) return IL.toast('The bottom should be the deepest number');
          const d = { id: IL.uid(), lakeId: lake.id, at: Date.now(), flags: 0, fishFt: null, ...D.fromHand(typed, zero, isFinite(b) ? b : null) };   // it asks for the place next: you may be typing at home
          await IL.db.put('drops', d); await refresh(); IL.toast('Saved. Now where was the hole?'); detail(d);
        }, 'type');
      paint();
    };

    const btn = IL.$('#bDrop');
    btn.onclick = () => (sheet.style.display === 'block' && sheet.dataset.k === 'drops' ? close() : home());
    const face = () => btn.classList.toggle('pri', IL.beacon.state === 'on');        // blue = beacon connected
    IL.onView('beacon', () => { if (document.body.contains(btn)) { face(); if (open === 'home' && sheet.style.display === 'block') home(); } });
    IL.onView('beacon:problem', (m) => IL.toast(m));
    face();
    view = { lake, refresh };
    if (sample && sample[0].lakeId !== lake.id) sample = null;
    await refresh();
  };
})(window.IL);
