#!/usr/bin/env python3
"""
Auto-georeference scanned DNR depth charts so the app can lay them over the GPS map.

How: the DNR lake outline (real coordinates) is matched to the shoreline ink on the scanned chart.
We search scale / rotation / position that puts the outline on top of dark ink (chamfer matching on a
distance transform), then refine. Result per chart = 3 corner coordinates (top-left, top-right,
bottom-left) → the app draws the image with an affine CSS transform.

  python tools/georef_charts.py          # all charts in data/charts/index.json that have an outline

Writes data/charts/georef.json  {"<dow>-<n>": {"tl":[lat,lon],"tr":[...],"bl":[...],"score":px,"ok":bool}}
"ok" = confident fit; low-confidence fits are still written so you can nudge them in the app.
Needs: opencv-python-headless numpy scipy
"""
import json, math, pathlib, sys
import cv2, numpy as np
from scipy.optimize import minimize

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
WORK = 900          # px, long side of the working image (speed)


def outline_rings(dow):
    p = DATA / "lakes" / f"{dow}.outline.json"
    if not p.exists(): return None
    fc = json.loads(p.read_text())
    rings = []
    for f in fc["features"]:
        g = f["geometry"]; polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"] if g["type"] == "MultiPolygon" else []
        for poly in polys:
            for r in poly: rings.append((np.array(r, float), f.get("properties", {}).get("island") == "Y"))
    return rings


def contour_lines(dow):
    p = DATA / "lakes" / f"{dow}.contours.json"
    if not p.exists(): return []
    out = []
    for f in json.loads(p.read_text())["features"]:
        g = f["geometry"]
        for ln in ([g["coordinates"]] if g["type"] == "LineString" else g["coordinates"] if g["type"] == "MultiLineString" else []):
            if len(ln) > 3: out.append((np.array(ln, float), False))
    return out


def to_local(rings, extra=()):
    allp = np.vstack([r for r, _ in rings])
    lon0, lat0 = allp[:, 0].mean(), allp[:, 1].mean()
    kx, ky = math.cos(math.radians(lat0)) * 111320, 110540
    loc = lambda a: np.c_[(a[:, 0] - lon0) * kx, -(a[:, 1] - lat0) * ky]       # metres, y down like an image
    back = lambda m: (lat0 - m[1] / ky, lon0 + m[0] / kx)
    return [(loc(r), isl) for r, isl in rings], back, [(loc(r), i) for r, i in extra]


def resample(rings, n=1500):
    """evenly spaced points along all rings, weighted by length (main shoreline dominates)"""
    segs = []
    for r, _ in rings:
        d = np.r_[0, np.cumsum(np.hypot(*np.diff(r, axis=0).T))]
        segs.append((r, d))
    total = sum(d[-1] for _, d in segs)
    pts = []
    for r, d in segs:
        k = max(4, int(n * d[-1] / total))
        t = np.linspace(0, d[-1], k, endpoint=False)
        pts.append(np.c_[np.interp(t, d, r[:, 0]), np.interp(t, d, r[:, 1])])
    return np.vstack(pts)


def ink_distance(png):
    img = cv2.imread(str(png), cv2.IMREAD_GRAYSCALE)
    H, W = img.shape; f = WORK / max(H, W)
    small = cv2.resize(img, (int(W * f), int(H * f)), interpolation=cv2.INTER_AREA)
    ink = (small < 150).astype(np.uint8)
    ink = cv2.morphologyEx(ink, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))   # drop speckle
    dt = cv2.distanceTransform(1 - ink, cv2.DIST_L2, 3)
    return dt, f, (W, H)


SMAX = [1.0]   # scale at which the lake would exactly fill the sheet (set per chart)
BETA = 6.0     # size prior: shrinking the outline into busy contour ink must not look like a good fit


def cost(params, pts, dt, cap=25.0, prior=True):
    s, th, tx, ty = params
    c, sn = math.cos(th), math.sin(th)
    x = s * (c * pts[:, 0] - sn * pts[:, 1]) + tx
    y = s * (sn * pts[:, 0] + c * pts[:, 1]) + ty
    h, w = dt.shape
    inside = (x >= 0) & (x < w - 1) & (y >= 0) & (y < h - 1)
    if inside.mean() < 0.95: return cap * 2
    d = dt[y[inside].astype(int), x[inside].astype(int)]
    v = float(np.minimum(d, cap).mean())
    return v - (BETA * cap / 25.0) * min(1.0, s / SMAX[0]) if prior else v


