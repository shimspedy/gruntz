const test = require('node:test');
const assert = require('node:assert/strict');
const { createLoader } = require('./workout-test-utils.cjs');

const load = createLoader();
const scoring = load('src/features/officialScoring.ts');
const body = load('src/features/bodyComposition.ts');
const audience = load('src/features/serviceAudience.ts');

test('military access follows status as well as the Military Prep goal', () => {
  assert.equal(audience.isMilitaryProfile({ goals: ['Build Muscle'], service_status: 'civilian' }), false);
  assert.equal(audience.isMilitaryProfile({ goals: ['Build Muscle'] }), false);
  assert.equal(audience.isMilitaryProfile({ goals: ['Military Prep'], service_status: 'civilian' }), true, 'preparing to join');
  assert.equal(audience.isMilitaryProfile({ goals: [], service_status: 'active' }), true);
  assert.equal(audience.isMilitaryProfile({ goals: [], service_status: 'veteran' }), true);
  assert.equal(audience.isMilitaryProfile(null), false);
});

test('no chart points without sex and age', () => {
  assert.equal(scoring.estimateOfficialScore('army_aft', { pushups: 40 }, { sex: undefined, age: 25 }), null);
  assert.equal(scoring.estimateOfficialScore('army_aft', { pushups: 40 }, { sex: 'male', age: null }), null);
  assert.equal(scoring.estimateOfficialScore('general_readiness', { pushups: 40 }, { sex: 'male', age: 25 }), null);
  assert.equal(scoring.canScore('space_force_hpa'), false);
});

test('a strong AFT passes general, and the combat standard needs 350', () => {
  const scores = { deadlift: 340, pushups: 60, sdc: 100, plank: 220, two_mile: 840 };
  const general = scoring.estimateOfficialScore('army_aft', scores, { sex: 'male', age: 24 });
  assert.equal(general.entered, 5);
  assert.equal(general.requiredTotal, 300);
  assert.equal(general.passing, true);
  assert.ok(general.total > 400 && general.total <= 500, `total ${general.total}`);
  const combat = scoring.estimateOfficialScore('army_aft', scores, { sex: 'female', age: 24, combat: true });
  assert.equal(combat.combat, true);
  assert.equal(combat.requiredTotal, 350);
});

test('an event under its minimum fails the test even with a high total', () => {
  const r = scoring.estimateOfficialScore('army_aft', { deadlift: 340, pushups: 1, sdc: 100, plank: 220, two_mile: 840 }, { sex: 'male', age: 24 });
  assert.equal(r.events.pushups.meetsMinimum, false);
  assert.equal(r.passing, false);
  assert.ok(r.events.pushups.minimumPerformance > 1);
});

test('partial logs give points but no verdict', () => {
  const r = scoring.estimateOfficialScore('marine_pft', { pullups: 20 }, { sex: 'male', age: 22 });
  assert.equal(r.entered, 1);
  assert.equal(r.passing, null);
  assert.ok(r.events.pullups.points > 0);
});

test('Marine combat arms scores on the male chart with a 210 line', () => {
  const scores = { pullups: 10, plank: 200, three_mile: 1500 };
  const female = scoring.estimateOfficialScore('marine_pft', scores, { sex: 'female', age: 22 });
  const combat = scoring.estimateOfficialScore('marine_pft', scores, { sex: 'female', age: 22, combat: true });
  const male = scoring.estimateOfficialScore('marine_pft', scores, { sex: 'male', age: 22 });
  assert.equal(combat.total, male.total);
  assert.equal(combat.requiredTotal, 210);
  assert.ok(female.total >= combat.total);
});

test('Air Force waits on body composition for a verdict', () => {
  const scores = { pushups: 50, core: 50, two_mile: 900 };
  const without = scoring.estimateOfficialScore('air_force_pfra', scores, { sex: 'male', age: 25 });
  assert.equal(without.needsBodyComposition, true);
  assert.equal(without.passing, null);
  const withRatio = scoring.estimateOfficialScore('air_force_pfra', scores, { sex: 'male', age: 25, waistToHeight: 0.46 });
  assert.ok(withRatio.total > without.total);
  assert.notEqual(withRatio.passing, null);
});

