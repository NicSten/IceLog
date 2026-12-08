#!/usr/bin/env python3
"""
IceLog data pipeline. Normally runs in the cloud via GitHub Actions (.github/workflows/dnr-data.yml) —
open the repo on your phone → Actions → "DNR data" → Run workflow. It commits the results to data/.
You can also run it on a PC:

  python tools/fetch_dnr.py                         # lake index + species for default lakes + records + boundary
  python tools/fetch_dnr.py --all-surveys           # species/survey for EVERY surveyed lake (~1–1.5 h, throttled)
  python tools/fetch_dnr.py --contours              # + DNR depth contours for --lakes (pip install geopandas pyogrio)
  python tools/fetch_dnr.py --lakes 04003501 48000200 --contours

Outputs (data/):
  lakes-index.json                 every DNR fisheries-surveyed lake: dow, name, county, acres, centroid, maxDepthFt, hasContours
  lakes-species.json               {dow: {d: survey date, s: [[code, cpue, avgWtLb], ...]}}  → map explorer species filter
  lakes/<DOW>.json                 full LakeFinder survey detail for --lakes
  lakes/<DOW>.contours.json        DNR bathymetric contours (GeoJSON)
  records.json                     MN state record fish (certified, historical, catch-and-release)
  boundaries/red-lake-nation.json  Red Lake Reservation polygon (Census TIGERweb) → geofence
  fetch-log.txt                    what worked / what failed (read this if something is missing)

DNR endpoints are public but undocumented; every step fails soft and logs the URL that broke.
DNR lake maps/data: personal use OK; commercial reuse needs the DNR license agreement.
"""
import argparse, html.parser, json, pathlib, re, sys, time, urllib.parse, urllib.request, zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
CACHE = ROOT / "tools" / ".cache"
UA = {"User-Agent": "IceLog/0.4 (personal ice fishing app; github.com/NicSten/IceLog)"}
LOG = []

AGS = "https://enterprise.gisdata.mn.gov/aghost/rest/services/us_mn_state_dnr"
SURVEYED_LAKES = f"{AGS}/env_lakes_surveyed_by_mndnr/MapServer"
LAKEFINDER = "https://maps.dnr.state.mn.us/cgi-bin/lakefinder/detail.cgi?type=lake_survey&id={dow}"  # maps2 host no longer resolves (Dec 2026)
BATHY_REST = f"{AGS}/water_lake_bathymetry/MapServer"   # per-lake query, no giant download
BATHY_BASE = "https://resources.gisdata.mn.gov/pub/gdrs/data/pub/us_mn_state_dnr/water_lake_bathymetry/"
BATHY_ZIPS = [BATHY_BASE + f for f in ("gpkg_water_lake_bathymetry.zip", "fgdb_water_lake_bathymetry.zip", "shp_water_lake_bathymetry.zip")]
LAKEFINDER_SEARCHES = [  # the data job tries these and logs which one answers
    "https://maps1.dnr.state.mn.us/cgi-bin/lakefinder_json.cgi",
    "https://maps2.dnr.state.mn.us/cgi-bin/lakefinder_json.cgi",
    "https://maps.dnr.state.mn.us/cgi-bin/lakefinder/lakefinder_json.cgi",
    "https://maps1.dnr.state.mn.us/cgi-bin/lakefinder/lakefinder_json.cgi",
    "https://maps.dnr.state.mn.us/cgi-bin/lakefinder_json.cgi",
]
LAKEMAP_DIR = "https://files.dnr.state.mn.us/lakefind/data/lakemaps/"   # e.g. b0050010.pdf = map b0050, sheet 01, rev 0 (Leech)
LAKEFINDER_KML = "https://maps.dnr.state.mn.us/cgi-bin/mapserv/lakefinder_kml?mode=nquery&lake={dow}"  # outline + contours as KML
LF_SEARCH = "https://maps.dnr.state.mn.us/cgi-bin/lakefinder/search.cgi"   # what the LakeFinder page uses: mapid + resources.lakeMap
LF_SHOWMAP = "https://www.dnr.state.mn.us/lakefind/showmap.html?downum={dow}"  # lists the exact chart PDFs
TIGER = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_Current/MapServer"
RECORD_PAGES = {
    "certified": "https://www.dnr.state.mn.us/fishing/certified-weight.html",
    "historical": "https://www.dnr.state.mn.us/fishing/non-certified-weight.html",
    "catch-release": "https://www.dnr.state.mn.us/fishing/catch-and-release.html",
}
DEFAULT_LAKES = ["04003501", "48000200", "39000200", "11020300", "11014700", "69037800", "04003000", "82016700", "62007300"]  # + Snail (Ramsey)

