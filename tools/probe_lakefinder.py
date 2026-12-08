#!/usr/bin/env python3
"""Probe #2: what LakeFinder's search.cgi returns for a lake (resources.lakeMap) + the showmap page by DOW. Writes data/probe-log.txt."""
import json, re, urllib.request, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent; LOG = []
UA = {"User-Agent": "Mozilla/5.0 (IceLog probe; github.com/NicSten/IceLog)"}
def log(*a): s = " ".join(str(x) for x in a); print(s); LOG.append(s)
def get(u):
    try:
        with urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=40) as r: return r.status, r.read(3_000_000).decode("utf-8", "replace")
    except Exception as e: return None, str(e)
for dow in ["62007300", "11020300", "48000200", "04003501"]:
    st, body = get(f"https://maps.dnr.state.mn.us/cgi-bin/lakefinder/search.cgi?context=desktop&id={dow}&callback=foo")
    m = re.search(r"^\s*\w+\((.*)\)\s*;?\s*$", body, re.S); txt = m.group(1) if m else body
    log(f"\n== search.cgi id={dow} → {st} {len(body)}ch")
    try:
        j = json.loads(txt)
        res = j.get("results") or j.get("result") or j
        lake = res[0] if isinstance(res, list) and res else res
        log("   top keys:", list(j.keys()) if isinstance(j, dict) else type(j))
        log("   lake keys:", list(lake.keys()) if isinstance(lake, dict) else lake)
        log("   resources:", json.dumps(lake.get("resources"))[:1500] if isinstance(lake, dict) else "")
        log("   mapid-like:", sorted(set(re.findall(r"\b[bBcC]\d{4}(?:\d{3})?\b", txt)))[:20])
    except Exception as e:
        log("   not json:", e, txt[:500])
    st, body = get(f"https://www.dnr.state.mn.us/lakefind/showmap.html?downum={dow}")
    log(f"   showmap downum → {st} {len(body)}ch")
    for line in re.findall(r".{0,160}(?:\.pdf|\.tif|mapid|lakemaps|downum).{0,160}", body)[:25]: log("     ", line.replace("\n", " ")[:300])
st, body = get("https://maps.dnr.state.mn.us/cgi-bin/mapserv/lakefinder_kml?mode=nquery&lake=62007300")
log(f"\n== KML Snail → {st} {len(body)}ch, contour placemarks: {len(re.findall('ft</name>', body))}")
(ROOT / "data" / "probe-log.txt").write_text("\n".join(LOG) + "\n")
