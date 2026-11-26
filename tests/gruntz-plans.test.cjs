const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createLoader } = require('./workout-test-utils.cjs');

const load = createLoader();
const library = load('src/data/workoutPlans.ts');
const { GRUNTZ_PLANS } = load('src/data/gruntzPlans.ts');
const videos = new Set(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'data', 'exerciseLibrary.json'), 'utf8')).map((i) => i.key));

test('every Gruntz plan slot resolves to a library exercise with a real video', () => {
  const exercises = library.planExercises();
  for (const plan of GRUNTZ_PLANS) {
    assert.ok(plan.days.length > 0, plan.id);
    for (const day of plan.days) {
      assert.ok(day.exercises.length > 0, `${day.id} is empty`);
      for (const slot of day.exercises) {
        assert.ok(exercises[slot.exercise_id], `${day.id}: unknown exercise ${slot.exercise_id}`);
        assert.ok(slot.video_key && videos.has(slot.video_key), `${day.id}: missing video ${slot.video_key}`);
        if (slot.measure === 'time') assert.ok(slot.duration_seconds >= 10, `${day.id}: ${slot.exercise_id} duration`);
        if (slot.measure === 'reps') assert.ok(slot.reps >= 2, `${day.id}: ${slot.exercise_id} has a meaningful rep target`);
        if (slot.measure === 'amrap' || slot.measure === 'failure') assert.equal(slot.reps, undefined, `${day.id}: AMRAP prefills nothing`);
        assert.ok(day.estimated_minutes >= 10 && day.estimated_minutes <= 180, `${day.id}: ${day.estimated_minutes} min`);
        assert.ok(slot.sets >= 1, `${day.id}: sets`);
      }
    }
    assert.equal(plan.days.length, plan.summary.duration_weeks * plan.summary.days_per_week, `${plan.id} has a day for every week`);
  }
});

test('plan ids are unique across the merged library', () => {
  const ids = library.allPlans().map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(library.PLAN_COUNT, ids.length);
});

test('civilians never see military plans; military athletes see all', () => {
  const military = GRUNTZ_PLANS.filter((p) => p.audience === 'military');
  assert.ok(military.length >= 10);
  const civilian = library.plansFor(false);
  assert.ok(!civilian.some((p) => p.audience === 'military'));
  assert.ok(civilian.some((p) => p.id === 'gz-couch-to-5k'), 'running plans are for everyone');
  assert.equal(library.planCountFor(false), civilian.length);
  assert.equal(library.planCountFor(true), library.allPlans().length);
  assert.ok(!library.planCategories('program', false).some((c) => c.id === 'tactical'));
  assert.ok(library.planCategories('program', true).some((c) => c.id === 'tactical'));
});

test('the website guides have matching plans', () => {
  for (const id of ['gz-ruck-march-prep', 'gz-two-mile-run', 'gz-pull-up-builder', 'gz-plank-endurance', 'gz-hand-release-push-ups']) {
    assert.ok(library.getWorkoutPlan(id), id);
  }
});
