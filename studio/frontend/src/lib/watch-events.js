import { EXIDX, exerciseMedia } from './exercises.js'
import { exerciseMediaThemeFromState } from './exercise-appearance.js'
import { BUILTIN_PX } from './anim-quality.js'
import { sanitizeHr } from './heart-rate.js'
import { writeWatchStatus, readWatchStatus, noteWatchHeard } from './watch-settings.js'
import { readForgottenState } from './forgotten-workout.js'
import { storedWeight } from './ex-unit.js'
import { circuitClock } from './circuit.js'
import { FORM_KEYS } from './daily-form.js'
import { APPLIED_KEY, APPLIED_MAX, SEEN_KEY, SEEN_MAX, ACKED_MAX, DEFER_MAX_MS, num, okBw, sideOf, extraOf, effortFrom } from './watch-snapshot.js'
import { uiRef, drainWatchEvents, startedOnWatch, discardedFor, rowLike } from './watch-link.js'

// A circuit's clock (lib/circuit.js, store/useCircuit.js), when one runs: its rests and its get
// ready go to the watch as the rest it already counts down; the station on now is the current
// exercise (`cur`). The watch apps have no screen for a circuit's work interval or its round, so
// those stay on the phone. The store tells this module, rather than this module importing it.
let circuitRun = () => null
const circuitListeners = new Set()
export function bindCircuitSource (get) { circuitRun = typeof get === 'function' ? get : () => null }
export function circuitChanged () { for (const fn of circuitListeners) { try { fn() } catch { /* the next change tries again */ } } }
/** The rest the watch should count: a circuit's rest when its clock runs, else the rest timer. */
export function watchRestTimer (timer, run = circuitRun()) {
  const cc = circuitClock(run)
  // A paused rest is said as paused (#1149, #1165): the watch then holds its countdown instead of
  // taking the missing end for a Skip.
  if (cc) return cc.kind === 'rest' ? { endsAt: cc.endsAt, total: cc.total, ...(cc.paused ? { paused: true, left: cc.left } : {}) } : null
  return timer
}

/* ---------- one rest, wherever it is changed (watch-sync round, 1.4.5) ---------- */

// Every change of the rest made on purpose (a start, +15 or −15, Skip, a pause, a resume; on the
// phone, or on a watch, which says so with its `rest` event or the `restEnd` of its tick) has the
// time it was made at, on the phone's clock. The phone keeps the time of the newest one it applied
// (`restAt`, in the snapshot), and so does each watch: a side follows a change newer than its own
// newest and ignores the rest. So a late snapshot, a late event or the phone app coming to the
// front never restarts a rest, and a +15 or a Skip from either side reaches the other. The rest
// running out by itself is not a change. Kept on disk with its workout: a phone app that is opened
// again must not take the rest it restores for a new one.
const REST_CLOCK_KEY = 'gym_watch_rest'
// A rest whose end is this close is taken as run out, not skipped.
const RAN_OUT_SLACK_MS = 1500
let restClock = null
const noRestClock = () => ({ wid: null, at: 0, shape: '' })
function readRestClock () {
  if (restClock) return restClock
  try {
    const v = JSON.parse(localStorage.getItem(REST_CLOCK_KEY))
    restClock = v && typeof v.wid === 'string' && num(v.at) ? { wid: v.wid, at: num(v.at), shape: typeof v.shape === 'string' ? v.shape : '' } : noRestClock()
  } catch { restClock = noRestClock() }
  return restClock
}
function writeRestClock (c) {
  restClock = c
  try { localStorage.setItem(REST_CLOCK_KEY, JSON.stringify(c)) } catch { /* then a reopened app counts its restored rest as new once */ }
}
/** The rest as the watches see it: '' for none (or its Ready), `r<endsAt>` running, `p<left>` paused. */
export function restShape (t) {
  if (!t || t.ready) return ''
  if (t.paused) return 'p' + Math.round(num(t.left) || 0)
  return num(t.endsAt) ? 'r' + Math.round(t.endsAt) : ''
}
/** When the rest of workout `wid` was last changed on purpose (phone clock, ms), else 0. */
export function restAtFor (wid) {
  const c = readRestClock()
  return wid && c.wid === wid ? c.at : 0
}
/**
 * The rest timer changed on this phone (`next` is the timer now). A change made here is stamped
 * with now; one a watch's event made is stamped by that event (applyRestStep), never here. A rest
 * that ran out keeps the stamp of its last change.
 */
export function noteRestChange (wid, next, now = Date.now()) {
  if (!wid || applyingWatch) return
  const c = readRestClock()
  const shape = restShape(next)
  const own = c.wid === wid
  if (own && shape === c.shape) return
  const ranOut = own && !shape && c.shape.startsWith('r') && Number(c.shape.slice(1)) <= now + RAN_OUT_SLACK_MS
  // Always after the change before it, whatever this phone's clock just did.
  writeRestClock({ wid, at: ranOut ? c.at : Math.max(now, own ? c.at + 1 : 0), shape })
}

