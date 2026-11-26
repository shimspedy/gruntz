const test = require('node:test');
const assert = require('node:assert/strict');
const { createLoader } = require('./workout-test-utils.cjs');

const privacy = createLoader()('src/features/routePrivacy.ts');
// A straight line north, one point about every 11 m.
const line = (n) => Array.from({ length: n }, (_, i) => ({ latitude: 38 + i * 0.0001, longitude: -77, altitude: null, timestamp: i * 1000, speed: null }));

test('trimming hides the first and last 200 m', () => {
  const route = line(200); // about 2.2 km
  const trimmed = privacy.trimRouteEnds(route);
  assert.ok(trimmed.length > 0 && trimmed.length < route.length);
  assert.ok(privacy.metersBetween(route[0], trimmed[0]) >= 200);
  assert.ok(privacy.metersBetween(route.at(-1), trimmed.at(-1)) >= 200);
});

test('a short loop near home keeps no route', () => {
  assert.deepEqual(privacy.trimRouteEnds(line(20)), []);
  assert.equal(privacy.applyRoutePrivacy(line(20), { deployedMode: false, trimRouteEnds: true }), undefined);
});

test('deployed mode keeps no route; trimming off keeps it whole', () => {
  const route = line(200);
  assert.equal(privacy.applyRoutePrivacy(route, { deployedMode: true, trimRouteEnds: false }), undefined);
  assert.equal(privacy.applyRoutePrivacy(route, { deployedMode: false, trimRouteEnds: false }), route);
});