SPECIES = {"WAE": "Walleye", "YEP": "Yellow perch", "NOP": "Northern pike", "BLC": "Black crappie", "BLG": "Bluegill", "TLC": "Tullibee (cisco)",
           "WTS": "White sucker", "SMB": "Smallmouth bass", "LMB": "Largemouth bass", "BUB": "Burbot (eelpout)", "MUE": "Muskellunge", "LKT": "Lake trout",
           "RKB": "Rock bass", "PMK": "Pumpkinseed", "HSF": "Hybrid sunfish", "BLB": "Black bullhead", "YEB": "Yellow bullhead", "BRB": "Brown bullhead",
           "WHC": "White crappie", "SAR": "Sauger", "LKS": "Lake sturgeon", "CIS": "Cisco", "LKW": "Lake whitefish", "TME": "Tiger muskie"}


def log(msg):
    print(msg); LOG.append(msg)


def get(url, params=None, raw=False, tries=4, timeout=90):
    if params: url += ("&" if "?" in url else "?") + urllib.parse.urlencode(params)
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
                b = r.read()
                if raw: return b
                j = json.loads(b.decode("utf-8", "replace"))
                if isinstance(j, dict) and isinstance(j.get("error"), dict): raise RuntimeError(f"service error {j['error'].get('code')}: {j['error'].get('message')}")
                return j
        except Exception as e:
            if i == tries - 1: raise RuntimeError(f"{url} → {e}")
            time.sleep(8 * (i + 1))


def write(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, separators=(",", ":")))
    log(f"  wrote {path.relative_to(ROOT)} ({path.stat().st_size/1024:.0f} KB)")


def pick(d, *keys):
    for k in keys:
        for kk in (k, k.upper(), k.lower()):
            if kk in d and d[kk] not in (None, "", " "): return d[kk]
    return None


def num(x):
    try: return float(str(x).replace(",", ""))
    except Exception: return None


# ---------------------------------------------------------------- 1. lake index
def lake_index():
    log("1) Lake index (DNR fisheries-surveyed lakes)…")
    try:
        meta = get(SURVEYED_LAKES, {"f": "json"})
        layer = next((l["id"] for l in meta.get("layers", [])), 0)
        url = f"{SURVEYED_LAKES}/{layer}/query"
        out, offset = {}, 0
        while True:
            page = get(url, {"where": "1=1", "outFields": "*", "returnGeometry": "true", "outSR": 4326, "maxAllowableOffset": 0.002,
                             "resultOffset": offset, "resultRecordCount": 1000, "f": "json"})
            if "error" in page: raise RuntimeError(page["error"])
            feats = page.get("features", [])
            if offset == 0 and feats: log(f"   fields: {', '.join(list(feats[0]['attributes'])[:25])}")
            for f in feats:
                a = f["attributes"]
                dow = str(pick(a, "dowlknum", "fw_id", "dow_num", "dow") or "").split(".")[0].zfill(8)
                if not dow.strip("0"): continue
                g = f.get("geometry") or {}
                pts = [p for r in (g.get("rings") or [])[:1] for p in r] or ([[g["x"], g["y"]]] if "x" in g else [])
                rec = {"dow": dow, "name": pick(a, "pw_basin_name", "lake_name", "sort_name", "name") or "Unnamed",
                       "county": pick(a, "cty_name", "county", "county_name"), "acres": num(pick(a, "acres", "area_acres", "lake_acres")),
                       "lat": round(sum(p[1] for p in pts) / len(pts), 5) if pts else None,
                       "lon": round(sum(p[0] for p in pts) / len(pts), 5) if pts else None}
                out[dow] = {**out.get(dow, {}), **{k: v for k, v in rec.items() if v is not None}}
            if not page.get("exceededTransferLimit") and len(feats) < 1000: break
            offset += len(feats)
        idx = sorted(out.values(), key=lambda r: r["name"])
        log(f"   {len(idx)} lakes")
        return idx
    except Exception as e:
        log(f"   ! lake index failed: {e}")
        old = DATA / "lakes-index.json"
        return json.loads(old.read_text()) if old.exists() else []


# ---------------------------------------------------------------- 2. LakeFinder survey detail
def lake_detail(dow, base, full=True):
    try:
        return _lake_detail(dow, base, full)
    except Exception as e:
        return None, f"parse error: {e}"