/**
 * What the phone's rest does after a set from the watch was ticked here, by the workout screen's
 * own tick, which started the phone's rest for it by the phone's rules. `before` is the timer from
 * before that tick, `timer` the one now, `at` the tick's time and `restEnd` the end of the rest
 * the watch started for it (both on the phone's clock: phoneClock), 0 for none, missing from a
 * watch that does not say (it is then the lag rule: restLagSec).
 *   { keep }   the rest was changed here (or by another watch) after this tick: that stands
 *   { end }    the watch's rest for this set is over already, or the watch started none
 *   { align }  the phone's rest ends when the watch's does
 *   { lag }    seconds to take off (an older watch)
 *   null       nothing to change
 */
export function watchTickRest ({ before = null, timer = null, at = null, restEnd, restAt = 0, now = Date.now() }) {
  if (num(at) && restAt && at < restAt) return { keep: before }
  if (restEnd === 0) return timer && !timer.ready ? { end: true } : null
  if (num(restEnd)) return restEnd > now + 500 ? { align: restEnd } : timer && !timer.ready ? { end: true } : null
  const lag = restLagSec(timer, at, now)
  return lag > 0 ? (lag >= timer.left ? { end: true } : { lag }) : null
}

/**
 * Does `step` (watchTickRest's, or a watch's `rest` event: { skip: at }, { align }, { end }) to
 * the phone's rest through the timer's own actions (`ui`: the store/useUI.js store, or the
 * simulator's), and, unless it kept what was there, stamps the rest with `at` for workout `wid`.
 */
export function applyRestStep (ui, step, { wid = null, at = Date.now() } = {}) {
  if (!ui?.getState) return
  const s = () => ui.getState()
  if (step && 'keep' in step) {
    // The tick started a rest of its own: what ran before it comes back as it was.
    if (restShape(s().timer) !== restShape(step.keep)) { if (step.keep && !step.keep.ready) s().putRest(step.keep); else s().stopRest() }
    return
  }
  if (step?.skip) s().skipRest(step.skip)
  else if (step?.end) s().stopRest()
  else if (num(step?.align)) s().alignRest(step.align)
  else if (num(step?.lag)) s().addRest(-step.lag)
  if (wid) writeRestClock({ wid, at: Math.max(num(at) || Date.now(), 1), shape: restShape(s().timer) })
}

/* ---------- the two clocks (watch-sync round) ---------- */

// The watches' clocks are not the phone's. A snapshot says what the phone's clock read when it was
// made (`now`); a watch keeps watchClock − phoneClock as the smallest gap it has seen between that
// and its own clock on arrival (the transport's delay only ever adds to it) and sends it with each
// event (`off`, ms). Here an event's times are moved onto this phone's clock by it, so a rest and
// "the later tick wins" agree across a watch that runs a few seconds off. Beyond this it is a clock
// that is simply wrong, not one that is off: left as it is.
export const MAX_OFF_MS = 12 * 3600e3
/** The event with its times on the phone's clock (`off` taken off `at`, `restEnd`, `endsAt`). */
export function phoneClock (ev) {
  const off = num(ev?.off)
  if (!off || Math.abs(off) > MAX_OFF_MS) return ev
  const out = { ...ev }
  for (const k of ['at', 'restEnd', 'endsAt']) if (num(out[k]) && out[k] > 0) out[k] = out[k] - off
  return out
}

/* ---------- a set's identity (#1162) ---------- */

// Each set row of the running workout has an id of its own (`sid`), given here and sent with the
// snapshot. A watch names a set by it in its events (and makes one up for a set it adds), so a set
// keeps its identity when rows are added, removed or moved, and the same exercise twice in one
// workout is two exercises. The position (entryIdx, setIdx) still goes along, for a watch or a
// phone that has no ids yet. Saved with the workout like a set's `at`; nothing else reads it.
const SID_RE = /^[A-Za-z0-9_-]{1,40}$/
export const sidOk = v => typeof v === 'string' && SID_RE.test(v)
let sidN = 0
// Short: a Garmin's whole snapshot is 4 KB. Unique within a workout is all it needs to be.
const newSid = () => 's' + Math.floor(Math.random() * 2176782336).toString(36).padStart(6, '0') + (++sidN).toString(36)
/** Whether some row of `A` has no id, or one another row has too. */
export function needsSetIds (A) {
  if (!A || !Array.isArray(A.entries) || A.editingWorkoutId || A.backfill) return false
  const seen = new Set()
  for (const e of A.entries) for (const s of e?.sets || []) {
    if (!s || typeof s !== 'object') continue
    if (!sidOk(s.sid) || seen.has(s.sid)) return true
    seen.add(s.sid)
  }
  return false
}
/**
 * Gives every row of the running workout `A` (a draft) an id, and a copied row a new one: of two
 * rows with the same id the first keeps it (a copy goes in after what it copies). Returns whether
 * anything changed.
 */
