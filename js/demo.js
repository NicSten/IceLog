/* IceLog demo data — SAMPLE ONLY. Upper Red Lake-focused early season + one live session "now".
   Coordinates are made-up offshore points in the east (state-waters) end of Upper Red; depths are synthetic. */
(function (IL) {
  let seed = 42;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const between = (a, b) => a + rnd() * (b - a);
  const HOUR = 3600e3, DAY = 864e5, MIN = 60e3;

  const LAKES = [
    { id: 'url', dow: '04003501', name: 'Upper Red Lake', county: 'Beltrami', lat: 48.17, lon: -94.66, primary: true },
    { id: 'mil', dow: '48000200', name: 'Mille Lacs', county: 'Mille Lacs', lat: 46.23, lon: -93.65 },
    { id: 'wbl', dow: '82016700', name: 'White Bear Lake', county: 'Ramsey/Washington', lat: 45.08, lon: -92.98 },
  ];
  const SPOTS = [
    { id: 's1', lakeId: 'url', name: 'Mud flat — 2 mi out', depthFt: 12, structure: 'Mud flat', lat: 48.168, lon: -94.640 },
    { id: 's2', lakeId: 'url', name: 'Gravel bar edge', depthFt: 9, structure: 'Gravel / transition', lat: 48.181, lon: -94.668 },
    { id: 's3', lakeId: 'url', name: 'Basin — 4 mi out', depthFt: 13, structure: 'Basin', lat: 48.155, lon: -94.700 },
    { id: 's4', lakeId: 'mil', name: 'Mud flat edge', depthFt: 28, structure: 'Flat edge', lat: 46.231, lon: -93.652 },
    { id: 's5', lakeId: 'wbl', name: 'Weedline south bay', depthFt: 14, structure: 'Weed edge', lat: 45.071, lon: -92.985 },
  ];
  const LURES = {
    walleye: [['Jigging Rap', 'Glow perch'], ['Rattle spoon', 'Gold'], ['Glow spoon + minnow head', 'Glow red'], ['Shiner on deadstick', '—'], ['Shiner on tip-up', '—']],
    perch: [['Tungsten jig + spike', 'Pink'], ['Small spoon + head', 'Gold']],
    pike: [['Sucker on tip-up', '—'], ['Dead smelt quick-strike', '—']],
    crappie: [['Tungsten jig + plastic', 'Glow white']],
  };
  const LAKE_SPECIES = { url: ['walleye', 'walleye', 'walleye', 'walleye', 'perch', 'pike'], mil: ['walleye', 'perch', 'perch', 'pike'], wbl: ['crappie', 'perch', 'pike', 'walleye'] };
  const SIZE = { walleye: [12, 24], perch: [7, 12], crappie: [8, 13.5], pike: [20, 36] };

  // synthetic depth field for Upper Red (flat 11–14 ft bowl, a gravel bar rising to ~8 ft)
  const depthAt = (lat, lon) => {
    const bar = Math.exp(-(((lat - 48.181) / 0.006) ** 2 + ((lon - -94.668) / 0.012) ** 2));
    const basin = Math.exp(-(((lat - 48.152) / 0.02) ** 2 + ((lon - -94.71) / 0.04) ** 2));
    return Math.round((11.5 + 1.8 * basin - 4 * bar + 0.4 * Math.sin(lon * 400)) * 2) / 2;
  };
  IL.demo = { LAKES, depthAt };

  const pressureAt = (t) => 1016 + 12 * Math.sin(t / (0.75 * DAY)) + 4 * Math.sin(t / (3.1 * DAY) + 1);
  const tempAt = (t) => { const h = new Date(t).getHours(); return Math.round(4 + 9 * Math.sin(((h - 9) / 24) * 2 * Math.PI) + 8 * Math.sin(t / (5 * DAY))); };
  const cond = (t, lat, lon) => {
    const d = pressureAt(t) - pressureAt(t - 3 * HOUR), m = IL.astro.moonPhase(new Date(t));
    return { tempF: tempAt(t), windMph: Math.round(between(3, 16)), pressureHpa: Math.round(pressureAt(t) * 10) / 10, pressureTrend: IL.weather.trend(d), cloud: Math.round(between(0, 100)),
      moonPhase: m.name, moonFrac: +m.frac.toFixed(3), moonUp: IL.astro.moonUpAt(new Date(t), lat, lon) };
  };

  // Baseline for a real (non-demo) install: home lake, Upper Red regs, gear checklist
  IL.demo.defaults = async () => {
    const url = LAKES[0];
    if (!(await IL.db.get('lakes', url.id))) await IL.db.put('lakes', { ...url });
    // Upper Red winter walleye: 4-fish possession, max 1 over 17" (Nov 15 2026 – Feb 28 2027, per DNR release 11/9/2026)
    await IL.db.bulk('regs', [
      { id: 'r1', lakeId: 'url', species: 'walleye', dailyLimit: 4, possession: 4, maxOverIn: 17, maxOverCount: 1, from: '2026-11-15', to: '2027-02-28', notes: 'Upper Red winter: 4 walleye, only 1 over 17". State waters only.' },
      { id: 'r2', species: 'perch', dailyLimit: 20, possession: 40, notes: 'Statewide — verify in current regs book' },
    ]);
    await IL.db.bulk('gear', [
      ['Ice picks (worn, not packed)', 'Safety', true], ['Throw rope', 'Safety', true], ['Spud bar', 'Safety', true], ['Float suit / PFD', 'Safety', true], ['CO detector (battery checked)', 'Safety', true],
      ['Auger + charged battery', 'Drill', false], ['Flasher + charged battery', 'Electronics', false], ['Phone power bank (inside pocket)', 'Electronics', false], ['Offline map area downloaded', 'Electronics', true],
      ['Tip-ups / deadsticks', 'Tackle', false], ['Jig rods ×2', 'Tackle', false], ['Shiners / suckers', 'Bait', false], ['Heater + 2 propane tanks', 'Shelter', false], ['License on phone', 'Legal', true],
    ].map(([name, category, pinned], i) => ({ id: 'g' + i, name, category, pinned, checked: false })));
    await IL.db.bulk('lakeInfo', IL.LAKE_SEED || []);
  };

  IL.demo.seed = async () => {
    seed = 42;
    const now = Date.now();
    await IL.db.bulk('lakes', LAKES);
    await IL.db.bulk('spots', SPOTS.map((s) => ({ ...s, createdAt: now - 30 * DAY })));

    const sessions = [], catches = [], ice = [], holes = [];
    for (let i = 0; i < 18; i++) {
      const day = new Date(now - (30 - i * 1.6) * DAY); day.setHours(0, 0, 0, 0);
      const spot = i % 6 === 2 ? SPOTS[3] : i % 7 === 4 ? SPOTS[4] : SPOTS[i % 3];
      const lake = LAKES.find((l) => l.id === spot.lakeId);
      const evening = rnd() > 0.4;
      const start = day.getTime() + (evening ? between(14, 15) : between(6.8, 8)) * HOUR;
      const hrs = between(3, 6);
      const s = { id: 'p' + i, lakeId: lake.id, spotId: spot.id, startAt: start, endAt: start + hrs * HOUR, party: pick([['Nic'], ['Nic', 'Brother']]), shelter: pick(['Flip-over', 'Hub']), holes: Math.round(between(4, 12)) };
      sessions.push(s);
      for (let t = start; t < s.endAt; t += 10 * MIN) {
        const h = new Date(t).getHours() + new Date(t).getMinutes() / 60;
        const golden = Math.exp(-((h - 7.8) ** 2) / 2) + Math.exp(-((h - 16.3) ** 2) / 1.2);
        const c = cond(t, spot.lat, spot.lon);
        const pBoost = c.pressureTrend === 'falling' ? 1.5 : c.pressureTrend === 'rising' ? 0.6 : 1;
        if (rnd() < 0.1 * (0.4 + golden) * pBoost) {
          const species = pick(LAKE_SPECIES[lake.id]);
          const [lure, color] = pick(LURES[species]);
          const len = Math.round(between(...SIZE[species]) * 4) / 4;
          catches.push({ id: IL.uid(), sessionId: s.id, lakeId: lake.id, spotId: spot.id, species, lengthIn: len, depthFt: spot.depthFt - Math.round(between(0, 2)),
            method: lure.includes('tip-up') ? 'tipup' : lure.includes('deadstick') ? 'deadstick' : 'jig', lure, color, kept: species === 'walleye' && len < 17 && rnd() > 0.3, at: t, lat: spot.lat, lon: spot.lon, conditions: c });
        }
      }
      ice.push({ id: 'i' + i, lakeId: lake.id, spotId: spot.id, at: start, clearIn: Math.round((5 + i * 0.55 + between(-0.5, 0.5)) * 4) / 4, whiteIn: Math.round(between(0, 3) * 2) / 2, snowIn: Math.round(between(0, 6)) });
    }

    // GPS tracks for past trips (walk out from the access, hop holes around the spot, walk back) → Trips replay
    const tracks = sessions.map((s) => {
      const sp = SPOTS.find((x) => x.id === s.spotId), a0 = [sp.lat - 0.006, sp.lon + 0.018], pts = [], n = 90;
      for (let k = 0; k <= n; k++) {
        const f = k / n, t = s.startAt + f * (s.endAt - s.startAt);
        const out = Math.min(1, f / 0.12), back = Math.max(0, (f - 0.9) / 0.1), w = out - back;     // walk out, fish, walk back
        const jig = f > 0.12 && f < 0.9 ? [Math.sin(k / 4) * 0.0012, Math.cos(k / 6) * 0.002] : [0, 0];
        pts.push([+(a0[0] + (sp.lat - a0[0]) * w + jig[0]).toFixed(6), +(a0[1] + (sp.lon - a0[1]) * w + jig[1]).toFixed(6), Math.round(t)]);
      }
      return { id: 'trk-' + s.id, sessionId: s.id, points: pts };
    });
    await IL.db.bulk('tracks', tracks);

    // drilled holes w/ flasher depth — builds your own depth map (Upper Red only)
    SPOTS.filter((s) => s.lakeId === 'url').forEach((s) => {
      for (let k = 0; k < 40; k++) {
        const lat = s.lat + between(-0.012, 0.012), lon = s.lon + between(-0.02, 0.02);
        holes.push({ id: IL.uid(), lakeId: 'url', lat, lon, depthFt: depthAt(lat, lon), bottom: depthAt(lat, lon) < 10 ? 'gravel' : 'mud', at: now - between(1, 30) * DAY });
      }
    });

    // ---- live session on Upper Red, started 2h20m ago ----
    const L = SPOTS[0], liveStart = now - 2.33 * HOUR;
    sessions.push({ id: 'live', lakeId: 'url', spotId: 's1', startAt: liveStart, endAt: null, party: ['Nic', 'Brother'], shelter: 'Flip-over', holes: 9, vehicleAt: now - 112 * MIN });
    ice.push({ id: 'ilive', lakeId: 'url', spotId: 's1', at: liveStart + 10 * MIN, clearIn: 14.5, whiteIn: 2, snowIn: 3, notes: 'Checked every 150 yd walking out' });
    const live = (minAgo, species, len, lure, color, method = 'jig', kept = false, depth = 12) =>
      catches.push({ id: IL.uid(), sessionId: 'live', lakeId: 'url', spotId: 's1', species, lengthIn: len, depthFt: depth, method, lure, color, kept, at: now - minAgo * MIN, lat: L.lat, lon: L.lon, conditions: cond(now - minAgo * MIN, L.lat, L.lon) });
    live(118, 'perch', 10.25, 'Small spoon + head', 'Gold');
    live(96, 'walleye', 15.5, 'Jigging Rap', 'Glow perch', 'jig', true);
    live(71, 'walleye', 21.75, 'Shiner on tip-up', '—', 'tipup', false, 11);
    live(34, 'walleye', 13.5, 'Glow spoon + minnow head', 'Glow red', 'jig', true);
    live(12, 'walleye', 16.0, 'Shiner on deadstick', '—', 'deadstick', true);

    // live GPS track: walk out from the access to the spot (sample)
    const trk = []; const a = [48.175, -94.585];
    for (let k = 0; k <= 40; k++) { const f = k / 40; trk.push([a[0] + (L.lat - a[0]) * f + Math.sin(k / 3) * 0.0006, a[1] + (L.lon - a[1]) * f, liveStart - (40 - k) * MIN]); }
    await IL.db.put('tracks', { id: 'trk-live', sessionId: 'live', points: trk });
    await IL.db.bulk('waypoints', [
      { id: 'w1', lakeId: 'url', name: 'Truck / access', kind: 'truck', lat: a[0], lon: a[1] },
      { id: 'w2', lakeId: 'url', name: 'Pressure ridge', kind: 'hazard', htype: 'ridge', note: 'Heaved ~2 ft, open water on the north side', lat: 48.1745, lon: -94.628, seenAt: Date.now() - 1.5 * 864e5,
        line: [[48.1745, -94.628], [48.1728, -94.619], [48.1719, -94.612], [48.1706, -94.603], [48.1698, -94.595]] },
      { id: 'w5', lakeId: 'url', name: 'Thin ice', kind: 'hazard', htype: 'thin', note: 'Spring hole by the creek mouth', lat: 48.1805, lon: -94.598, seenAt: Date.now() - 8 * 864e5 },
      { id: 'w6', lakeId: 'url', name: 'Crack', kind: 'hazard', htype: 'crack', lat: 48.158, lon: -94.63, seenAt: Date.now() - 40 * 864e5, line: [[48.158, -94.63], [48.1585, -94.61]] },
    ]);

    const tipups = [
      { id: 't1', sessionId: 'live', label: '#1', depthFt: 11, bait: 'Shiner', setAt: liveStart + 15 * MIN, lastCheckAt: now - 7 * MIN, state: 'set' },
      { id: 't2', sessionId: 'live', label: '#2', depthFt: 12, bait: 'Shiner', setAt: liveStart + 17 * MIN, lastCheckAt: now - 41 * MIN, state: 'set' },
      { id: 't3', sessionId: 'live', label: '#3', depthFt: 12, bait: 'Sucker', setAt: liveStart + 20 * MIN, lastCheckAt: now - 19 * MIN, state: 'flag', flagAt: now - 1.5 * MIN },
      { id: 't4', sessionId: 'live', label: '#4', depthFt: 10, bait: 'Shiner', setAt: liveStart + 22 * MIN, lastCheckAt: now - 12 * MIN, state: 'set' },
    ];
    const base = Math.floor(now / HOUR) * HOUR, hourly = [];
    for (let h = -24; h <= 24; h++) { const t = base + h * HOUR; hourly.push({ t, tempF: tempAt(t), pressureHpa: Math.round((pressureAt(t) - h * 0.35) * 10) / 10, windMph: Math.round(8 + 5 * Math.sin(h / 5)), windDir: 300 + h, cloud: 60, snow: 0 }); }
    await IL.db.put('weatherCache', { key: '48.17,-94.66', fetchedAt: now, hourly, demo: true });

    await IL.db.bulk('sessions', sessions);
    await IL.db.bulk('catches', catches);
    await IL.db.bulk('ice', ice);
    await IL.db.bulk('holes', holes);
    await IL.db.bulk('tipups', tipups);
    await IL.db.bulk('events', [{ id: 'e1', sessionId: 'live', tipupId: 't2', type: 'flag', at: now - 74 * MIN }, { id: 'e2', sessionId: 'live', tipupId: 't3', type: 'flag', at: now - 1.5 * MIN }]);
    await IL.demo.defaults();
    await IL.db.bulk('lakeInfo', IL.LAKE_SEED || []);
    await IL.db.setting('activeSession', 'live');
    await IL.db.setting('demo', true);
  };
})(window.IL);
