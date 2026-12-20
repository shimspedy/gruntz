import { isoOf } from './format.js'
import { inclineFrom, levelFrom } from './incline.js'
import { isAssisted, betterWeight } from './exercises.js'
import { phaseForSet, modeForSet, modeForEntry, isWarmupRow, isDropSet, isRestPauseSet, hasCompletedWork, makeSideSet, isSideSet, syncSideAggregate, WEIGHT_ORIGIN_MANUAL } from './workout-model.js'
import { backoffAt } from './backoff.js'
import { ownedFloor } from './dumbbells.js'
import { isRungRow, rungWeight } from './warmup-snap.js'
import { bodyweightFor, countsBodyweight } from './bw-load.js'
import { workRowsForMode, isPerSide, contiguousSgGroup } from './history-exercises.js'
import { workoutVolume, loadOf } from './history-build.js'
const withLoad = (s, fn) => (isSideSet(s)
  ? { ...s, sides: { L: loadOf(s.sides.L, fn), R: loadOf(s.sides.R, fn) } }
  : loadOf(s, fn))
export { countsBodyweight }
// Settings → Units → "Count warm-ups in volume" (#719), off by default. The saved `vol` stays
// work sets only whatever it says, so the switch only changes what screens show and can be
// flipped back without rewriting a single workout.
export const countsWarmups = S => S?.volumeWarmups === true
// The volume a screen shows for one session: counted from its sets, so units and the warm-up
// switch always apply. A legacy record without entries only has its cached number.
// With "Count body weight in bodyweight lifts" on (#794) the session's body weight goes in too.
export function sessionVolume(w, S) {
  if (Array.isArray(w?.entries)) {
    const bodyweight = countsBodyweight(S) ? bodyweightFor(w, S) : 0
    return Math.max(0, Number(workoutVolume(w, { warmups: countsWarmups(S), bodyweight })) || 0)
  }
  const v = Number(w?.vol)
  return Number.isFinite(v) ? Math.max(0, v) : 0
}
// Everything ever lifted, the Stats tile (Discord): each session counted the way it shows.
export const lifetimeVolume = S => (Array.isArray(S?.workouts) ? S.workouts : []).reduce((n, w) => n + sessionVolume(w, S), 0)
// Finished sessions carry their canonical local calendar day in `d`. Keep it aligned with
// History/calendar readers, and use the local start timestamp only for older records whose date
// is missing or malformed. Invalid records stay out of the activity map.
const timestampOf = value => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' && value.trim()) {
    const n = Number(value)
    return Number.isFinite(n) ? n : null
  }
  return null
}
export function workoutDay(w) {
  const day = String(w?.d || '')
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    const date = new Date(day + 'T12:00:00')
    if (isoOf(date) === day) return day
  }
  const start = timestampOf(w?.start)
  if (start !== null) {
    const date = new Date(start)
    if (!Number.isNaN(date.getTime())) return isoOf(date)
  }
  return null
}

// Duration is derived from the completed session timestamps rather than a cached display value.
export function workoutDuration(w) {
  const start = timestampOf(w?.start)
  const end = timestampOf(w?.end)
  return start !== null && end !== null ? Math.max(0, end - start) : 0
}

// A unilateral row counts as two toward the "x / y sets" progress — one per side — since each
// side is logged and ticked on its own (issue #60). Every other row counts as one.
export const setUnits = s => (isSideSet(s) ? 2 : 1)
// How many of a row's units are done: both sides independently for a per-side row, else 0/1.
export const doneUnits = s => (isSideSet(s) ? (s.sides.L.done ? 1 : 0) + (s.sides.R.done ? 1 : 0) : (s.done ? 1 : 0))
// Total completion-units across a session's rows (both sides of every unilateral set counted).
export const setUnitsTotal = entries => (entries || []).reduce((n, e) => n + (e.sets || []).reduce((m, s) => m + setUnits(s), 0), 0)

export function setsDone(w) {
  let n = 0
  w.entries.forEach(e => e.sets.forEach(s => { n += doneUnits(s) }))
  return n
}
export function setsDoneActive(A) {
  let n = 0
  if (A) A.entries.forEach(e => e.sets.forEach(s => { n += doneUnits(s) }))
  return n
}
export const lastBW = S => (S.bodyweight.length ? S.bodyweight[S.bodyweight.length - 1] : null)