test('scoring age counts forward from when it was picked and stays in chart range', () => {
  assert.equal(scoring.scoringAge({ scoring_age: 26, scoring_age_on: '2026-11-26' }, new Date('2026-11-26T12:00:00')), 26);
  assert.equal(scoring.scoringAge({ scoring_age: 26, scoring_age_on: '2026-11-26' }, new Date('2027-01-02T12:00:00')), 26, 'no jump on 1 January');
  assert.equal(scoring.scoringAge({ scoring_age: 26, scoring_age_on: '2026-11-26' }, new Date('2027-11-26T12:00:00')), 27, 'a year after picking');
  assert.equal(scoring.scoringAge({ scoring_age: 12 }), null);
  assert.equal(scoring.scoringAge({}), null);
});

test('Army waist-to-height is cut to three decimals and must be under 0.55', () => {
  // 0.54996 cuts to 0.549 and passes; exactly 0.55 does not.
  assert.equal(body.screenBodyComposition('army', { waistIn: 38.4972, heightIn: 70 }).meets, true);
  assert.equal(body.screenBodyComposition('army', { waistIn: 38.5, heightIn: 70 }).meets, false);
});

test('Marine line is stricter and the Coast Guard falls back to the DoD line', () => {
  const marine = body.screenBodyComposition('marines', { waistIn: 37, heightIn: 70 });
  assert.equal(marine.cutoff, 0.52);
  assert.equal(marine.meets, false);
  const cg = body.screenBodyComposition('coast_guard', { waistIn: 37, heightIn: 70 });
  assert.equal(cg.branchRule, false);
  assert.equal(cg.meets, true);
  assert.match(cg.note, /Coast Guard/);
});

test('implausible tape numbers are refused', () => {
  assert.equal(body.validMeasurement(34, 70), true);
  assert.equal(body.validMeasurement(340, 70), false);
  assert.equal(body.validMeasurement(34, 7), false);
});

test('the next step is the easiest chart row worth more than the athlete has now', () => {
  const reps = { id: 'r', name: 'R', unit: 'reps', better: 'higher', brackets: [{ sex: 'any', ageMin: 17, ageMax: 99, points: [[10, 60], [12, 63], [20, 100]] }] };
  const run = { id: 't', name: 'T', unit: 'seconds', better: 'lower', brackets: [{ sex: 'any', ageMin: 17, ageMax: 99, points: [[1080, 100], [1200, 80], [1500, 60]] }] };
  // Nothing logged: the first result that scores at all.
  assert.deepEqual({ ...scoring.nextStepFor(reps, 'male', 25, 0) }, { performance: 10, points: 60, gain: 60 });
  assert.deepEqual({ ...scoring.nextStepFor(reps, 'male', 25, 60) }, { performance: 12, points: 63, gain: 3 });
  // For a time, the easiest better row is the slowest one that still scores more.
  assert.deepEqual({ ...scoring.nextStepFor(run, 'male', 25, 60) }, { performance: 1200, points: 80, gain: 20 });
  assert.equal(scoring.nextStepFor(reps, 'male', 25, 100), null, 'nothing above the top of the chart');
  assert.equal(scoring.nextStepFor(reps, 'male', 12, 0), null, 'no bracket, no step');

  // On a real chart the step agrees with the chart's own scoring.
  const scores = { deadlift: 340, pushups: 40, sdc: 100, plank: 220, two_mile: 840 };
  const estimate = scoring.estimateOfficialScore('army_aft', scores, { sex: 'male', age: 24 });
  const step = estimate.events.pushups.next;
  assert.ok(step && step.performance > 40 && step.gain > 0);
  const after = scoring.estimateOfficialScore('army_aft', { ...scores, pushups: step.performance }, { sex: 'male', age: 24 });
  assert.equal(after.events.pushups.points, step.points);
  const before = scoring.estimateOfficialScore('army_aft', { ...scores, pushups: step.performance - 1 }, { sex: 'male', age: 24 });
  assert.equal(before.events.pushups.points, estimate.events.pushups.points, 'one rep short of the step earns nothing more');
});
