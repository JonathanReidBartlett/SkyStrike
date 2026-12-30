// All tuning lives here: weapons, enemy types, weather and the round ladder.
export const G = 9.81;
export const RUNWAY = { halfLen: 1500, halfWidth: 45 };
export const FLIGHT = {
  gearHeight: 3.3, rotateSpeed: 92, stallSpeed: 74, // 179 kt and 144 kt
  milThrust: 22, abThrust: 34, drag: 0.00029, airbrake: 3, wheelBrake: 2.5,
  // Fuel is % of internal tanks per second: full afterburner lasts about 4 minutes.
  abBurn: 0.42, idleBurn: 0.02, throttleBurn: 0.13,
  // Each external tank fit adds drag and costs some performance until jettisoned.
  tankDrag: 0.18, tankPenalty: 0.06,
  pitchRate: 0.85, rollRate: 2.4,
};

export const WEAPONS = {
  cannon: { name: 'VULCAN', kind: 'gun', ammo: 600, rate: 0.06, speed: 1100, range: 1800, damage: 6, hitRadius: 13, sound: 'gun' },
  hammer: { name: 'HAMMER 30', kind: 'gun', ammo: 260, rate: 0.11, speed: 1000, range: 2000, damage: 17, hitRadius: 15, sound: 'gun' },
  rail:   { name: 'RAILGUN', kind: 'gun', ammo: 24, rate: 1.1, speed: 4200, range: 3500, damage: 110, hitRadius: 14, sound: 'rail' },
  heat:   { name: 'HEATSEEKER', kind: 'missile', ammo: 2, speed: 520, turn: 1.7, range: 4000, cone: 26, lock: 1.1, damage: 110, life: 11 },
  viper:  { name: 'VIPER', kind: 'missile', ammo: 2, speed: 480, turn: 3.4, range: 2200, cone: 45, lock: 0.6, damage: 100, life: 7, flareproof: true },
  radar:  { name: 'LONGBOW', kind: 'missile', ammo: 2, speed: 700, turn: 1.3, range: 9000, cone: 18, lock: 2.0, damage: 190, life: 16 },
  swarm:  { name: 'SWARM', kind: 'missile', ammo: 2, speed: 430, turn: 2.6, range: 3500, cone: 35, lock: 0.8, damage: 45, life: 8, count: 6 },
  bomb:   { name: 'MK-82 BOMBS', kind: 'bomb', ammo: 8, damage: 240, splash: 55 },
  laser:  { name: 'LANCE LASER', kind: 'beam', ammo: Infinity, range: 2200, cone: 4, dps: 90, heatRate: 0.34, coolRate: 0.22 },
};

// flares = chance an enemy decoys one of your missiles.
export const ENEMIES = {
  drone:   { name: 'DRONE',   hp: 70,   speed: 135, turn: 0.28, gun: true, gunDamage: 0.7, missiles: 0, score: 100,  size: 0.7,  color: 0x8a8f96 },
  fighter: { name: 'BANDIT',  hp: 130,  speed: 205, turn: 0.48, gun: true, gunDamage: 0.9, missiles: 1, score: 250,  size: 1.0,  color: 0x6d3b34, flares: 0.2 },
  striker: { name: 'STRIKER', hp: 165,  speed: 225, turn: 0.57, gun: true, gunDamage: 1.1, missiles: 2, score: 400,  size: 1.05, color: 0x4a4f2c, flares: 0.3 },
  ace:     { name: 'ACE',     hp: 230,  speed: 255, turn: 0.82, gun: true, gunDamage: 1.3, missiles: 3, score: 800,  size: 1.05, color: 0x151515, flares: 0.5 },
  boss:    { name: 'WARLORD', hp: 1100, speed: 175, turn: 0.32, gun: true, gunDamage: 1.4, missiles: 8, score: 3000, size: 2.8,  color: 0x3a1b4d, flares: 0.35 },
};

