const test = require('node:test');
const assert = require('node:assert/strict');
const { createLoader } = require('./workout-test-utils.cjs');
const { initialMockTest, mockTestReducer, stopwatchSeconds, withinRange } = createLoader()('src/features/mockTest.ts');

const run = (actions, count = 3) => actions.reduce((state, action) => mockTestReducer(state, action, count), initialMockTest);
const plain = (value) => JSON.parse(JSON.stringify(value));

test('a timed event is started, stopped and kept, and the test clock starts with the first event', () => {
  const stopped = run([{ type: 'start', at: 1000 }, { type: 'stop', at: 135_400 }]);
  assert.equal(stopped.stopped, 134);
  assert.equal(stopped.startedAt, 1000);
  assert.equal(stopped.runningSince, null);
  const kept = mockTestReducer(stopped, { type: 'record', eventId: 'sdc', value: stopped.stopped, at: 140_000 }, 3);
  assert.deepEqual(plain(kept), { index: 1, scores: { sdc: 134 }, startedAt: 1000, runningSince: null, stopped: null });
  // A second start while running, or a stop while stopped, changes nothing.
  const running = run([{ type: 'start', at: 1000 }]);
  assert.equal(mockTestReducer(running, { type: 'start', at: 5000 }, 3), running);
  assert.equal(mockTestReducer(initialMockTest, { type: 'stop', at: 5000 }, 3), initialMockTest);
  assert.equal(stopwatchSeconds(1000, 1100), 1, 'a tap-tap is one second, never zero');
});

test('redo clears a stopped time; skip leaves the event out; back drops the result being redone', () => {
  assert.equal(run([{ type: 'start', at: 0 }, { type: 'stop', at: 9000 }, { type: 'redo' }]).stopped, null);
  const skipped = run([{ type: 'record', eventId: 'a', value: 40, at: 1 }, { type: 'skip', at: 2 }, { type: 'record', eventId: 'c', value: 900, at: 3 }]);
  assert.deepEqual(plain(skipped.scores), { a: 40, c: 900 });
  assert.equal(skipped.index, 3);
  // Finished: nothing more is recorded.
  assert.equal(mockTestReducer(skipped, { type: 'record', eventId: 'd', value: 5, at: 4 }, 3), skipped);
  assert.equal(mockTestReducer(skipped, { type: 'skip', at: 4 }, 3), skipped);
  const back = run([{ type: 'record', eventId: 'a', value: 40, at: 1 }, { type: 'back', eventId: 'a' }]);
  assert.deepEqual(plain(back), { index: 0, scores: {}, startedAt: 1, runningSince: null, stopped: null });
  assert.equal(mockTestReducer(initialMockTest, { type: 'back', eventId: 'a' }, 3), initialMockTest);
  const mid = run([{ type: 'record', eventId: 'a', value: 40, at: 1 }, { type: 'start', at: 2 }]);
  assert.equal(mockTestReducer(mid, { type: 'back', eventId: 'a' }, 3), mid, 'not while the stopwatch is running');
  assert.equal(mockTestReducer(initialMockTest, { type: 'record', eventId: 'a', value: 0, at: 1 }, 3), initialMockTest);
});

test('results outside what an event can be are refused', () => {
  assert.equal(withinRange({ unit: 'reps' }, 62), true);
  assert.equal(withinRange({ unit: 'reps' }, 62.5), false);
  assert.equal(withinRange({ unit: 'reps' }, 501), false);
  assert.equal(withinRange({ unit: 'pounds' }, 340), true);
  assert.equal(withinRange({ unit: 'pounds' }, 99_999), false);
  assert.equal(withinRange({ unit: 'seconds' }, 840), true);
  assert.equal(withinRange({ unit: 'seconds' }, 6 * 3600 + 1), false);
  for (const bad of [0, -5, NaN, Infinity]) assert.equal(withinRange({ unit: 'meters' }, bad), false);
});