export function ensureSetIds (A) {
  if (!needsSetIds(A)) return false
  const seen = new Set()
  for (const e of A.entries) for (const s of e?.sets || []) {
    if (!s || typeof s !== 'object') continue
    if (!sidOk(s.sid) || seen.has(s.sid)) s.sid = newSid()
    seen.add(s.sid)
  }
  return true
}
/**
 * When a set was last ticked or changed by hand: its tick (`at`), or a later edit of its numbers on
 * the phone (`eat`). Of two changes of the same set, here or on a watch, the later wins by this: a
 * weight corrected on the phone after the tick is not undone by an older correction from the wrist.
 */
export const setStamp = s => Math.max(num(s?.at) || 0, num(s?.eat) || 0)
/**
 * The rows of the running workout whose numbers were changed on the phone while they were done
 * (`prev` → `next`, the same row by its id, else its place): [entry, set] each.
 */
export function editedDoneRows (prev, next) {
  const out = []
  if (!prev || !next || prev.id !== next.id || !Array.isArray(next.entries) || !Array.isArray(prev.entries)) return out
  const nums = s => JSON.stringify([s.w, s.r, s.sec, s.sides?.L?.w, s.sides?.L?.r, s.sides?.R?.w, s.sides?.R?.r, s.rpe, s.rir])
  next.entries.forEach((e, i) => (e?.sets || []).forEach((s, j) => {
    if (!s?.done) return
    const hit = sidOk(s.sid) ? rowBySid(prev, s.sid) : (prev.entries[i]?.id === e.id ? [i, j] : null)
    const p = hit ? prev.entries[hit[0]]?.sets?.[hit[1]] : null
    if (p?.done && p !== s && nums(p) !== nums(s)) out.push([i, j])
  }))
  return out
}
/** [entry index, set index] of the row with id `sid` in workout `w`, else null. */
export function rowBySid (w, sid) {
  if (!sidOk(sid) || !Array.isArray(w?.entries)) return null
  for (let i = 0; i < w.entries.length; i++) {
    const sets = w.entries[i]?.sets || []
    for (let j = 0; j < sets.length; j++) if (sets[j]?.sid === sid) return [i, j]
  }
  return null
}

/* ---------- what happened on the phone, for the watch's forgotten-workout check (#904) ---------- */

// The watch asks "All done?" after 20 idle minutes and ended a workout after 45 (#790), counting
// from the last set it knew of. Its copy of the workout can be stale (snapshots that did not
// reach it), and it ended a workout somebody was logging on the phone, set by set. So the phone
// says when it was last used in the workout (activeAt in the snapshot, which the watch also reads
// back from the native side when it asks before ending), and checks an idle finish against its
// own log before it saves anything.
export const IDLE_GUARD_MS = 20 * 60 * 1000
// Clocks of a phone and its watch agree to well within this.
const CLOCK_SLACK_MS = 60 * 1000
// The workout last changed by hand here (ticks, edits), and the app last brought to the front
// with it running. Not what the watch's own events change (applyingWatch).
let editedHere = { wid: null, at: 0 }
let openedHere = { wid: null, at: 0 }
let applyingWatch = false
export function notePhoneEdit (wid, now = Date.now()) { if (wid && !applyingWatch) editedHere = { wid, at: now } }
export function notePhoneOpen (wid, now = Date.now()) { if (wid) openedHere = { wid, at: now } }
/** The newest set ticked in the running workout (either side's tick counts), else 0. */
export function lastTickIn (A) {
  let last = 0
  for (const e of A?.entries || []) for (const s of e?.sets || []) { const at = num(s?.at); if (at && (s.done || s.sides?.L?.done || s.sides?.R?.done) && at > last) last = at }
  return last
}
/** When the running workout was last worked on here: a set ticked or an edit made. */
export function phoneWorkedAt (A) {
  if (!A) return 0
  return Math.max(lastTickIn(A), editedHere.wid === A.id ? editedHere.at : 0)
}
/** What the watch hears: the above, or the app opened with the workout on screen, whichever is later. */
export function phoneActiveAt (A) {
  if (!A) return 0
  return Math.max(phoneWorkedAt(A), openedHere.wid === A.id ? openedHere.at : 0)
}
/**
 * Whether a finish from the watch is stale: the phone has logged the workout past the moment the
 * watch ended it (its `at`, the last set the watch knew of for an idle finish), or, for an idle
 * finish (`idle: true`), the phone was worked on in the last 20 minutes. The phone keeps the
 * workout running then, and for any idle finish of a workout paused here. A watch built before
 * `idle` existed sends an idle finish at its last set, which the first rule catches too.
 */
export function staleWatchFinish (A, ev, now = Date.now()) {
  // Paused here on purpose (#1449): never forgotten, even by a watch that missed the pause.
  if (ev?.idle === true && num(A?.pausedAt)) return true
  const worked = phoneWorkedAt(A)
  if (!worked) return false
  const at = num(ev?.at)
  if (at && worked > at + CLOCK_SLACK_MS) return true
  // Ended because the lifter left the gym, which this phone saw too, after the last work here: not stale.
  if (ev?.idle === true && ev?.left === true && A.id) {
    const left = num(readForgottenState(A.id)?.leftAt)
    if (left && worked <= left) return false
  }
  return ev?.idle === true && now - worked < IDLE_GUARD_MS
}