def _lake_detail(dow, base, full=True):
    try:
        j = get(LAKEFINDER.format(dow=dow), timeout=45)
    except Exception as e:
        return None, str(e)
    res = j.get("result", j) if isinstance(j, dict) else {}
    surveys = sorted([x for x in (res.get("surveys") or []) if isinstance(x, dict)], key=lambda s: s.get("surveyDate") or "", reverse=True)
    s0 = surveys[0] if surveys else {}
    best = {}
    for c in s0.get("fishCatchSummaries", []) or []:
        code = c.get("species")
        gear = (c.get("gear") or "").lower()
        if not code or "seining" in gear or "electrofish" in gear and code not in SPECIES: continue
        if code not in SPECIES: continue  # minnows/forage (RVS, SPO, EMS…) — not useful for anglers
        row = {"code": code, "name": SPECIES.get(code, code), "gear": c.get("gear"), "cpue": c.get("CPUE"),
               "avgWtLb": c.get("averageWeight"), "normal": c.get("quartileCount"), "total": c.get("totalCatch")}
        prefer = ("gill" in gear) if code in ("WAE", "YEP", "NOP", "TLC", "SAR", "MUE", "BUB") else ("trap" in gear)
        if code not in best or prefer: best[code] = row
    species = sorted(best.values(), key=lambda x: -(num(x["cpue"]) or 0))
    rec = {"dow": dow, "name": res.get("lakeName") or base.get("name"), "county": res.get("county") or res.get("countyName") or base.get("county"),
           "acres": num(res.get("areaAcres")) or base.get("acres"), "maxDepthFt": num(res.get("maxDepthFeet") or res.get("maxDepth")),
           "meanDepthFt": num(res.get("meanDepthFeet")), "littoralAcres": num(res.get("littoralAcres")), "shoreMi": num(res.get("shoreLengthMiles")),
           "clarityFt": num(res.get("waterClarity")) if not isinstance(res.get("waterClarity"), (list, dict)) else None, "lat": base.get("lat"), "lon": base.get("lon"), "source": "dnr", "fetchedAt": time.strftime("%Y-%m-%d"),
           "survey": {"date": s0.get("surveyDate"), "type": s0.get("surveyType"), "species": species} if s0 else None,
           "links": {"lakefinder": f"https://www.dnr.state.mn.us/lakefind/lake.html?id={dow}"}}
    if full: rec["raw"] = res
    return rec, None


# ---------------------------------------------------------------- 3. bathymetric contours
def contours_rest(dows, index_by_dow):
    """Query the DNR bathymetry map service per lake — small, fast, no geopandas. Returns True if it worked."""
    log("3) DNR bathymetric contours (map service)…")
    try:
        meta = get(BATHY_REST, {"f": "json"})
        layers = meta.get("layers", [])
        cl = next(l for l in layers if "contour" in l["name"].lower())
        ol = next((l for l in layers if "outline" in l["name"].lower()), None)
        fields = [f["name"] for f in get(f"{BATHY_REST}/{cl['id']}", {"f": "json"}).get("fields", [])]
        dowf = next(f for f in fields if f.lower() in ("dowlknum", "dow", "dow_num", "dow_nbr", "lake_id"))
        depf = next(f for f in fields if f.lower() in ("abs_depth", "depth", "contour", "depth_ft"))
        log(f"   layer '{cl['name']}' fields: dow={dowf} depth={depf}")
        if ol:  # which lakes have a depth map at all → hasContours flag for the explorer
            ofields = [f["name"] for f in get(f"{BATHY_REST}/{ol['id']}", {"f": "json"}).get("fields", [])]
            odow = next((f for f in ofields if f.lower() == dowf.lower()), dowf)
            d = get(f"{BATHY_REST}/{ol['id']}/query", {"where": "1=1", "outFields": odow, "returnGeometry": "false", "returnDistinctValues": "true", "f": "json"})
            have = {str(f["attributes"][odow]).split(".")[0].zfill(8) for f in d.get("features", [])}
            for x in have:
                if x in index_by_dow: index_by_dow[x]["hasContours"] = True
            log(f"   depth maps exist for {len(have)} lakes")
        for dow in dows:
            if (DATA / "lakes" / f"{dow}.contours.json").exists() and not REFRESH[0]: continue   # already saved
            feats, off = [], 0
            while True:
                q = get(f"{BATHY_REST}/{cl['id']}/query", {"where": f"{dowf}='{dow}' OR {dowf}='{dow.lstrip('0')}'", "outFields": depf, "outSR": 4326,
                         "maxAllowableOffset": 0.00003, "resultOffset": off, "resultRecordCount": 2000, "f": "geojson"})
                if "error" in q:  # numeric DOW field
                    q = get(f"{BATHY_REST}/{cl['id']}/query", {"where": f"{dowf}={int(dow)}", "outFields": depf, "outSR": 4326,
                             "maxAllowableOffset": 0.00003, "resultOffset": off, "resultRecordCount": 2000, "f": "geojson"})
                fs = q.get("features", []); feats += fs
                if len(fs) < 2000: break
                off += len(fs)
            if not feats:
                log(f"   {dow}: no DNR contours (normal for big shallow lakes like Upper Red → use the drilled-hole depth map)"); continue
            for f in feats:
                v = f["properties"].pop(depf, None); f["properties"] = {"depth": abs(num(v) or 0)}
            write(DATA / "lakes" / f"{dow}.contours.json", {"type": "FeatureCollection", "features": feats})
            if dow in index_by_dow: index_by_dow[dow]["hasContours"] = True
            if ol:
                o = get(f"{BATHY_REST}/{ol['id']}/query", {"where": f"{dowf}='{dow}'", "outFields": "island", "outSR": 4326, "maxAllowableOffset": 0.00003, "f": "geojson"})
                if o.get("features"): write(DATA / "lakes" / f"{dow}.outline.json", o)
        return True
    except Exception as e:
        log(f"   ! map service contours failed ({e}) — trying the bulk download")
        return False


