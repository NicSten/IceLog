/* Fathom beacon over Web Bluetooth: Chrome on Android (iPhones can't; people there type drops in).
   A web page may not look for a new device by itself, so each time IceLog is opened, the first connection takes a tap and a pick from Chrome's list.
   After that it reconnects on its own: Bluetooth doesn't go through water, so the link drops on every drop and comes back when the beacon does.
   The beacon keeps each drop until IceLog has saved it and said so. */
(function (IL) {
  const id = (n) => `f4a7000${n}-6d1e-4b7a-9c55-1cef15b1ce00`;           // same ids as the beacon's main.cpp
  const SERVICE = id(1), DROP = id(2), ACK = id(3), COUNT = id(4);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let device = null, running = false, pulling = null;

  const B = IL.beacon = {
    state: 'off',                             // off → looking (between drops, or out of range) → on
    name: null,
    supported: () => !!navigator.bluetooth?.requestDevice,
    set(state) { if (B.state === state) return; B.state = state; IL.emit('beacon', B); },

    // must be called from a tap
    async connect() {
      const d = await navigator.bluetooth.requestDevice({ filters: [{ services: [SERVICE] }, { namePrefix: 'Fathom' }], optionalServices: [SERVICE] });
      await IL.db.setting('beaconUsed', true);
      B.hold(d);
    },
    // browsers that remember allowed devices don't need the tap (still behind a flag in Chrome on Android, Dec 2026)
    async resume() {
      try { const d = (await navigator.bluetooth?.getDevices?.())?.find((x) => /^Fathom/.test(x.name || '')); if (d) B.hold(d); } catch (e) { /* not allowed: the tap still works */ }
    },
    hold(d) { device = d; B.name = d.name || 'Fathom'; if (!running) { running = true; loop(); } },
    forget() { running = false; try { device?.gatt?.disconnect(); } catch (e) {} device = null; B.set('off'); },
  };

  async function loop() {
    while (running && device) {
      const d = device;
      if (document.hidden) { await wait(1000); continue; }
      B.set('looking');
      try {
        const gone = new Promise((r) => d.addEventListener('gattserverdisconnected', r, { once: true }));
        const svc = await (await d.gatt.connect()).getPrimaryService(SERVICE);
        const [drop, ack, count] = await Promise.all([DROP, ACK, COUNT].map((c) => svc.getCharacteristic(c)));
        B.set('on');
        const go = () => (pulling ||= pull(drop, ack).catch((e) => { if (d.gatt.connected) IL.emit('beacon:problem', e.message); }).finally(() => { pulling = null; }));
        count.addEventListener('characteristicvaluechanged', go);
        await count.startNotifications();
        go();
        await gone;
      } catch (e) { try { d.gatt.disconnect(); } catch (x) {} }          // not in range yet, or it went under mid-sentence
      if (running) { B.set('looking'); await wait(1500); }
    }
  }

  // oldest first; each is saved here before the beacon is told to forget it
  async function pull(drop, ack) {
    let bad = 0;
    for (let i = 0; i < 200; i++) {
      const v = await drop.readValue();
      if (!v.byteLength) return;
      let rec;
      try { rec = IL.drops.decode(v); } catch (e) { if (++bad >= 3) throw e; await wait(200); continue; }
      bad = 0;
      await IL.dropBook.fromBeacon(rec);
      const two = new DataView(new ArrayBuffer(2)); two.setUint16(0, rec.no, true);
      await (ack.writeValueWithResponse ? ack.writeValueWithResponse(two) : ack.writeValue(two));
      await wait(120);                        // the beacon moves on to its next drop between radio messages
    }
  }
})(window.IL);
