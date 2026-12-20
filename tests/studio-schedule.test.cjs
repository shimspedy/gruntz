const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createLoader } = require('./workout-test-utils.cjs');

// Exercise the native program calendar, library selectors and useNow clock.
// Fake only the store snapshots, React hook lifecycle and native foreground event.
function setup(t) {
  const state = {
    now: new Date(2026, 11, 15, 23, 59),
    user: {
      hasHydrated: true, progress: { claimed_missions: new Set() },
      profile: { id: 'private-user', display_name: 'Private', workout_days_per_week: 3, goals: ['Private goal'] },
    },
    program: { hasHydrated: true, selectedProgram: 'raider', currentWeek: 1 },
    library: { activePlanId: null, completedDayIds: [], ready: true, pending: false },
  };
  let clock, dispose, foreground;
  t.mock.method(Date, 'now', () => state.now.getTime());
  t.after(() => dispose?.());
  const store = snapshot => Object.assign(select => select(snapshot), { getState: () => snapshot });
  const library = store(state.library);
  library.persist = { hasHydrated: () => state.library.ready };
  const native = createLoader({ '@react-native-async-storage/async-storage': { getItem: () => null } });
  const { nextPlanDay, planSessionId } = native('src/store/usePlanLibraryStore.ts');
  const load = createLoader({
    react: {
      useMemo: fn => fn(),
      useSyncExternalStore: (_, read) => read(),
      useState: initial => [clock ??= initial(), value => { clock = value; }],
      useEffect: start => { dispose ??= start(); },
    },
    'react-native': { AppState: { addEventListener: (_, update) => {
      foreground = update;
      return { remove() {} };
    } } },
    '@react-native-async-storage/async-storage': { getItem: () => null },
    '../data/workoutPlans': { getWorkoutPlan: id => state.library.plan?.id === id ? state.library.plan : undefined },
    '../store/usePlanLibraryStore': {
      nextPlanDay, planSessionId, usePlanLibraryStore: library, useActivePlanDeferred: () => state.library,
    },
    '../store/useProgramStore': { useProgramStore: store(state.program) },
    '../store/useUserStore': { useUserStore: store(state.user) },
  });
  const { useMissionSchedule } = load('src/studio/missionSchedule.ts');
  const { openTrainingTool } = load('src/studio/tools.ts');
  const { getPlanWeek } = load('src/features/plan.ts');
  return {
    state, render: useMissionSchedule, getPlanWeek, planSessionId,
    preview() {
      const opened = [];
      const ok = openTrainingTool('missions', { isFocused: () => true, navigate: (...args) => opened.push(args) });
      assert.equal(opened.length, ok ? 1 : 0);
      return opened[0];
    },
    catalogLoaded: native('src/data/workoutPlans.ts').plansLoaded,
    advance(date) { foreground('background'); state.now = date; foreground('active'); },
  };
}

test('Studio shows today’s actual Raider mission, matching only its dated claim and the current program week', t => {
  const { state, getPlanWeek, render, catalogLoaded, preview } = setup(t);
  const today = getPlanWeek('raider', 1, state.user.profile, new Set(), state.now).find(day => day.isToday);
  const expected = {
    name: 'Raider Prep', date: '2026-12-15', planned: true, done: false, title: today.workout.title,
    days: ['2026-12-14', '2026-12-15', '2026-12-17', '2026-12-18', '2026-12-19'],
  };
  state.user.progress.claimed_missions = new Set(['2026-12-14:' + today.workout.id, '2026-12-15:studio-unrelated']);
  assert.deepEqual(render(), expected);
  assert.deepEqual(preview(), ['WorkoutDetail', { workoutId: today.workout.id, dateKey: today.dateKey }]);
  state.user.progress.claimed_missions = new Set(['2026-12-15:' + today.workout.id]);
  assert.deepEqual(render(), { ...expected, done: true });
  assert.deepEqual(preview(), ['WeeklyDebrief']);
  assert.equal(catalogLoaded(), false);
});

