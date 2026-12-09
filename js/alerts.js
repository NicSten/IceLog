/* Alerts that run on every screen: keep-screen-awake, tip-up check reminders, vehicle-move timer, ice-hazard proximity.
   Each alert = vibrate + beep + toast, plus a system notification if the app is in the background.
   Phones freeze web apps once the screen locks, so alerts are only reliable with "Keep screen on". */
(function (IL) {
  const A = (IL.alerts = { TIPUP_MIN: 30, VEHICLE_MIN: 120, HAZARD_M: 60, fired: {}, lock: null, want: false, ctx: null });

  // ---------- sound (browsers only allow audio after a tap, so unlock on the first one) ----------
  A.unlock = () => {
    try { A.ctx ||= new (window.AudioContext || window.webkitAudioContext)(); if (A.ctx.state === 'suspended') A.ctx.resume(); } catch (e) {}
  };
  document.addEventListener('pointerdown', A.unlock, { passive: true });
  A.beep = (notes = [[880, 0.16], [0, 0.08], [880, 0.16], [0, 0.08], [1175, 0.28]]) => {
    const c = A.ctx; if (!c || c.state !== 'running') return;
    let t = c.currentTime + 0.02;
    for (const [hz, dur] of notes) {
      if (hz) { const o = c.createOscillator(), g = c.createGain(); o.type = 'square'; o.frequency.value = hz; g.gain.setValueAtTime(0.18, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur); }
      t += dur;
    }
  };

  // ---------- fire one alert (deduped by key; repeatMin = nag again after this long) ----------
  A.fire = async (key, title, body = '', { vib = [400, 150, 400, 150, 600], repeatMin = 1e9, sound = true } = {}) => {
    const last = A.fired[key]; if (last && Date.now() - last < repeatMin * 60e3) return false;
    A.fired[key] = Date.now();
    navigator.vibrate?.(vib); if (sound) A.beep();
    IL.toast(title + (body ? ' — ' + body : ''));
    if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
      try { const reg = await navigator.serviceWorker?.getRegistration(); const o = { body, tag: key.split(':').slice(0, 2).join(':'), renotify: true, vibrate: vib, icon: 'icon.svg' };
        reg ? await reg.showNotification(title, o) : new Notification(title, o); } catch (e) {}
    }
    IL.emit('alert', { key, title, body });
    return true;
  };
  A.askNotify = async () => { if ('Notification' in window && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch (e) {} } return 'Notification' in window ? Notification.permission : 'unsupported'; };

  // ---------- keep the screen on ----------
  A.supported = 'wakeLock' in navigator;
  A.keepAwake = async (on) => {
    A.want = !!on; await IL.db.setting('keepAwake', A.want);
    if (A.want) await A.request(); else { try { await A.lock?.release(); } catch (e) {} A.lock = null; }
    IL.emit('wakelock', A.awake());
  };
  A.request = async () => {
    if (!A.want || !A.supported || document.hidden || A.lock) return;
    try { A.lock = await navigator.wakeLock.request('screen'); A.lock.addEventListener('release', () => { A.lock = null; IL.emit('wakelock', false); }); IL.emit('wakelock', true); } catch (e) {}
  };
  A.awake = () => !!A.lock;
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { A.request(); A.tick(); } });

  // ---------- the clock: tip-ups + vehicle ----------
  A.tick = async () => {
    if (!IL.feat('alerts')) return;
    const sid = await IL.db.setting('activeSession'); if (!sid) return;
    const s = await IL.db.get('sessions', sid); if (!s) return;
    const now = Date.now(), tipMin = (await IL.db.setting('tipupMin')) || A.TIPUP_MIN;
    for (const t of await IL.db.all('tipups')) {
      if (t.sessionId !== sid || t.state !== 'set') continue;
      const since = now - t.lastCheckAt;
      if (since > tipMin * 60e3) A.fire(`tip:${t.id}:${t.lastCheckAt}`, `Check tip-up ${t.label}`, `${IL.fmtMin(since)} since last check`, { repeatMin: 10 });
    }
    if (s.vehicleAt) {
      const vehMin = (await IL.db.setting('vehicleMin')) || A.VEHICLE_MIN, since = now - s.vehicleAt;
      if (since > (vehMin - 10) * 60e3 && since < vehMin * 60e3) A.fire(`veh-soon:${s.vehicleAt}`, 'Move your vehicle in 10 min', `Parked ${IL.fmtMin(since)}`, { vib: [300, 150, 300], sound: false });
      if (since >= vehMin * 60e3) A.fire(`veh:${s.vehicleAt}`, 'Move your vehicle', `Parked on the ice ${IL.fmtMin(since)} — ice sags under a parked load`, { repeatMin: 10, vib: [800, 200, 800, 200, 800] });
    }
  };

  // ---------- ice hazards near you ----------
  let hz = null, hzAt = 0;
  A.refreshHazards = () => { hz = null; };
  IL.on('gps', async (f) => {
    if (!IL.feat('alerts')) return;
    if (!hz || Date.now() - hzAt > 60e3) { hz = (await IL.db.all('waypoints')).filter((w) => w.kind === 'hazard' && IL.hazards.fresh(w)); hzAt = Date.now(); }
    for (const h of hz) {
      if (Date.now() - (h.seenAt || h.at || 0) < 180e3) continue;     // you just marked it standing there
      const d = IL.hazards.dist(h, [f.lat, f.lon]);
      if (d < A.HAZARD_M) A.fire(`haz:${h.id}`, `⚠ ${IL.hazards.label(h)} ${d < 15 ? 'here' : 'ahead'}`, `${Math.round(d * 3.281)} ft · marked ${IL.hazards.ageText(h)}`, { repeatMin: 10, vib: [600, 150, 600, 150, 600] });
    }
  });
  IL.on('waypoints', A.refreshHazards);

  A.start = async () => {
    setInterval(A.tick, 20000);
    if (IL.feat('alerts') && (await IL.db.setting('activeSession')) && (await IL.db.setting('keepAwake'))) { A.want = true; A.request(); }
  };
})(window.IL);