def _grid(pts, dt, th, swap=False, n=(27, 29, 29)):
    h, w = dt.shape
    span = pts.max(0) - pts.min(0); ctr = (pts.max(0) + pts.min(0)) / 2
    c, sn = math.cos(th), math.sin(th)
    best = (1e9, None)
    for frac in np.linspace(0.45, 0.97, n[0]):                      # DNR charts fill most of the sheet
        s = frac * (min(w / span[1], h / span[0]) if swap else min(w / span[0], h / span[1]))
        for fx in np.linspace(0.15, 0.85, n[1]):
            for fy in np.linspace(0.15, 0.85, n[2]):
                tx = fx * w - s * (c * ctr[0] - sn * ctr[1]); ty = fy * h - s * (sn * ctr[0] + c * ctr[1])
                v = cost((s, th, tx, ty), pts[::3], dt)
                if v < best[0]: best = (v, (s, th, tx, ty))
    return best


def register(pts, dt):
    h, w = dt.shape; span = pts.max(0) - pts.min(0)
    cands = []
    for d, sw in ((0, False), (-3, False), (3, False), (90, True), (-90, True), (180, False)):
        SMAX[0] = min(w / span[1], h / span[0]) if sw else min(w / span[0], h / span[1])
        cands.append((_grid(pts, dt, math.radians(d), sw, n=(22, 23, 23)), SMAX[0]))
    best, SMAX[0] = min(cands, key=lambda r: r[0][0])
    x0 = np.array(best[1])
    for cap in (15, 8, 4):                                           # coarse-to-fine refinement
        x0 = minimize(cost, x0, args=(pts, dt, cap), method="Nelder-Mead", options={"xatol": 1e-5, "fatol": 1e-4, "maxiter": 4000}).x
    return x0, cost(x0, pts, dt, 4, prior=False)


def main():
    idx_p = DATA / "charts" / "index.json"
    if not idx_p.exists(): print("no charts"); return
    idx = json.loads(idx_p.read_text())
    out_p = DATA / "charts" / "georef.json"
    out = json.loads(out_p.read_text()) if out_p.exists() else {}
    for dow, files in idx.items():
        rings = outline_rings(dow)
        if not rings: print(f"{dow}: no outline → skip (align by hand in the app)"); continue
        loc, back, cl = to_local(rings, contour_lines(dow))
        # shoreline + DNR depth lines: the whole pattern has to line up, so dense ink elsewhere can't fool it
        pts = resample(loc, 2000)
        for f in files:
            key = pathlib.Path(f).stem
            if out.get(key, {}).get("manual"): continue                   # never overwrite a hand alignment
            dt, scale_f, (W, H) = ink_distance(ROOT / f)
            (s, th, tx, ty), score = register(pts, dt)
            # invert: image px (full res) → local metres → lat/lon, for 3 corners
            c, sn = math.cos(th), math.sin(th)
            def px_to_ll(px, py):
                x, y = px * scale_f - tx, py * scale_f - ty
                mx = (c * x + sn * y) / s; my = (-sn * x + c * y) / s
                return [round(v, 7) for v in back((mx, my))]
            ok = score < 3.1   # calibrated Dec 2026: good fit ≈2.96, wrong fits ≥3.29   # mean px (working res, capped at 4) between DNR shoreline and chart ink
            out[key] = {"tl": px_to_ll(0, 0), "tr": px_to_ll(W, 0), "bl": px_to_ll(0, H), "w": W, "h": H,
                        "score": round(score, 2), "rotDeg": round(math.degrees(th), 1), "ok": ok}
            print(f"{key}: score {score:.2f}px rot {math.degrees(th):.1f}° {'OK' if ok else 'LOW CONFIDENCE'}")
    out_p.write_text(json.dumps(out, indent=1))
    print("wrote", out_p.relative_to(ROOT))


if __name__ == "__main__":
    sys.exit(main())
