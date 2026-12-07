const test = require('node:test');
const assert = require('node:assert/strict');
const { createLoader } = require('./workout-test-utils.cjs');
const { eventPace, paceGeometry } = createLoader()('src/features/testPace.ts');

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 7, 9).getTime();
const at = (daysAgo) => new Date(NOW - daysAgo * DAY).toISOString();
const reps = { id: 'pushups', direction: 'higher', unit: 'reps' };
const run = { id: 'two_mile', direction: 'lower', unit: 'seconds' };
const attempt = (daysAgo, scores) => ({ id: `a${daysAgo}`, testId: 'army_aft', recordedAt: daysAgo === null ? null : at(daysAgo), scores });
const TEST_DAY = '2026-12-27'; // 20 days after NOW

test('no pace without two dated checks on different days and a test date ahead', () => {
  const two = [attempt(20, { pushups: 30 }), attempt(0, { pushups: 36 })];
  assert.ok(eventPace(reps, two, 40, TEST_DAY, NOW));
  assert.equal(eventPace(reps, [attempt(0, { pushups: 36 })], 40, TEST_DAY, NOW), null);
  assert.equal(eventPace(reps, [attempt(null, { pushups: 30 }), attempt(0, { pushups: 36 })], 40, TEST_DAY, NOW), null, 'an undated baseline has no place on a time axis');
  assert.equal(eventPace(reps, [attempt(0.2, { pushups: 30 }), attempt(0, { pushups: 36 })], 40, TEST_DAY, NOW), null);
  for (const date of [null, undefined, '', 'soon', '2026-12-01']) assert.equal(eventPace(reps, two, 40, date, NOW), null);
  assert.equal(eventPace(reps, two, 0, TEST_DAY, NOW), null);
  assert.equal(eventPace(reps, [attempt(20, { two_mile: 900 }), attempt(0, { two_mile: 880 })], 40, TEST_DAY, NOW), null, 'results for another event');
});

test('the line runs from the first dated result to the target on test day', () => {
  // 30 reps 20 days ago, target 40 in 20 days: the line is at 35 today.
  const ahead = eventPace(reps, [attempt(20, { pushups: 30 }), attempt(0, { pushups: 36 })], 40, TEST_DAY, NOW);
  assert.equal(ahead.requiredNow, 35);
  assert.equal(ahead.onPace, true);
  assert.equal(ahead.daysLeft, 20);
  // +6 in 20 days, 20 more days at that rate: 42.
  assert.equal(ahead.projected, 42);
  assert.equal(ahead.reachesTarget, true);
  const behind = eventPace(reps, [attempt(20, { pushups: 30 }), attempt(0, { pushups: 32 })], 40, TEST_DAY, NOW);
  assert.equal(behind.onPace, false);
  assert.equal(behind.projected, 34);
  assert.equal(behind.reachesTarget, false);
});

test('for a time, lower is better and the projection never runs below zero or far past the data', () => {
  const pace = eventPace(run, [attempt(20, { two_mile: 960 }), attempt(0, { two_mile: 930 })], 900, TEST_DAY, NOW);
  assert.equal(pace.requiredNow, 930);
  assert.equal(pace.onPace, true);
  assert.equal(pace.projected, 900);
  assert.equal(pace.reachesTarget, true);
  const slower = eventPace(run, [attempt(20, { two_mile: 960 }), attempt(0, { two_mile: 990 })], 900, TEST_DAY, NOW);
  assert.equal(slower.onPace, false);
  assert.equal(slower.reachesTarget, false);
  const collapse = eventPace(reps, [attempt(2, { pushups: 40 }), attempt(0, { pushups: 10 })], 40, TEST_DAY, NOW);
  assert.equal(collapse.projected, 0);
  const spike = eventPace(reps, [attempt(2, { pushups: 10 }), attempt(0, { pushups: 30 })], 40, TEST_DAY, NOW);
  assert.equal(spike.projected, 80, 'capped at twice the target');
});

test('the chart puts better at the top for both directions and keeps every point inside the box', () => {
  const up = eventPace(reps, [attempt(20, { pushups: 30 }), attempt(0, { pushups: 36 })], 40, TEST_DAY, NOW);
  const g = paceGeometry(up, 'higher', 300, 56);
  assert.ok(g.required.y2 < g.required.y1, 'the target sits above the start for reps');
  const down = eventPace(run, [attempt(20, { two_mile: 960 }), attempt(0, { two_mile: 930 })], 900, TEST_DAY, NOW);
  const h = paceGeometry(down, 'lower', 300, 56);
  assert.ok(h.required.y2 < h.required.y1, 'a faster target also sits above the start');
  for (const geometry of [g, h]) {
    for (const n of [geometry.required.x1, geometry.required.x2, geometry.dot.x]) assert.ok(n >= 0 && n <= 300);
    for (const n of [geometry.required.y1, geometry.required.y2, geometry.dot.y]) assert.ok(n >= 0 && n <= 56);
    assert.ok(geometry.dot.x < geometry.required.x2, 'today is before test day');
  }
});
