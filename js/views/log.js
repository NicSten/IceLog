/* Quick catch logger — species chip → length stepper → save. Everything else optional. */
(function (IL) {
  IL.views.log = {
    async render(el) {
      const sid = await IL.db.setting('activeSession');
      const session = sid && (await IL.db.get('sessions', sid));
      const lake = session && (await IL.db.get('lakes', session.lakeId));
      const spot = session?.spotId && (await IL.db.get('spots', session.spotId));
      const recent = (await IL.db.all('catches')).sort((a, b) => b.at - a.at);
      const lastLures = [...new Set(recent.map((c) => c.lure))].slice(0, 5);
      const pre = IL.state.prefill || {}; IL.state.prefill = null;

      const f = { species: recent[0]?.species || 'walleye', lengthIn: 15, depthFt: pre.depthFt ?? spot?.depthFt ?? 20, method: pre.method || 'jig', lure: pre.lure || lastLures[0] || '', color: '', kept: false };

      el.innerHTML = IL.header('Log a fish', lake ? `${lake.name}${spot ? ' · ' + spot.name : ''}` : 'No active session — will save without one') + `
      <div class="wrap">
        <div class="card"><h3>Species</h3><div class="chips" id="sp">${IL.SPECIES.map((s) => `<button class="chip" data-v="${s.id}">${s.name}</button>`).join('')}</div></div>
        <div class="card"><h3>Length (in)</h3>
          <div class="stepper" data-k="lengthIn" data-step="0.25"><button>−</button><div class="val"></div><button>+</button></div>
          <div class="chips" style="margin-top:10px;justify-content:center" id="quickLen"></div>
        </div>
        <div class="card"><h3>Depth (ft)</h3><div class="stepper" data-k="depthFt" data-step="1"><button>−</button><div class="val"></div><button>+</button></div></div>
        <div class="card"><h3>How</h3>
          <div class="chips" id="method">${[['jig', 'Jigging'], ['tipup', 'Tip-up'], ['deadstick', 'Deadstick'], ['spear', 'Spear']].map(([v, l]) => `<button class="chip" data-v="${v}">${l}</button>`).join('')}</div>
          <label class="f">Lure / bait</label>
          <input id="lure" list="lures" value="${IL.esc(f.lure)}" placeholder="Jigging Rap, slab spoon…">
          <datalist id="lures">${lastLures.map((l) => `<option value="${IL.esc(l)}">`).join('')}</datalist>
          <label class="f">Color</label><input id="color" placeholder="Glow perch, gold…">
        </div>
        <div class="card"><div class="chips" id="kept"><button class="chip" data-v="0">Released</button><button class="chip" data-v="1">Kept</button></div>
          <div id="limitWarn" class="sm warn" style="margin-top:8px"></div></div>
        <button class="btn pri full" id="save" style="margin-bottom:20px">Save catch</button>
      </div>`;

      const sync = () => {
        IL.$$('#sp .chip').forEach((b) => b.classList.toggle('on', b.dataset.v === f.species));
        IL.$$('#method .chip').forEach((b) => b.classList.toggle('on', b.dataset.v === f.method));
        IL.$$('#kept .chip').forEach((b) => b.classList.toggle('on', (b.dataset.v === '1') === f.kept));
        IL.$$('.stepper').forEach((s) => (IL.$('.val', s).textContent = f[s.dataset.k]));
        const base = Math.round(f.lengthIn);
        IL.$('#quickLen').innerHTML = [-3, -1, 1, 3].map((d) => `<button class="chip" data-v="${base + d}">${base + d}"</button>`).join('');
      };
      const chipGroup = (id, key, cast = (v) => v) => IL.$('#' + id).addEventListener('click', (e) => { const b = e.target.closest('.chip'); if (b) { f[key] = cast(b.dataset.v); sync(); checkLimit(); } });
      chipGroup('sp', 'species'); chipGroup('method', 'method'); chipGroup('kept', 'kept', (v) => v === '1'); chipGroup('quickLen', 'lengthIn', Number);
      IL.$$('.stepper').forEach((s) => {
        const [minus, , plus] = s.children, st = +s.dataset.step;
        minus.onclick = () => { f[s.dataset.k] = Math.max(0, +(f[s.dataset.k] - st).toFixed(2)); sync(); checkLimit(); };
        plus.onclick = () => { f[s.dataset.k] = +(f[s.dataset.k] + st).toFixed(2); sync(); checkLimit(); };
      });
      const checkLimit = async () => {
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const keptToday = recent.filter((c) => c.kept && c.species === f.species && c.at >= today);
        IL.$('#limitWarn').textContent = f.kept ? (await IL.checkLimit(f.species, keptToday, f.lengthIn, lake?.id)) || '' : '';
      };
      sync(); checkLimit();

      IL.$('#save').onclick = async () => {
        // snapshot conditions now so insights work forever
        let conditions = null;
        if (lake) { const wx = IL.weather.now(await IL.weather.get(lake.lat, lake.lon)); if (wx) conditions = { tempF: wx.tempF, windMph: wx.windMph, pressureHpa: wx.pressureHpa, pressureTrend: wx.pressureTrend, cloud: wx.cloud }; }
        const mp = IL.astro.moonPhase(new Date());
        conditions = { ...(conditions || {}), moonPhase: mp.name, moonFrac: +mp.frac.toFixed(3), moonUp: lake ? IL.astro.moonUpAt(new Date(), lake.lat, lake.lon) : null };
        // GPS (only on save — battery)
        const pos = IL.state.lastFix && Date.now() - IL.state.lastFix.at < 60000 && !IL.state.lastFix.sim ? { latitude: IL.state.lastFix.lat, longitude: IL.state.lastFix.lon } : await new Promise((res) => { if (!navigator.geolocation || window.IL_BUNDLED) return res(null); navigator.geolocation.getCurrentPosition((p) => res(p.coords), () => res(null), { timeout: 4000, maximumAge: 60000 }); });
        await IL.db.put('catches', { ...f, lure: IL.$('#lure').value, color: IL.$('#color').value, sessionId: sid || null, lakeId: lake?.id, spotId: spot?.id, at: Date.now(),
          lat: pos?.latitude ?? spot?.lat, lon: pos?.longitude ?? spot?.lon, conditions });
        IL.toast(`${IL.sp(f.species).name} ${f.lengthIn}" logged`);
        IL.go('ontheice');
      };
    },
  };
})(window.IL);