def contours(dows, index_by_dow):
    if contours_rest(dows, index_by_dow): return
    log("3b) DNR bathymetric contours (bulk download)…")
    try:
        import geopandas as gpd, pyogrio
    except ImportError:
        log("   skip: pip install geopandas pyogrio"); return
    CACHE.mkdir(parents=True, exist_ok=True)
    src = None
    for u in BATHY_ZIPS:
        f = CACHE / u.rsplit("/", 1)[1]
        if not f.exists():
            try:
                log(f"   downloading {u} …"); f.write_bytes(get(u, raw=True, timeout=900))
            except Exception as e:
                log(f"   ! {e}"); continue
        src = f; break
    if not src:
        log("   ! no bathymetry download worked — find the current link at gis.data.mn.gov (search 'Lake Bathymetric') and update BATHY_ZIPS"); return
    ex = CACHE / src.stem
    if not ex.exists(): zipfile.ZipFile(src).extractall(ex)
    cand = [p for p in ex.rglob("*") if p.suffix.lower() in (".gpkg", ".gdb", ".shp")]
    path, layer = None, None
    for p in cand:
        for name, _ in pyogrio.list_layers(p):
            if "contour" in name.lower() or "contour" in p.stem.lower():
                path, layer = p, name; break
        if path: break
    if not path:
        log(f"   ! no contour layer found in {src.name}: {[str(c.name) for c in cand]}"); return
    gdf = gpd.read_file(path, layer=layer)
    log(f"   {layer}: {len(gdf)} contour lines, columns {list(gdf.columns)}")
    dowcol = next((c for c in gdf.columns if c.lower() in ("dowlknum", "dow", "dow_num", "lake_id", "dow_nbr")), None)
    depcol = next((c for c in gdf.columns if c.lower() in ("depth", "abs_depth", "contour", "depth_ft")), None)
    if not dowcol or not depcol:
        log(f"   ! can't find DOW/depth columns in {list(gdf.columns)}"); return
    gdf["_dow"] = gdf[dowcol].astype(str).str.split(".").str[0].str.zfill(8)
    have = set(gdf["_dow"].unique())
    for d in have:
        if d in index_by_dow: index_by_dow[d]["hasContours"] = True
    log(f"   contours exist for {len(have)} lakes")
    for dow in dows:
        sub = gdf[gdf["_dow"] == dow]
        if sub.empty:
            log(f"   {dow}: no DNR contours (normal for big shallow lakes like Upper Red → use the drilled-hole depth map)"); continue
        sub = sub.to_crs(4326)
        sub["geometry"] = sub.geometry.simplify(0.00003)
        out = sub[[depcol, "geometry"]].rename(columns={depcol: "depth"})
        out["depth"] = out["depth"].abs()
        write(DATA / "lakes" / f"{dow}.contours.json", json.loads(out.to_json()))


# ---------------------------------------------------------------- 3c. scanned DNR depth charts (the LakeFinder "Lake depth map" PDFs)
def _head_ok(url):
    try:
        req = urllib.request.Request(url, headers=UA, method="HEAD")
        with urllib.request.urlopen(req, timeout=30) as r: return r.status == 200
    except Exception: return False


def _chart_files(mid):
    """map id → list of PDF URLs. Ids may already be full names (b0050010) or bare (b0050 → try sheets/revisions)."""
    mid = str(mid).strip().lower().replace(".pdf", "")
    if len(mid) >= 8:
        for cand in [mid] + [mid[:7] + str(r) for r in range(5, -1, -1) if str(r) != mid[7]]:
            if _head_ok(LAKEMAP_DIR + cand + ".pdf"): return [LAKEMAP_DIR + cand + ".pdf"]
        return []
    found = []
    for sheet in range(1, 5):
        hit = None
        for rev in range(5, -1, -1):  # newest revision first
            u = f"{LAKEMAP_DIR}{mid}{sheet:02d}{rev}.pdf"
            if _head_ok(u): hit = u; break
        if not hit: break
        found.append(hit)
    return found


