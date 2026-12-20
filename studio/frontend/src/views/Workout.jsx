import { Fragment, useEffect, useRef, useState } from 'react'
import { groupRoutines, folderOpen, setFolderOpen } from '../lib/routine-folders.js'
import SwipeCards from '../components/SwipeCards.jsx'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { askLayout, shouldAskLayout } from '../components/LayoutPick.jsx'
import { workoutControls } from '../lib/workout-controls.js'
import { useUI } from '../store/useUI.js'
import { exOr } from '../lib/exercises.js'
import { effectiveRoutines, effectiveRoutineIds, setsDoneActive, setUnitsTotal, supersetUnits, unitOf, modeOf, isBw, isPerSide, cascadeWeight, insertWarmupRow, barFloor, removeLastSet, pairAdjacent, unpairSuperset, sessionVolume } from '../lib/history.js'
import { fmtVol, exerciseNameText, fmtDate, todayISO, exCount, DAYN } from '../lib/format.js'
import { settleSpeed } from '../lib/distance.js'
import { inclineFrom, levelFrom } from '../lib/incline.js'
import { prepareAudio } from '../lib/sound.js'
import { pinState } from '../lib/queue.js'
import { t, exerciseNameFor, exerciseNameClass } from '../lib/i18n.js'
import { nameIn } from '../lib/a11y-name.js'
import { api, beacon } from '../lib/api.js'
import { nextUnfinishedUnit, stepUnitIndex, advanceAfterTimedRest } from '../lib/supersetFlow.js'
import WorkoutScrollAnchor from '../components/WorkoutScrollAnchor.jsx'
import WorkoutChips from '../components/WorkoutChips.jsx'
import { supersetMeta } from '../lib/superset-meta.js'
import { circuitOf } from '../lib/circuit.js'
import { circuitLine } from '../lib/circuit-copy.js'
import CircuitCard from '../components/CircuitCard.jsx'
import { useCircuit } from '../store/useCircuit.js'
import { SessionMapButton } from '../components/SessionMuscles.jsx'
import { fmtRest } from '../lib/duration.js'
import { startFlow, finishWorkout, exitWorkoutEdit, confirmSheet, sessionNoteSheet, swapActiveWorkoutExercise, finishWorkoutSheet, swapActiveWorkoutToBackup } from '../sheets.jsx'
import { afterScrollRestore } from '../components/Modals.jsx'
import Elapsed from '../components/Elapsed.jsx'
import LiveHeartRate from '../components/LiveHeartRate.jsx'
import LinkSign, { showLinkSign } from '../components/LinkSign.jsx'
import LiveCard from '../components/LiveCard.jsx'
import Icon from '../components/Icon.jsx'
import { Button } from '../components/ui.jsx'
import { defaultIncrement } from '../lib/progression.js'
import { routineChangesFromEntry, updateRoutineFromEntry, routineSlotIndex, ownWarmupsChange, keepOwnWarmups } from '../lib/routines.js'
import { ownRowsLine } from '../lib/warmup-ramp.js'
import { useCoachGate } from '../lib/use-coach-gate.js'
import { workoutCoachSheet } from '../components/WorkoutCoachSheet.jsx'
import { hasConsent } from '../lib/coach.js'
import { sessionNoProg, setSessionNoProg, setEntryNoProg } from '../lib/session-noprog.js'
import { glyphOf } from '../lib/glyphs.js'
import { isWarmupRow, isSideSet, makeSideSet, WEIGHT_ORIGIN_MANUAL, markWarmupEdited } from '../lib/workout-model.js'
import { canMoveActiveWorkoutUnit, moveActiveWorkoutUnit, canMoveActiveWorkoutEntry, moveActiveWorkoutEntry, moveActiveWorkoutUnitTo } from '../lib/active-workout-order.js'
import { useListReorder } from '../lib/use-list-reorder.js'
import { nextOpenSet, workoutKeyAction } from '../lib/workout-keys.js'
import FocusView from './FocusView.jsx'
import { startOrPreview } from '../components/StartSheets.jsx'
import { isPaused } from '../lib/workout-pause.js'
import { ownedWeightsFor } from '../lib/dumbbells.js'
import { exView, inEntryUnit } from '../lib/ex-unit.js'
import { isOn } from '../lib/modules.js'
import { rerampOpen, ExerciseBlock } from './ExerciseBlock.jsx'
import { deleteActiveSet, copyActiveSet, useSetCompletion } from './WorkoutSetActions.jsx'
import { workoutMenuActions } from './WorkoutMenus.jsx'
import { useWorkoutScroll } from './WorkoutScroll.jsx'

// How long after a key starts a hold the same key is not yet its "Done" (#133). A USB button
// that bounces, or a double press, sends two presses a moment apart: the first starts the hold,
// and the second logged it at one second.
const HOLD_KEY_GRACE_MS = 1500

/* ---------- start chooser (no active workout) ---------- */
// The routines not on today, under their folders the way Plan shows them (#1347): two "Leg Day"s
// in different blocks are told apart, and a folder folds away here as it does on Plan (the same
// remembered state, lib/routine-folders.js, so the Archive starts folded on both).
function OtherRoutines({ routines }) {
  const [openFolders, setOpenFolders] = useState({})
  const toggle = (f, open) => { setFolderOpen(f, open); setOpenFolders(o => ({ ...o, [f.toLowerCase()]: open })) }
  const rows = list => <div className="list">{list.map(r => <div key={r.id} className="item" onClick={() => startOrPreview([r.id])}>
    <span className="lrow-i"><Icon name={glyphOf(r.emoji)} /></span>
    <div className="grow"><div className="tt">{r.name}</div><div className="ss">{exCount(r.ex.length)}</div></div>
    <span className="tag acc">{t('Start')}</span></div>)}</div>
  return <><h4 className="sec">{t('Other routines')}</h4>
    {groupRoutines(routines).map(g => {
      if (!g.routines.length) return null
      if (!g.folder) return <Fragment key="loose">{rows(g.routines)}</Fragment>
      const open = openFolders[g.folder.toLowerCase()] ?? folderOpen(g.folder)
      return <div key={'f' + g.folder} className="plan-folder-sect" data-folder={g.folder}>
        <button type="button" className="plan-folder" aria-expanded={open} onClick={() => toggle(g.folder, !open)}>
          <Icon name="folder" /><span className="grow">{g.folder}</span><span className="n">{g.routines.length}</span>
          <Icon name="chevronRight" className="chev" />
        </button>
        {open && rows(g.routines)}
      </div>
    })}</>
}

function StartChooser() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const todayIds = effectiveRoutineIds(S, todayISO())
  const todayRoutines = effectiveRoutines(S, todayISO())
  const todayName = todayRoutines.map(r => r.name).join(' + ')
  const todayOvr = S.dayPlan[todayISO()] !== undefined && pinState(S, S.dayPlan[todayISO()], todayISO(), todayISO()) !== 'done' // a fulfilled pin is no override
  const idSet = new Set(todayIds)
  const others = S.routines.filter(r => !idSet.has(r.id))
  return <div className="narrow">
    <div className="hdr"><div><h1>{t('Start workout')}</h1><div className="sub">{t(DAYN[new Date().getDay()])} · {todayRoutines.length ? t('today is {0}', todayName) : t('rest day, but no one’s stopping you')}</div></div></div>
    {todayRoutines.length > 0 && <div className="card" style={{ borderColor: 'var(--acc)' }}>
      <h2 className="accent">{t("Today's plan")}{todayOvr ? ' · ' + t('rescheduled') : ''}</h2>
      <div className="row between" style={{ marginBottom: 12 }}>
        <div><div className="big">{todayName}</div><div className="muted small">{exCount(todayRoutines.reduce((n, r) => n + r.ex.length, 0))}</div></div>
        <span className="lrow-i" style={{ width: 38, height: 38, borderRadius: 9, fontSize: 'var(--fs-title2)' }}><Icon name={glyphOf(todayRoutines[0].emoji)} /></span>
      </div>
      <Button variant="primary" icon="play" onClick={() => startOrPreview(todayIds)}>{t('Start {0}', todayName)}</Button>
    </div>}
    {others.length > 0 && <OtherRoutines routines={others} />}
    <div style={{ height: 14 }} />
    <Button icon="shuffle" onClick={() => startFlow([])}>{t('Freestyle workout (pick as you go)')}</Button>
    {!S.routines.length && <><div style={{ height: 10 }} /><Button variant="primary" onClick={() => nav('/plan')}>{t('Build a plan first')}</Button></>}
  </div>
}

