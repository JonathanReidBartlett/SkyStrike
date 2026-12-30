// Balance probe: a simple bot plays every round. Run with: npm run balance
import { createGame, stepGame, dropFlares, currentWeapon, deckState, jettisonTanks } from '../src/game.js';
import { wingUp, orderWingman } from '../src/wingman.js';
import { autoland, steer } from '../src/autopilot.js';
import { forwardOf } from '../src/flight.js';
import { defaultLoadout } from '../src/arsenal.js';
import { heightAt } from '../src/terrain.js';
import { PLANES } from '../src/planes.js';
import { CAMPAIGN_LENGTH } from '../src/config.js';

const UPGRADED = { gun: 'vulcan', items: { heat: 2, longbow: 1, towed: 1, flares: 1 } };
// `npm run balance -- 30 upgraded` flies a jet with store purchases.
const LOADOUT = process.argv[3] === 'upgraded' ? UPGRADED : defaultLoadout();
const DT = 1 / 60, N = Number(process.argv[2] ?? 30);
for (const { id: PLANE } of PLANES) for (const n of [2, 4, 7, 10]) {
  if (n > CAMPAIGN_LENGTH) continue;
  let won = 0, cleared = 0, time = 0; const why = {};
  for (let i = 0; i < N; i++) {
    const g = createGame(n, LOADOUT, { plane: PLANE }), land = {};
    let extend = 0;
    let t = 0, reached = false;
    for (; t < 600 && g.phase !== 'won' && g.phase !== 'failed'; t += DT) {
      const p = g.plane, e = g.target;
      let cmd;
      if (p.cat) cmd = { pitch: 0, roll: 0, throttle: 1 };
      else if (p.onGround && g.phase !== 'return') cmd = { pitch: p.speed > p.spec.rotate + 3 ? 0.6 : 0, roll: 0, throttle: 1 };
      else if (g.phase === 'return') { reached = true; cmd = autoland(p, land, g.round.to, deckState(g)); }
      else if (!e || p.pos.y < 450) cmd = steer(p, 0, 0.22, 0.9);
      else {
        const to = e.pos.clone().sub(p.pos), d = to.length();
        const off = to.clone().normalize().angleTo(forwardOf(p.quat));
        if (d < 800 && off > 0.9) extend = 6;
        extend -= DT;
        cmd = steer(p, extend > 0 ? Math.atan2(-to.x, to.z) : Math.atan2(to.x, -to.z), Math.max(-0.5, Math.min(0.7, Math.asin(to.y / d))), d > 900 ? 0.9 : 0.55);
        // Use missiles while they last, then switch to guns.
        const k = currentWeapon(g);
        if (k !== 'cannon' && k !== 'laser' && g.ammo[k] === 0) g.weapon = Math.max(0, g.weapons.findIndex((w) => g.ammo[w] > 0 && w !== 'cannon'));
        cmd.fire = d < 1500; cmd.firePressed = g.locked;
      }
      if (!p.onGround && g.phase !== 'return' && p.pos.y < heightAt(p.pos.x, p.pos.z) + 500 && cmd.pitch < 0.2) cmd = { ...cmd, ...steer(p, Math.atan2(forwardOf(p.quat).x, -forwardOf(p.quat).z), 0.35, 1) };
      if (g.missiles.some((m) => m.hostile && !m.decoy && m.pos.distanceTo(p.pos) < 900)) dropFlares(g);
      if (g.enemies.length) jettisonTanks(g); // players drop tanks when the fight starts
      if (wingUp(g) && g.wing.order !== 'cover') orderWingman(g);
      if (g.round.dryTanks) g.taken = 20; // the bot can't find the tanker...
      if (g.round.dryTanks && p.fuel < 25) p.fuel = 80; // ...so top it up
      stepGame(g, cmd, DT); g.events.length = 0;
    }
    if (g.phase === 'won') { won++; time += t; } else why[g.reason || 'timeout'] = (why[g.reason || 'timeout'] || 0) + 1;
    if (reached) cleared++;
  }
  console.log(`${PLANE} R${n}\tcleared ${Math.round(100 * cleared / N)}%\tlanded ${Math.round(100 * won / N)}%\tavg ${won ? Math.round(time / won) : '-'}s\t${JSON.stringify(why)}`);
}
