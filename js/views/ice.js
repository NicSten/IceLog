/* DASHBOARD 2 — Ice safety */
(function (IL) {
  IL.views.ice = {
    async render(el) {
      const lakes = await IL.db.all('lakes');
      const readings = (await IL.db.all('ice')).sort((a, b) => a.at - b.at);
      const latest = readings.at(-1);
      const lakeOf = (id) => lakes.find((l) => l.id === id)?.name || '?';
      const eff = latest ? IL.effectiveIce(latest) : 0;
      const rating = IL.iceRating(eff);

      // season trend (all lakes, effective inches)
      const vals = readings.map((r) => +IL.effectiveIce(r).toFixed(1));
      const labels = readings.map((r, i) => (i % 4 === 0 ? IL.fmtDate(r.at) : ''));
      const chart = IL.lineChart({ series: [{ values: vals, color: '#7cc8f0', fill: true, dots: true }], labels, min: 0, max: Math.max(22, ...vals), unit: '"', h: 150,
        bands: [{ from: 0, to: 4, color: '#ff546815' }, { from: 4, to: 7, color: '#f2c14e12' }] });

      el.innerHTML = IL.header('Ice Safety', 'MN DNR guidelines · new clear ice · double for white ice') + `
      <div class="wrap">
        <div class="card hero">
          <div class="row between">
            <div>
              <div class="sm muted">${latest ? `Latest · ${IL.esc(lakeOf(latest.lakeId))} · ${IL.fmtDate(latest.at)}` : 'No readings yet — add one below'}</div>
              <div class="big">${eff.toFixed(1)}<span style="font-size:20px">"</span></div>
              <div class="sm muted">${latest ? `effective (${latest.clearIn}" clear + ${latest.whiteIn}" white ÷ 2)` : 'Drill and measure before you walk out'}</div>
            </div>
            <div style="text-align:right"><span class="badge ${rating.cls}" style="font-size:15px">${rating.step.icon} ${rating.step.label}</span>
              <div class="sm muted" style="margin-top:8px">❄ ${latest?.snowIn ?? 0}" snow on top</div></div>
          </div>
        </div>

        <div class="card">
          <h3>What this ice holds</h3>
          <div class="ladder">${IL.ICE_LADDER.slice(1).map((s) => `
            <div class="step ${eff >= s.min ? 'ok' : 'no'} ${rating.step === s ? 'you' : ''}">
              <span class="in">${s.min}"+</span><span>${s.icon} ${s.label}</span><span>${eff >= s.min ? '<span class="good">✓</span>' : '<span class="faint">✕</span>'}</span>
            </div>`).join('')}</div>
          <p class="sm faint" style="margin:10px 2px 0">Ice is never 100% safe. Thickness varies across a lake — check as you go. Parked vehicles: 50 ft apart, move every 2 h.</p>
        </div>

        <div class="card">
          <h3>Season trend <span class="act">effective inches</span></h3>
          ${chart}
          <div class="legend"><span><i style="background:#ff546855"></i>&lt;4" stay off</span><span><i style="background:#f2c14e55"></i>4–7" foot/sled</span></div>
        </div>

        <div class="card">
          <h3>Add a reading</h3>
          <div class="grid3">
            <div><label class="f">Clear (in)</label><input id="clear" type="number" inputmode="decimal" step="0.25" value="12"></div>
            <div><label class="f">White (in)</label><input id="white" type="number" inputmode="decimal" step="0.25" value="2"></div>
            <div><label class="f">Snow (in)</label><input id="snow" type="number" inputmode="decimal" step="0.5" value="2"></div>
          </div>
          <label class="f">Lake</label>
          <select id="lake">${lakes.map((l) => `<option value="${l.id}">${IL.esc(l.name)}</option>`).join('')}</select>
          <div id="preview" class="sm" style="margin:10px 2px"></div>
          <button class="btn pri full" id="save">Save reading</button>
        </div>

        <div class="card">
          <h3>Recent readings</h3>
          <div class="list">${readings.slice(-8).reverse().map((r) => { const e = IL.effectiveIce(r), rr = IL.iceRating(e); return `
            <div class="it"><div class="sp" style="background:var(--bg2)" ><span class="${rr.cls}">${e.toFixed(0)}"</span></div>
              <div class="main"><b>${IL.esc(lakeOf(r.lakeId))}</b><span>${r.clearIn}" clear · ${r.whiteIn}" white · ${r.snowIn}" snow</span></div>
              <div class="r">${IL.fmtDate(r.at)}</div></div>`; }).join('')}</div>
        </div>

        <div class="card">
          <h3>Before you walk out</h3>
          <div class="list">${['Tell someone where you are + when back', 'Ice picks around your neck', 'Spud bar — tap every few steps on early ice', 'Float suit or foam PFD', 'Throw rope', 'Avoid pressure ridges, inlets, springs, dark spots'].map((t) => `<div class="it"><span>☐</span><div class="main">${t}</div></div>`).join('')}</div>
        </div>
      </div>`;

      const upd = () => {
        const e = (+IL.$('#clear').value || 0) + (+IL.$('#white').value || 0) / 2, r = IL.iceRating(e);
        IL.$('#preview').innerHTML = `→ <b class="${r.cls}">${e.toFixed(1)}" effective</b> · ${r.step.icon} ${r.step.label}`;
      };
      ['clear', 'white'].forEach((id) => (IL.$('#' + id).oninput = upd)); upd();
      IL.$('#save').onclick = async () => {
        await IL.db.put('ice', { lakeId: IL.$('#lake').value, at: Date.now(), clearIn: +IL.$('#clear').value, whiteIn: +IL.$('#white').value, snowIn: +IL.$('#snow').value });
        IL.toast('Ice reading saved'); IL.render();
      };
    },
  };
})(window.IL);
