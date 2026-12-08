/* Recent satellite imagery from NASA GIBS (free, no key, public domain).
   HLS = Harmonized Landsat/Sentinel-2, 30 m, a pass every ~2-3 days somewhere over MN → shows ice vs open water,
   pressure ridges on big lakes and (early season) where the shacks are. VIIRS = daily but 250 m, big-lake ice-up only.
   Dates come from GIBS's own date list so we never ask for a day that doesn't exist. */
(function (IL) {
  const BASE = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best';
  IL.imagery = {
    SOURCES: {
      s2: { name: 'Sentinel-2', res: '30 m', layer: 'HLS_S30_Nadir_BRDF_Adjusted_Reflectance', matrix: 'GoogleMapsCompatible_Level12', ext: 'png', max: 12, sparse: true },
      ls: { name: 'Landsat', res: '30 m', layer: 'HLS_L30_Nadir_BRDF_Adjusted_Reflectance', matrix: 'GoogleMapsCompatible_Level12', ext: 'png', max: 12, sparse: true },
      viirs: { name: 'VIIRS daily', res: '250 m', layer: 'VIIRS_SNPP_CorrectedReflectance_TrueColor', matrix: 'GoogleMapsCompatible_Level9', ext: 'jpg', max: 9, sparse: false },
    },
    url(id, date) { const s = IL.imagery.SOURCES[id]; return `${BASE}/${s.layer}/default/${date}/${s.matrix}/{z}/{y}/{x}.${s.ext}`; },
    tileUrl(id, date, z, x, y) { return IL.imagery.url(id, date).replace('{z}', z).replace('{x}', x).replace('{y}', y); },

    // newest-first list of dates GIBS actually has (parsed from DescribeDomains); cached for offline
    async dates(id, n = 30) {
      const s = IL.imagery.SOURCES[id], key = 'imgDates:' + id;
      const cached = await IL.db.setting(key);
      if (cached && Date.now() - cached.at < 6 * 3600e3) return cached.list;
      let list = null;
      if (navigator.onLine && !window.IL_BUNDLED) {
        try {
          const r = await fetch(`${BASE}/1.0.0/${s.layer}/default/${s.matrix}/all/all.xml`);
          const xml = await r.text(), dom = (xml.match(/<Domain>([^<]*\d{4}-\d\d-\d\d[^<]*)<\/Domain>/) || [])[1];
          if (dom) list = IL.imagery.expand(dom, n);
        } catch (e) {}
      }
      if (list?.length) { await IL.db.setting(key, { at: Date.now(), list }); return list; }
      if (cached) return cached.list;
      // no signal, never fetched: offer recent days (VIIRS is daily; HLS some will be blank)
      return Array.from({ length: n }, (_, i) => new Date(Date.now() - (i + 1) * 864e5).toISOString().slice(0, 10));
    },
    // "2025-12-11/2026-01-10/P1D,2026-03-02/2026-12-06/P1D" → newest n dates
    expand(domain, n) {
      const out = [];
      const parts = domain.split(',').map((x) => x.trim()).filter((x) => /^\d{4}-/.test(x)).sort((a, b) => (b.split('/')[1] || b).localeCompare(a.split('/')[1] || a));
      for (const part of parts) {
        const [a, b = a] = part.split('/');
        for (let d = new Date(b + 'T00:00Z'); d >= new Date(a + 'T00:00Z') && out.length < n; d = new Date(+d - 864e5)) out.push(d.toISOString().slice(0, 10));
        if (out.length >= n) break;
      }
      return out;
    },
    // did the satellite actually pass over this spot that day? samples the tile under lat/lon at z9 (fraction of non-blank pixels)
    async coverage(id, date, lat, lon) {
      const key = `cov:${id}:${date}:${lat.toFixed(2)},${lon.toFixed(2)}`, hit = await IL.db.get('geo', key);
      if (hit) return hit.data;
      const z = 9, x = Math.floor(((lon + 180) / 360) * 2 ** z), r = (lat * Math.PI) / 180, y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
      try {
        const res = await fetch(IL.imagery.tileUrl(id, date, z, x, y), { mode: 'cors' });
        if (res.status === 404 || res.status === 400) { await IL.db.put('geo', { key, data: 0, at: Date.now() }); return 0; }
        if (!res.ok) return null;
        const bmp = await createImageBitmap(await res.blob()), c = document.createElement('canvas'); c.width = c.height = 32;
        const ctx = c.getContext('2d'); ctx.drawImage(bmp, 0, 0, 32, 32);
        const px = ctx.getImageData(0, 0, 32, 32).data; let on = 0;
        for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 20 && px[i] + px[i + 1] + px[i + 2] > 15) on++;
        const frac = on / 1024; await IL.db.put('geo', { key, data: frac, at: Date.now() }); return frac;
      } catch (e) { return null; }   // CORS/offline: unknown, just don't label the chip
    },
  };
})(window.IL);