def _search(endpoint, params):
    j = get(endpoint, params, timeout=60, tries=2)
    lakes = j.get("results", j.get("result", j)) if isinstance(j, dict) else j
    if isinstance(lakes, dict): lakes = lakes.get("lakes") or [v for v in lakes.values() if isinstance(v, dict)]
    return [x for x in (lakes or []) if isinstance(x, dict)]


def lf_lake(dow):
    """LakeFinder's own lookup (JSONP) → dict with mapid list + resources.lakeMap flag."""
    b = get(LF_SEARCH, {"context": "desktop", "id": dow, "callback": "foo"}, raw=True, timeout=40).decode("utf-8", "replace")
    m = re.search(r"^\s*\w+\((.*)\)\s*;?\s*$", b, re.S)
    j = json.loads(m.group(1) if m else b)
    r = j.get("results") or []
    return r[0] if r else {}


def lf_chart_files(dow):
    """Exact chart PDFs from LakeFinder's depth-map page; newest revision per sheet."""
    html_ = get(LF_SHOWMAP.format(dow=dow), raw=True, timeout=60).decode("utf-8", "replace")
    names = sorted(set(re.findall(r"lakemaps/([a-z]\d{4})(\d{2})(\d)\.pdf", html_, re.I)))
    best = {}
    for mid, sheet, rev in names:
        k = (mid.lower(), sheet)
        if k not in best or rev > best[k]: best[k] = rev
    return [f"{LAKEMAP_DIR}{mid}{sheet}{rev}.pdf" for (mid, sheet), rev in sorted(best.items())]


REFRESH, SAVE_HOOK = [False], [None]


def chart_links(dows, existing):
    """Fill existing[dow] = [pdf urls] for lakes that LakeFinder says have a depth map."""
    n = 0
    for i, dow in enumerate(dows):
        if dow in existing and not REFRESH[0]: continue      # already looked up (even if "no map") — saved, don't ask again
        try:
            lk = lf_lake(dow)
            if not (lk.get("resources") or {}).get("lakeMap"): existing[dow] = []; continue
            existing[dow] = lf_chart_files(dow)
            if not existing[dow] and lk.get("mapid"):  # page parse failed → guess sheet 01 rev 0
                existing[dow] = [f"{LAKEMAP_DIR}{str(m).lower()}010.pdf" for m in lk["mapid"]]
            n += 1
        except Exception as e:
            if i < 5: log(f"   ! {dow}: {str(e)[-100:]}")
        if i % 250 == 0 and i:
            log(f"   chart links {i}/{len(dows)} …")
            if SAVE_HOOK[0]: SAVE_HOOK[0]()                    # checkpoint so a cancelled run keeps its progress
        time.sleep(0.25)
    return n


KNOWN_CHARTS = {"11020300": ["b0050"]}   # Leech (DNR link b0050010.pdf) — not in the bathymetry table


