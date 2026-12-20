// The same projection is applied on the device and the service. Never send a
// profile wholesale. Every object below has a fixed schema, even inside sets,
// custom exercises, programmes, deletion records and per-field edit stamps.
import { cloudNutritionRecords, isCloudNutritionKey } from './gruntz-cloud-nutrition.js'

const object = x => x && typeof x === 'object' && !Array.isArray(x)
const file = /^\s*(?:data:|file:|blob:|content:\/\/|\/9j\/|iVBORw0KGgo|R0lGOD[lh]|UklGR\w{6}XRUJQ)/i
const key = s => typeof s === 'string' && s.length > 0 && s.length <= 640 && !(s in Object.prototype) &&
  s !== 'prototype' && !file.test(s)
const scalar = x => x === null || typeof x === 'boolean' || Number.isFinite(x) ||
  typeof x === 'string' && !file.test(x) ? x : undefined
const id = x => key(x) || Number.isSafeInteger(x) ? x : undefined
const stamp = x => Number.isSafeInteger(x) ? x : undefined
const list = fn => xs => Array.isArray(xs) ? xs.map(x => fn(x)).filter(x => x !== undefined) : undefined
const map = (fn, accepts = () => true) => src => {
  if (!object(src)) return
  const out = {}
  for (const [k, v] of Object.entries(src)) {
    if (!key(k) || !accepts(k)) continue
    const value = fn(v)
    if (value !== undefined) out[k] = value
  }
  return out
}
function record(names, fields = {}, stamped = false) {
  const shape = Object.fromEntries(names.split(' ').filter(Boolean).map(name => [name, scalar]))
  Object.assign(shape, fields)
  if (stamped) {
    const allowed = new Set(Object.keys(shape))
    Object.assign(shape, {_ts:stamp, _f:map(stamp, k => allowed.has(k)), _u:map(list(stamp), k => allowed.has(k))})
  }
  return src => {
    if (!object(src)) return
    const out = {}
    for (const k of Object.keys(src)) {
      if (!Object.hasOwn(shape,k)) continue
      const value = shape[k](src[k])
      if (value !== undefined) out[k] = value
    }
    return out
  }
}
const nullable = fn => x => x === null ? null : fn(x)
const ids = list(id)
const bool = x => typeof x === 'boolean' ? x : undefined
// Distance lifts use metres, separate from cardio kilometres. An open
// distance set begins at zero and can later hold a fractional result.
const metres = x => Number.isFinite(x) && x >= 0 ? x : undefined
const circuit = record('mode rounds gap cap every count program level n work rest warm cool roundRest')
const target = record('name mode sets min speed incline level sec weight km openDistance reps side prog inc backoff lastToFailure deloadFactor dbLoad repsMin repsMax setsMax restMin restSec restOff warmupRestSec warmupRestOff sideRestSec sideRestOff sg sgName sgRest note tempo warmup rpe rir pct noProg', {
  id, bodyweight:bool, m:metres,
  pyramid:list(scalar), pyramidRest:list(scalar), pyramidWeight:list(scalar), subs:ids,
  sgCircuit:circuit, warmupSets:scalar, warmupRows:list(record('pct reps r w sec')),
  intensifier:record('type count pct on totalReps restSec size')
})
const rowFields = 'w r sec min speed km incline level done at phase warmup type failure rir rpe note edited tempo skipped restPause totalReps'
const row = record(rowFields, { m:metres, bands:ids })
const set = record(rowFields, {
  m:metres, bands:ids, sides:record('', {L:row,R:row}), drops:list(row), minis:list(row), clusters:list(row)
})
const muscles = { primaries:ids, secondaries:ids, sm:ids, muscleGroups:ids }
const entry = record('topW rid noProg sg brand note notePin', {
  id, sets:list(set), target:nullable(target), planned:target, muscleSnapshot:record('tg bp mv', muscles)
})
const result = record('sg mode rounds extra sec ended name', {
  ids, roundTimes:list(scalar), cfg:circuit, stations:list(record('id done'))
})
const workout = record('d start end name note routineId vol autoEnded excludeFromProgression', {
  id, entries:list(entry), routineIds:ids, prs:ids, circuits:list(result)
}, true)
const routine = record('name emoji prog excludeFromProgression note color', { id, gruntzLibrarySource:id, ex:list(target) }, true)
const custom = record('n name bp desc eq tg mv custom mode', { id, aliases:ids, ...muscles }, true)
const weekday = map(v => Array.isArray(v) ? ids(v) : id(v), k => /^[0-6]$/.test(k))
const rotation = record('label at', {id,sequence:ids})
const queue = record('since startsOn label strict rotationId', {ids})
const programme = record('startedOn pausedOn cycle bump', {
  id, saved:record('scheduleMode',{week:weekday,rotation:nullable(rotation),pass:bool})
})
// Only starter programmes (frontend/src/lib/starter.js) have a source id.
const starters = new Set(['strength-4','hypertrophy-6','linear-12'])
const block = record('name at', {
  id, src:x => starters.has(x) ? x : undefined, days:weekday, sequence:ids,
  weeks:list(record('deload rpe', {t:map(record('pct rpe'))}))
})
const planEdit = k => /^(?:routineOrder|queue|rotation|scheduleMode|programme|week\.[0-6]|dayPlan\.\d{4}-\d{2}-\d{2})$/.test(k) ||
  k.startsWith('programmes.') && key(k.slice(11))
const removals = map(stamp)
const lists = ['workouts','routines','customEx']
const reset = record('', {
  workouts:ids, routines:ids, customEx:ids, programmes:ids,
  nutritionRecords:list(k => isCloudNutritionKey(k) ? k : undefined)
})
const projection = record('', {
  // The load unit describes the numbers in this document. It never switches
  // the recipient's preferred unit. The client converts before merging.
  unit:x => x === 'kg' || x === 'lb' ? x : undefined,
  workouts:list(workout), routines:list(routine), customEx:list(custom),
  exWeights:map(record('w d')), week:weekday, dayPlan:map(id,k => /^\d{4}-\d{2}-\d{2}$/.test(k)),
  programme:nullable(programme), programmes:map(block,key), queue:nullable(queue),
  rotation:nullable(rotation), scheduleMode:scalar, nutritionRecords:cloudNutritionRecords,
  _ts:stamp, resetAt:stamp, resetIds:reset, deleted:map(removals,k => lists.includes(k)),
  edited:map(stamp,planEdit), undone:map(list(stamp),planEdit)
})

export function cloudState(state) {
  const out = projection(state) || {}
  if (out.workouts) out.workouts = out.workouts.filter(w => w.id != null || w.d && w.start != null)
  for (const k of ['routines','customEx']) if (out[k]) out[k] = out[k].filter(x => x.id != null)
  return out
}
