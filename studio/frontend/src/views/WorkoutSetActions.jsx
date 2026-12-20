import { useEffect, useRef } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { autoHoldsFor, forecastHolds, nextAutoHold } from '../lib/auto-holds.js'
import { exOr, isAssisted } from '../lib/exercises.js'
import { bestsFor, lastRowFor, oddValues } from '../lib/typo-check.js'
import { dropGrid } from '../lib/plates.js'
import { lastEntryFor, bestWeightForEntry, supersetUnits, unitOf, modeOf, EFFORT, effortOf, cascadeWeight, makeWarmupAt, makeWorkAt, removeRowAt, setSpanAt, copyRowAt, copySpanAt, insertRowAt, cleanupSg } from '../lib/history.js'
import { fmtNum, exerciseNameText } from '../lib/format.js'
import { beep, vibrate, unlock } from '../lib/sound.js'
import { t } from '../lib/i18n.js'
import { pyramidRestFor } from '../lib/pyramid.js'
import { nextUnfinishedUnit, setProgressHighWater, supersetFlowStep, restAfterSet, restOnRecheck, restSecFor, warmupRestSecFor, sideRestFor, ownSetRest, transitionRestFor, restKindAfter } from '../lib/supersetFlow.js'
import { REST_MAX } from '../lib/duration.js'
import { workoutCompleteSheet, confirmSheet, finishWorkoutSheet, finishWorkoutNow } from '../sheets.jsx'
import { sessionHistory } from '../lib/backfill.js'
import { bindWatchActions, watchTickRest, applyRestStep, restAtFor, setStamp } from '../lib/watch-sync.js'
import { bindLiveActions } from '../lib/live-activity.js'
import { bindWidgetActions } from '../lib/widget-logger.js'
import { isWarmupRow, isFailureSet, toggleFailure, isClusterSet, dropsOf, clustersOf, addDrop, addCluster, removeDropAt, removeClusterAt, setDropAt, setClusterAt, nextDropWeight, nextBurstReps, isSideSet, setSideField, toggleSide, addSideDrop, removeSideDropAt, setSideDropAt, addSideCluster, removeSideClusterAt, setSideClusterAt, WEIGHT_ORIGIN_MANUAL, markWarmupEdited } from '../lib/workout-model.js'
import { isPaused, resumeWorkout } from '../lib/workout-pause.js'
import { entryDbLoad } from '../lib/dumbbells.js'
import { exView, viewEntry, inEntryUnit, shownWeight } from '../lib/ex-unit.js'
import { formulaOf } from '../lib/onerm.js'
import { cues } from '../lib/spoken-cues.js'
import { recordBaseline, entryRecords, liveRecordsOn, recordSoundOn } from '../lib/set-records.js'
import { normalizeTempo } from '../lib/tempo.js'
import { rerampOpen } from './ExerciseBlock.jsx'
import { SWITCH_SIDES_SEC } from './Workout.jsx'

/* ---------- swipe on sets: delete, undo, copy (v1.3.11) ---------- */
// The swipe, the set-number menu and the Undo on the toast all come through here, so a set is
// removed, put back and copied the same way whichever you used, and always through the store's
// normal update: the sync sees an ordinary edit (with its _rev/baseRev), never an old snapshot
// written back over newer state.
//
// Rows have no id of their own, so whatever points at a row by its index has to move with it:
// the running hold (its callback writes the seconds to a row) and the rest a set started
// (timer.forSet). Removing the set either one belongs to stops it first; Undo does not start it
// again. Rows above or below just shift.
let holdAt = null    // { owner, idx, i }: the row a running hold will write to (startTimed)
let flashSeq = 0
// UI state written from here and from effects; a test that stubs the UI store without setState
// simply does not see it.
const setUI = patch => useUI.setState?.(patch)
const shiftRowRefs = (idx, from, by) => {
  if (holdAt && holdAt.idx === idx && holdAt.i >= from) holdAt = { ...holdAt, i: holdAt.i + by }
  // The hold's saved owner (useUI.work.owner, what a reload brings it back to) moves with it.
  const wk = useUI.getState().work
  if (wk?.owner && wk.owner.idx === idx && wk.owner.i >= from) setUI({ work: { ...wk, owner: { ...wk.owner, i: wk.owner.i + by } } })
  const rest = useUI.getState().timer
  if (rest && rest.forIdx === idx && rest.forSet != null && rest.forSet >= from) setUI({ timer: { ...rest, forSet: rest.forSet + by } })
}
/** The number a set row shows: counted per phase (warm-ups and work sets each from 1), and a
 *  timed per-side L/R pair as one set. */
export function setNumberAt(sets, i) {
  const s = sets[i]
  const warm = isWarmupRow(s)
  const phaseNum = sets.slice(0, i + 1).filter(x => isWarmupRow(x) === warm).length
  return s?.side ? Math.ceil(phaseNum / 2) : phaseNum
}
/** Removes set `i` of active entry `idx`, with an Undo on the toast. In a live session one set
 *  always stays (removeRowAt); the editor of a saved workout may take them all. */
