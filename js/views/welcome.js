/* Welcome — shown once on a fresh install (IL.boot sends new installs here). Pick your lake by name or by
   "Lakes near me"; the lake you pick becomes your home lake and opens on the map. Skip keeps the default lake. */
(function (IL) {
  const done = () => IL.db.setting('welcomed', true);

  IL.welcome = {
    // a brand-new install: no version seen yet and the welcome hasn't been shown
    async shouldShow() { return !window.IL_BUNDLED && IL.viewAllowed('welcome') && !(await IL.db.setting('seenVersion')) && !(await IL.db.setting('welcomed')); },
  };

  IL.views.welcome = {
    async render(el) {
      const index = await IL.lakes.loadIndex();
      const row = (l, extra = '') => `<div class="it" data-dow="${l.dow}" style="cursor:pointer"><div class="main"><b>${IL.esc(l.name)}</b><span>${IL.esc(l.county || '')}${l.county ? ' County' : ''}${extra}</span></div>${l.hasContours ? '<span class="badge good">Depth map</span>' : ''}</div>`;
      el.innerHTML = `<div class="wrap" style="padding-top:calc(18px + env(safe-area-inset-top))">
        <div class="row" style="gap:12px;align-items:center"><img src="icons/icon-192.png" alt="" width="56" height="56" style="border-radius:14px"><div><h1 style="margin:0">IceLog</h1><div class="muted">Minnesota lake depth maps for ice fishing</div></div></div>
        <div class="card" style="margin-top:14px">
          <p style="margin:0 0 6px">See the DNR depth lines for ${index.length.toLocaleString()} Minnesota lakes, where you are on the ice, and how deep it is under you. Drop pins for your spots. It’s free, and once a lake is loaded it works with no signal.</p>
        </div>
        <div class="card">
          <h3 style="margin:0 0 8px">Pick your lake</h3>
          <input id="wq" placeholder="Search by lake name or county" autocomplete="off" style="width:100%;padding:11px 12px">
          <button class="btn" id="wnear" data-f="nearMe" style="width:100%;margin-top:8px">📍 Lakes near me</button>
          <p class="sm muted" style="margin:6px 0 0">Near me and the map use your location only on your phone, to sort lakes and show where you are. It isn’t sent anywhere.</p>
          <div class="list" id="wres" style="margin-top:6px"></div>
        </div>
        <p class="sm muted" style="margin:10px 2px">Not for navigation. Depth lines are DNR survey estimates. Always check the ice yourself: <a href="https://www.dnr.state.mn.us/safety/ice/thickness.html" target="_blank" rel="noopener">DNR ice thickness guide</a>.</p>
        <button class="btn" id="wskip" style="width:100%">Skip for now</button>
      </div>`;
      const res = IL.$('#wres');
      IL.$('#wq').oninput = (e) => { res.innerHTML = IL.lakes.search(e.target.value).slice(0, 10).map((l) => row(l)).join(''); };
      IL.$('#wnear').onclick = () => {
        const b = IL.$('#wnear');
        if (!navigator.geolocation) return IL.toast('This phone can’t share its location — search by name instead');
        b.textContent = '📍 Finding you…'; b.disabled = true;
        navigator.geolocation.getCurrentPosition((p) => {
          const here = [p.coords.latitude, p.coords.longitude];
          const near = index.map((l) => [IL.geo.dist(here, [l.lat, l.lon]) / 1609.34, l]).sort((a, b) => a[0] - b[0]).slice(0, 10);
          res.innerHTML = near.map(([mi, l]) => row(l, ` · ${mi < 10 ? mi.toFixed(1) : Math.round(mi)} mi`)).join('');
          b.textContent = '📍 Lakes near me'; b.disabled = false;
        }, () => { b.textContent = '📍 Lakes near me'; b.disabled = false; IL.toast('Couldn’t get your location — search by name instead'); },
        { timeout: 10000, maximumAge: 600000 });
      };
      res.onclick = async (e) => {
        const it = e.target.closest('[data-dow]'); if (!it) return;
        const l = index.find((x) => x.dow === it.dataset.dow); if (!l) return;
        const lakes = await IL.db.all('lakes');
        for (const x of lakes.filter((x) => x.primary)) await IL.db.put('lakes', { ...x, primary: false });
        const have = lakes.find((x) => x.dow === l.dow);
        await IL.db.put('lakes', { ...(have || { id: l.dow, dow: l.dow, name: l.name, county: l.county, lat: l.lat, lon: l.lon }), primary: true });
        await done();
        IL.state.mapLake = l.dow; IL.go('map');
      };
      IL.$('#wskip').onclick = async () => { await done(); IL.go('map'); };
    },
  };
})(window.IL);
