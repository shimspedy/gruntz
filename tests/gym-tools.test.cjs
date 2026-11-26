const test = require('node:test');
const assert = require('node:assert/strict');
const { createLoader } = require('./workout-test-utils.cjs');

const load = createLoader();
const gym = load('src/features/gymTools.ts');

test('plate math loads each side heaviest first', () => {
  assert.deepEqual(gym.platesFor(225, 'lb').perSide, [45, 45]);
  assert.deepEqual(gym.platesFor(185, 'lb').perSide, [45, 25]);
  assert.deepEqual(gym.platesFor(100, 'kg').perSide, [25, 15]);
  assert.equal(gym.platesFor(45, 'lb'), null, 'empty bar');
  assert.equal(gym.describePlates(gym.platesFor(315, 'lb'), 'lb'), 'Each side: 3 × 45 lb');
});

test('an unloadable target reports the closest weight', () => {
  const load = gym.platesFor(137, 'lb');
  assert.equal(load.exact, false);
  assert.equal(load.loaded, 135);
});

test('overload is suggested only after every set hit the target at one weight', () => {
  const sets = (w, reps) => reps.map((r) => ({ weight: w, reps: r, unit: 'lb' }));
  assert.deepEqual(gym.overloadSuggestion(sets(135, [10, 10, 10]), 10, 'lb'), { from: 135, to: 140 });
  assert.equal(gym.overloadSuggestion(sets(135, [10, 9, 8]), 10, 'lb'), null, 'missed reps');
  assert.equal(gym.overloadSuggestion([{ weight: 135, reps: 10 }, { weight: 145, reps: 10 }], 10, 'lb'), null, 'mixed weights');
  assert.equal(gym.overloadSuggestion(sets(15, [12, 12]), 10, 'lb'), null, 'light dumbbells progress by reps');
  assert.equal(gym.overloadSuggestion([{ weight: 60, reps: 10, unit: 'kg' }], 10, 'lb'), null, 'other unit');
  assert.deepEqual(gym.overloadSuggestion([{ weight: 60, reps: 10, unit: 'kg' }], 8, 'kg'), { from: 60, to: 62.5 });
  assert.equal(gym.overloadSuggestion(undefined, 10, 'lb'), null);
});
