const test = require('node:test');
const assert = require('node:assert/strict');
const { createLoader } = require('./workout-test-utils.cjs');

// Run the real cold-start path against a serialized snapshot, including the
// version, age and onboarding checks. No device storage or navigator needed.
async function restore(state, metadata = {}) {
  const raw = JSON.stringify({ version: 3, savedAt: Date.now(), state, ...metadata });
  const slots = [];
  const load = createLoader({
    react: {
      useState(value) {
        const slot = slots.push(value) - 1;
        return [value, next => { slots[slot] = next; }];
      },
      useRef: current => ({ current }),
      useCallback: fn => fn,
      useEffect: fn => fn(),
    },
    'react-native': { AppState: { addEventListener: () => ({ remove() {} }) } },
    '@react-native-async-storage/async-storage': { getItem: async key => key === '@gruntz_nav_state' ? raw : null },
    '../services/crashReporting': {},
    '../store/useUserStore': {},
  });
  load('src/navigation/savedNavigation.ts').useSavedNavigation(true, true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(slots[0], true);
  return slots[1];
}

test('build 86 upgrade restores Train after leaving Test, even with a stale Tabs navigation command', async () => {
  const { TabRouter, CommonActions } = await import('@react-navigation/routers');
  const router = TabRouter({ initialRouteName: 'Train', backBehavior: 'initialRoute' });
  const options = {
    routeNames: ['Train', 'Missions', 'Groups', 'Test', 'Profile'],
    routeParamList: { Train: { entry: 'plan' } }, routeGetIdList: {},
  };
  const testTab = router.getStateForAction(router.getInitialState(options), CommonActions.navigate('Test'), options);
  const home = router.getStateForAction(testTab, CommonActions.goBack(), options);
  assert.equal(home.index, 0);
  const state = await restore({ index: 0, routes: [{ name: 'Tabs', params: { screen: 'Test' }, state: home }] });
  const tabs = state.routes[0];
  assert.equal(tabs.params?.screen, undefined);
  assert.deepEqual(tabs.state, JSON.parse(JSON.stringify(home)));
  assert.deepEqual(tabs.state.routes[0].params, { entry: 'plan' });
});

test('restore removes nested navigation instructions but keeps unrelated params, stack routes and the selected tab', async () => {
  const params = { screen: 'Train', params: { entry: 'old' }, initial: false, merge: true, pop: true, path: '/old', source: 'link' };
  const child = { index: 1, routes: [{ name: 'Train' }, { name: 'Test', params: { screen: 'detail', params: { id: 3 } } }] };
  const detail = { name: 'WorkoutDetail', params, state: { index: 0, routes: [{ name: 'Details' }] } };
  for (const command of [params, { state: { routes: [{ name: 'Train' }] }, source: 'link' }]) {
    const state = await restore({ index: 2, routes: [
      { name: 'Tabs', params: command, state: child }, detail, { name: 'Paywall' },
    ] });
    assert.equal(state.index, 1);
    assert.deepEqual(state.routes, [{ name: 'Tabs', params: { source: 'link' }, state: child }, detail]);
  }
});

test('instructions remain usable without a saved child selection and transient nested screens still drop', async () => {
  const params = { screen: 'Test', params: { entry: 'new' } };
  for (const child of [undefined, { index: 0, routes: [] }, { index: 0, routes: [{ name: 'RunTracker' }] }]) {
    const state = await restore({ index: 0, routes: [{ name: 'Tabs', params, state: child }] });
    assert.deepEqual(state.routes[0].params, params);
    assert.equal(state.routes[0].state, undefined);
  }
});

test('legacy and expired snapshots still start cleanly', async () => {
  const state = { index: 0, routes: [{ name: 'Tabs', params: { screen: 'Test' } }] };
  for (const version of [undefined, 2]) assert.equal(await restore(state, { version }), undefined);
  assert.equal(await restore(state, { savedAt: Date.now() - 13 * 60 * 60 * 1000 }), undefined);
});
