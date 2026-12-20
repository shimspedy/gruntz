import assert from 'node:assert/strict';
import { handle, type Services } from './service.ts';
import { type Row } from './cloud.ts';
import { type Fields } from './http.ts';

const uid = '11111111-aaaa-4aff-aa33-222222222222';
const device = '22222222-aaaa-4aff-aa33-222222222222';
const alias = '33333333-aaaa-4aff-aa33-222222222222';
const ask = {
  kind: 'ask',
  payload: {
    task: 'ask',
    coach_contract: 1,
    meta: { profile: 'local' },
    question: 'How do I log a workout?',
  },
  repair: null,
  consent: true,
};
const meal = {
  feature: 'nutrition',
  input: { kind: 'describe', consent: true, locale: 'en', text: 'Test meal' },
};

function harness(replace: Partial<Services> = {}) {
  const sent: Fields[] = [];
  const calls: string[] = [];
  const entries = new Map<string, Row>();
  let linked = '';
  const deps: Services = {
    apiKey: 'test-only',
    revenueCatKey: 'test-rc',
    entitlement: 'pro',
    member: async (token) => token === 'valid' ? { id: uid, createdAt: '2026-01-01T00:00:00Z' } : null,
    reserve: async (member, feature) => {
      assert.equal(uid, member);
      calls.push(feature);
      return true;
    },
    trial: async () => true,
    billingId: async (user, key, create) => {
      assert.equal(user, uid);
      assert.match(key, /^[a-f0-9]{64}$/);
      if (create) linked = key;
      return linked === key ? alias : null;
    },
    cloud: {
      async read(id) {
        return entries.get(id) || null;
      },
      async revision(id) {
        return entries.get(id) || null;
      },
      async erase(id) {
        entries.delete(id);
      },
      async swap(id, expected, next) {
        if ((entries.get(id) || null) !== expected) return false;
        entries.set(id, next);
        return true;
      },
    },
    transport: async (url, opts) => {
      const headers = new Headers(opts?.headers);
      assert.equal(opts?.redirect, 'error');
      if (String(url).includes('revenuecat.com')) {
        assert.equal(url, 'https://api.revenuecat.com/v1/subscribers/gzs_' + alias);
        assert.equal(headers.get('authorization'), 'Bearer test-rc');
        assert.equal(headers.has('x-platform'), false);
        return Response.json({
          subscriber: {
            entitlements: {
              pro: {
                product_identifier: 'monthly',
                expires_date: new Date(Date.now() + 50000).toISOString(),
              },
            },
            subscriptions: { monthly: { store: 'play_store', is_sandbox: false } },
          },
        });
      }
      assert.equal(url, 'https://api.openai.com/v1/chat/completions');
      assert.equal(headers.get('authorization'), 'Bearer test-only');
      sent.push(JSON.parse(String(opts?.body)));
      const answer = calls.at(-1) === 'nutrition'
        ? { isFood: false, foods: [] }
        : { coach_contract: 1, answer: 'Use the log.' };
      return Response.json({
        choices: [{ message: { content: JSON.stringify(answer) }, finish_reason: 'stop' }],
      });
    },
    ...replace,
  };
  const send = (body: unknown, token = 'valid', headers = {}) =>
    handle(
      new Request('https://example.invalid/', {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token, ...headers },
      }),
      deps,
    );
  const cloud = (method: string, path = '/api/data', body?: unknown) =>
    send({ action: 'cloud', payload: { method, path, body } });
  return { send, cloud, entries, deps, sent, calls };
}