// Transfer the active theme's clip and poster from the phone bundle. Each watch uses its own
// supported format; the phone's Apple Watch bridge creates the small watch animation from the MP4.
export const WATCH_PACK_PX = 240
// A file inside the app package: relative, no way out of it, and of the expected kind.
const inPackage = (p, kind) => typeof p === 'string' && kind.test(p) && !/^[a-z]+:|^\//i.test(p) && !p.includes('..')
// The built-in clip a Wear OS watch may get: an animated WebP of a 180 px build only.
export const wearClip = (path, builtin = BUILTIN_PX) => builtin === 180 && inPackage(path, /\.webp$/i)
export function clipsFor (S) {
  const A = S && S.active
  if (!A || !Array.isArray(A.entries)) return []
  const theme = exerciseMediaThemeFromState(S)
  const out = [], seen = new Set()
  for (const e of A.entries) {
    const ex = e && EXIDX[e.id]
    if (!ex || seen.has(e.id) || !ex.gif) continue
    seen.add(e.id)
    const media = exerciseMedia(ex, theme)
    if (!media) continue
    const path = media.video
    const still = inPackage(media.poster, /\.(webp|jpe?g|png)$/i) ? { still: media.poster } : {}
    const wear = wearClip(path) ? { wear: path } : {}
    if (!inPackage(path, /\.(webp|mp4|gif)$/i)) continue
    out.push({ exId: e.id, path, ...still, ...wear })
  }
  return out
}

/* ---------- applying the watch's events ---------- */

// A run that stopped for something that settles by itself in a moment (an action that threw
// because its screen was between two workouts): drainWatchEvents drains once more shortly (RERUN_MS).
let rerunSoon = false
export const RERUN_MS = 250
// How often an event's action threw (this run of the page).
const failedTries = new Map()
export const POISON_TRIES = 3
let handlers = null      // the workout screen's: setDone, finish, discard
let appHandlers = null   // the app's: start
const readList = key => { try { const v = JSON.parse(localStorage.getItem(key)); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [] } catch { return [] } }
const readApplied = () => readList(APPLIED_KEY)
const writeApplied = ids => { try { localStorage.setItem(APPLIED_KEY, JSON.stringify(ids.slice(-APPLIED_MAX))) } catch { /* the queue's ack is what counts */ } }
const readSeen = () => readList(SEEN_KEY)
const noteSeen = (seen, wid) => {
  if (!wid || seen.includes(wid)) return
  seen.push(wid)
  try { localStorage.setItem(SEEN_KEY, JSON.stringify(seen.slice(-SEEN_MAX))) } catch { /* only a guard */ }
}
/** The ids of the events applied here lately, newest last: the watch's outbox lets go of them. */
export function ackedIds (max = ACKED_MAX) { return readApplied().slice(-max) }

/**
 * The events in the order the watch made them: those that carry the watch's `seq` are sorted by it
 * among themselves (they can arrive out of order: a fast message overtaking a queued transfer), the
 * others keep their places.
 */
export function inWatchOrder (events) {
  const at = [], withSeq = []
  events.forEach((ev, i) => { if (num(ev?.seq) != null) { at.push(i); withSeq.push(ev) } })
  if (withSeq.length < 2) return events
  withSeq.sort((a, b) => num(a.seq) - num(b.seq))
  const out = events.slice()
  at.forEach((i, k) => { out[i] = withSeq[k] })
  return out
}

// A tick as the fields of a set, for a set that is written directly (a saved workout's, or a row
// the running workout had to be given): what the workout screen's own tick would have put there.
function tickFields (ev) {
  const fields = { done: true, ...(num(ev.w) != null ? { w: num(ev.w) } : {}), ...(num(ev.r) != null ? { r: num(ev.r) } : {}), ...(num(ev.sec) != null ? { sec: num(ev.sec) } : {}), ...(num(ev.at) ? { at: num(ev.at) } : {}), ...effortFrom(ev) }
  const hr = sanitizeHr(ev.hr)
  if (hr) fields.hr = hr
  return fields
}
const whereOf = (ev, wid = ev.wid) => ({ wid, exId: ev.exId, entryIdx: ev.entryIdx, setIdx: ev.setIdx, ...(sideOf(ev.side) ? { side: sideOf(ev.side) } : {}), ...(sidOk(ev.sid) ? { sid: ev.sid } : {}) })

/** The entry an event means: by position when it still holds that exercise, else by the exercise. */
function entryIndexOf (A, ev) {
  if (A.entries[ev.entryIdx] && A.entries[ev.entryIdx].id === ev.exId) return ev.entryIdx
  return A.entries.findIndex(e => e.id === ev.exId)
}

