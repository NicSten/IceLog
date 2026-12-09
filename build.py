#!/usr/bin/env python3
"""Bundle IceLog into a single self-contained demo.html (for previewing/sharing). The real app deploys as-is."""
import re, pathlib
root = pathlib.Path(__file__).parent

# release check: sw.js VERSION, IL.VERSION and the newest What's new entry must all match
wn = (root / "js/whatsnew.js").read_text()
app_v = re.search(r"IL\.VERSION = '([^']+)'", wn).group(1)
top_v = re.search(r"IL\.CHANGELOG = \[\s*\{\s*v: '([^']+)'", wn).group(1)
sw_v = re.search(r"const VERSION = 'icelog-v([^']+)'", (root / "sw.js").read_text()).group(1)
if not (app_v == top_v == sw_v):
    raise SystemExit(f"Version mismatch: whatsnew.js IL.VERSION={app_v}, newest changelog entry={top_v}, sw.js={sw_v}. "
                     "Bump all three and add a What's new entry for the release.")
html = (root / "index.html").read_text()
for css in ["vendor/leaflet.css", "css/app.css"]:
    html = html.replace(f'<link rel="stylesheet" href="{css}">', "<style>\n" + (root / css).read_text() + "\n</style>")
html = re.sub(r'\s*<link rel="(manifest|icon)"[^>]*>', "", html)
def inline(m):
    return "<script>\n" + (root / m.group(1)).read_text().replace("</script", "<\\/script") + "\n</script>"
html = re.sub(r'<script src="([^"]+)"></script>', inline, html)
html = html.replace("<script>IL.boot();</script>", "<script>window.IL_BUNDLED=true;IL.boot();</script>")
html = html.replace("<script>\n/* IceLog core", "<script>window.IL_BUNDLED=true;</script>\n<script>\n/* IceLog core", 1)
out = root / "dist"; out.mkdir(exist_ok=True)
(out / "demo.html").write_text(html)
print("wrote", out / "demo.html", len(html), "bytes")
