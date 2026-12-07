#!/usr/bin/env python3
"""
IceLog data pipeline — run on your PC (needs internet), commit the output, push to GitHub Pages.
The phone then has everything offline. Re-run a few times a season (surveys/regs update).

  python tools/fetch_dnr.py                       # lake index + Upper Red detail + Red Lake Nation boundary
  python tools/fetch_dnr.py --lakes 04003501 48000200 --contours
  python tools/fetch_dnr.py --all-surveys         # survey detail for EVERY surveyed lake (slow, ~4,500 requests, throttled)

Outputs (all under data/):
  lakes-index.json                 every DNR fisheries-surveyed lake: dow, name, county, acres, centroid
  lakes/<DOW>.json                 LakeFinder survey detail: CPUE + avg size per species, survey date, raw payload
  lakes/<DOW>.contours.json        DNR bathymetric contours (GeoJSON, ~1,900 lakes have them)   [--contours, needs geopandas]
  boundaries/red-lake-nation.json  Red Lake Reservation polygon from Census TIGERweb → app geofence

Stdlib only, except --contours (pip install geopandas pyogrio).
NOTE: DNR endpoints are undocumented/public web services and can change. Each step fails soft and tells you which URL broke.
DNR data license: personal use is fine; commercial reuse requires the DNR license agreement.
"""
import argparse, json, math, pathlib, sys, time, urllib.parse, urllib.request, zipfile, io

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
UA = {"User-Agent": "IceLog/0.2 (personal ice fishing app)"}

AGS = "https://enterprise.gisdata.mn.gov/aghost/rest/services/us_mn_state_dnr"
SURVEYED_LAKES = f"{AGS}/env_lakes_surveyed_by_mndnr/MapServer"
LAKEFINDER = "https://maps2.dnr.state.mn.us/cgi-bin/lakefinder/detail.cgi?type=lake_survey&id={dow}"
BATHY_ZIPS = [  # Minnesota Geospatial Commons "Lake Bathymetric Outlines, Contours, and DEM"
    "https://resources.gisdata.mn.gov/pub/gdrs/data/pub/us_mn_state_dnr/water_lake_bathymetry/gpkg_water_lake_bathymetry.zip",
    "https://resources.gisdata.mn.gov/pub/gdrs/data/pub/us_mn_state_dnr/water_lake_bathymetry/shp_water_lake_bathymetry.zip",
]
TIGER = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_Current/MapServer"

SPECIES = {"WAE": "Walleye", "YEP": "Yellow perch", "NOP": "Northern pike", "BLC": "Black crappie", "BLG": "Bluegill", "TLC": "Tullibee (cisco)",
           "WTS": "White sucker", "SMB": "Smallmouth bass", "LMB": "Largemouth bass", "BUB": "Burbot (eelpout)", "MUE": "Muskellunge", "LKT": "Lake trout",
           "RKB": "Rock bass", "PMK": "Pumpkinseed", "HSF": "Hybrid sunfish", "BLB": "Black bullhead", "YEB": "Yellow bullhead", "BRB": "Brown bullhead",
           "WHC": "White crappie", "SAR": "Sauger", "LKS": "Lake sturgeon", "CIS": "Cisco"}


def get(url, params=None, raw=False, tries=3):
    if params: url += ("&" if "?" in url else "?") + urllib.parse.urlencode(params)
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                b = r.read()
                return b if raw else json.loads(b.decode("utf-8", "replace"))
        except Exception as e:
            if i == tries - 1: raise RuntimeError(f"{url} → {e}")
            time.sleep(2 * (i + 1))


def write(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, separators=(",", ":")))
    print(f"  wrote {path.relative_to(ROOT)} ({path.stat().st_size/1024:.0f} KB)")


def pick(d, *keys):
    for k in keys:
        for kk in (k, k.upper(), k.lower()):
            if kk in d and d[kk] not in (None, ""): return d[kk]
    return None


