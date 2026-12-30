/* Second half of the smoke test (tools/smoke.js runs it): the 🌡 Drop sheet, with a pretend Bluetooth beacon that
   behaves like the real one: it hands over its oldest drop, forgets it only when told, and vanishes under water. */
const fs = require('fs');
const path = require('path');
const packets = require('../data/sample-drops.json').drops.map((d) => d.packet);

module.exports = async ({ browser, base, OUT, errors }) => {
  let step = 'drops: open';
  const check = (ok, msg) => { if (!ok) errors.push(`[${step}] ${msg}`); };
  const spot = { latitude: 45.0715, longitude: -93.126, accuracy: 6 };                    // on Snail Lake
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, permissions: ['geolocation'], geolocation: spot });
  await ctx.route((url) => !url.href.startsWith(base), (route) => route.abort());
  await ctx.addInitScript(() => {
    const F = window.fake = { queue: [], acked: [], damageNext: 0, cutNext: 0, forgetAck: 0, dev: null, connects: 0 };
    const bytes = (h) => Uint8Array.from(h.match(/../g) || [], (x) => parseInt(x, 16));
    class Char extends EventTarget {
      constructor(k) { super(); this.k = k; }
      async startNotifications() { F.count = this; return this; }
      async readValue() {
        await new Promise((r) => setTimeout(r, 5));
        if (!F.dev.gatt.connected) throw new DOMException('gone', 'NetworkError');
        if (F.cutNext) { F.cutNext--; F.under(); throw new DOMException('gone', 'NetworkError'); }
        const b = bytes(F.queue[0] || ''); if (b.length && F.damageNext) { F.damageNext--; b[22] ^= 1; }
        return new DataView(b.buffer);
      }
      async writeValueWithResponse(v) {
        if (F.forgetAck) { F.forgetAck--; return; }                                        // the "saved" message gets lost
        const no = v.getUint16(0, true), head = bytes(F.queue[0]), first = head[2] | head[3] << 8;
        if (no === first) { F.acked.push(no); F.queue.shift(); }
      }
    }
    F.under = () => { F.dev.gatt.connected = false; F.dev.dispatchEvent(new Event('gattserverdisconnected')); };
    F.surface = (list) => { F.queue.push(...list); F.wet = false; };
    const dev = F.dev = new EventTarget(); dev.name = 'Fathom-F471';
    dev.gatt = { connected: false, disconnect() { if (this.connected) F.under(); },
      async connect() { if (F.wet) throw new DOMException('out of range', 'NetworkError'); F.connects++; this.connected = true; return { getPrimaryService: async () => ({ getCharacteristic: async (k) => new Char(k) }) }; } };
    Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice: async () => dev }, configurable: true });
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`[${step}] page error: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`[${step}] console error: ${m.text()}`); });
  const shot = (name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });
  const text = () => page.locator('#sheet').innerText();
  const saved = () => page.evaluate(async () => (await IL.db.all('drops')));
  const until = (fn, arg, msg) => page.waitForFunction(fn, arg, { timeout: 12000 }).catch(() => check(false, msg));

  try {
    fs.mkdirSync(OUT, { recursive: true });
    await page.goto(base, { waitUntil: 'load' });
    await page.fill('#wq', 'Snail');
    await page.locator('#wres [data-dow="62007300"]').click();
    await page.waitForSelector('#bDrop', { timeout: 15000 });
    await until(() => IL.state.lastFix?.at, null, 'no pretend GPS');

    step = 'drops: example';
    await page.click('#bDrop');
    await page.click('[data-a="sample"]');
    await until(() => document.querySelectorAll('.droppin').length === 14, null, '14 sample pins expected');
    check(/Sample data/.test(await text()), 'example not labelled as sample data');
    check(/Set up at 9 to 10 ft/.test(await text()), 'fish suggestion missing: ' + (await text()).slice(0, 200));
    check(await page.locator('img.dropimg').count() === 1, 'map not colored in');
    check(/SAMPLE/.test(await page.locator('.droplegend').innerText()), 'legend not labelled as sample');
    await page.waitForTimeout(600); await shot('6-drops-try');
    await page.click('[data-m="depth"]'); await page.waitForTimeout(200); await shot('7-drops-depth');
    await page.click('[data-m="temp"]'); await page.waitForTimeout(200); await shot('8-drops-temp');
    await page.locator('#sheet [data-d]').first().click(); await page.waitForTimeout(200); await shot('9-drop-detail');
    check(/Sample data/.test(await text()), 'sample drop not labelled');
    await page.click('[data-a="fish"]');
    check((await saved()).length === 0, 'sample data was written to storage');
    await page.click('[data-a="home"]'); await page.click('[data-a="nosample"]');
    await until(() => !document.querySelector('.droppin'), null, 'sample pins left behind');

    step = 'drops: type one in';
    await page.click('[data-a="type"]');
    await page.fill('#dIce', '33');
    for (const [i, t] of [[0, 33.4], [1, 34], [2, 35.5], [3, 37]]) await page.fill(`[data-r="${i}"][data-c="1"]`, String(t));
    await page.fill('#dBot', '6'); await page.click('[data-a="save"]');
    check((await saved()).length === 0, 'took a bottom shallower than a reading');
    await page.fill('#dBot', '9'); await shot('10-type-in'); await page.click('[data-a="save"]');
    await until(() => /of water/i.test(document.querySelector('#sheet').innerText), null, 'typed drop did not open');
    let all = await saved();
    check(all.length === 1 && all[0].bottomFt === 9 && all[0].profile.length === 4 && Math.abs(all[0].profile[3][1] - 4 / 1.8) < 0.01, 'typed drop wrong: ' + JSON.stringify(all));
    check(all[0]?.lat == null, 'a typed drop was pinned without asking');
    await page.click('[data-a="here"]');
    await until(async () => (await IL.db.all('drops'))[0].lat != null, null, 'typed drop has no place');
    check(Math.abs((await saved())[0].lat - spot.latitude) < 1e-4, 'typed drop is in the wrong place');
    await page.click('[data-a="fish"]');
    check((await saved())[0].fishFt === 8, 'fish not saved');
    await page.click('[data-a="home"]');

    step = 'drops: beacon';
    // the first two are waiting; one read comes through damaged, and one "saved" message is lost
    await page.evaluate((p) => { fake.queue = p; fake.damageNext = 1; fake.forgetAck = 1; }, packets.slice(0, 2));
    await ctx.setGeolocation({ ...spot, latitude: spot.latitude + 0.00001 });               // a real phone reports about once a second
    await page.waitForTimeout(300);
    await page.click('[data-a="connect"]');
    await until(() => fake.acked.length === 2, null, 'two drops not handed over');
    all = await saved();
    check(all.length === 3, `expected 3 drops, have ${all.length}`);
    check(all.filter((d) => d.source === 'beacon').every((d) => d.lat && d.lakeId && d.profile.length > 15), 'beacon drop incomplete');
    // phone storage off: the drop shows, but the beacon must be left holding it
    step = 'drops: storage off';
    await page.evaluate((p) => { window.realMode = IL.db.mode; IL.db.mode = 'memory'; fake.queue = [p]; fake.count.dispatchEvent(new Event('characteristicvaluechanged')); }, packets[10]);
    await until(() => /isn’t letting IceLog save/.test(document.querySelector('.toast')?.textContent || ''), null, 'did not say it can’t save');
    check(await page.evaluate(() => fake.acked.length) === 2, 'told the beacon "saved" when it was not');
    await page.evaluate(async () => { for (const d of await IL.db.all('drops')) if (d.no === 11) await IL.db.del('drops', d.id); IL.db.mode = window.realMode; fake.queue = []; });
    // a wrong spot can be moved, and a drop that stopped short leaves the depth map
    step = 'drops: move';
    const mv = (await saved()).find((d) => d.no === 1);
    await page.evaluate(() => IL.emit('beacon', IL.beacon));
    await page.locator(`#sheet [data-d="${mv.id}"]`).click(); await page.click('[data-a="move"]');
    await page.evaluate(() => {}); await page.click('[data-a="mid"]');
    const moved = (await saved()).find((d) => d.no === 1);
    check(moved.lat != null && moved.acc === null && !(await page.locator('[data-a="mid"]').count()), 'drop did not move');
    await page.click('[data-a="touch"]');
    await until(() => /left out of the depth map/.test(document.querySelector('#sheet').innerText), null, 'no "left out of the depth map"');
    check((await saved()).find((d) => d.no === 1).noBottom === true, 'bottom mark not saved');
    await page.click('[data-a="touch"]'); await page.click('[data-a="home"]');
    step = 'drops: beacon';
    // under water, then back with two more; the link dies halfway through the first read
    await page.evaluate(() => { fake.wet = true; fake.under(); });
    await until(() => IL.beacon.state === 'looking', null, 'did not notice the beacon leaving');
    check(/out of range or under water/.test(await text()), 'sheet does not say it is under water');
    await page.evaluate((p) => { fake.cutNext = 1; fake.surface(p); }, packets.slice(2, 8));
    await until(() => fake.acked.length === 8, null, 'did not reconnect by itself');
    all = await saved();
    check(all.length === 9 && new Set(all.map((d) => d.id)).size === 9, `expected 9 drops, have ${all.length}`);
    check(await page.evaluate(() => fake.connects) >= 3, 'expected three connections');
    check(/connected/.test(await text()), 'sheet does not say connected');
    await shot('11-beacon-connected');

    step = 'drops: after a restart';
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('#bDrop', { timeout: 15000 });
    await until(() => document.querySelectorAll('.droppin').length === 9, null, 'drops gone after a restart');
    // a beacon with a drop from an hour ago: it needs a place, and must not get the phone's
    const old = await page.evaluate((h) => { const b = Uint8Array.from(h.match(/../g), (x) => parseInt(x, 16)); b[6] = 0x10; b[7] = 0x0e; b[18] = b[19] = 0; const c = IL.drops.crc16(b); b[18] = c & 255; b[19] = c >> 8; return [...b].map((x) => x.toString(16).padStart(2, '0')).join(''); }, packets[9]);
    await page.evaluate((p) => { fake.queue = [p]; }, old);
    await page.click('#bDrop'); await page.click('[data-a="connect"]');
    await until(() => fake.acked.length === 1, null, 'old drop not handed over');
    const o = (await saved()).find((d) => d.no === 10);
    check(o && o.lat == null, 'an hour-old drop was pinned to where the phone is now');
    await until(() => /needs a spot/.test(document.querySelector('#sheet').innerText), null, 'no "needs a spot"');

    // came up 90 s ago and the phone has only just been opened, one hole over: no place, not this place
    step = 'drops: next hole';
    const late = await page.evaluate((h) => { const b = Uint8Array.from(h.match(/../g), (x) => parseInt(x, 16)); b[6] = 90; b[7] = 0; b[18] = b[19] = 0; const c = IL.drops.crc16(b); b[18] = c & 255; b[19] = c >> 8; return [...b].map((x) => x.toString(16).padStart(2, '0')).join(''); }, packets[11]);
    await page.evaluate((p) => { fake.queue = [p]; fake.count.dispatchEvent(new Event('characteristicvaluechanged')); }, late);
    await until(() => fake.acked.length === 2, null, 'late drop not handed over');
    const lt = (await saved()).find((d) => d.no === 12);
    check(lt && lt.lat == null, 'a drop from the last hole was pinned to this one');
    await page.evaluate(async (id) => { await IL.db.del('drops', id); }, lt.id);

    step = 'drops: delete and undo';
    await page.locator(`#sheet [data-d="${o.id}"]`).click(); await page.click('[data-a="del"]');
    await until(async () => (await IL.db.all('drops')).length === 9, null, 'delete failed');
    await page.locator('#snack button').click();
    await until(async () => (await IL.db.all('drops')).length === 10, null, 'undo failed');
  } catch (e) {
    errors.push(`[${step}] ${e.message.split('\n')[0]}`);
    await shot('failed-drops').catch(() => {});
  }
  await ctx.close();
};

