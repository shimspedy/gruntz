import { hostedNutritionAi } from './hosted-nutrition-ai.js'
import { isNutritionKey } from '../../../api/gruntz-cloud-nutrition.js'
import { hasGruntzPro } from './gruntz-pro.js'
import { nutritionSharing } from './nutrition-sharing.js'
import { diaryNative } from './nutrition-native.js'
// A document-local bridge. The Nutrition screens and database worker are shipped in this app.
// Access is revoked as soon as Nutrition unmounts or Gruntz changes account/server.
import { useMemo } from 'react'
import { useStore } from '../store/useStore.js'
import { nutritionProfileKey,nutritionScope } from './nutrition-scope.js'
export {nutritionProfileKey,nutritionScope} from './nutrition-scope.js'
import { cleanDay, cleanFasting } from './sister-nutrition.js'
import { addWeighIn, readingsOf, removeWeighIn, timeOf } from './weigh-ins.js'

const EMPTY = Object.freeze({})
const dateIsValid = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x)

// The worker writes its entire settings row even for local-only consent or
// onboarding. Only a meal configuration edit should win a cloud conflict.
// Default slots arrive in English from the worker regardless of locale.
const defaults = ['Breakfast','Lunch','Dinner','Snacks'].map(name => ({id:name.toLowerCase(),name}))
function mealSettings(v) {
  const slots = Array.isArray(v?.mealSlots) ? v.mealSlots : defaults
  const plan = Array.isArray(v?.mealPlan) ? v.mealPlan : []
  return JSON.stringify([slots.map(s => [s?.id,s?.name]),plan.map(p => [p?.id,p?.mealId,p?.slot,p?.days])])
}

// Per-record stamps are consumed by the existing account conflict/restore/reset rules, including deletions.
export function commitNutrition(state, patch, time = Date.now(), gruntz = false) {
  const prev = state.nutritionRecords || EMPTY
  const next = { ...prev }
  let changed = false
  for (const [key, value] of Object.entries(patch || EMPTY)) {
    if (!isNutritionKey(key) || (value !== null && !object(value))) continue
    if (JSON.stringify(prev[key]?.value ?? null) === JSON.stringify(value)) continue
    const stamp = prev[key]?._ts || 0
    const privateEdit = gruntz && key === 'prefs/settings' && value && mealSettings(value) === mealSettings(prev[key]?.value)
    next[key] = { _ts: privateEdit ? stamp : Math.max(time, stamp + 1), value }
    changed = true
  }
  if (changed) state.nutritionRecords = next
  return changed
}