def lake_charts(chart_dows, index_by_dow=None):
    """DOW → scanned chart PDFs via the bathymetry service's 'Mapdates' table (dowlknum, mapid, filename like '#AITK\\C1748012.TIF#')."""
    log("3c) DNR scanned depth charts…")
    ids, off = {}, 0
    try:
        while True:
            j = get(f"{BATHY_REST}/4/query", {"where": "1=1", "outFields": "dowlknum,mapid,filename", "resultOffset": off, "resultRecordCount": 2000, "f": "json"})
            fs = j.get("features", [])
            for f in fs:
                a = f["attributes"]; dow = str(a.get("dowlknum") or "").zfill(8)
                if index_by_dow is not None and dow in index_by_dow: index_by_dow[dow]["hasContours"] = True
                fn = (a.get("filename") or "").strip("#").replace("\\", "/").rsplit("/", 1)[-1]
                m = re.match(r"([A-Za-z]\d{4}\d{3})\.(tif|pdf)", fn, re.I)
                name = m.group(1).lower() if m else ((a.get("mapid") or "").lower() or None)
                if dow.strip("0") and name: ids.setdefault(dow, []).append(name) if name not in ids.get(dow, []) else None
            if len(fs) < 2000 and not j.get("exceededTransferLimit"): break
            off += len(fs)
    except Exception as e:
        log(f"   ! chart table query failed: {e}")
    for d, v in KNOWN_CHARTS.items(): ids.setdefault(d, v)
    log(f"   {len(ids)} lakes have a scanned DNR chart id")
    if not ids: return
    out = DATA / "charts"; out.mkdir(parents=True, exist_ok=True)
    old = DATA / "lakemaps.json"
    urls = (json.loads(old.read_text()).get("urls") or {}) if old.exists() else {}
    for dow in chart_dows:
        if REFRESH[0] or not urls.get(dow): urls.pop(dow, None)   # main lakes: retry if we have nothing yet
    chart_links(chart_dows, urls)
    for dow in chart_dows:
        if not urls.get(dow):                                 # LakeFinder had nothing → bathymetry-table id fallback
            urls[dow] = [u for mid in ids.get(dow, [])[:3] for u in _chart_files(mid)]
        log(f"   {dow}: {[u.rsplit('/', 1)[1] for u in urls[dow]] or 'no DNR depth map'}")
    write(DATA / "lakemaps.json", {"dir": LAKEMAP_DIR, "ids": ids, "urls": urls})
    import shutil, subprocess
    if not shutil.which("pdftoppm"): log("   skip PNG render: pdftoppm not installed"); return
    for dow, us in urls.items():
        if dow not in chart_dows: continue
        for n, u in enumerate(us[:6]):
            if (out / f"{dow}-{n}.png").exists() and not REFRESH[0]: continue                   # already rendered
            try:
                tmp = CACHE / u.rsplit("/", 1)[1]; CACHE.mkdir(parents=True, exist_ok=True); tmp.write_bytes(get(u, raw=True, timeout=180))
                stem = out / f"{dow}-{n}"
                subprocess.run(["pdftoppm", "-png", "-r", "120", "-singlefile", "-scale-to", "2600", str(tmp), str(stem)], check=True)
                log(f"   chart {dow}-{n} → {stem.name}.png {stem.with_suffix('.png').stat().st_size//1024} KB")
            except Exception as e:
                log(f"   ! chart {u}: {e}")
    idx = {}
    for f in sorted(out.glob("*.png")): idx.setdefault(f.stem.rsplit("-", 1)[0], []).append(f"data/charts/{f.name}")
    write(out / "index.json", idx)


# ---------------------------------------------------------------- 3d. contour fallback: LakeFinder KML (mapserver)
def contours_kml(dows):
    import xml.etree.ElementTree as ET
    log("3d) Contour fallback via LakeFinder KML…")
    ns = {"k": "http://www.opengis.net/kml/2.2"}
    for dow in dows:
        if (DATA / "lakes" / f"{dow}.contours.json").exists(): continue
        try:
            root = ET.fromstring(get(LAKEFINDER_KML.format(dow=dow), raw=True, timeout=120))
        except Exception as e:
            log(f"   ! {dow}: {str(e)[-80:]}"); continue
        lines, outline = [], []
        for pm in root.iter("{http://www.opengis.net/kml/2.2}Placemark"):
            name = (pm.findtext("k:name", default="", namespaces=ns) or "").strip()
            for ls in pm.iter("{http://www.opengis.net/kml/2.2}LineString"):
                m = re.match(r"(\d+)\s*ft", name)
                coords = [[float(a) for a in c.split(",")[:2]] for c in (ls.findtext("k:coordinates", default="", namespaces=ns) or "").split()]
                if m and len(coords) > 1: lines.append({"type": "Feature", "properties": {"depth": int(m.group(1))}, "geometry": {"type": "LineString", "coordinates": coords}})
            for pg in pm.iter("{http://www.opengis.net/kml/2.2}Polygon"):
                ring = [[float(a) for a in c.split(",")[:2]] for c in (pg.findtext(".//k:coordinates", default="", namespaces=ns) or "").split()]
                if len(ring) > 3: outline.append({"type": "Feature", "properties": {}, "geometry": {"type": "Polygon", "coordinates": [ring]}})
        if lines: write(DATA / "lakes" / f"{dow}.contours.json", {"type": "FeatureCollection", "features": lines})
        if outline and not (DATA / "lakes" / f"{dow}.outline.json").exists(): write(DATA / "lakes" / f"{dow}.outline.json", {"type": "FeatureCollection", "features": outline})
        log(f"   {dow}: {len(lines)} contour lines, {len(outline)} outline polygons")


# ---------------------------------------------------------------- 4. state records
class _Tables(html.parser.HTMLParser):
    def __init__(self):
        super().__init__(); self.tables, self.row, self.cell, self.inc = [], None, "", False
    def handle_starttag(self, t, a):
        if t == "table": self.tables.append([])
        elif t == "tr" and self.tables: self.row = []
        elif t in ("td", "th") and self.row is not None: self.inc, self.cell = True, ""
    def handle_endtag(self, t):
        if t in ("td", "th") and self.inc: self.row.append(re.sub(r"\s+", " ", self.cell).strip()); self.inc = False
        elif t == "tr" and self.row is not None:
            if self.row: self.tables[-1].append(self.row)
            self.row = None
    def handle_data(self, d):
        if self.inc: self.cell += d