// Group consecutive items sharing a superset id (sg) into "units" of indices.
// items may be routine exercises ({sg}) or active-workout entries ({sg}).
export function supersetUnits(items) {
  const units = []
  items.forEach((e, i) => {
    const prev = items[i - 1]
    if (i > 0 && e.sg && prev && prev.sg && e.sg === prev.sg) units[units.length - 1].push(i)
    else units.push([i])
  })
  return units
}

// A saved session's entries in the sections its detail sheet shows: one per routine (by `rid`, in
// the order each first appears), the entries with no routine together, and inside each section its
// superset units. Indexes point into `entries`. A superset never spans two sections — in a combined
// session the last exercise of one routine can be paired with the first of the next, and they are
// read back apart, each under its own routine. The detail sheet and "Copy as text" both group a
// workout through this, so the text never shows a superset the sheet does not.
export function sessionSections(entries) {
  const list = Array.isArray(entries) ? entries : []
  const sections = []
  list.forEach((e, i) => {
    const rid = e?.rid || null
    let section = sections.find(x => x.rid === rid)
    if (!section) { section = { rid, items: [] }; sections.push(section) }
    section.items.push(i)
  })
  return sections.map(({ rid, items }) => ({
    rid, items, units: supersetUnits(items.map(i => list[i])).map(unit => unit.map(k => items[k])),
  }))
}

// Move the selected occurrence's complete display unit by one neighbouring unit. Returning a
// new array keeps this helper pure; the caller decides how to persist it. Index identity matters
// here because the same exercise id may appear more than once with different setup.
export function moveSupersetUnit(items, index, direction) {
  if (!Array.isArray(items) || (direction !== -1 && direction !== 1)) return null
  const units = supersetUnits(items)
  const source = units.findIndex(unit => unit.includes(index))
  const target = source + direction
  if (source < 0 || target < 0 || target >= units.length) return null
  const reordered = [...units]
  const selected = reordered[source]
  reordered[source] = reordered[target]
  reordered[target] = selected
  return reordered.flat().map(i => items[i])
}
// The routine editor's up/down arrows (#377). A member of a superset moves inside it, past the
// next member; at the superset's edge it leaves it — its position kept, its `sg` dropped — so the
// next press moves it on as an exercise of its own. Anything else (a single exercise, a lone
// leftover `sg`) moves as a whole unit, as moveSupersetUnit does: it jumps a superset and never
// joins one (that is the link button's job). Moving a whole superset is left to drag. Returns the
// new list — entries that change are copies, the others keep their identity — or null when the
// press would do nothing. A superset left with one member is dissolved here, like cleanupSg would.
export function moveRoutineEntry(items, index, direction) {
  if (!Array.isArray(items) || (direction !== -1 && direction !== 1)) return null
  if (!Number.isInteger(index) || index < 0 || index >= items.length) return null
  const group = contiguousSgGroup(items, index)
  if (group.length < 2) return moveSupersetUnit(items, index, direction)
  const next = items.slice()
  const other = index + direction
  if (group.includes(other)) {
    next[index] = items[other]
    next[other] = items[index]
    return next
  }
  const { sg, ...left } = items[index]
  next[index] = left
  const rest = group.filter(i => i !== index)
  if (rest.length === 1) {
    const { sg: _gone, ...alone } = items[rest[0]]
    next[rest[0]] = alone
  }
  return next
}
export function unitOf(units, idx) { return units.find(u => u.includes(idx)) || [idx] }

// The week streak, with its freezes and badges, lives in lib/streak.js.
export { streakWeeks } from './streak.js'

