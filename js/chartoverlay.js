/* Scanned DNR chart laid over the GPS map.
   Placement = 3 corners (tl, tr, bl) → affine CSS transform on an <img>. Starts from the workflow's auto-fit
   (data/charts/georef.json) and can be nudged by hand: drag ✥ to move, drag ⟳ to rotate + scale. Saved per chart. */
(function (IL) {
  let auto = null;
  const loadAuto = async () => { if (auto) return auto; try { const r = await fetch('data/charts/georef.json'); auto = r.ok ? await r.json() : {}; } catch (e) { auto = {}; } return auto; };

  IL.chartAlign = {
    async get(key) {
      const saved = await IL.db.get('geo', 'align:' + key);
      if (saved) return { ...saved.data, source: 'manual' };
      const a = (await loadAuto())[key];
      return a ? { ...a, source: a.ok ? 'auto' : 'auto-low' } : null;
    },
    async save(key, c) { await IL.db.put('geo', { key: 'align:' + key, data: { tl: c.tl, tr: c.tr, bl: c.bl }, at: Date.now() }); },
    async reset(key) { await IL.db.del('geo', 'align:' + key); },
    // no fit at all → drop the chart centred on the lake, sized to its outline/acres, north-up
    guess(lake, w, h, outline) {
      let b = outline ? L.geoJSON(outline).getBounds() : null;
      if (!b) { const km = Math.sqrt((lake.acres || 500) * 0.004047) * 1.6, dLat = km / 111, dLon = km / (111 * Math.cos(lake.lat * Math.PI / 180)); b = L.latLngBounds([lake.lat - dLat / 2, lake.lon - dLon / 2], [lake.lat + dLat / 2, lake.lon + dLon / 2]); }
      const c = b.getCenter(), mLat = (b.getNorth() - b.getSouth()) * 1.35, mLon = mLat * (w / h) / Math.cos(c.lat * Math.PI / 180);
      return { tl: [c.lat + mLat / 2, c.lng - mLon / 2], tr: [c.lat + mLat / 2, c.lng + mLon / 2], bl: [c.lat - mLat / 2, c.lng - mLon / 2], source: 'guess' };
    },
  };

  // Leaflet layer: image with an affine transform defined by 3 geographic corners.
  // Moves in lock-step with the basemap: panning rides the map pane; pinch-zoom re-places it every frame ('zoom');
  // animated zooms (double-tap, pinch release, +/-) glide on the same 0.25 s CSS transition as the tiles ('zoomanim').
  // (It used to hide during zooms and re-place itself only after the gesture ended → it jumped and lagged.)
  IL.AffineImage = L.Layer.extend({
    initialize(url, corners, opts) { this._url = url; this._c = corners; this._op = opts?.opacity ?? 0.65; },
    getEvents() {
      const e = { zoom: this._update, viewreset: this._update };
      if (this._zoomAnimated) e.zoomanim = this._animateZoom;
      return e;
    },
    onAdd(map) {
      this._img = L.DomUtil.create('img', 'leaflet-image-layer ' + (this._zoomAnimated ? 'leaflet-zoom-animated' : 'leaflet-zoom-hide'));
      Object.assign(this._img.style, { position: 'absolute', left: 0, top: 0, transformOrigin: '0 0', opacity: this._op, pointerEvents: 'none', mixBlendMode: 'multiply', maxWidth: 'none', willChange: 'transform' });
      this._img.decoding = 'async';
      this._img.onload = () => this._update(); this._img.src = this._url;
      map.getPanes().overlayPane.appendChild(this._img);
      this._update();
    },
    onRemove() { this._img.remove(); },
    getAttribution() { return IL.CREDIT_DNR; },   // scanned DNR chart → credit MN DNR in the map corner
    setCorners(c) { this._c = c; this._update(); },
    setOpacity(o) { this._op = o; if (this._img) this._img.style.opacity = o; },
    _place(p) {       // p(latlng) → layer point
      const img = this._img, W = img.naturalWidth, H = img.naturalHeight; if (!W) return;
      const tl = p(this._c.tl), tr = p(this._c.tr), bl = p(this._c.bl);
      img.style.width = W + 'px'; img.style.height = H + 'px';
      img.style.transform = `matrix(${(tr.x - tl.x) / W},${(tr.y - tl.y) / W},${(bl.x - tl.x) / H},${(bl.y - tl.y) / H},${tl.x},${tl.y})`;
    },
    _update() { if (this._map && this._img) this._place((ll) => this._map.latLngToLayerPoint(ll)); },
    _animateZoom(e) { if (this._img) this._place((ll) => this._map._latLngToNewLayerPoint(L.latLng(ll), e.zoom, e.center)); },
  });

  // ---- alignment math in a local metre frame (so rotation/scale are true on the ground) ----
  const frame = (ref) => { const k = Math.cos(ref[0] * Math.PI / 180); return { to: (ll) => [(ll[1] - ref[1]) * 111320 * k, (ll[0] - ref[0]) * 110540], from: (m) => [ref[0] + m[1] / 110540, ref[1] + m[0] / (111320 * k)] }; };
  const centre = (c) => { const br = [c.tr[0] + c.bl[0] - c.tl[0], c.tr[1] + c.bl[1] - c.tl[1]]; return [(c.tl[0] + br[0]) / 2, (c.tl[1] + br[1]) / 2]; };
  IL.chartAlign.move = (c, from, to) => { const d = [to[0] - from[0], to[1] - from[1]]; const sh = (p) => [p[0] + d[0], p[1] + d[1]]; return { tl: sh(c.tl), tr: sh(c.tr), bl: sh(c.bl) }; };
  IL.chartAlign.rotScale = (c, oldH, newH) => {
    const ctr = centre(c), f = frame(ctr), o = f.to(oldH), n = f.to(newH);
    const s = Math.hypot(...n) / (Math.hypot(...o) || 1), a = Math.atan2(n[1], n[0]) - Math.atan2(o[1], o[0]);
    const tf = (ll) => { const m = f.to(ll); return f.from([s * (m[0] * Math.cos(a) - m[1] * Math.sin(a)), s * (m[0] * Math.sin(a) + m[1] * Math.cos(a))]); };
    return { tl: tf(c.tl), tr: tf(c.tr), bl: tf(c.bl) };
  };
  IL.chartAlign.centre = centre;
  IL.chartAlign.handle = (c) => { const br = [c.tr[0] + c.bl[0] - c.tl[0], c.tr[1] + c.bl[1] - c.tl[1]]; return [(c.tr[0] + br[0]) / 2, (c.tr[1] + br[1]) / 2]; }; // middle of right edge
})(window.IL);