/* ---------- one exercise block (reps: weight×reps · time: a held duration · cardio: duration+speed) ---------- */
// `compact` shrinks the block for a superset member; `dense` (compact view) goes further and
// drops everything that is not a set you are logging — media, tag chips, the note lines, the
// "last time" recap and the progression line — leaving the name, the ⋯ menu, the one-line plan
// the rows are measured against, and the sets.
// Nothing dropped is lost: it is all still on the ⋯ menu, or one ⋮ switch back to list/cards.
// The pause between the left and the right side of one timed per-side set (owner's call): long
// enough to turn over, far shorter than the rest the set earns once both sides are held.
const SWITCH_SIDES_SEC = 10

function ActiveWorkout() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const tourSandbox = useStore(s => s.tourSandbox)
  const update = useStore(s => s.update)
  // Whether "Ask the Coach" is on the exercise menu (lib/use-coach-gate.js).
  const coachGate = useCoachGate()
  // Only what this screen shows of the two timers: the whole UI store here re-rendered every card
  // of the workout once a second while a rest or a hold counted down (`left` changes each tick).
  const liveRest = useUI(s => s.startRest)
  const stopRest = useUI(s => s.stopRest)
  const stopWork = useUI(s => s.stopWork)
  const working = useUI(s => !!s.work)
  const workKey = useUI(s => s.work?.endsAt)
  const timerKey = useUI(s => s.timer && `${s.timer.endsAt}:${s.timer.forIdx ?? ''}`)
  const readyRestEnds = useUI(s => (s.timer?.ready ? s.timer.endsAt : undefined))
  const A = S.active
  const editing = !!A.editingWorkoutId
  const paused = isPaused(A)
  // Paused here, by a reload of a paused workout or on another device (#976): the timers hold too.
  useEffect(() => { if (paused) useUI.getState().pauseAuto() }, [paused])
  // A past workout has no rest to time — the sets were done days ago. The work timer for
  // timed sets stays, since counting a hold is how its duration gets entered.
  const startRest = (A.backfill || editing) ? () => {} : liveRest
  const units = supersetUnits(A.entries)
  // A key per unit that survives a move (the list's reorder measures rows by it): its exercises'
  // ids, and a count when the same ones come twice.
  const unitKeys = (() => {
    const seen = new Map()
    return units.map(u => {
      const k = u.map(i => A.entries[i].occurrenceId || A.entries[i].id).join('+')
      const n = (seen.get(k) || 0) + 1
      seen.set(k, n)
      return n > 1 ? k + '#' + n : k
    })
  })()
  const cur = Number.isInteger(A.cur)
    ? Math.min(Math.max(A.cur, 0), Math.max(0, A.entries.length - 1))
    : 0
  const unit = A.entries.length ? unitOf(units, cur) : []
  const unitIdx = units.findIndex(u => u === unit)
  const isSuperset = unit.length > 1
  // Cards show one unit at a time with Prev/Next + swipe; list and compact stack every unit so
  // the whole session is visible and scrollable (Settings → During a workout → Workout view,
  // seeded onto s.active and overridable for this session from the header ⋮). compact is list
  // with the per-exercise media, tag chips, note lines, "last time" and progression line
  // stripped — just names, the one-line plan and set rows. Every set handler below is already entry-index
  // parameterised, so these only change what is rendered — completion, rest, top-weight and
  // auto-advance share one path. Unknown/absent values read as cards, keeping every
  // pre-existing profile (and a session started before this field) as it was.
  const requestedView = A.workoutView || S.workoutView
  const workoutView = ['list', 'compact', 'focus'].includes(requestedView) ? requestedView : 'cards'
  const listMode = workoutView === 'list' || workoutView === 'compact'
  const focusMode = workoutView === 'focus'
  const dense = workoutView === 'compact'
  // A superset's heading: its own name and rest between rounds when it has them (#292).
  const ssTitle = u => {
    const m = supersetMeta(A.entries, u, { onTarget: true })
    // A circuit says what it is: "Finisher · AMRAP · 12:00 on the clock" (lib/circuit.js).
    const circ = circuitOf(A.entries, u, { onTarget: true })
    if (circ) return m.name ? `${m.name} · ${circuitLine(circ)}` : circuitLine(circ)
    if (m.rest > 0) return t('{0} · back-to-back, {1} rest after each round', m.name || t('Superset'), fmtRest(m.rest))
    return m.name ? t('{0} · do these back-to-back, rest when done', m.name) : t('Superset · do these back-to-back, rest when done')
  }
  // Collapse finished exercises in the list (#241). The current unit stays open, superset
  // members included, until you move on (ticking its last set does that, see toggle); an empty
  // exercise or a half-done warm-up or side stays open too.
  // The session's own choice (the Layout menu) wins over the saved one (Settings → Workout), the
  // way the layout itself does, so someone who always wants it switches it on once.
  const collapseOn = listMode && !!(A.collapseCompleted ?? S.collapseCompleted)
  // Cards and Focus: Prev, Next and the swipe jump over finished exercises (#523).
  const skipDone = !listMode && S.skipCompleted === true
  // A routine that is one circuit and nothing else (Plan → routine → Routine type) opens on its
  // player, ready to start: that is the whole point of it. Once per workout, and only before any set.
  useEffect(() => {
    const live = useStore.getState().S.active
    if (!live || live.editingWorkoutId || live.backfill || circuitAutoOpened.has(live.id)) return
    const us = supersetUnits(live.entries || [])
    if (us.length !== 1 || !circuitOf(live.entries, us[0], { onTarget: true })) return
    if (live.entries.some(e => e.sets?.some(x => x.done))) return
    circuitAutoOpened.add(live.id)
    if (!useCircuit.getState().run) useCircuit.getState().openAt(us[0][0])
  }, [A.id])
  // Cards and Focus: when the rest after a timed exercise's last set runs out, the next exercise
  // comes up on its own (#532, lib/supersetFlow.js advanceAfterTimedRest), and after any exercise
  // unless Settings → Workout → "Next exercise when the rest ends" is off (#1017, on by default #1149). Once per rest.
  useEffect(() => {
    const readyRest = useUI.getState().timer
    if (readyRestEnds === undefined || !readyRest?.ready || listMode || editing) return
    const live = useStore.getState().S.active
    if (!live) return
    // #1017: with "Next exercise when the rest ends" on (the default since #1149), weighted work moves on too.
    const every = useStore.getState().S.autoNextExercise !== false
    const timed = idx => every || modeOf({ ...(live.entries[idx]?.target || {}), id: live.entries[idx]?.id }) === 'time'
    const to = advanceAfterTimedRest(live.entries, supersetUnits(live.entries), readyRest.forIdx, live.cur, timed)
    if (to != null) update(s => { if (s.active && s.active.cur === live.cur) s.active.cur = to })
  }, [readyRestEnds])
  // A finished unit you tapped open again to look at or fix (Discord: "minimize completed exercises
  // so I view only what I have yet to do"). This screen's own memory: a reload folds it back.
  // Keyed by index like the units, so a different number of exercises starts over.
  const [openedState, setOpenedState] = useState(() => ({ len: A.entries.length, keys: new Set() }))
  const opened = openedState.len === A.entries.length ? openedState.keys : new Set()
  const finished = u => u.every(idx => A.entries[idx].sets.length > 0 && A.entries[idx].sets.every(s => s.done))
  // A unit you opened stays open when it moves (hold-to-move): remembered by its exercises, not
  // its place, so the open state does not jump to whatever lands where it was (owner 2026-11-24).
  const keyOfUnit = new Map(units.map((u, k) => [u.join('-'), unitKeys[k]]))
  const openedHas = key => opened.has(keyOfUnit.get(key) ?? key)
  const collapsed = new Set(collapseOn ? units.filter(u =>
    !u.includes(cur) && !openedHas(u.join('-')) && finished(u),
  ).map(u => u.join('-')) : [])
  const setUnitOpen = (key, open) => setOpenedState(prev => {
    const keys = new Set(prev.len === A.entries.length ? prev.keys : [])
    const k = keyOfUnit.get(key) ?? key
    if (open) keys.add(k); else keys.delete(k)
    return { len: A.entries.length, keys }
  })
  const wc = workoutControls(S)
  // Superset flow: center the actionable row when completing a set moves to the partner or
  // back to the first exercise of the next round. Entry-bound maps keep repeated exercise IDs
  // distinct, while each rendered set index identifies the existing row within that entry.
  const { scrollToUnit, focusPointerEpoch, bindExRef, bindSetRef, progressHighWater, lastCur, listRef, hdrRef, visibleExercise, setVisibleExercise } = useWorkoutScroll({ S, update, A, cur, unit, isSuperset, workoutView, listMode, wc })

  const total = setUnitsTotal(A.entries)
  const done = setsDoneActive(A)
  // The volume so far (#774), in the header every layout shares. It shows from the first second
  // whenever the session holds something to weigh, so nothing moves when the first set is
  // ticked; runs, holds and bodyweight work alone have no tonnage to show.
  const vol = sessionVolume(A, S)
  const weighable = vol > 0 || A.entries.some(e => { const c = { ...(e.target || {}), id: e.id }; return modeOf(c) === 'reps' && !isBw(c) })

  // An exercise with a unit of its own (#657) is changed in that unit, as it is shown and typed:
  // a weight from its row, a cascade, an added set or warm-up, the watch's numbers.
  const mutEntry = (idx, fn) => update(s => { inEntryUnit(s, idx, fn) }, true)
  // Clearing an optional field drops the key rather than storing null, so a set only carries
  // what was actually logged — in the session, in history and in a backup.
  const setField = (idx, i, field, v) => mutEntry(idx, e => {
    const prev = e.sets[i]?.w
    if (v == null) delete e.sets[i][field]; else e.sets[i][field] = v
    // Typing a duration IS the new plan, the same way ticking the row ends it: a plan a displaced
    // hold put aside must not outrank what you just typed, or the field would read 45 and the ▶
    // would still hold the 30 the row was asking for before.
    if (field === 'sec') delete e.sets[i].planSec
    // A cardio row with a distance (#887): its speed follows the distance and the minutes.
    if (field === 'km' || (field === 'min' && Number(e.sets[i].km) > 0)) settleSpeed(e.sets[i])
    // Changing a work set's weight cascades to the following inherited work sets, so a correction
    // carries through without retyping every row while explicit manual exceptions stay put. A
    // warm-up edit stays on its own row, and the later rungs keep their ramp loads.
    if (field === 'w') {
      e.sets[i].weightOrigin = WEIGHT_ORIGIN_MANUAL
      // Only the later sets that still held this set's old weight follow (#1166): a pyramid's
      // or last time's per-set loads stay their own.
      e.sets = cascadeWeight(e.sets, i, v, undefined, e.target?.backoffStep, { prev })
      rerampOpen(useStore.getState().S, e, i)
    }
    // A warm-up you changed is yours from now on ("Your last session" carries it, #525).
    e.sets[i] = markWarmupEdited(e.sets[i], field)
  })
  const modeAt = idx => modeOf({ ...(A.entries[idx].target || {}), id: A.entries[idx].id })
  const addSet = idx => mutEntry(idx, e => {
    const l = e.sets[e.sets.length - 1]
    const m = modeOf({ ...(e.target || {}), id: e.id })
    if (m === 'cardio') e.sets.push({ min: l ? l.min : (e.target.min || 20), speed: l ? l.speed : (e.target.speed || 8), ...(Number(l?.km) > 0 ? { km: l.km } : {}), ...inclineFrom(l || e.target), ...levelFrom(l || e.target), done: false })
    else if (m === 'time') {
      const sec = l ? l.sec : (e.target.sec || 45)
      const w = l ? (l.w || 0) : (e.target.weight || 0)
      // A timed per-side exercise is planned in pairs (buildWorkSets), so one more "set" is one
      // more hold on each side, not a lone row an L/R count would fall out of sync with.
      if (isPerSide({ ...(e.target || {}), id: e.id })) e.sets.push({ sec, w, done: false, side: 'L' }, { sec, w, done: false, side: 'R' })
      else e.sets.push({ sec, w, done: false })
    }
    else {
      // An extra set past a pyramid copies the last one's target, Max included.
      const row = { w: l ? l.w : 0, r: l ? l.r : e.target.reps, done: false, ...(l && l.max ? { max: true } : {}) }
      // A unilateral exercise keeps adding per-side rows (issue #60): seed each side from the
      // previous set's own side when it had one, else split the row's total evenly.
      e.sets.push(isPerSide({ ...(e.target || {}), id: e.id })
        ? (l && isSideSet(l)
          ? makeSideSet({ w: l.sides.L.w, r: (l.sides.L.r || 0) * 2 })
          : makeSideSet(row))
        : row)
    }
  })
  const removeSet = idx => mutEntry(idx, e => { e.sets = removeLastSet(e.sets) })
  const addWarmup = idx => mutEntry(idx, e => {
    const m = modeOf({ ...(e.target || {}), id: e.id })
    const V = exView(S, e.id)
    // A warm-up of a dumbbell lift lands on a bell you own when the profile lists them (#376).
    const ramp = (m === 'reps' && ownedWeightsFor(V, { ...(e.target || {}), id: e.id })) || defaultIncrement(e.id, V.unit)
    const at = e.sets.findIndex(x => !isWarmupRow(x))
    e.sets = insertWarmupRow(e.sets, m, { ...(e.target || {}), id: e.id }, ramp, barFloor(V, e.id))
    // A warm-up added by hand is part of your setup, so the block keeps its length next time.
    const added = at === -1 ? e.sets.length - 1 : at
    e.sets[added] = markWarmupEdited(e.sets[added])
  })
  // The set-number menu's Remove and the swipe both go through deleteActiveSet, Undo and all.
  const removeSetAt = (idx, i) => deleteActiveSet(idx, i, { editing })
  const pairAt = (first, second) => update(s => {
    if (focusMode) focusPointerEpoch.current++
    s.active.entries = pairAdjacent(s.active.entries, first, second)
  })
  const unpairAt = idx => update(s => {
    if (focusMode) focusPointerEpoch.current++
    s.active.entries = unpairSuperset(s.active.entries, idx)
  })
  const onPairPrev = !isSuperset && cur > 0 ? () => pairAt(cur - 1, cur) : null
  const onPairNext = !isSuperset && cur < A.entries.length - 1 ? () => pairAt(cur, cur + 1) : null
  // `member`: the exercise ⋯ menu's move, which reorders a superset member inside its superset
  // (lib/active-workout-order.js moveActiveWorkoutEntry). The buttons below the exercise move the
  // whole unit. Both return the same index permutation, so everything below remaps the same way.
  const moveUnitAt = (at, direction, member = false) => {
    const ui = useUI.getState()
    const active = useStore.getState().S.active
    const canMove = member ? canMoveActiveWorkoutEntry : canMoveActiveWorkoutUnit
    if (ui.work || !canMove(active, at, direction)) return
    // Invalidate an old timed callback before indexes shift. A running rest is not cancelled:
    // it belongs to an exercise (timer.forIdx), and that exercise only changes position.
    ui.stopWork()
    focusPointerEpoch.current++
    update(s => { remapMoved(s, (member ? moveActiveWorkoutEntry : moveActiveWorkoutUnit)(s.active, at, direction)) }, true)
  }
  // What every move does after the entries changed places: per-index state follows its entry.
  const remapMoved = (s, moved) => {
    if (!moved) return
    // The marker follows its unit: the superset card's scroll must not read that as a move.
    lastCur.current = s.active.cur
    progressHighWater.current = moved.indices.map(index => progressHighWater.current[index])
    const rest = useUI.getState().timer
    if (rest && rest.forIdx != null) {
      const forIdx = moved.indices.indexOf(rest.forIdx)
      if (forIdx >= 0) useUI.setState({ timer: { ...rest, forIdx } })
    }
  }
  // The list layout's hold-to-move (lib/use-list-reorder.js, the same gesture as Plan, the
  // rotation and Customize): hold an exercise's header line, or press its grip, and drag the
  // whole exercise or superset to its new place (Discord 2026-11-21). `to` is the unit's index
  // after the move. Not while a timed set runs: it writes by index.
  const moveUnitTo = (fromUnit, toUnit) => {
    const ui = useUI.getState()
    const at = units[fromUnit]?.[0]
    if (ui.work || at == null) return
    ui.stopWork()
    focusPointerEpoch.current++
    update(s => { remapMoved(s, moveActiveWorkoutUnitTo(s.active, at, toUnit)) }, true)
  }
  const unitReorder = useListReorder(units.length, moveUnitTo)

  const moveCurrentUnit = direction => moveUnitAt(cur, direction)

  // "Don't count for progression" from an exercise's ⋯ menu (Discord, asierlama: an injury day).
  // It stamps the entry's `noProg`, the flag a deload routine freezes onto its entries: the saved
  // workout keeps it (finish-workout.js), and the next prescription and "last time" read past
  // this entry (history.js entryExcluded). This exercise, this session; the routine is untouched.
  // Unlike a deload's, its rows keep the prescription through any rebuild (builtOutOfProgression),
  // so switching it off again leaves the numbers this session should count at. Counting one
  // exercise again also ends "the whole workout" from the header ⋮ (lib/session-noprog.js).
  const setNoProg = (idx, on) => update(s => setEntryNoProg(s.active, idx, on))
  // A deload or rehab routine keeps its own exercises out (RoutineEdit). That is the routine's
  // setting, so its entries get the marker but no switch.
  const routineKeepsOut = e => !!e?.rid && S.routines.some(r => r.id === e.rid && r.excludeFromProgression === true)
  // The same for the whole session from the header ⋮ (Discord, asierlama: "exclude the current
  // workout" on an injury day): every exercise gets the marker, and one added later joins them.
  // Absent when a deload or rehab routine already keeps every exercise out, since nothing is left
  // for the switch to change. Off counts them all again, apart from those.
  const noProgSwitchable = !A.entries.length || A.entries.some(e => !routineKeepsOut(e))
  const toggleSessionNoProg = () => update(s => setSessionNoProg(s.active, !sessionNoProg(s.active), routineKeepsOut))
  // Warm-ups added in the session, and the rest or note edited on the exercise's settings sheet
  // from inside it, belong to this session only: the routine is the plan, and finishing never
  // edits it (lib/session-routines.js). This is the explicit way to keep them — an item in the
  // exercise's ⋯ menu, there only while the routine's slot says something else than the session
  // did. Sets, reps and weight are not part of it (routineChangesFromEntry).
  const restWord = v => (Number(v) > 0 ? fmtRest(v) : Number(v) < 0 ? t('No timer') : t('Default ({0})', fmtRest(S.restSec)))
  const routineUpdateFor = idx => {
    const entry = A.entries[idx]
    const routine = !editing && entry?.rid ? S.routines.find(r => r.id === entry.rid) : null
    const found = routine ? routineChangesFromEntry(routine, A.entries, idx, barFloor(S, entry.id)) : null
    if (!found) return null
    const activeId = A.id
    const entryId = entry.id
    return {
      // A rest reads as the wheel shows it: "3:00", and 0 (no rest of its own) as the default.
      sub: found.changes.map(c => c.key === 'note' ? t('Note')
        : c.key === 'warmupRows' ? t('Warm-ups') + ' → ' + ownRowsLine(c.to, t('Bar'))
        : c.key === 'warmupSets' ? t('Warm-up sets') + ' ' + c.from + ' → ' + c.to
        : t('Rest') + ' ' + restWord(c.from) + ' → ' + restWord(c.to)).join(' · '),
      run: () => confirmSheet({
        title: t('Update “{0}”?', routine.name),
        message: t('Copy this exercise’s warm-up sets, and the rest and note from its Exercise settings, into the routine. A note added for today stays with this workout. Your workout history is kept.'),
        confirmText: t('Update routine'),
        onConfirm: () => {
          let applied = null
          update(s => {
            // The sheet can outlive the workout, or the exercise at this index: fail closed.
            const target = s.routines.find(r => r.id === routine.id)
            if (!target || s.active?.id !== activeId || s.active.entries?.[idx]?.id !== entryId) return
            applied = updateRoutineFromEntry(target, s.active.entries, idx, barFloor(s, entryId))
          })
          if (applied) useUI.getState().toast(t('Routine updated'))
        },
      }),
    }
  }

  // "Keep these warm-ups" (#525): the rows on screen become the routine slot's own block, as a
  // share of today's first work weight. Only on a planned exercise with warm-ups to keep.
  const keepWarmupsFor = idx => {
    const entry = A.entries[idx]
    const routine = !editing && entry?.rid ? S.routines.find(r => r.id === entry.rid) : null
    if (!routine || !(entry.sets || []).some(isWarmupRow)) return null
    const at = routineSlotIndex(routine, A.entries, idx)
    if (at < 0) return null
    const rows = ownWarmupsChange(routine.ex[at], entry, barFloor(S, entry.id), { force: true })
    if (!rows) return null
    const activeId = A.id, entryId = entry.id
    return () => {
      let kept = false
      update(s => {
        const target = s.routines.find(r => r.id === routine.id)
        if (!target || s.active?.id !== activeId || s.active.entries?.[idx]?.id !== entryId) return
        const slot = target.ex[routineSlotIndex(target, s.active.entries, idx)]
        if (!slot) return
        keepOwnWarmups(slot, rows)
        kept = true
      })
      if (kept) useUI.getState().toast(t('Kept. Same warm-ups next time, scaled to your work weight.'))
    }
  }

  // One prop object per entry so the card and list layouts share the exact same wiring. The
  // exercise-level actions (swap, move, remove) address the entry itself, so the "more" menu of
  // a superset member acts on that member, not on whatever the marker happens to point at.
  const swapExercise = idx => {
    if (focusMode) focusPointerEpoch.current++
    // The Coach, for a machine that's taken (#1003): the same door as the ⋯ menu's Ask the Coach.
    const coachOk = coachGate.ok && hasConsent(S) && !editing && (A.entries[idx]?.sets || []).some(x => !isWarmupRow(x) && !x.done)
    if (coachOk) swapActiveWorkoutExercise(idx, { askCoach: () => workoutCoachSheet(idx, 'busy') })
    else swapActiveWorkoutExercise(idx)
  }
  const blockProps = idx => ({
    editing,
    onSwap: () => swapExercise(idx),
    onSwapBackup: id => {
      if (focusMode) focusPointerEpoch.current++
      swapActiveWorkoutToBackup(idx, id)
    },
    onMoveUp: () => moveUnitAt(idx, -1, true),
    onMoveDown: () => moveUnitAt(idx, 1, true),
    canMoveUp: canMoveActiveWorkoutEntry(A, idx, -1),
    canMoveDown: canMoveActiveWorkoutEntry(A, idx, 1),
    onRemoveExercise: () => confirmRemoveExercise(idx),
    busy: working,
    onToggle: (i, onFocusProgress) => checkedToggle(idx, i, undefined, { onFocusProgress }),
    onToggleSide: (i, side, onFocusProgress) => checkedToggle(idx, i, side, { onFocusProgress }),
    onField: (i, f, v) => setField(idx, i, f, v),
    onMutateSet: (i, fn) => mutEntry(idx, entry => { entry.sets[i] = fn(entry.sets[i]) }),
    onAddSet: () => addSet(idx),
    onRemoveSet: () => removeSet(idx),
    onAddWarmup: () => addWarmup(idx),
    onKeepWarmups: keepWarmupsFor(idx),
    // Only with the Coach set up and agreed to, live (not a past workout), and something left to do.
    onAskCoach: coachGate.ok && hasConsent(S) && !editing && (A.entries[idx]?.sets || []).some(x => !isWarmupRow(x) && !x.done)
      ? () => workoutCoachSheet(idx) : null,
    onRemoveSetAt: i => removeSetAt(idx, i),
    onCopySetAt: i => copyActiveSet(idx, i),
    onStartTimed: (i, onFocusProgress) => startTimed(idx, i, onFocusProgress),
    onProgressionSettings: editing ? null : () => openProgressionSettings(idx),
    onRest: editing ? null : () => openExerciseRest(idx),
    onNoProg: routineKeepsOut(A.entries[idx]) ? null : on => setNoProg(idx, on),
    routineUpdate: routineUpdateFor(idx),
  })
  const selectFocusEntry = idx => update(s => { if (s.active) s.active.cur = idx })
  const advanceFocusUnit = () => update(s => {
    if (!s.active) return
    const next = nextUnfinishedUnit(s.active.entries, supersetUnits(s.active.entries), s.active.cur)
    if (next) s.active.cur = next[0]
  })
  const navigateUnit = direction => {
    const targetFor = active => {
      if (!active || !Array.isArray(active.entries) || !Number.isInteger(active.cur)) return null
      if (active.cur < 0 || active.cur >= active.entries.length) return null
      const freshUnits = supersetUnits(active.entries)
      const freshUnitIdx = freshUnits.findIndex(candidate => candidate.includes(active.cur))
      // Cards and Focus may jump over finished exercises (Settings, "Skip completed exercises").
      return freshUnitIdx < 0 ? null : freshUnits[stepUnitIndex(active.entries, freshUnits, freshUnitIdx, direction, skipDone)]?.[0] ?? null
    }
    if (targetFor(useStore.getState().S.active) == null) return
    update(s => {
      const target = targetFor(s.active)
      if (target != null) s.active.cur = target
    })
  }
  // List mode shows every unit at once, so the "current" exercise is chosen by tapping
  // "Set current" on its header instead of Prev/Next. The bottom Move/Swap/Remove actions
  // keep operating on it, and completing sets still advances it on its own.
  // The tap only moves the mark: the layout stays the one you picked (#641). It used to go back
  // to cards when the list was picked for this session only (#260), and people who chose the list
  // from the ⋮ menu read that as the app throwing their choice away. Cards are one tap away in
  // that same menu.
  const focusUnit = firstIdx => update(s => {
    if (!s.active) return
    s.active.cur = firstIdx
  })
  // The header ⋮ re-lays-out the running session without touching the saved default
  // (Settings → During a workout → Workout view). It writes s.active.workoutView, which the
  // render above prefers over S.workoutView.
  const { addExercise, discardNow, discardWorkout, gymSwitchable, sessionPin, gymShown, MiXitMenu, togglePause, openViewMenu, openExerciseRest, openProgressionSettings, confirmRemoveExercise, removeExerciseSheet } = workoutMenuActions({ nav, S, update, stopRest, stopWork, A, editing, paused, cur, unit, workoutView, listMode, focusMode, collapseOn, focusPointerEpoch, progressHighWater, noProgSwitchable, toggleSessionNoProg })

  // A timed set is held, not typed. The work timer records what was actually held — an early
  // finish logs 0:38 of a 0:45 target rather than crediting the full prescription — and then
  // checks the set off through the normal path, so rest, supersets and the finish prompt all
  // behave exactly as they do for a reps set.
  // `startedAt`/`auto`: a hold the chain started by itself when its count-in ended (lib/auto-holds.js).
  const { startTimed, checkedToggle, revealCur } = useSetCompletion({ S, update, stopRest, A, editing, startRest, units, collapseOn, progressHighWater, mutEntry, setField, modeAt, addSet, discardNow, discardWorkout, togglePause, })

  // After the finished exercise folded away (toggle, above): the new current one is the next thing
  // to do, so if it now sits under the header or low on the screen with little more than its title
  // showing, it glides up under the header. Where it is already in reach the page stays put. Run
  // after a closing sheet has put the page back (the effort picker ticks the set as it closes).
  useEffect(() => {
    if (!revealCur.current) return
    revealCur.current = false
    if (!listMode) return
    return afterScrollRestore(() => {
      const el = listRef.current?.querySelector('.wl-unit.cur')
      if (!el || typeof el.getBoundingClientRect !== 'function') return
      const top = el.getBoundingClientRect().top
      const under = hdrRef.current?.getBoundingClientRect?.().bottom || 0
      const screen = window.innerHeight || 0
      if (!screen || (top >= under && top <= screen * 0.55)) return
      scrollToUnit(el, true)
    })
  }, [cur])
  // A tap on a chip at the top (#323). Cards and Focus show one unit, so the chip makes it the one
  // on screen: the marker moves because you asked it to, never on its own. The list already shows
  // every unit, so there the chip scrolls to it and lights up, and "Current" stays where it was,
  // the same as scrolling there by hand; the frame wait is the one opening the list uses (above).
  const pickChip = chip => {
    if (listMode) {
      setVisibleExercise(chip.unit[0])
      // A folded unit opens as you jump to it: you tapped it to see it.
      if (collapsed.has(chip.key)) setUnitOpen(chip.key, true)
      const go = () => scrollToUnit(listRef.current?.querySelector(`.wl-unit[data-unit-key="${chip.key}"]`), true)
      if (window.requestAnimationFrame) window.requestAnimationFrame(go)
      else window.setTimeout(go, 0)
      return
    }
    if (chip.unit.includes(cur)) return
    update(s => { if (s.active) s.active.cur = chip.unit[0] })
  }
  // What the session hits so far (#670). It rides at the end of the chip row, which is taller
  // than it and scrolls sideways anyway, so it costs no height; the header bar has no width to
  // spare on a phone (a second line under the name). With the chips off it sits in the header.
  const sessionMap = wc.muscleMap ? <SessionMapButton entries={A.entries} body={S.body} /> : null
  const chipRow = wc.exerciseChips && A.entries.length > 0
    ? <div className="wchips-row"><WorkoutChips entries={A.entries} cur={listMode ? visibleExercise : cur} onPick={pickChip} />{sessionMap}</div>
    : null

  // Hardware keys (issue #133, lib/workout-keys.js): Space or Enter ticks the next set, ← and →
  // switch exercise. The listener is added once and calls the handler of the latest render, so
  // toggle() and navigateUnit() always see the session as it is now.
  const tabbed = useRef(false)
  const onKey = useRef(null)
  // In the list the "current" exercise can be off screen. A key that moves it brings it into
  // view the way opening the list does; ticking and tapping never scroll it (see above).
  const showCurrent = () => {
    if (!listMode) return
    const scroll = () => scrollToUnit(listRef.current?.querySelector('.wl-unit.cur'))
    // After the render that moves the marker, as the effect above waits for its frame.
    if (window.requestAnimationFrame) window.requestAnimationFrame(scroll)
    else window.setTimeout(scroll, 0)
  }
  const tickNext = () => {
    // A hold being timed: the key is its "Done", which logs what was actually held, once the
    // hold has run past its first moments (HOLD_KEY_GRACE_MS).
    const work = useUI.getState().work
    if (work) {
      if (Date.now() - (work.endsAt - work.total * 1000) >= HOLD_KEY_GRACE_MS) useUI.getState().finishWorkEarly()
      return true
    }
    const fresh = useStore.getState().S.active
    const next = nextOpenSet(fresh?.entries, fresh?.cur)
    if (!next) return true
    // The exercise on screen is finished: this press brings up the next one, and the one after
    // ticks its set. A key never logs a set for an exercise that was not in front of you.
    if (!next.current) { focusUnit(next.idx); showCurrent(); return true }
    // A timed set is started rather than ticked, as its play button does; the timer ticks it.
    if (!next.side && modeAt(next.idx) === 'time') startTimed(next.idx, next.i)
    else checkedToggle(next.idx, next.i, next.side)
    return true
  }
  onKey.current = event => {
    // A sheet on top owns the keyboard (Escape closes it, Enter confirms in it).
    if (useUI.getState().sheets.length) return false
    const action = workoutKeyAction(event, { tabbed: tabbed.current, rtl: document.documentElement.dir === 'rtl' })
    if (!action) return false
    event.preventDefault()
    if (action !== 'tick') { navigateUnit(action === 'next' ? 1 : -1); showCurrent(); return true }
    return tickNext()
  }
  useEffect(() => {
    // A Space that ticked must not also press the button a click left focus on. Preventing the
    // keydown is enough for Chrome; Firefox presses a button on the keyup, so that goes too.
    let spaceTaken = false
    const down = event => {
      if (event.key === 'Tab') { tabbed.current = true; return }
      const taken = onKey.current?.(event) === true
      if (event.key === ' ') spaceTaken = taken
    }
    const up = event => { if (event.key === ' ' && spaceTaken) { spaceTaken = false; event.preventDefault() } }
    const pointer = () => { tabbed.current = false }
    document.addEventListener('keydown', down)
    document.addEventListener('keyup', up)
    document.addEventListener('pointerdown', pointer, true)
    return () => {
      document.removeEventListener('keydown', down)
      document.removeEventListener('keyup', up)
      document.removeEventListener('pointerdown', pointer, true)
    }
  }, [])

  // A new profile's first workout asks once: one exercise per page, or the whole list.
  useEffect(() => {
    const st = useStore.getState()
    if (shouldAskLayout(st.S, { sandbox: !!st.tourSandbox, editing: !!editing })) askLayout()
  }, [])

  // Pause workout reminders while a signed-in athlete is training.
  useEffect(() => {
    // The tour's practice workout is nobody's training: the dashboard never hears of it.
    if (!useStore.getState().user || editing || useStore.getState().tourSandbox) return
    let stopped = false
    const ping = active => {
      const A2 = useStore.getState().S.active
      if (!A2) return
      api('/api/activity', { method: 'POST', body: JSON.stringify({ active }) }).catch(() => {})
    }
    // The cleanup below runs on in-app navigation only. A closed tab, or a home-screen app swiped
    // away or killed by the phone, unmounts nothing, so "training now" kept the athlete until the
    // server's presence expiry, 70 s after they had gone. So the page going away sends the "left"
    // signal itself, and says why: `closed` on pagehide, which the server acts on at once, and
    // `hidden` on visibilitychange, because iOS kills a hidden home-screen app without a pagehide.
    // The server keeps a `hidden` athlete listed for 45 s and a heartbeat cancels it, so a hidden
    // page that keeps running (a phone locked between sets) goes on heartbeating and never blinks
    // off the list; an iOS app swiped away sends nothing after `hidden` and is gone in 45 s. Each
    // is sent once per hide, re-armed by a heartbeat; the pagehide of a close that went hidden
    // first still sends `closed`, and nothing follows `closed`. A page shown again heartbeats at once.
    let sent = null
    const live = () => { sent = null; ping(true) }
    const leave = reason => {
      if (sent === 'closed' || sent === reason) return
      sent = reason; beacon('/api/activity', { active: false, reason })
    }
    const onVisibility = () => { if (document.visibilityState === 'hidden') leave('hidden'); else if (sent && !stopped) live() }
    const onHide = () => leave('closed')
    const onShow = e => { if (e.persisted && sent && !stopped) live() }
    live()
    const iv = setInterval(() => { if (!stopped) live() }, 20000)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onHide)
    window.addEventListener('pageshow', onShow)
    return () => {
      stopped = true; clearInterval(iv)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onHide)
      window.removeEventListener('pageshow', onShow)
      // best-effort "left" signal: the beacon survives a tab close, fetch covers in-app nav
      beacon('/api/activity', { active: false, reason: 'navigated' })
      api('/api/activity', { method: 'POST', body: JSON.stringify({ active: false, reason: 'navigated' }) }).catch(() => {})
    }
  }, [])

  return <WorkoutScrollAnchor enabled={collapseOn} collapsed={[...collapsed].join(',')}>
    {/* In list mode the whole session scrolls under the header, so the header (name, clock,
        set counter, discard/finish, progress) stays pinned — the one thing you want in view
        while you are somewhere in the middle of a long stack. Cards mode never scrolls far. */}
    <div className={'whdr' + (listMode ? ' stick' : '')} ref={hdrRef}>
    {/* In season, a corner web under the header's own buttons (components/Seasonal.jsx). */}
    {/* ⌄ leaves the screen and keeps the session running (the tab bar's Resume brings it back);
        in the editor of a saved workout it is the ✕ that closes the editor. Finish is a labelled pill
        rather than a check that looked like a set tick: it opens the Finish sheet (Finish and save,
        Discard, the only way to discard, #751), the editor's Save saves at once. */}
    <div className="hdr whdr-bar">
      {editing
        ? <button className="iconbtn" aria-label={t('Close editor')} title={t('Close editor')} onClick={() => exitWorkoutEdit()}><Icon name="xmark" /></button>
        : <button className="iconbtn" aria-label={t('Minimize')} title={t('Minimize')} onClick={() => nav('/home')}><Icon name="chevronDown" /></button>}
      <div className="whdr-mid"><div className="whdr-name"><span className="whdr-title">{A.name}</span></div><div className="sub">{(A.backfill || editing) ? fmtDate(A.d, true) : <>{paused && <span className="whdr-paused">{t('Paused')} </span>}<Elapsed start={A.start} pausedAt={A.pausedAt} /></>} · {t('{0} sets', done + '/' + total)}{!(A.backfill || editing) && isOn(S, 'health') && <LiveHeartRate />}</div>{gymShown && (gymSwitchable
        ? <button type="button" className="whdr-gym" onClick={MiXitMenu} aria-label={t('Gym: {0}', gymShown)}><Icon name="house" />{gymShown}</button>
        : <span className="whdr-gym"><Icon name="house" />{gymShown}</span>)}</div>
      {!chipRow && sessionMap}
      {showLinkSign(A, editing, tourSandbox) && <LinkSign />}
      <button className="iconbtn" data-tour="workout-more" aria-label={t('Workout options')} title={t('Workout options')} onClick={openViewMenu}><Icon name="more" /></button>
      <button className="btn primary pill whdr-finish" data-tour="finish" aria-label={editing ? t('Save changes') : undefined}
        onClick={() => (editing ? finishWorkout() : finishWorkoutSheet({ onDiscard: discardWorkout }))}>{editing ? t('Save') : t('Finish')}</button>
    </div>
    {/* The volume so far rides at the end of the progress bar (#774): one line that never wraps,
        so a growing number cannot reflow the header the way a third item in the line above did
        on a 320 px phone. */}
    {weighable
      ? <div className="wprog-row"><div className="wprog"><i style={{ width: (total ? done / total * 100 : 0) + '%' }} /></div>
        <span className="wvol" data-session-volume>{fmtVol(vol, S.unit)}</span></div>
      : <div className="wprog"><i style={{ width: (total ? done / total * 100 : 0) + '%' }} /></div>}
    {/* In the list the chips ride in the pinned header, so any exercise is one tap away from
        anywhere in a long stack. */}
    {listMode && chipRow}
    </div>
    {/* Paused (#976): said plainly, with the one thing to do about it. Set a set done and it resumes too. */}
    {paused && <div className="wpause" role="status">
      <span className="wpause-i" aria-hidden="true"><Icon name="pause" /></span>
      <div className="wpause-m"><div className="wpause-t">{t('Workout paused')}</div>
        <div className="small muted">{t('The clock and the rest wait for you.')}</div></div>
      <Button variant="primary" size="sm" icon="play" onClick={togglePause} style={{ width: 'auto', flex: 'none' }}>{t('Resume')}</Button>
    </div>}
    {/* The live widget's card, as Settings > Workout > Live widget has it for "In the app". */}
    <LiveCard />
    {editing && <p className="muted small">{t('Editing a saved workout. Date and duration stay unchanged.')}</p>}
    {A.backfill && <div className="muted small" style={{ marginBottom: 8 }}>{t('Logging a past workout, so no rest timers.')}</div>}
    {/* A note pinned at this gym for every workout here (journal → Pin at a gym): the locker code, "squat rack 3 wobbles". */}
    {sessionPin && <div className="exnote gym-pin wk-gym-pin" role="note"><Icon name="mapPin" style={{ fontSize: 'var(--fs-footnote)', marginInlineEnd: 5, verticalAlign: '-2px' }} />
      <b>{sessionPin.gym.name || t('My gym')}:</b> {sessionPin.text}</div>}

    {A.entries.length ? (listMode ? (
      <div className="workout-list" data-testid="workout-list" ref={el => { listRef.current = el; unitReorder.listRef.current = el }}>
        {units.map((u, ui) => {
          const multi = u.length > 1
          const unitName = u.map(idx => exerciseNameText(exOr(A.entries[idx].id))).join(' + ')
          const isCur = u.includes(cur)
          const isCollapsed = collapsed.has(u.join('-'))
          // Finished and tapped open again: it says it can fold back, and does on a tap.
          const reopened = collapseOn && !isCur && !isCollapsed && openedHas(u.join('-')) && finished(u)
          return <section key={unitKeys[ui]} className={'wl-unit' + (isCur ? ' cur' : '')} data-exidx={u[0]} data-unit-key={u.join('-')}
            data-reorder-row data-reorder-key={unitKeys[ui]} style={unitReorder.rowStyle(ui)}>
            <div className="wl-hd" {...(working ? {} : unitReorder.press(ui))}>
              <span className="row" style={{ gap: 4 }}>
                {units.length > 1 && !working && <button type="button" className="reorder-grip" aria-label={t('Move {0}', unitName)} title={t('Drag to reorder')} {...unitReorder.handle(ui)}>
                  <Icon name="grip" />
                </button>}
                <span className="muted small">{multi ? t('Superset {0} / {1}', ui + 1, units.length) : t('Exercise {0} / {1}', ui + 1, units.length)}</span>
              </span>
              <span className="row" style={{ gap: 6 }}>
                {/* One of each per exercise down the list, so each says which (P4): "Exercise 2 / 5: Set current". */}
                {reopened && <button className="chip" aria-expanded="true" aria-controls={'workout-unit-' + u.join('-')}
                  aria-label={nameIn(multi ? t('Superset {0} / {1}', ui + 1, units.length) : t('Exercise {0} / {1}', ui + 1, units.length), t('Fold away'))}
                  onClick={() => setUnitOpen(u.join('-'), false)}>{t('Fold away')}</button>}
                {isCur
                  ? <span className="tag acc">{t('Current')}</span>
                  : <button className="chip" aria-label={nameIn(multi ? t('Superset {0} / {1}', ui + 1, units.length) : t('Exercise {0} / {1}', ui + 1, units.length), t('Set current'))}
                    onClick={() => focusUnit(u[0])}>{t('Set current')}</button>}
              </span>
            </div>
            <div id={'workout-unit-' + u.join('-')}>
            {!isCollapsed && <CircuitCard unit={u} />}
            {/* One line per exercise, and the line is the way back in: a tap opens the sets again
                to fix a number, without making it the current exercise. */}
            {isCollapsed ? <button type="button" className="wl-summary" aria-expanded="false" title={t('Show the sets')}
              onClick={() => setUnitOpen(u.join('-'), true)}>
              {u.map(idx => <span key={idx} className="row between" style={{ gap: 8 }}>
                <span className={exerciseNameClass(exOr(A.entries[idx].id))} style={{ fontWeight: 600 }}>{exerciseNameFor(exOr(A.entries[idx].id))}</span>
                <span className="tag acc nocap"><Icon name="check" />{t('{0} sets', A.entries[idx].sets.length)}</span>
              </span>)}
            </button> : multi ? (
              <div className="ss-card">
                <div className="ss-hd" style={{ justifyContent: 'space-between' }}>
                  <span className="row" style={{ gap: 5 }}><Icon name="link" />{ssTitle(u)}</span>
                  <Button size="xs" variant="ghost" icon="link" title={t('Unpair')} aria-label={nameIn(t('Superset {0} / {1}', ui + 1, units.length), t('Unpair'))} onClick={() => unpairAt(u[0])}>{t('Unpair')}</Button>
                </div>
                {u.map((idx, k) => {
                  const entry = A.entries[idx]
                  return <div key={idx} ref={el => bindExRef(entry, el)} className="ss-ex" data-exidx={idx}>
                    {k > 0 && <div className="ss-amp">+</div>}
                    <ExerciseBlock entryIdx={idx} compact dense={dense} onSetRowRef={(setIdx, el) => bindSetRef(entry, setIdx, el)}
                      {...blockProps(idx)} />
                  </div>
                })}
              </div>
            ) : (
              <ExerciseBlock entryIdx={u[0]} dense={dense} listed
                onPairPrev={u[0] > 0 ? () => pairAt(u[0] - 1, u[0]) : null}
                onPairNext={u[0] < A.entries.length - 1 ? () => pairAt(u[0], u[0] + 1) : null}
                {...blockProps(u[0])} />
            )}
            </div>
          </section>
        })}
      </div>
    ) : <>
      {/* The chips stand in for "Exercise 2 / 5": the number is on the current chip, and the
          others say what is done and what is waiting (#323). */}
      {chipRow || <div className="muted small" style={{ marginBottom: 6 }}>{isSuperset ? t('Superset {0} / {1}', unitIdx + 1, units.length) : t('Exercise {0} / {1}', unitIdx + 1, units.length)}</div>}
      {/* A circuit's clock: one tap opens the full-screen player (components/CircuitPlayer.jsx). */}
      <CircuitCard unit={unit} />
      <SwipeCards index={unitIdx} count={units.length} revision={A}
        timerKey={timerKey} workKey={workKey}
        onNavigate={navigateUnit} renderPreview={direction => {
          // The card slid in shows what the card itself will: in the editor, no hold to start
          // and no plates to load; in a session, the progression line, or the card grows by it
          // the moment it lands. It gets the card's own wiring for that — the preview is inert,
          // so none of it can be pressed. That includes a superset's header with its Unpair, and a
          // lone exercise's "Make superset" buttons when Settings shows them: without them the
          // header's words moved over, or the card grew by a row, as it landed.
          const adjacent = units[stepUnitIndex(A.entries, units, unitIdx, direction, skipDone)] || []
          if (!adjacent.length) return null
          return adjacent.length > 1 ? (
            <div className="ss-card">
              <div className="ss-hd" style={{ justifyContent: 'space-between' }}>
                <span className="row" style={{ gap: 5 }}><Icon name="link" />{ssTitle(adjacent)}</span>
                <Button size="xs" variant="ghost" icon="link" title={t('Unpair')} onClick={() => unpairAt(adjacent[0])}>{t('Unpair')}</Button>
              </div>
              {adjacent.map((idx, k) => <div key={idx} className="ss-ex" data-exidx={idx}>
                {k > 0 && <div className="ss-amp">+</div>}
                <ExerciseBlock entryIdx={idx} compact {...blockProps(idx)} />
              </div>)}
            </div>
          ) : <ExerciseBlock entryIdx={adjacent[0]}
            onPairPrev={adjacent[0] > 0 ? () => pairAt(adjacent[0] - 1, adjacent[0]) : null}
            onPairNext={adjacent[0] < A.entries.length - 1 ? () => pairAt(adjacent[0], adjacent[0] + 1) : null}
            {...blockProps(adjacent[0])} />
        }}>
      {focusMode ? (
        <FocusView entryIdx={cur} unit={unit}
          onSelectEntry={selectFocusEntry} onAdvanceUnit={advanceFocusUnit} pointerEpoch={focusPointerEpoch.current}
          onPairPrev={onPairPrev} onPairNext={onPairNext} onUnpair={() => unpairAt(cur)}
          {...blockProps(cur)} />
      ) : isSuperset ? (
        <div className="ss-card">
          <div className="ss-hd" style={{ justifyContent: 'space-between' }}>
            <span className="row" style={{ gap: 5 }}><Icon name="link" />{ssTitle(unit)}</span>
            <Button size="xs" variant="ghost" icon="link" title={t('Unpair')} onClick={() => unpairAt(cur)}>{t('Unpair')}</Button>
          </div>
          {unit.map((idx, k) => {
            const entry = A.entries[idx]
            return <div key={idx} ref={el => bindExRef(entry, el)} className="ss-ex" data-exidx={idx}>
              {k > 0 && <div className="ss-amp">+</div>}
              <ExerciseBlock entryIdx={idx} compact onSetRowRef={(setIdx, el) => bindSetRef(entry, setIdx, el)}
                {...blockProps(idx)} />
            </div>
          })}
        </div>
      ) : (
        <ExerciseBlock entryIdx={cur} onPairPrev={onPairPrev} onPairNext={onPairNext} {...blockProps(cur)} />
      )}
      </SwipeCards>
    </>) : <div className="empty"><div className="ico"><Icon name="shuffle" /></div>{t('Freestyle workout. Add your first exercise and off you go.')}</div>}

    <div style={{ height: 12 }} />
    {!listMode && <div className="row">
      <Button icon="chevronLeft" disabled={unitIdx <= 0} onClick={() => navigateUnit(-1)}>{t('Prev')}</Button>
      <Button trailingIcon="chevronRight" disabled={unitIdx < 0 || unitIdx >= units.length - 1} onClick={() => navigateUnit(1)}>{t('Next')}</Button>
    </div>}
    {!listMode && <div style={{ height: 10 }} />}
    {wc.exerciseButtons && listMode && A.entries.length > 0 && <div className="muted small" style={{ marginBottom: 6 }}>{t('Move, swap and remove below act on the exercise marked {0}.', t('Current'))}</div>}
    {/* The end of the workout (redesign 1.4.5, P3): adding an exercise and the session's note are
        one inset list of two rows, not two centred text buttons 40px apart, so the finish button
        under them is the one thing that stands out. Wrapping up is when you know how the session
        went, so the note sits here with the finish rather than in the header. */}
    <div className="sect-b wk-end">
      <button type="button" className="lrow tap wk-end-row acc" onClick={addExercise}>
        <Icon name="plusCircle" className="wk-end-i" />
        <span className="lrow-m"><span className="lrow-t">{t('Add exercise')}</span></span>
      </button>
      <button type="button" className={'lrow tap wk-end-row' + (A.note ? ' has-note' : '')} onClick={sessionNoteSheet}>
        <Icon name="note" className="wk-end-i" />
        <span className="lrow-m">
          <span className="lrow-t">{A.note ? t('Edit session note') : t('Add session note')}</span>
          {A.note && <span className="lrow-s wk-end-note">{A.note}</span>}
        </span>
        <Icon name="chevronRight" className="lrow-c" />
      </button>
    </div>
    {wc.exerciseButtons && A.entries.length > 0 && <>
      <div style={{ height: 6 }} />
      <div className="row">
        <Button size="sm" icon="chevronUp" aria-label={t('Move up')}
          disabled={working || !canMoveActiveWorkoutUnit(A, cur, -1)} onClick={() => moveCurrentUnit(-1)}>{t('Move up')}</Button>
        <Button size="sm" trailingIcon="chevronDown" aria-label={t('Move down')}
          disabled={working || !canMoveActiveWorkoutUnit(A, cur, 1)} onClick={() => moveCurrentUnit(1)}>{t('Move down')}</Button>
      </div>
      <div style={{ height: 6 }} />
      <div style={{ display: 'flex', justifyContent: 'center' }}>
        <Button size="sm" icon="swap" aria-label={t('Swap exercise')} disabled={working}
          onClick={() => swapExercise(cur)}>{t('Swap exercise')}</Button>
      </div>
      <div style={{ height: 6 }} />
      <div style={{ display: 'flex', justifyContent: 'center' }}>
        <Button size="sm" icon="minus" style={{ color: 'var(--red)' }} disabled={working} onClick={removeExerciseSheet}>{t('Remove exercise')}</Button>
      </div>
    </>}
    <div style={{ height: 16 }} />
    {/* Finish is a full-width primary button once every set is done; before that it is the quiet
        "Finish workout early" line, since the header's Finish already covers the early way out. */}
    {(() => {
      const exDone = A.entries.filter(e => e.sets.length && e.sets.every(s => s.done)).length
      const allDone = A.entries.length > 0 && exDone === A.entries.length
      return <button className={allDone ? 'btn primary' : 'btn ghost dim'} onClick={finishWorkout}>
        {editing ? t('Save changes') : allDone ? t('Finish workout') : t('Finish workout early · {0} exercises', exDone + '/' + A.entries.length)}
      </button>
    })()}
    <div className="workout-end-spacer" />
  </WorkoutScrollAnchor>
}

// Workouts whose circuit player already opened by itself (ActiveWorkout), so closing it sticks.
const circuitAutoOpened = new Set()

// The swipe hint's quiet moment (see the hint in the screen below): the last touch anywhere.
export const HINT_DELAY_MS = 600
export const HINT_QUIET_MS = 2500
let lastTouchAt = 0
if (typeof document !== 'undefined') document.addEventListener('pointerdown', () => { lastTouchAt = Date.now() }, true)
// Test seam: a fresh launch, nobody has touched anything yet.
export function _resetHintQuiet() { lastTouchAt = 0 }

export default function Workout() {
  const active = useStore(s => s.S.active)
  const sounds = useStore(s => !!s.S.sound)
  // The audio context is made while the phone is idle, not inside the first set's tap.
  useEffect(() => { if (active) prepareAudio(sounds) }, [!!active, sounds]) // eslint-disable-line react-hooks/exhaustive-deps
  return active ? <ActiveWorkout /> : <StartChooser />
}

export { SWITCH_SIDES_SEC, lastTouchAt }

export { setNumberAt, deleteActiveSet, undoDeleteSet, copyActiveSet, removeActiveExercise } from './WorkoutSetActions.jsx'
