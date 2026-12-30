/* IceLog data layer: IndexedDB with an in-memory fallback (private tabs / sandboxed previews) */
(function (IL) {
  const NAME = 'icelog', VERSION = 5;
  const STORES = ['lakes', 'spots', 'sessions', 'tipups', 'events', 'catches', 'ice', 'weatherCache', 'gear', 'regs', 'settings', 'photos', 'holes', 'tracks', 'waypoints', 'lakeInfo', 'plans', 'geo', 'drops'];
  let idb = null;
  const mem = Object.fromEntries(STORES.map((s) => [s, new Map()]));

  const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

  // stores holding things the user made: the first save asks the browser to keep IceLog's storage even when the phone is low on space
  const USER_DATA = ['spots', 'waypoints', 'holes', 'catches', 'sessions', 'ice', 'tracks', 'plans', 'drops'];
  let keepAsked = false;

  const db = {
    mode: 'memory',
    keep() {
      if (keepAsked || !idb || !navigator.storage?.persist) return;
      keepAsked = true;
      navigator.storage.persisted().then((on) => on || navigator.storage.persist()).catch(() => {});
    },
    async open() {
      try {
        if (!('indexedDB' in window) || window.IL_BUNDLED) throw 0; // bundled demo = fresh in-memory data each load
        const r = indexedDB.open(NAME, VERSION);
        r.onupgradeneeded = () => {
          const d = r.result;
          STORES.forEach((s) => {
            if (d.objectStoreNames.contains(s)) return;
            const os = d.createObjectStore(s, { keyPath: ['settings', 'weatherCache', 'geo'].includes(s) ? 'key' : s === 'lakeInfo' ? 'dow' : 'id' });
            if (['spots', 'ice', 'holes', 'waypoints', 'drops'].includes(s)) os.createIndex('lakeId', 'lakeId');
            if (['tipups', 'events', 'catches', 'tracks'].includes(s)) os.createIndex('sessionId', 'sessionId');
          });
        };
        // an older IceLog still open in another tab holds the database until it closes: say so instead of a blank screen
        r.onblocked = () => {
          const n = document.createElement('div'); n.id = 'dbwait'; n.setAttribute('role', 'alert');
          n.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:32px;text-align:center;background:#0e1d2b;color:#e8f1f8;font:18px/1.5 system-ui';
          n.textContent = 'IceLog is open somewhere else. Close its other tabs or windows and this one carries on by itself. Nothing is lost.';
          document.body.append(n);
        };
        idb = await req(r);
        document.getElementById('dbwait')?.remove();
        idb.onversionchange = () => idb.close();        // and let a newer IceLog have it
        db.mode = 'indexeddb';
      } catch (e) { idb = null; db.mode = 'memory'; }
    },
    async all(store) {
      if (!idb) return [...mem[store].values()];
      return req(idb.transaction(store).objectStore(store).getAll());
    },
    async get(store, id) {
      if (!idb) return mem[store].get(id);
      return req(idb.transaction(store).objectStore(store).get(id));
    },
    async put(store, obj) {
      if (USER_DATA.includes(store)) db.keep();
      const key = obj.id ?? obj.key ?? obj.dow;
      if (!key) obj.id = IL.uid();
      if (!idb) { mem[store].set(obj.id ?? obj.key ?? obj.dow, obj); IL.emit('db:' + store, obj); return obj; }
      await req(idb.transaction(store, 'readwrite').objectStore(store).put(obj));
      IL.emit('db:' + store, obj);
      return obj;
    },
    async bulk(store, arr) { for (const o of arr) await db.put(store, o); },
    async del(store, id) {
      if (!idb) return mem[store].delete(id);
      return req(idb.transaction(store, 'readwrite').objectStore(store).delete(id));
    },
    async count(store) { return (await db.all(store)).length; },
    async clearAll() {
      for (const s of STORES) {
        if (!idb) mem[s].clear(); else await req(idb.transaction(s, 'readwrite').objectStore(s).clear());
      }
    },
    async setting(key, value) {
      if (value === undefined) return (await db.get('settings', key))?.value;
      return db.put('settings', { key, value });
    },
    // Backup — everything except photo blobs
    async exportJSON() {
      const out = { app: 'icelog', version: VERSION, exportedAt: new Date().toISOString() };
      for (const s of STORES) if (s !== 'photos') out[s] = await db.all(s);
      return JSON.stringify(out, null, 1);
    },
    async importJSON(text) {
      const data = JSON.parse(text);
      if (data.app !== 'icelog') throw new Error('Not an IceLog backup');
      for (const s of STORES) if (Array.isArray(data[s])) await db.bulk(s, data[s]);
    },
    async catchesCSV() {
      const rows = await db.all('catches');
      const cols = ['at', 'species', 'lengthIn', 'weightLb', 'depthFt', 'method', 'lure', 'color', 'bait', 'kept', 'lakeName', 'tempF', 'windMph', 'pressureHpa', 'pressureTrend'];
      const lakes = Object.fromEntries((await db.all('lakes')).map((l) => [l.id, l.name]));
      const lines = rows.map((c) => cols.map((k) => {
        const v = k === 'lakeName' ? lakes[c.lakeId] : (c[k] ?? c.conditions?.[k] ?? '');
        return `"${String(v).replace(/"/g, '""')}"`;
      }).join(','));
      return [cols.join(','), ...lines].join('\n');
    },
  };
  IL.db = db;
})(window.IL);