// sky is the colour at the horizon (and of the haze), zenith the colour overhead.
export const WEATHER = {
  clear:    { key: 'clear', label: 'Clear skies',  sky: 0xa3c9ee, zenith: 0x2a63b8, fog: 26000, turb: 0,    wind: 0,  light: 1.0, rain: false },
  breezy:   { key: 'breezy', label: 'Crosswind',    sky: 0xa9c8e4, zenith: 0x376cae, fog: 22000, turb: 0.15, wind: 9,  light: 1.0, rain: false },
  fog:      { key: 'fog', label: 'Haze and fog', sky: 0xb4bcc4, zenith: 0x8796a8, fog: 5500,  turb: 0.1,  wind: 4,  light: 0.8, rain: false },
  dusk:     { key: 'dusk', label: 'Dusk',         sky: 0xd9825a, zenith: 0x282d62, fog: 20000, turb: 0.1,  wind: 5,  light: 0.7, rain: false },
  night:    { key: 'night', label: 'Night',        sky: 0x0d162b, zenith: 0x02040c, fog: 14000, turb: 0.1,  wind: 4,  light: 0.25, rain: false },
  rain:     { key: 'rain', label: 'Rain',         sky: 0x66727e, zenith: 0x4a5461, fog: 8000,  turb: 0.35, wind: 10, light: 0.6, rain: true },
  storm:    { key: 'storm', label: 'Thunderstorm', sky: 0x3a404c, zenith: 0x1c212c, fog: 6000,  turb: 0.75, wind: 15, light: 0.45, rain: true },
};

const R = (name, brief, o) => ({ name, brief, enemies: [], fuel: 100, weather: 'clear', theme: 'valley', from: 'land', to: 'land', ...o });
const ROUNDS = [
  R('First Solo', 'Take off, climb to 800 m, stay airborne for 30 seconds, then land.', { goal: { alt: 800, time: 30 } }),
  R('Target Practice', 'One lightly armed drone. Shoot it down and bring the jet home.', { enemies: ['drone'], theme: 'desert' }),
  R('First Contact', 'A hostile fighter with guns and one missile.', { enemies: ['fighter'], theme: 'islands', from: 'carrier', to: 'carrier' }),
  R('Crosswind', 'Two hostiles with missiles. Watch the warning and drop flares.', { enemies: ['fighter', 'striker'], weather: 'breezy', theme: 'arctic', wingman: true }),
  R('Hammer Down', 'Strike mission. Destroy the radar station and both fuel depots. Select bombs with Q and put the pipper on the target.',
    { enemies: ['fighter'], theme: 'mesa', ground: [['radar', 2600, -7200], ['depot', 3100, -7700], ['depot', 2900, -8100], ['aaa', 2400, -7600]] }),
  R('Into the Murk', 'Three bandits in haze. Trust the radar.', { enemies: ['fighter', 'fighter', 'striker'], weather: 'fog', fuel: 90, theme: 'fjord', from: 'carrier', wingman: true }),
  R('Last Light', 'Dusk intercept against a strike flight.', { enemies: ['fighter', 'striker', 'striker'], weather: 'dusk', fuel: 80, theme: 'mesa', wingman: true, rival: true }),
  R('Long Haul', 'Your drop tanks are empty and fuel is short. Find the tanker, put the probe out with V and fly it into the basket.',
    { enemies: ['fighter', 'striker'], theme: 'desert', fuel: 32, dryTanks: true, tanker: true, wingman: true }),
  R('SAM Alley', 'Two missile sites guard a command bunker. Stay low and put hills between you and their radar.',
    { enemies: ['striker'], theme: 'autumn', wingman: true, ground: [['bunker', 3400, -8600], ['radar', 3900, -8200], ['sam', 2400, -8000], ['sam', 4600, -9200], ['aaa', 3200, -8300]] }),
  R('Night Watch', 'Night fight with less fuel.', { enemies: ['fighter', 'striker', 'striker', 'drone'], weather: 'night', fuel: 75, theme: 'ocean', from: 'carrier', to: 'carrier', wingman: true }),
  R('Ace in the Rain', 'An ace leads this flight.', { enemies: ['striker', 'fighter', 'ace', 'fighter'], weather: 'rain', fuel: 70, theme: 'islands', to: 'carrier', wingman: true, rival: true }),
  R('Thunderhead', 'Heavy turbulence, two aces, limited fuel.', { enemies: ['striker', 'ace', 'striker', 'ace', 'fighter'], weather: 'storm', fuel: 65, theme: 'volcanic', wingman: true, rival: true, tanker: true }),
  R('The Warlord', 'A heavy gunship and its escorts. Finish it.', { enemies: ['ace', 'striker', 'boss', 'ace'], weather: 'storm', fuel: 75, theme: 'fjord', from: 'carrier', to: 'carrier', wingman: true, rival: true, tanker: true }),
];

