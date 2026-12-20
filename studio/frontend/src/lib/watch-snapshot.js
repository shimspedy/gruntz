import { stripBidi } from './bidi.js'
import { groupRoutines, folderOf, isArchive } from './routine-folders.js'
import { setBandsOf, bandText } from './bands.js'
import { EXIDX, isAssisted } from './exercises.js'
import { t } from './i18n.js'
import { loadOf, MUSCLES, MUSCLE_NAME } from './muscles.js'
import { modeOf, setLabel, lastEntryFor, effectiveRoutineIds, isBw, isPerSide, EFFORT } from './history.js'
import { isWarmupRow, isSideSet } from './workout-model.js'
import { bestSetFor } from './exercise-history.js'
import { weightIncrement } from './progression.js'
import { sessionHistory } from './backfill.js'
import { buildCombinedEntries, deriveSessionName } from './session-merge.js'
import { todayISO, exerciseNameText } from './format.js'
import { plannedType } from './health-connect.js'
import { exView, exConverted, exUnitOf, viewEntry, viewRow, shownWeight } from './ex-unit.js'
import { sidOk, setStamp, WATCH_NOTE_MAX } from './watch-events.js'

export const SNAPSHOT_VERSION = 1
const APPLIED_KEY = 'gym_watch_applied'
const APPLIED_MAX = 1000
// The workouts started on the watch that this phone has met (started, run or ended): a late copy
// of their start is not a new workout, and their late events are not waited on.
const SEEN_KEY = 'gym_watch_wids'
const SEEN_MAX = 60
// How many of the applied ids the snapshot carries back to the watch (its outbox lets go of them).
export const ACKED_MAX = 80
// How long an event of a watch-started workout waits for that workout's start to arrive.
export const DEFER_MAX_MS = 48 * 3600e3
const SEND_DEBOUNCE_MS = 400
// A watch report this long after the routines file went that still names another file: it was lost.
const ROUTINES_GRACE_MS = 2 * 60e3

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)
// A body weight from the watch that holds up (kg or lb, whatever the profile uses).
const okBw = v => { const n = num(v); return n != null && n > 0 && n < 700 }
// One side of a per-side set, from the watch: 'L', 'R', or none (the whole set).
const sideOf = v => (v === 'L' || v === 'R' ? v : null)
// What a tick of a hold (`sec`) or of one side carries besides the numbers; nothing for a plain set.
const extraOf = ev => ({ ...(num(ev.sec) != null ? { sec: num(ev.sec) } : {}), ...(sideOf(ev.side) ? { side: sideOf(ev.side) } : {}), ...effortFrom(ev) })
// The effort the watch logged on a set: { rpe } or { rir } on the half-point grid, inside the
// phone's own scale (lib/history.js EFFORT); nothing for none, or for a number that does not hold up.
export function effortFrom (ev) {
  for (const k of ['rpe', 'rir']) {
    const v = num(ev?.[k])
    if (v == null) continue
    const e = EFFORT[k]
    const snapped = Math.round(v * 2) / 2
    return snapped >= (k === 'rpe' ? 1 : e.min) && snapped <= e.max ? { [k]: snapped } : {}
  }
  return {}
}

/* ---------- the snapshot ---------- */

// The best set before today, per exercise and mode, for the watch's PRs at the finish. Worked out
// once per history (S.workouts), not on every tick of the running session.
let bestCache = { workouts: null, map: new Map() }
function bestFor (S, id, mode) {
  if (mode !== 'reps' && mode !== 'time') return null
  if (bestCache.workouts !== S?.workouts) bestCache = { workouts: S?.workouts, map: new Map() }
  const key = id + '|' + mode
  if (!bestCache.map.has(key)) {
    let b = null
    try { b = bestSetFor(S, id, mode)?.set || null } catch { b = null }
    bestCache.map.set(key, b ? (mode === 'time' ? { sec: num(b.sec), w: num(b.w) } : { w: num(b.w), r: num(b.r) }) : null)
  }
  return bestCache.map.get(key)
}

// The watch's weight wheel moves 1.25 kg (2.5 lb) at most: a heavy lift's 5 kg default skipped
// the weights between (#1284). A finer step of the exercise's own (0.5 kg) is kept.
const stepOf = (cfg, S) => {
  const unit = S?.unit === 'lb' ? 'lb' : 'kg'
  try { const s = num(weightIncrement(cfg, unit)); return s ? Math.min(s, unit === 'lb' ? 2.5 : 1.25) : s } catch { return null }
}

const sideRow = v => ({ w: num(v?.w), r: num(v?.r), done: v?.done === true })