/**
 * Cascade an explicit work-set load edit through the later inherited work sets.
 *
 * Missing `weightOrigin` is inherited for compatibility with existing sessions. A row or side
 * marked `manual` is an explicit exception, so it stays put even when it is heavier or lighter.
 * `side` narrows a per-side edit to one limb; without it both limbs are eligible independently.
 * Completed rows (and completed limbs) never get rewritten. Clearing an inherited load removes
 * its `w` key just like a direct edit.
 *
 * Only a work-set edit cascades, and only onto work sets. Warm-ups are a ramp (buildSets), each
 * rung its own load, so editing one rung leaves the rungs after it where they were (setting
 * warm-up 1 of a 60/90/105 ramp to 65 used to turn it into 65/65/65).
 *
 * `backoffStep` (an entry built with back-off sets, lib/backoff.js): each later work row lands
 * one more step below the edited one rather than at the same load, so 26 → 27.5 on the top set
 * makes the back-off sets 25.5 and 23.5, not 27.5 three times.
 *
 * `opts.prev` (#1166): the edited row's weight before the edit. With it, only a later row that
 * still holds that same weight is inherited and follows; a row with a load of its own (a pyramid's
 * 70/85/100/110, or each set's weight carried from last time) keeps it. Without it, every later
 * undone row follows, as before. Back-off rows always follow, since they hang off the edited one.
 */
export function cascadeWeight(rows, from, value, side, backoffStep = 0, opts = {}) {
  const source = rows[from]
  if (!source || isWarmupRow(source)) return rows.slice()
  const sides = isSideSet(source) ? (side ? [side] : ['L', 'R']) : null
  const next = rows.slice()
  const stepDown = backoffStep > 0 && value != null
  const byPrev = !stepDown && opts != null && Object.prototype.hasOwnProperty.call(opts, 'prev')
  const sameW = (a, b) => (a == null || a === '' ? b == null || b === '' : Number(a) === Number(b))
  const inherits = w => !byPrev || sameW(w, opts.prev)
  let k = 0
  const setWeight = row => {
    const out = { ...row }
    if (value == null) delete out.w
    else out.w = stepDown ? backoffAt(value, k, backoffStep) : value
    return out
  }
  const setSideWeight = (row, key) => {
    const current = row.sides?.[key]
    if (!current || current.done === true || current.weightOrigin === WEIGHT_ORIGIN_MANUAL || !inherits(current.w)) return row
    const nextSide = setWeight(current)
    return syncSideAggregate({ ...row, sides: { ...row.sides, [key]: nextSide } })
  }
  for (let j = from + 1; j < next.length; j++) {
    const row = next[j]
    if (isWarmupRow(row)) continue
    // How many work sets below the edited one this row sits, done or not: a logged set in
    // between still holds its place in the sequence.
    k++
    if (sides) {
      if (!isSideSet(row)) continue
      let out = row
      for (const key of sides) out = setSideWeight(out, key)
      next[j] = out
    } else if (!isSideSet(row) && !row.done && row.weightOrigin !== WEIGHT_ORIGIN_MANUAL && inherits(row.w)) {
      next[j] = setWeight(row)
    }
  }
  return next
}

/**
 * Insert a warm-up row at the end of the warm-up block, ramping toward the working weight.
 *
 * Each added row halves what is left between the last warm-up and the first work set, so the
 * first one lands at half the working weight, a second at three quarters, and so on — and a
 * row you edited by hand is what the next one ramps from. `step` is the exercise's own loading
 * step (progression.js's defaultIncrement, passed in by the caller so this module keeps no
 * dependency on progression — that one already imports from here): a warm-up you cannot
 * actually load onto the bar is noise.
 *
 * The reference is the first WORK row, never `rows[at - 1]` alone: for the first warm-up
 * `at` is 0, and reading `rows[-1]` used to fall through to the *last* row — the heaviest
 * work set — so "add warm-up set" handed you a full-weight set to correct by hand.
 */
/**
 * Recompute the warm-up block so it ramps toward the weight the work rows ACTUALLY carry.
 *
 * buildSets prepends the warm-ups before a prescription is applied, and applyPrescription
 * deliberately rewrites work rows only — so without this the ramp still aims at last
 * session's weight. On a deload that put the last warm-up above every work set, which is
 * the exact opposite of what a warm-up is for.
 *
 * A warm-up already logged keeps its weight and becomes what the next one ramps from: it
 * happened, and rewriting performed work is data loss. Entries with nothing to ramp toward
 * — cardio, bodyweight, an unloaded hold — are returned untouched. `floor` is the lift's bar
 * (barFloor): no open warm-up is ramped under it.
 */
