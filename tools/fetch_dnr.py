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
LAKEFINDER_SEARCH = "https://maps.dnr.state.mn.us/cgi-bin/lakefinder_json.cgi"   # per-county search → map ids
LAKEMAP_PATTERNS = [  # scanned DNR depth charts; the script tests these and logs which one works
    "https://files.dnr.state.mn.us/lakefind/data/lakemaps/{id}.pdf",
    "https://files.dnr.state.mn.us/lakefind/data/lakemaps/{idl}.pdf",
    "https://files.dnr.state.mn.us/lakefind/data/lakemaps/{id}.PDF",
]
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


def get(url, params=None, raw=False, tries=3, timeout=90):
    if params: url += ("&" if "?" in url else "?") + urllib.parse.urlencode(params)
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
                b = r.read()
                return b if raw else json.loads(b.decode("utf-8", "replace"))
        except Exception as e:
            if i == tries - 1: raise RuntimeError(f"{url} → {e}")
            time.sleep(3 * (i + 1))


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
        with urllib.request.urlopen(req, timeout=30) as r: return r.status == 200 and "pdf" in (r.headers.get("Content-Type") or "pdf").lower()
    except Exception: return False


def lake_charts(chart_dows):
    log("3c) DNR scanned depth charts…")
    maps, sample_logged, pattern = {}, False, None
    for cty in range(1, 88):
        try:
            j = get(LAKEFINDER_SEARCH, {"county": cty}, timeout=60)
        except Exception as e:
            log(f"   ! county {cty}: {e}"); continue
        lakes = j.get("results", j.get("result", j)) if isinstance(j, dict) else j
        if isinstance(lakes, dict): lakes = lakes.get("lakes") or list(lakes.values())
        for lk in lakes or []:
            if not isinstance(lk, dict): continue
            if not sample_logged: log(f"   sample record keys: {list(lk.keys())} → mapid={lk.get('mapid')!r}"); sample_logged = True
            dow = str(lk.get("id") or lk.get("dowNumber") or "").zfill(8)
            ids = lk.get("mapid") or lk.get("mapIds") or []
            if isinstance(ids, str): ids = [ids]
            if dow.strip("0") and ids: maps[dow] = [str(i) for i in ids if i]
        time.sleep(0.2)
    log(f"   {len(maps)} lakes have a scanned chart id")
    if not maps: return
    # figure out the URL pattern once, using a lake we know has a map
    probe_dow, probe_ids = next(iter(maps.items()))
    for pat in LAKEMAP_PATTERNS:
        if _head_ok(pat.format(id=probe_ids[0], idl=probe_ids[0].lower())): pattern = pat; break
    if not pattern:
        log(f"   ! none of the PDF URL patterns worked for map id {probe_ids[0]} — update LAKEMAP_PATTERNS"); write(DATA / "lakemaps.json", {"pattern": None, "ids": maps}); return
    log(f"   chart URL pattern: {pattern}")
    write(DATA / "lakemaps.json", {"pattern": pattern, "ids": maps})
    # render charts for your main lakes to PNG so the app can show them offline (needs pdftoppm / poppler-utils)
    import shutil, subprocess
    if not shutil.which("pdftoppm"): log("   skip PNG render: pdftoppm not installed"); return
    out = DATA / "charts"; out.mkdir(parents=True, exist_ok=True)
    for dow in chart_dows:
        for n, mid in enumerate(maps.get(dow, [])[:4]):
            try:
                pdf = get(pattern.format(id=mid, idl=mid.lower()), raw=True, timeout=120)
                tmp = CACHE / f"{mid}.pdf"; CACHE.mkdir(parents=True, exist_ok=True); tmp.write_bytes(pdf)
                stem = out / f"{dow}-{n}"
                subprocess.run(["pdftoppm", "-png", "-r", "110", "-singlefile", "-scale-to", "2600", str(tmp), str(stem)], check=True)
                log(f"   chart {dow}-{n} ({mid}) → {stem.name}.png {stem.with_suffix('.png').stat().st_size//1024} KB")
            except Exception as e:
                log(f"   ! chart {dow}/{mid}: {e}")
    idx = {}
    for f in sorted(out.glob("*.png")):
        idx.setdefault(f.stem.rsplit("-", 1)[0], []).append(f"data/charts/{f.name}")
    write(out / "index.json", idx)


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
                    if " caught " in fish:  # strip photo caption glued onto the name
                        fish = re.match(r"^([^,]+,\s?\S+)", fish).group(1) if "," in fish else fish.split()[0]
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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--lakes", nargs="*", default=DEFAULT_LAKES, help="DOWs to pull full detail (+ contours) for")
    ap.add_argument("--all-surveys", action="store_true", help="species summary for every surveyed lake (slow)")
    ap.add_argument("--contours", action="store_true", help="DNR depth contours for --lakes (needs geopandas)")
    a = ap.parse_args()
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

    if a.contours: contours(a.lakes, by)
    try:
        lake_charts(a.lakes)
    except Exception as e:
        log(f"   ! charts step failed: {e}")
    for d in species:
        if d in by: by[d]["hasSurvey"] = True
    if idx: write(DATA / "lakes-index.json", sorted(by.values(), key=lambda r: r["name"]))
    if species: write(sp_path, species)
    records()
    red_lake_boundary()
    (DATA / "fetch-log.txt").write_text("\n".join(LOG) + "\n")   # quick stuff done — save progress
    if a.all_surveys:
        todo = [d for d in by if d not in a.lakes]
        log(f"2b) Species summary for {len(todo)} more lakes (throttled)…")
        fails = 0
        for i, d in enumerate(todo):
            rec, err = lake_detail(d, by[d], full=False)
            if rec and rec.get("survey"):
                species[d] = {"d": rec["survey"].get("date"), "s": [[s["code"], num(s["cpue"]), num(s["avgWtLb"])] for s in rec["survey"]["species"]]}
                if rec.get("maxDepthFt"): by[d]["maxDepthFt"] = rec["maxDepthFt"]
            elif err: fails += 1
            if i % 250 == 0: log(f"   {i}/{len(todo)} (failures so far: {fails})")
            if fails > 200 and fails > i * 0.8: log("   ! mostly failing — LakeFinder endpoint may have changed; stopping"); break
            time.sleep(0.4)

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
