/* Built-in fallbacks until the DNR workflow writes data/records.json and data/lakes-species.json.
   Records below were checked against DNR / MN regulations pages (Dec 2026) except where verify:true. */
window.IL = window.IL || { views: {}, state: {} };

IL.RECORDS_SEED = [
  { category: 'historical', fish: 'Northern pike', lbs: 45, oz: 12, place: 'Basswood Lake', county: 'Lake', date: '5/16/1929' },
  { category: 'historical', fish: 'Yellow perch', lbs: 3, oz: 4, place: 'Lake Plantagenet', county: 'Hubbard', date: '1945' },
  { category: 'historical', fish: 'Black crappie', lbs: 5, oz: 0, inches: 21, place: 'Vermillion River', county: 'Dakota', date: '1940' },
  { category: 'certified', fish: 'Muskellunge', lbs: 55, oz: 14, place: 'Mille Lacs Lake', county: 'Mille Lacs', date: '' },
  { category: 'certified', fish: 'Burbot (eelpout)', lbs: 19, oz: 3, inches: 36.25, place: 'Lake of the Woods', county: 'Lake of the Woods', date: '' },
  { category: 'historical', fish: 'Walleye', lbs: 17, oz: 8, place: 'Seagull River at Saganaga Lake', county: 'Cook', date: '5/13/1979' },
  { category: 'catch-release', fish: 'Northern pike (tie)', inches: 46.25, place: 'Mille Lacs Lake', county: 'Aitkin', date: '1/22/2023' },
  { category: 'catch-release', fish: 'Northern pike (tie)', inches: 46.25, place: 'Basswood Lake', county: 'Lake', date: '6/19/2021' },
];

// Species PRESENCE only (no survey numbers) for the built-in lakes — approximate, replaced by DNR survey data.
IL.SPECIES_SEED = {
  '04003501': { d: null, s: [['WAE'], ['YEP'], ['NOP'], ['BLC']], src: 'built-in' },
  '48000200': { d: null, s: [['WAE'], ['YEP'], ['NOP'], ['MUE'], ['SMB'], ['TLC'], ['BUB']], src: 'built-in' },
  '82016700': { d: null, s: [['BLG'], ['BLC'], ['NOP'], ['WAE'], ['LMB'], ['YEP'], ['MUE']], src: 'built-in' },
  '39000200': { d: null, s: [['WAE'], ['SAR'], ['YEP'], ['NOP'], ['BUB'], ['TLC'], ['LKS']], src: 'built-in' },
  '11020300': { d: null, s: [['WAE'], ['YEP'], ['NOP'], ['MUE'], ['BLC'], ['BLG'], ['TLC'], ['BUB']], src: 'built-in' },
  '11014700': { d: null, s: [['WAE'], ['YEP'], ['NOP'], ['MUE'], ['TLC'], ['BUB']], src: 'built-in' },
};
