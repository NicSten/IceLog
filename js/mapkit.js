/* IceLog map kit: depth contour styling, lake outline, "spotlight" mask that dims everything except the selected lake */
(function (IL) {
  const DEPTH = ['#d6f1ff', '#a9e0fb', '#7cc8f0', '#4fa9dc', '#3289c4', '#2169a6', '#174d85', '#0f3563'];
  const depthColor = (d, max) => DEPTH[Math.min(DEPTH.length - 1, Math.floor((d / Math.max(max, 5)) * (DEPTH.length - 1)))];
  const rings = (f) => { const g = f.geometry; return !g ? [] : g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map((p) => p[0]) : []; };

  IL.mapkit = {
    maxDepth: (fc) => Math.max(0, ...(fc?.features || []).map((f) => f.properties?.depth || 0)),

    contours(fc) {
      const max = IL.mapkit.maxDepth(fc);
      const lines = L.geoJSON(fc, {
        attribution: IL.CREDIT_DNR,
        style: (f) => ({ color: depthColor(f.properties.depth, max), weight: f.properties.depth % 10 === 0 ? 2.2 : 1.2, opacity: 0.95 }),
        onEachFeature: (f, l) => l.bindTooltip(`${f.properties.depth} ft`, { sticky: true }),
      });
      // depth labels: one per contour line (longest lines first), capped so the map stays readable
      const labels = L.layerGroup(), feats = [...fc.features].map((f) => ({ f, n: f.geometry.type === 'LineString' ? f.geometry.coordinates.length : (f.geometry.coordinates || []).flat().length }))
        .filter((x) => x.f.properties.depth > 0 && x.n > 6).sort((a, b) => b.n - a.n).slice(0, 80);
      feats.forEach(({ f }, i) => {
        const cs = f.geometry.type === 'LineString' ? f.geometry.coordinates : f.geometry.coordinates[0];
        const c = cs[Math.floor(((i * 0.381966 + 0.25) % 1) * (cs.length - 1))]; if (!c) return;   // spread labels around the lake
        labels.addLayer(L.marker([c[1], c[0]], { interactive: false, icon: L.divIcon({ className: '', html: `<span class="dlabel">${f.properties.depth}</span>` }) }));
      });
      const g = L.layerGroup([lines, labels]); g.maxDepth = max; g.bounds = lines.getBounds();
      // depth-range highlight: contours inside [min,max] go bold green, the rest fade back
      g.setBand = (band) => lines.eachLayer((ly) => {
        const d = ly.feature.properties.depth, inb = band && d >= band.min && d <= band.max;
        ly.setStyle(!band ? { color: depthColor(d, max), weight: d % 10 === 0 ? 2.2 : 1.2, opacity: 0.95 }
          : inb ? { color: '#4fd18b', weight: 3.4, opacity: 1 } : { color: depthColor(d, max), weight: 1, opacity: 0.28 });
        if (inb) ly.bringToFront();
      });
      return g;
    },

    outline(fc) {
      return L.geoJSON(fc, { style: (f) => (f.properties?.island === 'Y'
        ? { color: '#e8f1f8', weight: 1.5, fillColor: '#2c3a2a', fillOpacity: 0.9 }
        : { color: '#e8f1f8', weight: 3, fillColor: '#7cc8f0', fillOpacity: 0.07 }), interactive: false, attribution: IL.CREDIT_DNR });
    },

    // big dark polygon with the lake cut out → only the selected lake stays bright
    mask(fc) {
      const world = [[-89, -180], [-89, 180], [89, 180], [89, -180]];
      const holes = fc.features.filter((f) => f.properties?.island !== 'Y').flatMap(rings).map((r) => r.map(([x, y]) => [y, x]));
      return L.polygon([world, ...holes], { stroke: false, fillColor: '#060b11', fillOpacity: 0.72, interactive: false });
    },

    legend(max) {
      const c = L.control({ position: 'topright' });
      c.onAdd = () => { const d = L.DomUtil.create('div', 'maplegend');
        d.innerHTML = `Depth (ft)<div style="display:flex;margin-top:4px">${DEPTH.map((x) => `<span style="flex:1;height:8px;background:${x}"></span>`).join('')}</div><div style="display:flex;justify-content:space-between"><span>0</span><span>${max}</span></div>`; return d; };
      return c;
    },
  };
})(window.IL);