/* An older IceLog left open in another tab holds the database. The new one must say so, then carry on by itself when it's closed. */
module.exports.oldTab = async ({ browser, base, errors }) => {
  const ctx = await browser.newContext(), old = await ctx.newPage(), now = await ctx.newPage();
  await ctx.route((url) => !url.href.startsWith(base), (route) => route.abort());
  try {
    await old.goto(base + 'manifest.webmanifest');
    await old.evaluate(() => new Promise((res, rej) => {
      const r = indexedDB.open('icelog', 4);
      r.onupgradeneeded = () => r.result.createObjectStore('waypoints', { keyPath: 'id' }).put({ id: 'keep-me', name: 'Old waypoint', lat: 45, lon: -93 });
      r.onsuccess = () => { window.held = r.result; res(); }; r.onerror = () => rej(r.error);
    }));
    await now.goto(base, { waitUntil: 'load' });
    await now.waitForSelector('#dbwait', { timeout: 8000 });
    await old.close();
    await now.waitForSelector('#wq, #bDrop, #map', { timeout: 15000 });
    if (await now.locator('#dbwait').count()) errors.push('[old tab] the waiting message stayed up');
    if (!await now.evaluate(async () => (await IL.db.get('waypoints', 'keep-me'))?.name === 'Old waypoint')) errors.push('[old tab] a waypoint was lost in the upgrade');
  } catch (e) { errors.push(`[old tab] ${e.message.split('\n')[0]}`); }
  await ctx.close();
};