/**
 * The row an event means in the running workout: [entry, set], or null when it has none. By the
 * set's id when the event has one (#1162: wherever the row is now, also in the second copy of an
 * exercise that is in the workout twice); a row with that id that is gone is no other row. Else
 * by position, as watches without ids name it.
 */
function rowOf (A, ev) {
  if (sidOk(ev.sid)) return rowBySid(A, ev.sid)
  const idx = entryIndexOf(A, ev)
  return idx >= 0 && A.entries[idx].sets?.[ev.setIdx] ? [idx, ev.setIdx] : null
}

/** The most of the workout's note the watch carries and sends (the snapshot stays small; the phone's own limit is NOTE_MAX). */
export const WATCH_NOTE_MAX = 280

/**
 * The watch's `workoutNote` onto the running workout. The note is only replaced when the phone's is still
 * the one the watch last saw (`was`, '' for none): the phone wins a clash, and a phone note longer than
 * the watch carries never matches, so the wrist cannot cut it. Cleaned as the session note sheet does.
 */
export function setWatchNote (s, ev) {
  const A = s?.active
  if (!A || A.editingWorkoutId || ev?.wid !== A.id || typeof ev.note !== 'string') return false
  if ((A.note || '') !== (typeof ev.was === 'string' ? ev.was : '')) return false
  const text = ev.note.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, WATCH_NOTE_MAX)
  if (text) A.note = text; else delete A.note
  return true
}

/**
 * A set the watch added (#1139, #1185: its set menu), with the id the watch gave it: a row like the
 * last one of that exercise, after the row named `after` (an id) or at the end, with the numbers
 * the watch gave. Once only: a row with that id already there is left as it is. Returns whether
 * the workout changed.
 */
export function addWatchSet (s, ev) {
  const A = s?.active
  if (!A || !Array.isArray(A.entries) || A.editingWorkoutId || !sidOk(ev?.sid) || rowBySid(A, ev.sid)) return false
  const after = rowBySid(A, ev.after)
  const idx = after ? after[0] : entryIndexOf(A, ev)
  const e = idx >= 0 ? A.entries[idx] : null
  if (!e) return false
  if (!Array.isArray(e.sets)) e.sets = []
  const at = after ? after[1] + 1 : e.sets.length
  if (e.sets.length >= 100) return false
  const row = { ...rowLike(e.sets[Math.min(at, e.sets.length) - 1] || e.sets[e.sets.length - 1]), sid: ev.sid }
  if (num(ev.w) != null) row.w = storedWeight(s, e.id, num(ev.w), row.w)
  if (num(ev.r) != null) row.r = num(ev.r)
  if (num(ev.sec) != null) row.sec = num(ev.sec)
  e.sets.splice(at, 0, row)
  return true
}

/**
 * A set the watch took out (its set menu), by its id. A set that is done is never taken out from
 * the wrist (what was logged stays), nor one that is gone already. Returns whether it changed.
 */
export function removeWatchSet (s, ev) {
  const A = s?.active
  if (!A || A.editingWorkoutId) return false
  const hit = rowBySid(A, ev?.sid)
  if (!hit) return false
  const sets = A.entries[hit[0]].sets
  const row = sets[hit[1]]
  if (row.done || row.sides?.L?.done || row.sides?.R?.done || sets.length <= 1) return false
  sets.splice(hit[1], 1)
  return true
}

/* ---------- which workouts the watch has (lib/phone-workout.js) ---------- */

// Workouts the watch said it runs: it sent a heart rate for them, or anything at all about them
// while its Apple Health is on (its workout session then runs). The iPhone's own session (#818)
// leaves those to the watch, so Apple Health gets one workout, not two.
const claimedByWatch = new Set()
const claimListeners = new Set()
/** Whether the watch runs this workout's session (as far as its events tell). */
export const watchClaimed = wid => !!wid && (claimedByWatch.has(wid) || (startedOnWatch.has(wid) && readWatchStatus()?.health === 'on'))
export function onWatchClaim (fn) { claimListeners.add(fn); return () => claimListeners.delete(fn) }
function claim (ev) {
  const wid = typeof ev.wid === 'string' && ev.wid ? ev.wid : null
  if (!wid || claimedByWatch.has(wid)) return
  const measured = !!(sanitizeHr(ev.hr) || sanitizeHr(ev.restHr))
  if (!measured && readWatchStatus()?.health !== 'on') return
  claimedByWatch.add(wid)
  for (const fn of claimListeners) { try { fn(wid) } catch { /* a listener's problem */ } }
}

