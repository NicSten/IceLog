/* More: spots, gear checklist, regs, backup/settings. v0.1 = lightweight stubs on real data. */
(function (IL) {
  IL.views.more = {
    async render(el) {
      const spots = await IL.db.all('spots');
      const lakes = await IL.db.all('lakes');
      const gear = (await IL.db.all('gear')).sort((a, b) => b.pinned - a.pinned);
      const regs = await IL.db.all('regs');
      const lakeName = (id) => lakes.find((l) => l.id === id)?.name;

      el.innerHTML = IL.header('More', `Storage: ${IL.db.mode}${(await IL.db.setting('demo')) ? ' · demo data loaded' : ''}`) + `
      <div class="wrap">
        <div class="grid3" style="margin-top:6px">
          <a class="btn" href="#lake" style="text-align:center;text-decoration:none;padding:14px 6px">🗺 Lake info</a>
          <a class="btn" href="#ice" style="text-align:center;text-decoration:none;padding:14px 6px">🧊 Ice safety</a>
          <a class="btn" href="#moon" style="text-align:center;text-decoration:none;padding:14px 6px">🌙 Moon</a>
        </div>
        <div class="grid2" style="margin-top:10px"><a class="btn" href="#trips" style="text-align:center;text-decoration:none;line-height:36px">▶ Past trips</a><a class="btn" href="#whatsnew" style="text-align:center;text-decoration:none;line-height:36px">🆕 What’s new <small class="muted">v${IL.VERSION}</small></a></div>
        <div class="card"><h3>Data sources</h3><div class="list">
          <div class="it"><div class="main"><b>DNR lake index</b><span>${IL.esc(IL.lakes.indexSource || '')} · ${(IL.lakes.index || []).length.toLocaleString()} lakes</span></div></div>
          <div class="it"><div class="main"><b>Weather</b><span>Open-Meteo, live when you have signal, cached 48 h</span></div></div>
          <div class="it"><div class="main"><b>Sun / moon</b><span>Computed on the phone (SunCalc) — no signal needed</span></div></div>
          <div class="it"><div class="main"><b>Depth</b><span>Your drilled holes${(IL.lakes.index || []).some((l) => l.hasContours) ? ' + DNR contours' : ' (DNR contours load via fetch script)'}</span></div></div>
        </div></div>
        <div class="card"><h3>Gear checklist <span class="act" id="gearReset">reset</span></h3>
          <div class="list" id="gear">${gear.map((g) => `
            <div class="it" data-id="${g.id}" style="cursor:pointer"><span style="font-size:20px">${g.checked ? '☑' : '☐'}</span>
              <div class="main"><b class="${g.pinned && !g.checked ? 'warn' : ''}">${IL.esc(g.name)}</b><span>${g.category}${g.pinned ? ' · must-have' : ''}</span></div></div>`).join('')}</div></div>

        <div class="card"><h3>Spots <span class="act">+ drop pin (v0.2)</span></h3>
          <div class="list">${spots.map((s) => `
            <div class="it"><div class="sp" style="background:var(--bg2);color:var(--ice)">${s.depthFt}'</div>
              <div class="main"><b>${IL.esc(s.name)}</b><span>${IL.esc(lakeName(s.lakeId))} · ${s.structure}</span></div>
              <div class="r">${s.lat.toFixed(3)}<br>${s.lon.toFixed(3)}</div></div>`).join('')}</div></div>

        <div class="card"><h3>My regs quick-ref</h3>
          <div class="list">${regs.map((r) => `<div class="it">${IL.spIcon(r.species)}<div class="main"><b>${IL.sp(r.species).name}: ${r.dailyLimit}/day</b><span>${IL.esc(r.notes || '')}</span></div></div>`).join('')}</div>
          <p class="sm faint" style="margin:8px 0 0">You enter these — the app doesn't ship regs (they change, and special-regs lakes differ). Check the DNR regs book.</p></div>

        <div class="card"><h3>Share &amp; import waypoints</h3>
          <p class="sm muted" style="margin:0 0 8px">GPX works with Garmin, onX, Navionics and Google Earth. Imported points land on whichever lake they’re on.</p>
          <select id="gxLake">${(await IL.db.all('lakes')).map((l) => `<option value="${l.id}" ${l.primary ? 'selected' : ''}>${IL.esc(l.name)}</option>`).join('')}</select>
          <div class="chips" id="gxInc" style="margin:8px 0">${[['waypoints', 'Waypoints', 1], ['spots', 'Spots', 1], ['hazards', 'Hazards', 1], ['holes', 'Hole depths', 0], ['tracks', 'Tracks', 0]].map(([k, l, on]) => `<button class="chip ${on ? 'on' : ''}" data-k="${k}">${l}</button>`).join('')}</div>
          <div class="grid2"><button class="btn pri" id="gxOut">Export GPX</button><label class="btn" style="text-align:center">Import GPX / KML<input type="file" id="gxIn" accept=".gpx,.kml,.xml,application/gpx+xml,application/vnd.google-earth.kml+xml" hidden></label></div>
        </div>

        <div class="card"><h3>Backup</h3>
          <div class="grid2"><button class="btn" id="exp">Export JSON</button><button class="btn" id="csv">Catches CSV</button></div>
          <label class="btn" style="display:block;text-align:center;margin-top:10px">Import JSON<input type="file" id="imp" accept=".json" hidden></label>
          <div class="hr"></div>
          <div class="grid2"><button class="btn" id="reset">Load demo data</button><button class="btn" id="wipe" style="color:var(--bad)">Erase everything</button></div>
          <p class="sm faint" style="margin:8px 0 0">Both replace what’s on this phone — export a backup first.</p>
        </div>

        <div class="card"><h3>Coming later</h3><div class="list">${[
          ['BLE tip-up flag sensor', 'ESP32-C3 + hall switch → Web Bluetooth push'], ['Shanty node', 'BME280 + CO sensor: inside temp, local barometer, CO alarm'],
['Heater / propane log', 'Tank hours + CO detector check'], ['Photos', 'Bump-board shot on each catch']]
          .map(([a, b]) => `<div class="it"><div class="main"><b>${a}</b><span>${b}</span></div></div>`).join('')}</div></div>
      </div>`;

      IL.$('#gxInc').onclick = (e) => { const b = e.target.closest('.chip'); if (b) b.classList.toggle('on'); };
      IL.$('#gxOut').onclick = async () => {
        const inc = Object.fromEntries(IL.$$('#gxInc .chip').map((c) => [c.dataset.k, c.classList.contains('on')]));
        const g = await IL.share.gpx(IL.$('#gxLake').value, inc);
        if (!g.count) return IL.toast('Nothing on that lake to export yet');
        const how = await IL.share.sendFile(g.name, g.text); if (how !== 'cancelled') IL.toast(`${g.count} items ${how}`);
      };
      IL.$('#gxIn').onchange = async (e) => {
        const f = e.target.files[0]; if (!f) return;
        try { IL.state.importItems = IL.share.parse(await f.text()); IL.state.importName = f.name; IL.state.importSrc = 'file'; IL.go('import'); }
        catch (err) { IL.toast('Couldn’t read that file — is it GPX or KML?'); }
        e.target.value = '';
      };
      IL.$('#gear').onclick = async (e) => { const it = e.target.closest('.it'); if (!it) return; const g = gear.find((x) => x.id === it.dataset.id); g.checked = !g.checked; await IL.db.put('gear', g); IL.render(); };
      IL.$('#gearReset').onclick = async () => { for (const g of gear) { g.checked = false; await IL.db.put('gear', g); } IL.render(); };
      const dl = (name, text, type) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); };
      IL.$('#exp').onclick = async () => dl(`icelog-${new Date().toISOString().slice(0, 10)}.json`, await IL.db.exportJSON(), 'application/json');
      IL.$('#csv').onclick = async () => dl('icelog-catches.csv', await IL.db.catchesCSV(), 'text/csv');
      IL.$('#imp').onchange = async (e) => { try { await IL.db.importJSON(await e.target.files[0].text()); IL.toast('Imported'); IL.render(); } catch (err) { IL.toast(err.message); } };
      IL.$('#reset').onclick = async () => { if (!IL.confirm('Replace all data with demo data?')) return; await IL.db.clearAll(); await IL.demo.seed(); IL.toast('Demo loaded'); IL.go('ontheice'); };
      IL.$('#wipe').onclick = async () => { if (!IL.confirm('Erase ALL IceLog data on this phone?')) return; await IL.db.clearAll(); await IL.demo.defaults(); IL.toast('Erased'); IL.go('ontheice'); };
    },
  };
})(window.IL);
