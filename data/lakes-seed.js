/* Built-in lake info so the app works before you run tools/fetch_dnr.py.
   tools/fetch_dnr.py writes data/lakes-index.json (every DNR lake) + data/lakes/<DOW>.json (full survey) which override this.
   Facts below are hand-entered from MN DNR sources (Dec 2026) — re-verify each season. */
window.IL = window.IL || { views: {}, state: {} };
IL.LAKE_SEED = [
  {
    dow: '04003501', name: 'Upper Red Lake', county: 'Beltrami', lat: 48.17, lon: -94.66, source: 'seed',
    acres: 120000, stateAcres: 48000, maxDepthFt: 15,
    jurisdiction: 'About 60% of Upper Red (and all of Lower Red) is Red Lake Nation water, closed to non-band members. State waters are the east end. Load the official boundary with tools/fetch_dnr.py.',
    species: ['walleye', 'perch', 'pike', 'crappie'],
    regs: [
      { species: 'walleye', text: 'Winter (Nov 15, 2026 – Feb 28, 2027): 4-walleye possession limit, only 1 over 17"', src: 'MN DNR news release, Nov 9, 2026' },
    ],
    notes: [
      'Fall 2025 assessment: 50.9 walleye per gill net on state waters — highest since 2014 (DNR).',
      'Winter 2024–25: record ~175,000 lb walleye harvest, ~2.1M angler-hours (DNR).',
      'Flat, shallow bowl — mostly mud basin with gravel/rock transitions near shore. Small depth changes matter.',
    ],
    survey: null, // filled by fetch script (CPUE + length tables per species)
    links: { lakefinder: 'https://www.dnr.state.mn.us/lakefind/lake.html?id=04003501', regs: 'https://www.dnr.state.mn.us/fishing/upper-red-lake-regulations.html' },
  },
  { dow: '48000200', name: 'Mille Lacs', county: 'Mille Lacs', lat: 46.23, lon: -93.65, source: 'seed', links: { lakefinder: 'https://www.dnr.state.mn.us/lakefind/lake.html?id=48000200' } },
  { dow: '82016700', name: 'White Bear Lake', county: 'Ramsey/Washington', lat: 45.08, lon: -92.98, source: 'seed', links: { lakefinder: 'https://www.dnr.state.mn.us/lakefind/lake.html?id=82016700' } },
  { dow: '39000200', name: 'Lake of the Woods', county: 'Lake of the Woods', lat: 48.95, lon: -94.85, source: 'seed', links: { lakefinder: 'https://www.dnr.state.mn.us/lakefind/lake.html?id=39000200' } },
  { dow: '11020300', name: 'Leech Lake', county: 'Cass', lat: 47.15, lon: -94.38, source: 'seed', links: { lakefinder: 'https://www.dnr.state.mn.us/lakefind/lake.html?id=11020300' } },
  { dow: '11014700', name: 'Lake Winnibigoshish', county: 'Cass/Itasca', lat: 47.43, lon: -94.20, source: 'seed', links: { lakefinder: 'https://www.dnr.state.mn.us/lakefind/lake.html?id=11014700' } },
];