/**
 * Applies the events not applied yet, in order. Returns the ids that are done with: applied now,
 * applied before, or about a workout that is not running any more. An event whose actions are not
 * there yet (a set before the workout screen is open) stops the run: it and everything after it
 * stay queued, in order, for the next drain.
 *
 *   start   { routineIds, wid, at }  the app starts that session with the watch's id and start
 *   setDone { wid, exId, entryIdx, setIdx, w, r, at, rpe?|rir? }   the workout screen's own tick
 *   finish  { wid, at, idle?, kcal? } the workout screen's own Finish and save; not when it is stale.
 *                                    kcal: the calories a Wear OS watch measured (Health Connect, #724)
 *                                    (staleWatchFinish: the phone logged it after `at`, #904)
 *            idle: ended as forgotten, saved ending at `at` (last set + rest) and offered for
 *            Reopen; `left: true` when the watch ended it because the phone left the gym
 *   discard { wid, at }              the workout screen's own Discard (confirmed on the watch)
 *   stillHere { wid, at }            "Keep going" on the watch's "Still training?" (1.4.5)
 *   setHr   { wid, exId, entryIdx, setIdx, hr?, restHr? }   heart rate on a set (lib/heart-rate.js)
 *   workoutNote { wid, note, was, at }   the running workout's note from the watch's Overview (setWatchNote)
 *
 * A tick for a workout already saved (finished on the phone while the watch was away) is written
 * into that saved workout, stamped so the next sync keeps it. A tick while the workout screen is
 * not open opens it (appHandlers.openWorkout), and the queue drains once it is there. Of two
 * changes of the same set, the later one (`at`) wins.
 */
