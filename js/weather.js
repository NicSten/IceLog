/* IceLog weather: Open-Meteo (free, no key). Fetch when online, cache in IndexedDB, compute pressure trend. */
(function (IL) {
  const KEY = (lat, lon) => `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const MAX_AGE = 30 * 60e3;

  IL.weather = {
    async get(lat, lon, { force = false } = {}) {
      const key = KEY(lat, lon);
      const cached = await IL.db.get('weatherCache', key);
      if (cached && !force && Date.now() - cached.fetchedAt < MAX_AGE) return cached;
      if (!navigator.onLine) return cached || null;
      try {
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
          `&hourly=temperature_2m,surface_pressure,wind_speed_10m,wind_direction_10m,cloud_cover,snowfall` +
          `&temperature_unit=fahrenheit&wind_speed_unit=mph&past_days=1&forecast_days=2&timezone=auto`;
        const r = await fetch(url); if (!r.ok) throw new Error(r.status);
        const j = await r.json();
        const hourly = j.hourly.time.map((t, i) => ({
          t: new Date(t).getTime(), tempF: j.hourly.temperature_2m[i], pressureHpa: j.hourly.surface_pressure[i],
          windMph: j.hourly.wind_speed_10m[i], windDir: j.hourly.wind_direction_10m[i], cloud: j.hourly.cloud_cover[i], snow: j.hourly.snowfall[i],
        }));
        const rec = { key, fetchedAt: Date.now(), hourly };
        await IL.db.put('weatherCache', rec);
        return rec;
      } catch (e) { return cached || null; }
    },
    // nearest hour + trend over previous 3h
    now(rec, at = Date.now()) {
      if (!rec?.hourly?.length) return null;
      let i = rec.hourly.findIndex((h) => h.t > at) - 1; if (i < 0) i = rec.hourly.length - 1;
      const cur = rec.hourly[i], prev = rec.hourly[Math.max(0, i - 3)];
      return { ...cur, demo: !!rec.demo, pressureTrend: IL.weather.trend(cur.pressureHpa - prev.pressureHpa), history: rec.hourly.slice(Math.max(0, i - 12), i + 1).map((h) => h.pressureHpa) };
    },
    trend(delta3h) { return delta3h > 1.5 ? 'rising' : delta3h < -1.5 ? 'falling' : 'steady'; },
    arrow(trend) { return { rising: '↗', falling: '↘', steady: '→' }[trend] || ''; },
    compass(deg) { return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8]; },
  };
})(window.IL);