export function deleteActiveSet(idx, i, { editing = false } = {}) {
  const A = useStore.getState().S.active
  const e = A?.entries?.[idx]
  const row = e?.sets?.[i]
  if (!row) return false
  const ui = useUI.getState()
  // A timed per-side hold is an L row and an R row that read as one set: both go, and both come back.
  const [start, count] = setSpanAt(e.sets, i)
  if (!editing && e.sets.length <= count) { ui.toast(t('Keep at least one set, champ')); return false }
  const inSpan = j => j != null && j >= start && j < start + count
  let stopped = false
  const holdHere = ui.work && ((holdAt && holdAt.idx === idx && inSpan(holdAt.i)) || (ui.work.owner && ui.work.owner.idx === idx && inSpan(ui.work.owner.i)))
  if (holdHere) { holdAt = null; ui.stopWork(); stopped = true }
  const rest = ui.timer
  if (rest && rest.forIdx === idx && inSpan(rest.forSet)) { ui.stopRest(); stopped = !rest.ready || stopped }
  shiftRowRefs(idx, start + count, -count)
  const n = setNumberAt(e.sets, i)
  const warm = isWarmupRow(row)
  const token = { activeId: A.id, idx, entryId: e.id, i: start, rows: structuredClone(e.sets.slice(start, start + count)) }
  useStore.getState().update(s => {
    const en = s.active?.entries?.[idx]
    if (!en) return
    if (editing) en.sets.splice(start, count)
    else en.sets = removeRowAt(en.sets, i)
  }, true)
  const msg = warm ? t('Warm-up gone.') : stopped ? t('Set {0} gone. Its timer stopped too.', n) : t('Set {0} gone.', n)
  ui.toast(msg, { action: t('Undo'), onAction: () => undoDeleteSet(token) })
  return true
}
/** Puts a removed set back exactly as it was, at its old place in the same exercise. If the
 *  exercise moved, it is found by its id; if it is gone, or the workout is, there is nothing to
 *  put it back into. */
export function undoDeleteSet(token) {
  const A = useStore.getState().S.active
  const ui = useUI.getState()
  const at = !A || A.id !== token.activeId ? -1
    : A.entries[token.idx]?.id === token.entryId ? token.idx
      : A.entries.findIndex(en => en.id === token.entryId)
  if (at < 0) { ui.toast(t('Too late, that one’s gone')); return false }
  const rows = token.rows || [token.row]
  const i = Math.min(token.i, A.entries[at].sets.length)
  shiftRowRefs(at, i, rows.length)
  useStore.getState().update(s => {
    const en = s.active.entries[at]
    en.sets = rows.reduce((acc, r, k) => insertRowAt(acc, i + k, r), en.sets)
  }, true)
  setUI({ setFlash: { idx: at, i, id: ++flashSeq } })
  return true
}
/** "One more like this one": a copy of set `i` right below it (lib/history.js copyRowAt). */
export function copyActiveSet(idx, i) {
  const e = useStore.getState().S.active?.entries?.[idx]
  if (!e?.sets?.[i]) return false
  const { start, end } = copySpanAt(e.sets, i)
  shiftRowRefs(idx, end + 1, end - start + 1)
  useStore.getState().update(s => {
    const en = s.active?.entries?.[idx]
    if (en) en.sets = copyRowAt(en.sets, i)
  }, true)
  setUI({ setFlash: { idx, i: end + 1, id: ++flashSeq } })
  useUI.getState().toast(t('Copied. One more like that one.'))
  return true
}

/* ---------- active workout ---------- */
export function removeActiveExercise(idx) {
  // Clear the work callback before indexes can shift. This also protects a confirmation sheet
  // that was opened first and confirmed after a timed hold started.
  useUI.getState().stopWork()
  // A rest countdown belongs to the exercise whose set started it (timer.forIdx). Removing that
  // exercise ends the rest — there is nothing left to rest for. Removing any other exercise
  // keeps the countdown and only re-points it, so a pause you are in the middle of survives
  // tidying up the list.
  const rest = useUI.getState().timer
  if (rest && rest.forIdx === idx) useUI.getState().stopRest()
  else useUI.getState().shiftRestOwner(idx + 1, -1)
  useStore.getState().update(s => {
    if (!s.active || !Array.isArray(s.active.entries)) return
    if (idx < 0 || idx >= s.active.entries.length) return
    s.active.entries.splice(idx, 1)
    cleanupSg(s.active.entries)
    if (idx < s.active.cur) s.active.cur--
    if (s.active.cur >= s.active.entries.length) s.active.cur = Math.max(0, s.active.entries.length - 1)
  }, true)
}

