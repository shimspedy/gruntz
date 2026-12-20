import { cloudState } from '../../../api/gruntz-cloud-state.js'
import { restoreCloudNutritionRecords } from '../../../api/gruntz-cloud-nutrition.js'
import { resolveDiaryLinks } from '../lib/gruntz-cloud-diary.js'
import { inUnitOf, mergeStates, mergeResetIds } from '../lib/sync-merge.js'

const object = v => v && typeof v === 'object' && !Array.isArray(v)
const key = item => item?.id ?? (item?.d && item?.start != null ? item.d + '|' + item.start : null)

// Match a surviving record by id, never by its position after sorting or
// deletion. Restore only keys absent from this phone's portable projection.
// A field that used to be portable and was removed remotely stays removed.
function restorePrivate(merged, projected, original) {
  if (Array.isArray(merged) && Array.isArray(original) && Array.isArray(projected)) {
    const byId = new Map(original.map(item => [key(item),item]))
    const visible = new Map(projected.map(item => [key(item),item]))
    return merged.map((item,i) => {
      const k = key(item)
      return k != null ? restorePrivate(item,visible.get(k),byId.get(k))
        : restorePrivate(item,projected[i],original[i])
    })
  }
  if (!object(merged) || !object(projected) || !object(original)) return merged
  const out = {...merged}
  for (const [k,v] of Object.entries(original)) {
    if (!Object.hasOwn(projected,k)) {
      if (!Object.hasOwn(out,k) && k !== '__proto__') out[k] = v
    } else if (Object.hasOwn(out,k)) out[k] = restorePrivate(out[k],projected[k],v)
  }
  return out
}

// Key order can change at the JSON boundary. Compare record content, keeping
// user-defined array order but ignoring the whole-profile clock (an edit to
// local settings or an active workout moves it too).
function same(a,b,root=true) {
  if (a === b) return true
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v,i) => same(v,b[i],false))
  if (!object(a) || !object(b)) return false
  const keys = x => Object.keys(x).filter(k => !root || k !== '_ts')
  const fields = keys(a)
  return fields.length === keys(b).length && fields.every(k => Object.hasOwn(b,k) && same(a[k],b[k],false))
}

const portable = S => ({
  unit:'kg', workouts:[], routines:[], customEx:[], week:{}, dayPlan:{}, programmes:{},
  scheduleMode:null, rotation:null, queue:null, programme:null, exWeights:{}, nutritionRecords:{},
  ...cloudState(S)
})

export function mergeCloud(local, remote) {
  const here = portable(local)
  if (!remote) return {state:here, local, upload:!same(here,portable({unit:here.unit}))}
  const there = inUnitOf(portable(remote), here)
  // A fresh installation can have a newer profile clock just from onboarding.
  // It contributes its own rows without blanking an older, unstamped plan.
  const emptyPlan = !here.routines.length && !here.programme && !here.queue && !here.rotation &&
    !Object.keys(here.week).length && !Object.keys(here.dayPlan).length && !Object.keys(here.edited || {}).length
  const merged = emptyPlan ? mergeStates(there,{...here,_ts:0}) : mergeStates(here,there)
  merged._ts = Math.max(merged._ts || 0, here._ts || 0)
  const state = portable(merged)
  state.nutritionRecords = resolveDiaryLinks(state.nutritionRecords,here.nutritionRecords,there.nutritionRecords)
  const upload = !same(state,there)
  if (same(state,here)) return {state, local, upload}

  const next = {...local, ...state}
  for (const field of ['workouts','routines','customEx','programmes','deleted','edited','undone']) {
    const entries = restorePrivate(state[field] || {},here[field] || {},local[field])
    if (Array.isArray(entries) || Object.keys(entries).length) next[field] = entries
    else delete next[field]
  }
  if (local.resetIds || state.resetIds) next.resetIds = mergeResetIds(local.resetIds,state.resetIds)
  next.nutritionRecords = same(state.nutritionRecords,here.nutritionRecords) ? local.nutritionRecords :
    restoreCloudNutritionRecords(state.nutritionRecords,local.nutritionRecords)
  return {state, local:next, upload}
}
