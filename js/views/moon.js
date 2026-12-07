/* MOON — phase, moonrise/set, solunar windows, 14-day outlook, and whether the moon actually matters in YOUR log */
(function (IL) {
  const STEP = 10 * 60e3;

  // Compare your catch RATE (fish per hour actually fished) across moon conditions — rate, not raw counts,
  // so fishing more on full-moon weekends doesn't fake an effect.
  IL.moonStats = (sessions, catches, lakes) => {
    const acc = { phase: {}, solunar: { in: [0, 0], out: [0, 0] }, moonUp: { up: [0, 0], down: [0, 0] } };
    const solCache = {};
    for (const s of sessions) {
      const lake = lakes.find((l) => l.id === s.lakeId); if (!lake) continue;
      const end = s.endAt || Date.now(), sc = catches.filter((c) => c.sessionId === s.id);
      for (let t = s.startAt; t < end; t += STEP) {
        const d = new Date(t), key = lake.id + d.toDateString();
        const sol = (solCache[key] ||= IL.astro.solunar(d, lake.lat, lake.lon));
        const n = sc.filter((c) => c.at >= t && c.at < t + STEP).length, hrs = Math.min(STEP, end - t) / 3600e3;
        const b = IL.astro.moonPhase(d).bucket; (acc.phase[b] ||= [0, 0]); acc.phase[b][0] += n; acc.phase[b][1] += hrs;
        const inWin = sol.some((w) => d >= w.start && d < w.end); acc.solunar[inWin ? 'in' : 'out'][0] += n; acc.solunar[inWin ? 'in' : 'out'][1] += hrs;
        const up = IL.astro.moonUpAt(d, lake.lat, lake.lon); acc.moonUp[up ? 'up' : 'down'][0] += n; acc.moonUp[up ? 'up' : 'down'][1] += hrs;
      }
    }
    const rate = ([n, h]) => (h ? n / h : 0);
    return { ...acc, rate, totalHrs: Object.values(acc.phase).reduce((s, [, h]) => s + h, 0) };
  };

  IL.views.moon = {
    async render(el) {
      const sid = await IL.db.setting('activeSession');
      const session = sid && (await IL.db.get('sessions', sid));
      const lakes = await IL.db.all('lakes');
      const lake = (session && lakes.find((l) => l.id === session.lakeId)) || lakes.find((l) => l.primary) || lakes[0];
      const now = new Date();
      const m = IL.astro.moonPhase(now), mt = IL.astro.moonTimes(now, lake.lat, lake.lon), tr = IL.astro.transits(now, lake.lat, lake.lon);
      const today = IL.astro.dayScore(now, lake.lat, lake.lon);
      const days = Array.from({ length: 14 }, (_, i) => { const d = new Date(now); d.setDate(d.getDate() + i); d.setHours(12); return { d, m: IL.astro.moonPhase(d), s: IL.astro.dayScore(d, lake.lat, lake.lon) }; });
      const st = IL.moonStats(await IL.db.all('sessions'), await IL.db.all('catches'), lakes);
      const phaseRows = ['New', 'Waxing', 'Full', 'Waning'].map((b) => ({ label: b, value: +st.rate(st.phase[b] || [0, 0]).toFixed(2), hrs: (st.phase[b] || [0, 0])[1] }));
      const solIn = st.rate(st.solunar.in), solOut = st.rate(st.solunar.out);
      const enough = st.totalHrs >= 40;
      const scoreCls = (s) => (s >= 75 ? 'good' : s >= 50 ? 'ice' : s >= 30 ? 'warn' : 'faint');
      const dayPct = (d) => ((d.getHours() * 60 + d.getMinutes()) / 1440) * 100;

      el.innerHTML = IL.header('Moon & Bite', `${IL.esc(lake.name)} · computed on-device, works offline`) + `
      <div class="wrap">
        <div class="card hero">
          <div class="row between">
            <div class="row"><div style="font-size:52px;line-height:1">${m.icon}</div>
              <div><div style="font-size:22px;font-weight:800">${m.name}</div><div class="muted sm">${m.illum}% lit · day ${m.age.toFixed(1)} of 29.5</div></div></div>
            <div style="text-align:right"><div class="sm muted">Moon day</div><div class="${scoreCls(today.score)}" style="font-size:34px;font-weight:800">${today.score}</div><div class="sm ${scoreCls(today.score)}">${today.label}</div></div>
          </div>
          <div class="hr"></div>
          <div class="grid4 sm" style="text-align:center">
            <div><b style="font-size:16px">${mt.rise ? IL.fmtTime(mt.rise) : '—'}</b><div class="muted">Moonrise</div></div>
            <div><b style="font-size:16px">${tr.find((t) => t.type === 'overhead') ? IL.fmtTime(tr.find((t) => t.type === 'overhead').at) : '—'}</b><div class="muted">Overhead</div></div>
            <div><b style="font-size:16px">${mt.set ? IL.fmtTime(mt.set) : '—'}</b><div class="muted">Moonset</div></div>
            <div><b style="font-size:16px">${tr.find((t) => t.type === 'underfoot') ? IL.fmtTime(tr.find((t) => t.type === 'underfoot').at) : '—'}</b><div class="muted">Underfoot</div></div>
          </div>
        </div>

        <div class="card"><h3>Today's windows</h3>
          <div class="timeline" style="--sr:${dayPct(today.sun.rise)}%;--ss:${dayPct(today.sun.set)}%">
            ${today.sol.map((w) => `<div class="win ${w.type}" style="left:${dayPct(w.start)}%;width:${(w.end - w.start) / 864e3}%"></div>`).join('')}
            <div class="now" style="left:${dayPct(now)}%"></div></div>
          <div class="ticks"><span>12a</span><span>6a</span><span>12p</span><span>6p</span><span>12a</span></div>
          <div class="list" style="margin-top:6px">${today.sol.map((w) => `<div class="it"><span class="badge ${w.type === 'major' ? 'good' : 'warn'}">${w.type}</span><div class="main"><b>${IL.fmtTime(w.start)} – ${IL.fmtTime(w.end)}</b><span>${w.why}${Math.abs(w.center - today.sun.rise) < 75 * 60e3 || Math.abs(w.center - today.sun.set) < 75 * 60e3 ? ' · lines up with low light ★' : ''}</span></div></div>`).join('')}</div>
        </div>

        <div class="card"><h3>Next 14 days</h3><div class="list">${days.map(({ d, m, s }) => `
          <div class="it"><span style="font-size:22px">${m.icon}</span>
            <div class="main"><b>${d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</b><span>${m.name} · ${s.sol.filter((w) => w.type === 'major').map((w) => IL.fmtTime(w.center)).join(', ')}</span></div>
            <div style="width:90px"><div class="track" style="height:8px;background:var(--bg2);border-radius:4px;overflow:hidden"><div style="height:100%;width:${s.score}%;background:currentColor" class="${scoreCls(s.score)}"></div></div><div class="sm ${scoreCls(s.score)}" style="text-align:right;margin-top:3px">${s.score} ${s.label}</div></div>
          </div>`).join('')}</div></div>

        <div class="card"><h3>Does it matter for you? <span class="act">fish per hour fished</span></h3>
          ${IL.bars(phaseRows.map((r) => ({ label: r.label, value: r.value, color: '#b9a4ff' })))}
          <div class="hr"></div>
          <div class="grid2">
            <div class="stat"><div class="v">${solIn.toFixed(2)}</div><div class="k">fish/hr inside solunar windows</div></div>
            <div class="stat"><div class="v">${solOut.toFixed(2)}</div><div class="k">fish/hr outside</div></div>
          </div>
          <p class="sm ${enough ? 'muted' : 'warn'}" style="margin:10px 0 0">${enough ? `Based on ${Math.round(st.totalHrs)} h on the ice.` : `Only ${Math.round(st.totalHrs)} h logged — need ~40+ h across a couple of full moon cycles before this means anything.`} Compares catch <i>rate</i>, so fishing more on certain days doesn't skew it.</p>
        </div>

        <div class="card"><h3>What the research says</h3>
          <div class="sm muted" style="line-height:1.55">
            <p style="margin:0 0 8px"><b class="ink">Solunar theory:</b> fish feed harder when the moon is overhead/underfoot (majors) and at moonrise/set (minors), best around new & full moon.</p>
            <p style="margin:0 0 8px"><b class="ink">Evidence is mixed.</b> A large muskie study found a real but small bump (~5%) around new and full moon. Other studies found no link between moon phase and success at all.</p>
            <p style="margin:0"><b class="ink">Practical take:</b> low light, weather fronts and being on fish matter far more. Treat the moon as a tie-breaker — and let your own log above decide.</p>
          </div></div>
      </div>`;
    },
  };
})(window.IL);