Deno.test('authenticate, constrain origin, enforce Pro and explicit AI consent before provider access', async () => {
  const h = harness();
  const body = { action: 'coach', payload: ask };
  assert.equal((await h.send(body, 'wrong')).status, 401);
  assert.equal((await h.send(body, 'valid', { origin: 'https://example.invalid' })).status, 403);
  assert.equal((await h.send(body, 'valid', { 'content-length': '999999999' })).status, 413);
  assert.equal((await h.send({ ...body, uid, pro: true })).status, 400);
  assert.equal((await h.send({ ...body, payload: { ...ask, consent: false } })).status, 403);
  assert.equal(
    (await h.send({ ...body, payload: { ...meal, input: { ...meal.input, consent: false } } })).status,
    403,
  );
  for (
    const invalid of [
      { ...ask, model: 'custom' },
      { ...ask, system: 'custom' },
      { ...ask, repair: { errors: 'bad' } },
      { ...meal, input: { ...meal.input, text: 'a'.repeat(1001) } },
      { ...meal, input: { ...meal.input, endpoint: 'elsewhere' } },
    ]
  ) {
    assert.equal((await h.send({ ...body, payload: invalid })).status, 400);
  }
  assert.equal(h.sent.length, 0);
  for (
    const [overrides, status] of [
      [{ trial: async () => false }, 402],
      [{ apiKey: '' }, 503],
      [{ reserve: async () => false }, 429],
      [{ reserve: async (_id, feature) => feature === 'request' }, 429],
      [{
        reserve: async () => {
          throw Error('private');
        },
      }, 503],
    ] as [Partial<Services>, number][]
  ) {
    const test = harness(overrides);
    for (const payload of [ask, meal]) assert.equal((await test.send({ ...body, payload })).status, status);
    assert.equal(test.sent.length, 0);
  }
});