// A warm-up rung rounded down to something loadable: the step's grid, or — when `step` is the
// list of dumbbells the profile owns (lib/dumbbells.js ownedWeightsFor, issue #376) — the
// heaviest bell at or under it.
// A function is the gym's own plates (plates.js dropGrid), the heaviest load at or under `x`.
// 1e-9 and the rounding: with a 0.1 step, 52.3 / 0.1 is 522.999… and 3 × 0.1 is 0.30000000000000004.
const rungDown = (x, step) => (typeof step === 'function' ? step(x) : Array.isArray(step) ? ownedFloor(step, x) : Math.round(Math.floor(x / step + 1e-9) * step * 1000) / 1000)

// An assistance machine (exercises.js isAssisted) ramps from the other side: the stack carries
// part of your body weight, so less load is harder, and halving it made the warm-up harder than
// the work sets. Its warm-ups give MORE help instead: the first at 1.5× the work weight, each
// next one halving what is left down to it, rounded UP to the step (a notch more help is still a
// warm-up). `from` is the warm-up before it, 0 for the first. The step is never a dumbbell list
// here (ownedWeightsFor), but should one arrive the rung is kept as is rather than snapped down.
function assistedRung(from, to, step) {
  const top = from > 0 ? from : 2 * to
  if (!(top > to)) return to
  const x = to + (top - to) / 2
  if (Array.isArray(step) || typeof step === 'function') return x
  return Math.max(to, Math.round(Math.ceil(x / step - 1e-9) * step * 1000) / 1000)   // 1e-9: 37.5 / 2.5 must stay 15, not 16
}

// `keep` says which rows stay as they are: a logged one always (rewriting performed work is data
// loss), and during a workout a rung you typed yourself too (liveReramp below).
export function rerampWarmups(rows, step = 2.5, floor = 0, assisted = false, keep = row => row.done) {
  const firstWork = rows.findIndex(x => !isWarmupRow(x))
  if (firstWork <= 0) return rows
  const target = rows[firstWork].w || 0
  if (!(target > 0)) return rows
  const out = rows.slice()
  let from = 0
  for (let i = 0; i < firstWork; i++) {
    if (keep(out[i])) { from = out[i].w || 0; continue }
    // A rung of a generated or saved block (lib/warmup-ramp.js) keeps its own share of the work
    // weight instead of halving the gap: 60% stays 60% of whatever the work set now weighs.
    const w = isRungRow(out[i]) && !assisted
      ? rungWeight(out[i], target, step, floor)
      : assisted
      ? assistedRung(from, target, step)
      : target > from
        ? Math.min(target, Math.max(0, floor, rungDown(from + (target - from) / 2, step)))
        : target
    // A per-side warm-up ramps the same bar for both limbs: set each side's weight and resync
    // the aggregate, so the L/R rows and the row's own `w` agree. A straight row sets `w` alone.
    out[i] = isSideSet(out[i])
      ? syncSideAggregate({ ...out[i], sides: { L: { ...out[i].sides.L, w }, R: { ...out[i].sides.R, w } } })
      : { ...out[i], w }
    from = w
  }
  return out
}

/**
 * The open warm-ups re-aimed at the work weight after it changed mid-workout (#156): bump the first
 * work set from 100 to 110 and the rungs you have not done yet follow it. A warm-up already
 * logged, or one you set yourself, stays exactly as it is.
 */
export const liveReramp = (rows, step, floor = 0, assisted = false) =>
  rerampWarmups(rows, step, floor, assisted, row => row.done || hasCompletedWork(row) || row.edited === true)