// The events about one workout: they wait for a watch-started workout's start, and they tell that
// the watch runs that workout.
const WORKOUT_EVENTS = ['setDone', 'setHr', 'finish', 'discard', 'rest', 'addSet', 'removeSet', 'workoutNote']
export function applyEvents (events, getState, now) {
  if (!Array.isArray(events)) return []
  // What the watch's events change in the workout is the watch's activity, not the phone's.
  applyingWatch = true
  try { return applyEach(events, getState, now) } finally { applyingWatch = false }
}
function applyEach (events, getState, now = Date.now()) {
  const applied = readApplied()
  const seen = readSeen()
  const done = []
  // The workouts whose start is in this very queue and not applied yet: what belongs to them
  // waits for it, whatever its age. And those something waited for in this run: when their start
  // is applied later in the same run (it came after them), one more drain follows by itself.
  const startWaits = new Set(events.filter(e => e && e.type === 'start' && typeof e.id === 'string' && typeof e.wid === 'string' && e.wid && !applied.includes(e.id)).map(e => e.wid))
  const waited = new Set()
  for (const raw of inWatchOrder(events)) {
    if (!raw || typeof raw.id !== 'string') continue
    // Its times on this phone's clock (the watch says how far off its own is).
    const ev = phoneClock(raw)
    // Applied before and sent again (the watch had not heard yet): named as the newest again, so the
    // next snapshot's `acked` carries it even when many came after it (a Garmin's list is short).
    if (applied.includes(ev.id)) { applied.splice(applied.indexOf(ev.id), 1); applied.push(ev.id); done.push(ev.id); continue }
    const S = getState()?.S
    const A = S?.active
    const ours = A && Array.isArray(A.entries) && (!ev.wid || ev.wid === A.id)
    // A workout finished on the phone while the watch was away: its later ticks still count.
    const saved = !ours && ev.wid && Array.isArray(S?.workouts) ? S.workouts.find(w => w && w.id === ev.wid) : null
    const wid = typeof ev.wid === 'string' && ev.wid ? ev.wid : null
    if (ours && wid) noteSeen(seen, wid)
    // A workout the watch started whose start has not got here yet (it overtook it, or the start is
    // still on its way): the event waits in the queue, unacknowledged, until it has. Not forever:
    // after two days (or for a workout this phone met and let go of) it is meaningless.
    // While its start is here and waiting (below: another workout runs on the phone), it waits
    // with it however old it is, a heart rate without a time of its own too.
    if (ev.type !== 'start' && wid && wid.startsWith('watch-') && !ours && !saved && WORKOUT_EVENTS.includes(ev.type) &&
        !seen.includes(wid) && !discardedFor(now).includes(wid) && (startWaits.has(wid) || (num(ev.at) && now - num(ev.at) < DEFER_MAX_MS))) { waited.add(wid); continue }
    // A copy of a start for a workout this phone already had (saved, discarded, or running) is
    // not a new workout: nothing starts again (no zombie session after a resend).
    const had = ev.type === 'start' && wid && (seen.includes(wid) || saved || discardedFor(now).includes(wid))
    // Started on the watch while another workout runs here: it waits (its sets with it) until that
    // one is saved or discarded, then starts, so what was logged at the wrist is never thrown away.
    // However long that takes: a workout left open on the phone for days (forgotten workouts
    // switched off) used to cost every workout done at the wrist meanwhile once two days had passed.
    if (ev.type === 'start' && !had && A && wid && A.id !== wid) continue
    if (ev.type === 'start' || WORKOUT_EVENTS.includes(ev.type)) claim(ev)
    // An action that throws (a screen caught between two workouts, a state nobody foresaw) must
    // not stop the queue for good: the event is tried again on the next drains, and after
    // POISON_TRIES it is let go of, so the sets behind it still get through.
    try {
      if (ev.type === 'start') {
        if (!A && !had) {
          if (!appHandlers) break
          // Started at the wrist: the watch app is open already, nothing to open there (startWatchSync).
          if (wid) startedOnWatch.add(wid)
          if (wid && waited.has(wid)) rerunSoon = true
          appHandlers.start(Array.isArray(ev.routineIds) ? ev.routineIds : [], { id: wid, start: num(ev.at), ...(okBw(ev.bw) ? { bw: num(ev.bw) } : {}) })
        }
        if (wid && (!A || A.id === wid)) noteSeen(seen, wid)
        // A workout already running on the phone is kept; one with the watch's id is this one.
      } else if (ev.type === 'setDone' && saved) {
        if (!appHandlers) break
        appHandlers.patchSet(whereOf(ev), tickFields(ev), { ifNewer: num(ev.at) })
      } else if (ev.type === 'setDone' && ours) {
        if (!handlers) {
          // The tick is the workout screen's to apply: open it, and the queue drains when it binds.
          if (appHandlers?.openWorkout) appHandlers.openWorkout()
          break
        }
        const hit = rowOf(A, ev)
        // `restEnd`: the end of the rest the watch started for this set (0: none), for the phone's
        // to end with it (watchTickRest).
        if (hit) handlers.setDone(hit[0], hit[1], { w: num(ev.w), r: num(ev.r), at: num(ev.at), hr: sanitizeHr(ev.hr), ...extraOf(ev), ...(ev.restEnd === 0 || num(ev.restEnd) ? { restEnd: num(ev.restEnd) } : {}) })
        // The workout here has no such row: the exercise was taken out on the phone while the watch
        // logged it, a row was removed, or the watch started a routine the phone has changed (or
        // deleted) since the watch last heard. A set done at the wrist is never thrown away: the
        // workout gets the row with the set in it, in one change (ensureWatchSet), as a set for a
        // workout already saved does. Only an exercise this phone does not know is let go of.
        else if (!A.editingWorkoutId && appHandlers?.ensureSet) {
          appHandlers.ensureSet(whereOf(ev, A.id), tickFields(ev))
          // The rest the watch started for it is the phone's too, as for a set the screen ticks.
          if (uiRef && (ev.restEnd === 0 || num(ev.restEnd))) {
            const t = uiRef.getState().timer
            applyRestStep(uiRef, watchTickRest({ before: t, timer: t, at: num(ev.at), restEnd: num(ev.restEnd), restAt: restAtFor(A.id), now }), { wid: A.id, at: num(ev.at) || now })
          }
        }
      } else if (ev.type === 'rest' && ours) {
        // +15, −15 or Skip on the watch (`endsAt` the rest's new end, null for Skip): the phone's
        // rest follows when this is newer than its own last change, through the timer's own
        // actions (a Skip counts the next hold in, as the phone's own Skip does). Needs no screen.
        if (!uiRef) break
        const at = num(ev.at) || now
        if (at > restAtFor(A.id) && !A.editingWorkoutId) {
          const end = num(ev.endsAt)
          applyRestStep(uiRef, end == null ? { skip: Math.min(at, now) } : end > now + 500 ? { align: end } : { end: true }, { wid: A.id, at })
        }
      } else if ((ev.type === 'addSet' || ev.type === 'removeSet') && ours) {
        // The watch's set menu (#1139, #1185), by the set's id (#1162).
        if (!appHandlers?.edit) break
        if (!A.editingWorkoutId) appHandlers.edit(s => (ev.type === 'addSet' ? addWatchSet(s, ev) : removeWatchSet(s, ev)))
      } else if (ev.type === 'workoutNote' && ours) {
        // The Overview's "Add note": the running workout's own note (A.note), the phone's text wins a clash.
        if (!appHandlers?.edit) break
        appHandlers.edit(s => setWatchNote(s, ev))
      } else if (ev.type === 'weighIn') {
        // The weigh-in the watch asks for before a workout it starts: a body weight entry on its
        // day, as the phone's own check-in makes one (today's replaces today's).
        if (okBw(ev.w)) {
          if (!appHandlers?.weighIn) break
          appHandlers.weighIn({ w: num(ev.w), at: num(ev.at) || Date.now() })
        }
      } else if (ev.type === 'dailyForm') {
        // The daily check-in the watch asks before a workout it starts (#1535): stored on its day as
        // the phone's own check-in is, unless that day has one already. Nothing to store: done.
        const form = formFromWatch(ev)
        if (form) {
          if (!appHandlers?.dailyForm) break
          appHandlers.dailyForm({ form, at: num(ev.at) || now })
        }
      } else if (ev.type === 'healthDeleted') {
        // The watch took its copies of deleted workouts out of Apple Health: the phone's own removal
        // (which kept retrying the ones it could not delete) runs again and now finds them gone.
        if (appHandlers?.healthDeleted) appHandlers.healthDeleted(Array.isArray(ev.ids) ? ev.ids.filter(x => typeof x === 'string') : [])
      } else if (ev.type === 'stillHere' && ours) {
        // "Keep going" on the watch's "Still training?" (forgotten workouts): the phone stops asking too.
        appHandlers?.stillHere?.(num(ev.at) || now)
      } else if (ev.type === 'watchStatus') {
        // What the watch says about itself, for Settings → Apple Watch. Never queued behind anything.
        // An older one that arrives late (a transfer overtaken by a message) does not undo a newer one.
        if (!(num(ev.at) && num(readWatchStatus()?.at) > num(ev.at))) writeWatchStatus(ev)
      } else if (ev.type === 'setHr') {
        // The rest's heart rate comes once the rest is over, maybe after the workout was saved:
        // a field on that set, wherever the set is now. Nothing for a reading that does not hold up.
        const fields = {}
        const hr = sanitizeHr(ev.hr), restHr = sanitizeHr(ev.restHr)
        if (hr) fields.hr = hr
        if (restHr) fields.restHr = restHr
        if (Object.keys(fields).length) {
          if (!appHandlers) break
          appHandlers.patchSet({ wid: ev.wid, exId: ev.exId, entryIdx: ev.entryIdx, setIdx: ev.setIdx, ...(sidOk(ev.sid) ? { sid: ev.sid } : {}) }, fields)
        }
      } else if (ev.type === 'finish' && ours && staleWatchFinish(A, ev)) {
        // The watch took the workout for forgotten while it was being logged here (#904): it keeps
        // running, and the phone says why the watch has let go of it.
        handlers?.idleKept?.()
      } else if ((ev.type === 'finish' || ev.type === 'discard') && ours) {
        if (!handlers) {
          if (appHandlers?.openWorkout) appHandlers.openWorkout()
          break
        }
        // A workout the watch ended as forgotten ends where the watch says (its last set plus the
        // rest), marked so the summary and History offer Reopen (lib/forgotten-workout.js).
        if (ev.type === 'finish') {
          const kcal = num(ev.kcal) > 0 ? { kcal: num(ev.kcal) } : {}
          if (ev.idle === true && num(ev.at)) handlers.finish({ end: num(ev.at), auto: ev.left === true ? 'left' : 'idle', ...kcal })
          // Finish tapped at the wrist: the workout ended then, not when the phone hears of it (a
          // workout done with the phone in the locker, merged an hour later).
          else if (num(ev.at) && num(ev.at) < now) handlers.finish({ end: num(ev.at), ...kcal })
          else handlers.finish(kcal)
        } else handlers.discard?.()
      }
    } catch {
      const n = (failedTries.get(ev.id) || 0) + 1
      failedTries.set(ev.id, n)
      if (n < POISON_TRIES) { rerunSoon = true; break }
    }
    // Applied, or meaningless now (another workout, a set that is gone): either way it is done.
    applied.push(ev.id)
    done.push(ev.id)
    // The watch was heard from then (Settings → Apple Watch / Wear OS watch: "Last heard", #1151).
    if (num(ev.at)) noteWatchHeard(num(ev.at), now)
  }
  writeApplied(applied)
  return done
}

