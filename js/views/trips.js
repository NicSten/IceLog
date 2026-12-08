/* TRIPS — every past session: where, when, how long, fish, walked distance. Tap one → replay it on the map. */
(function (IL) {
  const trackMiles = (pts) => { let m = 0; for (let i = 1; i < (pts?.length || 0); i++) m += IL.geo.dist(pts[i - 1], pts[i]); return m / 1609.34; };

  IL.views.trips = {
    async render(el) {
      const [sessions, lakes, catches, tracks] = await Promise.all(['sessions', 'lakes', 'catches', 'tracks'].map((s) => IL.db.all(s)));
      const st = (IL.state.trips ||= { lake: null });
      const past = sessions.filter((s) => s.endAt).sort((a, b) => b.startAt - a.startAt);
      const lakeIds = [...new Set(past.map((s) => s.lakeId))];
      const shown = st.lake ? past.filter((s) => s.lakeId === st.lake) : past;
      const byS = IL.groupBy(catches, (c) => c.sessionId);
      const trk = Object.fromEntries(tracks.map((t) => [t.sessionId, t.points]));
      const lakeName = (id) => lakes.find((l) => l.id === id)?.name || 'Unknown lake';
      const hrs = IL.sum(shown, (s) => (s.endAt - s.startAt) / 3600e3), fish = IL.sum(shown, (s) => (byS[s.id] || []).length);
      const byMonth = IL.groupBy(shown, (s) => new Date(s.startAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }));

      el.innerHTML = IL.header('Past trips', `${shown.length} trips · ${Math.round(hrs)} h on the ice · ${fish} fish`, '<a class="pill" href="#more" style="text-decoration:none">‹ More</a>') + `
      <div class="wrap">
        ${lakeIds.length > 1 ? `<div class="chips" id="tl" style="margin-top:6px"><button class="chip ${!st.lake ? 'on' : ''}" data-l="">All lakes</button>${lakeIds.map((id) => `<button class="chip ${st.lake === id ? 'on' : ''}" data-l="${id}">${IL.esc(lakeName(id))}</button>`).join('')}</div>` : ''}
        ${!shown.length ? '<div class="card"><p class="muted" style="margin:0">No finished trips yet. End a session on the On Ice tab and it shows up here with its GPS track.</p></div>' : ''}
        ${Object.entries(byMonth).map(([m, list]) => `<div class="card"><h3>${m}</h3><div class="list">${list.map((s) => {
          const cs = byS[s.id] || [], big = cs.reduce((a, c) => (!a || c.lengthIn > a.lengthIn ? c : a), null), mi = trackMiles(trk[s.id]);
          return `<div class="it" data-id="${s.id}" style="cursor:pointer">
            <div class="sp" style="background:var(--bg2);color:var(--ice);font-size:13px;line-height:1.1;text-align:center">${new Date(s.startAt).getDate()}<br><small>${new Date(s.startAt).toLocaleDateString(undefined, { weekday: 'short' })}</small></div>
            <div class="main"><b>${IL.esc(lakeName(s.lakeId))} · ${cs.length} fish</b><span>${IL.fmtTime(s.startAt)}–${IL.fmtTime(s.endAt)} · ${IL.fmtMin(s.endAt - s.startAt)}${big ? ` · best ${IL.sp(big.species).name} ${big.lengthIn}"` : ''}${mi > 0.05 ? ` · ${mi.toFixed(1)} mi walked` : ''}</span></div>
            <div class="r">${trk[s.id]?.length ? '▶' : '›'}</div></div>`; }).join('')}</div></div>`).join('')}
      </div>`;

      IL.$('#tl')?.addEventListener('click', (e) => { const b = e.target.closest('[data-l]'); if (b) { st.lake = b.dataset.l || null; IL.render(); } });
      el.querySelectorAll('[data-id]').forEach((it) => (it.onclick = () => (location.hash = '#map?replay=' + it.dataset.id)));
    },
  };
})(window.IL);