export function insertWarmupRow(rows, mode, target, step = 2.5, floor = 0) {
  const firstWork = rows.findIndex(x => !isWarmupRow(x))
  const at = firstWork === -1 ? rows.length : firstWork
  const prev = at > 0 ? rows[at - 1] : null            // the warm-up this one ramps from
  const work = firstWork === -1 ? null : rows[firstWork]
  const rampTo = to => {
    const from = prev ? (prev.w || 0) : 0
    // Nothing to ramp toward: bodyweight, cardio, a timed hold with no load.
    if (!(to > 0)) return 0
    if (isAssisted(target)) return assistedRung(from, to, step)
    // Already at or past the work weight — which happens when a warm-up was edited by hand
    // above it. Returning `from` here handed the next warm-up that same too-heavy number and
    // let it propagate down the block. A warm-up is never heavier than the set it warms up for.
    if (to <= from) return to
    // Rounded DOWN to the step: a warm-up that lands a notch light costs nothing, one that
    // lands a notch heavy is a set you have to strip plates off before you can use it. Never
    // under `floor` (barFloor), and never over the work weight even when the bar is heavier.
    return Math.min(to, Math.max(0, floor, rungDown(from + (to - from) / 2, step)))
  }
  const warm = mode === 'cardio'
    ? {
      min: prev ? prev.min : (work ? work.min : (target.min || 20)),
      speed: prev ? prev.speed : (work ? work.speed : (target.speed || 8)),
      ...inclineFrom(prev || work),
      ...levelFrom(prev || work),
      done: false, phase: 'warmup', warmup: true,
    }
    : mode === 'distance'
      ? {
        m: prev ? prev.m : (work ? work.m : (target.m || 20)),
        w: rampTo(work ? (work.w || 0) : (target.weight || 0)),
        done: false, phase: 'warmup', warmup: true,
      }
    : mode === 'time'
      ? {
        sec: prev ? prev.sec : (work ? work.sec : (target.sec || 45)),
        w: rampTo(work ? (work.w || 0) : (target.weight || 0)),
        done: false, phase: 'warmup', warmup: true,
      }
      : {
        w: rampTo(work ? (work.w || 0) : (target.weight || 0)),
        r: work ? work.r : (prev ? prev.r : target.reps),
        done: false, phase: 'warmup', warmup: true,
      }
  // A unilateral exercise warms up per side too (issue #60): the warm-up row splits into L/R
  // like the work sets it ramps toward, each side logged and ticked on its own with its own
  // reps and effort. The reps `r` above is the combined total (the work set's, or the plan's
  // even target), so makeSideSet halves it the same way a work row is split; both sides share
  // the ramped weight. Only reps-mode warm-ups split — a timed hold or a cardio warm-up is not
  // per-side. makeSideSet spreads the row, so `phase`/`warmup` carry onto the side set.
  const warmRow = mode === 'reps' && isPerSide(target) ? makeSideSet(warm) : warm
  const next = rows.slice()
  next.splice(at, 0, warmRow)
  return next
}

// The set-number menu's "Make it a warm-up set": the row takes the shape insertWarmupRow gives a
// warm-up (its weight, reps and tick kept; drops, bursts, sides and effort dropped, since a
// warm-up has none) and moves to the end of the warm-ups, so it is numbered, rested and left out
// of progression and records like any other warm-up. A row that is one already is left alone.
// It is a warm-up you chose, so it is marked `edited` (workout-model.js markWarmupEdited).
// Only a straight set: a warm-up is one weight times one rep count, so a drop set would lose its
// drops and a rest-pause row would add its bursts into one inflated rep count. A per-side row
// (#575) stays per side, the way insertWarmupRow adds a warm-up to a unilateral exercise: each
// side keeps its own weight, reps and tick, so it can be made a work set again with nothing lost.
export const canBeWarmup = row => !!row && !isWarmupRow(row) && !isDropSet(row) && !isRestPauseSet(row)

// It is still the same set: its id (what the watches name it by, #1162), when it was ticked and
// edited, and the heart rate measured on it stay. Without the id a late tick or correction from a
// watch finds no such row and adds a second one, and the set is saved twice.
function keepIdentity(warm, src) {
  for (const k of ['sid', 'at', 'eat', 'hr', 'restHr']) if (src[k] != null) warm[k] = src[k]
}

export function makeWarmupAt(rows, i) {
  const src = rows[i]
  if (!canBeWarmup(src)) return rows
  if (isSideSet(src)) {
    const side = v => ({ w: v.w || 0, r: v.r, done: !!v.done })
    const warm = syncSideAggregate({ phase: 'warmup', warmup: true, edited: true, sides: { L: side(src.sides.L), R: side(src.sides.R) } })
    keepIdentity(warm, src)
    return placeRow(rows, i, warm)
  }
  const warm = { w: src.w || 0, r: src.r, done: !!src.done, phase: 'warmup', warmup: true, edited: true }
  keepIdentity(warm, src)
  return placeRow(rows, i, warm)
}
// And back: "Count it as a working set" makes it the first work set.
export function makeWorkAt(rows, i) {
  const src = rows[i]
  if (!src || !isWarmupRow(src)) return rows
  const { phase, warmup, edited: _edited, ...work } = src
  return placeRow(rows, i, work)
}
// Takes row i out and puts `row` where the work sets begin.
const placeRow = (rows, i, row) => {
  const next = rows.filter((_, j) => j !== i)
  const firstWork = next.findIndex(x => !isWarmupRow(x))
  next.splice(firstWork === -1 ? next.length : firstWork, 0, row)
  return next
}