test('crossing midnight in the background, a lighter week and crossing a year follow the local calendar', t => {
  const { render, advance, state } = setup(t);
  assert.equal(render().planned, true);
  advance(new Date(2026, 11, 16, 0, 1));
  assert.equal(render().date, '2026-12-16');
  assert.equal(render().planned, false);
  assert.equal(render().title, undefined);
  advance(new Date(2026, 11, 17, 10));
  assert.equal(render().planned, true);
  state.program.currentWeek = 6;
  assert.equal(render().planned, false);
  assert.equal(render().days.includes('2026-12-17'), false);
  advance(new Date(2027, 0, 3, 9));
  assert.deepEqual(render().days, ['2026-12-28', '2026-12-29', '2027-01-01', '2027-01-02']);
});

test('a followed plan takes priority, using native reminder days and dated plan completions', t => {
  const { render, advance, state, planSessionId, preview } = setup(t);
  state.library.activePlanId = 'plan-private-id';
  state.library.plan = {
    id: 'plan-private-id', title: 'Strength', days: [
      { id: 'private-a', title: 'Legs' }, { id: 'private-b', title: 'Upper body' },
    ],
  };
  const expected = {
    name: 'Strength', date: '2026-12-15', planned: false, done: false,
    days: ['2026-12-14', '2026-12-16', '2026-12-18'],
  };
  assert.deepEqual(render(), expected);
  assert.deepEqual(preview(), ['LibraryPlanDay', { planId: 'plan-private-id', dayId: 'private-a' }]);
  advance(new Date(2026, 11, 16, 10));
  assert.equal(render().title, 'Legs');
  state.library.completedDayIds = ['private-a'];
  assert.deepEqual(preview(), ['LibraryPlanDay', { planId: 'plan-private-id', dayId: 'private-b' }]);
  assert.equal(render().title, 'Upper body');
  assert.equal(render().done, false);
  state.user.progress.claimed_missions = new Set(['2026-12-16:' + planSessionId('plan-private-id', 'private-a')]);
  assert.deepEqual(render(), { ...expected, date: '2026-12-16', planned: true, done: true, title: 'Legs' });
  assert.deepEqual(preview(), ['WeeklyDebrief']);
  advance(new Date(2026, 11, 18, 10));
  state.library.completedDayIds = ['private-a', 'private-b'];
  assert.deepEqual(preview(), ['LibraryPlanDetail', { planId: 'plan-private-id' }]);
  assert.equal(render(), undefined, 'a finished cycle must not assign the first day again');
});

test('a rest day previews the next unclaimed workout this week, keeping its actual scheduled date', t => {
  const { render, state, advance, getPlanWeek, preview } = setup(t);
  render();
  advance(new Date(2026, 11, 16, 8));
  const days = getPlanWeek('raider', 1, state.user.profile, new Set(), state.now);
  const future = days.filter(day => !day.isPast && day.workout);
  for (const day of future) {
    assert.deepEqual(preview(), ['WorkoutDetail', { workoutId: day.workout.id, dateKey: day.dateKey }]);
    state.user.progress.claimed_missions.add(day.dateKey + ':' + day.workout.id);
  }
  assert.equal(future.length, 3);
  assert.deepEqual(preview(), ['WeeklyDebrief']);
});

test('pending or unavailable training never contributes a guessed mission', t => {
  const { render, state, catalogLoaded, preview } = setup(t);
  state.library.ready = false;
  assert.equal(render(), undefined);
  assert.equal(preview(), undefined);
  state.library.ready = true;
  state.library.pending = true;
  assert.equal(render(), undefined);
  state.library.pending = false;
  state.program.hydrationFailed = true;
  assert.equal(render(), undefined);
  assert.equal(preview(), undefined);
  state.program.hydrationFailed = false;
  state.library.activePlanId = 'missing';
  assert.equal(render(), undefined);
  assert.deepEqual(preview(), ['ProgramSelect']);
  state.library.activePlanId = null;
  state.program.selectedProgram = 'unknown';
  assert.deepEqual(preview(), ['ProgramSelect']);
  state.program.selectedProgram = null;
  assert.equal(render(), undefined);
  assert.deepEqual(preview(), ['ProgramSelect']);
  state.library.plan = { title: 'Empty', days: [] };
  assert.equal(render(), undefined);
  assert.equal(catalogLoaded(), false);
});
