/* IceLog service worker: cache-first app shell so it opens with zero signal.
   Bump VERSION on deploy — same number as IL.VERSION in js/whatsnew.js, plus a What's new entry (build.py checks). */
const VERSION = 'icelog-v0.20.2';
const TILES = 'icelog-tiles'; // separate cache so app updates don't wipe your offline maps
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png', 'css/app.css',
  'js/core.js', 'js/db.js', 'js/rules.js', 'js/astro.js', 'js/weather.js', 'js/demo.js',
  'js/lakes.js', 'js/predict.js', 'js/mapkit.js', 'js/chartoverlay.js', 'js/depthcalc.js', 'js/drops.js', 'js/beacon.js', 'js/dropbook.js', 'data/sample-drops.json', 'js/imagery.js', 'js/alerts.js', 'js/share.js', 'js/whatsnew.js', 'js/features.js', 'data/lakes-seed.js', 'data/records-seed.js', 'vendor/leaflet.js', 'vendor/leaflet.css', 'vendor/suncalc.js',
  'js/views/ontheice.js', 'js/views/ice.js', 'js/views/season.js', 'js/views/log.js', 'js/views/more.js', 'js/views/map.js', 'js/views/moon.js', 'js/views/lake.js', 'js/views/plan.js', 'js/views/explore.js', 'js/views/welcome.js', 'js/views/chart.js', 'js/views/trips.js',
];

// 'reload' skips the browser's own cache: GitHub Pages lets it reuse files for 10 minutes, which could save old files under a new version
self.addEventListener('install', (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== TILES).map((k) => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // USGS map tiles: cache-first, stored forever (prefetched by "Save area offline")
  if (url.hostname === 'basemap.nationalmap.gov') {
    e.respondWith(caches.open(TILES).then(async (c) => (await c.match(e.request)) || fetch(e.request).then((r) => { if (r.ok || r.type === 'opaque') c.put(e.request, r.clone()); return r; })));
    return;
  }
  // NASA GIBS satellite tiles: the date is in the URL, so a tile never changes → cache-first, keep for offline
  if (url.hostname === 'gibs.earthdata.nasa.gov' && !url.pathname.endsWith('.xml')) {
    e.respondWith(caches.open(TILES).then(async (c) => (await c.match(e.request)) || fetch(e.request).then((r) => { if (r.ok || r.type === 'opaque') c.put(e.request, r.clone()); return r; })));
    return;
  }
  if (url.hostname === 'enterprise.gisdata.mn.gov') {
    e.respondWith(caches.open(TILES).then(async (c) => fetch(e.request).then((r) => { c.put(e.request, r.clone()); return r; }).catch(() => c.match(e.request))));
    return;
  }
  if (url.origin !== location.origin) return; // weather API → network; app caches results in IndexedDB
  // DNR data files: network-first so a new fetch_dnr run shows up, fall back to cache offline
  if (url.pathname.includes('/data/')) {
    e.respondWith(fetch(e.request).then((r) => { caches.open(VERSION).then((c) => c.put(e.request, r.clone())); return r; }).catch(() => caches.match(e.request)));
    return;
  }
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
});

// tapping an alert notification brings IceLog back to the front
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => (cs[0] ? cs[0].focus() : self.clients.openWindow('./#ontheice'))));
});