def records():
    log("4) State record fish…")
    out = []
    for cat, url in RECORD_PAGES.items():
        try:
            p = _Tables(); p.feed(get(url, raw=True).decode("utf-8", "replace"))
            for tbl in p.tables:
                if len(tbl) < 2: continue
                hdr = [h.lower() for h in tbl[0]]
                for r in tbl[1:]:
                    row = dict(zip(hdr, r))
                    fish = row.get("fish") or row.get("species")
                    if not fish: continue
                    if " caught " in fish:  # strip photo caption glued onto the name ("Bass, Rock Rock bass caught …")
                        words, keep, seen = fish.split(" caught ")[0].split(), [], set()
                        for w in words:
                            k = w.strip(",").lower()
                            if k in seen: break
                            seen.add(k); keep.append(w)
                        fish = " ".join(keep).rstrip(",")
                    if "," in fish and " x " not in fish:  # "Pike, Northern" → "Northern pike"
                        a_, b_ = [x.strip() for x in fish.split(",", 1)]
                        if b_ and " " not in a_: fish = f"{b_} {a_.lower()}"
                    if not (num(row.get("lbs.")) or num(row.get("inches") or row.get("length 1") or row.get("length"))): continue  # open record
                    out.append({"category": cat, "fish": fish, "lbs": num(row.get("lbs.")), "oz": num(row.get("oz.")),
                                "inches": num(row.get("inches") or row.get("length 1") or row.get("length")),
                                "place": row.get("place caught"), "county": row.get("county"), "date": row.get("caught")})
            log(f"   {cat}: ok")
        except Exception as e:
            log(f"   ! {cat}: {e}")
    if out: write(DATA / "records.json", out)


# ---------------------------------------------------------------- 5. Red Lake Nation boundary
def red_lake_boundary():
    log("5) Red Lake Reservation boundary (Census TIGERweb)…")
    try:
        meta = get(TIGER, {"f": "json"})
        lid = next(l["id"] for l in meta["layers"] if "Federal American Indian Reservations" in l["name"])
        fc = get(f"{TIGER}/{lid}/query", {"where": "NAME LIKE 'Red Lake%'", "outFields": "NAME,GEOID", "outSR": 4326, "f": "geojson"})
        if not fc.get("features"): raise RuntimeError("no features")
        fc["properties"] = {"note": "Census TIGER reservation boundary — verify against DNR Upper Red Lake map and posted markers."}
        write(DATA / "boundaries" / "red-lake-nation.json", fc)
    except Exception as e:
        log(f"   ! boundary fetch failed: {e}")


# ---------------------------------------------------------------- 6. Public water access sites
ACCESS = f"{AGS}/struc_water_access_sites/MapServer/0/query"

