// The cockpit, laid out like a Super Hornet's: HUD frame and glare shield with warning lights,
// a left and right digital display (radar and stores), the up-front controller, a colour
// display (attitude) beneath it and, when there is room, the engine/fuel display and standby dials.
import * as THREE from 'three';
import { WEAPONS, FLIGHT } from './config.js';
import { threats } from './game.js';
import { forwardOf } from './flight.js';
import { CARRIER } from './bases.js';

const GREEN = '#53ff9a', AMBER = '#ffc247', RED = '#ff5148', DIM = 'rgba(83,255,154,.45)', INK = '#c9d2de';
const SHORT = { cannon: 'VUL', hammer: 'HMR', rail: 'RLG', heat: '9X', viper: 'VPR', radar: 'LBW', swarm: 'SWM', bomb: 'MK82', laser: 'LSR' };

/** Where everything goes for a given window size. */
export function dashLayout(W, H) {
  if (W < 620) return { compact: true, top: H * 0.66 - 44 };
  // The space between the stick on the left and the fire buttons on the right is what's free.
  // Narrow phones move BRAKE and TANKS out of the way (see the CSS) to make more of it.
  const narrow = W < 840, left = narrow ? 156 : 214, right = narrow ? 220 : 280;
  const s = Math.round(Math.max(72, Math.min((W - left - right - 28) / 3, H * 0.26, 170)));
  const gap = 6, width = 3 * s + 2 * gap;
  const lo = left + width / 2, hi = W - right - width / 2;
  const cx = lo <= hi ? Math.max(lo, Math.min(hi, W / 2)) : W / 2 - 32;
  const y = H - s - 7, x = cx - width / 2;
  const side = Math.round(s * 0.78);
  const wide = x - side - gap >= 214 && x + width + gap + side <= W - 280;
  return {
    compact: false, s, gap, width, cx, x, y, top: y - 19, side, wide,
    left: { x, y, w: s, h: s },
    ufc: { x: x + s + gap, y, w: s, h: Math.round(s * 0.34) },
    mid: { x: x + s + gap, y: y + Math.round(s * 0.34) + 3, w: s, h: s - Math.round(s * 0.34) - 3 },
    right: { x: x + 2 * (s + gap), y, w: s, h: s },
    efd: { x: x - side - gap, y: y + s - side, w: side, h: side },
    standby: { x: x + width + gap, y: y + s - side, w: side, h: side },
  };
}

