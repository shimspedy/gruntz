const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file) {
  const filename = path.resolve(__dirname, '..', file);
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(compiled, { module, exports: module.exports }, { filename });
  return module.exports;
}
const { paywallRecord, paywallReason, defaultPlan, trialNotice, daysLeftLabel } = load('src/features/paywall.ts');
const plain = (value) => JSON.parse(JSON.stringify(value));

test('the record is empty until a session is logged, and never shows a figure that is not earned', () => {
  assert.deepEqual(plain(paywallRecord(null, 20)), []);
  assert.deepEqual(plain(paywallRecord({ workouts_completed: 0, streak_days: 5, current_level: 3 }, 20)), []);
  assert.deepEqual(plain(paywallRecord({ workouts_completed: NaN, streak_days: 5, current_level: 3 }, null)), []);
  assert.deepEqual(plain(paywallRecord({ workouts_completed: 1, streak_days: 1, current_level: 0 }, null)), [
    { value: '1', label: 'Session logged' },
    { value: '1', label: 'Level' },
  ]);
});

test('the record shows the streak once there is one, and the test countdown only when it is ahead', () => {
  const progress = { workouts_completed: 12, streak_days: 6, current_level: 4 };
  assert.deepEqual(plain(paywallRecord(progress, 34)), [
    { value: '12', label: 'Sessions logged' },
    { value: '6', label: 'Day streak' },
    { value: '34', label: 'Days to your test' },
  ]);
  assert.equal(paywallRecord(progress, 1)[2].label, 'Day to your test');
  assert.deepEqual(plain(paywallRecord(progress, 0)[2]), { value: 'Today', label: 'Your test' });
  for (const past of [-1, 400, 2.5, NaN]) assert.equal(paywallRecord(progress, past).length, 2);
});

test('the reason names only known features', () => {
  assert.equal(paywallReason('run'), 'GPS run and ruck tracking is part of Gruntz Pro');
  for (const unknown of [undefined, null, '', 'notice', 'constructor', 'toString']) assert.equal(paywallReason(unknown), null);
});

test('yearly leads when the store offers it', () => {
  assert.equal(defaultPlan(true, true), 'annual');
  assert.equal(defaultPlan(false, true), 'monthly');
  assert.equal(defaultPlan(true, false), 'annual');
});

test('the trial notice appears in the last three days and once after, never for subscribers', () => {
  assert.equal(trialNotice('subscriber', 0), null);
  assert.equal(trialNotice('subscriber', 2), null);
  for (const days of [15, 4, 0]) assert.equal(trialNotice('trial', days), null);
  assert.equal(trialNotice('trial', 3).title, '3 days of included access left');
  assert.equal(trialNotice('trial', 1).title, 'Last day of included access');
  assert.notEqual(trialNotice('trial', 3).key, trialNotice('trial', 2).key);
  assert.equal(trialNotice('locked', 0).key, 'trial:ended');
  assert.equal(trialNotice('locked', 0, true), null);
  assert.equal(daysLeftLabel(1), '1 day left');
  assert.equal(daysLeftLabel(2), '2 days left');
});
