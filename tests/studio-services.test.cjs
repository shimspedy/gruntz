const test = require('node:test');
const assert = require('node:assert/strict');
const { createLoader } = require('./workout-test-utils.cjs');

const alias = 'gzs_11111111-aaaa-4aff-aa33-222222222222';
const device = '22222222-aaaa-4aff-aa33-222222222222';
const read = {method:'GET',path:'/api/data'};
function setup(t) {
  const state = {
    uid:'A', id:'$RCAnonymousID:test', store:new Map(), paid:true, confirm:true,
    prompts:0, logins:[], calls:[], onResponse:null, onConfirm:null,
  };
  const session = () => ({user:{id:state.uid,email:'tester@example.invalid'},access_token:'test-'+state.uid});
  const info = () => ({entitlements:{active:state.paid?{pro:{}}:{}}});
  const sdk = {
    getAppUserID: async ()=>state.id,
    isAnonymous: async ()=>state.id.startsWith('$RCAnonymousID:'),
    getCustomerInfo: async ()=>info(),
    logIn: async id=>{state.logins.push(id);state.id=id;return {customerInfo:info()};},
  };
  const old = globalThis.fetch;
  t.after(()=>{globalThis.fetch=old;});
  globalThis.fetch = async (url,options) => {
    assert.equal(url,'https://example.invalid/functions/v1/gruntz-studio');
    assert.equal(options.headers.Authorization,'Bearer test-'+state.uid);
    const body = JSON.parse(options.body);
    state.calls.push(body);
    if (state.onResponse) return state.onResponse(body);
    if (body.action==='link') return Response.json({alias});
    return body.device===device
      ? Response.json({ok:true})
      : Response.json({code:'entitlement_required'},{status:402});
  };
  const {studioRequest,forgetStudioBilling} = createLoader({
    'react-native':{AppState:{currentState:'active'},Alert:{alert(_title,_info,actions){
      state.prompts++;
      state.onConfirm?.();
      actions[state.confirm?1:0].onPress();
    }}},
    'expo-crypto':{randomUUID:()=>device},
    'expo-secure-store':{
      getItemAsync:async k=>state.store.get(k)||null,
      setItemAsync:async (k,v)=>state.store.set(k,v),
      deleteItemAsync:async k=>state.store.delete(k),
    },
    '../config/backup':{SUPABASE_ANON_KEY:'public',SUPABASE_URL:'https://example.invalid'},
    '../config/monetization':{REVENUECAT_ENTITLEMENT_ID:'pro'},
    '../store/useSubscriptionStore':{useSubscriptionStore:{getState:()=>({trialStartedAt:null,entitlementActive:state.paid})}},
    './subscription':{configureRevenueCat:async()=>true},
    './supabaseClient':{getSupabase:()=>({auth:{getSession:async()=>({data:{session:state.uid?session():null}})}})},
    'react-native-purchases':sdk,
  })('src/services/studioServices.ts');
  return {state,studioRequest,forgetStudioBilling};
}

test('Studio rejects stale, missing and switched native accounts before exposing data',async t=>{
  const {state,studioRequest} = setup(t);
  await assert.rejects(studioRequest('link',{},'A'),{status:400});
  await assert.rejects(studioRequest('cloud',read,'B'),{status:401});
  state.uid=null;
  await assert.rejects(studioRequest('cloud',read,'A'),{status:401});
  assert.equal(state.calls.length,0);
  state.uid='A';
  state.onResponse=()=>{state.uid='B';return Response.json({private:'unavailable'});};
  await assert.rejects(studioRequest('cloud',read,'A'),{status:401});
  assert.equal(state.prompts,0);
});

test('paid Studio linking needs consent, is scoped to one user and never switches a connected account',async t=>{
  const {state,studioRequest} = setup(t);
  assert.deepEqual(await studioRequest('cloud',read,'A'),{ok:true});
  assert.deepEqual(state.logins,[alias]);
  assert.equal(state.prompts,1);
  assert.deepEqual(state.calls.map(x=>x.action),['cloud','link','cloud']);
  assert.equal(state.calls[2].device,device);
  assert.ok(!JSON.stringify(state.calls).includes('AnonymousID'));
  assert.deepEqual(await studioRequest('cloud',read,'A'),{ok:true});
  assert.equal(state.prompts,1);
  state.uid='B';
  await assert.rejects(studioRequest('cloud',read,'B'),{code:'billing_account_mismatch'});
  assert.equal(state.calls.at(-1).device,undefined);
  assert.equal(state.logins.length,1);
});

test('decline or account switch during confirmation leaves device and subscription alone',async t=>{
  const {state,studioRequest} = setup(t);
  state.confirm=false;
  await assert.rejects(studioRequest('cloud',read,'A'),{code:'declined'});
  await assert.rejects(studioRequest('cloud',read,'A'),{status:402});
  assert.equal(state.prompts,1);
  state.uid='B';
  state.confirm=true;
  state.onConfirm=()=>{state.uid='A';};
  await assert.rejects(studioRequest('cloud',read,'B'),{status:401});
  assert.equal(state.store.size,0);
  assert.equal(state.logins.length,0);
});

test('Studio passes 409 revision and state through and never retries a failed write or AI job',async t=>{
  const {state,studioRequest} = setup(t);
  const result={code:'conflict',rev:3,wid:'x',state:{workouts:[]}};
  state.onResponse=()=>Response.json(result,{status:409});
  await assert.rejects(studioRequest('cloud',{...read,method:'PUT',body:{}},'A'),{status:409,result});
  state.onResponse=()=>Response.json({code:'unavailable'},{status:503});
  await assert.rejects(studioRequest('coach',{kind:'ask'},'A'),{status:503});
  assert.equal(state.calls.length,2);
  assert.equal(state.prompts,0);
});

test('server trial and post-expiry export and erase do not modify native purchases',async t=>{
  const {state,studioRequest} = setup(t);
  state.paid=false;
  state.onResponse=()=>Response.json({ok:true});
  await studioRequest('cloud',read,'A');
  await studioRequest('cloud',{method:'DELETE',path:'/api/data'},'A');
  await studioRequest('cloud',{method:'GET',path:'/api/billing/export'},'A');
  assert.equal(state.prompts,0);
  assert.equal(state.calls.length,3);
  assert.ok(state.calls.every(x=>!x.device));
});

test('forgetting a deleted account removes only that device binding, never the receipt', async t=>{
  const {state,studioRequest,forgetStudioBilling} = setup(t);
  await studioRequest('cloud',read,'A');
  await forgetStudioBilling('B');
  assert.equal(state.store.size,1);
  await forgetStudioBilling('A');
  assert.equal(state.store.size,0);
  assert.deepEqual(state.logins,[alias]);
  assert.equal(state.id,alias);
});
