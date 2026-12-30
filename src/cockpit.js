// The cockpit, laid out like a Super Hornet's: HUD frame and glare shield with warning lights,
// a left and right digital display (radar and stores), the up-front controller, a colour
// display (attitude) beneath it and, when there is room, the engine/fuel display and standby dials.
import * as THREE from 'three';
import { WEAPONS, FLIGHT } from './config.js';
import { threats, currentWeapon } from './game.js';
import { wingUp } from './wingman.js';
import { forwardOf } from './flight.js';
import { CARRIER } from './bases.js';

const GREEN = '#53ff9a', AMBER = '#ffc247', RED = '#ff5148', BLUE = '#6fc3ff', DIM = 'rgba(83,255,154,.45)', INK = '#c9d2de';
export const SHORT = { cannon: 'VUL', hammer: 'HMR', rail: 'RLG', heat: '9X', viper: 'VPR', radar: 'LBW', swarm: 'SWM', bomb: 'MK82', laser: 'LSR' };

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
    compact: false, s, gap, width, cx, x, y, top: y - 19, side, wide, roomy: !narrow,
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
  const glass = document.createElement('canvas'), gc = glass.getContext('2d');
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
          box(c, x, y, w, h, 1, shade(c, x, y, x, y + h, '#2b323e', '#0b0e13'), '#8c96a5', 0.6);
        }
      }
      for (const x of [r.x + m * 0.55, r.x + r.w - m * 0.55]) { // brightness and contrast knobs
        c.beginPath(); c.arc(x, r.y + m * 0.55, m * 0.42, 0, 7); c.fillStyle = '#0b0e13'; c.fill(); c.strokeStyle = '#9aa6b8'; c.lineWidth = 1; c.stroke();
        path(c, [[x, r.y + m * 0.55], [x, r.y + m * 0.2]], '#fff', 1);
      }
    }
  }

  /** The glass over a screen: scan lines, dimmed corners and a slanting reflection. */
  function glaze(c, r) {
    c.save();
    c.beginPath(); c.rect(r.x, r.y, r.w, r.h); c.clip();
    c.fillStyle = 'rgba(0,0,0,.16)';
    for (let y = r.y; y < r.y + r.h; y += 3) c.fillRect(r.x, y, r.w, 1);
    const v = c.createRadialGradient(r.x + r.w / 2, r.y + r.h / 2, Math.min(r.w, r.h) * 0.35, r.x + r.w / 2, r.y + r.h / 2, Math.max(r.w, r.h) * 0.75);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.55)');
    c.fillStyle = v; c.fillRect(r.x, r.y, r.w, r.h);
    fillPoly(c, [[r.x, r.y], [r.x + r.w * 0.55, r.y], [r.x, r.y + r.h * 0.62]], shade(c, r.x, r.y, r.x + r.w * 0.3, r.y + r.h * 0.35, 'rgba(210,235,255,.17)', 'rgba(210,235,255,.02)'));
    path(c, [[r.x + r.w * 0.72, r.y + r.h], [r.x + r.w, r.y + r.h * 0.68]], 'rgba(210,235,255,.08)', r.w * 0.07);
    c.restore();
  }
  const screen = (r, buttons = true) => {
    const m = buttons ? Math.max(6, r.w * 0.075) : 4;
    return { x: r.x + m, y: r.y + m, w: r.w - 2 * m, h: r.h - 2 * m };
  };

  function paintGlass(W, H, ratio) {
    glass.width = W * ratio; glass.height = H * ratio;
    gc.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (L.compact) return;
    for (const r of [L.left, L.mid, L.right]) glaze(gc, screen(r));
    glaze(gc, { x: L.ufc.x + 3, y: L.ufc.y + 3, w: L.ufc.w * 0.64, h: L.ufc.h - 6 });
    if (L.wide) for (const r of [L.efd, L.standby]) glaze(gc, screen(r, false));
  }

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

  const lamp = (x, y, w, h, text, on, color, size) => {
    box(ctx, x, y, w, h, 3, '#05070a', '#737d8d', 1);
    if (on) { ctx.shadowColor = color; ctx.shadowBlur = 9; }
    box(ctx, x + 2, y + 2, w - 4, h - 4, 2, on ? color : '#171c24');
    ctx.shadowBlur = 0;
    label(ctx, text, x + w / 2, y + h / 2 + 0.5, size, on ? '#14080a' : '#6d7787');
  };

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
    set.forEach(([name, on, color], i) => lamp(L.x + i * w + 1, y - 1, w - 2, 14, name, on, color, Math.min(8.5, w * 0.21)));
    // the big red fire light and the armament lights either side of the glare shield
    const gun = g.weapons.includes('bomb') && currentWeapon(g) === 'bomb';
    if (L.roomy) {
      lamp(L.x - 36, L.y - 17, 30, 20, 'FIRE', p.fail.engine && blink, RED, 8);
      lamp(L.x + L.width + 6, L.y - 17, 30, 9.5, 'A/A', !gun, GREEN, 6.5);
      lamp(L.x + L.width + 6, L.y - 6.5, 30, 9.5, 'A/G', gun, GREEN, 6.5);
    } else if (p.fail.engine && blink) lamp(L.x, L.y - 34, 34, 15, 'FIRE', true, RED, 8); // no room beside the panel
  }

  /** Up-front controller: scratchpad and numbered keypad under the HUD. */
  function upFront(g, att) {
    const r = L.ufc, p = g.plane, small = Math.max(7, r.h * 0.27);
    box(ctx, r.x + 3, r.y + 3, r.w * 0.64, r.h - 6, 2, '#04130c', '#000', 1);
    let line = 'CRUISE';
    if (g.phase === 'return') {
      const bx = g.round.to === 'carrier' ? CARRIER.x : 0;
      line = `${g.round.to === 'carrier' ? 'CVN' : 'BASE'} ${(Math.hypot(p.pos.x - bx, p.pos.z) / 1000).toFixed(1)}KM`;
    } else if (g.target) line = `${g.target.def.name.slice(0, 7)} ${(g.target.pos.distanceTo(p.pos) / 1000).toFixed(1)}`;
    else if (g.tanker && p.probe) line = 'A/A REFUEL';
    else if (g.phase === 'takeoff') line = 'T/O';
    const hdg = Math.round((att.heading * 180) / Math.PI + 360) % 360;
    label(ctx, line, r.x + 7, r.y + r.h * 0.34, small, GREEN, 'left');
    label(ctx, `HDG ${String(hdg).padStart(3, '0')} ${g.weapons.includes('bomb') ? 'A/G' : 'A/A'}`, r.x + 7, r.y + r.h * 0.7, small, DIM, 'left');
    const kx = r.x + r.w * 0.64 + 6, kw = (r.w * 0.36 - 8) / 3, kh = (r.h - 4) / 3;
    ['1', '2', '3', '4', '5', '6', '7', '8', '9'].forEach((n, i) => {
      const x = kx + (i % 3) * kw, y = r.y + 2 + Math.floor(i / 3) * kh;
      box(ctx, x, y, kw - 1.5, kh - 1.5, 2, '#3a424f', '#0b0e13', 0.8);
      label(ctx, n, x + (kw - 1.5) / 2, y + kh / 2 - 0.3, Math.min(7.5, kh * 0.8), '#e8eef7');
    });
  }

  /** The words around the edge of a display that name its push buttons. */
  function legends(r, top, bottom) {
    const size = Math.max(6.5, r.w * 0.07);
    const put = (words, y) => words.forEach((s, i) => s && label(ctx, s, r.x + 3 + (r.w - 6) * [0.0, 0.5, 1][i], y, size, GREEN, ['left', 'center', 'right'][i]));
    put(top, r.y + size * 0.7);
    put(bottom, r.y + r.h - size * 0.65);
  }

  /** Attitude display: horizon ball with pitch ladder, airspeed and altitude windows. */
  function attitudeDisplay(g, att) {
    const r = screen(L.mid), x = r.x + r.w / 2, y = r.y + r.h / 2, per = r.h / 40; // pixels per degree
    const pitch = (att.pitch * 180) / Math.PI, p = g.plane;
    ctx.save();
    ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
    ctx.translate(x, y); ctx.rotate(-att.bank);
    ctx.fillStyle = shade(ctx, 0, pitch * per - r.h, 0, pitch * per, '#0e3566', '#4f93d6'); ctx.fillRect(-r.w * 2, -400 + pitch * per, r.w * 4, 400);
    ctx.fillStyle = shade(ctx, 0, pitch * per, 0, pitch * per + r.h, '#8a6038', '#3d2815'); ctx.fillRect(-r.w * 2, pitch * per, r.w * 4, 400);
    path(ctx, [[-r.w * 2, pitch * per], [r.w * 2, pitch * per]], '#fff', 1.5);
    for (let d = -80; d <= 80; d += 5) {
      if (!d) continue;
      const ly = (pitch - d) * per, half = r.w * (d % 10 ? 0.07 : 0.16);
      if (d < 0) ctx.setLineDash([3, 2]);
      path(ctx, [[-half, ly], [half, ly]], 'rgba(255,255,255,.8)', 1);
      ctx.setLineDash([]);
      if (!(d % 10)) { label(ctx, String(Math.abs(d)), half + 7, ly, 6.5, '#fff'); label(ctx, String(Math.abs(d)), -half - 7, ly, 6.5, '#fff'); }
    }
    ctx.restore();
    // bank scale and aircraft symbol stay put
    const arc = r.h * 0.43;
    for (const d of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
      const a = (d * Math.PI) / 180, len = d % 30 ? 2.5 : 5;
      path(ctx, [[x + Math.sin(a) * arc, y - Math.cos(a) * arc], [x + Math.sin(a) * (arc + len), y - Math.cos(a) * (arc + len)]], '#fff', 1);
    }
    const bx = x - Math.sin(att.bank) * (arc - 2), by = y - Math.cos(att.bank) * (arc - 2);
    fillPoly(ctx, [[bx, by - 2], [bx - 3, by + 4], [bx + 3, by + 4]], AMBER);
    path(ctx, [[x - r.w * 0.28, y], [x - r.w * 0.1, y], [x, y + 5], [x + r.w * 0.1, y], [x + r.w * 0.28, y]], '#000', 4.5);
    path(ctx, [[x - r.w * 0.28, y], [x - r.w * 0.1, y], [x, y + 5], [x + r.w * 0.1, y], [x + r.w * 0.28, y]], AMBER, 2.2);
    const readout = (s, rx) => { box(ctx, rx, y - 17, 23, 10, 1, 'rgba(0,0,0,.75)', '#fff', 0.7); label(ctx, s, rx + 11.5, y - 11.5, 7, '#fff'); };
    readout(String(Math.round(p.speed * 1.94)), r.x + 1);
    readout(String(Math.round(p.pos.y - FLIGHT.gearHeight)), r.x + r.w - 24);
    // landing gear: three greens when down and locked
    const color = p.gearPos >= 1 ? GREEN : p.gearPos > 0 ? AMBER : null;
    if (color) for (const [dx, dy] of [[9, 0], [2, 8], [16, 8]]) {
      ctx.beginPath(); ctx.arc(r.x + 3 + dx, r.y + r.h - 13 + dy, 3.5, 0, 7); ctx.fillStyle = color; ctx.fill(); ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.stroke();
    }
    if (p.hook) label(ctx, 'HOOK', r.x + r.w - 4, r.y + r.h - 6, 7, AMBER, 'right');
  }

  /** Situation page: a moving map with a compass rose, threat rings and track symbols. */
  function situation(g, att) {
    const r = screen(L.left), x = r.x + r.w / 2, y = r.y + r.h / 2, R = r.w / 2 - 8, range = 8000, k = R / range;
    const me = g.plane.pos, h = att.heading, c = Math.cos(h), s = Math.sin(h);
    const at = (q) => { const dx = q.x - me.x, dz = q.z - me.z; return [x + (dx * c + dz * s) * k, y + (-dx * s + dz * c) * k]; };
    const edge = (q) => { // tracks beyond the scale sit on its rim
      const [px, py] = at(q), d = Math.hypot(px - x, py - y);
      return d > R - 3 ? [x + ((px - x) * (R - 3)) / d, y + ((py - y) * (R - 3)) / d] : [px, py];
    };
    ctx.save();
    ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
    const ring = (cx, cy, rad, color, width = 1) => { ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); };
    if (g.plane.fail.radar && Math.floor(g.time * 3) % 5 < 4) {
      label(ctx, 'RADAR OUT', x, y, Math.max(8, r.w * 0.12), AMBER);
      ctx.restore();
      return;
    }
    // compass rose turns under the jet
    ring(x, y, R, 'rgba(83,255,154,.75)');
    ring(x, y, R / 2, 'rgba(83,255,154,.3)');
    for (let d = 0; d < 360; d += 15) {
      const a = (d * Math.PI) / 180 - h, len = d % 45 ? 2.5 : 4;
      path(ctx, [[x + Math.sin(a) * R, y - Math.cos(a) * R], [x + Math.sin(a) * (R - len), y - Math.cos(a) * (R - len)]], GREEN, 1);
      if (d % 90 === 0) label(ctx, 'NESW'[d / 90], x + Math.sin(a) * (R - 9), y - Math.cos(a) * (R - 9), 7, '#fff');
    }
    const sweep = (g.time * 2.5) % (Math.PI * 2);
    for (let i = 0; i < 10; i++) {
      ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, R, sweep - Math.PI / 2 - (i + 1) * 0.07, sweep - Math.PI / 2 - i * 0.07);
      ctx.fillStyle = `rgba(83,255,154,${0.17 * (1 - i / 10)})`; ctx.fill();
    }
    path(ctx, [at({ x: 0, z: 1500 }), at({ x: 0, z: -1500 })], '#fff', 2.5);
    if (g.atSea) path(ctx, [at({ x: CARRIER.x, z: CARRIER.z + 170 }), at({ x: CARRIER.x, z: CARRIER.z - 170 })], '#6fc3ff', 5);
    for (const t of g.ground) {
      if (t.dead) continue;
      const [tx, ty] = at(t.pos), color = t.def.required ? AMBER : RED;
      if (t.def.range) { ctx.setLineDash([4, 3]); ring(tx, ty, t.def.range * k, 'rgba(255,81,72,.65)'); ctx.setLineDash([]); }
      const [ex, ey] = edge(t.pos);
      path(ctx, [[ex, ey - 4], [ex + 4, ey], [ex, ey + 4], [ex - 4, ey]], color, 1.4, true);
    }
    for (const e of g.enemies) { // hostile: red chevron with a line showing which way it's going
      const [ex, ey] = edge(e.pos), big = e.type === 'boss' ? 7 : 5;
      const a = Math.atan2(e.dir.x, -e.dir.z) - h, fx = Math.sin(a), fy = -Math.cos(a);
      path(ctx, [[ex, ey], [ex + fx * 11, ey + fy * 11]], RED, 1);
      fillPoly(ctx, [[ex + fx * big, ey + fy * big], [ex - fx * big * 0.6 - fy * big * 0.7, ey - fy * big * 0.6 + fx * big * 0.7], [ex - fx * big * 0.6 + fy * big * 0.7, ey - fy * big * 0.6 - fx * big * 0.7]], RED);
      if (e === g.target) ring(ex, ey, big + 3, '#fff');
      if (Math.abs(e.pos.y - me.y) > 150) label(ctx, e.pos.y > me.y ? '▲' : '▼', ex + 10, ey, 6, RED);
    }
    if (wingUp(g)) { const [wx, wy] = edge(g.wing.pos); ring(wx, wy, 3.5, BLUE, 2); label(ctx, '2', wx + 8, wy, 7, BLUE); }
    if (g.tanker) { const [tx, ty] = edge(g.tanker.pos); ring(tx, ty, 5, BLUE, 1.5); label(ctx, 'T', tx, ty + 0.5, 7, BLUE); }
    for (const m of g.missiles) if (m.hostile) { const [mx, my] = edge(m.pos); fillPoly(ctx, [[mx, my - 3], [mx + 3, my], [mx, my + 3], [mx - 3, my]], AMBER); }
    path(ctx, [[x, y - 8], [x, y + 6]], '#fff', 2);
    path(ctx, [[x - 6, y + 1], [x, y - 3], [x + 6, y + 1]], '#fff', 2);
    path(ctx, [[x - 3, y + 6], [x + 3, y + 6]], '#fff', 1.5);
    ctx.restore();
    legends(r, ['SA', '', '8KM'], ['', 'MENU', '']);
  }

  // Right half of each jet seen from above, nose to tail; the left half is mirrored.
  const PLANFORM = {
    hornet: [[0, 9], [5, 24], [6, 38], [12, 44], [44, 58], [44, 64], [11, 63], [11, 70], [22, 78], [22, 82], [7, 81], [5, 76], [0, 77]],
    f16: [[0, 9], [3, 22], [5, 34], [10, 46], [33, 60], [33, 64], [9, 65], [8, 71], [19, 77], [19, 81], [5, 79], [3, 82], [0, 82]],
    a10: [[0, 12], [5, 17], [5, 46], [46, 49], [46, 57], [13, 58], [13, 72], [6, 72], [5, 75], [22, 76], [22, 85], [18, 85], [18, 80], [0, 81]],
    f14: [[0, 8], [4, 22], [6, 36], [15, 43], [17, 50], [44, 64], [44, 68], [16, 63], [16, 71], [27, 79], [27, 82], [11, 81], [9, 77], [3, 74], [0, 74]],
    f35c: [[0, 11], [6, 24], [10, 36], [13, 44], [40, 56], [40, 62], [14, 66], [14, 70], [28, 77], [24, 82], [10, 78], [6, 80], [0, 80]],
    f22: [[0, 9], [5, 22], [10, 38], [12, 43], [43, 58], [43, 63], [15, 68], [14, 71], [27, 78], [18, 84], [9, 77], [5, 80], [0, 75]],
  };

  /** The stores page: the jet from above with what hangs on each station. */
  function stores(g) {
    const r = screen(L.right), p = g.plane, x = r.x + r.w / 2, u = r.w / 100;
    const at = (dx, dy) => [x + dx * u, r.y + dy * u * (r.h / r.w)];
    const size = Math.max(6.5, r.w * 0.082);
    const half = PLANFORM[p.spec.id] ?? PLANFORM.hornet;
    const outline = [...half, ...half.slice(1, -1).reverse().map(([a, b]) => [-a, b])];
    fillPoly(ctx, outline.map(([a, b]) => at(a, b)), 'rgba(83,255,154,.09)', DIM, 1);
    path(ctx, [at(0, 20), at(0, 70)], 'rgba(83,255,154,.25)', 1);
    const key = g.weapons[g.weapon];
    const station = (dx, dy, text, on) => {
      const [sx, sy] = at(dx, dy);
      const w = text.length * size * 0.62 + 4;
      box(ctx, sx - w / 2, sy - size * 0.65, w, size * 1.3, 2, on ? '#0d3b25' : '#03110b', on ? GREEN : 'rgba(83,255,154,.25)', 1);
      label(ctx, text, sx, sy, size, on ? '#eafff2' : DIM);
    };
    // gun in the nose
    const gun = g.weapons[0];
    station(0, 19, `${SHORT[gun]} ${g.ammo[gun]}`, key === gun);
    // missiles and bombs, outboard first, split between a left and right station
    const hung = g.weapons.slice(1).filter((k) => WEAPONS[k].kind !== 'beam');
    const places = [[37, 61], [28, 50], [20, 72]];
    hung.slice(0, 3).forEach((k, i) => {
      const n = g.ammo[k], [dx, dy] = places[i];
      station(-dx, dy, `${SHORT[k]} ${Math.ceil(n / 2)}`, key === k);
      station(dx, dy, `${SHORT[k]} ${Math.floor(n / 2)}`, key === k);
    });
    if (g.weapons.includes('laser')) station(0, 36, g.overheated ? 'LSR HOT' : `LSR ${Math.round(g.laserHeat * 100)}%`, key === 'laser');
    if (p.tanks) { // drop tanks on the inboard pylons
      for (const dx of p.tanks > 1 ? [-13, 0, 13] : [-13, 13]) {
        const [sx, sy] = at(dx, 55);
        box(ctx, sx - 2.5 * u, sy - 8 * u, 5 * u, 16 * u, 2.5 * u, p.ext > 0 ? '#1f6f4a' : '#03110b', DIM, 1);
      }
    }
    legends(r, ['STRS', '', 'ARM'], [`FLR ${g.flares}`, '', g.towed ? `DCY ${g.towed}` : 'MENU']);
  }

  /** Engine and fuel display: a round RPM gauge per engine, figures and fuel in pounds. */
  function engines(g) {
    const r = screen(L.efd, false), p = g.plane;
    const size = Math.max(6.5, r.w * 0.082), R = r.w * 0.15;
    const rpm = p.fuel > 0 ? 62 + p.throttle * 37 : 0, ab = p.throttle > 0.92 && !p.spec.noAfterburner;
    const twin = p.spec.engines > 1;
    for (const [cx, dead] of twin ? [[r.x + r.w * 0.2, false], [r.x + r.w * 0.8, p.fail.engine]] : [[r.x + r.w * 0.2, p.fail.engine]]) {
      const value = dead ? 0 : rpm, cy = r.y + R + 3, from = Math.PI * 0.75;
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(cx, cy, R, from, from + Math.PI * 1.5); ctx.strokeStyle = 'rgba(83,255,154,.22)'; ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, R, from, from + Math.PI * 1.5 * (value / 100)); ctx.strokeStyle = dead ? RED : ab ? AMBER : GREEN; ctx.stroke();
      label(ctx, dead ? 'OUT' : String(Math.round(value)), cx, cy, size, dead ? RED : '#fff');
    }
    label(ctx, 'RPM', r.x + r.w * (twin ? 0.5 : 0.65), r.y + R + 3, size, DIM);
    const nozzle = ab ? 70 : p.throttle < 0.2 ? 55 : 10;
    const rows = [['TEMP', Math.round(320 + rpm * 5)], ['FF', Math.round(p.throttle * (ab ? 480 : 110)) * 100], ['NOZ', nozzle]];
    rows.forEach(([name, value], i) => {
      const y = r.y + 2 * R + 11 + i * (size + 1.5);
      label(ctx, name, r.x + r.w / 2, y, size, DIM);
      const shown = (dead) => (dead ? '--' : String(value));
      label(ctx, shown(!twin && p.fail.engine), r.x + 2, y, size, !twin && p.fail.engine ? RED : GREEN, 'left');
      if (twin) label(ctx, shown(p.fail.engine), r.x + r.w - 2, y, size, p.fail.engine ? RED : GREEN, 'right');
    });
    const pounds = (v) => String(Math.round(v * 144) * 1); // a full internal load is about 14,400 lb
    const gauge = (name, value, total, y, color) => {
      label(ctx, name, r.x + 2, y, size, DIM, 'left');
      box(ctx, r.x + r.w * 0.16, y - 3.5, r.w * 0.44, 7, 1, null, DIM, 1);
      ctx.fillStyle = color; ctx.fillRect(r.x + r.w * 0.16 + 1, y - 2.5, (r.w * 0.44 - 2) * Math.max(0, Math.min(1, total)), 5);
      label(ctx, value, r.x + r.w - 2, y, size, color, 'right');
    };
    const inner = Math.min(100, p.fuel - p.ext);
    gauge('I', pounds(inner), inner / 100, r.y + r.h - 6 - size - 3, p.fuel < 25 ? AMBER : GREEN);
    gauge('E', pounds(p.ext), g.kit.extraFuel ? p.ext / g.kit.extraFuel : 0, r.y + r.h - 6, GREEN);
  }

  /** Standby instruments: airspeed, horizon, altimeter and climb rate, for when the screens die. */
  function standby(g, att) {
    const r = screen(L.standby, false), p = g.plane;
    const R = Math.min(r.w, r.h) * 0.232;
    const face = (x, y) => {
      ctx.beginPath(); ctx.arc(x, y, R + 2, 0, 7); ctx.fillStyle = shade(ctx, x, y - R, x, y + R, '#9aa6b8', '#2a303a'); ctx.fill();
      ctx.beginPath(); ctx.arc(x, y, R, 0, 7); ctx.fillStyle = '#0b0e13'; ctx.fill();
    };
    const dial = (x, y, value, turn, name, text) => {
      face(x, y);
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * Math.PI * 2;
        path(ctx, [[x + Math.sin(a) * R * (i % 2 ? 0.86 : 0.76), y - Math.cos(a) * R * (i % 2 ? 0.86 : 0.76)], [x + Math.sin(a) * R * 0.95, y - Math.cos(a) * R * 0.95]], INK, i % 2 ? 0.6 : 1);
      }
      label(ctx, name, x, y - R * 0.38, Math.max(5.5, R * 0.27), DIM);
      label(ctx, text, x, y + R * 0.46, Math.max(6, R * 0.32), '#fff');
      const a = (value / turn) * Math.PI * 2;
      path(ctx, [[x - Math.sin(a) * R * 0.2, y + Math.cos(a) * R * 0.2], [x + Math.sin(a) * R * 0.8, y - Math.cos(a) * R * 0.8]], '#ff7a45', 1.8);
      ctx.beginPath(); ctx.arc(x, y, 2, 0, 7); ctx.fillStyle = INK; ctx.fill();
    };
    const horizon = (x, y) => {
      face(x, y);
      ctx.save();
      ctx.beginPath(); ctx.arc(x, y, R, 0, 7); ctx.clip();
      ctx.translate(x, y); ctx.rotate(-att.bank);
      const off = Math.max(-R, Math.min(R, (att.pitch * 180) / Math.PI * (R / 30)));
      ctx.fillStyle = '#3f7fc4'; ctx.fillRect(-R * 2, off - R * 4, R * 4, R * 4);
      ctx.fillStyle = '#6b4a2b'; ctx.fillRect(-R * 2, off, R * 4, R * 4);
      path(ctx, [[-R, off], [R, off]], '#fff', 1);
      ctx.restore();
      path(ctx, [[x - R * 0.6, y], [x - R * 0.2, y], [x, y + 3], [x + R * 0.2, y], [x + R * 0.6, y]], AMBER, 1.6);
    };
    const kt = p.speed * 1.94, alt = Math.max(0, p.pos.y - FLIGHT.gearHeight);
    const x0 = r.x + r.w * 0.25, x1 = r.x + r.w * 0.75, y0 = r.y + r.h * 0.25, y1 = r.y + r.h * 0.75;
    dial(x0, y0, kt, 800, 'KT', String(Math.round(kt)));
    horizon(x1, y0);
    dial(x0, y1, alt % 1000, 1000, 'ALT', String(Math.round(alt)));
    dial(x1, y1, p.vspeed + 100, 200, 'V/S', String(Math.round(p.vspeed)));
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
    /** Paint the dash. Narrow (upright phone) screens get just an attitude display. */
    draw(g, att, W, H) {
      const ratio = Math.min(window.devicePixelRatio, 2);
      const key = `${W}x${H}@${ratio}`;
      if (key !== drawnFor) { drawnFor = key; L = dashLayout(W, H); paintStill(W, H, ratio); paintGlass(W, H, ratio); }
      ctx.drawImage(still, 0, 0, W, H);
      if (L.compact) {
        L.mid = { x: W / 2 - 44, y: H * 0.66 - 44, w: 88, h: 88 };
        bezel(ctx, L.mid);
        attitudeDisplay(g, att);
        glaze(ctx, screen(L.mid));
        return;
      }
      lamps(g);
      upFront(g, att);
      attitudeDisplay(g, att);
      situation(g, att);
      stores(g);
      if (L.wide) { engines(g); standby(g, att); }
      ctx.drawImage(glass, 0, 0, W, H);
      indexer(g);
    },
  };
}