def access_sites():
    """Every DNR-listed public water access (~3,000) → data/access.json, matched to lakes by location in the app
    (the layer's lake ID is often blank — Upper Red's accesses have none)."""
    log("6) Public water access sites…")
    try:
        rows, offset = [], 0
        fields = ["access_name", "launch_type", "administrator", "lake_name", "trailer_parking_spaces_non_ada", "alerts"]
        while True:
            page = get(ACCESS, {"where": "1=1", "outFields": ",".join(fields), "returnGeometry": "true", "outSR": 4326,
                                "resultOffset": offset, "resultRecordCount": 2000, "f": "json"})
            if "error" in page: raise RuntimeError(page["error"])
            feats = page.get("features", [])
            for f in feats:
                a, g = f["attributes"], f.get("geometry") or {}
                if "x" not in g: continue
                rows.append([round(g["y"], 5), round(g["x"], 5), (a.get("access_name") or "Public access").strip(), a.get("launch_type"),
                             a.get("administrator"), a.get("lake_name"), a.get("trailer_parking_spaces_non_ada") or 0, a.get("alerts")])
            if not page.get("exceededTransferLimit") and len(feats) < 2000: break
            offset += len(feats)
        if not rows: raise RuntimeError("no features")
        write(DATA / "access.json", {"source": "MN DNR Water Access Sites", "fields": ["lat", "lon", "name", "launch", "admin", "lake", "trailer", "alerts"], "rows": rows})
        log(f"   {len(rows)} access sites")
    except Exception as e:
        log(f"   ! access sites failed: {e}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--lakes", nargs="*", default=DEFAULT_LAKES, help="DOWs to pull full detail (+ contours) for")
    ap.add_argument("--all-surveys", action="store_true", help="species summary for every surveyed lake (slow)")
    ap.add_argument("--contours", action="store_true", help="DNR depth contours for --lakes (needs geopandas)")
    ap.add_argument("--refresh", action="store_true", help="re-download everything instead of only what's missing")
    ap.add_argument("--max-age", type=int, default=365, help="re-check a lake's survey after this many days (default 365)")
    a = ap.parse_args()
    REFRESH[0] = a.refresh
    t0 = time.time()
    log(f"IceLog DNR fetch — {time.strftime('%Y-%m-%d %H:%M UTC', time.gmtime())}")

    idx = lake_index()
    by = {r["dow"]: r for r in idx}
    sp_path = DATA / "lakes-species.json"
    species = json.loads(sp_path.read_text()) if sp_path.exists() else {}

    log(f"2) Survey detail for {len(a.lakes)} lake(s)…")
    for d in a.lakes:
        rec, err = lake_detail(d, by.get(d, {}), full=True)
        if not rec: log(f"   ! {d}: {err}"); continue
        write(DATA / "lakes" / f"{d}.json", rec)
        species[d] = {"d": (rec["survey"] or {}).get("date"), "s": [[s["code"], num(s["cpue"]), num(s["avgWtLb"])] for s in (rec["survey"] or {}).get("species", [])]}
        if d in by and rec.get("maxDepthFt"): by[d]["maxDepthFt"] = rec["maxDepthFt"]

    if a.contours:
        contours(a.lakes, by)
        try:
            contours_kml(a.lakes)
        except Exception as e:
            log(f"   ! KML fallback failed: {e}")
    try:
        lake_charts(a.lakes, by)
    except Exception as e:
        log(f"   ! charts step failed: {e}")
    for d in species:
        if d in by: by[d]["hasSurvey"] = True
    if idx: write(DATA / "lakes-index.json", sorted(by.values(), key=lambda r: r["name"]))
    if species: write(sp_path, species)
    records()
    red_lake_boundary()
    access_sites()
    (DATA / "fetch-log.txt").write_text("\n".join(LOG) + "\n")   # quick stuff done — save progress
    if a.all_surveys:
        # incremental: skip lakes already saved in data/lakes-species.json unless older than --max-age days
        cutoff = time.time() - a.max_age * 86400
        todo = [d for d in by if d not in a.lakes and (a.refresh or d not in species or species[d].get("t", time.time()) < cutoff)]
        log(f"   {len(by) - len(todo)} lakes already saved — skipping them")
        log(f"2b) Species summary for {len(todo)} more lakes (throttled)…")
        fails = 0
        for i, d in enumerate(todo):
            rec, err = lake_detail(d, by[d], full=False)
            if rec and rec.get("survey"):
                species[d] = {"d": rec["survey"].get("date"), "t": int(time.time()), "s": [[s["code"], num(s["cpue"]), num(s["avgWtLb"])] for s in rec["survey"]["species"]]}
            elif rec:
                species[d] = {"d": None, "t": int(time.time()), "s": []}   # remember "no survey" so we don't ask again
                if rec.get("maxDepthFt"): by[d]["maxDepthFt"] = rec["maxDepthFt"]
            elif err: fails += 1
            if i % 250 == 0: log(f"   {i}/{len(todo)} (failures so far: {fails})")
            if fails > 200 and fails > i * 0.8: log("   ! mostly failing — LakeFinder endpoint may have changed; stopping"); break
            time.sleep(0.4)

    if a.all_surveys:
        log("2c) Chart links for every lake (LakeFinder)…")
        lm = DATA / "lakemaps.json"
        cur = json.loads(lm.read_text()) if lm.exists() else {"dir": LAKEMAP_DIR, "ids": {}, "urls": {}}
        cur.setdefault("urls", {})
        SAVE_HOOK[0] = lambda: lm.write_text(json.dumps(cur, separators=(",", ":")))
        n = chart_links(list(by), cur["urls"])
        have = sum(1 for v in cur["urls"].values() if v)
        log(f"   {have} lakes have DNR depth-map PDFs ({n} looked up this run)")
        for d, v in cur["urls"].items():
            if v and d in by: by[d]["hasChart"] = True
        write(lm, cur)
    if a.all_surveys:
        for d in species:
            if d in by: by[d]["hasSurvey"] = True
        if idx: write(DATA / "lakes-index.json", sorted(by.values(), key=lambda r: r["name"]))
        if species: write(sp_path, species)
    log(f"Done in {(time.time()-t0)/60:.1f} min.")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        import traceback; log("CRASH: " + traceback.format_exc()); raise
    finally:
        DATA.mkdir(exist_ok=True); (DATA / "fetch-log.txt").write_text("\n".join(LOG) + "\n")
