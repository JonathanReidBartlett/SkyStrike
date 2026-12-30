// What the sky holds on each mission: cloud types and cover, and where the sun or moon sits.
// Pure data, so it can be checked without a browser.
// sun: [compass bearing, height] in degrees. moon: [bearing, height, phase] where phase 0 is full.
const S = (label, o) => ({ label, cumulus: 0, towering: 0, storm: 0, stratocu: 0, scud: 0, altocu: 0, cirrus: 0, overcast: null, sun: [40, 24], moon: null, ...o });
const deck = (alt, cover, dark) => ({ alt, cover, dark });

const CAMPAIGN = [
  S('Fair-weather cumulus', { cumulus: 34, sun: [38, 22] }),
  S('Clear blue, not a cloud', { sun: [-30, 28] }),
  S('Scattered trade-wind cumulus', { cumulus: 75, sun: [-42, 20] }),
  S('High cirrus', { cirrus: 0.65, cumulus: 6, sun: [30, 14] }),
  S('Mackerel sky (altocumulus)', { altocu: 1, sun: [46, 18] }),
  S('Low stratus over the water', { overcast: deck(1500, 0.7, 0.2), scud: 60, sun: [-28, 22] }),
  S('Sunset under streaked cloud', { cirrus: 0.55, altocu: 0.45, sun: [-24, 6] }),
  S('Towering cumulus', { towering: 15, cumulus: 14, sun: [22, 26] }),
  S('Broken stratocumulus', { stratocu: 110, sun: [-44, 24] }),
  S('Clear night, full moon', { moon: [36, 22, 0] }),
  S('Solid overcast and rain', { overcast: deck(1900, 1, 0.45), scud: 55, stratocu: 35 }),
  S('Thunderheads', { storm: 10, stratocu: 30, overcast: deck(5600, 0.55, 0.5), sun: [40, 28] }),
  S('A line of thunderstorms', { storm: 15, scud: 40, overcast: deck(2600, 0.9, 0.75) }),
];

const DRILL_SKIES = {
  cq: S('Scattered cumulus', { cumulus: 40, sun: [50, 20] }),
  strike: S('Thin cirrus', { cirrus: 0.4, sun: [-34, 26] }),
  nq: S('Broken cloud, crescent moon', { stratocu: 40, moon: [-38, 23, 118] }),
  tank: S('Cirrus and a few puffs', { cirrus: 0.8, cumulus: 8, sun: [34, 24] }),
};

/** Choices for the generated missions (endless rounds and the daily challenge), by weather. */
const BY_WEATHER = {
  clear: [['Clear blue, not a cloud', {}], ['Fair-weather cumulus', { cumulus: 34 }], ['Scattered cumulus', { cumulus: 75 }], ['High cirrus', { cirrus: 0.7 }],
    ['Mackerel sky (altocumulus)', { altocu: 1 }], ['Towering cumulus', { towering: 14, cumulus: 12 }]],
  breezy: [['Wind-blown cirrus', { cirrus: 0.8 }], ['Ragged cumulus', { cumulus: 55, scud: 14 }], ['Broken stratocumulus', { stratocu: 100 }]],
  fog: [['Low stratus', { overcast: deck(1500, 0.75, 0.2), scud: 60 }], ['Hazy, clear above', { cirrus: 0.3, scud: 20 }]],
  dusk: [['Sunset under streaked cloud', { cirrus: 0.55, altocu: 0.45 }], ['Clear sunset', {}], ['Evening cumulus', { cumulus: 40 }]],
  night: [['Clear night', {}], ['Night cumulus', { cumulus: 35 }], ['Broken night cloud', { stratocu: 70 }], ['Thin night cirrus', { cirrus: 0.6 }]],
  rain: [['Solid overcast and rain', { overcast: deck(1900, 1, 0.45), scud: 55, stratocu: 35 }], ['Showers under broken cloud', { overcast: deck(2200, 0.7, 0.35), towering: 8, scud: 30 }]],
  storm: [['Thunderheads', { storm: 10, stratocu: 30, overcast: deck(5600, 0.55, 0.5) }], ['A line of thunderstorms', { storm: 15, scud: 40, overcast: deck(2600, 0.9, 0.75) }]],
};

export function skyFor(round) {
  if (DRILL_SKIES[round.n]) return DRILL_SKIES[round.n];
  if (Number.isInteger(round.n) && round.n <= CAMPAIGN.length) return CAMPAIGN[round.n - 1];
  let s = [...String(round.n)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 11);
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  for (let i = 0; i < 4; i++) rnd();
  const choices = BY_WEATHER[round.weather] ?? BY_WEATHER.clear;
  const [label, o] = choices[Math.floor(rnd() * choices.length)];
  const side = rnd() < 0.5 ? -1 : 1;
  const sun = [side * (22 + rnd() * 26), round.weather === 'dusk' ? 6 : 14 + rnd() * 16];
  const moon = round.weather === 'night' ? [side * (32 + rnd() * 14), 19 + rnd() * 8, [0, 62, -62, 118, -118][Math.floor(rnd() * 5)]] : null;
  return S(label, { ...o, sun, moon });
}
