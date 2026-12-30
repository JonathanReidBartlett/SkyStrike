// Synthesised sound, so there are no asset files to load.
import { PULL_UP_WAV } from './voice.js';
import { RADIO_WAVS } from './radio.js';
import { threats } from './game.js';

export function createAudio() {
  const calls = {};
  let radioFree = 0, ac, engine, engineGain, noise, voice, muted = false, beepT = 0, voiceT = 0;

  function start() {
    if (ac) return ac.resume();
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ac = new AC();
    noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource();
    src.buffer = noise; src.loop = true;
    engine = ac.createBiquadFilter(); engine.type = 'lowpass'; engine.frequency.value = 200;
    engineGain = ac.createGain(); engineGain.gain.value = 0;
    src.connect(engine).connect(engineGain).connect(ac.destination);
    src.start();
    const decode = (wav, done) => ac.decodeAudioData(Uint8Array.from(atob(wav), (c) => c.charCodeAt(0)).buffer, done);
    decode(PULL_UP_WAV, (buffer) => (voice = buffer));
    for (const [key, wav] of Object.entries(RADIO_WAVS)) decode(wav, (buffer) => (calls[key] = buffer));
  }
  // Radio calls queue up behind each other so two voices never talk at once.
  function transmit(key) {
    const buffer = calls[key];
    if (!buffer || muted || radioFree > ac.currentTime + 2.5) return;
    const s = ac.createBufferSource(), band = ac.createBiquadFilter(), g = ac.createGain();
    const at = Math.max(ac.currentTime, radioFree);
    s.buffer = buffer;
    band.type = 'bandpass'; band.frequency.value = 1500; band.Q.value = 0.8;
    g.gain.value = 1.3;
    s.connect(band).connect(g).connect(ac.destination);
    s.start(at);
    radioFree = at + buffer.duration + 0.2;
  }
  function say() {
    if (!voice || muted) return;
    const s = ac.createBufferSource(), band = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = voice;
    band.type = 'bandpass'; band.frequency.value = 1400; band.Q.value = 0.6; // cockpit speaker
    g.gain.value = 1.4;
    s.connect(band).connect(g).connect(ac.destination);
    s.start();
  }
  // A tone that holds its volume for the whole duration (tone() fades out).
  function beep(freq, dur, vol) {
    if (!ac || muted) return;
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
    o.type = 'square';
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t);
    g.gain.setValueAtTime(vol, t + dur - 0.01);
    g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g).connect(ac.destination);
    o.start(t); o.stop(t + dur);
  }
  function tone(freq, dur, type = 'square', vol = 0.06, to = freq) {
    if (!ac || muted) return;
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(ac.destination);
    o.start(t); o.stop(t + dur);
  }
  function burst(dur, freq, vol) {
    if (!ac || muted) return;
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), t = ac.currentTime;
    s.buffer = noise; f.type = 'lowpass'; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(ac.destination);
    s.start(t); s.stop(t + dur);
  }
  return {
    start,
    event(e) {
      if (e.type === 'radio') transmit(e.voice);
      if (e.type === 'gun') burst(0.07, 1800, 0.18);
      if (e.type === 'rail') { tone(1800, 0.3, 'sawtooth', 0.15, 120); burst(0.4, 2500, 0.3); }
      if (e.type === 'shield') tone(500, 0.15, 'sine', 0.15, 900);
      if (e.type === 'missile') burst(0.8, 900, e.hostile ? 0.15 : 0.35);
      if (e.type === 'explosion') burst(e.big ? 1.8 : 0.9, 420, e.big ? 0.8 : 0.45);
      if (e.type === 'hit') burst(0.2, 700, 0.5);
      if (e.type === 'lock') tone(1400, 0.35);
      if (e.type === 'flare') burst(0.3, 3000, 0.15);
      if (e.type === 'jettison') { burst(0.25, 500, 0.6); tone(160, 0.3, 'triangle', 0.25, 60); }
      if (e.type === 'boom') { burst(1.1, 160, 1); tone(70, 0.6, 'sine', 0.5, 35); }
      if (e.type === 'eject') { burst(1, 2600, 0.6); tone(200, 0.6, 'sawtooth', 0.2, 900); }
      if (e.type === 'mayday') for (const i of [0, 1, 2]) setTimeout(() => beep(700, 0.18, 0.16), i * 260);
      if (e.type === 'catapult') { burst(2, 1400, 0.9); tone(90, 1.8, 'sawtooth', 0.12, 420); }
      if (e.type === 'trap') { tone(130, 0.5, 'sawtooth', 0.4, 40); burst(0.7, 600, 0.7); }
      if (e.type === 'bombdrop') { tone(220, 0.12, 'triangle', 0.3, 90); burst(0.5, 1200, 0.12); }
      if (e.type === 'touchdown') burst(0.4, 300, 0.5);
    },
    update(g, dt) {
      if (!ac) return;
      const p = g?.plane;
      const live = p && !muted && g.phase !== 'failed' && g.phase !== 'won';
      engineGain.gain.setTargetAtTime(live ? 0.04 + p.throttle * 0.12 : 0, ac.currentTime, 0.1);
      if (!live) return;
      engine.frequency.setTargetAtTime(180 + p.throttle * 700 + p.speed, ac.currentTime, 0.1);
      const { incoming, locking, pullUp } = threats(g);
      voiceT -= dt;
      if (pullUp && voiceT <= 0) { say(); voiceT = 1.8; }
      beepT -= dt;
      if (incoming.length) {
        // Long, loud tone while a missile is inbound.
        if (beepT <= 0) { beep(960, 0.8, 0.14); beepT = 0.9; }
      } else if (locking) {
        // Rapid beeps while an enemy is acquiring a lock.
        if (beepT <= 0 || beepT > 0.12) { beep(1650, 0.055, 0.1); beepT = 0.11; }
      } else if (beepT <= 0) {
        if (g.laserOn) { tone(2200, 0.1, 'sawtooth', 0.04, 1500); beepT = 0.09; }
        else if (p.stalled && !p.onGround) { tone(320, 0.2); beepT = 0.4; }
      }
    },
    toggle() { muted = !muted; return muted; },
    silence() { engineGain?.gain.setTargetAtTime(0, ac.currentTime, 0.05); },
  };
}