// One set as the watch shows it. A per-side set (a unilateral exercise) carries its two sides,
// each ticked on its own; `done` is both.
function watchSet (s) {
  return {
    w: num(s.w), r: num(s.r), sec: num(s.sec), done: !!s.done, warmup: !!isWarmupRow(s),
    // the row's own id (#1162): what the watch names it by in its events
    ...(sidOk(s.sid) ? { sid: s.sid } : {}),
    // when it was ticked (or its numbers changed here since): of two changes of the same set
    // (phone and watch), the later wins
    ...(setStamp(s) ? { at: setStamp(s) } : {}),
    ...(isSideSet(s) ? { sides: { L: sideRow(s.sides.L), R: sideRow(s.sides.R) } } : {}),
    // Its bands by name (lib/bands.js), shown as text; a watch app that does not know it ignores it.
    ...(setBandsOf(s).length ? { band: bandText(setBandsOf(s)) } : {}),
    ...(num(s.m) > 0 ? { m: num(s.m) } : {}),
  }
}

// One exercise as the watch shows it. Only optional fields were added over time (bodyweight,
// perSide, group, best, assisted), so an older watch app reads a newer phone's snapshot.
// An exercise in a weight unit of its own (#657) goes to the watch in that unit, its weights, last
// time, best and step converted and `unit` saying which; the watch's numbers come back in it too
// (the workout screen's mutEntry and patchSetIn store them in the profile's unit).
function watchEntry (stored, H, S) {
  const e = S ? viewEntry(S, stored) : stored
  const ex = EXIDX[e.id]
  const target = e.target || {}
  const cfg = { ...target, id: e.id }
  const mode = modeOf(cfg)
  const own = S && exConverted(S, e.id) ? exUnitOf(S, e.id) : null
  let last = null
  try {
    const l = H ? lastEntryFor(H, e.id, e.rid) : null
    if (l && Array.isArray(l.sets) && l.sets.length) last = l.sets.map(s => stripBidi(setLabel(e.id, own ? viewRow(S, e.id, s) : s, l.target))).join(', ')
  } catch { last = null }
  const stBest = S ? bestFor(S, e.id, mode) : null
  const best = stBest && own && stBest.w != null ? { ...stBest, w: shownWeight(S, e.id, stBest.w) } : stBest
  const V = own ? exView(S, e.id) : S
  return {
    // A string always: the watch reads the whole snapshot or nothing (WatchCore Model.swift), and
    // one id that came in as a number (an import) would leave it with nothing at all.
    id: String(e.id),
    // Title-cased as on the phone; the watch has no CSS to do it (lib/format.js exerciseNameText).
    name: ex ? exerciseNameText(ex) : String(target.name || e.name || e.id),
    // A carry or a sled in metres (Reddit, #1011) goes to the watches as one logged on the phone,
    // the way cardio does: no watch app knows metres yet, and none may log it as reps.
    mode: mode === 'distance' ? 'cardio' : mode,
    ...(mode === 'distance' ? { track: 'distance' } : {}),
    restSec: num(target.restSec),
    last,
    sets: (e.sets || []).map(watchSet),
    ...(isBw(cfg) ? { bodyweight: true } : {}),
    ...(isPerSide(cfg) ? { perSide: true } : {}),
    // a superset: the exercises next to each other with the same group, done in turns
    ...(e.sg ? { group: String(e.sg) } : {}),
    ...(best ? { best } : {}),
    ...(mode === 'reps' && isAssisted(e.id) ? { assisted: true } : {}),
    // the step the weight moves in, as on the phone (this exercise's own, else its plates' default);
    // a hold too: a weighted plank's wheel fell back to the watch's 2.5 kg without it
    ...(stepOf(cfg, V) ? { step: stepOf(cfg, V) } : {}),
    ...(own ? { unit: own } : {}),
  }
}

/**
 * What the watch can start by itself, the phone asleep: today's planned session and the other
 * routines (by folder, none archived), each with its exercises built exactly as starting it on the phone builds them
 * (buildCombinedEntries, as sheets.jsx beginWorkout does).
 */
export function buildReady (S, today = todayISO()) {
  let H = null
  try { H = sessionHistory(S) } catch { H = null }
  // One routine that cannot be built is left out, not the whole list with it.
  const session = ids => {
    try {
      const { entries, routineIds, routines } = buildCombinedEntries(S, ids)
      if (!routines.length) return null
      const healthType = plannedType(entries)
      return {
        routineIds: routineIds.map(String),
        name: String(deriveSessionName(routines.map(r => r.name)) || ''),
        // with their muscles, so a workout the watch starts offline fills its Muscles page too
        entries: entries.filter(e => e && e.id != null).map(e => ({ ...watchEntry(e, H, S), ...musclesFor(e) })),
        ...muscleNames(entries),
        // Apple Health's workout type on the watch: a run is a run (#799)
        ...(healthType ? { healthType } : {}),
      }
    } catch { return null }
  }
  // Archived routines stay on the phone, even one the week still names.
  const archived = new Set((S.routines || []).filter(r => r && (r.archived === true || isArchive(folderOf(r)))).map(r => r.id))
  let todayIds = []
  try { todayIds = (effectiveRoutineIds({ ...S, routines: S.routines || [], week: S.week || {}, dayPlan: S.dayPlan || {} }, today, today) || []).filter(id => !archived.has(id)) } catch { todayIds = [] }
  const planned = todayIds.length ? session(todayIds) : null
  // By folder like the phone's Plan (no folder first).
  const shown = (S.routines || []).filter(r => r && !archived.has(r.id) && !todayIds.includes(r.id))
  const others = groupRoutines(shown).flatMap(g => g.routines.map(r => {
    const s = session([r.id])
    return s && g.folder ? { ...s, folder: g.folder } : s
  })).filter(Boolean)
  return { today: planned, others }
}