/** The rows one set takes up at `i`: a timed per-side hold is an L row and an R row that read
 *  as one set number (addSet pushes them as a pair), so taking one out takes its partner too.
 *  Anything else is the row alone. Returns [start, count]. */
export function setSpanAt(rows, i) {
  const row = rows[i]
  if (row?.side === 'L' && rows[i + 1]?.side === 'R') return [i, 2]
  if (row?.side === 'R' && rows[i - 1]?.side === 'L') return [i - 1, 2]
  return [i, 1]
}


// What a copied set leaves behind (v1.3.11, swipe right or "Copy this set"): the tick and when it
// happened, a hold's set-aside plan, the manual-weight marker (the copy follows a weight change
// above it like any inherited row) and the drop/burst sub-rows, which belong to the set that was
// actually done, and so does the set's form video (lib/set-videos.js). Weight, reps, time,
// speed, effort, the warm-up phase, a pyramid's Max and the side layout all come along.
const NOT_COPIED = ['done', 'at', 'planSec', 'weightOrigin', 'type', 'drops', 'clusters', 'media']
const bare = src => {
  const out = { ...src }
  for (const k of NOT_COPIED) delete out[k]
  return out
}
function copyOfRow(src) {
  if (isSideSet(src)) {
    const side = sd => ({ ...bare(sd), done: false })
    return syncSideAggregate({ ...bare(src), sides: { L: side(src.sides.L), R: side(src.sides.R) }, done: false })
  }
  return { ...bare(src), done: false }
}

/** "One more like this one": a copy of row `i` right below it, unticked and without sub-rows.
 *  A timed per-side hold is planned as an L row then an R row (buildSets), so copying either
 *  half copies the pair and puts it after the pair, keeping every L next to its R. */
export function copySpanAt(rows, i) {
  const work = r => r && !isWarmupRow(r) ? r.side : null
  const start = work(rows[i]) === 'R' && work(rows[i - 1]) === 'L' ? i - 1 : i
  const end = work(rows[start]) === 'L' && work(rows[start + 1]) === 'R' ? start + 1 : start
  return { start, end }
}
export function copyRowAt(rows, i) {
  if (!rows[i]) return rows.slice()
  const { start, end } = copySpanAt(rows, i)
  const next = rows.slice()
  next.splice(end + 1, 0, ...rows.slice(start, end + 1).map(copyOfRow))
  return next
}

/** Undo for a removed set: `row` back at index `i` exactly as it was (tick, values, sub-rows).
 *  An index past the end (the entry lost rows since) lands it last. */
export function insertRowAt(rows, i, row) {
  const next = rows.slice()
  const at = Number.isInteger(i) ? Math.max(0, Math.min(i, next.length)) : next.length
  next.splice(at, 0, row)
  return next
}

/** Remove the set at `i` (both halves of a per-side pair), never emptying the entry. */
export function removeRowAt(rows, i) {
  const [start, count] = setSpanAt(rows, i)
  if (rows.length <= count) return rows.slice()
  const next = rows.slice()
  next.splice(start, count)
  return next
}

/** "Remove set": the last set, which for a timed per-side exercise is its last L/R pair. */
export const removeLastSet = rows => rows.length ? removeRowAt(rows, rows.length - 1) : rows.slice()

/** Completed non-warm-up sets across a workout's entries, counted the way setsDone counts them —
 *  each side of a unilateral row on its own — so "22 sets · 19 work" never reads as three
 *  warm-ups on a workout that had none. */
export function workSetsDone(w) {
  return (w?.entries || []).reduce(
    (n, e) => n + (e.sets || []).reduce((m, s) => m + (isWarmupRow(s) ? 0 : doneUnits(s)), 0), 0,
  )
}

const METRIC_MODES = ['reps', 'time', 'cardio', 'distance']
const completedRowsForMode = (entry, mode) => workRowsForMode(entry, mode).filter(s => hasCompletedWork(s) && !isWarmupRow(s))

