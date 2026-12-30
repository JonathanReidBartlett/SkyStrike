import test from 'node:test';
import assert from 'node:assert/strict';
import { skyFor } from '../src/skies.js';
import { getRound, DRILLS, CAMPAIGN_LENGTH } from '../src/config.js';

const campaign = Array.from({ length: CAMPAIGN_LENGTH }, (_, i) => getRound(i + 1));
const all = [...campaign, ...Object.keys(DRILLS).map(getRound), ...Array.from({ length: 16 }, (_, i) => getRound(CAMPAIGN_LENGTH + 1 + i)), getRound('daily:2026-12-29')];

test('every campaign mission has its own sky', () => {
  assert.equal(new Set(campaign.map((r) => skyFor(r).label)).size, CAMPAIGN_LENGTH);
});

test('night missions have a moon and day missions a sun', () => {
  for (const r of all) assert.equal(!!skyFor(r).moon, r.weather === 'night', `${r.name} (${r.weather})`);
});

test('a mission keeps the same sky each time it is flown', () => {
  for (const r of all) assert.deepEqual(skyFor(r), skyFor(getRound(r.n)));
});

test('rain and storm missions are cloudy', () => {
  for (const r of all.filter((x) => x.weather === 'rain' || x.weather === 'storm')) {
    const s = skyFor(r);
    assert.ok(s.overcast || s.storm, r.name);
  }
});