export function createCockpit(ctx) {
  const still = document.createElement('canvas'), sc = still.getContext('2d');
  let drawnFor = '', L = null;

  const box = (c, x, y, w, h, r, fill, stroke, width = 1) => {
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = width; c.stroke(); }
  };
  const label = (c, s, x, y, size, color = INK, align = 'center') => {
    c.font = `bold ${size}px ui-monospace, Menlo, monospace`;
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.fillStyle = color;
    c.fillText(s, x, y);
  };
  const path = (c, pts, color, width = 1, close = false) => {
    c.beginPath();
    pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    if (close) c.closePath();
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
  };
  const fillPoly = (c, pts, fill, stroke, width = 2) => {
    c.beginPath();
    pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
    c.fillStyle = fill;
    c.fill();
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = width; c.stroke(); }
  };
  const shade = (c, x0, y0, x1, y1, ...stops) => {
    const g = c.createLinearGradient(x0, y0, x1, y1);
    stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s));
    return g;
  };
  const screw = (c, x, y) => {
    c.beginPath(); c.arc(x, y, 2.6, 0, 7); c.fillStyle = '#59626f'; c.fill();
    path(c, [[x - 1.6, y - 1], [x + 1.6, y + 1]], '#1a1f27', 1);
  };

  /** A display bezel with its rows of five push buttons, as on the real DDIs. */
  function bezel(c, r, buttons = true) {
    box(c, r.x, r.y, r.w, r.h, 7, shade(c, r.x, r.y, r.x, r.y + r.h, '#444c59', '#20252e'), '#0b0e13', 1.5);
    const m = buttons ? Math.max(6, r.w * 0.075) : 4;
    box(c, r.x + m, r.y + m, r.w - 2 * m, r.h - 2 * m, 3, '#03110b', '#000', 2);
    if (buttons) {
      const len = (r.w - 2 * m) / 9;
      for (let i = 0; i < 5; i++) {
        const t = m + len * (i * 2 + 0.1);
        for (const [x, y, w, h] of [[r.x + t, r.y + 1.5, len * 0.8, m - 3], [r.x + t, r.y + r.h - m + 1.5, len * 0.8, m - 3],
          [r.x + 1.5, r.y + t, m - 3, len * 0.8], [r.x + r.w - m + 1.5, r.y + t, m - 3, len * 0.8]]) {
          box(c, x, y, w, h, 1, '#12161d', '#6d7787', 0.6);
        }
      }
    }
  }
  const screen = (r, buttons = true) => {
    const m = buttons ? Math.max(6, r.w * 0.075) : 4;
    return { x: r.x + m, y: r.y + m, w: r.w - 2 * m, h: r.h - 2 * m };
  };

  /** Everything that never moves is painted once and reused. */
  function paintStill(W, H, ratio) {
    still.width = W * ratio; still.height = H * ratio;
    sc.setTransform(ratio, 0, 0, ratio, 0, 0);
    const c = sc;
    // canopy rails, with their seals and fasteners
    for (const flip of [false, true]) {
      const X = (f) => (flip ? W - f * W : f * W);
      fillPoly(c, [[X(0), 0], [X(0.092), 0], [X(0.027), H * 0.45], [X(0), H * 0.62]],
        shade(c, X(0), 0, X(0.092), 0, '#0c0f14', '#2b323e', '#151a22'), '#05070a', 3);
      path(c, [[X(0.078), 0], [X(0.018), H * 0.45], [X(0), H * 0.56]], '#4d5767', 2);
      for (let i = 1; i < 6; i++) screw(c, X(0.064 - i * 0.0105), H * 0.075 * i);
    }
    if (L.compact) {
      fillPoly(c, [[0, H], [0, H * 0.9], [W * 0.22, H * 0.82], [W * 0.36, H * 0.79], [W * 0.64, H * 0.79], [W * 0.78, H * 0.82], [W, H * 0.9], [W, H]],
        shade(c, 0, H * 0.79, 0, H, '#2a313d', '#11151c'), '#4a5362', 2);
      return;
    }
    const { cx, top, width, x, y, s } = L;
    // HUD combiner glass in its frame
    const half = Math.min(W * 0.2, H * 0.42), glassTop = H * 0.13, mid = W / 2;
    box(c, mid - half, glassTop, half * 2, top - glassTop, 18, 'rgba(120,255,190,.035)', 'rgba(190,255,220,.16)', 1.5);
    for (const d of [-1, 1]) {
      fillPoly(c, [[mid + d * (half + 1), top], [mid + d * (half + 9), top], [mid + d * (half - 2), glassTop + 14], [mid + d * (half - 6), glassTop + 16]],
        '#161b23', '#3a4352', 1);
    }
    // glare shield: a padded hood over the instrument panel
    const hood = () => {
      c.beginPath();
      c.moveTo(0, H);
      c.lineTo(0, H * 0.9);
      c.lineTo(x - 34, top + 7);
      c.quadraticCurveTo(cx, top - 9, x + width + 34, top + 7);
      c.lineTo(W, H * 0.9);
      c.lineTo(W, H);
      c.closePath();
    };
    hood();
    c.fillStyle = shade(c, 0, top, 0, H, '#323a47', '#1a1f28', '#10141a');
    c.fill();
    c.strokeStyle = '#06080b'; c.lineWidth = 4; c.stroke();
    c.beginPath();
    c.moveTo(0, H * 0.9 + 4); c.lineTo(x - 34, top + 11); c.quadraticCurveTo(cx, top - 5, x + width + 34, top + 11); c.lineTo(W, H * 0.9 + 4);
    c.strokeStyle = '#5a6577'; c.lineWidth = 1.5; c.stroke();
    c.setLineDash([3, 4]);
    c.beginPath();
    c.moveTo(0, H * 0.9 + 8); c.lineTo(x - 30, top + 15); c.lineTo(x - 8, top + 13);
    c.moveTo(x + width + 8, top + 13); c.lineTo(x + width + 30, top + 15); c.lineTo(W, H * 0.9 + 8);
    c.strokeStyle = 'rgba(200,210,225,.3)'; c.lineWidth = 1; c.stroke();
    c.setLineDash([]);
    // metal panel behind the displays
    const px = x - 8, pw = width + 16;
    box(c, px, y - 5, pw, s + 12, 6, shade(c, 0, y, 0, H, '#3a424f', '#232a34'), '#0b0e13', 1.5);
    for (const [sx, sy] of [[px + 4, y - 1], [px + pw - 4, y - 1], [px + 4, H - 4], [px + pw - 4, H - 4]]) screw(c, sx, sy);
    // side consoles: switches, knobs and vents (the flight controls sit on top of these)
    for (const [from, to] of [[8, px - 14], [px + pw + 14, W - 8]]) {
      for (let sx = from + 8, i = 0; sx < to - 8; sx += 27, i++) {
        const sy = H - 16 + (i % 2) * 3;
        if (i % 3 === 0) {
          c.beginPath(); c.arc(sx, sy, 6, 0, 7); c.fillStyle = '#151a22'; c.fill(); c.strokeStyle = '#5a6577'; c.lineWidth = 1; c.stroke();
          path(c, [[sx, sy], [sx + 4, sy - 4]], INK, 1.5);
        } else if (i % 3 === 1) {
          box(c, sx - 4, sy - 6, 8, 12, 2, '#0e1218', '#5a6577');
          box(c, sx - 2.5, i % 2 ? sy : sy - 5, 5, 5, 1, '#b9c2cf');
        } else for (let k = -2; k <= 2; k++) path(c, [[sx - 7, sy + k * 3], [sx + 7, sy + k * 3]], '#05070a', 1.5);
      }
    }
    // hazard-striped ejection handle housing, bottom centre
    c.save();
    c.beginPath(); c.roundRect(cx - 20, H - 6, 40, 6, 2); c.clip();
    for (let k = -30; k < 40; k += 8) fillPoly(c, [[cx + k, H], [cx + k + 4, H], [cx + k + 10, H - 6], [cx + k + 6, H - 6]], '#e3b928');
    c.restore();

    bezel(c, L.left);
    bezel(c, L.right);
    bezel(c, L.mid);
    box(c, L.ufc.x, L.ufc.y, L.ufc.w, L.ufc.h, 4, '#171c24', '#5a6577', 1);
    if (L.wide) { bezel(c, L.efd, false); bezel(c, L.standby, false); }
  }

  /* ---------- live parts ---------- */

  function lamps(g) {
    const p = g.plane, { incoming, locking } = threats(g);
    const blink = Math.floor(g.time * 4) % 2 === 0;
    const bad = Object.keys(p.fail).length > 0 || p.hp < 35;
    const gearWarn = p.fail.gear || (g.phase === 'return' && !p.onGround && !p.gear && p.pos.y < 220);
    const set = [
      ['CAUT', bad && blink, AMBER], ['ENG', p.fail.engine, RED], ['FUEL', p.fail.leak || p.fuel < 25, AMBER], ['FCS', p.fail.controls, AMBER],
      ['GEAR', gearWarn, AMBER], ['RDR', p.fail.radar, AMBER], ['LOCK', locking && !incoming.length && blink, AMBER], ['MSL', incoming.length && blink, RED],
    ];
    const w = L.width / set.length, y = L.y - 17;
    set.forEach(([name, on, color], i) => {
      box(ctx, L.x + i * w + 1.5, y, w - 3, 11, 2, on ? color : '#10141b', '#05070a', 1);
      label(ctx, name, L.x + i * w + w / 2, y + 6, Math.min(9, w * 0.22), on ? '#14080a' : '#606b7b');
    });
  }

  function upFront(g, att) {
    const r = L.ufc, p = g.plane, small = Math.max(7, r.h * 0.27);
    box(ctx, r.x + 3, r.y + 3, r.w * 0.66, r.h - 6, 2, '#04130c', '#000', 1);
    let line = 'CRUISE';
    if (g.phase === 'return') {
      const bx = g.round.to === 'carrier' ? CARRIER.x : 0;
      line = `${g.round.to === 'carrier' ? 'CVN' : 'BASE'} ${(Math.hypot(p.pos.x - bx, p.pos.z) / 1000).toFixed(1)}KM`;
    } else if (g.target) line = `${g.target.def.name.slice(0, 7)} ${(g.target.pos.distanceTo(p.pos) / 1000).toFixed(1)}`;
    else if (g.tanker && p.probe) line = 'A/A REFUEL';
    else if (g.phase === 'takeoff') line = 'T/O';
    const hdg = Math.round((att.heading * 180) / Math.PI + 360) % 360;
    label(ctx, line, r.x + 7, r.y + r.h * 0.34, small, GREEN, 'left');
    label(ctx, `HDG ${String(hdg).padStart(3, '0')}  ${g.weapons.includes('bomb') ? 'A/G' : 'A/A'}`, r.x + 7, r.y + r.h * 0.7, small, DIM, 'left');
    // keypad
    const kx = r.x + r.w * 0.66 + 7, kw = (r.w * 0.34 - 10) / 3, kh = (r.h - 6) / 3;
    for (let i = 0; i < 9; i++) box(ctx, kx + (i % 3) * kw, r.y + 3 + Math.floor(i / 3) * kh, kw - 1.5, kh - 1.5, 1, '#2b323e', '#6d7787', 0.6);
  }

  function attitudeDisplay(g, att) {
    const r = screen(L.mid), x = r.x + r.w / 2, y = r.y + r.h / 2, per = r.h / 40; // pixels per degree
    const pitch = (att.pitch * 180) / Math.PI;
    ctx.save();
    ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
    ctx.translate(x, y); ctx.rotate(-att.bank);
    ctx.fillStyle = '#2f6db0'; ctx.fillRect(-r.w * 2, -400 + pitch * per, r.w * 4, 400);
    ctx.fillStyle = '#74512f'; ctx.fillRect(-r.w * 2, pitch * per, r.w * 4, 400);
    path(ctx, [[-r.w * 2, pitch * per], [r.w * 2, pitch * per]], '#fff', 1.5);
    for (let d = -80; d <= 80; d += 10) {
      if (!d) continue;
      const ly = (pitch - d) * per, half = r.w * 0.16;
      path(ctx, [[-half, ly], [half, ly]], 'rgba(255,255,255,.75)', 1);
      label(ctx, String(Math.abs(d)), half + 8, ly, 7, '#fff');
    }
    ctx.restore();
    // bank scale and aircraft symbol stay put
    const arc = r.h * 0.43;
    for (const d of [-60, -30, 0, 30, 60]) {
      const a = (d * Math.PI) / 180;
      path(ctx, [[x + Math.sin(a) * arc, y - Math.cos(a) * arc], [x + Math.sin(a) * (arc + 4), y - Math.cos(a) * (arc + 4)]], '#fff', 1);
    }
    const bx = x - Math.sin(att.bank) * (arc - 2), by = y - Math.cos(att.bank) * (arc - 2);
    fillPoly(ctx, [[bx, by - 2], [bx - 3, by + 4], [bx + 3, by + 4]], AMBER);
    path(ctx, [[x - r.w * 0.28, y], [x - r.w * 0.1, y], [x, y + 5], [x + r.w * 0.1, y], [x + r.w * 0.28, y]], AMBER, 2.5);
    // landing gear: three greens when down and locked
    const p = g.plane, color = p.gearPos >= 1 ? GREEN : p.gearPos > 0 ? AMBER : null;
    if (color) for (const [dx, dy] of [[9, 0], [2, 8], [16, 8]]) {
      ctx.beginPath(); ctx.arc(r.x + 3 + dx, r.y + r.h - 13 + dy, 3.5, 0, 7); ctx.fillStyle = color; ctx.fill();
    }
    if (p.hook) label(ctx, 'HOOK', r.x + r.w - 4, r.y + r.h - 6, 7, AMBER, 'right');
  }

  /** The stores page: the jet from above with what hangs on each station. */
  function stores(g) {
    const r = screen(L.right), p = g.plane, x = r.x + r.w / 2, u = r.w / 100;
    const at = (dx, dy) => [x + dx * u, r.y + dy * u * (r.h / r.w)];
    const size = Math.max(6.5, r.w * 0.082);
    path(ctx, [[0, 9], [5, 24], [6, 38], [12, 44], [44, 58], [44, 64], [11, 63], [11, 70], [22, 80], [22, 84], [7, 83], [5, 77], [0, 78],
      [-5, 77], [-7, 83], [-22, 84], [-22, 80], [-11, 70], [-11, 63], [-44, 64], [-44, 58], [-12, 44], [-6, 38], [-5, 24]].map(([a, b]) => at(a, b)), DIM, 1, true);
    const key = g.weapons[g.weapon];
    const station = (dx, dy, text, on) => {
      const [sx, sy] = at(dx, dy);
      const w = text.length * size * 0.62 + 4;
      box(ctx, sx - w / 2, sy - size * 0.65, w, size * 1.3, 2, '#03110b', on ? GREEN : null, 1);
      label(ctx, text, sx, sy, size, on ? GREEN : DIM);
    };
    // gun in the nose
    const gun = g.weapons[0];
    station(0, 16, `${SHORT[gun]} ${g.ammo[gun]}`, key === gun);
    // missiles and bombs, outboard first, split between a left and right station
    const hung = g.weapons.slice(1).filter((k) => WEAPONS[k].kind !== 'beam');
    const places = [[37, 61], [28, 50], [20, 72]];
    hung.slice(0, 3).forEach((k, i) => {
      const n = g.ammo[k], [dx, dy] = places[i];
      station(-dx, dy, `${SHORT[k]} ${Math.ceil(n / 2)}`, key === k);
      station(dx, dy, `${SHORT[k]} ${Math.floor(n / 2)}`, key === k);
    });
    if (g.weapons.includes('laser')) station(0, 34, g.overheated ? 'LSR HOT' : `LSR ${Math.round(g.laserHeat * 100)}%`, key === 'laser');
    if (p.tanks) { // drop tanks on the inboard pylons
      for (const dx of p.tanks > 1 ? [-13, 0, 13] : [-13, 13]) {
        const [sx, sy] = at(dx, 56);
        box(ctx, sx - 2.5 * u, sy - 8 * u, 5 * u, 16 * u, 2.5 * u, p.ext > 0 ? '#1f6f4a' : '#03110b', DIM, 1);
      }
    }
    label(ctx, 'STORES', r.x + 3, r.y + 6, 7, GREEN, 'left');
    label(ctx, `FLR ${g.flares}`, r.x + 3, r.y + r.h - 6, size, g.flares ? GREEN : RED, 'left');
    if (g.towed) label(ctx, `DCY ${g.towed}`, r.x + r.w - 3, r.y + r.h - 6, size, GREEN, 'right');
  }

  /** Engine and fuel display: both F414 engines and the fuel state. */
  function engines(g) {
    const r = screen(L.efd, false), p = g.plane;
    const size = Math.max(7, r.w * 0.085);
    label(ctx, 'L   EFD   R', r.x + r.w / 2, r.y + 7, size, DIM);
    const rpm = p.fuel > 0 ? 62 + p.throttle * 37 : 0;
    const rows = [['RPM', rpm, rpm], ['EGT', 320 + rpm * 5, 320 + rpm * 5], ['FF', p.throttle * (p.throttle > 0.92 ? 480 : 110), p.throttle * (p.throttle > 0.92 ? 480 : 110)]];
    rows.forEach(([name, a, b], i) => {
      const y = r.y + 19 + i * (size + 3);
      label(ctx, name, r.x + r.w / 2, y, size, DIM);
      label(ctx, String(Math.round(a)), r.x + 3, y, size, GREEN, 'left');
      label(ctx, p.fail.engine ? (name === 'RPM' ? 'OUT' : '--') : String(Math.round(b)), r.x + r.w - 3, y, size, p.fail.engine ? RED : GREEN, 'right');
    });
    const gauge = (name, value, y, color) => {
      label(ctx, name, r.x + 3, y, size, DIM, 'left');
      box(ctx, r.x + r.w * 0.34, y - 4, r.w * 0.62, 8, 1, null, DIM, 1);
      ctx.fillStyle = color; ctx.fillRect(r.x + r.w * 0.34 + 1, y - 3, (r.w * 0.62 - 2) * Math.max(0, Math.min(1, value)), 6);
    };
    gauge('INT', Math.min(100, p.fuel - p.ext) / 100, r.y + r.h - 20, p.fuel < 25 ? AMBER : GREEN);
    gauge('EXT', g.kit.extraFuel ? p.ext / g.kit.extraFuel : 0, r.y + r.h - 8, GREEN);
  }

  /** Standby dials: airspeed and altitude on needles, for when the screens die. */
  function standby(g) {
    const r = screen(L.standby, false), p = g.plane;
    const dial = (x, y, R, value, turn, name, text) => {
      ctx.beginPath(); ctx.arc(x, y, R, 0, 7); ctx.fillStyle = '#0b0e13'; ctx.fill(); ctx.strokeStyle = '#8c96a5'; ctx.lineWidth = 1.5; ctx.stroke();
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        path(ctx, [[x + Math.sin(a) * R * 0.76, y - Math.cos(a) * R * 0.76], [x + Math.sin(a) * R * 0.92, y - Math.cos(a) * R * 0.92]], INK, 1);
      }
      const a = (value / turn) * Math.PI * 2;
      path(ctx, [[x - Math.sin(a) * R * 0.2, y + Math.cos(a) * R * 0.2], [x + Math.sin(a) * R * 0.78, y - Math.cos(a) * R * 0.78]], '#fff', 2);
      label(ctx, name, x, y - R * 0.38, 6.5, DIM);
      label(ctx, text, x, y + R * 0.45, 7, INK);
    };
    const kt = p.speed * 1.94, alt = Math.max(0, p.pos.y - FLIGHT.gearHeight);
    const R = Math.min(r.w, r.h) * 0.24;
    dial(r.x + R + 1, r.y + R + 1, R, kt, 800, 'KT', String(Math.round(kt)));
    dial(r.x + r.w - R - 1, r.y + R + 1, R, alt % 1000, 1000, 'ALT M', String(Math.round(alt)));
    dial(r.x + r.w / 2, r.y + r.h - R - 1, R, p.vspeed + 100, 200, 'V/S', String(Math.round(p.vspeed)));
  }

  /** Angle-of-attack indexer: on approach it shows slow, on speed or fast. */
  function indexer(g) {
    const p = g.plane;
    if (p.onGround || p.gearPos < 0.9) return;
    const x = L.x - 2, y = L.top - 30;
    const slow = p.speed < 95, fast = p.speed > 130;
    box(ctx, x - 11, y - 24, 22, 48, 4, 'rgba(8,10,14,.85)', '#4a5362', 1);
    path(ctx, [[x - 7, y - 19], [x, y - 11], [x + 7, y - 19]], slow ? GREEN : '#2c3a30', 3);
    ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.strokeStyle = !slow && !fast ? AMBER : '#3d352a'; ctx.lineWidth = 3; ctx.stroke();
    path(ctx, [[x - 7, y + 19], [x, y + 11], [x + 7, y + 19]], fast ? RED : '#3a2a2c', 3);
  }

  return {
    /**
     * Paint the dash. radar(x, y, R) draws the live radar picture; compactAdi(x, y, r) the
     * small attitude ball used on narrow (upright phone) screens.
     */
    draw(g, att, W, H, radar) {
      const ratio = Math.min(window.devicePixelRatio, 2);
      const key = `${W}x${H}@${ratio}`;
      if (key !== drawnFor) { drawnFor = key; L = dashLayout(W, H); paintStill(W, H, ratio); }
      ctx.drawImage(still, 0, 0, W, H);
      if (L.compact) {
        L.mid = { x: W / 2 - 44, y: H * 0.66 - 44, w: 88, h: 88 };
        bezel(ctx, L.mid);
        attitudeDisplay(g, att);
        return;
      }
      lamps(g);
      upFront(g, att);
      attitudeDisplay(g, att);
      // left display: radar
      const d = screen(L.left);
      radar(d.x + d.w / 2, d.y + d.h / 2, d.w / 2 - 2);
      label(ctx, 'RDR', d.x + 3, d.y + 6, 7, GREEN, 'left');
      label(ctx, '8KM', d.x + d.w - 3, d.y + 6, 7, DIM, 'right');
      stores(g);
      if (L.wide) { engines(g); standby(g); }
      indexer(g);
    },
  };
}