def centroid(geom):
    rings = geom.get("rings") or []
    pts = [p for r in rings[:1] for p in r]
    if not pts: return None, None
    return round(sum(p[1] for p in pts) / len(pts), 5), round(sum(p[0] for p in pts) / len(pts), 5)


# ---------------------------------------------------------------- 1. lake index
def lake_index():
    print("1) Lake index (DNR fisheries-surveyed lakes)…")
    meta = get(SURVEYED_LAKES, {"f": "json"})
    layer = next((l["id"] for l in meta.get("layers", [])), 0)
    url = f"{SURVEYED_LAKES}/{layer}/query"
    out, offset = {}, 0
    while True:
        page = get(url, {"where": "1=1", "outFields": "*", "returnGeometry": "true", "outSR": 4326, "maxAllowableOffset": 0.002,
                         "resultOffset": offset, "resultRecordCount": 1000, "f": "json"})
        feats = page.get("features", [])
        for f in feats:
            a = f["attributes"]
            dow = str(pick(a, "dowlknum", "fw_id", "dow_num", "dow") or "").zfill(8)
            if not dow.strip("0"): continue
            lat, lon = centroid(f.get("geometry") or {})
            rec = {"dow": dow, "name": pick(a, "pw_basin_name", "lake_name", "sort_name", "name") or "Unnamed",
                   "county": pick(a, "cty_name", "county"), "acres": pick(a, "acres", "area_acres"), "lat": lat, "lon": lon,
                   "lastSurvey": pick(a, "max_date", "srv_date"), "hasSurvey": True}
            out[dow] = {**out.get(dow, {}), **{k: v for k, v in rec.items() if v is not None}}
        print(f"   {len(out)} lakes…", end="\r")
        if not page.get("exceededTransferLimit") and len(feats) < 1000: break
        offset += len(feats)
    idx = sorted(out.values(), key=lambda r: r["name"])
    write(DATA / "lakes-index.json", idx)
    return idx


# ---------------------------------------------------------------- 2. LakeFinder survey detail
def lake_detail(dow, index_by_dow):
    try:
        j = get(LAKEFINDER.format(dow=dow))
    except Exception as e:
        print(f"   ! {dow}: {e}"); return None
    res = j.get("result", j)
    surveys = sorted(res.get("surveys", []) or [], key=lambda s: s.get("surveyDate", ""), reverse=True)
    s0 = surveys[0] if surveys else {}
    species = []
    for c in s0.get("fishCatchSummaries", []) or []:
        code = c.get("species")
        if not code: continue
        species.append({"code": code, "name": SPECIES.get(code, code), "gear": c.get("gear"), "cpue": c.get("CPUE"),
                        "avgWtLb": c.get("averageWeight"), "normal": c.get("quartileCount"), "total": c.get("totalCatch")})
    # keep the most useful gear per species (gill net for walleye/perch/pike, trap net for panfish)
    best = {}
    for sp in species:
        if sp["code"] not in best or (sp.get("gear") or "").lower().startswith("standard gill"): best[sp["code"]] = sp
    base = index_by_dow.get(dow, {})
    rec = {"dow": dow, "name": res.get("lakeName") or base.get("name"), "county": res.get("countyName") or base.get("county"),
           "acres": res.get("areaAcres") or base.get("acres"), "maxDepthFt": res.get("maxDepth") or res.get("maxDepthFt"),
           "lat": base.get("lat"), "lon": base.get("lon"), "source": "dnr", "fetchedAt": time.strftime("%Y-%m-%d"),
           "survey": {"date": s0.get("surveyDate"), "type": s0.get("surveyType"), "species": sorted(best.values(), key=lambda x: -float(x["cpue"] or 0))} if s0 else None,
           "links": {"lakefinder": f"https://www.dnr.state.mn.us/lakefind/lake.html?id={dow}"},
           "raw": res}
    write(DATA / "lakes" / f"{dow}.json", rec)
    return rec


