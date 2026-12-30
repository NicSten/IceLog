/* Ice hole drops: temperature by depth from a Fathom beacon (Bluetooth, js/beacon.js) or typed in by hand.
   This file is the arithmetic only: no screen, no database, so `node tools/drops-test.js` can check it.
   A drop: { id, lakeId, lat, lon, acc, at, source: 'beacon' | 'hand' | 'sample', bottomFt, profile: [[ft, °C], …], fishFt, flags, noBottom }
   Depth is from the water's surface in the hole, so the first couple of feet can be water inside the ice. */
(function (IL) {
  const NO_DATA = -32768, ICE_FT = 3, NEED = 6, WARM_C = 1;       // 1 °C = 34 °F: where crappies and bluegills held in a tagged-fish study
  const FLAGS = { lowBattery: 1, tooFast: 2, heldAtDeepest: 4, cutShort: 8, pastRange: 16 };
  const f = (c) => c * 9 / 5 + 32, median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };

  // CCITT checksum, same as the beacon's
  const crc16 = (b) => { let c = 0xffff; for (const x of b) { c ^= x << 8; for (let i = 0; i < 8; i++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff; } return c; };

  // One Bluetooth value → a drop. Layout: encode() in the ice-temp-beacon repo, firmware/beacon/src/fathom_core.h.
  const decode = (view) => {
    const b = new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice(), v = new DataView(b.buffer);
    if (b.length < 20) throw new Error('The drop came through cut off');
    if (b[0] !== 1) throw new Error('This beacon is newer than this IceLog. Update IceLog.');
    const n = v.getUint16(12, true), step = b[14] / 10, sum = v.getUint16(18, true);
    if (b.length !== 20 + 2 * n || !step) throw new Error('The drop came through cut off');
    b[18] = b[19] = 0;
    if (crc16(b) !== sum) throw new Error('The drop came through damaged');
    const age = v.getUint32(6, true), beacon = v.getUint16(4, true).toString(16).toUpperCase().padStart(4, '0'), no = v.getUint16(2, true);
    const profile = [];
    for (let i = 0; i < n; i++) { const c = v.getInt16(20 + 2 * i, true); if (c !== NO_DATA) profile.push([+((i + 0.5) * step).toFixed(2), c / 100]); }
    // the checksum of the readings goes in the id: a beacon whose memory was wiped starts numbering at 1 again
    return { id: `b-${beacon}-${no}-${crc16(b.slice(10)).toString(16)}`, beacon, no, ageS: age === 0xffffffff ? null : age, source: 'beacon',
      bottomFt: v.getUint16(10, true) / 100, seconds: v.getUint16(16, true), flags: b[1], profile };
  };

  // Hand-typed readings: [[ft, °F]…] and what the thermometer said in ice water
  const fromHand = (rows, iceF = 32, bottomFt = null) => {
    const profile = rows.filter(([d, t]) => isFinite(d) && isFinite(t) && d >= 0).map(([d, t]) => [d, +((t - iceF) * 5 / 9).toFixed(2)]).sort((a, b) => a[0] - b[0]);
    return { source: 'hand', profile, bottomFt: bottomFt ?? (profile.length ? profile.at(-1)[0] : null), noBottom: bottomFt == null };
  };

  // Did it touch bottom? You said so either way; or the beacon rested 3 seconds at its deepest and nothing cut it short.
  const touched = (d) => (d.noBottom != null ? !d.noBottom : d.source === 'hand' || !!(d.flags & FLAGS.heldAtDeepest && !(d.flags & FLAGS.cutShort)));
  const bottom = (d) => (touched(d) ? d.bottomFt : null);

  // What one drop shows
  const summary = (d) => {
    const all = d.profile || []; if (!all.length) return { bottomFt: d.bottomFt, temps: false };
    const under = all.filter((x) => x[0] >= ICE_FT), p = under.length ? under : all;
    const cs = p.map((x) => x[1]);
    let warm = null;                         // shallowest depth from which everything below is at least 34 °F
    for (let i = p.length - 1; i >= 0 && p[i][1] >= WARM_C; i--) warm = p[i][0];
    return { bottomFt: d.bottomFt, temps: true, topF: f(cs[0]), bottomF: f(cs.at(-1)), topFt: p[0][0], spanC: Math.max(...cs) - Math.min(...cs),
      allWarm: warm != null && warm === p[0][0], warmFt: warm };
  };

  // Where to try on this lake, and what that rests on. Fish you marked beat temperature every time.
  const suggest = (drops) => {
    const fish = drops.filter((d) => d.fishFt != null && bottom(d) != null), withT = drops.map((d) => summary(d)).filter((s) => s.temps), n = withT.length;
    if (fish.length >= 3) {
      const at = fish.map((d) => d.fishFt), bot = fish.map((d) => d.bottomFt), lo = Math.min(...at), hi = Math.max(...at), r = (x) => Math.round(x * 2) / 2;
      return { kind: 'fish', min: Math.max(0, r(Math.min(...bot)) - 0.5), max: r(Math.max(...bot)) + 0.5, title: lo === hi ? `Set up at ${r(lo)} ft` : `Set up at ${r(lo)} to ${r(hi)} ft`,
        why: `That’s where you marked fish on ${fish.length} drops. Green shows water as deep as those holes. Few drops can mislead, so keep marking.` };
    }
    const more = fish.length ? ` You’ve marked fish on ${fish.length} of the 3 drops needed.` : ' Mark fish on 3 drops and this switches to your own fish.';
    if (!n) return { kind: 'none', title: 'No temperatures yet', why: 'These drops only have the bottom depth.' + more };
    if (n < NEED) return { kind: 'few', title: 'Not enough drops yet', why: `${n} of the ${NEED} drops with temperatures it takes to say anything about this lake.` + more };
    if (median(withT.map((s) => s.spanC)) < 0.5) return { kind: 'flat', title: 'Temperature can’t pick a depth here', why: 'In most drops the water is within 1 °F from top to bottom. Go by bottom depth.' + more };
    const all = withT.filter((s) => s.allWarm).length, w = withT.filter((s) => s.warmFt != null && !s.allWarm).map((s) => s.warmFt), cold = n - all - w.length;
    if (all > n / 2) return { kind: 'warm-all', title: 'Temperature can’t pick a depth here', why: `Under the ice, all the water was above 34 °F in ${all} of ${n} drops.` + more };
    if (w.length <= n / 2) return { kind: 'cold', title: 'Temperature can’t pick a depth here', why: (cold === n ? `None of ${n} drops reached 34 °F.` : `The drops don’t agree: ${cold} never reached 34 °F, ${w.length} did partway down, and ${all} were above it all the way.`) + more };
    const from = Math.round(median(w) * 2) / 2;
    return { kind: 'warm', min: from, max: 999, title: `A guess: ${from} ft and deeper`,
      why: `Water above 34 °F started around there in ${w.length} of ${n} drops. Crappies and bluegills held in water like that in one study, when it had oxygen. Nobody has shown it for walleye, and late in winter the warmest water can be out of oxygen.${more}` };
  };

  IL.drops = { bottom, touched, decode, fromHand, summary, suggest, crc16, FLAGS, cToF: f, WARM_C, NEED };
  if (typeof module !== 'undefined') module.exports = IL.drops;
})(typeof window !== 'undefined' ? window.IL : {});
