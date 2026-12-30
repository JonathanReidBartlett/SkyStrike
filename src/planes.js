// The six jets you can fly. No DOM or three.js. The order and size of the differences follow
// the real aircraft, squeezed to suit the game (a real F-22 is far harder to see than this).
//   milThrust/abThrust  acceleration, m/s^2      drag     sets top speed with thrust
//   airbrake            extra braking            pitch/roll  how fast it turns and rolls
//   tough               divides damage taken     capacity    weapon weight it can lift
//   rcs                 how big it looks on radar (Super Hornet = 1)
export const PLANES = [
  {
    id: 'hornet', name: 'F/A-18E Super Hornet', short: 'Super Hornet', price: 0, carrier: true, engines: 2,
    about: 'The all-rounder, and at home on a carrier. Nothing it does badly.',
    milThrust: 22, abThrust: 34, drag: 0.00029, airbrake: 3, pitch: 1, roll: 1, stall: 74, rotate: 92,
    tough: 1, capacity: 14, rcs: 1, bombs: 8,
    tanks: [[-3.5, -0.8, 1.2], [3.5, -0.8, 1.2], [0, -1.12, 1.2]],
  },
  {
    id: 'f16', name: 'F-16C Fighting Falcon', short: 'Falcon', price: 800, carrier: false, engines: 1,
    about: 'Small and light, and the sharpest in a turning fight. It cannot take many hits.',
    milThrust: 25, abThrust: 39, drag: 0.000295, airbrake: 2.8, pitch: 1.2, roll: 1.25, stall: 76, rotate: 94,
    tough: 0.75, capacity: 11, rcs: 0.9, bombs: 6,
    tanks: [[-3.1, -0.85, 1.2], [3.1, -0.85, 1.2], [0, -1.45, 1.6]],
  },
  {
    id: 'a10', name: 'A-10C Thunderbolt II', short: 'Warthog', price: 1000, carrier: false, engines: 2,
    about: 'Slow, with no afterburner, but very hard to kill. Carries the most and has its own 30 mm cannon.',
    milThrust: 16, abThrust: 16, drag: 0.00036, airbrake: 6, pitch: 1.05, roll: 0.75, stall: 56, rotate: 70,
    tough: 2, capacity: 19, rcs: 1.6, bombs: 8, noAfterburner: true, gun: { ammo: 400 },
    tanks: [[-3.9, -1.2, 0.5], [3.9, -1.2, 0.5], [0, -1.35, 0.8]],
  },
  {
    id: 'f14', name: 'F-14D Tomcat', short: 'Tomcat', price: 1400, carrier: true, engines: 2,
    about: 'Swing wings and a very high top speed. Big, so it rolls slowly and shows up on radar.',
    milThrust: 22, abThrust: 35, drag: 0.000225, airbrake: 3.6, pitch: 0.88, roll: 0.72, stall: 66, rotate: 84,
    tough: 1.2, capacity: 16, rcs: 1.5, bombs: 8,
    tanks: [[-1.95, -1.65, 0.6], [1.95, -1.65, 0.6], [0, -0.85, -2.6]],
  },
  {
    id: 'f35c', name: 'F-35C Lightning II', short: 'Lightning', price: 2200, carrier: true, engines: 1,
    about: 'Stealth for the carrier. Weapons ride inside, so enemies find you late. Not the fastest.',
    milThrust: 21.5, abThrust: 32, drag: 0.00032, airbrake: 2.4, pitch: 0.98, roll: 0.92, stall: 70, rotate: 88,
    tough: 1, capacity: 12, rcs: 0.4, bombs: 6, internal: true,
    tanks: [[-3.6, -0.85, 1.2], [3.6, -0.85, 1.2], [0, -1.25, 1.2]],
  },
  {
    id: 'f22', name: 'F-22A Raptor', short: 'Raptor', price: 3200, carrier: false, engines: 2,
    about: 'The stealthiest, and very fast with or without afterburner. Vectoring nozzles whip the nose round.',
    milThrust: 27, abThrust: 40, drag: 0.00027, airbrake: 2.6, pitch: 1.2, roll: 1.1, stall: 72, rotate: 90,
    tough: 0.95, capacity: 12, rcs: 0.25, bombs: 6, internal: true,
    tanks: [[-3.6, -0.85, 1.4], [3.6, -0.85, 1.4], [0, -1.3, 1.4]],
  },
];

export const planeById = (id) => PLANES.find((p) => p.id === id) ?? PLANES[0];
export const needsCarrier = (round) => round.from === 'carrier' || round.to === 'carrier';
/** The jet that actually flies a mission: land-based types can't go to sea. */
export const planeFor = (id, round) => {
  const p = planeById(id);
  return needsCarrier(round) && !p.carrier ? PLANES[0] : p;
};

/** Radar signature right now. External tanks spoil a stealth jet's shape until dropped. */
export const signature = (spec, tanks = 0) => spec.rcs + (tanks ? (spec.internal ? 0.35 : 0.1) : 0);
/** Scales how far away, and how quickly, enemy radar can lock on. */
export const radarReach = (spec, tanks) => Math.sqrt(signature(spec, tanks));

export const LOCK_RANGE = 4500;
const KT = 1.944;

/** The figures shown in the hangar, worked out from the same numbers the flight model uses. */
export function figures(spec, pitchRate = 0.85) {
  const topMs = Math.sqrt(spec.abThrust / spec.drag);
  // seconds to get from one speed to the other in level flight
  const time = (from, to, thrust, brake) => {
    let v = from / KT, t = 0;
    const goal = to / KT, up = goal > v;
    while ((up ? v < goal : v > goal) && t < 60) {
      v += (thrust - spec.drag * v * v - brake) * 0.02;
      t += 0.02;
    }
    return t;
  };
  const v = 170, rate = spec.pitch * (pitchRate + Math.min(0.42, 55 / v));
  return {
    top: Math.round((topMs * KT) / 5) * 5,
    accel: time(200, 350, spec.abThrust, 0),
    brake: time(350, 200, 0, spec.airbrake),
    turnTime: (2 * Math.PI) / rate,
    turnRadius: v / rate,
    armor: spec.tough,
    load: spec.capacity,
    lockKm: (LOCK_RANGE * radarReach(spec)) / 1000,
  };
}
