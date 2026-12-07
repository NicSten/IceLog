/* IceLog astro: sun, moon and solunar — all offline. Uses vendored SunCalc (BSD, Vladimir Agafonkin).
   Solunar (John Alden Knight's theory):
     MAJOR ≈ 2 h centred on moon overhead (upper transit) and underfoot (lower transit)
     MINOR ≈ 1 h centred on moonrise and moonset
   Evidence that these move fish is weak/mixed — so IceLog scores days, then lets YOUR catch log
   prove or disprove it (Season → Moon). */
(function (IL) {
  const S = window.SunCalc;
  const MIN = 60e3, HOUR = 3600e3;
  const PHASES = ['New', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
  const ICONS = ['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘'];
  const dayStart = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };

  IL.astro = {
    sun(date, lat, lon) {
      const t = S.getTimes(date, lat, lon);
      return { rise: t.sunrise, set: t.sunset, noon: t.solarNoon, dawn: t.dawn, dusk: t.dusk };
    },
    moonPhase(date) {
      const m = S.getMoonIllumination(date);               // phase 0..1 (0 new, .5 full)
      const i = Math.round(m.phase * 8) % 8;
      return { frac: m.phase, age: m.phase * 29.53, illum: Math.round(m.fraction * 100), name: PHASES[i], icon: ICONS[i], bucket: IL.astro.bucket(m.phase) };
    },
    // 4 buckets used for stats
    bucket(phase) { return phase < 0.125 || phase >= 0.875 ? 'New' : phase < 0.375 ? 'Waxing' : phase < 0.625 ? 'Full' : 'Waning'; },

    // moon overhead / underfoot found by scanning altitude in 5-min steps (robust, cheap)
    transits(date, lat, lon) {
      const d0 = dayStart(date).getTime(), out = [];
      let prev = S.getMoonPosition(new Date(d0 - 5 * MIN), lat, lon).altitude, cur = S.getMoonPosition(new Date(d0), lat, lon).altitude;
      for (let t = d0 + 5 * MIN; t <= d0 + 24 * HOUR; t += 5 * MIN) {
        const next = S.getMoonPosition(new Date(t), lat, lon).altitude;
        if (cur > prev && cur >= next) out.push({ type: 'overhead', at: new Date(t - 5 * MIN) });
        if (cur < prev && cur <= next) out.push({ type: 'underfoot', at: new Date(t - 5 * MIN) });
        prev = cur; cur = next;
      }
      return out;
    },
    moonTimes(date, lat, lon) {
      const t = S.getMoonTimes(dayStart(date), lat, lon);
      return { rise: t.rise || null, set: t.set || null, alwaysUp: !!t.alwaysUp, alwaysDown: !!t.alwaysDown };
    },
    solunar(date, lat, lon) {
      const w = (c, hrs, type, why) => ({ type, why, center: c, start: new Date(+c - hrs * HOUR / 2), end: new Date(+c + hrs * HOUR / 2) });
      const mt = IL.astro.moonTimes(date, lat, lon);
      const wins = IL.astro.transits(date, lat, lon).map((x) => w(x.at, 2, 'major', 'Moon ' + x.type));
      if (mt.rise) wins.push(w(mt.rise, 1, 'minor', 'Moonrise'));
      if (mt.set) wins.push(w(mt.set, 1, 'minor', 'Moonset'));
      return wins.sort((a, b) => a.start - b.start);
    },
    // 0–100 "moon day" rating: closeness to new/full + solunar windows that overlap sunrise/sunset (low light)
    dayScore(date, lat, lon) {
      const p = IL.astro.moonPhase(date).frac;
      const distNF = Math.min(p, Math.abs(p - 0.5), 1 - p);          // 0 at new/full, .25 at quarters
      let score = 60 * (1 - distNF / 0.25);
      const sun = IL.astro.sun(date, lat, lon), sol = IL.astro.solunar(date, lat, lon);
      const near = (a, b) => Math.abs(a - b) < 75 * MIN;
      sol.forEach((x) => { if (near(x.center, sun.rise) || near(x.center, sun.set)) score += x.type === 'major' ? 25 : 15; });
      score = Math.max(5, Math.min(100, Math.round(score)));
      return { score, label: score >= 75 ? 'Prime' : score >= 50 ? 'Good' : score >= 30 ? 'Fair' : 'Slow', sol, sun };
    },
    moonUpAt(at, lat, lon) { return S.getMoonPosition(at, lat, lon).altitude > 0; },
  };
})(window.IL);
