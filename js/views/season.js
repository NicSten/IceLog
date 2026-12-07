/* DASHBOARD 3 — Season insights */
(function (IL) {
  IL.views.season = {
    async render(el) {
      const catches = await IL.db.all('catches');
      const sessions = (await IL.db.all('sessions')).sort((a, b) => a.startAt - b.startAt);
      const lakes = await IL.db.all('lakes');
      const hours = IL.sum(sessions, (s) => ((s.endAt || Date.now()) - s.startAt) / 3600e3);
      const species = IL.groupBy(catches, (c) => c.species);
      const kept = catches.filter((c) => c.kept).length;

      // species mix
      const spRows = Object.entries(species).map(([id, a]) => ({ label: IL.sp(id).name, value: a.length, color: IL.sp(id).color })).sort((a, b) => b.value - a.value);

      // per-trip catches
      const perTrip = sessions.map((s) => catches.filter((c) => c.sessionId === s.id).length);
      const tripChart = IL.lineChart({ series: [{ values: perTrip, color: '#7cc8f0', fill: true, dots: true }], labels: sessions.map((s, i) => (i % 4 === 0 ? IL.fmtDate(s.startAt) : '')), min: 0, h: 120 });

      // heatmap: species × 2-hour bucket
      const top = spRows.slice(0, 5).map((r) => Object.keys(species).find((k) => IL.sp(k).name === r.label));
      const grid = top.map((sp) => { const row = Array(12).fill(0); species[sp].forEach((c) => row[Math.floor(new Date(c.at).getHours() / 2)]++); return row; });
      const hmax = Math.max(1, ...grid.flat());
      const heat = `<div class="heat"><span></span>${Array.from({ length: 12 }, (_, i) => `<span style="text-align:center">${i % 3 === 0 ? ['12a', '6a', '12p', '6p'][i / 3] : ''}</span>`).join('')}
        ${grid.map((row, r) => `<span class="lab">${IL.sp(top[r]).short}</span>${row.map((v) => `<div class="c" title="${v}" style="background:${v ? IL.sp(top[r]).color : 'var(--bg2)'};opacity:${v ? 0.25 + 0.75 * (v / hmax) : 1}"></div>`).join('')}`).join('')}</div>`;

      // pressure trend
      const byTrend = IL.groupBy(catches, (c) => c.conditions?.pressureTrend || 'unknown');
      const trendRows = ['falling', 'steady', 'rising'].map((t) => ({ label: `${IL.weather.arrow(t)} ${t}`, value: catches.length ? Math.round(((byTrend[t]?.length || 0) / catches.length) * 100) : 0, color: t === 'falling' ? '#4fd18b' : t === 'rising' ? '#f2c14e' : '#7cc8f0' }));

      // best lures for top species
      const lureFor = (sp) => Object.entries(IL.groupBy(species[sp] || [], (c) => c.lure + (c.color && c.color !== '—' ? ' · ' + c.color : ''))).map(([k, a]) => [k, a.length]).sort((a, b) => b[1] - a[1]).slice(0, 2);

      // lakes
      const lakeRows = lakes.map((l) => {
        const ss = sessions.filter((s) => s.lakeId === l.id), h = IL.sum(ss, (s) => ((s.endAt || Date.now()) - s.startAt) / 3600e3);
        const n = catches.filter((c) => c.lakeId === l.id).length;
        return { l, trips: ss.length, n, rate: h ? n / h : 0 };
      }).filter((r) => r.trips).sort((a, b) => b.rate - a.rate);

      // moon (rate-based)
      const ms = IL.moonStats(sessions, catches, lakes);
      const moonRows = ['New', 'Waxing', 'Full', 'Waning'].map((b) => ({ label: b, value: +ms.rate(ms.phase[b] || [0, 0]).toFixed(2), color: '#b9a4ff' }));

      // PBs
      const pbs = Object.entries(species).map(([sp, a]) => a.reduce((m, c) => (c.lengthIn > m.lengthIn ? c : m))).sort((a, b) => b.lengthIn - a.lengthIn);

      const empty = !catches.length ? `<div class="card hero"><h3>No fish logged yet</h3><p class="sm" style="margin:0">Stats fill in as you log catches — species mix, bite times, barometer, moon, best lures and PBs.</p></div>` : '';
      el.innerHTML = IL.header('Season', `${IL.fmtDate(sessions[0]?.startAt)} – today · ${lakes.length} lakes`, `<span class="pill">2026–27</span>`) + `
      <div class="wrap">${empty}
        <div class="grid2">
          <div class="card stat" style="margin:0"><div class="v">${catches.length}</div><div class="k">Fish caught · ${kept} kept</div></div>
          <div class="card stat" style="margin:0"><div class="v">${sessions.length}</div><div class="k">Trips · ${Math.round(hours)} h on ice</div></div>
          <div class="card stat" style="margin:0"><div class="v">${hours ? (catches.length / hours).toFixed(2) : '0.00'}</div><div class="k">Fish per hour</div></div>
          <div class="card stat" style="margin:0"><div class="v">${pbs[0]?.lengthIn ?? '–'}<small>in</small></div><div class="k">Biggest · ${pbs[0] ? IL.sp(pbs[0].species).name : ''}</div></div>
        </div>

        <div class="card"><h3>Fish per trip</h3>${tripChart}</div>

        <div class="card"><h3>Species mix</h3>${IL.bars(spRows)}</div>

        <div class="card"><h3>When they bite <span class="act">2-hr blocks</span></h3>${heat}
          <p class="sm faint" style="margin:10px 0 0">Darker = more fish. Low-light windows should pop once you have a season of data.</p></div>

        <div class="card"><h3>Barometer <span class="act">% of catches</span></h3>${IL.bars(trendRows, { max: 100, unit: '%' })}
          <p class="sm faint" style="margin:6px 0 0">Trend = pressure change over the 3 h before each catch, snapshotted at log time.</p></div>

        <a class="card" href="#moon" style="display:block;text-decoration:none;color:inherit"><h3>Moon phase <span class="act">fish/hr fished ›</span></h3>${IL.bars(moonRows)}
          <p class="sm faint" style="margin:6px 0 0">Solunar windows: ${ms.rate(ms.solunar.in).toFixed(2)} fish/hr inside vs ${ms.rate(ms.solunar.out).toFixed(2)} outside · ${Math.round(ms.totalHrs)} h logged</p></a>

        <div class="card"><h3>What's working</h3><div class="list">${top.slice(0, 4).map((sp) => `
          <div class="it">${IL.spIcon(sp)}<div class="main"><b>${IL.sp(sp).name}</b>${lureFor(sp).map(([k, n]) => `<span style="display:block">${IL.esc(k)} — ${n}</span>`).join('')}</div></div>`).join('')}</div></div>

        <div class="card"><h3>Lakes <span class="act">fish/hr</span></h3><div class="list">${lakeRows.map((r) => `
          <div class="it"><div class="main"><b>${IL.esc(r.l.name)}</b><span>${r.trips} trips · ${r.n} fish</span></div><div class="r"><b>${r.rate.toFixed(2)}</b>per hr</div></div>`).join('')}</div></div>

        <div class="card"><h3>Personal bests</h3><div class="list">${pbs.map((c) => `
          <div class="it">${IL.spIcon(c.species)}<div class="main"><b>${c.lengthIn}"</b><span>${IL.esc(lakes.find((l) => l.id === c.lakeId)?.name)} · ${IL.esc(c.lure)}</span></div><div class="r">${IL.fmtDate(c.at)}</div></div>`).join('')}</div></div>
      </div>`;
    },
  };
})(window.IL);