Deno.test('all task kinds, a repair and a meal use fixed models, scoped quotas and no provider storage', async () => {
  const h = harness();
  for (const kind of ['ask', 'review', 'adapt', 'debrief', 'create']) {
    const response = await h.send({
      action: 'coach',
      payload: { ...ask, kind, payload: { ...ask.payload, task: kind } },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(JSON.parse((await response.json()).text).coach_contract, 1);
  }
  const fixed = await h.send({
    action: 'coach',
    payload: { ...ask, repair: { previous: 'bad answer', errors: ['example'] } },
  });
  assert.equal(fixed.status, 200);
  assert.ok(JSON.stringify(h.sent.at(-1)).includes('bad answer'));
  const result = await h.send({ action: 'coach', payload: meal });
  assert.deepEqual(await result.json(), { result: { isFood: false, foods: [] } });
  assert.equal(h.calls.filter((c) => c === 'nutrition').length, 1);
  assert.equal(h.calls.filter((c) => c === 'coach').length, 6);
  assert.ok(h.sent.every((b) => b.model === 'gpt-5.4-mini' && b.store === false));
  assert.ok(!JSON.stringify(h.sent).includes('test-only'));
  assert.ok(!JSON.stringify(h.sent).includes(uid));
});

Deno.test('billing checks only aliases created for the authenticated account and given native secret', async () => {
  const h = harness({ trial: async () => false });
  const paid = { action: 'coach', payload: ask, device };
  assert.equal((await h.send(paid)).status, 402);
  assert.equal((await h.send({ ...paid, alias })).status, 400);
  assert.deepEqual(await (await h.send({ action: 'link', device })).json(), { alias: 'gzs_' + alias });
  assert.equal((await h.send({ ...paid, device: uid })).status, 402);
  assert.equal((await h.send(paid)).status, 200);
  const future = new Date(Date.now() + 5000).toISOString();
  for (const patch of [{ is_sandbox: true }, { refunded_at: future }, { store: 'unknown' }]) {
    h.deps.transport = async () =>
      Response.json({
        subscriber: {
          entitlements: { pro: { product_identifier: 'monthly', expires_date: future } },
          subscriptions: { monthly: { store: 'app_store', is_sandbox: false, ...patch } },
        },
      });
    assert.equal((await h.send(paid)).status, 402);
  }
  h.deps.transport = async () => new Response('private', { status: 401 });
  assert.equal((await h.send(paid)).status, 503);
  assert.equal(h.sent.length, 1);
});

Deno.test('a trial start in the future cannot extend the account limit; no provider errors leak', async () => {
  let seen = '';
  const h = harness({
    trial: async (_id, stamp) => {
      seen = stamp;
      return true;
    },
    transport: async () => new Response('test-only', { status: 401 }),
  });
  const response = await h.send({ action: 'coach', trialStartedAt: '2099-09-09', payload: ask });
  assert.equal(seen, '2026-01-01T00:00:00.000Z');
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { code: 'unavailable' });
  h.deps.transport = async () =>
    Response.json({ choices: [{ message: { content: 'partial' }, finish_reason: 'length' }] });
  assert.equal((await h.send({ action: 'coach', payload: ask, trialStartedAt: '2025-05-01' })).status, 502);
  assert.equal(String(seen), '2025-05-01T00:00:00.000Z');
});

const put = {
  stamped: true,
  baseRev: 0,
  baseWid: null,
  state: { workouts: [{ id: 'one', d: '2026-01-01', secret: 'excluded' }], routines: [], token: 'secret' },
};
Deno.test('cloud allowlist, partial reads, conflict snapshots, recovery after expiry and erase', async () => {
  const h = harness();
  assert.equal((await h.cloud('GET', '/unrelated')).status, 400);
  assert.deepEqual(await (await h.cloud('GET')).json(), { state: null, rev: 0 });
  const response = await h.cloud('PUT', '/api/data', put);
  assert.equal(response.status, 200);
  const { wid, rev } = await response.json();
  assert.equal(rev, 1);
  assert.deepEqual(await (await h.cloud('GET', '/api/data/rev')).json(), { rev, wid });
  const { state } = await (await h.cloud('GET')).json();
  assert.equal(state._wid, wid);
  assert.ok(!JSON.stringify(state).includes('secret'));
  assert.ok(!JSON.stringify(state).includes('excluded'));
  const stale = await h.cloud('PUT', '/api/data', put);
  assert.equal(stale.status, 409);
  assert.deepEqual(await stale.json(), { code: 'conflict', error: 'conflict', rev, wid, state });
  h.deps.trial = async () => false;
  assert.equal((await h.cloud('GET')).status, 402);
  assert.deepEqual(await (await h.cloud('GET', '/api/billing/export')).json(), { data: state, rev });
  assert.equal((await h.cloud('DELETE')).status, 200);
  assert.equal(h.entries.size, 0);
  assert.equal((await h.cloud('PUT', '/api/data', put)).status, 402);
});

Deno.test('only one writer wins a race, and prior writes cannot overwrite a recreated snapshot', async () => {
  const h = harness();
  const writes = await Promise.all([h.cloud('PUT', '/api/data', put), h.cloud('PUT', '/api/data', put)]);
  assert.deepEqual(writes.map((r) => r.status).sort(), [200, 409]);
  const { wid } = h.entries.get(uid)!;
  await h.cloud('DELETE');
  await h.cloud('PUT', '/api/data', put);
  const prior = { ...put, baseRev: 1, baseWid: wid };
  assert.equal((await h.cloud('PUT', '/api/data', prior)).status, 409);
  assert.equal(
    (await h.cloud('PUT', '/api/data', { ...prior, baseWid: h.entries.get(uid)!.wid })).status,
    200,
  );
});

Deno.test('photo estimates require explicit consent and bounded inline JPEG data', async () => {
  const submitted: Fields[] = [];
  const reply = { isFood: false, foods: [], uncertainties: [] };
  const h = harness({
    transport: async (_url, options) => {
      submitted.push(JSON.parse(String(options?.body)));
      return Response.json({ choices: [{ message: { content: JSON.stringify(reply) } }] });
    },
  });
  const send = (image: string, consent: boolean) =>
    h.send({ action: 'coach', payload: { feature: 'nutrition', input: { kind: 'photo', image, consent } } });
  const jpeg = btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xd9));
  assert.equal((await send(jpeg, false)).status, 403);
  assert.equal((await send('https://example.invalid/meal.jpg', true)).status, 400);
  assert.equal((await send('/9j/aaaa', true)).status, 400);
  assert.equal(submitted.length, 0);
  assert.deepEqual(await (await send(jpeg, true)).json(), { result: reply });
  assert.equal(submitted.length, 1);
  assert.ok(JSON.stringify(submitted[0]).includes('data:image/jpeg;base64,' + jpeg));
});

