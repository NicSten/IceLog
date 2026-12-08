/* LAKE — DNR info for the current lake + search across every lake in the index */
(function (IL) {
  IL.views.lake = {
    async render(el) {
      const sid = await IL.db.setting('activeSession');
      const session = sid && (await IL.db.get('sessions', sid));
      const lakes = await IL.db.all('lakes');
      const cur = (session && lakes.find((l) => l.id === session.lakeId)) || lakes.find((l) => l.primary);
      const dow = IL.state.lakeDow || cur?.dow;
      await IL.lakes.loadIndex(); const spAll = await IL.lakes.loadSpecies();
      const ix = (IL.lakes.index || []).find((l) => l.dow === dow);
      let info = dow && ((await IL.lakes.info(dow)) || (ix && { ...ix, source: 'index', links: { lakefinder: `https://www.dnr.state.mn.us/lakefind/lake.html?id=${dow}` } }));
      if (info && !info.survey?.species?.length && spAll[dow]?.s?.length && spAll[dow].s[0][1] != null)
        info = { ...info, survey: { date: spAll[dow].d, species: spAll[dow].s.map(([c, cpue, wt]) => ({ name: IL.DNR_NAMES[c] || c, cpue: cpue?.toFixed(1), avgLenIn: wt ? wt.toFixed(2) + ' lb' : '' })) } };
      const regs = (await IL.db.all('regs')).filter((r) => !r.lakeId || lakes.find((l) => l.id === r.lakeId)?.dow === dow);
      await IL.lakes.loadIndex();

      const surveyRows = (info?.survey?.species || []).map((s) => `<tr><td>${IL.esc(s.name)}</td><td style="text-align:right">${IL.esc(s.cpue)}</td><td style="text-align:right">${IL.esc(s.avgLenIn ?? '')}</td><td class="faint">${IL.esc(s.normal ?? '')}</td></tr>`).join('');

      el.innerHTML = IL.header(info ? IL.esc(info.name) : 'Lakes', info ? `DOW ${dow} · ${IL.esc(info.county || '')} County` : '') + `
      <div class="wrap">
        <div class="card"><input id="q" placeholder="Search ${IL.lakes.index.length.toLocaleString()} lakes (${IL.lakes.indexSource}) — name, county or DOW" autocomplete="off"><div class="list" id="res"></div></div>
        ${info ? `
        <div class="grid3">
          <div class="card stat" style="margin:0"><div class="v">${info.stateAcres ? (info.stateAcres / 1000).toFixed(0) + 'k' : info.acres ? Math.round(info.acres).toLocaleString() : '–'}</div><div class="k">${info.stateAcres ? 'state-water acres' : 'acres'}</div></div>
          <div class="card stat" style="margin:0"><div class="v">${info.maxDepthFt ?? '–'}<small>ft</small></div><div class="k">max depth</div></div>
          <div class="card stat" style="margin:0"><div class="v">${info.survey?.date ? new Date(info.survey.date).getFullYear() : '–'}</div><div class="k">last survey</div></div>
        </div>
        ${info.jurisdiction ? `<div class="card" style="border-color:var(--bad)"><h3 class="bad">Boundary</h3><p class="sm" style="margin:0">${IL.esc(info.jurisdiction)}</p></div>` : ''}
        <div class="card"><h3>Regulations <span class="act">verify each season</span></h3>
          <div class="list">${(info.regs || []).map((r) => `<div class="it">${IL.spIcon(r.species)}<div class="main"><b>${IL.esc(r.text)}</b><span>${IL.esc(r.src || '')}</span></div></div>`).join('')}
          ${regs.map((r) => `<div class="it">${IL.spIcon(r.species)}<div class="main"><b>My limit: ${r.dailyLimit}${r.maxOverIn ? `, ${r.maxOverCount || 1} over ${r.maxOverIn}"` : ''}</b><span>${IL.esc(r.notes || '')} — used for the over-limit warning when logging</span></div></div>`).join('')}</div></div>
        <div class="card"><h3>DNR survey <span class="act">catch per net</span></h3>
          ${surveyRows ? `<table style="width:100%;font-size:14px;border-collapse:collapse"><tr class="faint sm"><td>Species</td><td style="text-align:right">CPUE</td><td style="text-align:right">Avg</td><td>vs. normal</td></tr>${surveyRows}</table>`
            : `<p class="sm muted" style="margin:0">Survey tables not loaded yet. Run <b>tools/fetch_dnr.py</b> on your PC to pull CPUE + length data for every surveyed lake into the app.</p>`}
        </div>
        ${(info.notes || []).length ? `<div class="card"><h3>Notes</h3><div class="list">${info.notes.map((n) => `<div class="it"><div class="main sm">${IL.esc(n)}</div></div>`).join('')}</div></div>` : ''}
        <div class="card"><h3>Links</h3><div class="list">${Object.entries(info.links || {}).map(([k, u]) => `<div class="it"><div class="main"><a class="ice" href="${IL.esc(u)}" target="_blank" rel="noopener">${k === 'lakefinder' ? 'DNR LakeFinder page' : k === 'regs' ? 'DNR special regulations' : IL.esc(k)}</a><span>${IL.esc(u)}</span></div></div>`).join('')}</div></div>
        <p class="sm faint">Source: ${info.source === 'seed' ? 'built-in seed (hand-entered from DNR, Dec 2026)' : info.source === 'index' ? 'DNR lake index + survey summary' : 'MN DNR, fetched ' + IL.esc(info.fetchedAt || '')}.</p>
        <button class="btn full" id="lchart" style="margin-bottom:10px">📄 DNR depth chart</button>
        <a class="btn full" href="#explore" id="onmap" style="display:block;text-align:center;text-decoration:none;margin-bottom:20px">See on statewide map</a>` : ''}
      </div>`;

      IL.$('#lchart') && (IL.$('#lchart').onclick = () => IL.openChart(dow, info.name));
      IL.$('#onmap') && (IL.$('#onmap').onclick = () => { IL.state.exploreOpen = dow; });
      IL.$('#q').oninput = (e) => {
        IL.$('#res').innerHTML = IL.lakes.search(e.target.value).map((l) => `<div class="it" data-dow="${l.dow}" style="cursor:pointer"><div class="main"><b>${IL.esc(l.name)}</b><span>${IL.esc(l.county || '')} · DOW ${l.dow}${l.acres ? ' · ' + Math.round(l.acres).toLocaleString() + ' ac' : ''}</span></div><div class="r">›</div></div>`).join('');
      };
      IL.$('#res').onclick = (e) => { const it = e.target.closest('[data-dow]'); if (it) { IL.state.lakeDow = it.dataset.dow; IL.render(); } };
    },
  };
})(window.IL);
