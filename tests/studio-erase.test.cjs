const test = require('node:test');
const assert = require('node:assert/strict');
const { createLoader } = require('./workout-test-utils.cjs');

function device() {
  const data = new Map();
  const disk = {
    getItem: async key => data.get(key) ?? null,
    setItem: async (key, value) => data.set(key, value),
    removeItem: async key => data.delete(key),
  };
  const launch = () => createLoader({ '@react-native-async-storage/async-storage': disk })('src/studio/erase.ts');
  return { launch, data, disk };
}

test('new installations, unrelated resets and ordinary launches cannot initiate an erase', async () => {
  const { launch, data } = device();
  data.set('@gruntz_backup_owner', 'old-owner');
  const service = launch();
  assert.equal(service.studioEraseState().status, 'loading');
  await service.startStudioErase();
  assert.equal(service.studioEraseState().status, 'ready');
  assert.deepEqual(service.studioEraseState().owners, []);
  assert.equal(data.size, 1);
});

test('a failed or interrupted erase is retried before training can open again', async () => {
  const { launch, data } = device();
  const service = launch();
  await service.queueStudioErase(['local-original']);
  const afterCrash = launch();
  await afterCrash.startStudioErase();
  const request = afterCrash.studioEraseState();
  assert.equal(request.status, 'erasing');
  assert.deepEqual(request.owners, ['local-original']);
  await afterCrash.finishStudioErase(request, false);
  assert.equal(afterCrash.studioEraseState().status, 'failed');
  assert.ok(data.has(service.STUDIO_ERASE_KEY));
  await afterCrash.startStudioErase();
  await afterCrash.finishStudioErase(request, true); // reply from disposed WebView
  assert.equal(afterCrash.studioEraseState().status, 'erasing');
  await afterCrash.finishStudioErase(afterCrash.studioEraseState(), true);
  assert.equal(afterCrash.studioEraseState().status, 'ready');
  assert.ok(!data.has(service.STUDIO_ERASE_KEY));
});

test('concurrent confirmed deletions survive old replies and pending records preserve untouched accounts', async () => {
  const { launch, data } = device();
  const service = launch();
  await service.queueStudioErase(['a']);
  const previous = service.studioEraseState();
  await Promise.all([service.queueStudioErase(['b']), service.queueStudioErase(['b', 'c'])]);
  await service.finishStudioErase(previous, true);
  assert.deepEqual(service.studioEraseState().owners, ['a', 'b', 'c']);
  data.set(service.STUDIO_ERASE_KEY, JSON.stringify(['a', 'b', 'c', 'd']));
  await service.finishStudioErase(service.studioEraseState(), true);
  assert.deepEqual(service.studioEraseState().owners, ['d']);
  assert.equal(service.studioEraseState().status, 'erasing');
});

test('unreadable disk blocks only Studio and a later retry reads the original owner', async () => {
  const { launch, disk, data } = device();
  const service = launch();
  data.set(service.STUDIO_ERASE_KEY, JSON.stringify(['signed-out-owner']));
  const get = disk.getItem;
  disk.getItem = async () => { throw Error('busy'); };
  await service.startStudioErase();
  assert.equal(service.studioEraseState().status, 'failed');
  disk.getItem = get;
  await service.startStudioErase();
  assert.deepEqual(service.studioEraseState().owners, ['signed-out-owner']);
});