/* Ice hazards = waypoints with kind 'hazard', a type, an optional line (ridges/cracks) and a "last seen" date.
   Ice changes daily, so marks fade with age: full strength 3 days, faint by 2 weeks, hidden after 30 days. */
(function (IL) {
  const TYPES = {
    ridge: ['Pressure ridge', '〰'], crack: ['Crack', '⚡'], thin: ['Thin ice', '◌'], open: ['Open water', '≈'], heave: ['Slush / heave', '▲'], other: ['Hazard', '⚠'],
  };
  const H = (IL.hazards = { TYPES, FRESH_D: 14, OLD_D: 30 });
  H.type = (h) => TYPES[h.htype] || TYPES.other;
  H.label = (h) => (h.name && !Object.values(TYPES).some(([n]) => n === h.name) ? `${H.type(h)[0]}: ${h.name}` : H.type(h)[0]);
  H.ageDays = (h) => (Date.now() - (h.seenAt || h.at || Date.now())) / 864e5;
  H.ageText = (h) => { const d = H.ageDays(h); return d < 1 / 24 ? 'just now' : d < 1 ? `${Math.round(d * 24)} h ago` : `${Math.round(d)} d ago`; };
  H.fresh = (h) => H.ageDays(h) < H.FRESH_D;
  H.old = (h) => H.ageDays(h) >= H.OLD_D;
  H.opacity = (h) => { const d = H.ageDays(h); return d <= 3 ? 1 : d >= H.OLD_D ? 0.25 : Math.max(0.3, 1 - ((d - 3) / (H.FRESH_D - 3)) * 0.7); };
  // metres from a point to this hazard (nearest segment for lines)
  H.dist = (h, ll) => {
    if (!h.line?.length) return IL.geo.dist(ll, [h.lat, h.lon]);
    const k = Math.cos((ll[0] * Math.PI) / 180) * 111320, toXY = (p) => [(p[1] - ll[1]) * k, (p[0] - ll[0]) * 110540];
    let best = Infinity;
    for (let i = 0; i < h.line.length; i++) {
      const a = toXY(h.line[i]), b = toXY(h.line[Math.min(i + 1, h.line.length - 1)]), dx = b[0] - a[0], dy = b[1] - a[1];
      const t = dx || dy ? Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / (dx * dx + dy * dy))) : 0;
      best = Math.min(best, Math.hypot(a[0] + t * dx, a[1] + t * dy));
    }
    return best;
  };
  // does the straight path a→b pass within m metres of a hazard? → the closest one it hits, nearest to a
  H.onRoute = (list, a, b, m = 25) => {
    const len = IL.geo.dist(a, b), n = Math.min(300, Math.max(2, Math.ceil(len / 12)));
    for (let i = 1; i <= n; i++) {
      const p = [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n];
      const h = list.find((x) => H.dist(x, p) < m);
      if (h) return { h, at: (len * i) / n };
    }
    return null;
  };
})(window.IL);