function useSetCompletion({ S, update, stopRest, A, editing, startRest, units, collapseOn, progressHighWater, mutEntry, setField, modeAt, addSet, discardNow, discardWorkout, togglePause, }) {
  const revealCur = useRef(false)
  const startTimed = (idx, i, onFocusProgress, { startedAt = null } = {}) => {
    if (editing) return
    const e = A.entries[idx]
    // This tap may be the only one before the hold's countdown beeps (a timed first exercise):
    // get the audio context running while it still counts as a gesture (iOS, #152).
    unlock(S.sound)
    // How long to hold: the row's own seconds, unless it is carrying a plan from a hold that was
    // displaced before it finished. `sec` on a timed row is both the plan and the log, so writing
    // what a part-held set managed would otherwise become the next hold's target — 3 seconds of a
    // 30 second plank, and every hold after it is 3 seconds. planSec keeps the plan aside until
    // the row is held to the end, ticked, or given a duration you typed yourself, and it never
    // reaches S.workouts (lib/finish-workout.js).
    const plan = (!e.sets[i].done && e.sets[i].planSec) || e.sets[i].sec || 45
    const owner = { idx, i }
    // A hold of an exercise whose holds run themselves gets the chain's controls on its bar, also
    // when it was started by hand: after it the chain carries on by itself.
    const auto = autoHoldsFor(useStore.getState().S, e.target)
    useUI.getState().startWork(plan, exerciseNameText(exOr(e.id)), holdDone(owner, plan, onFocusProgress), { idx, i, id: e.id }, { startedAt, auto })
    // After startWork: a hold it displaced has already written its seconds to its own row.
    holdAt = { owner, idx, i }
  }
  // What a hold hands back to its row: on its end, its Done, or a rest displacing it. Also bound
  // again to a hold restored after a reload (useUI.bindWork, below).
  const holdDone = (owner, plan, onFocusProgress) => (elapsed, { abandoned = false, chimed = false, endedAt = null } = {}) => {
    const { idx } = owner
    // The row may have moved while the hold ran (a set copied or removed above it): write to
    // where it is now. holdAt is that place (deleteActiveSet, copyActiveSet).
    const mine = holdAt?.owner === owner
    const i = mine ? holdAt.i : owner.i
    if (mine) holdAt = null
    // A hold a rest displaced (useUI.abandonWork: a set ticked on another row, or another
    // exercise) keeps its seconds and nothing else. It is not a finish: the row stays unticked
    // and starts no rest, because the rest that displaced the hold is already counting down —
    // and the plan it was held against is put aside so the row still knows what it is asking for.
    if (abandoned) {
      // A row ticked by hand while its hold ran comes through here too — toggle starts the rest
      // that displaces the hold, so the hand-back lands on a row that is already ticked. It
      // still wants the seconds (that is what was held, not the target), but a finished row has
      // no use for a plan set aside.
      mutEntry(idx, en => { if (en.sets[i].planSec == null && !en.sets[i].done) en.sets[i].planSec = plan; en.sets[i].sec = elapsed })
      return
    }
    mutEntry(idx, en => { en.sets[i].sec = elapsed; delete en.sets[i].planSec })
    const restBefore = useUI.getState().timer
    if (!useStore.getState().S.active.entries[idx].sets[i].done) toggle(idx, i, undefined, { quiet: chimed, onFocusProgress })
    // Holds that run themselves (lib/auto-holds.js). A hold that ran out while the phone was locked
    // is heard of late: its set is logged at the time it ended and its rest started then, so the
    // rest is as far along as it would have been. With no rest after it, the next hold counts in.
    const late = endedAt && Date.now() - endedAt > 1000 ? endedAt : null
    if (late) mutEntry(idx, en => { if (en.sets[i]?.done) en.sets[i].at = late })
    const rest = useUI.getState().timer
    if (rest && rest !== restBefore && !rest.ready && !rest.paused) { if (late) useUI.getState().backdateRest?.(late); return }
    useUI.getState().autoAfterHold?.(late || Date.now())
  }
  // What the chain needs from this screen (store/useUI.js bindAuto): the next hold that starts by
  // itself, the move to its exercise, its start, and the holds after it for the locked phone.
  const timedAt = idx => {
    const live = useStore.getState().S.active
    const en = live?.entries?.[idx]
    return !!en && modeOf({ ...(en.target || {}), id: en.id }) === 'time'
  }
  const autoStartRef = useRef(null)
  autoStartRef.current = (owner, startedAt) => {
    const live = useStore.getState().S.active
    const en = live?.entries?.[owner.idx]
    // Only the set it counted in for, while it is still that one and still open.
    if (!en || en.id !== owner.id || !en.sets?.[owner.i] || en.sets[owner.i].done || useUI.getState().work) return
    startTimed(owner.idx, owner.i, undefined, { startedAt })
  }
  useEffect(() => useUI.getState().bindAuto?.({
    peek: () => {
      const live = useStore.getState().S
      const next = nextAutoHold(live, timedAt)
      return next && { ...next, label: exerciseNameText(exOr(next.id)) }
    },
    focus: owner => { if (!owner.current) update(s => { if (s.active && s.active.entries?.[owner.idx]?.id === owner.id) s.active.cur = owner.idx }) },
    startHold: (owner, startedAt) => autoStartRef.current?.(owner, startedAt),
    forecast: owner => forecastHolds(useStore.getState().S, owner, { isTimed: timedAt, switchSec: SWITCH_SIDES_SEC }),
    stop: () => update(s => { if (s.active) s.active.autoHoldsOff = true }),
  }), [])
  // A hold that came back from a reload has no handler yet: this screen gives it its own.
  const holdDoneRef = useRef(holdDone)
  holdDoneRef.current = holdDone
  useEffect(() => {
    useUI.getState().bindWork?.(wk => {
      // From here on it is tracked like a hold started on this screen (holdAt), so a set copied or
      // removed above it moves it along.
      const owner = { idx: wk.owner.idx, i: wk.owner.i }
      holdAt = { owner, idx: owner.idx, i: owner.i }
      return (...a) => holdDoneRef.current(owner, wk.total)(...a)
    })
  }, [])

  // `quiet`: the hold that ticks this set has just ended with the chime and its buzz pattern
  // (store/useUI.js). The tick's own beep would sound over the chime's first note and clip it,
  // and its short buzz would cut the pattern off: a new vibrate call replaces the running one.
  // A set that just set a record (lib/set-records.js) gets its own buzz and, with sounds on, two
  // bright notes after the tick's beep: the trophy on the row says which record it was.
  const cheerRecord = (idx, i) => {
    const st = useStore.getState().S
    const e = st.active?.entries?.[idx]
    if (!e || !liveRecordsOn(st) || modeAt(idx) !== 'reps') return
    const formula = formulaOf(st)
    const kinds = entryRecords(e, recordBaseline(sessionHistory(st), e.id, { as: entryDbLoad(e), formula }), formula)[i] || []
    if (!kinds.length) return
    vibrate([40, 60, 40, 60, 120])
    if (recordSoundOn(st)) { beep(st.sound, 1320, 0.1, 0.14); beep(st.sound, 1760, 0.22, 0.26) }
    // Spoken cues (Settings → Timer alerts → Voice): the style's line for a record, or a clip.
    cues.record()
  }
  const toggle = (idx, i, side, { quiet = false, onFocusProgress } = {}) => {
    // Ticking a set ends the typing in that row: drop the keyboard before the rest timer, the
    // effort sheet or the next exercise moves in. WebKit keeps the input focused across the
    // button tap, and a focused input with its keyboard gone is what leaves the tab bar
    // mid-screen on iOS (lib/viewport-guard.js).
    if (typeof document !== 'undefined') { const a = document.activeElement; if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) a.blur?.() }
    const m = modeAt(idx)
    const cardioEntry = m === 'cardio'
    let exJustDone = false, workoutDone = false, checked = false
    update(s => {
      const e = s.active.entries[idx]
      // A per-side tick flips just that side; the row's own `done` (both sides) is then
      // recomputed by toggleSide, so every completion check below still reads a single boolean.
      if (side) e.sets[i] = toggleSide(e.sets[i], side)
      else e.sets[i].done = !e.sets[i].done
      checked = e.sets[i].done
      // When the work happened, for the session's end (lib/finish-workout.js sessionEnd).
      if (!editing && (side ? e.sets[i].sides[side].done : checked)) e.sets[i].at = Date.now()
      // A finished row has no use for a plan set aside by a hold that did not finish.
      if (checked && e.sets[i].planSec != null) delete e.sets[i].planSec
      if (e.sets[i].done && !editing) {
        // A set logged while paused (#976): you are back, and so is the clock.
        if (isPaused(s.active)) resumeWorkout(s.active)
        if (!quiet) { beep(S.sound, 1040, 0.12); vibrate(30) }
        // The unit that owns the ticked set — not the marked one. Since !92 the marker no longer
        // follows a finished exercise, and in list mode any exercise can be worked on, so judging
        // the marker's unit here declared the workout complete after one set elsewhere.
        const ownUnit = unitOf(units, idx)
        const unitDone = ownUnit.every(ui => (ui === idx ? e : A.entries[ui]).sets.every(x => x.done))
        if (unitDone) workoutDone = !nextUnfinishedUnit(A.entries, supersetUnits(A.entries), idx)
        if (e.sets.every(x => x.done)) {
          exJustDone = true
          // topW is captured now; exWeights only at the finish (doFinishWorkout), so a typo you
          // correct before finishing, or a discarded workout, never becomes the remembered best.
          e.topW = bestWeightForEntry(e) || null
        }
      }
    }, true)
    if (editing) return
    if (checked && !quiet) cheerRecord(idx, i)
    if (workoutDone) workoutCompleteSheet()
    else if (exJustDone && cardioEntry) useUI.getState().toast(t('Cardio logged'))
    else if (exJustDone && m === 'time') useUI.getState().toast(t('Hold logged'))

    // One side of a per-side reps set ticked, the other still to go: the set's own rest when it
    // has one ("Rest after this set", #853), else the exercise's break between sides
    // (sideRestFor); none otherwise, as before.
    if (side && !checked) {
      const sets = useStore.getState().S.active?.entries[idx]?.sets
      const row = sets?.[i]
      const other = side === 'L' ? 'R' : 'L'
      if (row?.sides?.[side]?.done && !row.sides[other]?.done) {
        const ownSec = ownSetRest(sets[setSpanAt(sets, i)[0]])
        const pause = sideRestFor(useStore.getState().S.active.entries[idx].target, { timed: false, ownSec })
        if (pause > 0) startRest(pause, idx, { kind: 'switch', forSet: i })
      }
    }
    // Only progress beyond this exercise's high-water mark may navigate or change rest. This
    // prevents an uncheck/re-check of finished work from replaying the flow side effects.
    const fresh = useStore.getState().S.active
    if (fresh && checked && fresh.entries[idx]) {
      const progress = setProgressHighWater(fresh.entries[idx], progressHighWater.current[idx] || 0)
      progressHighWater.current[idx] = progress.highWater

      const freshUnits = supersetUnits(fresh.entries)
      const freshUnit = freshUnits.find(u => u.includes(idx))
      const freshUnitDone = freshUnit?.every(ui => fresh.entries[ui].sets.every(x => x.done))
      const nextUnit = freshUnitDone ? nextUnfinishedUnit(fresh.entries, freshUnits, idx) : null
      const freshWorkoutDone = freshUnitDone && !nextUnit
      // The rest this set has earned: the exercise's own restSec when it set one, the global
      // timer when it did not, and the longest of the group's across a superset (issue #10).
      // Resolved once here so every branch below times the same break.
      // A pyramid set may carry its own rest, standing in for the exercise's (pyramidRestFor).
      const setRest = { idx, sec: pyramidRestFor(fresh.entries[idx].target, fresh.entries[idx].sets, i) }
      const restSec = restSecFor(fresh.entries, freshUnit || [idx], S.restSec, setRest)
      // A warm-up ramp set may rest shorter than a work set (the exercise's warmupRestSec, else the
      // profile's); the last ramp set, into the first work set, still gets the working rest.
      // A set given its own rest in its menu (#609) keeps it, whatever the exercise would rest.
      const ownRest = ownSetRest(fresh.entries[idx].sets[setSpanAt(fresh.entries[idx].sets, i)[0]])
      let restAfter = ownRest ?? warmupRestSecFor(fresh.entries[idx], i, restSec, useStore.getState().S.warmupRestSec)
      // The exercise is done and another follows: the rest into it may be a transition of its
      // own (D#487), the exercise's or the profile's. A set given its own rest still keeps that.
      if (ownRest == null && freshUnitDone && nextUnit) {
        const into = transitionRestFor(fresh.entries, freshUnit || [idx], useStore.getState().S.nextRestSec)
        if (into !== null) restAfter = into
      }

      // A re-check of finished work must not navigate or reopen a sheet, but it may still owe
      // you a rest — see restOnRecheck, and the other half of issue #3. A rest that already ran
      // out and only shows Ready is not running: it has nothing left to time. A paused one is
      // still the rest you are in, held on purpose, and a re-check leaves it as it is.
      if (!progress.isNew) {
        const rest = useUI.getState().timer
        if (restOnRecheck({ timerRunning: !!(rest && !rest.ready), unitDone: freshUnitDone, lastUnit: freshWorkoutDone })) startRest(restAfter, idx, { forSet: i, rest: restKindAfter({ row: fresh.entries[idx].sets[i], unitDone: freshUnitDone, superset: (freshUnit?.length || 0) > 1 }) })
        return
      }

      // With finished exercises folding away in the list, the one you just finished does too: the
      // marker moves on to what is left, so the open unit is the next thing to do (Discord: "view
      // only what I have yet to do"). The scroll anchor holds what is on screen while it folds,
      // and revealCur brings the next exercise up if it was left low on the screen. Only on new
      // progress, never on a re-tick, and never in the other layouts, where the marker stays put.
      if (collapseOn && freshUnitDone && nextUnit && freshUnit?.includes(fresh.cur)) {
        revealCur.current = true
        update(s => { if (s.active) s.active.cur = nextUnit[0] })
      }

      // Between the two sides of one timed per-side set (a side plank's left, then its right):
      // a short "Switch sides" pause instead of the set's whole rest, which comes once both
      // sides are held (owner's call). A rest switched Off stays off.
      const rows = fresh.entries[idx].sets
      const sideOf = r => r && !isWarmupRow(r) ? r.side : null
      const partner = sideOf(rows[i]) === 'L' && sideOf(rows[i + 1]) === 'R' ? rows[i + 1]
        : sideOf(rows[i]) === 'R' && sideOf(rows[i - 1]) === 'L' ? rows[i - 1] : null
      if (m === 'time' && partner && !partner.done) {
        const pause = sideRestFor(fresh.entries[idx].target, { timed: true, restAfter, switchSec: SWITCH_SIDES_SEC })
        if (pause > 0) { startRest(pause, idx, { kind: 'switch', forSet: i }); return }
        // "No timer" between sides: straight on to the other side, the set's rest still to come.
        if (fresh.entries[idx].target?.sideRestOff === true) { stopRest(); return }
      }

      // Singleton units are ordinary exercises: they rest between sets and after the closing
      // one (also when the next exercise starts with warm-ups, #853), and never enter superset
      // navigation.
      // stopRest() first so a rest that belongs after this set replaces the one that was running.
      if (freshUnitDone) stopRest()
      if (!freshUnit || freshUnit.length <= 1) {
        if (restAfterSet({ unitDone: freshUnitDone, lastUnit: freshWorkoutDone })) startRest(restAfter, idx, { forSet: i, rest: restKindAfter({ row: fresh.entries[idx].sets[i], unitDone: freshUnitDone }) })
        onFocusProgress?.({ unitDone: freshUnitDone })
        return
      }

      const step = supersetFlowStep(fresh.entries, freshUnit, idx)
      if (!step) { onFocusProgress?.({ unitDone: freshUnitDone }); return }
      if (step.unitDone) {
        if (nextUnit?.length) startRest(restAfter, idx, { forSet: i, rest: 'exercise' })
      } else {
        if (step.nextIdx != null) update(s => { if (s.active) s.active.cur = step.nextIdx })
        // A round's rest announces what comes after it; between members there is no rest, so
        // the member that is next gets said here instead, or a circuit says only its first
        // exercise (#1210).
        if (step.roundDone) startRest(restAfter, idx, { forSet: i, rest: 'superset' })
        else if (step.nextIdx != null) cues.movedOn(idx)
      }
      onFocusProgress?.({ unitDone: freshUnitDone })
    }
  }
  // A tap that ticks a set whose weight or reps look mistyped (300 for 30, 8 for 80; see
  // lib/typo-check.js) asks first: what you tick becomes last time, the next target and maybe a
  // PR. Fix it leaves the set unticked to correct; Log as typed ticks it. Only a tick by hand in
  // a live session: never an untick, a hold's timer, the watch, or a saved workout being edited.
  const checkedToggle = (idx, i, side, opts) => {
    // Held against the exercise's own numbers, in its own unit (#657).
    const live = useStore.getState().S
    const st = exView(live, live.active?.entries?.[idx]?.id)
    const e = st.active?.entries?.[idx]
    const row = side ? e?.sets?.[i]?.sides?.[side] : e?.sets?.[i]
    if (editing || !row || row.done || modeAt(idx) !== 'reps') return toggle(idx, i, side, opts)
    const last = lastEntryFor(st, e.id, e.rid)
    const odd = oddValues(row, bestsFor(st.workouts, e.id), {
      unit: st.unit, assisted: isAssisted(e.id), last: lastRowFor(last?.sets, e.sets, i, side),
    })
    if (!odd.length) return toggle(idx, i, side, opts)
    const kg = v => fmtNum(v) + ' ' + st.unit
    const say = ({ f, typed, ref, low }) => f === 'w'
      ? (low ? t('Weight: {0} is under a third of last time’s {1}.', kg(typed), kg(ref)) : t('Weight: {0} is more than twice your heaviest, {1}.', kg(typed), kg(ref)))
      : (low ? t('Reps: {0} is under a third of last time’s {1}.', typed, ref) : t('Reps: {0} is more than twice your most, {1}.', typed, ref))
    confirmSheet({
      title: t('Is that right?'),
      message: odd.map(say).join(' '),
      confirmText: t('Fix it'),
      cancelText: t('Log as typed'),
      onCancel: () => toggle(idx, i, side, opts),
    })
  }
  // The Apple Watch ticks sets through this same toggle (lib/watch-sync.js): the weight and reps it
  // logged go into the row first, then the tick runs as if tapped here (rest, high-water mark, the
  // end-of-workout sheet). A row already ticked only takes the numbers.
  const toggleRef = useRef(toggle)
  toggleRef.current = toggle
  // The time is the watch's: the phone may hear of the set much later (lib/finish-workout.js
  // sessionEnd reads the sets' times). The watch's Finish runs the phone's Finish and save.
  useEffect(() => bindWatchActions({
    setDone: (idx, i, { w, r, sec, side, at, hr, rpe, rir, restEnd }) => {
      if (useStore.getState().S.active?.editingWorkoutId) return   // a saved workout being edited is not the session
      const now = useStore.getState().S.active?.entries?.[idx]?.sets?.[i]
      // One side of a per-side set (a unilateral exercise): that side's numbers and its own tick.
      const oneSide = side && isSideSet(now) ? side : null
      const wasDone = oneSide ? now.sides[oneSide].done : now?.done
      // The same set ticked here after the watch did: the later tick wins, the heart rate still lands.
      // The effort the watch logged (lib/watch-sync.js effortFrom): RPE or RIR, never both.
      const eff = rpe != null ? ['rpe', rpe] : rir != null ? ['rir', rir] : null
      // The rest is decided on its own, by its stamp, whoever's numbers win the set: the rest the
      // watch started for this tick (restEnd) is the phone's too unless the rest changed here
      // since (lib/watch-sync.js watchTickRest). A watch that does not say: the lag rule, and only
      // for a rest this tick started here.
      const wid = useStore.getState().S.active?.id
      const restFor = (before, timer) => applyRestStep(useUI, watchTickRest({ before, timer, at, restEnd, restAt: restAtFor(wid) }), { wid, at: at || Date.now() })
      const watchRest = () => { if (restEnd !== undefined) { const tm = useUI.getState().timer; restFor(tm, tm) } }
      if (wasDone && at && setStamp(now) > at) {
        if (hr) mutEntry(idx, en => { if (en.sets[i]) en.sets[i].hr = hr })
        // the phone's rating wins, the watch's only fills a set that has none
        if (eff && !oneSide && now.rpe == null && now.rir == null) mutEntry(idx, en => { if (en.sets[i]) en.sets[i][eff[0]] = eff[1] })
        watchRest()
        return
      }
      mutEntry(idx, en => {
        const set = en.sets[i]
        if (!set) return
        if (oneSide) {
          if (w != null) en.sets[i] = setSideField(en.sets[i], oneSide, 'w', w)
          if (r != null) en.sets[i] = setSideField(en.sets[i], oneSide, 'r', r)
          if (eff) en.sets[i] = setSideField(en.sets[i], oneSide, eff[0], eff[1])
          return
        }
        if (w != null) set.w = w
        if (r != null) set.r = r
        if (sec != null) set.sec = sec   // a hold: the seconds it lasted on the watch
        if (eff) { delete set.rpe; delete set.rir; set[eff[0]] = eff[1] }
      })
      if (!wasDone) {
        const before = useUI.getState().timer
        toggleRef.current(idx, i, oneSide || undefined)
        // The rest is the watch's: it ends when the one the watch started for this set ends (or
        // there is none when the watch started none), counted from the tick at the wrist for a
        // watch that does not say (restLagSec), so a set done long ago starts no rest here now.
        // A rest changed here after that tick stands. Over already: stopped, not skipped (a skip
        // would count a hold in that nobody is about to do).
        restFor(before, useUI.getState().timer)
      } else watchRest()
      if (at || hr) mutEntry(idx, en => { const set = en.sets[i]; if (!(oneSide ? set?.sides?.[oneSide]?.done : set?.done)) return; if (at) set.at = at; if (hr) set.hr = hr })
    },
    finish: opts => { if (!useStore.getState().S.active?.editingWorkoutId) finishWorkoutNow(opts) },
    discard: () => { if (!useStore.getState().S.active?.editingWorkoutId) discardNow() },
    // The watch ended the workout as forgotten while it was being logged here (#904): kept running.
    idleKept: () => useUI.getState().toast(t('Your watch thought this workout was forgotten. It keeps going here.')),
  }), [])

  // The Lock Screen's Done (lib/live-activity.js) ticks its set through this same toggle, as if
  // tapped here (rest timer, high-water mark, the end-of-workout sheet). The time is the tap's: the
  // page may hear of it much later (lib/finish-workout.js sessionEnd reads the sets' times), and so
  // is the rest's start.
  const liveToggleRef = useRef(toggle)
  liveToggleRef.current = toggle
  // Log set from the notification, the Lock Screen or the Home Screen widget names a row, not a
  // side. On a per-side row that tick has to be its open sides' own ticks: a bare toggle marked the
  // row done with R still open, so the screen showed R unticked while the notification moved on
  // to the next set (QA66).
  const tickRowRef = useRef(null)
  tickRowRef.current = (idx, i, opts) => {
    const row = useStore.getState().S.active?.entries?.[idx]?.sets?.[i]
    const open = row && isSideSet(row) ? ['L', 'R'].filter(k => !row.sides?.[k]?.done) : []
    if (open.length) open.forEach(k => liveToggleRef.current(idx, i, k, opts))
    else liveToggleRef.current(idx, i, null, opts)
  }
  // − and + from a live widget on a plain set: this screen's own setter (cascade, warm-up ramp),
  // in the exercise's unit; a per-side set is left to lib/live-activity.js applyAdjust.
  const liveMoreRef = useRef(null)
  liveMoreRef.current = {
    addSet,
    togglePause,
    finish: () => { if (!useStore.getState().S.active?.editingWorkoutId) finishWorkoutSheet({ onDiscard: discardWorkout }) },
    adjust: (idx, i, field, v) => {
      const st = useStore.getState().S
      const e = st.active?.entries?.[idx]
      const row = e?.sets?.[i]
      if (!row || row.done || row.sides) return false
      if (field === 'w') setField(idx, i, 'w', shownWeight(st, e.id, v))
      else if (field === 'r') setField(idx, i, 'r', Math.max(0, Math.round(v)))
      else if (field === 'e') {
        const sc = EFFORT[effortOf(st)]
        if (!sc) return false
        mutEntry(idx, en => { const x = en.sets[i]; if (!x) return; delete x.rir; delete x.rpe; if (v >= 0) x[sc.f] = v })
      } else return false
      return true
    },
  }
  // Log set on the Home Screen widget: the same tick, once the widget's numbers are in the row
  // (lib/widget-logger.js puts them there first).
  useEffect(() => bindWidgetActions({
    setDone: (idx, i, { at }) => {
      const A = useStore.getState().S.active
      if (!A || A.editingWorkoutId || A.entries?.[idx]?.sets?.[i]?.done) return
      tickRowRef.current(idx, i, { quiet: true })
      if (at) mutEntry(idx, en => { const set = en.sets[i]; if (set?.done) set.at = at })
    },
  }), [])
  useEffect(() => bindLiveActions({
    setDone: (idx, i, { at }) => {
      const A = useStore.getState().S.active
      if (!A || A.editingWorkoutId || A.entries?.[idx]?.sets?.[i]?.done) return
      const restBefore = useUI.getState().timer
      // Log set on a hold that is running: the hold ends there, with what was held up to the tap.
      const wk = useUI.getState().work
      if (wk?.owner && wk.owner.idx === idx && wk.owner.i === i && useUI.getState().finishWorkEarly) { useUI.getState().finishWorkEarly(at || Date.now()); return }
      tickRowRef.current(idx, i)
      if (!at) return
      mutEntry(idx, en => { const set = en.sets[i]; if (set?.done) set.at = at })
      // The rest this tick started began at the tap, which the Lock Screen has been counting
      // down since: heard of late, it is shortened by that much, or over already.
      const rest = useUI.getState().timer
      const late = Math.floor((Date.now() - at) / 1000)
      if (late > 1 && rest && rest !== restBefore && !rest.ready && !rest.paused) useUI.getState().addRest(-late)
    },
    // Next exercise and Skip rest: what this screen's own Next and the rest bar's Skip do.
    next: idx => update(s => { if (s.active && !s.active.editingWorkoutId && s.active.entries?.[idx]) s.active.cur = idx }),
    restSkip: () => (useUI.getState().skipRest || useUI.getState().stopRest)(),
    // Stop auto on the Lock Screen: the chain ends, as with the bar's own button.
    autoStop: () => useUI.getState().stopAuto?.(),
    timer: () => useUI.getState().timer,
    // The live widget's other buttons (Settings > Workout > Live widget), each what its twin here does.
    restAdd: sec => useUI.getState().addRest(sec),
    addSet: idx => liveMoreRef.current.addSet(idx),
    pause: on => { if (on !== isPaused(useStore.getState().S.active)) liveMoreRef.current.togglePause() },
    finish: () => liveMoreRef.current.finish(),
    adjust: (idx, i, field, v) => liveMoreRef.current.adjust(idx, i, field, v),
  }), [])
  return { startTimed, checkedToggle, revealCur }
}