export function nutritionView(records = EMPTY) {
  const days = [], totals = new Map()
  let at = 0, fasting = null
  // Recompute totals from individual rows: two devices can add different meals to the same day.
  for (const [key, item] of Object.entries(records)) {
    const v = item?.value
    if (!v) continue
    at = Math.max(at, item._ts || 0)
    if (key === 'prefs/settings') fasting = cleanFasting(v?.fasting)
    if (!key.startsWith('diary_entries/') || !dateIsValid(v.date)) continue
    const sum = totals.get(v.date) || { date:v.date }
    for (const nutrient of ['energy','carbohydrate','protein','fat']) {
      const n = v.nutrients?.[nutrient]
      if (Number.isFinite(n)) sum[nutrient] = (sum[nutrient] || 0) + n
    }
    totals.set(v.date, sum)
  }
  for (const [date, total] of totals) {
    const extra = records['summary/' + date]?.value
    days.push(cleanDay({ ...(extra || {}), energy:null, carbohydrate:null, fat:null, protein:null, ...total }))
  }
  return {days:days.filter(Boolean).sort((a,b) => a.date.localeCompare(b.date)), fasting, at, updatedAt:at}
}
export function useIntegratedNutrition() {
  const records = useStore(st => st.S?.nutritionRecords || EMPTY)
  return useMemo(() => nutritionView(records), [records])
}
const nutritionInputKeys = ['workouts','customEx','routines','week','dayPlan','bodyweight','unit','targetW','lang','theme','name']
// One body weight for both modes. Gruntz's weigh-ins already reach Nutrition (its 'opengym' rows,
// nutrition/local/mixit-records.ts); a weigh-in made in Nutrition becomes a reading of that day in
// S.bodyweight too, so Training's chart, trend, goal and Coach see it. One reading per day with a
// fixed id: editing the weight in Nutrition corrects it, deleting it there removes it. Nutrition
// keeps its own row for that day (its import never overwrites a manual row), so nothing loops.
export const NUTRITION_READING = 'nutrition'
const KG_PER_LB = 0.45359237
export function mirrorNutritionWeights(state, patch, time = Date.now()) {
  let changed = false
  for (const [key, value] of Object.entries(patch || EMPTY)) {
    if (!key.startsWith('body_weights/')) continue
    const date = decodeURIComponent(key.slice('body_weights/'.length))
    if (!dateIsValid(date)) continue
    const kg = Number(value?.weight_kg)
    if (value && value.source !== 'opengym' && kg > 0) {
      const w = state.unit === 'lb' ? kg / KG_PER_LB : kg
      const had = readingsOf((state.bodyweight || []).find(b => b?.d === date)).find(r => r.id === NUTRITION_READING)
      if (had && Math.round(had.w * 10) === Math.round(w * 10)) continue
      changed = !!addWeighIn(state, { d:date, at:had?.at || timeOf(time), w, t:time, id:NUTRITION_READING, src:'nutrition' }) || changed
    } else if (value === null) {
      changed = !!removeWeighIn(state, date, NUTRITION_READING, time) || changed
    }
  }
  return changed
}

export function makeNutritionBridge(identity, readState = useStore.getState, {subscribe,refresh} = {}) {
  const scope = nutritionScope(identity)
  let live = true, records, projected = {}, hostData, version = 0
  function check() {
    const st = readState()
    if (!live || nutritionProfileKey(st) !== identity) throw new Error('This Gruntz profile is no longer open.')
    return st
  }
  // A write from the diary already invalidates its own views. Only signal
  // changes from outside this diary, keeping its current screen and inputs.
  let committing=false
  const stop=subscribe?.((st,prev)=>{
    if(!live || committing || !st.cloudSyncEnabled || !st.user?.gruntz ||
       st.S?.nutritionRecords===prev.S?.nutritionRecords || !hasGruntzPro(st.user.id) ||
       nutritionProfileKey(st)!==identity || nutritionProfileKey(prev)!==identity) return
    if(JSON.stringify(st.S?.nutritionRecords)!==JSON.stringify(prev.S?.nutritionRecords)) refresh()
  })
  return {
    scope, native:diaryNative(check), share:nutritionSharing(check), ai:hostedNutritionAi(check),
    close() { live = false; stop?.() },
    read(since) {
      const st = check(), s = st.S || EMPTY, rows = s.nutritionRecords || EMPTY
      if (records !== rows || !hostData || nutritionInputKeys.some(k => projected[k] !== s[k]) || hostData.displayName !== (st.user?.name || s.name || 'You')) {
        projected = Object.fromEntries(nutritionInputKeys.map(k => [k,s[k]]))
        records = rows; version++
        hostData = {records:rows, state:projected, displayName:st.user?.name || s.name || 'You', lang:s.lang || '', theme:s.theme || 'system'}
      }
      return since === version ? null : { ...hostData, version }
    },
    commit(patch) {
      const st = check()
      if (patch && Object.keys(patch).length) {
        committing=true
        try { st.update(s => { commitNutrition(s,patch,Date.now(),st.user?.gruntz); mirrorNutritionWeights(s,patch) }) } finally { committing=false }
        check()
        return st.flushNutrition?.()
      }
    },
  }
}