/** Practice sorties that are always open. */
export const DRILLS = {
  cq: R('Carrier Qualification', 'Catapult off the deck, circle round, then trap: gear and hook down, follow the meatball.',
    { drill: true, goal: { alt: 250, time: 8 }, theme: 'ocean', from: 'carrier', to: 'carrier', label: 'Carrier quals' }),
  strike: R('Strike Range', 'Bomb the targets. Watch the SAM site: hills hide you from it.',
    { drill: true, theme: 'mesa', label: 'Strike range', ground: [['depot', 2400, -6900], ['radar', 2900, -7600], ['aaa', 2500, -7800], ['sam', 4200, -8600]] }),
  nq: R('Night Traps', 'The same pattern at night with a moving deck.',
    { drill: true, goal: { alt: 250, time: 8 }, theme: 'ocean', weather: 'night', from: 'carrier', to: 'carrier', label: 'Night traps' }),
  tank: R('Tanker Practice', 'You start behind the tanker. Probe out with V, ease up to its speed and fly into the basket. Take on 25% fuel.',
    { drill: true, goal: { refuel: 25 }, tanker: true, airstart: true, fuel: 40, theme: 'valley', label: 'Tanker practice' }),
};

// The daily challenge is built from the date, so everyone gets the same setup that day.
export function dailyRound(date) {
  let s = [...date].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  for (let i = 0; i < 4; i++) rnd();
  const strike = rnd() < 0.3;
  const theme = strike ? pick(['mesa', 'desert', 'autumn']) : pick(['valley', 'desert', 'islands', 'arctic', 'autumn', 'city', 'volcanic', 'mesa', 'fjord', 'ocean']);
  const sea = () => (theme === 'ocean' ? 'carrier' : theme === 'islands' || theme === 'fjord' ? pick(['land', 'carrier']) : 'land');
  const enemies = Array.from({ length: strike ? 1 : 3 + Math.floor(rnd() * 2) }, () => pick(['drone', 'fighter', 'fighter', 'striker', 'striker', 'ace']));
  return R(`Daily Challenge ${date}`, "Today's mission: same setup for everyone, standard loadout. Score as high as you can.", {
    enemies, theme, from: sea(), to: sea(), weather: pick(['clear', 'breezy', 'fog', 'dusk', 'night', 'rain']), fuel: 70 + Math.floor(rnd() * 5) * 5,
    wingman: rnd() < 0.5, drill: true, daily: date,
    ...(strike && { ground: [['radar', 2600, -7200], ['depot', 3100, -7700], ['depot', 2900, -8100], ['aaa', 2400, -7600]] }),
  });
}

// Rounds past 10 are generated: more and nastier enemies, rotating weather.
export function getRound(n) {
  if (DRILLS[n]) return { n, ...DRILLS[n] };
  if (String(n).startsWith('daily:')) return { n, ...dailyRound(n.slice(6)) };
  if (n <= ROUNDS.length) return { n, ...ROUNDS[n - 1] };
  const extra = n - ROUNDS.length;
  const enemies = [];
  for (let i = 0; i < Math.min(5 + extra, 12); i++) enemies.push(i % 3 === 0 ? 'ace' : 'striker');
  if (n % 5 === 0) enemies.push('boss');
  const weather = ['night', 'rain', 'storm', 'fog'][extra % 4];
  const theme = ['valley', 'desert', 'islands', 'arctic', 'autumn', 'city', 'volcanic', 'mesa'][extra % 8];
  const sea = theme === 'islands';
  return { n, theme, from: sea ? 'carrier' : 'land', to: sea ? 'carrier' : 'land', name: `Endless ${extra}`, brief: 'Survive. It only gets harder.', wingman: true, tanker: extra % 3 === 0, rival: extra % 2 === 0, enemies, weather, fuel: Math.max(55, 75 - extra) };
}
export const CAMPAIGN_LENGTH = ROUNDS.length;
