/* IceLog forecast + bite prediction.
   Forecast: Open-Meteo 16-day (free, no key). Prediction: transparent rule-based score — every point it adds
   or removes comes with a reason you can read. Once your log has enough fish, your own history gets a vote. */
(function (IL) {
  const HOUR = 3600e3, DAY = 864e5;

  IL.forecast = {
    async get(lat, lon) {
      const key = `fc:${lat.toFixed(2)},${lon.toFixed(2)}`;
      const cached = await IL.db.get('weatherCache', key);
      if (cached && Date.now() - cached.fetchedAt < 3 * HOUR) return cached;
      if (!window.IL_BUNDLED && navigator.onLine) {
        try {
          const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&timezone=auto&forecast_days=16&past_days=2` +
            `&hourly=temperature_2m,apparent_temperature,surface_pressure,wind_speed_10m,wind_gusts_10m,cloud_cover,snowfall` +
            `&daily=temperature_2m_max,temperature_2m_min,snowfall_sum,wind_speed_10m_max,wind_gusts_10m_max` +
            `&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch`;
          const r = await fetch(url); if (!r.ok) throw new Error(r.status);
          const j = await r.json(), H = j.hourly, D = j.daily;
          const rec = { key, fetchedAt: Date.now(), source: 'Open-Meteo',
            hourly: H.time.map((t, i) => ({ t: new Date(t).getTime(), tempF: H.temperature_2m[i], feelsF: H.apparent_temperature[i], p: H.surface_pressure[i], wind: H.wind_speed_10m[i], gust: H.wind_gusts_10m[i], cloud: H.cloud_cover[i], snow: H.snowfall[i] })),
            daily: D.time.map((t, i) => ({ date: t, hi: D.temperature_2m_max[i], lo: D.temperature_2m_min[i], snow: D.snowfall_sum[i], wind: D.wind_speed_10m_max[i], gust: D.wind_gusts_10m_max[i] })) };
          await IL.db.put('weatherCache', rec);
          return rec;
        } catch (e) { /* fall through */ }
      }
      if (cached) return { ...cached, stale: true };
      return (window.IL_BUNDLED || (await IL.db.setting('demo'))) ? IL.forecast.demo(lat, lon) : null;
    },
    // synthetic 16-day forecast with a couple of fronts — demo only
    demo() {
      const d0 = new Date(); d0.setHours(0, 0, 0, 0); const start = d0.getTime() - 2 * DAY, hourly = [], daily = [];
      for (let h = 0; h < 18 * 24; h++) {
        const t = start + h * HOUR, day = h / 24, hr = h % 24;
        const front = -9 * Math.exp(-(((day - 6.2) / 0.9) ** 2)) - 7 * Math.exp(-(((day - 12.5) / 1.1) ** 2));
        const p = 1018 + front + 4 * Math.sin(day / 2.3) + (day > 6.2 && day < 8.5 ? (day - 6.2) * 4 : 0);
        const base = 8 + 10 * Math.sin(day / 3.1) - (day > 6.5 && day < 9 ? 14 : 0);
        const tempF = Math.round(base + 8 * Math.sin(((hr - 9) / 24) * 2 * Math.PI));
        const wind = Math.round(7 + 9 * Math.exp(-(((day - 6.6) / 0.8) ** 2)) + 3 * Math.sin(h / 7));
        hourly.push({ t, tempF, feelsF: tempF - Math.round(wind * 0.7), p: +p.toFixed(1), wind, gust: wind + 8, cloud: Math.round(Math.min(100, Math.max(0, 50 - front * 8 + 30 * Math.sin(day * 1.7)))), snow: front < -4 ? 0.08 : 0 });
      }
      for (let d = 0; d < 18; d++) {
        const hs = hourly.slice(d * 24, d * 24 + 24);
        daily.push({ date: new Date(start + d * DAY).toISOString().slice(0, 10), hi: Math.max(...hs.map((x) => x.tempF)), lo: Math.min(...hs.map((x) => x.tempF)), snow: +IL.sum(hs, (x) => x.snow).toFixed(1), wind: Math.max(...hs.map((x) => x.wind)), gust: Math.max(...hs.map((x) => x.gust)) });
      }
      return { key: 'demo', fetchedAt: Date.now(), source: 'demo forecast', demo: true, hourly, daily };
    },
  };

  const at = (hourly, t) => hourly.reduce((best, h) => (Math.abs(h.t - t) < Math.abs(best.t - t) ? h : best), hourly[0]);
  const localDay = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d, 12); };

  IL.predict = {
    // history: {byTrend:{falling:rate,...}, overall:rate, n} from your catch log
    async history() {
      const catches = await IL.db.all('catches'), sessions = await IL.db.all('sessions');
      if (catches.length < 30) return { n: catches.length };
      const hrs = IL.sum(sessions, (s) => ((s.endAt || Date.now()) - s.startAt) / HOUR) || 1;
      const by = IL.groupBy(catches, (c) => c.conditions?.pressureTrend || '?');
      const share = Object.fromEntries(Object.entries(by).map(([k, a]) => [k, a.length / catches.length]));
      return { n: catches.length, overall: catches.length / hrs, share };
    },

    day(fc, iso, lake, { species = 'walleye', hist, iceStart } = {}) {
      const date = localDay(iso), sun = IL.astro.sun(date, lake.lat, lake.lon);
      const dayH = fc.hourly.filter((h) => h.t >= sun.rise.getTime() - HOUR && h.t <= sun.set.getTime() + HOUR);
      if (!dayH.length) return null;
      const reasons = []; let score = 50;
      const add = (pts, txt) => { score += pts; reasons.push({ pts, txt }); };

      // 1) barometer around the prime windows
      const dawn = at(fc.hourly, sun.rise.getTime()), dusk = at(fc.hourly, sun.set.getTime());
      const d3 = (t) => at(fc.hourly, t).p - at(fc.hourly, t - 3 * HOUR).p;
      const trend = (d3(sun.rise.getTime()) + d3(sun.set.getTime())) / 2;
      const d24 = dusk.p - at(fc.hourly, sun.set.getTime() - 24 * HOUR).p;
      if (d24 > 6) add(-16, `Big pressure rise (+${d24.toFixed(0)} hPa in 24 h) — post-front, fish go tight-lipped. Downsize and slow down.`);
      else if (trend < -0.6 && trend > -3) add(+15, `Pressure falling slowly (${trend.toFixed(1)} hPa/3 h) ahead of weather — classic feeding window.`);
      else if (trend <= -3) add(+6, `Pressure dropping fast — bite can turn on hard right before the front, then shut off.`);
      else if (trend > 1.5) add(-8, `Pressure climbing (${trend.toFixed(1)} hPa/3 h) — expect a slower, pickier bite.`);
      else add(+6, `Steady pressure (${dusk.p.toFixed(0)} hPa) — stable, predictable bite.`);

      // 2) light
      const cloud = IL.sum(dayH, (h) => h.cloud) / dayH.length;
      const lowLightFish = ['walleye', 'sauger', 'eelpout'].includes(species);
      if (cloud > 65 && lowLightFish) add(+8, `Overcast (${Math.round(cloud)}% cloud) stretches the low-light walleye bite past dawn/dusk.`);
      else if (cloud < 20 && trend > 0.5) add(-6, `Bluebird skies + rising pressure — fish deeper/tighter, focus on the last hour of light.`);

      // 3) temperature swing vs previous day
      const di = fc.daily.findIndex((d) => d.date === iso), today = fc.daily[di], prev = fc.daily[di - 1];
      if (today && prev && Math.abs(today.hi - prev.hi) > 15) add(-6, `Temp swing of ${Math.round(Math.abs(today.hi - prev.hi))}°F from yesterday — unsettled fish.`);

      // 4) snow
      if (today?.snow > 0.2 && today.snow < 3) add(+4, `Light snow (${today.snow.toFixed(1)}") — often a good, low-light bite.`);
      if (today?.snow >= 3) add(-4, `Heavy snow (${today.snow.toFixed(1)}") — travel and ice roads may be rough.`);

      // 5) moon (small weight — evidence is weak)
      const moon = IL.astro.dayScore(date, lake.lat, lake.lon), mp = IL.astro.moonPhase(date);
      const mPts = Math.round((moon.score - 50) / 6);
      if (mPts) add(mPts, `${mp.icon} ${mp.name} moon, day rating ${moon.score} (small weight — evidence is mixed).`);

      // 6) your own history — TODO: needs hours fished under each condition (snapshot weather during sessions) before it can vote fairly.
      //    Raw catch shares are biased toward whatever weather is most common, so it's left out for now.
      score = Math.max(5, Math.min(95, Math.round(score)));

      // comfort + safety
      const feels = Math.min(...dayH.map((h) => h.feelsF)), gust = Math.max(...dayH.map((h) => h.gust)), wind = Math.max(...dayH.map((h) => h.wind));
      const comfort = feels < -25 || gust > 40 ? { label: 'Brutal', cls: 'bad' } : feels < -10 || gust > 30 ? { label: 'Rough', cls: 'warn' } : feels < 5 ? { label: 'Cold', cls: 'ice' } : { label: 'Nice', cls: 'good' };

      // windows: dawn, dusk + solunar majors in daylight
      const wins = [
        { name: 'Dawn bite', start: new Date(+sun.rise - 45 * 60e3), end: new Date(+sun.rise + 90 * 60e3) },
        { name: 'Dusk bite', start: new Date(+sun.set - 90 * 60e3), end: new Date(+sun.set + 45 * 60e3) },
      ];
      moon.sol.forEach((w) => {
        const overlap = wins.find((x) => w.center >= x.start && w.center <= x.end);
        if (overlap) overlap.star = `${w.why} lines up`;
        else if (w.type === 'major' && w.center > sun.rise && w.center < sun.set) wins.push({ name: w.why + ' (major)', start: w.start, end: w.end });
      });
      wins.sort((a, b) => a.start - b.start);

      // ice growth estimate (Stefan-type: h = sqrt(h0² + α²·FDD), α≈0.5 with snow cover) — ESTIMATE ONLY
      let ice = null;
      if (iceStart) {
        const fdd = IL.sum(fc.daily.filter((d) => localDay(d.date) > new Date(iceStart.at) && localDay(d.date) <= date), (d) => Math.max(0, 32 - (d.hi + d.lo) / 2));
        const thaw = fc.daily.filter((d) => localDay(d.date) > new Date(iceStart.at) && localDay(d.date) <= date && d.hi > 34).length;
        ice = { inches: Math.sqrt(iceStart.eff ** 2 + 0.25 * fdd), thaw, from: iceStart };
      }
      return { iso, date, score, label: score >= 70 ? 'Great' : score >= 55 ? 'Good' : score >= 40 ? 'Fair' : 'Tough', reasons, comfort, feels, gust, wind, cloud, wins, ice, today, moon: mp, sun, dayH };
    },
  };
})(window.IL);
