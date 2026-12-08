#!/usr/bin/env python3
"""
One-off detective: how does the DNR LakeFinder lake page find a lake's depth map?
Fetches the page + its scripts, lists every URL/endpoint they reference, then tries the
likely ones for a few lakes. Writes data/probe-log.txt so we can read it from the repo.
"""
import json, re, sys, urllib.parse, urllib.request, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
LOG = []
UA = {"User-Agent": "Mozilla/5.0 (IceLog probe; github.com/NicSten/IceLog)"}
LAKES = {"62007300": "Snail", "48000200": "Mille Lacs", "11020300": "Leech"}


def log(*a):
    s = " ".join(str(x) for x in a); print(s); LOG.append(s)


def get(url, n=200000):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=40) as r:
            b = r.read(n); return r.status, r.headers.get("Content-Type", ""), b.decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, "", ""
    except Exception as e:
        return None, "", str(e)


page_urls = ["https://www.dnr.state.mn.us/lakefind/lake.html?id=62007300", "https://www.dnr.state.mn.us/lakefind/index.html",
             "https://www.dnr.state.mn.us/lakefind/showmap.html?mapid=b0050&name=Leech+Lake"]
seen_js, refs = set(), set()
for pu in page_urls:
    st, ct, body = get(pu)
    log(f"\n== PAGE {pu} → {st} {ct} {len(body)} chars")
    for m in re.findall(r'<script[^>]+src="([^"]+)"', body):
        seen_js.add(urllib.parse.urljoin(pu, m))
    for m in re.findall(r'''["'](https?://[^"'\s]+|/[^"'\s]*(?:cgi|json|lakemap|mapid|\.pdf)[^"'\s]*)["']''', body):
        refs.add(urllib.parse.urljoin(pu, m))
    inline = re.findall(r"<script[^>]*>(.*?)</script>", body, re.S)
    for js in inline:
        for line in js.splitlines():
            if re.search(r"map|cgi|json|pdf", line, re.I): log("   inline:", line.strip()[:220])

for js in sorted(seen_js):
    if not re.search(r"dnr|lake|app|main", js, re.I): continue
    st, ct, body = get(js, 2_000_000)
    log(f"\n== SCRIPT {js} → {st} {len(body)} chars")
    for m in set(re.findall(r'''["'`]([^"'`\s]*(?:cgi-bin|lakemap|lakefind|mapid|showmap|\.pdf|_json|detail)[^"'`\s]*)["'`]''', body)):
        refs.add(urllib.parse.urljoin(js, m)); log("   ref:", m[:200])
    for line in re.findall(r".{0,120}(?:mapid|lakemap|lake_map|depthmap|\.pdf).{0,160}", body)[:40]:
        log("   ctx:", line.replace("\n", " ")[:300])

log("\n== ALL REFS"); [log("  ", r) for r in sorted(refs)]

log("\n== TRY detail.cgi types")
for t in ["lake_survey", "lake_map", "lakemap", "maps", "lake_maps", "lake_info", "lake", "map", "lake_depth_map", "lakeinfo"]:
    for host in ["https://maps.dnr.state.mn.us/cgi-bin/lakefinder/detail.cgi"]:
        st, ct, body = get(f"{host}?type={t}&id=62007300", 400000)
        hit = re.findall(r".{0,80}(?:mapid|map_id|lakemap|\.pdf|\.tif).{0,80}", body, re.I)[:5]
        log(f"  type={t}: {st} {len(body)}ch {hit}")

log("\n== TRY other endpoints with Snail id")
for u in ["https://maps.dnr.state.mn.us/cgi-bin/lakefinder/lakefinder.cgi?id=62007300",
          "https://maps.dnr.state.mn.us/cgi-bin/lakefinder_json.cgi?id=62007300",
          "https://maps.dnr.state.mn.us/cgi-bin/lakefinder/search.cgi?name=snail",
          "https://maps.dnr.state.mn.us/cgi-bin/lakefinder/lakefinder_json.cgi?name=snail",
          "https://www.dnr.state.mn.us/lakefind/data/lakemaps/index.json",
          "https://files.dnr.state.mn.us/lakefind/data/lakemaps/"]:
    st, ct, body = get(u, 200000)
    log(f"  {u} → {st} {ct} {len(body)}ch :: {body[:300]!r}")
# any ref that looks like an endpoint: call it with the Snail id substituted
for r in sorted(refs):
    if "cgi" in r or "json" in r:
        u = r if "?" in r else r + "?id=62007300"
        u = re.sub(r"(id=)[^&]*", r"\g<1>62007300", u)
        st, ct, body = get(u, 300000)
        hit = re.findall(r".{0,80}(?:mapid|map_id|lakemap|\.pdf|\.tif).{0,80}", body, re.I)[:5]
        log(f"  REF {u} → {st} {len(body)}ch {hit}")

(ROOT / "data").mkdir(exist_ok=True)
(ROOT / "data" / "probe-log.txt").write_text("\n".join(LOG) + "\n")
