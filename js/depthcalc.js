/* Depth at any point from the DNR contour lines (each line carries its depth; 0 = shoreline).
   1. nearest contour line → depth D1
   2. nearest line of a different depth you can reach WITHOUT crossing another line → D2
      (those two lines bound the patch of water you're on)
   3. depth = D1 + (D2 − D1) · d1 / (d1 + d2)   — straight-line interpolation by distance
   If no other line is reachable you're inside the innermost loop: deeper than D1 if the water outside
   it is shallower (a basin → "30+"), shallower than D1 if outside is deeper (a hump top → "<10"),
   and on land if D1 is the 0 ft shoreline. It's an estimate from old survey lines, not a sonar reading. */
(function (IL) {
  const cache = new Map();

  IL.depthModel = (gj, key) => {
    if (!gj?.features?.length) return null;
    if (key && cache.has(key)) return cache.get(key);
    // local metre frame around the first vertex
    let lat0 = null, lon0 = null;
    const rings = [];
    for (const f of gj.features) {
      const g = f.geometry, d = +f.properties?.depth; if (!g || !isFinite(d)) continue;
      const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : g.type === 'Polygon' ? g.coordinates : [];
      for (const l of lines) {
        if (!l || l.length < 2) continue;
        if (lat0 == null) { lat0 = l[0][1]; lon0 = l[0][0]; }
        rings.push({ depth: d, raw: l });
      }
    }
    if (!rings.length) return null;
    const kx = Math.cos((lat0 * Math.PI) / 180) * 111320, ky = 110540;
    const P = (lon, lat) => [(lon - lon0) * kx, (lat - lat0) * ky];
    for (const r of rings) {
      const n = r.raw.length, a = new Float64Array(n * 2);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      r.raw.forEach(([lon, lat], i) => { const [x, y] = P(lon, lat); a[2 * i] = x; a[2 * i + 1] = y; if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; });
      r.p = a; r.n = n; r.box = [x0, y0, x1, y1]; delete r.raw;
    }
    const depths = [...new Set(rings.map((r) => r.depth))].sort((a, b) => a - b);
    const step = depths.length > 1 ? Math.min(...depths.slice(1).map((d, i) => d - depths[i])) : 5;

    // the K nearest points on one line, spread out (≥ 15 m apart) — the single nearest point can sit behind
    // another line while a different stretch of the same line is in plain view (e.g. a long shoreline)
    const nearestK = (r, x, y, K = 8) => {
      const out = []; const a = r.p;
      for (let i = 0; i < r.n - 1; i++) {
        const ax = a[2 * i], ay = a[2 * i + 1], dx = a[2 * i + 2] - ax, dy = a[2 * i + 3] - ay, L = dx * dx + dy * dy;
        const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0, qx = ax + t * dx, qy = ay + t * dy, d = Math.hypot(qx - x, qy - y);
        if (out.length === K && d >= out[K - 1].d) continue;
        if (out.some((o) => Math.hypot(o.x - qx, o.y - qy) < 15)) { const o = out.find((o) => Math.hypot(o.x - qx, o.y - qy) < 15); if (d < o.d) { o.d = d; o.x = qx; o.y = qy; out.sort((p, q) => p.d - q.d); } continue; }
        out.push({ d, x: qx, y: qy }); out.sort((p, q) => p.d - q.d); if (out.length > K) out.pop();
      }
      return out;
    };
    // does segment (x,y)→(qx,qy) cross any contour line?
    const crosses = (x, y, qx, qy) => {
      const sx0 = Math.min(x, qx), sx1 = Math.max(x, qx), sy0 = Math.min(y, qy), sy1 = Math.max(y, qy);
      const o = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      for (const r of rings) {
        const b = r.box; if (b[2] < sx0 || b[0] > sx1 || b[3] < sy0 || b[1] > sy1) continue;
        const a = r.p;
        for (let i = 0; i < r.n - 1; i++) {
          const ax = a[2 * i], ay = a[2 * i + 1], bx = a[2 * i + 2], by = a[2 * i + 3];
          if (Math.max(ax, bx) < sx0 || Math.min(ax, bx) > sx1 || Math.max(ay, by) < sy0 || Math.min(ay, by) > sy1) continue;
          const d1 = o(x, y, qx, qy, ax, ay), d2 = o(x, y, qx, qy, bx, by), d3 = o(ax, ay, bx, by, x, y), d4 = o(ax, ay, bx, by, qx, qy);
          // counts touching a vertex (d1 or d2 = 0) as crossing; a start point sitting on a line (d3 = 0) doesn't
          if (d1 * d2 <= 0 && !(d1 === 0 && d2 === 0) && d3 * d4 < 0) return true;
        }
      }
      return false;
    };

    const at = (lat, lon) => {
      const [x, y] = P(lon, lat);
      const near = rings.map((r) => nearestK(r, x, y).map((q) => ({ r, ...q }))).flat().sort((a, b) => a.d - b.d);
      const n1 = near[0], D1 = n1.r.depth;
      if (n1.d > 20000) return null;                                    // nowhere near this lake
      let outside = null, tests = 0;
      for (const c of near) {
        if (c.r.depth === D1) continue;
        if (++tests > 120) break;
        // stop 0.5 m short of the candidate line so touching it doesn't count as a crossing
        const len = c.d || 1, qx = c.x + ((x - c.x) / len) * 0.5, qy = c.y + ((y - c.y) / len) * 0.5;
        if (!crosses(x, y, qx, qy)) {
          const ft = D1 + ((c.r.depth - D1) * n1.d) / (n1.d + c.d);
          return { ft, kind: 'between', lo: Math.min(D1, c.r.depth), hi: Math.max(D1, c.r.depth), toLine: n1.d };
        }
        outside ??= c;                                                  // nearest other-depth line, across D1
        if (c.d > n1.d * 40 + 3000) break;
      }
      // boxed in by D1 lines only
      if (!outside) return { ft: D1, kind: 'between', lo: D1, hi: D1, toLine: n1.d };
      if (D1 === 0 && outside.r.depth > 0) return { ft: 0, kind: 'land', lo: 0, hi: 0, toLine: n1.d };
      // no deeper line inside → somewhere between D1 and the next contour depth (or "D1+" inside the lake's deepest line)
      const above = depths.find((d) => d > D1), below = [...depths].reverse().find((d) => d < D1) ?? 0;
      if (outside.r.depth < D1) return { ft: D1, kind: 'deeper', lo: D1, hi: above ?? null, toLine: n1.d };
      return { ft: D1, kind: 'shallower', lo: below, hi: D1, toLine: n1.d };
    };

    const label = (r) => !r ? '' : r.kind === 'land' ? 'on shore' : r.kind === 'deeper' ? (r.hi == null ? `${r.lo}+ ft` : `${r.lo}–${r.hi} ft`) : r.kind === 'shallower' ? `${r.lo}–${r.hi} ft` : `~${Math.round(r.ft)} ft`;
    const detail = (r) => !r ? '' : r.kind === 'land' ? 'Outside the DNR shoreline'
      : r.kind === 'deeper' ? (r.hi == null ? `Inside the deepest (${r.lo} ft) line — the DNR map shows nothing deeper` : `Inside the ${r.lo} ft line, no ${r.hi} ft line in here`)
      : r.kind === 'shallower' ? `On top of a hump — inside the ${r.hi} ft line`
      : r.lo === r.hi ? `On the ${r.lo} ft line` : `Between the ${r.lo} and ${r.hi} ft lines`;
    const model = { at, label, detail, step, maxLine: depths.at(-1) };
    if (key) cache.set(key, model);
    return model;
  };
})(window.IL);