// What one exercise trains, with the phone's own weights (helpers count 0.4): the watch adds up the
// sets it logs into its Muscles page, offline too. loadOf of one set resolves the exercise as the phone's map does.
// Only the muscles the phone's map draws: a burpee's "cardiovascular system" is no row on the watch either.
const musclesFor = e => {
  let m = {}
  try { m = loadOf([{ id: e.id, ex: e.exercise || e, sets: 1 }]) } catch { m = {} }
  const out = Object.fromEntries(Object.entries(m).filter(([k, w]) => w > 0 && (MUSCLES.includes(k) || k === 'deltoids')).map(([k, w]) => [k, Math.round(w * 100) / 100]))
  return Object.keys(out).length ? { muscles: out } : {}
}
const muscleNames = entries => {
  const names = {}
  for (const e of entries || []) for (const slug in musclesFor(e).muscles || {}) names[slug] = t(MUSCLE_NAME[slug] || slug)
  return Object.keys(names).length ? { muscleNames: names } : {}
}

/** What the watch needs to run the session: plain data, no media (licence: text only). */
export function buildSnapshot(S, { timer = null, ready = null, activeAt = null, restAt = 0 } = {}) {
  const A = S && S.active
  const unit = S && S.unit === 'lb' ? 'lb' : 'kg'
  const restSec = num(S && S.restSec) || 0
  if (!A || !Array.isArray(A.entries)) return { v: SNAPSHOT_VERSION, unit, restSec, active: null, ready }
  let H = null
  try { H = sessionHistory(S) } catch { H = null }
  const healthType = plannedType(A.entries)
  return {
    v: SNAPSHOT_VERSION,
    unit,
    restSec,
    ready,
    active: {
      id: A.id || null,
      name: A.name || '',
      // the session note (cut): the Overview's "Add note" shows it; `was` of the watch's edit
      ...(typeof A.note === 'string' && A.note ? { note: A.note.slice(0, WATCH_NOTE_MAX) } : {}),
      // when it started (ms), for the watch's summary at the finish
      ...(num(A.start) ? { start: num(A.start) } : {}),
      // paused on the phone (#976): the watch's clock stands at this moment (ms) until it resumes
      ...(num(A.pausedAt) ? { pausedAt: num(A.pausedAt) } : {}),
      unit,
      cur: Math.max(0, Math.min(A.entries.length - 1, A.cur || 0)),
      restSec: num(S.restSec) || 0,
      // a rest running on the phone, so the watch counts down the same one
      rest: timer && !timer.paused && !timer.ready && num(timer.endsAt) ? { endsAt: timer.endsAt, ...(num(timer.total) > 0 ? { total: num(timer.total) } : {}) } : null,
      // Paused, not over (#1149, #1165): `rest` is null then, and a watch must not take that for a
      // Skip. The seconds it holds at, for a watch that shows the pause.
      ...(timer && timer.paused && !timer.ready ? { restPaused: true, ...(num(timer.left) > 0 ? { restLeft: num(timer.left) } : {}) } : {}),
      // When the rest was last changed on purpose (phone clock): a watch follows only a change
      // newer than its own newest, so a Skip here (rest null, this newer) ends the watch's too.
      ...(num(restAt) > 0 ? { restAt: num(restAt) } : {}),
      entries: A.entries.filter(e => e && e.id != null).map(e => ({ ...watchEntry(e, H, S), ...musclesFor(e) })),
      // The names of those muscles in the app's language, for the watch's Muscles page.
      ...muscleNames(A.entries),
      // Apple Health's workout type on the watch: a run is a run (#799)
      ...(healthType ? { healthType } : {}),
      // The last thing done in it on the phone (#904): the watch's forgotten-workout clock
      // counts from it, so sets ticked on the phone keep the watch from ending the workout.
      ...(num(activeAt) ? { activeAt: num(activeAt) } : {}),
    },
  }
}

export { APPLIED_KEY, APPLIED_MAX, SEEN_KEY, SEEN_MAX, SEND_DEBOUNCE_MS, ROUTINES_GRACE_MS, num, okBw, sideOf, extraOf }
