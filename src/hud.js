// 2D overlay: cockpit frame, instruments, radar, targeting and warnings.
import * as THREE from 'three';
import { WEAPONS, FLIGHT } from './config.js';
import { attitude, forwardOf, mach } from './flight.js';
import { objectiveText, currentWeapon, threats, deckState, releaseVelocity } from './game.js';
import { impactPoint } from './ground.js';
import { FAILURES } from './damage.js';
import { LANDING, CARRIER, toLanding, deckY } from './bases.js';
import { wingUp, ORDERS, CALLSIGN } from './wingman.js';
import { createCockpit, dashLayout } from './cockpit.js';
import { droguePos, probePos, fuelCap } from './tanker.js';

const GREEN = '#53ff9a', AMBER = '#ffc247', RED = '#ff5148', BLUE = '#6fc3ff';
const v = new THREE.Vector3();

export function createHud(canvas) {
  const ctx = canvas.getContext('2d');
  let keys = false, W = 0, H = 0, message = '', messageT = 0, hitT = 0, call = '', callT = 0, callColor = BLUE;

  const cockpit = createCockpit(ctx);
  let floor = 0; // where the dash starts; text stays above it
  function resize(w, h) {
    const r = Math.min(window.devicePixelRatio, 2);
    W = w; H = h;
    canvas.width = w * r; canvas.height = h * r;
    ctx.setTransform(r, 0, 0, r, 0, 0);
  }
  const text = (s, x, y, size = 14, color = GREEN, align = 'center') => {
    ctx.font = `bold ${size}px ui-monospace, Menlo, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,.6)';
    ctx.strokeText(s, x, y);
    ctx.fillStyle = color;
    ctx.fillText(s, x, y);
  };
  const line = (pts, color = GREEN, width = 2) => {
    ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  };
  const circle = (x, y, r, color = GREEN, width = 2) => {
    ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
  };
  function project(pos, camera) {
    v.copy(pos).applyMatrix4(camera.matrixWorldInverse);
    const behind = v.z > 0, cx = v.x, cy = v.y;
    v.applyMatrix4(camera.projectionMatrix);
    return { x: ((v.x + 1) / 2) * W, y: ((1 - v.y) / 2) * H, behind, cx, cy };
  }

  /** Where the radar sits when it isn't inside the cockpit's left display. */
  function radarSpot() {
    const tall = W < 620, R = tall ? 52 : Math.min(64, H * 0.16);
    return [tall ? W - R - 12 : W / 2 - Math.min(150, W * 0.19), tall ? 66 + R : H - R - 10, R];
  }

  function radar(g, att, x, y, R) {
    const range = 8000;
    ctx.fillStyle = 'rgba(4,20,12,.82)';
    ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
    circle(x, y, R); circle(x, y, R / 2, 'rgba(83,255,154,.35)', 1);
    if (g.plane.fail.radar && Math.floor(g.time * 3) % 5 < 4) { text('RADAR OUT', x, y, 12, AMBER); return; }
    const sweep = (g.time * 2.5) % (Math.PI * 2);
    line([[x, y], [x + Math.sin(sweep) * R, y - Math.cos(sweep) * R]], 'rgba(83,255,154,.5)', 1);
    const p = g.plane.pos, c = Math.cos(att.heading), s = Math.sin(att.heading);
    const map = (q) => {
      const dx = q.x - p.x, dz = q.z - p.z;
      let rx = (dx * c + dz * s) * (R / range), ry = (-dx * s + dz * c) * (R / range);
      const d = Math.hypot(rx, ry);
      if (d > R - 4) { rx *= (R - 4) / d; ry *= (R - 4) / d; }
      return [x + rx, y + ry];
    };
    line([map({ x: 0, z: 1500 }), map({ x: 0, z: -1500 })], '#ffffff', 3);
    if (g.atSea) line([map({ x: CARRIER.x, z: CARRIER.z + 170 }), map({ x: CARRIER.x, z: CARRIER.z - 170 })], '#6fc3ff', 6);
    for (const e of g.enemies) {
      const [ex, ey] = map(e.pos), big = e.type === 'boss' ? 6 : 3.5;
      ctx.fillStyle = RED; ctx.fillRect(ex - big, ey - big, big * 2, big * 2);
      if (e === g.target) circle(ex, ey, big + 3, '#fff', 1);
      text(e.pos.y > p.y + 150 ? '▲' : e.pos.y < p.y - 150 ? '▼' : '', ex + 9, ey, 8, RED);
    }
    for (const t of g.ground) {
      if (t.dead) continue;
      const [tx, ty] = map(t.pos), r = 4;
      line([[tx, ty - r], [tx + r, ty], [tx, ty + r], [tx - r, ty], [tx, ty - r]], t.def.required ? AMBER : RED, 1.5);
    }
    if (wingUp(g)) { const [wx, wy] = map(g.wing.pos); line([[wx, wy - 6], [wx + 4, wy + 4], [wx - 4, wy + 4], [wx, wy - 6]], BLUE, 2); }
    if (g.tanker) { const [tx, ty] = map(g.tanker.pos); circle(tx, ty, 5, BLUE, 2); text('T', tx, ty, 8, BLUE); }
    for (const m of g.missiles) if (m.hostile) { const [mx, my] = map(m.pos); circle(mx, my, 3, AMBER); }
    line([[x, y - 7], [x + 5, y + 5], [x - 5, y + 5], [x, y - 7]]);
  }

  /** The combiner glass in the cockpit view. */
  function glassBox(dashTop) {
    const narrow = W < 620, half = narrow ? W * 0.4 : Math.min(W * 0.2, H * 0.42);
    const y = H * (narrow ? 0.22 : 0.13);
    return { half, x: W / 2 - half, y, w: half * 2, h: (narrow ? dashTop - 16 : dashTop) - y };
  }

  /** Pitch ladder, fixed to the real horizon outside. */
  function ladder(g, camera, att, glass, from) {
    const h = att.heading, along = [Math.sin(h), -Math.cos(h)], across = [Math.cos(h), Math.sin(h)];
    ctx.save();
    ctx.beginPath(); ctx.rect(glass.x + 34, from, glass.w - 68, glass.y + glass.h - 10 - from); ctx.clip();
    const at = (el, side) => {
      const c = Math.cos(el), s = Math.tan(side);
      return project(new THREE.Vector3(along[0] * c + across[0] * s, Math.sin(el), along[1] * c + across[1] * s).multiplyScalar(1000).add(camera.position), camera);
    };
    for (let deg = -60; deg <= 60; deg += 10) {
      const el = (deg * Math.PI) / 180, outer = deg ? 0.1 : 0.22;
      ctx.setLineDash(deg < 0 ? [5, 4] : []);
      for (const d of [-1, 1]) {
        const a = at(el, 0.045 * d), b = at(el, outer * d);
        if (a.behind || b.behind) continue;
        const tick = deg > 0 ? 5 : deg < 0 ? -5 : 0, len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const nx = (-(b.y - a.y) / len) * d, ny = ((b.x - a.x) / len) * d; // toward the horizon
        line([[a.x, a.y], [b.x, b.y], [b.x + nx * tick, b.y + ny * tick]], 'rgba(83,255,154,.75)', 1.3);
        if (deg) text(String(Math.abs(deg)), b.x + d * 9, b.y, 9, 'rgba(83,255,154,.85)');
      }
    }
    ctx.restore();
  }

  function headingTape(att, y, half) {
    const hdg = ((att.heading * 180) / Math.PI + 360) % 360, per = half / 24;
    ctx.save();
    ctx.beginPath(); ctx.rect(W / 2 - half, y - 14, half * 2, 30); ctx.clip();
    for (let d = Math.ceil((hdg - 26) / 5) * 5; d <= hdg + 26; d += 5) {
      const x = W / 2 + (d - hdg) * per;
      line([[x, y + 3], [x, y + (d % 10 ? 6 : 9)]], GREEN, 1.3);
      if (d % 10 === 0 && Math.abs(x - W / 2) > 20) text(String(((d + 360) % 360) / 10).padStart(2, '0'), x, y - 4, 10);
    }
    ctx.restore();
    ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fillRect(W / 2 - 18, y - 12, 36, 15);
    line([[W / 2 - 18, y - 12], [W / 2 + 18, y - 12], [W / 2 + 18, y + 3], [W / 2 - 18, y + 3], [W / 2 - 18, y - 12]], GREEN, 1);
    text(String(Math.round(hdg) % 360).padStart(3, '0'), W / 2, y - 4.5, 11);
    line([[W / 2 - 4, y + 13], [W / 2, y + 8], [W / 2 + 4, y + 13]], GREEN, 1.5);
  }

  /** A boxed figure that points at the middle of the HUD, as airspeed and altitude do. */
  function window_(value, unit, x, y, dir) {
    const w = 27, pts = [[x - w, y - 10], [x + w, y - 10], [x + w, y + 10], [x - w, y + 10]];
    if (dir > 0) pts.splice(2, 0, [x + w + 7, y]); else pts.push([x - w - 7, y]);
    ctx.fillStyle = 'rgba(0,0,0,.28)';
    ctx.beginPath(); pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py))); ctx.fill();
    line([...pts, pts[0]], GREEN, 1.3);
    text(value, x, y, 14);
    text(unit, x, y - 17, 9);
  }

  /** Glideslope ball and line-up, plus the landing signal officer's calls. */
  function meatball(g, glassMid) {
    const p = g.plane;
    if (g.round.to !== 'carrier' || g.phase !== 'return' || p.onGround) return;
    const { s, off } = toLanding(p.pos), d = LANDING.aim - s, deck = deckState(g);
    if (d < 0 || d > 4000 || Math.abs(off) > 700) return;
    const tol = Math.max(6, d * 0.02);
    const err = (p.pos.y - (deckY(CARRIER.z, deck.t, deck.sea) + FLIGHT.gearHeight + d * LANDING.slope)) / tol;
    const x = W < 620 ? 34 : glassMid ?? W * 0.29, y = H * 0.45, clamp = (v) => Math.max(-1, Math.min(1, v));
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    ctx.fillRect(x - 24, y - 52, 48, 104);
    line([[x - 22, y], [x - 9, y]], GREEN, 5);
    line([[x + 9, y], [x + 22, y]], GREEN, 5);
    ctx.fillStyle = err < -1 ? RED : AMBER;
    ctx.beginPath(); ctx.arc(x, y - clamp(err / 2) * 44, 8, 0, 7); ctx.fill();
    // line-up needle: fly toward it
    const lx = x - clamp(off / Math.max(30, d * 0.12)) * 22;
    line([[lx, y + 56], [lx, y + 70]], '#fff', 3);
    line([[x, y + 54], [x, y + 72]], 'rgba(255,255,255,.4)', 1);
    const call = err < -1.2 ? 'POWER - YOU ARE LOW' : err > 1.4 ? 'YOU ARE HIGH'
      : Math.abs(off) > Math.max(16, d * 0.05) ? (off > 0 ? 'COME LEFT' : 'COME RIGHT')
      : p.speed > 130 ? 'FAST - EASE OFF' : p.speed < 92 ? 'SLOW - POWER' : 'ON GLIDESLOPE';
    text(call, W / 2, Math.min(H * 0.74, floor - 13), 14, call === 'ON GLIDESLOPE' ? GREEN : AMBER);
  }

  /** Surface targets, and the bomb pipper showing where a release now would land. */
  function strike(g, camera) {
    const p = g.plane;
    for (const t of g.ground) {
      if (t.dead) continue;
      const s = project(v.set(t.pos.x, t.pos.y + 10, t.pos.z).clone(), camera);
      const d = Math.hypot(t.pos.x - p.pos.x, t.pos.z - p.pos.z);
      if (s.behind || s.x < 10 || s.x > W - 10 || s.y < 10 || s.y > H - 10 || d > 14000) continue;
      const color = t.def.required ? AMBER : RED, r = 9;
      line([[s.x, s.y - r], [s.x + r, s.y], [s.x, s.y + r], [s.x - r, s.y], [s.x, s.y - r]], color, 2);
      if (d < 7000) text(`${t.def.name} ${(d / 1000).toFixed(1)}`, s.x, s.y - 18, 10, color);
    }
    if (currentWeapon(g) !== 'bomb' || p.onGround || !g.ammo.bomb) return;
    const hit = impactPoint(p.pos, releaseVelocity(p));
    if (!hit) return;
    const s = project(v.set(hit.x, hit.y, hit.z).clone(), camera);
    if (s.behind) return;
    const on = g.ground.some((t) => !t.dead && Math.hypot(t.pos.x - hit.x, t.pos.z - hit.z) < t.def.radius + 30);
    const color = on ? RED : GREEN, y = Math.min(H - 30, s.y);
    const nose = project(p.pos.clone().addScaledVector(forwardOf(p.quat), 1200), camera);
    line([[nose.x, nose.y + 16], [s.x, y - 12]], color, 1);
    circle(s.x, y, 12, color, 2);
    circle(s.x, y, 2, color, 2);
    if (on) text('RELEASE', s.x, y + 24, 13, RED);
  }

  /** Wingman label, tanker marker and, with the probe out, a steering box for the basket. */
  function friends(g, camera) {
    const p = g.plane;
    const mark = (pos, label, color) => {
      const s = project(v.copy(pos).clone(), camera);
      if (s.behind || s.x < 20 || s.x > W - 20 || s.y < 20 || s.y > H - 20) return;
      line([[s.x - 8, s.y + 6], [s.x, s.y - 7], [s.x + 8, s.y + 6]], color, 2);
      text(label, s.x, s.y - 18, 10, color);
    };
    if (wingUp(g)) {
      const far = g.wing.pos.distanceTo(p.pos);
      mark(g.wing.pos, far < 150 ? CALLSIGN : `${CALLSIGN} ${(far / 1000).toFixed(1)}`, BLUE);
    }
    if (!g.tanker) return;
    const gap = droguePos(g.tanker).sub(probePos(p)), d = gap.length();
    if (d > 250) mark(g.tanker.pos, `TANKER ${(p.pos.distanceTo(g.tanker.pos) / 1000).toFixed(1)}`, BLUE);
    if (!p.probe || p.onGround) return;
    if (g.contact) {
      text(`CONTACT - TAKING ON FUEL, ${Math.floor((100 * p.fuel) / fuelCap(g))}% FULL`, W / 2, Math.min(H * 0.74, floor - 14), 14, GREEN);
      return;
    }
    if (d > 2500) return;
    const b = project(droguePos(g.tanker), camera);
    if (!b.behind) circle(b.x, b.y, 11, BLUE, 2);
    const closure = Math.round((p.speed - g.tanker.speed) * 1.94);
    const f = forwardOf(p.quat), right = v.set(-f.z, 0, f.x).normalize().dot(gap), up = gap.y;
    const hint = [Math.abs(right) > 4 ? `${right > 0 ? 'RIGHT' : 'LEFT'} ${Math.abs(Math.round(right))}` : '',
      Math.abs(up) > 4 ? `${up > 0 ? 'UP' : 'DOWN'} ${Math.abs(Math.round(up))}` : ''].filter(Boolean).join('  ');
    text(`BASKET ${Math.round(d)} m  ${hint}`, W / 2, Math.min(H * 0.71, floor - 30), 13, BLUE);
    const fast = closure > (d < 200 ? 30 : 140), slow = closure < (d > 200 ? 0 : -8);
    text(`CLOSING ${closure} kt${fast ? ' - SLOW DOWN' : slow ? ' - ADD POWER' : ''}`, W / 2, Math.min(H * 0.76, floor - 13), 13, fast || slow ? AMBER : GREEN);
  }

  function targeting(g, camera) {
    const p = g.plane, key = currentWeapon(g), w = WEAPONS[key];
    for (const e of g.enemies) {
      const s = project(e.pos, camera), sel = e === g.target;
      const km = (e.pos.distanceTo(p.pos) / 1000).toFixed(1);
      if (!s.behind && s.x > 20 && s.x < W - 20 && s.y > 20 && s.y < H - 20) {
        const r = sel ? 18 : 12, color = sel && g.locked ? RED : sel ? AMBER : GREEN;
        line([[s.x - r, s.y - r], [s.x + r, s.y - r], [s.x + r, s.y + r], [s.x - r, s.y + r], [s.x - r, s.y - r]], color, sel ? 2 : 1);
        text(`${e.def.name} ${km}`, s.x, s.y - r - 9, 11, color);
        ctx.fillStyle = RED; ctx.fillRect(s.x - r, s.y + r + 4, 2 * r * Math.max(0, e.hp / e.def.hp), 3);
        if (sel && w?.lock && g.lockTime > 0) {
          if (g.locked) text('LOCK - FIRE', s.x, s.y + r + 18, 13, RED);
          else circle(s.x, s.y, r + 24 * (1 - g.lockTime / w.lock), AMBER);
        }
      } else if (sel) {
        const a = Math.atan2(-s.cy, s.cx), rad = Math.min(W, H) * 0.3;
        const ax = W / 2 + Math.cos(a) * rad, ay = H / 2 + Math.sin(a) * rad;
        line([[ax + Math.cos(a + 2.5) * 16, ay + Math.sin(a + 2.5) * 16], [ax, ay], [ax + Math.cos(a - 2.5) * 16, ay + Math.sin(a - 2.5) * 16]], AMBER, 4);
        text(`${km} km`, ax - Math.cos(a) * 30, ay - Math.sin(a) * 30, 11, AMBER);
      }
    }
    if (g.phase === 'return') {
      const sea = g.round.to === 'carrier', bx = sea ? CARRIER.x : 0;
      const s = project(v.set(bx, sea ? 30 : 20, 0).clone(), camera);
      const km = (Math.hypot(p.pos.x - bx, p.pos.z) / 1000).toFixed(1);
      if (!s.behind) { circle(s.x, s.y, 9, '#fff'); text(`${sea ? 'CARRIER' : 'BASE'} ${km}`, s.x, s.y - 18, 12, '#fff'); }
    }
    // gun sight / flight path reference
    const nose = project(p.pos.clone().addScaledVector(forwardOf(p.quat), 1200), camera);
    if (!nose.behind) {
      circle(nose.x, nose.y, 14, GREEN, 1.5);
      line([[nose.x - 26, nose.y], [nose.x - 14, nose.y]]);
      line([[nose.x + 14, nose.y], [nose.x + 26, nose.y]]);
      circle(nose.x, nose.y, 1.5);
    }
  }

  function warnings(g) {
    const p = g.plane, list = [];
    const { incoming, locking, sam, pullUp } = threats(g);
    if (g.dying) list.push([keys ? 'EJECT! PRESS E' : 'EJECT! EJECT!', RED, true]);
    if (locking && !incoming.length) list.push([sam ? 'SAM TRACKING - GET BEHIND A HILL' : 'ENEMY LOCKING - BREAK!', AMBER, true]);
    if (incoming.length) list.push([`MISSILE ${(Math.min(...incoming.map((m) => m.pos.distanceTo(p.pos))) / 1000).toFixed(1)} km - ${keys ? 'PRESS X' : 'FLARE!'}`, RED, true]);
    else if (g.enemies.some((e) => e.def.gun && e.pos.distanceTo(p.pos) < 1200 && e.dir.angleTo(v.copy(p.pos).sub(e.pos)) < 0.25)) list.push(['BANDIT ON YOU - BREAK!', AMBER, true]);
    if (!p.onGround && p.stalled) list.push(['STALL - ADD POWER', RED, true]);
    if (pullUp) list.push(['PULL UP', RED, true]);
    if (g.phase === 'return' && !p.onGround && !p.gear && p.pos.y < 220) list.push(['GEAR DOWN', AMBER, true]);
    if (g.phase === 'return' && g.round.to === 'carrier' && !p.onGround && !p.hook && Math.hypot(p.pos.x - CARRIER.x, p.pos.z) < 3000) {
      list.push([keys ? 'HOOK DOWN - PRESS H' : 'HOOK DOWN', AMBER, true]);
    }
    if (p.fuel <= 0) list.push(['FLAMEOUT - GLIDE', RED]);
    else if (p.fuel < 25) list.push([g.tanker ? 'BINGO FUEL - FIND THE TANKER' : 'BINGO FUEL', AMBER]);
    if (p.hp < 35) list.push(['DAMAGE CRITICAL', RED]);
    if (g.outOfBounds) list.push(['LEAVING COMBAT AREA', AMBER]);
    return list;
  }

  function draw(g, camera, view, dt, extra = {}) {
    keys = extra.keys;
    ctx.clearRect(0, 0, W, H);
    const p = g.plane, att = attitude(p);
    messageT -= dt;
    callT -= dt;
    if (g.cam || g.phase === 'ejected') {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H * 0.09);
      ctx.fillRect(0, H * 0.91, W, H * 0.09);
      if (g.cam) text('KILL CAM  -  FIRE TO SKIP', W / 2, H * 0.955, 13, '#fff');
      if (messageT > 0) text(message, W / 2, H * 0.8, 17, '#fff');
      if (callT > 0) text(call, W / 2, H * 0.74, 13, callColor);
      return;
    }
    targeting(g, camera);
    strike(g, camera);
    friends(g, camera);
    const inside = view === 0;
    const dashTop = inside ? dashLayout(W, H).top : H;
    floor = Math.min(dashTop, H * 0.8);
    const inDash = inside && W >= 620;
    if (inside) cockpit.draw(g, att, W, H);

    const compact = H < 500;
    const ly = H * 0.34;
    const pull = 1 + 6.5 * Math.abs(p.stick.pitch) * Math.min(1, Math.max(0, (p.speed - 80) / 150));
    const glass = inside ? glassBox(dashTop) : null;
    // inside, the figures sit on the HUD glass; outside, they flank the jet
    const lx = glass ? glass.x + 36 : Math.max(W * 0.17, 142), rx = glass ? glass.x + glass.w - 36 : W * 0.79;
    const top = W < 620 ? 190 : 42;
    if (glass) {
      ladder(g, camera, att, glass, top + 40);
      headingTape(att, top + 24, glass.half * 0.72);
      window_(String(Math.round(p.speed * 1.94)), 'KT', lx, ly, 1);
      window_(String(Math.round(p.pos.y - FLIGHT.gearHeight)), 'ALT M', rx, ly, -1);
    } else {
      const hdg = Math.round((att.heading * 180) / Math.PI + 360) % 360;
      text(`SPD ${Math.round(p.speed * 1.94)} kt`, lx, ly, compact ? 14 : 18);
      text(`ALT ${Math.round(p.pos.y - FLIGHT.gearHeight)} m`, rx, ly, compact ? 14 : 18);
      text(`HDG ${String(hdg).padStart(3, '0')}`, W / 2, top + 20, 13);
    }
    text(`V/S ${Math.round(p.vspeed)}`, rx, ly + 21, 11);
    if (!p.onGround) text(`G ${pull.toFixed(1)}`, rx, ly + 35, 11, pull > 6.5 ? AMBER : GREEN);
    const ab = p.throttle > 0.92 && !p.spec.noAfterburner;
      text(`THR ${ab ? 'AB' : Math.round(Math.min(1, p.throttle / 0.92) * (p.spec.noAfterburner ? 100 : 92)) + '%'}`, lx, ly + 21, 11, ab ? AMBER : GREEN);
    text(`M ${mach(p).toFixed(2)}`, lx, ly + 35, 11);
    text(objectiveText(g), W / 2, top, compact || W < 620 ? 13 : 16, '#fff');

    const bar = (label, val, y, color) => {
      text(label, 12, y, 11, '#fff', 'left');
      ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fillRect(52, y - 5, 90, 10);
      ctx.fillStyle = color; ctx.fillRect(52, y - 5, 0.9 * Math.max(0, val), 10);
    };
    bar('HULL', p.hp, 18, p.hp < 35 ? RED : GREEN);
    bar('FUEL', Math.min(100, p.fuel - p.ext), 34, p.fuel < 25 ? AMBER : '#6fc3ff');
    if (p.tanks) text(p.ext > 0 ? `+${Math.ceil(p.ext)} TANKS` : 'TANKS EMPTY', 146, 34, 11, p.ext > 0 ? '#6fc3ff' : AMBER, 'left');
    if (g.kit.shield) { ctx.fillStyle = '#b48cff'; ctx.fillRect(52, 6, 90 * (g.shield / g.kit.shield), 4); }
    const key = currentWeapon(g);
    if (key) {
      const ammo = WEAPONS[key].kind === 'beam' ? (g.overheated ? 'HOT' : `${Math.round(g.laserHeat * 100)}% heat`) : g.ammo[key];
      text(`${WEAPONS[key].name}  ${ammo}`, 12, 52, 12, AMBER, 'left');
    }
    const moving = p.gearPos > 0 && p.gearPos < 1;
    text(`FLARES ${g.flares}${extra.keys ? ' [X]' : ''}   GEAR ${moving ? 'MOVING' : p.gear ? 'DOWN' : 'UP'}`, 12, 68, 11, '#fff', 'left');
    text(`${g.round.drill ? 'DRILL' : `R${g.round.n}`}  SCORE ${g.score}  TIME ${Math.floor(g.airTime)}s`, 12, 84, 11, '#fff', 'left');
    if (p.tanks && !p.onGround && p.ext <= 0) text(keys ? 'PRESS R TO DROP TANKS' : 'TAP TANKS TO DROP', W / 2, Math.min(H * 0.74, floor - 13), 13, AMBER);
    Object.keys(p.fail).forEach((k, i) => text(k === 'engine' && p.spec.engines === 1 ? 'ENGINE DAMAGED' : FAILURES[k], W - 12, 68 + i * 15 + (W < 620 ? 120 : 0), 11, AMBER, 'right'));
    if (g.kit.towed) text(`TOWED DECOY ${g.towed}`, 12, 100, 11, '#fff', 'left');
    if (p.cat === 'ready') text('FULL THROTTLE TO LAUNCH', W / 2, H * 0.3, 15, p.catT > 0 ? AMBER : '#fff');
    else if (p.onGround && g.phase === 'takeoff' && p.surface === 'land') {
      const rotate = p.speed >= p.spec.rotate;
      text(rotate ? 'ROTATE - PULL UP' : `ROTATE AT ${Math.round(p.spec.rotate * 1.94)} kt`, W / 2, H * 0.3, 15, rotate ? AMBER : '#fff');
    }

    if (wingUp(g)) text(`${CALLSIGN}: ${ORDERS[g.wing.order]}${g.wing.hp < 60 ? '  (HIT)' : ''}`, 12, g.kit.towed ? 116 : 100, 11, BLUE, 'left');
    const lift = g.tanker && g.plane.probe ? 18 : 0; // the refuelling hints take two lines
    if (callT > 0) text(call, W / 2, Math.min(H * 0.57, floor - 49 - lift), 13, callColor);

    meatball(g, glass ? glass.x - 22 : undefined);
    if (!inDash) radar(g, att, ...radarSpot());

    warnings(g).forEach(([msg, color, blink], i) => {
      if (!blink || Math.floor(g.time * 4) % 2 === 0) text(msg, W / 2, H * 0.22 + i * 22, 18, color);
    });
    if (extra.auto) text('AUTO-LAND ENGAGED', W / 2, Math.min(H * 0.68, floor - 66), 13, '#6fc3ff');
    if (messageT > 0) text(message, W / 2, Math.min(H * 0.62, floor - 31 - lift), 15, '#fff');
    hitT = Math.max(0, hitT - dt);
    if (hitT > 0) { ctx.fillStyle = `rgba(255,40,20,${hitT})`; ctx.fillRect(0, 0, W, H); }
  }

  return {
    draw, resize,
    say: (s) => { message = s; messageT = 2.5; },
    radio: (s, hostile) => { call = s; callT = 3.5; callColor = hostile ? '#ff8a80' : BLUE; },
    hit: () => { hitT = 0.3; },
    clear: () => ctx.clearRect(0, 0, W, H),
    reset: () => { messageT = 0; hitT = 0; callT = 0; },
  };
}
