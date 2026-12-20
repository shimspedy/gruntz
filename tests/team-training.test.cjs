const test = require('node:test');
const assert = require('node:assert/strict');
const { createLoader } = require('./workout-test-utils.cjs');

const load = createLoader();
const library = load('src/data/workoutPlans.ts');
const { teamAssignment, teamTrainingStats, trainingChoices, workoutNote } = load('src/features/teamTraining.ts');

test('every local workout can be shared with its exact day and a short note', () => {
  for (const plan of library.allPlans()) {
    assert.match(plan.id, /^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/);
    for (const day of plan.days) {
      const ptNote = workoutNote(day, '   Bring\n water!  ');
      assert.ok(ptNote.length <= 200, day.id);
      const result = teamAssignment({ ptPlanId: plan.id, ptNote }, true);
      assert.equal(result.plan, plan);
      assert.equal(result.day, day);
      assert.equal(result.note, 'Bring water!');
    }
  }
});

test('unknown IDs, old free-text notes, invalid day links, and military restrictions fail closed', () => {
  const ptPlanId = 'gz-ruck-march-prep';
  assert.equal(teamAssignment({ ptPlanId, ptNote: 'PT day 1' }, false), null);
  assert.equal(teamAssignment({ ptPlanId: 'https://external.example', ptNote: 'PT day 1' }, true), null);
  for (const ptNote of ['Saturday at 7', 'PT day 0', 'PT day 999', 'PT day -1', 'PT day 1?open=other']) {
    const result = teamAssignment({ ptPlanId, ptNote }, true);
    assert.equal(result.day, null);
    assert.equal(result.note, ptNote);
  }
  const day = library.getWorkoutPlan(ptPlanId).days[0];
  assert.equal(workoutNote(day, ''), 'PT day 1');
  const long = workoutNote(day, 'a'.repeat(179) + '💪'.repeat(40));
  assert.ok(long.length <= 200);
  assert.equal(long.isWellFormed(), true);
});

test('chooser prefers current plans, searches goals and hides military-only plans from civilians', () => {
  assert.deepEqual(trainingChoices(true, 'gz-10k-builder', 'gz-ruck-march-prep', '').slice(0, 2).map((p) => p.id),
    ['gz-10k-builder', 'gz-ruck-march-prep']);
  assert.ok(trainingChoices(true, null, null, '  Ruck   march  ').some((p) => p.id === 'gz-ruck-march-prep'));
  assert.ok(!trainingChoices(false, 'gz-ruck-march-prep', null, '').some((p) => p.audience === 'military'));
  assert.equal(trainingChoices(false, null, null, 'zxzxzz-no-plan').length, 0);
});

test('training stats count all sessions and exclude stale readiness colors', () => {
  const today = new Date(2026, 11, 15, 10);
  const yesterday = new Date(2026, 11, 14, 10);
  const member = { updatedAt: today.toISOString(), status: 'green', weekSessions: 1, trainedToday: true };
  const stats = teamTrainingStats([
    member,
    { ...member, status: 'red' },
    { ...member, updatedAt: yesterday.toISOString(), trainedToday: false },
    { ...member, updatedAt: 'bad', trainedToday: false },
    { ...member, status: 'unknown', weekSessions: 3 },
  ], today);
  assert.deepEqual(stats, { trained: 3, sessions: 7, checkedIn: 2, green: 1 });
});
