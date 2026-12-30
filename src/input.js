// Touch stick, throttle, buttons and keyboard, merged into one input object.
export function createInput(onAction, settings) {
  const keys = new Set();
  const stick = document.getElementById('stick'), knob = document.getElementById('knob');
  const thr = document.getElementById('throttle'), fill = document.getElementById('thrfill');
  const state = { sx: 0, sy: 0, throttle: 0, fire: false, brake: false, firePressed: false };
  let stickId = null, thrId = null;

  const setThrottle = (v) => {
    state.throttle = Math.min(1, Math.max(0, v));
    fill.style.height = `${state.throttle * 100}%`;
    thr.style.setProperty('--v', state.throttle);
    thr.classList.toggle('ab', state.throttle > 0.92);
  };
  function moveStick(e) {
    const r = stick.getBoundingClientRect(), R = r.width / 2;
    let x = (e.clientX - r.left - R) / (R * 0.8), y = (e.clientY - r.top - R) / (R * 0.8);
    const d = Math.hypot(x, y);
    if (d > 1) { x /= d; y /= d; }
    state.sx = x; state.sy = y;
    // the grip leans the way it's pushed
    knob.style.transform = `translate(${x * R * 0.4}px, ${y * R * 0.32}px) rotate(${x * 16}deg) scaleY(${1 - y * 0.08})`;
  }
  const releaseStick = () => { stickId = null; state.sx = state.sy = 0; knob.style.transform = ''; };
  stick.addEventListener('pointerdown', (e) => { stickId = e.pointerId; stick.setPointerCapture(e.pointerId); moveStick(e); });
  stick.addEventListener('pointermove', (e) => e.pointerId === stickId && moveStick(e));
  for (const t of ['pointerup', 'pointercancel']) stick.addEventListener(t, releaseStick);

  const moveThr = (e) => {
    const r = thr.getBoundingClientRect();
    setThrottle((r.bottom - e.clientY) / r.height);
  };
  thr.addEventListener('pointerdown', (e) => { thrId = e.pointerId; thr.setPointerCapture(e.pointerId); moveThr(e); });
  thr.addEventListener('pointermove', (e) => e.pointerId === thrId && moveThr(e));
  for (const t of ['pointerup', 'pointercancel']) thr.addEventListener(t, () => (thrId = null));

  const hold = { fire: false, brake: false };
  for (const btn of document.querySelectorAll('[data-action]')) {
    const a = btn.dataset.action;
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      btn.setPointerCapture(e.pointerId);
      if (a === 'fire') { hold.fire = true; state.firePressed = true; }
      else if (a === 'brake') hold.brake = true;
      else onAction(a);
    });
    for (const t of ['pointerup', 'pointercancel']) {
      btn.addEventListener(t, () => { if (a === 'fire') hold.fire = false; if (a === 'brake') hold.brake = false; });
    }
  }

  const actions = { KeyQ: 'weapon', KeyT: 'target', KeyC: 'view', KeyX: 'flare', KeyG: 'gear', KeyL: 'auto', KeyP: 'pause', KeyR: 'tanks', KeyE: 'eject', KeyH: 'hook', KeyF: 'wingman', KeyV: 'probe', Escape: 'pause' };
  addEventListener('keydown', (e) => {
    if (e.target.tagName === 'BUTTON' && (e.code === 'Space' || e.code === 'Enter')) e.target.blur();
    if (/^(Arrow|Space)/.test(e.code)) e.preventDefault();
    if (!e.repeat) {
      if (actions[e.code]) onAction(actions[e.code]);
      if (e.code === 'Space') state.firePressed = true;
    }
    keys.add(e.code);
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); hold.fire = hold.brake = false; releaseStick(); });

  return {
    read(dt) {
      if (keys.has('KeyW')) setThrottle(state.throttle + dt * 0.7);
      if (keys.has('KeyS')) setThrottle(state.throttle - dt * 0.7);
      const k = (a, b) => (keys.has(a) ? 1 : 0) - (keys.has(b) ? 1 : 0);
      const inv = settings.invert ? -1 : 1;
      const curve = (v) => v * (0.45 + 0.55 * Math.abs(v));
      const out = {
        // Default is flight-style: pull back (down) to climb.
        pitch: (k('ArrowDown', 'ArrowUp') || curve(state.sy)) * inv,
        roll: k('ArrowRight', 'ArrowLeft') || curve(state.sx),
        throttle: state.throttle,
        fire: hold.fire || keys.has('Space'),
        brake: hold.brake || keys.has('KeyB'),
        firePressed: state.firePressed,
      };
      state.firePressed = false;
      return out;
    },
    reset() { setThrottle(0); releaseStick(); keys.clear(); hold.fire = hold.brake = false; state.firePressed = false; },
    setThrottle,
  };
}
