/* Checks the drop arithmetic with no browser:  node tools/drops-test.js
   Packets are what the beacon's own C++ code wrote in the ice-temp-beacon repo's simulation. */
const assert = require('assert');
const D = require('../js/drops.js');
const S = require('../data/sample-drops.json');
const bytes = (h) => Uint8Array.from(h.match(/../g), (x) => parseInt(x, 16)), view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

const drops = S.drops.map((s) => ({ ...D.decode(view(bytes(s.packet))), truth: s, fishFt: null }));
assert.strictEqual(drops.length, 14);
drops.forEach((d, i) => {
  assert(Math.abs(d.bottomFt - d.truth.true_bottom_ft) < 0.3, `drop ${i} depth`);
  assert(Math.abs(d.profile.at(-1)[1] - d.truth.true_bottom_c) < 0.5, `drop ${i} bottom temperature`);
  assert.strictEqual(d.beacon, 'F471'); assert.strictEqual(d.no, i + 1); assert.strictEqual(d.ageS, 6 + i);
});
assert.strictEqual(new Set(drops.map((d) => d.id)).size, 14);
assert.strictEqual(D.crc16(new TextEncoder().encode('123456789')), 0x29b1);          // published check value

// anything damaged is refused, never saved
const good = bytes(S.drops[0].packet);
for (let i = 0; i < good.length; i++) { const b = good.slice(); b[i] ^= 0x10; assert.throws(() => D.decode(view(b)), `byte ${i}`); }
assert.throws(() => D.decode(view(good.slice(0, 30)))); assert.throws(() => D.decode(view(good.slice(0, 4))));

// hand-typed, with a thermometer that reads 1 °F high
const h = D.fromHand([[4, 34], [2, 33], [NaN, 40], [10, 39]], 33);
assert.deepStrictEqual(h.profile, [[2, 0], [4, 0.56], [10, 3.33]]); assert.strictEqual(h.bottomFt, 10);

// what counts as the bottom
assert.strictEqual(D.fromHand([[4, 34]], 32).noBottom, true); assert.strictEqual(D.fromHand([[4, 34]], 32, 9).noBottom, false);
assert.strictEqual(D.bottom({ source: 'beacon', bottomFt: 8, flags: 4 }), 8);
assert.strictEqual(D.bottom({ source: 'beacon', bottomFt: 8, flags: 0 }), null);              // never rested
assert.strictEqual(D.bottom({ source: 'beacon', bottomFt: 8, flags: 12 }), null);             // cut short
assert.strictEqual(D.bottom({ source: 'beacon', bottomFt: 8, flags: 4, noBottom: true }), null);  // you said so
assert.strictEqual(D.bottom({ source: 'beacon', bottomFt: 8, flags: 0, noBottom: false }), 8);
drops.forEach((d) => assert(D.touched(d)));

// what it suggests, and that it never oversells
const mk = (cs, bottomFt = 10, fishFt = null) => ({ source: 'hand', bottomFt, fishFt, profile: cs.map((c, i) => [i * 2 + 1, c]) });
const six = (cs) => Array.from({ length: 6 }, () => mk(cs)), mix = (a, b, c) => [...Array(a).fill(mk([0.1, 0.4, 0.9])), ...Array(b).fill(mk([0.1, 0.4, 1.1, 2])), ...Array(c).fill(mk([1.5, 2, 3]))];
let s = D.suggest(six([0.1, 0.5, 1.2, 2, 2.5]));
assert.strictEqual(s.kind, 'warm'); assert.strictEqual(s.min, 5); assert(/guess/.test(s.title) && /walleye/.test(s.why) && /oxygen/.test(s.why) && /6 of 6/.test(s.why));
s = D.suggest(six([0.1, 0.5, 1.2, 2, 2.5]).slice(0, 5)); assert.strictEqual(s.kind, 'few'); assert.strictEqual(s.min, undefined);  // one warm drop must not paint a lake
assert.strictEqual(D.suggest(six([0.2, 0.3, 0.4])).kind, 'flat');
s = D.suggest(six([0.1, 0.4, 0.9])); assert.strictEqual(s.kind, 'cold'); assert(/None of 6/.test(s.why));
s = D.suggest(mix(3, 3, 0)); assert.strictEqual(s.kind, 'cold'); assert(/don’t agree: 3 never/.test(s.why) && !/All/.test(s.title));
assert.strictEqual(D.suggest(mix(2, 4, 0)).kind, 'warm'); assert.strictEqual(D.suggest(mix(0, 3, 3)).min, undefined);
assert.strictEqual(D.suggest(six([1.5, 2, 3])).kind, 'warm-all');
// 2 ft of ice: cold water standing in the hole over a lake that's 1.3 °C all the way down says nothing about depth
assert.strictEqual(D.suggest(six([0.1, 1.3, 1.3, 1.3, 1.3])).kind, 'flat'); assert(D.summary(mk([0.1, 1.3, 1.3])).allWarm);
assert.strictEqual(D.suggest([{ source: 'hand', bottomFt: 9, profile: [], fishFt: null }]).kind, 'none');
s = D.suggest([mk([0.2, 0.3], 10, 9), mk([0.2, 0.3], 11, 10), mk([0.2, 0.3], 10.5, 9)]);  // fish win even in one-temperature water
assert.strictEqual(s.kind, 'fish'); assert.strictEqual(s.min, 9.5); assert.strictEqual(s.max, 11.5); assert(/9 to 10 ft/.test(s.title));
assert.strictEqual(D.suggest([...six([0.1, 0.5, 2]).slice(0, 4), mk([0.1, 0.5, 2], 10, 9), mk([0.1, 0.5, 2], 11, 10)]).kind, 'warm');   // two fish aren't enough
console.log('drops ok');
