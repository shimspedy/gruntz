const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createLoader} = require('./workout-test-utils.cjs');
const native = { Platform: {OS: 'android'} };
const program = { hasHydrated: true, selectedProgram: null, currentWeek: 1 };
const load = createLoader({'react-native':native,'expo-sharing':{},'../services/notifications':{},'expo-file-system/legacy':{},
  '@react-native-async-storage/async-storage': {getItem: () => null},
  '../store/useProgramStore': {useProgramStore: {getState: () => program}},
  '../services/supabaseClient':{getSupabase: () => null},
  '../services/studioServices':{studioRequest: () => {throw Error('Unexpected network call');}},
  '../store/useUserStore':{useUserStore:{getState:()=>state}},
});
const {studioMission} = load('src/studio/mission.ts');
const {handleStudioMessage, isStudioDocument, studioIndex} = load('src/studio/bridge.ts');
const {libraryExerciseId,getExerciseById} = load('src/data/exercises.ts');
const date = new Date(2026,11,15,12,0,0,0);
const payload = {id:'workout-6', minutes:30, entries:[{id:'push-up',sets:2,reps:20,xp_earned:10000}]};
const calls = [];
const state = {hasHydrated:true,profile:{id:'demo'},progress:{claimed_missions:new Set()},completeMission(m) {
  calls.push(m);
  this.progress.claimed_missions.add(m.mission_date + ':' + m.workout_day_id);
}};

test('a new training log earns native library XP, never arbitrary points from a message',()=>{
  const m = studioMission(payload,date);
  assert.equal(m.mission_date,'2026-12-15');
  assert.equal(m.workout_day_id,'studio-workout-6');
  assert.equal(m.total_xp,getExerciseById(libraryExerciseId('push-up')).xp_value);
  assert.equal(m.exercises[0].completed_sets,2);
  assert.equal(m.exercises[0].completed_reps,20);
  assert.equal(m.duration_minutes,30);
  assert.equal(m.pr_bonus,0);
});
test('empty or malformed workouts cannot earn XP',()=>{
  for (const invalid of [null,{}, {...payload,id:'../bad'}, {...payload,entries:[]},
    {...payload,entries:[{id:'push-up',sets:0}]}, {...payload,entries:[{id:'?bad',sets:1}]}])
    assert.equal(studioMission(invalid),null);
});
test('only the packaged main training document can send commands',()=>{
  assert.equal(isStudioDocument(studioIndex+'#/workout'),true);
  assert.equal(isStudioDocument(studioIndex+'?redirect=1'),false);
  assert.equal(isStudioDocument('https://example.org/index.html'),false);
  assert.equal(isStudioDocument('https://appassets.androidplatform.net/nutrition-app/index.html'),false);
});
test('duplicate completion and account switches cannot credit an unrelated or existing claim', async()=>{
  const msg = JSON.stringify({type:'gruntz', action:'finished',id:'req-3',payload});
  await handleStudioMessage(msg,'other',{});
  assert.equal(calls.length,0);
  await Promise.all([handleStudioMessage(msg,'local-demo',{}),handleStudioMessage(msg,'local-demo',{})]);
  assert.equal(calls.length,1);
  assert.equal(await handleStudioMessage('not-json','local-demo',{}),undefined);
});

test('training tools use the native destination allowlist and require an active screen', async () => {
  const opened = [];
  const navigation = {isFocused: () => true, navigate: (...args) => opened.push(args)};
  const call = tool => handleStudioMessage(JSON.stringify({
    type:'gruntz', id:'req-tool', action:'tool', payload:{tool},
  }), 'local-demo', navigation);
  const profile = state.profile;
  try {
    state.profile = {...profile, goals:['Military Prep']};
    for (const [tool, route] of Object.entries({
      missions:['ProgramSelect'], profile:['Tabs',{screen:'Profile'}],
      groups:['LeaderTools'], test:['Tabs',{screen:'Test'}], track:['RunTracker'],
      programs:['ProgramSelect'], cards:['CardLibrary'], stats:['Stats'],
      activities:['ActivityHistory'], debrief:['WeeklyDebrief'], ranks:['Ranks'],
      settings:['Settings'], service:['ServiceProfile'], health:['HealthSync'],
    })) {
      assert.equal((await call(tool)).ok, true);
      assert.deepEqual(opened.shift(), route);
    }
    for (const tool of [null,'plan','Missions','Paywall','Backup','__proto__',{name:'Settings'}])
      assert.equal((await call(tool)).ok, false);
    state.profile = Object.freeze({...profile, service_status:'civilian'});
    for (const [tool, route] of [['test',['Tabs',{screen:'Test'}]], ['track',['RunTracker']]]) {
      assert.equal((await call(tool)).ok, true);
      assert.deepEqual(opened.shift(), route);
    }
    assert.deepEqual(state.profile, {...profile, service_status:'civilian'});
    navigation.isFocused = () => false;
    assert.equal((await call('health')).ok, false);
    assert.deepEqual(opened, []);
  } finally { state.profile = profile; }
});

test('challenge and readiness use the existing native sheets and cannot overlap or open offscreen', async () => {
  const {useUiStore} = load('src/store/useUiStore.ts');
  const ui = useUiStore.getState;
  const call = async (tool, focused = true) => (await handleStudioMessage(JSON.stringify({
    type:'gruntz', id:'req-sheet', action:'tool', payload:{tool},
  }), 'local-demo', {isFocused: () => focused})).ok;
  for (const tool of ['challenge','readiness']) {
    assert.equal(await call(tool, false), false);
    assert.equal(ui().challengeOpen || ui().readinessOpen, false);
    assert.equal(await call(tool), true);
    assert.equal(await call(tool), true);
    assert.equal(await call(tool === 'challenge' ? 'readiness' : 'challenge'), false);
    assert.equal(ui().challengeOpen, tool === 'challenge');
    assert.equal(ui().readinessOpen, tool === 'readiness');
    ui().setChallenge(false);
    ui().setReadiness(false);
  }
});

test('mission links ignore injected plan IDs, workout IDs, and dates', async t => {
  const now = new Date(2026, 11, 15, 10);
  t.mock.method(Date, 'now', () => now.getTime());
  const opened = [];
  const navigation = {isFocused: () => true, navigate: (...args) => opened.push(args)};
  program.selectedProgram = 'raider';
  t.after(() => { program.selectedProgram = null; });
  const {getPlanWeek} = load('src/features/plan.ts');
  const day = getPlanWeek('raider', 1, state.profile, new Set(), now).find(d => d.isToday);
  const msg = JSON.stringify({type:'gruntz', id:'req-preview', action:'tool',
    payload:{tool:'missions',workoutId:'other',planId:'other',dateKey:'2035-05-05',start:true}});
  assert.equal((await handleStudioMessage(msg, 'local-demo', navigation)).ok, true);
  assert.deepEqual(opened, [['WorkoutDetail',{workoutId:day.workout.id,dateKey:day.dateKey}]]);
});
