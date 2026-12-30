// Geometry of the places you can launch from and land on. No DOM or three.js, so it tests headless.
// The carrier is modelled on a US Navy CATOBAR ship: bow catapults, an angled landing deck and four wires.
import { RUNWAY, FLIGHT } from './config.js';

export const CARRIER = { x: 3200, z: 0, deck: 20, halfLen: 170, halfWidth: 38, angle: (9 * Math.PI) / 180 };
/** Distances are metres up the angled deck from the ramp (stern). */
export const LANDING = { length: 235, halfWidth: 22, aim: 76, wires: [55, 70, 85, 100], slope: 0.065 };
export const CATAPULT = { x: CARRIER.x + 14, z: CARRIER.z - 12, accel: 40, endSpeed: 108 };
export const ISLAND = { x0: CARRIER.x + 25, x1: CARRIER.x + 37, z0: CARRIER.z - 5, z1: CARRIER.z + 45, height: 30 };

const ax = -Math.sin(CARRIER.angle), az = -Math.cos(CARRIER.angle); // up the landing deck
const rx = Math.cos(CARRIER.angle), rz = -Math.sin(CARRIER.angle); // to the pilot's right
const rampX = CARRIER.x, rampZ = CARRIER.z + CARRIER.halfLen;

export const toLanding = (pos) => {
  const dx = pos.x - rampX, dz = pos.z - rampZ;
  return { s: dx * ax + dz * az, off: dx * rx + dz * rz };
};
export const fromLanding = (s, off = 0) => ({ x: rampX + ax * s + rx * off, z: rampZ + az * s + rz * off });

/** The deck rises and falls with the sea. */
export const deckMotion = (t, sea) => ({ heave: sea * 1.4 * Math.sin(t * 0.7), pitch: sea * 0.007 * Math.sin(t * 0.55 + 1) });
export const deckY = (z, t, sea) => {
  const m = deckMotion(t, sea);
  return CARRIER.deck + m.heave + (CARRIER.z - z) * m.pitch;
};
export const onDeck = (pos) => Math.abs(pos.x - CARRIER.x) <= CARRIER.halfWidth && Math.abs(pos.z - CARRIER.z) <= CARRIER.halfLen;
export const hitsIsland = (pos) =>
  pos.x > ISLAND.x0 - 4 && pos.x < ISLAND.x1 + 4 && pos.z > ISLAND.z0 && pos.z < ISLAND.z1 && pos.y < CARRIER.deck + ISLAND.height;

/** Height of the jet's centre when it sits at the start of a catapult or runway. */
export const startOf = (kind) =>
  kind === 'carrier'
    ? { x: CATAPULT.x, y: CARRIER.deck + FLIGHT.gearHeight, z: CATAPULT.z }
    : { x: 0, y: FLIGHT.gearHeight, z: RUNWAY.halfLen - 100 };
