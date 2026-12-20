const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createLoader } = require('./workout-test-utils.cjs');

const at = '2026-12-01T14:02:45.098Z';
const time = Date.parse(at);
function entry(id, props = {}) {
  return {
    id, at, workoutTitle: 'Morning', unit: 'kg', sets: [{ weight: 10, reps: 3 }],
    movement: { exerciseId: 'private' }, ...props,
  };
}

function setup() {
  const state = {
    user: { profile: { id: 'local', created_at: '2025-02-01T00:00:00Z' }, hasHydrated: true },
    keys: new Map(), uid: null, erase: { status: 'ready' }, hydrated: true,
    logs: { push: [entry('1')] },
  };
  const store = {
    persist: { hasHydrated: () => state.hydrated },
    getState: () => ({ logs: state.logs }),
  };
  const load = createLoader({
    'react-native': { Platform: { OS: 'ios' } },
    '../store/useUserStore': { useUserStore: { getState: () => state.user } },
    '@react-native-async-storage/async-storage': { getItem: async key => {
      state.onRead?.();
      return state.keys.get(key) ?? null;
    } },
    './exerciseLogStorage': { exerciseLogStorage: { getItem: () => null } },
    '../store/useExerciseLogStore': { useExerciseLogStore: store, summarize: (...args) =>
      load('src/store/useExerciseLogStore.ts').summarize(...args) },
    './erase': { studioEraseState: () => state.erase },
    '../services/supabaseClient': { getSupabase: () => ({ auth: { getSession: async () => ({
      data: { session: state.uid ? { user: { id: state.uid } } : null }, error: state.error,
    }) } }) },
  });
  return { state, read: load('src/studio/history.ts').studioHistory };
}

test('native projection groups completed work once, preserves repeats and converts mixed units without exposing sets', async () => {
  const { state, read } = setup();
  state.logs = {
    push: [entry('1'), entry('1'), entry('2', { at: new Date(time + 60000).toISOString() })],
    press: [entry('3', { unit: 'lb', sets: [{ weight: 100, reps: 2 }, { seconds: 20 }] })],
    imported: [entry('strong:csv'), entry('another', { source: 'strong:source' })],
    skipped: [entry('invalid-time', { at: 'invalid' }), entry('invalid-unit', { unit: '?' }), entry('no-work', { sets: [] })],
  };
  const before = structuredClone(state.logs);
  const result = await read('local-local');
  assert.deepEqual(result.workouts, [
    { at: time, name: 'Morning', sets: 3, kg: 30 + 200 * 0.45359237 },
    { at: time + 60000, name: 'Morning', sets: 1, kg: 30 },
  ]);
  assert.deepEqual(await read('local-local'), result);
  assert.deepEqual(state.logs, before);
});

test('account, device and backup must agree, including after sign-out or a paused restore', async () => {
  const { state, read } = setup();
  const empty = { workouts: [] };
  assert.deepEqual(await read('local-other'), empty);
  assert.deepEqual(await read('A'), empty);
  state.uid = 'A';
  assert.deepEqual(await read('A'), empty);
  state.keys.set('@gruntz_backup_owner', 'A');
  assert.deepEqual(await read('A'), empty);
  state.keys.set('@gruntz_backup_synced_at', '2020-12-01T00:00:00Z');
  assert.deepEqual(await read('A'), empty);
  state.keys.set('@gruntz_backup_synced_at', at);
  assert.equal((await read('A')).workouts.length, 1);
  state.keys.set('@gruntz_backup_paused', '1');
  assert.deepEqual(await read('A'), empty);
  state.keys.delete('@gruntz_backup_paused');
  state.uid = 'B';
  assert.deepEqual(await read('B'), empty);
  state.uid = null;
  assert.deepEqual(await read('local-local'), empty);
});

test('no history during hydration, erase, uncertain auth, or a switch while reading', async () => {
  for (const change of [
    s => { s.hydrated = false; },
    s => { s.user.hasHydrated = false; },
    s => { s.user.hydrationFailed = true; },
    s => { s.error = Error('Unavailable'); },
    s => { s.erase.status = 'erasing'; },
    s => { s.onRead = () => { s.user.profile = { ...s.user.profile }; }; },
    s => { s.onRead = () => { s.uid = 'B'; }; },
    s => { s.onRead = () => { s.logs = { ...s.logs }; }; },
    s => { s.onRead = () => { s.erase = { status: 'ready' }; }; },
  ]) {
    const { state, read } = setup();
    change(state);
    assert.deepEqual(await read('local-local'), { workouts: [] });
  }
});

test('large histories stay in native Gruntz without presenting incomplete totals', async () => {
  const { state, read } = setup();
  state.logs = Object.fromEntries(Array.from({ length: 10 }, (_, n) =>
    [n, Array.from({ length: 210 }, (_, i) => entry(String(i), { at: new Date(time + n * 210 + i).toISOString() }))]));
  assert.deepEqual(await read('local-local'), { workouts: [] });
});