export function metricRowsForEntry(entry, mode) {
  const requested = typeof mode === 'string' ? mode.trim().toLowerCase() : ''
  const resolved = METRIC_MODES.includes(requested) ? requested : metricModeForEntry(entry)
  return resolved ? completedRowsForMode(entry, resolved) : []
}

/** The authoritative metric for an entry; reps rows take precedence over timed/cardio rows. */

export function metricModeForEntry(entry, fallback = null) {
  for (const mode of METRIC_MODES) {
    if (completedRowsForMode(entry, mode).length) return mode
  }
  return modeForEntry(entry, fallback)
}

/** Every saved occurrence of an exercise in one workout, in its stored order. */
export function entriesForExercise(workout, exId) {
  if (exId == null || exId === '') return []
  return (workout?.entries || []).filter(entry => entry?.id === exId)
}

/** Metric data for every occurrence in one workout, including legacy reps topW-only records. */
export function metricEntriesForExercise(workout, exId) {
  return entriesForExercise(workout, exId)
    .map(entry => ({ entry, mode: metricModeForEntry(entry) }))
    .map(({ entry, mode }) => ({ entry, mode, rows: mode ? metricRowsForEntry(entry, mode) : [] }))
    .filter(item => item.rows.length || (item.mode === 'reps' && bestWeightForEntry(item.entry) > 0))
}

/** Total reps from one completed row, counting only completed limbs of a per-side row. */
export function completedRepsOf(set = {}) {
  if (isSideSet(set)) {
    return [set.sides.L, set.sides.R]
      .filter(side => side?.done === true)
      .reduce((total, side) => total + Math.max(0, Number(side.r) || 0), 0)
  }
  return set?.done === true ? Math.max(0, Number(set.r) || 0) : 0
}

/** Best load from completed work rows, with a guarded reps-only legacy topW fallback. */

export function bestWeightForEntry(entry = {}) {
  const target = entry.target || entry
  const workRows = Array.isArray(entry.sets)
    ? entry.sets.filter(s => phaseForSet(s) === 'work')
    : []
  const repsRows = metricRowsForEntry(entry, 'reps')
  // Reps rows are the authoritative load metric for a mixed entry. Otherwise use every
  // completed work row (timed holds can carry an added load too).
  const completedRows = repsRows.length
    ? repsRows
    : workRows.filter(set => hasCompletedWork(set) && !isWarmupRow(set))
  // On an assistance machine the smallest load is the best set, so "best" folds the other way
  // (issue #232). Everything below still returns a plain number — the caller does not branch.
  const assisted = isAssisted(entry.id ? { id: entry.id } : entry)
  let best = 0
  let hasUsableWeight = false
  completedRows.forEach(set => {
    const completedSets = isSideSet(set)
      ? [set.sides.L, set.sides.R].filter(side => side?.done === true)
      : [set]
    completedSets.forEach(completedSet => {
      const weight = Number(completedSet?.w)
      if (!Number.isFinite(weight)) return
      // A 0 on an assistance machine is a row with no load entered, not a set done with no help
      // at all — folding it in as "the least assistance ever" would invent a record nobody did
      // and then ask for negative help next time. Anyone truly needing none has left the machine
      // behind and should log the unassisted exercise instead.
      if (assisted && !(weight > 0)) return
      best = hasUsableWeight ? betterWeight(entry.id, best, weight) : weight
      hasUsableWeight = true
    })
  })

  // A real completed row, including an explicit zero for an unloaded bodyweight set, always
  // wins. A manual topW is only useful for old records whose rows did not carry a usable load.
  if (hasUsableWeight) return best

  const parentMode = modeForSet({}, target)
  const hasNonRepsWorkRow = workRows.some(set => modeForSet(set, target) !== 'reps')
  const hasWarmupRow = Array.isArray(entry.sets) && entry.sets.some(isWarmupRow)
  const topWeight = Number(entry.topW)
  // topW predates phase-tagged warm-ups. It remains a fallback for legacy all-work records,
  // but cannot override resolved work rows once any warm-up marker exists.
  if (parentMode === 'reps' && !hasNonRepsWorkRow && !hasWarmupRow && Number.isFinite(topWeight)
    && (best <= 0 || (assisted ? topWeight > 0 && topWeight < best : topWeight > best))) best = topWeight
  return best
}

export { withLoad }