# ---------------------------------------------------------------- 3. bathymetric contours (optional)
def contours(dows):
    print("3) DNR bathymetric contours…")
    try:
        import geopandas as gpd
    except ImportError:
        print("   skip: pip install geopandas pyogrio  (contours are optional)"); return
    cache = ROOT / "tools" / ".cache"; cache.mkdir(parents=True, exist_ok=True)
    src = None
    for u in BATHY_ZIPS:
        f = cache / u.rsplit("/", 1)[1]
        if not f.exists():
            try: print(f"   downloading {u} (large, one time)…"); f.write_bytes(get(u, raw=True))
            except Exception as e: print(f"   ! {e}"); continue
        src = f; break
    if not src: print("   ! could not download bathymetry; check https://gisdata.mn.gov/dataset/water-lake-bathymetry"); return
    import fiona
    layers = fiona.listlayers(f"zip://{src}") if src.suffix == ".zip" else fiona.listlayers(src)
    lyr = next((l for l in layers if "contour" in l.lower()), None)
    gdf = gpd.read_file(f"zip://{src}", layer=lyr)
    dowcol = next(c for c in gdf.columns if c.lower() in ("dowlknum", "dow", "dow_num", "lake_id"))
    depcol = next(c for c in gdf.columns if c.lower() in ("depth", "abs_depth", "contour"))
    for dow in dows:
        sub = gdf[gdf[dowcol].astype(str).str.zfill(8) == dow]
        if sub.empty:
            print(f"   {dow}: no DNR contours for this lake (common for big shallow lakes like Upper Red → use your drilled-hole depth map)"); continue
        sub = sub.to_crs(4326); sub["geometry"] = sub.geometry.simplify(0.00003)
        fc = json.loads(sub[[depcol, "geometry"]].rename(columns={depcol: "depth"}).to_json())
        write(DATA / "lakes" / f"{dow}.contours.json", fc)


# ---------------------------------------------------------------- 4. Red Lake Nation boundary (geofence)
def red_lake_boundary():
    print("4) Red Lake Reservation boundary (Census TIGERweb)…")
    try:
        meta = get(TIGER, {"f": "json"})
        lid = next(l["id"] for l in meta["layers"] if "Federal American Indian Reservations" in l["name"])
        fc = get(f"{TIGER}/{lid}/query", {"where": "NAME LIKE 'Red Lake%'", "outFields": "NAME,GEOID", "outSR": 4326, "f": "geojson"})
        if not fc.get("features"): raise RuntimeError("no features")
        fc["properties"] = {"note": "Census TIGER reservation boundary. Verify against DNR Upper Red Lake map / posted markers — TIGER is not a survey-grade line."}
        write(DATA / "boundaries" / "red-lake-nation.json", fc)
    except Exception as e:
        print(f"   ! boundary fetch failed: {e}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--lakes", nargs="*", default=["04003501"], help="DOW numbers to pull full detail for (default: Upper Red)")
    ap.add_argument("--all-surveys", action="store_true", help="pull detail for every surveyed lake (slow)")
    ap.add_argument("--contours", action="store_true", help="extract DNR depth contours for --lakes (needs geopandas)")
    ap.add_argument("--skip-index", action="store_true")
    a = ap.parse_args()
    idx = [] if a.skip_index else lake_index()
    by = {r["dow"]: r for r in idx}
    dows = list(by) if a.all_surveys else a.lakes
    print(f"2) Survey detail for {len(dows)} lake(s)…")
    for i, d in enumerate(dows):
        lake_detail(d, by)
        if a.all_surveys: time.sleep(0.5)  # be polite to DNR servers
    if a.contours: contours(a.lakes)
    red_lake_boundary()
    print("Done. git add data && git commit -m 'refresh DNR data' && git push")


if __name__ == "__main__":
    sys.exit(main())
