/* IceLog core: namespace, router, helpers, tiny chart kit */
window.IL = window.IL || { views: {}, state: {} };

(function (IL) {
  // ---------- helpers ----------
  IL.$ = (sel, el = document) => el.querySelector(sel);
  IL.$$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  IL.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  IL.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  IL.pad = (n) => String(n).padStart(2, '0');
  IL.fmtTime = (d) => { d = new Date(d); let h = d.getHours(), m = d.getMinutes(); const ap = h >= 12 ? 'p' : 'a'; h = h % 12 || 12; return `${h}:${IL.pad(m)}${ap}`; };
  IL.fmtDur = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 3600)}:${IL.pad(Math.floor(s / 60) % 60)}:${IL.pad(s % 60)}`; };
  IL.fmtMin = (ms) => { const m = Math.floor(ms / 60000); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`; };
  IL.fmtDate = (d) => new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  IL.sum = (a, f = (x) => x) => a.reduce((s, x) => s + f(x), 0);
  IL.groupBy = (a, f) => a.reduce((m, x) => ((m[f(x)] ||= []).push(x), m), {});

  IL.confirm = (m) => (window.IL_BUNDLED ? true : window.confirm(m)); // preview sandbox blocks confirm()
  IL.toast = (msg) => {
    let t = IL.$('.toast'); if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 1800);
  };

  // snackbar with one action (Undo) — tappable, unlike toasts
  IL.snack = (msg, label, fn, ms = 6000) => {
    let s = document.getElementById('snack');
    if (!s) { s = document.createElement('div'); s.id = 'snack'; s.className = 'snack'; document.body.appendChild(s); }
    s.innerHTML = `<span>${IL.esc(msg)}</span><button>${IL.esc(label)}</button>`; s.classList.add('show');
    s.querySelector('button').onclick = () => { s.classList.remove('show'); clearTimeout(s._h); fn(); };
    clearTimeout(s._h); s._h = setTimeout(() => s.classList.remove('show'), ms);
  };

  // ---------- event bus ----------
  const subs = {};
  IL.on = (ev, fn) => (subs[ev] ||= []).push(fn);
  IL.emit = (ev, data) => (subs[ev] || []).forEach((fn) => fn(data));
  // view-scoped subscriptions: auto-removed when the route changes
  let viewSubs = [];
  IL.onView = (ev, fn) => { IL.on(ev, fn); viewSubs.push([ev, fn]); };
  const clearViewSubs = () => { viewSubs.forEach(([ev, fn]) => (subs[ev] = (subs[ev] || []).filter((f) => f !== fn))); viewSubs = []; };

  // ---------- chart kit (pure SVG, no deps) ----------
  // Line chart: series = [{values:[...], color, fill?}], labels = x labels (sparse ok)
  IL.lineChart = ({ series, labels = [], h = 120, w = 320, min, max, yTicks = 3, unit = '', bands = [] }) => {
    const all = series.flatMap((s) => s.values.filter((v) => v != null));
    if (!all.length) return `<p class="sm faint" style="margin:0">No data yet.</p>`;
    const lo = min ?? Math.min(...all), hi = max ?? Math.max(...all);
    const pl = Math.max(28, String(Math.round(hi)).length * 6.5 + 10), pr = 6, pt = 8, pb = 18, iw = w - pl - pr, ih = h - pt - pb;
    const n = Math.max(...series.map((s) => s.values.length));
    const x = (i) => pl + (n <= 1 ? 0 : (i / (n - 1)) * iw);
    const y = (v) => pt + ih - ((v - lo) / (hi - lo || 1)) * ih;
    let g = '';
    bands.forEach((b) => { g += `<rect x="${pl}" width="${iw}" y="${y(Math.min(b.to, hi))}" height="${Math.max(0, y(Math.max(b.from, lo)) - y(Math.min(b.to, hi)))}" fill="${b.color}"/>`; });
    for (let i = 0; i <= yTicks; i++) {
      const v = lo + ((hi - lo) * i) / yTicks;
      g += `<line x1="${pl}" x2="${w - pr}" y1="${y(v)}" y2="${y(v)}" stroke="#24364b" stroke-width="1"/>`;
      g += `<text x="${pl - 4}" y="${y(v) + 3}" text-anchor="end">${Math.round(v * 10) / 10}${unit}</text>`;
    }
    labels.forEach((l, i) => { if (l) g += `<text x="${x(i)}" y="${h - 4}" text-anchor="middle">${l}</text>`; });
    series.forEach((s) => {
      const pts = s.values.map((v, i) => (v == null ? null : [x(i), y(v)])).filter(Boolean);
      const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('');
      if (s.fill) g += `<path d="${d}L${pts.at(-1)[0]} ${pt + ih}L${pts[0][0]} ${pt + ih}Z" fill="${s.color}22"/>`;
      g += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" ${s.dash ? 'stroke-dasharray="4 4"' : ''}/>`;
      if (s.dots) pts.forEach((p) => (g += `<circle cx="${p[0]}" cy="${p[1]}" r="3.2" fill="${s.color}"/>`));
    });
    return `<svg viewBox="0 0 ${w} ${h}" width="100%" preserveAspectRatio="none" style="display:block">${g}</svg>`;
  };

  IL.spark = (values, color = '#7cc8f0', w = 90, h = 28) => {
    const lo = Math.min(...values), hi = Math.max(...values);
    const d = values.map((v, i) => `${i ? 'L' : 'M'}${((i / (values.length - 1)) * w).toFixed(1)} ${(h - 3 - ((v - lo) / (hi - lo || 1)) * (h - 6)).toFixed(1)}`).join('');
    return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round"/></svg>`;
  };

  IL.bars = (rows, { max, unit = '' } = {}) => {
    const m = max ?? Math.max(...rows.map((r) => r.value), 1);
    return `<div class="bars">${rows.map((r) => `<div class="b"><span>${IL.esc(r.label)}</span><div class="track"><div class="fill" style="width:${(r.value / m) * 100}%;background:${r.color || 'var(--ice2)'}"></div></div><b style="text-align:right">${r.value}${unit}</b></div>`).join('')}</div>`;
  };

  // ---------- router ----------
  IL.routes = [
    { id: 'ontheice', label: 'On Ice', icon: '<path d="M3 20h18M6 20l3-9h6l3 9M12 11V3m0 0l4 3-4 1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' },
    { id: 'map', label: 'Map', icon: '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>' },
    { id: 'log', label: 'Log', icon: '', cls: 'log' },
    { id: 'plan', label: 'Plan', icon: '<rect x="3" y="5" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 10h18M8 3v4M16 3v4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' },
    { id: 'season', label: 'Season', icon: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' },
    { id: 'more', label: 'More', icon: '<circle cx="5" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="19" cy="12" r="2" fill="currentColor"/>' },
  ];

  let timers = [];
  IL.every = (ms, fn) => { const h = setInterval(fn, ms); timers.push(h); return h; };

  IL.go = (id) => { location.hash = '#' + id; };

  IL.render = async () => {
    const F = IL.FEATURES || { home: 'ontheice' };
    let id = (location.hash.replace(/^#\/?/, '') || F.home).split('?')[0];
    if (!IL.views[id] || (IL.viewAllowed && !IL.viewAllowed(id))) id = F.home;     // switched-off screens open the home screen
    const view = IL.views[id];
    timers.forEach(clearInterval); timers = []; clearViewSubs();
    IL.$$('nav.tabs a').forEach((a) => a.classList.toggle('on', a.dataset.id === id));
    const main = IL.$('#view');
    main.innerHTML = '';
    await view.render(main);
    window.scrollTo(0, 0);
  };

  IL.mountNav = () => {
    const nav = IL.$('nav.tabs');
    const routes = IL.FEATURES ? IL.routes.filter((r) => IL.FEATURES.tabs.includes(r.id)) : IL.routes;
    document.body.classList.toggle('notabs', routes.length <= 1);                  // one screen → no tab bar, full-screen map
    nav.style.gridTemplateColumns = `repeat(${routes.length},1fr)`;
    nav.innerHTML = routes.map((r) => r.cls === 'log'
      ? `<a href="#log" data-id="log" class="log"><span class="plus"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg></span>${r.label}</a>`
      : `<a href="#${r.id}" data-id="${r.id}"><svg viewBox="0 0 24 24">${r.icon}</svg>${r.label}</a>`).join('');
  };

  IL.header = (title, sub, right = '') => `<div class="top"><div class="wrap"><div><h1>${title}</h1>${sub ? `<div class="sub">${sub}</div>` : ''}</div>${right}</div></div>`;

  IL.updateBar = (reload) => {
    if (document.getElementById('updBar')) return;
    const b = document.createElement('button');
    b.id = 'updBar'; b.className = 'updbar'; b.textContent = '⬆ New version ready — tap to update';
    b.onclick = reload; document.body.appendChild(b);
  };

  IL.boot = async () => {
    await IL.db.open();
    if (window.IL_BUNDLED && !(await IL.db.count('catches'))) await IL.demo.seed();
    else if (!(await IL.db.count('lakes'))) { await IL.demo.defaults(); await IL.db.setting('firstRun', true); }
    await IL.lakes.loadIndex();
    if (await IL.welcome?.shouldShow()) history.replaceState(null, '', '#welcome');   // fresh install: pick your lake first
    setTimeout(() => IL.lakes.prefetchCharts(), 4000);
    IL.mountNav();
    window.addEventListener('hashchange', IL.render);
    IL.render();
    IL.alerts?.start();
    IL.whatsNew?.();
    if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !window.IL_BUNDLED) {
      // Updates: the new service worker installs in the background and takes over (skipWaiting + claim), but the
      // page already open keeps running the old code — on Android an installed app can stay open for days.
      // So: look for an update every time the app comes back to the front, and when a new version takes over,
      // reload straight away if the app is in the background, otherwise show a tap-to-update bar.
      const hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.register('sw.js').then((reg) => {
        const check = () => reg.update().catch(() => {});
        document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
        setInterval(check, 30 * 60e3);
      }).catch(() => {});
      let reloading = false;
      const reload = () => { if (!reloading) { reloading = true; location.reload(); } };
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController) return;                    // very first install: nothing old to replace
        if (document.hidden) return reload();
        IL.updateBar(reload);
        document.addEventListener('visibilitychange', () => { if (document.hidden) reload(); });   // or when you switch away
      });
    }
  };
})(window.IL);