// The answers of a watch's dailyForm event, each 1 to 5 (anything else is left out), or null for none.
export function formFromWatch (ev) {
  const out = {}
  for (const k of FORM_KEYS) { const v = ev?.[k]; if (Number.isInteger(v) && v >= 1 && v <= 5) out[k] = v }
  return Object.keys(out).length ? out : null
}

/**
 * How many seconds to take off a rest the phone just started for a set ticked on the watch: the
 * time since that tick (`at`, the watch's). The watch started its rest at the tick; the phone hears
 * of it a moment later, or minutes later when it was asleep in a pocket or out of reach, and used
 * to count the whole rest from then: the wrist buzzed, and the phone rang "rest's over" long after,
 * or ran a rest for a set done half an hour ago. 0 for a rest that is not this tick's own (it did
 * not start just now), one that is paused or over, a tick heard within two seconds, or a tick
 * from a clock ahead of this one. More than is left: the rest is over already.
 */
export function restLagSec (timer, at, now = Date.now()) {
  if (!timer || timer.ready || timer.paused || !num(at) || !num(timer.endsAt) || !num(timer.total)) return 0
  if (Math.abs(now - (timer.endsAt - timer.total * 1000)) > 1500) return 0
  const lag = now - at
  return lag >= 2000 ? Math.round(lag / 1000) : 0
}

/** The app's own actions, for what needs no screen (starting a session, a set's heart rate). */
export function bindWatchAppActions (h) {
  appHandlers = h
  drainWatchEvents()
  return () => { if (appHandlers === h) appHandlers = null }
}

function resetWatchEvents() {
  restClock = null; startedOnWatch.clear(); claimedByWatch.clear(); handlers = null; appHandlers = null
  rerunSoon = false; failedTries.clear(); editedHere = { wid: null, at: 0 }; openedHere = { wid: null, at: 0 }; applyingWatch = false
}

export { circuitListeners, applyingWatch, rerunSoon, resetWatchEvents }

export function clearRerun() { rerunSoon = false }
export function setWatchHandlers(h) {
  handlers = h
  return () => { if (handlers === h) handlers = null }
}
