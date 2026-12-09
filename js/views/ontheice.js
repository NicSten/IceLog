/* DASHBOARD 1 — On the Ice: live session */
(function (IL) {

  IL.views.ontheice = {
    async render(el) {
      const sid = await IL.db.setting('activeSession');
      const session = sid && (await IL.db.get('sessions', sid));
      if (!session) return IL.views.ontheice.startScreen(el);

      const lake = await IL.db.get('lakes', session.lakeId);
      const spot = session.spotId && (await IL.db.get('spots', session.spotId));
      const catches = (await IL.db.all('catches')).filter((c) => c.sessionId === sid).sort((a, b) => b.at - a.at);
      const tipups = (await IL.db.all('tipups')).filter((t) => t.sessionId === sid).sort((a, b) => a.label.localeCompare(b.label));
      const STALE_MIN = (await IL.db.setting('tipupMin')) || IL.alerts.TIPUP_MIN, VEH_MIN = (await IL.db.setting('vehicleMin')) || IL.alerts.VEHICLE_MIN;
      const iceR = (await IL.db.all('ice')).filter((r) => r.lakeId === session.lakeId).sort((a, b) => b.at - a.at)[0];
      const wx = IL.weather.now(await IL.weather.get(lake.lat, lake.lon));
      const now = new Date();
      const sun = IL.astro.sun(now, lake.lat, lake.lon);
      const moon = IL.astro.moonPhase(now);
      const score = IL.astro.dayScore(now, lake.lat, lake.lon), sol = score.sol;
      const nextWin = sol.find((w) => w.end > now);

      const eff = iceR ? IL.effectiveIce(iceR) : 0;
      const rating = IL.iceRating(eff);
      const hrs = (Date.now() - session.startAt) / 3600e3;
      const kept = catches.filter((c) => c.kept).length;
      const biggest = catches.reduce((m, c) => (!m || c.lengthIn > m.lengthIn ? c : m), null);

      const dayPct = (d) => ((d.getHours() * 60 + d.getMinutes()) / 1440) * 100;

      el.innerHTML = IL.header(lake.name, `${spot ? spot.name + ' · ' + spot.depthFt + ' ft · ' : ''}${session.shelter} · ${session.party.join(', ')}`,
        `<div class="row"><a class="pill" href="#lake" style="text-decoration:none">DNR info</a><span class="pill"><span class="dot live"></span>Live</span></div>`) + `
      <div class="wrap">
        <div class="card hero">
          <div class="row between">
            <div><div class="sm muted">Time on ice</div><div class="big" id="clock">${IL.fmtDur(Date.now() - session.startAt)}</div></div>
            <div style="text-align:right" onclick="IL.go('ice')">
              <span class="badge ${iceR ? rating.cls : 'warn'}">${iceR ? eff.toFixed(1) + '" eff. ice' : 'No ice reading'}</span>
              <div class="sm muted" style="margin-top:6px">${iceR ? rating.step.icon + ' ' + rating.step.label : 'Tap to log thickness'} ›</div>
            </div>
          </div>
          <div class="hr"></div>
          <div class="grid4">
            <div class="stat"><div class="v">${catches.length}</div><div class="k">Fish</div></div>
            <div class="stat"><div class="v">${kept}</div><div class="k">Kept</div></div>
            <div class="stat"><div class="v">${(catches.length / Math.max(hrs, 0.25)).toFixed(1)}</div><div class="k">Fish/hr</div></div>
            <div class="stat"><div class="v">${biggest ? biggest.lengthIn : '–'}<small>in</small></div><div class="k">Biggest</div></div>
          </div>
        </div>

        <div class="card">
          <h3>Conditions <span class="act">${wx ? (wx.demo ? 'demo data' : 'updated ' + IL.fmtTime(Date.now())) : 'offline'}</span></h3>
          ${wx ? `
          <div class="cond">
            <div><div class="v">${Math.round(wx.tempF)}°</div><div class="k">Air</div></div>
            <div><div class="v">${Math.round(wx.windMph)}</div><div class="k">${IL.weather.compass(wx.windDir)} mph</div></div>
            <div><div class="v ${wx.pressureTrend === 'falling' ? 'good' : wx.pressureTrend === 'rising' ? 'warn' : ''}">${IL.weather.arrow(wx.pressureTrend)}</div><div class="k">${Math.round(wx.pressureHpa)} hPa</div></div>
            <div><div class="v">${moon.illum}%</div><div class="k">${moon.name.split(' ')[0]} moon</div></div>
          </div>
          <div class="row between" style="margin-top:10px">
            <span class="sm muted">Pressure, last 12 h — <b class="${wx.pressureTrend === 'falling' ? 'good' : 'warn'}">${wx.pressureTrend}</b></span>
            ${IL.spark(wx.history, wx.pressureTrend === 'falling' ? '#4fd18b' : '#f2c14e')}
          </div>` : '<p class="muted sm">No signal and no cached forecast. Conditions will fill in when you get a bar.</p>'}
        </div>

        <a class="card" href="#moon" style="display:block;text-decoration:none;color:inherit">
          <h3>${moon.icon} Moon & bite windows <span class="act">${nextWin ? (nextWin.start <= now ? `<span class="good">${nextWin.type.toUpperCase()} NOW</span>` : `next ${nextWin.type} ${IL.fmtTime(nextWin.start)}`) : ''} ›</span></h3>
          <div class="timeline" style="--sr:${dayPct(sun.rise)}%;--ss:${dayPct(sun.set)}%">
            ${sol.map((w) => `<div class="win ${w.type}" style="left:${dayPct(w.start)}%;width:${(w.end - w.start) / 864e3}%"></div>`).join('')}
            <div class="now" style="left:${dayPct(now)}%"></div>
          </div>
          <div class="ticks"><span>12a</span><span>6a</span><span>12p</span><span>6p</span><span>12a</span></div>
          <div class="legend"><span><i style="background:#4fd18b"></i>Major</span><span><i style="background:#f2c14e"></i>Minor</span><span>☀ ${IL.fmtTime(sun.rise)}–${IL.fmtTime(sun.set)}</span><span>Moon day <b class="${score.score >= 50 ? 'good' : 'warn'}">${score.score} ${score.label}</b></span></div>
        </a>

        <div class="card" id="alertsCard"></div>

        <div class="card">
          <h3>Tip-ups <span class="act">check every ${STALE_MIN} min</span></h3>
          <div class="tips" id="tips"></div>
          <button class="btn full" id="addTip" style="margin-top:10px">+ Add tip-up / deadstick</button>
        </div>

        <div class="card">
          <h3>This session <a class="act" href="#log">+ Log fish</a></h3>
          <div class="list">${catches.map((c) => `
            <div class="it">${IL.spIcon(c.species)}
              <div class="main"><b>${IL.sp(c.species).name} · ${c.lengthIn}"</b><span>${IL.esc(c.lure)}${c.color && c.color !== '—' ? ' · ' + IL.esc(c.color) : ''} · ${c.depthFt} ft</span></div>
              <div class="r"><b>${IL.fmtTime(c.at)}</b>${c.kept ? '<span class="ice">kept</span>' : 'released'}</div>
            </div>`).join('') || '<p class="muted sm">Nothing yet. Stay on the flasher.</p>'}</div>
        </div>
        <button class="btn full" id="end" style="margin:6px 0 20px">End session</button>
      </div>`;

      const drawTips = () => {
        IL.$('#tips', el).innerHTML = tipups.map((t) => {
          const since = Date.now() - (t.state === 'flag' ? t.flagAt : t.lastCheckAt);
          const stale = t.state !== 'flag' && since > STALE_MIN * 60e3;
          return `<div class="tip ${t.state === 'flag' ? 'flag' : ''} ${stale ? 'stale' : ''}">
            <div class="row between"><span class="n">${t.state === 'flag' ? '🚩 ' : ''}${t.label}</span><span class="sm muted">${t.depthFt} ft · ${t.bait}</span></div>
            <div><div class="t">${IL.fmtMin(since)}</div><div class="sm muted">${t.state === 'flag' ? 'since FLAG' : stale ? 'since check — go look' : 'since check'}</div></div>
            ${t.state === 'flag'
              ? `<button class="btn sm pri" data-act="fish" data-id="${t.id}">Fish on → log</button>`
              : `<div class="row"><button class="btn sm" style="flex:1" data-act="check" data-id="${t.id}">Checked</button><button class="btn sm flag" data-act="flag" data-id="${t.id}">Flag!</button></div>`}
          </div>`;
        }).join('');
      };
      drawTips();

      // ---------- alerts: screen on, vehicle-move timer, tip-up interval, notifications ----------
      const drawAlerts = () => {
        const awake = IL.alerts.awake(), want = IL.alerts.want, perm = 'Notification' in window ? Notification.permission : 'unsupported';
        const vSince = session.vehicleAt ? Date.now() - session.vehicleAt : 0, vLeft = VEH_MIN * 60e3 - vSince;
        IL.$('#alertsCard', el).innerHTML = `<h3>Alerts <span class="act">${awake ? '<span class="good">🔆 screen stays on</span>' : want ? 'screen lock blocked' : 'screen can sleep'}</span></h3>
          <div class="row between"><div><b>Keep screen on</b><div class="sm muted">${IL.alerts.supported ? 'Alarms only fire while the app is awake — dim the screen, don’t lock it' : 'This browser can’t keep the screen on — alarms stop when it locks'}</div></div>
            <button class="btn sm ${want ? 'pri' : ''}" id="aWake" ${IL.alerts.supported ? '' : 'disabled'} style="min-width:64px">${want ? 'On' : 'Off'}</button></div>
          <div class="hr"></div>
          ${session.vehicleAt ? `<div class="row between"><div><b class="${vLeft < 0 ? 'bad' : vLeft < 15 * 60e3 ? 'warn' : ''}">🛻 ${vLeft < 0 ? `Move it — ${IL.fmtMin(-vLeft)} over` : `Move by ${IL.fmtTime(session.vehicleAt + VEH_MIN * 60e3)}`}</b><div class="sm muted">Parked ${IL.fmtMin(vSince)} · every ${VEH_MIN / 60} h</div></div>
              <div class="row" style="gap:6px"><button class="btn sm pri" id="aMoved">Moved it</button><button class="btn sm" id="aOff">Off ice</button></div></div>`
            : `<div class="row between"><div><b>🛻 Vehicle on the ice?</b><div class="sm muted">Reminds you to move it every ${VEH_MIN / 60} h so the ice doesn’t sag</div></div><button class="btn sm" id="aPark">Start timer</button></div>`}
          <div class="hr"></div>
          <div class="row between"><b>Tip-up check alarm</b><div class="chips" id="aTip" style="gap:4px">${[15, 20, 30, 45].map((m) => `<button class="chip ${m === STALE_MIN ? 'on' : ''}" data-m="${m}" style="min-height:34px;padding:4px 9px">${m}m</button>`).join('')}</div></div>
          ${perm === 'default' ? '<button class="btn full" id="aNotif" style="margin-top:10px">Allow notifications (alarms while you’re in another app)</button>' : perm === 'denied' ? '<p class="sm faint" style="margin:8px 0 0">Notifications are blocked in phone settings — alarms still buzz and beep in the app.</p>' : ''}`;
        IL.$('#aWake', el).onclick = async () => { await IL.alerts.keepAwake(!IL.alerts.want); drawAlerts(); };
        const park = async (at) => { session.vehicleAt = at; await IL.db.put('sessions', session); drawAlerts(); };
        if (IL.$('#aPark', el)) IL.$('#aPark', el).onclick = () => { IL.alerts.askNotify(); park(Date.now()); IL.toast(`Timer set · move by ${IL.fmtTime(Date.now() + VEH_MIN * 60e3)}`); };
        if (IL.$('#aMoved', el)) IL.$('#aMoved', el).onclick = () => { park(Date.now()); IL.toast('Timer reset'); };
        if (IL.$('#aOff', el)) IL.$('#aOff', el).onclick = () => park(null);
        IL.$('#aTip', el).onclick = async (e) => { const b = e.target.closest('[data-m]'); if (!b) return; await IL.db.setting('tipupMin', +b.dataset.m); IL.render(); };
        if (IL.$('#aNotif', el)) IL.$('#aNotif', el).onclick = async () => { await IL.alerts.askNotify(); drawAlerts(); };
      };
      drawAlerts();
      IL.onView('wakelock', drawAlerts);
      IL.every(30000, drawAlerts);

      IL.$('#tips', el).addEventListener('click', async (e) => {
        const b = e.target.closest('button'); if (!b) return;
        const t = tipups.find((x) => x.id === b.dataset.id), act = b.dataset.act;
        if (act === 'check') { t.lastCheckAt = Date.now(); t.state = 'set'; await IL.db.put('events', { sessionId: sid, tipupId: t.id, type: 'check', at: Date.now() }); }
        if (act === 'flag') { t.state = 'flag'; t.flagAt = Date.now(); await IL.db.put('events', { sessionId: sid, tipupId: t.id, type: 'flag', at: Date.now() }); navigator.vibrate?.([200, 100, 200]); }
        if (act === 'fish') { t.state = 'set'; t.lastCheckAt = Date.now(); await IL.db.put('tipups', t); IL.state.prefill = { method: 'tipup', depthFt: t.depthFt, lure: (t.bait || 'Minnow') + ' on tip-up' }; return IL.go('log'); }
        await IL.db.put('tipups', t); drawTips();
      });

      IL.$('#end', el).onclick = async () => {
        if (!IL.confirm('End this session?')) return;
        session.endAt = Date.now(); await IL.db.put('sessions', session);
        for (const t of tipups) { t.state = 'pulled'; await IL.db.put('tipups', t); }
        await IL.db.setting('activeSession', null); IL.gps.stop(); IL.gps.track = null; IL.alerts.keepAwake(false);
        IL.toast(`Session saved · ${catches.length} fish in ${IL.fmtMin(session.endAt - session.startAt)}`); IL.render();
      };
      IL.$('#addTip', el).onclick = async () => {
        const n = tipups.length + 1;
        await IL.db.put('tipups', { sessionId: sid, label: '#' + n, depthFt: spot?.depthFt || 12, bait: 'Shiner', setAt: Date.now(), lastCheckAt: Date.now(), state: 'set' });
        IL.render();
      };
      IL.every(1000, () => { const c = IL.$('#clock'); if (c) c.textContent = IL.fmtDur(Date.now() - session.startAt); });
      IL.every(30000, drawTips);
    },
  };

  // ---------- no active session: first-run welcome + start form ----------
  IL.views.ontheice.startScreen = async (el) => {
    const first = await IL.db.setting('firstRun');
    const lakes = await IL.db.all('lakes'), spots = await IL.db.all('spots');
    const recent = (await IL.db.all('sessions')).filter((s) => s.endAt).sort((a, b) => b.startAt - a.startAt).slice(0, 3);
    let lakeId = recent[0]?.lakeId || lakes.find((l) => l.primary)?.id || lakes[0]?.id, shelter = 'Flip-over';
    const draw = () => {
      const lakeSpots = spots.filter((s) => s.lakeId === lakeId);
      el.innerHTML = IL.header('Hit the ice', 'No active session') + `<div class="wrap">
        ${first ? `<div class="card hero"><h3>Welcome to IceLog</h3><p class="sm" style="margin:0 0 10px">Everything stays on this phone and works with no signal. Want to look around with sample data first?</p>
          <div class="grid2"><button class="btn" id="demo">Load demo data</button><button class="btn pri" id="fresh">Start fresh</button></div></div>` : ''}
        <div class="card"><h3>Lake</h3>
          <div class="chips" id="lakes">${lakes.map((l) => `<button class="chip ${l.id === lakeId ? 'on' : ''}" data-id="${l.id}">${IL.esc(l.name)}</button>`).join('')}</div>
          <input id="lq" placeholder="Another lake? Search by name or county" style="margin-top:10px" autocomplete="off"><div class="list" id="lres"></div></div>
        <div class="card"><h3>Spot <span class="act">optional</span></h3>
          <select id="spot"><option value="">— none / new spot —</option>${lakeSpots.map((s) => `<option value="${s.id}">${IL.esc(s.name)} · ${s.depthFt} ft</option>`).join('')}</select>
          <label class="f">Party</label><input id="party" value="Nic"></div>
        <div class="card"><h3>Shelter</h3><div class="chips" id="shel">${['Flip-over', 'Hub', 'Wheelhouse', 'Open ice'].map((x) => `<button class="chip ${x === shelter ? 'on' : ''}">${x}</button>`).join('')}</div></div>
        <button class="btn pri full" id="go">Start session</button>
        <p class="sm faint" style="text-align:center">Starts the clock, records your GPS track and pulls weather if you have signal.</p>
        ${recent.length ? `<div class="card"><h3>Recent <a class="act" href="#trips">all trips ›</a></h3><div class="list">${recent.map((r) => `<div class="it" style="cursor:pointer" onclick="location.hash='#map?replay=${r.id}'"><div class="main"><b>${IL.esc(lakes.find((l) => l.id === r.lakeId)?.name || '')}</b><span>${IL.fmtDate(r.startAt)} · ${IL.fmtMin(r.endAt - r.startAt)}</span></div></div>`).join('')}</div></div>` : ''}
      </div>`;
      IL.$('#lakes').onclick = (e) => { const b = e.target.closest('.chip'); if (b) { lakeId = b.dataset.id; draw(); } };
      IL.$('#shel').onclick = (e) => { const b = e.target.closest('.chip'); if (b) { shelter = b.textContent; draw(); } };
      IL.$('#lq').oninput = (e) => { IL.$('#lres').innerHTML = IL.lakes.search(e.target.value).slice(0, 8).map((l) => `<div class="it" data-dow="${l.dow}" style="cursor:pointer"><div class="main"><b>${IL.esc(l.name)}</b><span>${IL.esc(l.county || '')} · ${l.dow}</span></div><div class="r">+</div></div>`).join(''); };
      IL.$('#lres').onclick = async (e) => {
        const it = e.target.closest('[data-dow]'); if (!it) return;
        const l = IL.lakes.index.find((x) => x.dow === it.dataset.dow);
        if (!l.lat) return IL.toast('No coordinates for that lake in the index');
        const rec = { id: l.dow, dow: l.dow, name: l.name, county: l.county, lat: l.lat, lon: l.lon };
        await IL.db.put('lakes', rec); lakes.push(rec); lakeId = rec.id; draw();
      };
      if (first) {
        IL.$('#demo').onclick = async () => { await IL.db.clearAll(); await IL.demo.seed(); await IL.db.setting('firstRun', false); IL.render(); };
        IL.$('#fresh').onclick = async () => { await IL.db.setting('firstRun', false); draw(); };
      }
      IL.$('#go').onclick = async () => {
        const s = await IL.db.put('sessions', { lakeId, spotId: IL.$('#spot').value || null, startAt: Date.now(), endAt: null, party: IL.$('#party').value.split(',').map((x) => x.trim()).filter(Boolean), shelter, holes: 0 });
        await IL.db.setting('activeSession', s.id); await IL.db.setting('firstRun', false);
        IL.gps.record(s.id);
        IL.alerts.keepAwake(true); IL.alerts.askNotify();     // alarms need the app awake; tap Off on the On Ice screen to save battery
        IL.render();
      };
    };
    draw();
  };
})(window.IL);