Deno.test('an expired or missing entitlement and a mismatched installation always fail closed', async () => {
  const h = harness({ trial: async () => false });
  await h.send({ action: 'link', device });
  const payload = { action: 'cloud', device, payload: { method: 'GET', path: '/api/data' } };
  for (
    const entitlements of [{}, {
      pro: { product_identifier: 'monthly', expires_date: '2021-01-01T00:00:00Z' },
    }]
  ) {
    h.deps.transport = async () =>
      Response.json({
        subscriber: { entitlements, subscriptions: { monthly: { store: 'app_store', is_sandbox: false } } },
      });
    assert.equal((await h.send(payload)).status, 402);
  }
  h.deps.revenueCatKey = '';
  assert.equal((await h.send(payload)).status, 503);
  assert.equal((await h.cloud('GET', '/api/billing/export')).status, 200);
});

Deno.test('Gruntz store receipts unlock sync while active or in grace and are rechecked after expiry', async () => {
  const h = harness({ trial: async () => false });
  await h.send({ action: 'link', device });
  const request = { action: 'cloud', device, payload: { method: 'GET', path: '/api/data' } };
  const past = new Date(Date.now() - 60000).toISOString();
  const future = new Date(Date.now() + 60000).toISOString();
  for (
    const [store, product] of [
      ['app_store', 'monthly'],
      ['app_store', 'com.gruntz.fitness.pro.annual'],
      ['play_store', 'gruntz_pro'],
      ['play_store', 'gruntz_pro:monthly'],
      ['play_store', 'gruntz_pro:annual'],
    ]
  ) {
    const pro = { product_identifier: product, expires_date: future };
    const receipt = { store, is_sandbox: false, grace_period_expires_date: past };
    h.deps.transport = async () =>
      Response.json({ subscriber: { entitlements: { pro }, subscriptions: { [product]: receipt } } });
    assert.equal((await h.send(request)).status, 200);
    pro.expires_date = past;
    receipt.grace_period_expires_date = future;
    assert.equal((await h.send(request)).status, 200);
    receipt.grace_period_expires_date = past;
    assert.equal((await h.send(request)).status, 402);
    pro.expires_date = future;
    receipt.is_sandbox = true;
    assert.equal((await h.send(request)).status, 402);
  }
});

Deno.test('included-day accounts draw on their own share of AI calls; subscribers never do', async () => {
  const coachCall = { action: 'coach', payload: ask, device };
  const seen: (boolean | undefined)[] = [];
  const track = (allow: (included?: boolean) => boolean): Partial<Services> => ({
    reserve: async (_id, feature, included) => {
      if (feature === 'request' || feature === 'link') return true;
      seen.push(included);
      return allow(included);
    },
  });

  // In its included days, with room in the share.
  const early = harness(track(() => true));
  assert.equal((await early.send(coachCall)).status, 200);
  assert.deepEqual(seen.splice(0), [true]);

  // The included share is used up: refused, and no provider call is made.
  const full = harness(track((included) => !included));
  assert.equal((await full.send(coachCall)).status, 429);
  assert.deepEqual(seen.splice(0), [true]);
  assert.equal(full.sent.length, 0);

  // Same moment, but this account subscribed during its included days: counted as a subscriber.
  const payer = harness(track((included) => !included));
  await payer.send({ action: 'link', device });
  assert.equal((await payer.send(coachCall)).status, 200);
  assert.deepEqual(seen.splice(0), [true, false]);

  // Past the included days and subscribed: only the subscriber share is ever asked.
  const member = harness({ ...track(() => false), trial: async () => false });
  await member.send({ action: 'link', device });
  assert.equal((await member.send(coachCall)).status, 429);
  assert.deepEqual(seen.splice(0), [false]);
});
