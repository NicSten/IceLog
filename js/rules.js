/* IceLog domain rules: ice ladder, species, regs check */
(function (IL) {
  // MN DNR general guidelines — NEW, CLEAR ice only. White ice: double it. Source: dnr.state.mn.us/safety/ice/thickness.html
  IL.ICE_LADDER = [
    { min: 0, label: 'Stay off', icon: '⛔' },
    { min: 4, label: 'On foot / ice fishing', icon: '🚶' },
    { min: 5, label: 'Snowmobile / small ATV', icon: '🛷' },
    { min: 7, label: 'Side-by-side ATV', icon: '🚙' },
    { min: 9, label: 'Small car / SUV', icon: '🚗' },
    { min: 11, label: 'Medium SUV / small truck', icon: '🚐' },
    { min: 13, label: 'Medium truck', icon: '🛻' },
    { min: 16, label: 'Heavy-duty truck', icon: '🚚' },
    { min: 20, label: 'HD truck + wheelhouse', icon: '🏠' },
  ];

  // White ice is ~half as strong → count it at 50%
  IL.effectiveIce = (r) => (r.clearIn || 0) + (r.whiteIn || 0) / 2;

  IL.iceRating = (inches) => {
    let step = IL.ICE_LADDER[0];
    for (const s of IL.ICE_LADDER) if (inches >= s.min) step = s;
    const cls = inches < 4 ? 'bad' : inches < 7 ? 'warn' : 'good';
    return { step, cls };
  };

  IL.SPECIES = [
    { id: 'walleye', name: 'Walleye', short: 'WAL', color: '#f2c14e' },
    { id: 'perch', name: 'Perch', short: 'PER', color: '#4fd18b' },
    { id: 'crappie', name: 'Crappie', short: 'CRA', color: '#b9a4ff' },
    { id: 'sunfish', name: 'Sunfish', short: 'SUN', color: '#ff9f5a' },
    { id: 'pike', name: 'N. Pike', short: 'PIK', color: '#6fd6c8' },
    { id: 'eelpout', name: 'Eelpout', short: 'EEL', color: '#c48b6a' },
    { id: 'muskie', name: 'Muskie', short: 'MUS', color: '#8fe36f' },
    { id: 'sauger', name: 'Sauger', short: 'SAU', color: '#e6b85c' },
    { id: 'tullibee', name: 'Tullibee', short: 'TUL', color: '#a8c6e0' },
    { id: 'bass', name: 'Bass', short: 'BAS', color: '#7fbf6a' },
    { id: 'trout', name: 'Trout', short: 'TRO', color: '#ff7aa8' },
    { id: 'other', name: 'Other', short: '?', color: '#9fb3c6' },
  ];
  // DNR species codes → app species (survey data uses codes)
  IL.DNR_CODES = { WAE: 'walleye', SAR: 'sauger', YEP: 'perch', BLC: 'crappie', WHC: 'crappie', BLG: 'sunfish', PMK: 'sunfish', HSF: 'sunfish', GSF: 'sunfish',
    NOP: 'pike', MUE: 'muskie', TME: 'muskie', BUB: 'eelpout', TLC: 'tullibee', CIS: 'tullibee', LKW: 'tullibee', SMB: 'bass', LMB: 'bass', LKT: 'trout', RBT: 'trout', BKT: 'trout', BNT: 'trout', SPT: 'trout' };
  IL.DNR_NAMES = { WAE: 'Walleye', SAR: 'Sauger', YEP: 'Yellow perch', BLC: 'Black crappie', WHC: 'White crappie', BLG: 'Bluegill', PMK: 'Pumpkinseed', HSF: 'Hybrid sunfish',
    NOP: 'Northern pike', MUE: 'Muskie', TME: 'Tiger muskie', BUB: 'Eelpout', TLC: 'Tullibee', CIS: 'Cisco', LKW: 'Whitefish', SMB: 'Smallmouth', LMB: 'Largemouth', LKT: 'Lake trout', LKS: 'Lake sturgeon',
    RKB: 'Rock bass', WTS: 'White sucker', BLB: 'Black bullhead', YEB: 'Yellow bullhead', BRB: 'Brown bullhead', CAP: 'Carp', FRD: 'Sheepshead', BOF: 'Bowfin', SHR: 'Redhorse' };
  IL.sp = (id) => IL.SPECIES.find((s) => s.id === id) || IL.SPECIES.at(-1);
  IL.spIcon = (id) => { const s = IL.sp(id); return `<div class="sp" style="background:${s.color}22;color:${s.color}">${s.short}</div>`; };

  // Regs check: user-entered limits (app does NOT ship regs — they change)
  // keptToday = array of kept catches (same species, today). Lake-specific reg wins over statewide.
  IL.checkLimit = async (species, keptToday, lengthIn, lakeId) => {
    const regs = (await IL.db.all('regs')).filter((x) => x.species === species && (!x.lakeId || x.lakeId === lakeId));
    const r = regs.find((x) => x.lakeId === lakeId) || regs[0];
    if (!r) return null;
    const name = IL.sp(species).name, n = keptToday.length;
    if (n >= r.dailyLimit) return `⛔ Already at your ${r.dailyLimit}-${name} limit`;
    if (r.maxOverIn && lengthIn > r.maxOverIn) {
      const over = keptToday.filter((c) => c.lengthIn > r.maxOverIn).length;
      if (over >= (r.maxOverCount || 1)) return `⛔ Already kept ${over} over ${r.maxOverIn}" — this one goes back`;
      return `Uses your one over ${r.maxOverIn}"`;
    }
    if (n === r.dailyLimit - 1) return `Last ${name} before your limit`;
    return `${n + 1} of ${r.dailyLimit} ${name}`;
  };
})(window.IL);
