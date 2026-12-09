/* CHART — the DNR's scanned lake depth chart, full screen, pinch-zoom. Offline for lakes the workflow rendered to PNG. */
(function (IL) {
  IL.openChart = (dow, name) => { IL.state.chart = { dow, name, page: 0 }; IL.go('chart'); };

  IL.views.chart = {
    async render(el) {
      const st = IL.state.chart || {};
      if (!st.dow) return IL.go('explore');
      const c = await IL.lakes.chart(st.dow);
      const pngs = c.pngs, page = Math.min(st.page || 0, Math.max(0, pngs.length - 1));
      el.innerHTML = `
        <div id="cmap" style="position:fixed;inset:0 0 var(--navh) 0;background:#f4f1ea"></div>
        <div style="position:fixed;top:calc(8px + env(safe-area-inset-top));left:8px;right:8px;z-index:500" class="card">
          <div class="row between"><div><b>${IL.esc(st.name || 'Lake')}</b><div class="sm muted">DNR depth chart${pngs.length > 1 ? ` · page ${page + 1}/${pngs.length}` : ''}${pngs.length ? ' · saved offline' : ''}</div></div>
            <div class="row">${pngs.length > 1 ? `<button class="btn sm" id="cprev">‹</button><button class="btn sm" id="cnext">›</button>` : ''}<button class="btn sm" id="cback">✕</button></div></div>
          ${c.pdfs.length ? `<div class="row" style="margin-top:8px;flex-wrap:wrap">${c.pdfs.map((u, i) => `<a class="btn sm" href="${IL.esc(u)}" target="_blank" rel="noopener" style="text-decoration:none">Original PDF${c.pdfs.length > 1 ? ' ' + (i + 1) : ''} ↗</a>`).join('')}</div>` : ''}
        </div>
        ${!pngs.length ? `<div class="wrap" style="position:fixed;top:40%;left:0;right:0;z-index:400"><div class="card">${c.pdfs.length
          ? `<p style="margin:0 0 8px">This chart isn't saved in the app yet. Tap <b>Original PDF</b> above (needs signal).</p><p class="sm faint" style="margin:0">To keep it offline: GitHub → Actions → DNR data → Run workflow, and add <b>${st.dow}</b> to the lakes box.</p>`
          : `<p style="margin:0">No scanned DNR depth chart found for this lake${window.IL_BUNDLED ? ' (preview has no DNR data)' : ''}.</p>`}</div></div>` : ''}`;

      IL.$('#cback').onclick = () => history.back();
      if (pngs.length > 1) {
        IL.$('#cprev').onclick = () => { st.page = (page - 1 + pngs.length) % pngs.length; IL.render(); };
        IL.$('#cnext').onclick = () => { st.page = (page + 1) % pngs.length; IL.render(); };
      }
      if (!pngs.length) return;
      const img = new Image();
      img.onload = () => {
        const w = img.naturalWidth, h = img.naturalHeight, b = [[0, 0], [h, w]];
        const map = L.map('cmap', { crs: L.CRS.Simple, minZoom: -5, maxZoom: 3, zoomSnap: 0.25, attributionControl: false, zoomControl: false });
        L.imageOverlay(pngs[page], b).addTo(map);
        map.fitBounds(b, { padding: [10, 10] }); map.setMaxBounds(L.latLngBounds(b).pad(0.3));
      };
      img.src = pngs[page];
    },
  };
})(window.IL);
