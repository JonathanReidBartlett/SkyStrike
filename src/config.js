// All tuning lives here: weapons, enemy types, weather and the round ladder.
export const G = 9.81;
export const RUNWAY = { halfLen: 1500, halfWidth: 45 };
export const FLIGHT = {
  gearHeight: 2.6, rotateSpeed: 75, stallSpeed: 68,
  milThrust: 22, abThrust: 34, drag: 0.00029,
  pitchRate: 0.85, rollRate: 2.4,
};

export const WEAPONS = {
  cannon:  { name: 'CANNON',     unlock: 2, ammo: 600, rate: 0.06, speed: 1100, range: 1800, damage: 7 },
  heat:    { name: 'HEATSEEKER', unlock: 3, ammo: 4, speed: 520, turn: 1.7, range: 4000, cone: 28, lock: 1.0, damage: 110, life: 11, decoy: 'flare' },
  radar:   { name: 'LONGBOW',    unlock: 5, ammo: 3, speed: 680, turn: 1.3, range: 9000, cone: 18, lock: 2.0, damage: 150, life: 16, decoy: 'flare' },
  laser:   { name: 'LANCE LASER',unlock: 7, ammo: Infinity, range: 2200, cone: 4, dps: 85, heatRate: 0.34, coolRate: 0.22 },
  swarm:   { name: 'SWARM PODS', unlock: 8, ammo: 3, speed: 430, turn: 2.6, range: 3500, cone: 35, lock: 0.8, damage: 45, life: 8, count: 6, decoy: 'flare' },
};

export const ENEMIES = {
  drone:   { name: 'DRONE',   hp: 40,  speed: 130, turn: 0.22, gun: false, missiles: 0, score: 100, size: 0.7, color: 0x8a8f96 },
  fighter: { name: 'BANDIT',  hp: 100, speed: 200, turn: 0.45, gun: true,  missiles: 0, score: 250, size: 1.0, color: 0x6d3b34 },
  striker: { name: 'STRIKER', hp: 120, speed: 220, turn: 0.55, gun: true,  missiles: 2, score: 400, size: 1.05, color: 0x4a4f2c },
  ace:     { name: 'ACE',     hp: 180, speed: 250, turn: 0.80, gun: true,  missiles: 3, score: 800, size: 1.05, color: 0x151515, flares: 0.5 },
  boss:    { name: 'WARLORD', hp: 900, speed: 170, turn: 0.28, gun: true,  missiles: 8, score: 3000, size: 2.8, color: 0x3a1b4d, flares: 0.35 },
};

export const WEATHER = {
  clear:    { label: 'Clear skies',  sky: 0x78b4e8, fog: 26000, turb: 0,    wind: 0,  light: 1.0, rain: false, clouds: 30 },
  breezy:   { label: 'Crosswind',    sky: 0x86b6dd, fog: 22000, turb: 0.15, wind: 9,  light: 1.0, rain: false, clouds: 60 },
  fog:      { label: 'Haze and fog', sky: 0xb4bcc4, fog: 5500,  turb: 0.1,  wind: 4,  light: 0.8, rain: false, clouds: 60 },
  dusk:     { label: 'Dusk',         sky: 0xd9825a, fog: 20000, turb: 0.1,  wind: 5,  light: 0.7, rain: false, clouds: 45 },
  night:    { label: 'Night',        sky: 0x070b1a, fog: 14000, turb: 0.1,  wind: 4,  light: 0.25, rain: false, clouds: 20 },
  rain:     { label: 'Rain',         sky: 0x66727e, fog: 8000,  turb: 0.35, wind: 10, light: 0.6, rain: true,  clouds: 90 },
  storm:    { label: 'Thunderstorm', sky: 0x343a46, fog: 6000,  turb: 0.75, wind: 15, light: 0.45, rain: true, clouds: 120 },
};

const R = (name, brief, o) => ({ name, brief, enemies: [], fuel: 100, weather: 'clear', ...o });
const ROUNDS = [
  R('First Solo', 'Take off, climb to 800 m, stay airborne for 30 seconds, then land.', { goal: { alt: 800, time: 30 } }),
  R('Target Practice', 'One unarmed drone. Shoot it down with the cannon and bring the jet home.', { enemies: ['drone'] }),
  R('First Contact', 'A hostile fighter with guns. Heatseekers are now loaded.', { enemies: ['fighter'] }),
  R('Crosswind', 'Two hostiles, one carrying missiles. Watch the warning and drop flares.', { enemies: ['fighter', 'striker'], weather: 'breezy' }),
  R('Into the Murk', 'Three bandits in haze. Trust the radar. Longbow missiles unlocked.', { enemies: ['fighter', 'fighter', 'striker'], weather: 'fog', fuel: 90 }),
  R('Last Light', 'Dusk intercept against a strike flight.', { enemies: ['fighter', 'striker', 'striker'], weather: 'dusk', fuel: 80 }),
  R('Night Watch', 'Night fight with less fuel. Lance laser unlocked.', { enemies: ['fighter', 'striker', 'striker', 'drone'], weather: 'night', fuel: 75 }),
  R('Ace in the Rain', 'An ace leads this flight. Swarm pods unlocked.', { enemies: ['striker', 'fighter', 'ace', 'fighter'], weather: 'rain', fuel: 70 }),
  R('Thunderhead', 'Heavy turbulence, two aces, limited fuel.', { enemies: ['striker', 'ace', 'striker', 'ace', 'fighter'], weather: 'storm', fuel: 65 }),
  R('The Warlord', 'A heavy gunship and its escorts. Finish it.', { enemies: ['ace', 'striker', 'boss', 'ace'], weather: 'storm', fuel: 75 }),
];

// Rounds past 10 are generated: more and nastier enemies, rotating weather.
export function getRound(n) {
  if (n <= ROUNDS.length) return { n, ...ROUNDS[n - 1] };
  const extra = n - ROUNDS.length;
  const enemies = [];
  for (let i = 0; i < Math.min(5 + extra, 12); i++) enemies.push(i % 3 === 0 ? 'ace' : 'striker');
  if (n % 5 === 0) enemies.push('boss');
  const weather = ['night', 'rain', 'storm', 'fog'][extra % 4];
  return { n, name: `Endless ${extra}`, brief: 'Survive. It only gets harder.', enemies, weather, fuel: Math.max(55, 75 - extra) };
}
export const CAMPAIGN_LENGTH = ROUNDS.length;
