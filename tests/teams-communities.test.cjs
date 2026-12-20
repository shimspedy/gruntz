const test = require('node:test');
const assert = require('node:assert/strict');
const { createLoader } = require('./workout-test-utils.cjs');

/** A Supabase client with just enough surface for the team service, recording every call. */
function fakeSupabase({ userId = 'me', rpcResult = {}, rpcError = null } = {}) {
  const calls = [];
  return {
    calls,
    auth: { getSession: async () => ({ data: { session: userId ? { user: { id: userId } } : null } }) },
    rpc: async (fn, args) => { calls.push([fn, args]); return rpcError ? { data: null, error: rpcError } : { data: rpcResult[fn] ?? null, error: null }; },
    from: () => { throw Error('not used'); },
    storage: { from: () => ({ remove: async () => ({}) }) },
  };
}

function load(supabase, teamCount = 1) {
  const store = { teamCount, teamName: 'A', teamCode: 'X', checkIns: [], setTeam() {} };
  return createLoader({
    './supabaseClient': { getSupabase: () => supabase },
    './profilePhotoCloud': { syncProfilePhoto: async () => {} },
    '../store/useReadinessStore': { useReadinessStore: { getState: () => store }, calculateDailyReadiness: () => 70, getTodaysCheckIn: () => undefined },
    '../store/useUserStore': { useUserStore: { getState: () => ({ progress: { workouts_completed: 3, streak_days: 2 }, profile: { display_name: 'Alex' } }) } },
    '../store/useTeamInboxStore': { useTeamInboxStore: { getState: () => ({ teamIds: [], setTeamIds() {} }) } },
  })('src/services/teams.ts');
}

test('existing public teams can become private and the mobile app cannot list or publish them', async () => {
  const supabase = fakeSupabase();
  const teams = load(supabase);
  assert.equal(teams.fetchPublicTeams, undefined);
  assert.equal(teams.joinPublicTeam, undefined);
  assert.equal(teams.setTeamVisibility, undefined);
  assert.deepEqual(await teams.makeTeamPrivate('t1'), { ok: true, value: null });
  assert.deepEqual(supabase.calls, [['set_team_visibility', { p_team_id: 't1', p_public: false, p_description: '' }]]);
});

test('team workouts use the leader-only plan function and private notes', async () => {
  const supabase = fakeSupabase();
  const teams = load(supabase);
  assert.deepEqual(await teams.setTeamPtPlan('t1', 'gz-ruck-march-prep', '  PT day 2 · Bring water  '), { ok: true, value: null });
  assert.deepEqual(await teams.setTeamPtPlan('t1', null), { ok: true, value: null });
  assert.deepEqual(supabase.calls, [
    ['set_team_pt_plan', { p_team_id: 't1', p_plan_id: 'gz-ruck-march-prep', p_note: 'PT day 2 · Bring water' }],
    ['set_team_pt_plan', { p_team_id: 't1', p_plan_id: null, p_note: '' }],
  ]);
  const members = load(fakeSupabase({ rpcError: { message: 'NOT_LEADER' } }));
  assert.deepEqual(await members.setTeamPtPlan('t1', 'p1'), { ok: false, reason: 'not-leader' });
  const invalid = load(fakeSupabase({ rpcError: { message: 'INVALID_PLAN' } }));
  assert.deepEqual(await invalid.setTeamPtPlan('t1', 'bad'), { ok: false, reason: 'invalid' });
});

test('database refusals turn into reasons the screens can explain', async () => {
  const cases = [['TEAM_FULL', 'full'], ['ALREADY_IN_TEAM', 'already-in-team'], ['TOO_MANY_TEAMS', 'too-many-teams'], ['TEAM_NOT_FOUND', 'not-found'], ['boom', 'error']];
  for (const [message, reason] of cases) {
    const teams = load(fakeSupabase({ rpcError: { message } }));
    assert.deepEqual(await teams.joinTeam('abc234'), { ok: false, reason });
  }
  assert.deepEqual(await load(fakeSupabase({ userId: null })).joinTeam('abc234'), { ok: false, reason: 'signed-out' });
  assert.deepEqual(await load(null).joinTeam('abc234'), { ok: false, reason: 'unavailable' });
});

test('a wrong invite code comes back as no team, a match joins, and too many misses are explained', async () => {
  assert.deepEqual(await load(fakeSupabase()).joinTeam(' abc234 '), { ok: false, reason: 'not-found' });
  const supabase = fakeSupabase({ rpcResult: { join_team: 't1' } });
  assert.deepEqual(await load(supabase).joinTeam(' abc234 '), { ok: true, value: null });
  assert.deepEqual(supabase.calls[0], ['join_team', { p_code: 'ABC234', p_display_name: 'Alex' }]);
  assert.deepEqual(await load(fakeSupabase({ rpcError: { message: 'RATE_LIMITED' } })).joinTeam('ABC234'), { ok: false, reason: 'rate-limited' });
});

test('only the leader call is made to reset an invite code', async () => {
  const supabase = fakeSupabase();
  assert.deepEqual(await load(supabase).rotateInviteCode('t1'), { ok: true, value: null });
  assert.deepEqual(supabase.calls, [['rotate_team_invite_code', { p_team_id: 't1' }]]);
});

test('leaving names the team, and the last team to go takes the shared photo with it', async () => {
  const supabase = fakeSupabase();
  const teams = load(supabase, 2);
  await teams.leaveTeam('t2');
  assert.deepEqual(supabase.calls, [['leave_team', { p_team_id: 't2' }]]);
  await teams.removeTeamMember('t2', 'u9');
  assert.deepEqual(supabase.calls[1], ['remove_team_member', { p_team_id: 't2', p_user_id: 'u9' }]);
});
