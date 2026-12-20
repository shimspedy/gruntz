// Only these user-owned data tables travel with Gruntz's backup and authenticated account sync.
// Authentication, tokens, photo files and the bundled catalog never enter a workout account.
// Referenced foods/products are kept (even an online product missing from a later catalog).
import { localUser } from '../src/modules/account/local'
import { DEFAULT_SETTINGS, localizeSlots } from '../src/modules/account/service'
import { nutritionDisplay, savedDisplay } from './display'
import { remoteWorkouts, remotePlan, remoteGoal, remoteWeights } from '../src/modules/integration/opengym'
import { summaryV1 } from '../src/modules/integration/service'
import { getDb, nutritionPg } from './shims/db'
import type { Patch, Row, Snapshot } from './mixit-scope'
import type { PGlite, Transaction } from '@electric-sql/pglite'

type Engine = PGlite | Transaction
const linkedFoods = `select food_id from diary_entries union select food_id from favourite_foods union select food_id from user_servings union select food_id from recipe_ingredients union select (item->>'foodId')::uuid from saved_meals, jsonb_array_elements(items) item where item->>'foodId' ~ '^[a-fA-F0-9-]{36}$'`
const selectedFoods = `created_by is not null or id in (${linkedFoods})`
const selectedSupps = 'owner_id is not null or id in (select supplement_id from supplement_intakes union select supplement_id from user_supplements)'
type Rule = { key?:string[], pk?:string[], owner?:string, where?:string }
const tables: Record<string,Rule> = {
  user_imports:{owner:'user_id'}, foods:{owner:'created_by',where:selectedFoods}, supplements:{owner:'owner_id',where:selectedSupps},
  food_barcodes:{pk:['food_id','barcode'],where:`food_id in (select id from foods where ${selectedFoods})`},
  supplement_ingredients:{where:"supplement_id in (select id from supplements where owner_id is not null or source = 'off')"},
  recipes:{owner:'user_id'}, recipe_ingredients:{}, saved_meals:{owner:'user_id'},
  nutrition_targets:{key:['effective_from'],owner:'user_id'}, check_ins:{key:['date'],owner:'user_id'},
  favourite_foods:{key:['food_id'],pk:['user_id','food_id'],owner:'user_id'},
  user_servings:{key:['food_id','label'],owner:'user_id'}, recent_searches:{key:['query'],owner:'user_id'},
  user_supplements:{key:['supplement_id'],owner:'user_id'}, supplement_intakes:{owner:'user_id'}, diary_entries:{owner:'user_id'},
  body_weights:{key:['date'],owner:'user_id',where:"source != 'opengym'"},
  day_notes:{key:['date'],pk:['user_id','date'],owner:'user_id'},
  body_measurements:{key:['date','kind'],owner:'user_id'}, ai_analyses:{owner:'user_id'}
}
const encode = (x:unknown) => encodeURIComponent(String(x))
const key = (t:string,r:Row) => t + '/' + (tables[t].key ?? tables[t].pk ?? ['id']).map(k=>encode(r[k])).join('/')
const same = (a:unknown,b:unknown) => JSON.stringify(a) === JSON.stringify(b)
const own = (o:object,k:string) => Object.hasOwn(o,k)
const rowsOf = async (pg:Engine,sql:string,args:unknown[]=[]) => (await pg.query<Row>(sql,args)).rows
function substitute(obj:any, ids:Map<string,string>):any {
  if (typeof obj === 'string') return ids.get(obj) ?? obj
  if (Array.isArray(obj)) return obj.map(v => substitute(v,ids))
  if (obj && typeof obj === 'object') return Object.fromEntries(Object.entries(obj).map(([k,v])=>[k,substitute(v,ids)]))
  return obj
}
// Source identifiers survive a seed rebuild even if Postgres assigned different UUIDs.
async function referenced(pg:Engine) {
  const ids = new Map<string,string>()
  for (const [t,where,field] of [['foods',selectedFoods,'created_by'],['supplements',selectedSupps,'owner_id']]) {
    const list = await rowsOf(pg,`select id, md5($1 || source || ':' || source_id)::uuid stable from ${t} where ${field} is null and (${where})`,[t+':'])
    for(const r of list) ids.set(r.id,r.stable)
  }
  return ids
}
async function capture(pg:Engine, uid:string, host:Snapshot):Promise<Patch> {
  const out:Patch = {}, ids = await referenced(pg)
  const [user] = await rowsOf(pg,'select settings,energy_unit,locale,unit_system from users where id=$1',[uid])
  // Keep default labels portable across devices. User-defined meal names survive unchanged.
  const slots = user.settings.mealSlots ?? DEFAULT_SETTINGS.mealSlots
  out['prefs/settings'] = { ...user.settings, mealSlots: localizeSlots(slots, user.locale, 'en') }
  out['prefs/display'] = savedDisplay(host, user)
  for (const [t,rule] of Object.entries(tables)) {
    const q = `select to_jsonb(t) row from ${t} t ${rule.where?'where '+rule.where:''}`
    for(const x of await rowsOf(pg,q)) {
      const row = substitute(x.row,ids)
      if(rule.owner) row[rule.owner] = row[rule.owner] ? 'self' : null
      if(t==='foods') row.import_run_id = null
      if(t==='ai_analyses') row.image_path = null
      out[key(t,row)] = row
    }
  }
  return out
}
const columns = new Map<string,string[]>()
async function cols(pg:Engine,t:string) {
  if(!columns.has(t)) columns.set(t,(await rowsOf(pg,'select column_name from information_schema.columns where table_schema = \'public\' and table_name=$1 order by ordinal_position',[t])).map(x=>String(x.column_name)))
  return columns.get(t)!
}
function bound(table:string,original:Row, uid:string,ids:Map<string,string>) {
  const row = substitute(original,ids)
  const owner = tables[table].owner
  if(owner) row[owner] = owner === 'user_id' || row[owner] ? uid : null
  if(table==='ai_analyses') row.image_path=null
  if(table==='foods') row.import_run_id=null
  return row
}
// All identifiers interpolated into SQL originate from our allowlist or Postgres's own catalog.
// Values (including restored backups) are parameters throughout. A failed restore rolls back.
async function reconcile(pg:Engine,before:Patch,after:Patch, uid:string, host:Snapshot) {
  const ids = new Map<string,string>()
  for(const t of ['foods','supplements']) {
    const wanted=Object.entries({...before,...after}).filter(([k,r])=>k.startsWith(t+'/') && r).map(([,r])=>r!)
    if (!wanted.length) continue
    for(const r of await rowsOf(pg,`select t.id, a->>'id' portable from ${t} t, jsonb_array_elements($1::jsonb) a where t.source=a->>'source' and t.source_id=a->>'source_id'`,[JSON.stringify(wanted)])) ids.set(r.portable,r.id)
  }
  // Remove children first. Replacing the row of a natural key also replaces its old generated id.
  for (const [t,rule] of Object.entries(tables).reverse()) {
    const pk=rule.pk??['id']
    for(const [k,v] of Object.entries(before)) {
      if(!v || !k.startsWith(t+'/') || (after[k] && (!v.id || after[k]!.id===v.id))) continue
      // Losing the last reference to a catalog food never deletes the shared catalog record.
      if((t==='foods'&&!v.created_by) || (t==='supplements'&&!v.owner_id)) continue
      const b=bound(t,v,uid,ids)
      await pg.query(`delete from ${t} where ${pk.map((c,i)=>c+'=$'+(i+1)).join(' and ')}`,pk.map(c=>b[c]))
    }
  }
  for (const [t,rule] of Object.entries(tables)) {
    const pk=rule.pk??['id']
    for(const [k,v] of Object.entries(after)) {
      if(!k.startsWith(t+'/') || !v || k!==key(t,v) || same(v,before[k])) continue
      const b=bound(t,v,uid,ids), cs=await cols(pg,t)
      // The seed owns an existing public catalog record. Preserve newer catalog content on this device.
      if((t==='foods'&&!v.created_by || t==='supplements'&&!v.owner_id) && ids.has(v.id)) continue
      const update=cs.filter(c=>!pk.includes(c)).map(c=>`"${c}"=excluded."${c}"`).join(',')
      await pg.query(`insert into ${t} select (jsonb_populate_record(null::${t}, $1::jsonb)).* on conflict (${pk.join(',')}) do ${update?'update set '+update:'nothing'}`,[JSON.stringify(b)])
    }
  }
  const prefs=after['prefs/settings'], display=after['prefs/display']
  const {locale,unitSystem,energy}=nutritionDisplay(host,display)
  const oldLocale=lastInput && nutritionDisplay(lastInput,before['prefs/display']).locale
  if(!same(before['prefs/settings'],prefs) || oldLocale!==locale) {
    const slots=Array.isArray(prefs?.mealSlots) ? prefs.mealSlots : DEFAULT_SETTINGS.mealSlots
    const settings={...DEFAULT_SETTINGS,...prefs,mealSlots:localizeSlots(slots,'en',locale)}
    await pg.query('update users set settings=$1::jsonb where id=$2',[JSON.stringify(settings),uid])
  }
  await pg.query('update users set energy_unit=$1, locale=$2, unit_system=$3 where id=$4',[energy,locale,unitSystem,uid])
}
let baseline:Patch={}, hostSummaries:Patch={}, initialized=false
let trainingStamp=''
let lastInput:Snapshot|null=null
async function applyTraining(pg:Engine, s:Snapshot, uid:string) {
  const state=s.state, remote={state}, workouts=remoteWorkouts(remote), plan=remotePlan(remote)
  const goal=remoteGoal(remote), weights=Object.fromEntries(remoteWeights(remote))
  const stamp=JSON.stringify([s.displayName,s.lang,state.unit,goal,weights,plan,workouts])
  if(stamp===trainingStamp) return
  await pg.query(`insert into opengym_links (user_id,base_url,token,remote_name,last_sync_at,workouts,plan) values($1,'mixit:internal','',$2,now(),$3::jsonb,$4::jsonb) on conflict (user_id) do update set base_url=excluded.base_url,token='',remote_name=excluded.remote_name,last_sync_at=now(),workouts=excluded.workouts,plan=excluded.plan`,[uid,s.displayName,JSON.stringify(workouts),JSON.stringify(plan)])
  await pg.query("update users set display_name=$2 where id=$1",[uid,s.displayName])
  await pg.query("delete from body_weights where user_id=$1 and source='opengym' and not (date::text=any($2::text[]))",[uid,Object.keys(weights)])
  for(const [date,w] of Object.entries(weights)) await pg.query("insert into body_weights(user_id,date,weight_kg,source) values($1,$2,$3,'opengym') on conflict (user_id,date) do update set weight_kg=excluded.weight_kg where body_weights.source='opengym'",[uid,date,w])
  if(goal!==null) await pg.query("update users set settings=settings || jsonb_build_object('targetWeightKg',$2::real,'targetWeightSource','opengym') where id=$1",[uid,goal])
  else await pg.query("update users set settings=settings - 'targetWeightKg' - 'targetWeightSource' where id=$1 and settings->>'targetWeightSource'='opengym'",[uid])
}
export async function hydrate(s:Snapshot) {
  const db=await getDb(), pg=await nutritionPg(), user=await localUser(db)
  if(!initialized) baseline=await capture(pg,user.id,s)
  const after:Patch={}, sums:Patch={}
  for(const [k,entry] of Object.entries(s.records||{})) {
    if(!entry?.value) continue
    if(k.startsWith('summary/')) sums[k]=entry.value
    else if(k.startsWith('prefs/') || own(tables,k.split('/')[0])) after[k]=entry.value
  }
  // Missing preferences on first use mean upstream defaults. An explicit reset removes old ones.
  await pg.transaction(async tx=>{await reconcile(tx,baseline,after,user.id,s);await applyTraining(tx,s,user.id)})
  baseline=await capture(pg,user.id,s)
  hostSummaries=sums; initialized=true; lastInput=s
  trainingStamp=JSON.stringify([s.displayName,s.lang,s.state.unit,remoteGoal({state:s.state}),Object.fromEntries(remoteWeights({state:s.state})),remotePlan({state:s.state}),remoteWorkouts({state:s.state})])
}
export async function bindRestoredTraining() {
  trainingStamp=''
  if(lastInput) {
    const db=await getDb(), pg=await nutritionPg(), user=await localUser(db)
    await pg.transaction(tx=>applyTraining(tx,lastInput!,user.id))
  }
}
export async function patchAfterWrite():Promise<Patch> {
  if(!initialized || !lastInput) throw new Error('Nutrition profile has not been opened')
  const db=await getDb(), pg=await nutritionPg(), user=await localUser(db), next=await capture(pg,user.id,lastInput)
  const patch:Patch={}
  for(const k of new Set([...Object.keys(baseline),...Object.keys(next)])) if(!same(baseline[k],next[k])) patch[k]=next[k]??null
  if(Object.keys(patch).length) {
    // Only days with food need a summary. Group nearby dates to avoid expanding years of empty history.
    const dates=[...new Set(Object.entries(next).filter(([k])=>k.startsWith('diary_entries/')).map(([,r])=>String(r!.date)))].sort()
    const summaries:Patch={}
    for(let i=0;i<dates.length;) {
      const from=dates[i++];let to=from
      while(i<dates.length && Date.parse(dates[i])-Date.parse(from)<92*86400000) to=dates[i++]
      const result=await summaryV1(db,user,from,to)
      for(const row of result.days) summaries['summary/'+row.date]=row
    }
    for(const k of new Set([...Object.keys(hostSummaries),...Object.keys(summaries)])) if(!same(hostSummaries[k],summaries[k])) patch[k]=summaries[k]??null
    hostSummaries=summaries
  }
  baseline=next
  return patch
}
