/* PLAN — pick a lake + species, see a 16-day bite/comfort/ice outlook, drill into a day, save the trip */
(function (IL) {
  const scoreCls = (s) => (s >= 70 ? 'good' : s >= 55 ? 'ice' : s >= 40 ? 'warn' : 'bad');
  const dayPct = (d) => ((d.getHours() * 60 + d.getMinutes()) / 1440) * 100;

  // "How the bite score works" — mirrors IL.predict.day() and IL.astro.dayScore(); update both together.
  const science = () => `<details class="card sci" data-f="biteScience"><summary><h3 style="margin:0">🔬 How the bite score works <span class="act">tap to open</span></h3></summary>
    <p class="sm">Every day starts at <b>50</b>. Each factor below adds or subtracts points, and the total is capped between <b>5 and 95</b>.
      <b class="good">70+ Great</b> · <b class="ice">55–69 Good</b> · <b class="warn">40–54 Fair</b> · <b class="bad">under 40 Tough</b>.
      Nothing is learned or guessed by AI: it’s a handful of rules applied to the forecast, so you can always see exactly why a day scored what it did.</p>

    <h4>1 · Barometric pressure <span class="pts">−16 to +15</span></h4>
    <p class="sm">The app looks at how much pressure changes in the 3 hours before sunrise and before sunset (the two prime feeding windows), averages them, and also checks the 24-hour change at sunset.</p>
    <table class="sci-t"><tr><td>Rose more than 6 hPa in 24 h (cold front just passed)</td><td class="bad">−16</td></tr>
      <tr><td>Falling slowly, 0.6–3 hPa per 3 h (weather coming)</td><td class="good">+15</td></tr>
      <tr><td>Falling fast, 3+ hPa per 3 h</td><td class="good">+6</td></tr>
      <tr><td>Rising more than 1.5 hPa per 3 h</td><td class="bad">−8</td></tr>
      <tr><td>Steady</td><td class="good">+6</td></tr></table>
    <p class="sm faint">Why: fish feel pressure through their swim bladder, but the bigger effect is probably what pressure signals. A falling barometer means clouds, wind and a front on the way. A sharp rise means the front has passed, bringing cold, bright, high-pressure “bluebird” days that anglers widely report as slow. Studies on this are mixed, but it’s the most consistent pattern in angler logs, so it gets the most weight.</p>

    <h4>2 · Light <span class="pts">−6 to +8</span></h4>
    <p class="sm">Average cloud cover from sunrise to sunset. For <b>walleye, sauger and eelpout</b>: more than 65% cloud → <b class="good">+8</b>. Any species: under 20% cloud <i>and</i> rising pressure → <b class="bad">−6</b>.</p>
    <p class="sm faint">Why: walleye have a reflective layer behind the retina (the tapetum lucidum, the reason their eyes glow) that makes them strong low-light hunters. Overcast stretches the dawn/dusk bite. Bright sun pushes them deep and tight.</p>

    <h4>3 · Temperature swing <span class="pts">−6</span></h4>
    <p class="sm">Today’s high is more than 15 °F off yesterday’s → <b class="bad">−6</b>. A big swing is another sign a front is moving through.</p>

    <h4>4 · Snow <span class="pts">−4 to +4</span></h4>
    <p class="sm">Light snow, 0.2–3″ → <b class="good">+4</b> (dim light, often a good bite). Heavy snow, 3″ or more → <b class="bad">−4</b> (rough travel, slushy ice roads).</p>

    <h4>5 · Moon <span class="pts">about −7 to +8</span></h4>
    <p class="sm">The moon gets its own 0–100 rating. Up to <b>60</b> comes from how close it is to new or full moon (0 at the quarters). <b>+25</b> if a <i>major</i> period (moon straight overhead or underfoot, a 2-hour window) lands within 75 min of sunrise or sunset. <b>+15</b> for a <i>minor</i> period (moonrise or moonset, a 1-hour window). Then <b>(rating − 50) ÷ 6</b> is added to the bite score.</p>
    <p class="sm faint">Why so small: solunar theory is popular, but the evidence for it is weak, so it can only nudge a day, never make it. Sun and moon positions are worked out on your phone (no signal needed).</p>

    <h4>Not part of the score</h4>
    <p class="sm"><b>Best times</b> = dawn (45 min before sunrise to 90 min after) and dusk (90 min before sunset to 45 min after), plus any major moon period in daylight. ★ marks a moon period that overlaps dawn or dusk.<br>
      <b>Comfort</b> uses the coldest feels-like temperature and the strongest gust: Brutal (below −25 °F or gusts over 40 mph), Rough (below −10 °F or over 30 mph), Cold (below 5 °F), otherwise Nice.<br>
      <b>Ice outlook</b> uses Stefan’s ice-growth law: thickness = √(start² + 0.25 × FDD) inches. FDD (freezing degree-days) adds up 32 °F minus each day’s average temperature. 0.25 is the rate for snow-covered ice; bare ice grows faster. “Start” is your last reading (clear ice + half the white ice), and days above 34 °F get flagged as thaw.</p>

    <h4>What it doesn’t know</h4>
    <p class="sm faint">Water clarity, depth and structure, fishing pressure, early- vs late-ice patterns, and how fish actually bit for you. The species you pick only changes the light rule for now. Your own catch log isn’t used yet: raw catch counts are skewed toward whatever weather you fish most, so it needs hours fished under each condition first. Forecasts (Open-Meteo) get unreliable past about 7 days.</p>
  </details>`;

  IL.views.plan = {
    async render(el) {
      const lakes = await IL.db.all('lakes');
      const st = (IL.state.plan ||= {});
      st.lakeId ||= lakes.find((l) => l.primary)?.id || lakes[0]?.id;
      st.species ||= 'walleye';
      const lake = lakes.find((l) => l.id === st.lakeId);
      el.innerHTML = IL.header('Plan a trip', 'Loading forecast…') + '<div class="wrap"><div class="card"><p class="muted">Pulling the 16-day forecast…</p></div></div>';

      const fc = await IL.forecast.get(lake.lat, lake.lon);
      const hist = await IL.predict.history();
      const iceR = (await IL.db.all('ice')).filter((r) => r.lakeId === lake.id).sort((a, b) => b.at - a.at)[0];
      const iceStart = iceR ? { at: iceR.at, eff: IL.effectiveIce(iceR) } : null;
      const plans = (await IL.db.all('plans')).filter((p) => new Date(p.date + 'T23:59') >= new Date()).sort((a, b) => a.date.localeCompare(b.date));
      const todayIso = new Date().toLocaleDateString('en-CA');
      const days = fc ? fc.daily.filter((d) => d.date >= todayIso).map((d) => IL.predict.day(fc, d.date, lake, { species: st.species, hist, iceStart })).filter(Boolean) : [];
      const best = days.slice(0, 10).reduce((m, d) => (!m || d.score > m.score ? d : m), null);
      st.sel = days.find((d) => d.iso === st.sel?.iso)?.iso ? st.sel : best;
      const sel = days.find((d) => d.iso === st.sel?.iso) || best;

      const dayCard = (d) => `<button class="dcard ${d.iso === sel?.iso ? 'on' : ''}" data-iso="${d.iso}">
        <div class="sm muted">${d.date.toLocaleDateString(undefined, { weekday: 'short' })}</div><b>${d.date.getDate()}</b>
        <div class="ring ${scoreCls(d.score)}">${d.score}</div>
        <div class="sm">${Math.round(d.today?.hi ?? 0)}°/${Math.round(d.today?.lo ?? 0)}°</div>
        <div class="sm ${d.comfort.cls}">${d.comfort.label}</div>${d === best ? '<div class="sm good">★ best</div>' : ''}</button>`;

      el.innerHTML = IL.header('Plan a trip', fc ? `${fc.demo ? 'Demo forecast' : 'Open-Meteo'} · ${fc.stale ? 'cached ' : 'updated '}${IL.fmtTime(fc.fetchedAt)}` : 'No forecast — needs signal once') + `
      <div class="wrap">
        ${plans.length ? `<div class="card"><h3>Upcoming trips</h3><div class="list">${plans.map((p) => { const n = Math.ceil((new Date(p.date + 'T12:00') - Date.now()) / 864e5); return `
          <div class="it"><div class="sp" style="background:var(--bg2);color:var(--ice)">${n <= 0 ? 'Now' : n + 'd'}</div><div class="main"><b>${IL.esc(lakes.find((l) => l.id === p.lakeId)?.name || '')}</b><span>${new Date(p.date + 'T12:00').toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })} · ${IL.sp(p.species).name}${p.score ? ' · score ' + p.score : ''}</span></div><button class="btn sm" data-del="${p.id}">✕</button></div>`; }).join('')}</div></div>` : ''}

        <div class="card"><h3>Where</h3>
          <div class="chips" id="pl-lakes">${lakes.map((l) => `<button class="chip ${l.id === st.lakeId ? 'on' : ''}" data-id="${l.id}">${IL.esc(l.name)}</button>`).join('')}</div>
          <input id="pl-q" placeholder="Another lake…" style="margin-top:10px" autocomplete="off"><div class="list" id="pl-res"></div>
          <h3 style="margin-top:14px">Fishing for</h3>
          <div class="chips" id="pl-sp">${['walleye', 'perch', 'crappie', 'sunfish', 'pike', 'eelpout'].map((s) => `<button class="chip ${s === st.species ? 'on' : ''}" data-s="${s}">${IL.sp(s).name}</button>`).join('')}</div>
        </div>

        ${!fc ? `<div class="card"><p class="muted" style="margin:0">Open this screen once with signal to pull the forecast. It's cached for offline after that.</p></div>` : `
        <div class="card" style="padding:12px 0 12px 12px"><h3 style="padding-right:12px">16-day bite outlook <span class="act">tap a day</span></h3>
          <div class="days" id="days">${days.map(dayCard).join('')}</div>
          <p class="sm faint" style="margin:8px 12px 0 0">Forecasts get shaky past ~7 days — re-check the night before.</p></div>

        ${sel ? `
        <div class="card hero">
          <div class="row between"><div><div class="sm muted">${sel.date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
            <div style="font-size:22px;font-weight:800">${sel.label} bite</div><div class="sm muted">${IL.sp(st.species).name} · ${IL.esc(lake.name)}</div></div>
            <div class="ring big ${scoreCls(sel.score)}">${sel.score}</div></div>
          <div class="hr"></div>
          <div class="grid4 sm" style="text-align:center">
            <div><b style="font-size:17px">${Math.round(sel.today.hi)}°/${Math.round(sel.today.lo)}°</b><div class="muted">high/low</div></div>
            <div><b style="font-size:17px" class="${sel.feels < -10 ? 'bad' : ''}">${Math.round(sel.feels)}°</b><div class="muted">feels like</div></div>
            <div><b style="font-size:17px">${Math.round(sel.wind)}<small>/${Math.round(sel.gust)}</small></b><div class="muted">wind/gust</div></div>
            <div><b style="font-size:17px">${sel.moon.icon}</b><div class="muted">${sel.moon.illum}% moon</div></div>
          </div>
        </div>

        <div class="card"><h3>Why this score</h3><div class="list">${sel.reasons.map((r) => `
          <div class="it"><span class="${r.pts > 0 ? 'good' : 'bad'}" style="font-weight:800;width:36px;text-align:right">${r.pts > 0 ? '+' : ''}${r.pts}</span><div class="main sm">${IL.esc(r.txt)}</div></div>`).join('')}</div>
          <div class="mathline">50 ${sel.reasons.map((r) => (r.pts < 0 ? '− ' : '+ ') + Math.abs(r.pts)).join(' ')} = <b>${50 + IL.sum(sel.reasons, (r) => r.pts)}</b>${50 + IL.sum(sel.reasons, (r) => r.pts) !== sel.score ? ` → capped to <b>${sel.score}</b>` : ''}</div>
          <p class="sm faint" style="margin:8px 0 0">Rule-based: pressure, light, temp swings, snow and (lightly) the moon. See how each one works below.</p></div>
        ${science()}

        <div class="card"><h3>Best times</h3>
          <div class="timeline" style="--sr:${dayPct(sel.sun.rise)}%;--ss:${dayPct(sel.sun.set)}%">
            ${sel.wins.map((w) => `<div class="win ${w.star ? 'major' : 'minor'}" style="left:${dayPct(w.start)}%;width:${(w.end - w.start) / 864e3}%"></div>`).join('')}</div>
          <div class="ticks"><span>12a</span><span>6a</span><span>12p</span><span>6p</span><span>12a</span></div>
          <div class="list">${sel.wins.map((w) => `<div class="it"><div class="main"><b>${IL.fmtTime(w.start)} – ${IL.fmtTime(w.end)}</b><span>${w.name}${w.star ? ' · <span class="good">★ ' + w.star + '</span>' : ''}</span></div></div>`).join('')}</div></div>

        <div class="card"><h3>Pressure & temp</h3>
          ${IL.lineChart({ series: [{ values: sel.dayH.map((h) => h.p), color: '#7cc8f0', fill: true }], labels: sel.dayH.map((h, i) => (i % 3 === 0 ? IL.fmtTime(h.t) : '')), h: 110, unit: '' })}
          ${IL.lineChart({ series: [{ values: sel.dayH.map((h) => h.tempF), color: '#ff9f5a' }, { values: sel.dayH.map((h) => h.feelsF), color: '#ff5468', dash: true }], labels: sel.dayH.map((h, i) => (i % 3 === 0 ? IL.fmtTime(h.t) : '')), h: 110, unit: '°' })}
          <div class="legend"><span><i style="background:#7cc8f0"></i>Pressure hPa</span><span><i style="background:#ff9f5a"></i>Temp</span><span><i style="background:#ff5468"></i>Feels like</span></div></div>

        <div class="card"><h3>Ice outlook <span class="act">estimate only</span></h3>
          ${sel.ice ? `<div class="row between"><div><div style="font-size:30px;font-weight:800">${sel.ice.inches.toFixed(1)}"</div><div class="sm muted">from ${sel.ice.from.eff.toFixed(1)}" on ${IL.fmtDate(sel.ice.from.at)} + forecast cold</div></div>
            <span class="badge ${IL.iceRating(sel.ice.inches).cls}">${IL.iceRating(sel.ice.inches).step.icon} ${IL.iceRating(sel.ice.inches).step.label}</span></div>
            ${sel.ice.thaw ? `<p class="sm warn" style="margin:8px 0 0">⚠ ${sel.ice.thaw} day(s) above freezing before then — ice can weaken. Expect less.</p>` : ''}
            <p class="sm faint" style="margin:8px 0 0">Freezing-degree-day growth model. Snow cover, pressure ridges and current change everything — always drill and check.</p>`
          : `<p class="sm muted" style="margin:0">Log an ice reading for this lake (Ice screen) and IceLog will project thickness forward using the forecast.</p>`}</div>

        <button class="btn pri full" id="save">Save trip for ${sel.date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</button>
        <a class="btn full" data-f="gearLink" href="#more" style="display:block;text-align:center;text-decoration:none;margin:10px 0 20px">Open gear checklist</a>` : ''}`}
      </div>`;

      IL.$('#pl-lakes').onclick = (e) => { const b = e.target.closest('.chip'); if (b) { st.lakeId = b.dataset.id; st.sel = null; IL.render(); } };
      IL.$('#pl-sp').onclick = (e) => { const b = e.target.closest('.chip'); if (b) { st.species = b.dataset.s; IL.render(); } };
      IL.$('#pl-q').oninput = (e) => { IL.$('#pl-res').innerHTML = IL.lakes.search(e.target.value).slice(0, 8).map((l) => `<div class="it" data-dow="${l.dow}" style="cursor:pointer"><div class="main"><b>${IL.esc(l.name)}</b><span>${IL.esc(l.county || '')}</span></div><div class="r">+</div></div>`).join(''); };
      IL.$('#pl-res').onclick = async (e) => {
        const it = e.target.closest('[data-dow]'); if (!it) return;
        const l = IL.lakes.index.find((x) => x.dow === it.dataset.dow); if (!l?.lat) return IL.toast('No coordinates for that lake');
        await IL.db.put('lakes', { id: l.dow, dow: l.dow, name: l.name, county: l.county, lat: l.lat, lon: l.lon }); st.lakeId = l.dow; st.sel = null; IL.render();
      };
      IL.$('#days')?.addEventListener('click', (e) => { const b = e.target.closest('.dcard'); if (b) { st.sel = { iso: b.dataset.iso }; IL.render(); } });
      IL.$('#save') && (IL.$('#save').onclick = async () => { await IL.db.put('plans', { lakeId: lake.id, date: sel.iso, species: st.species, score: sel.score, createdAt: Date.now() }); IL.toast('Trip saved'); IL.render(); });
      el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => { await IL.db.del('plans', b.dataset.del); IL.render(); }));
      const sc = IL.$('#days .on'), box = IL.$('#days'); if (sc && box) box.scrollLeft = sc.offsetLeft - box.clientWidth / 2 + sc.clientWidth / 2;
    },
  };
})(window.IL);