function exerciseRowActions({ entryIdx, S, update, entry }) {
  const mutSet = (i, fn) => update(s => inEntryUnit(s, entryIdx, e => { e.sets[i] = fn(e.sets[i]) }), true)
  // A row as it is now in the store (not the render's copy), in the exercise's unit.
  const liveRow = i => { const st = useStore.getState().S; return viewEntry(st, st.active?.entries[entryIdx])?.sets[i] }
  // Warm-up or work is the row's phase; switching it moves the row to the edge of the warm-ups.
  const setPhaseAt = (i, warm) => update(s => {
    const e = s.active.entries[entryIdx]
    e.sets = warm ? makeWarmupAt(e.sets, i) : makeWorkAt(e.sets, i)
  }, true)
  const toggleFailureAt = i => update(s => {
    const e = s.active.entries[entryIdx]
    const [start, count] = setSpanAt(e.sets, i)
    const on = !isFailureSet(e.sets[i])
    for (let j = start; j < start + count; j++) if (isFailureSet(e.sets[j]) !== on) e.sets[j] = toggleFailure(e.sets[j])
  }, true)
  // One set's own rest for this session (#609): null takes it away, 0 is "No timer". It sits on
  // the set's first row, the one the rest flow reads (ownSetRest). The wheel may outlive the
  // set it was opened for, so a Done after the rows moved or the workout changed does nothing.
  const setRestAt = (i, sec) => {
    const at = useStore.getState().S.active
    const ref = { id: at?.id, entryId: at?.entries?.[entryIdx]?.id, rows: at?.entries?.[entryIdx]?.sets?.length }
    return () => update(s => {
      const e = s.active?.entries?.[entryIdx]
      if (!e || s.active.id !== ref.id || e.id !== ref.entryId || e.sets.length !== ref.rows) return
      const row = e.sets[setSpanAt(e.sets, i)[0]]
      if (!row) return
      if (sec == null) delete row.restSec
      else row.restSec = Math.max(0, Math.min(REST_MAX, Math.round(sec)))
    }, true)
  }
  // One set's own tempo for this session (#572): null goes back to the exercise's. On the set's
  // first row, like its rest, with the same guard against a sheet that outlived its rows.
  const setTempoAt = (i, tempo) => {
    const at = useStore.getState().S.active
    const ref = { id: at?.id, entryId: at?.entries?.[entryIdx]?.id, rows: at?.entries?.[entryIdx]?.sets?.length }
    update(s => {
      const e = s.active?.entries?.[entryIdx]
      if (!e || s.active.id !== ref.id || e.id !== ref.entryId || e.sets.length !== ref.rows) return
      const row = e.sets[setSpanAt(e.sets, i)[0]]
      if (!row) return
      const v = normalizeTempo(tempo)
      if (!v || v === normalizeTempo(e.target?.tempo)) delete row.tempo
      else row.tempo = v
    }, true)
  }
  const addDropRow = i => mutSet(i, row => {
    // A unilateral set drops per side (issue #60): addSideDrop seeds each side from its own weight.
    if (isSideSet(row)) {
      const pct = entry.target?.intensifier?.type === 'dropset' ? entry.target.intensifier.pct : undefined
      return addSideDrop(row, pct, dropGrid(S, { ...entry.target, id: entry.id }))
    }
    const drops = dropsOf(row)
    const base = drops.length ? drops[drops.length - 1].w : (row.w || 0)
    const pct = entry.target?.intensifier?.type === 'dropset' ? entry.target.intensifier.pct : undefined
    // On a weight you can load: the plates you own, else the exercise's step (lib/plates.js).
    return addDrop(row, { w: nextDropWeight(base, pct, dropGrid(S, { ...entry.target, id: entry.id })), r: row.r })
  })
  // A rest-pause row's own reps are always the total across every burst (see
  // applyIntensifierPlan/history.js) — clusters are the breakdown of that total, not extra on
  // top of it — so adding, removing or editing one keeps `r` in step by the same delta.
  const addBurstRow = i => mutSet(i, row => {
    const kind = entry.target?.intensifier?.type
    const restSec = kind === 'restpause' || kind === 'cluster' ? entry.target.intensifier.restSec : (S.restPauseSec || 15)
    if (isSideSet(row)) return addSideCluster(row, restSec)   // per side, each keeps its own r in step
    const clusters = clustersOf(row)
    const base = clusters.length ? clusters[clusters.length - 1].r : (row.r || 0)
    // One more mini-set of a cluster set is another chunk of the same size; a burst halves.
    const added = isClusterSet(row) ? (entry.target?.intensifier?.size || base || 1) : nextBurstReps(base)
    return { ...addCluster(row, { r: added, restSec }), r: (row.r || 0) + added }
  })
  // Per-side weight/reps/effort edits (issue #60): patch one side of a unilateral row, keeping
  // the row's aggregate (r/w/done/effort) in step via the model helper so every other reader
  // stays right. The done tick goes through onToggleSide → toggle() instead, so ticking a side
  // still fires the rest timer / auto-advance / workout-complete flow.
  const setSide = (i, side, field, v) => {
    if (field !== 'w') return mutSet(i, row => markWarmupEdited(setSideField(row, side, field, v), field))
    update(s => inEntryUnit(s, entryIdx, e => {
      const prev = e.sets[i]?.sides?.[side]?.w
      const row = setSideField(e.sets[i], side, field, v)
      row.sides[side].weightOrigin = WEIGHT_ORIGIN_MANUAL
      e.sets[i] = markWarmupEdited(row, field)
      e.sets = cascadeWeight(e.sets, i, v, side, e.target?.backoffStep, { prev })
      rerampOpen(s, e, i)
    }), true)
  }
  // Drop/burst edits accept an optional `side` ('L'|'R'): present for a per-side row (edits that
  // one limb's drop/burst), absent for a straight row (edits the row's own).
  const removeDrop = (i, di) => mutSet(i, row => isSideSet(row) ? removeSideDropAt(row, di) : removeDropAt(row, di))
  const removeCluster = (i, ci) => mutSet(i, row => {
    if (isSideSet(row)) return removeSideClusterAt(row, ci)
    const removed = clustersOf(row)[ci]?.r || 0
    return { ...removeClusterAt(row, ci), r: Math.max(0, (row.r || 0) - removed) }
  })
  const setDropField = (i, di, field, v, side) => mutSet(i, row =>
    isSideSet(row) ? setSideDropAt(row, side, di, { [field]: v }) : setDropAt(row, di, { [field]: v }))
  const setClusterField = (i, ci, v, side) => mutSet(i, row => {
    if (isSideSet(row)) return setSideClusterAt(row, side, ci, v)
    const delta = (Number(v) || 0) - (clustersOf(row)[ci]?.r || 0)
    return { ...setClusterAt(row, ci, { r: v }), r: Math.max(0, (row.r || 0) + delta) }
  })
  return { mutSet, liveRow, setPhaseAt, toggleFailureAt, setRestAt, setTempoAt, addDropRow, addBurstRow, setSide, removeDrop, removeCluster, setDropField, setClusterField }
}

export { setUI, useSetCompletion, exerciseRowActions }
