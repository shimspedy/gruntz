import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { exOr } from '../lib/exercises.js'
import { freestyleConfig, pickedExerciseConfig, supersetUnits } from '../lib/history.js'
import { exerciseNameText } from '../lib/format.js'
import { t, exerciseNameFor, exerciseNameClass } from '../lib/i18n.js'
import { insertionIndexAfterCurrentUnit, ownExerciseRest } from '../lib/supersetFlow.js'
import { workoutSettingsSheet } from '../components/WorkoutSettingsSheet.jsx'
import { durationSheet } from '../components/DurationWheel.jsx'
import { REST_MAX, fmtRest, restWheelValue } from '../lib/duration.js'
import { exercisePicker, exConfigSheet, workoutCompleteSheet, confirmSheet, sessionNoteSheet, renameWorkoutSheet, menuSheet, addRoutineToSessionSheet } from '../sheets.jsx'
import Icon from '../components/Icon.jsx'
import { buildPlannedEntry, buildSessionEntry, plannedConfigOf, builtOutOfProgression } from '../lib/session-start.js'
import { sessionNoProg, joinSessionNoProg } from '../lib/session-noprog.js'
import { markAllSetsDone, sessionHistory } from '../lib/backfill.js'
import { markDiscarded } from '../lib/watch-sync.js'
import { isWarmupRow } from '../lib/workout-model.js'
import { isPaused, canPause, pauseWorkout, resumeWorkout } from '../lib/workout-pause.js'
import { sessionGymView, gymsOf, activeGym, gymLabel, switchGym, reRoundOpenSets } from '../lib/gym-inventory.js'
import { gymNoteFor } from '../lib/journal.js'
import { removeActiveExercise } from './WorkoutSetActions.jsx'

function workoutMenuActions({ nav, S, update, stopRest, stopWork, A, editing, paused, cur, unit, workoutView, listMode, focusMode, collapseOn, focusPointerEpoch, progressHighWater, noProgSwitchable, toggleSessionNoProg }) {
  const setWorkoutView = v => update(s => { if (s.active) s.active.workoutView = v })
  const LAYOUT_LABEL = {
    cards: t('Cards'),
    list: t('List'),
    compact: t('Compact'),
    focus: t('Focus'),
  }
  const openLayoutMenu = () => menuSheet({
    title: t('Layout'),
    items: [
      { icon: 'layout', label: t('Cards'), on: workoutView === 'cards', onClick: () => setWorkoutView('cards') },
      { icon: 'list', label: t('List'), on: workoutView === 'list', onClick: () => setWorkoutView('list') },
      { icon: 'compact', label: t('Compact'), on: workoutView === 'compact', onClick: () => setWorkoutView('compact') },
      { icon: 'target', label: t('Focus'), on: workoutView === 'focus', onClick: () => setWorkoutView('focus') },
      listMode && { icon: 'minimize', label: t('Collapse completed exercises'),
        sub: t('Keep the current exercise open'), on: collapseOn,
        onClick: () => update(s => { if (s.active) s.active.collapseCompleted = !collapseOn }) },
    ],
  })
  // Logging a past workout (#284): the sets were done days ago, so one tap ticks them all and
  // offers the finish, the same sheet the last set of a live session opens. What went
  // differently is still edited on the rows before finishing.
  const markAllDone = () => {
    update(s => { if (s.active) s.active.entries = markAllSetsDone(s.active.entries) }, true)
    const fresh = useStore.getState().S.active
    // Ticked here rather than row by row: without this, unticking and reticking one of them
    // would count as new progress and replay the flow a first tick runs.
    if (fresh) progressHighWater.current = fresh.entries.map(e => e.sets.filter(s => s.done).length)
    workoutCompleteSheet()
  }
  // The same tick in a live session, for whoever logs after training (Discord "Tick a whole
  // day's training in one go"). It asks first, since one stray tap would otherwise tick a whole
  // workout, and the toast can put the sets back the way they were. No rest timer starts: the
  // sets are ticked in the state, not one by one through the row's tick.
  const setsLeft = A.entries.reduce((n, e) => n + (e.sets || []).filter(s => !s.done).length, 0)
  const askMarkAllDone = () => confirmSheet({
    title: t('Tick every set?'),
    message: t('The {0} sets still open get ticked as planned. No rest timers start.', setsLeft),
    confirmText: t('Tick them all'),
    onConfirm: () => {
      const before = useStore.getState().S.active
      const id = before?.id
      const entries = before?.entries
      markAllDone()
      useUI.getState().toast(t('Every set ticked'), { action: t('Undo'), onAction: () => {
        update(s => { if (s.active && s.active.id === id) s.active.entries = entries })
        progressHighWater.current = entries.map(e => e.sets.filter(x => x.done).length)
      } })
    },
  })
  // Adds an exercise after the current unit: the button under the session and the ⋯ menu's Add.
  const addExercise = () => exercisePicker((ex, quick) => {
    // A freehand add inherits the current unit's routine (its `rid`) so it lands in that
    // routine's block in a combined session and gets a real prescription; a routine-less
    // freestyle session has no `rid` to inherit. It inherits the block's `noProg` too: an
    // exercise added to a rehab or deload routine's block is kept out of progression like the
    // rest of it, the way a swap or an edit there is — it takes the routine's own numbers and
    // never becomes the baseline the regular sessions progress from. An exercise kept out by
    // hand (its ⋯ menu) is that exercise's own choice for today and is not passed on; a session
    // kept out as a whole (the header ⋮) takes the new one with it (joinSessionNoProg).
    const curEntry = A.entries[A.cur]
    const curRid = curEntry?.rid
    const routine = curRid ? S.routines.find(r => r.id === curRid) : null
    const freestyle = !routine
    const noProg = !freestyle && builtOutOfProgression(curEntry, routine)
    // Freestyle has no routine prescription to apply: show the last target in the config
    // sheet and carry its completed rows forward. A planned session uses its configured
    // target when progression is off, while progression-enabled sessions keep their path.
    const seed = freestyle ? freestyleConfig(sessionHistory(S), { id: ex.id, ...pickedExerciseConfig(ex.id, undefined, S) }) : null
    const commit = cfg => {
      if (focusMode) focusPointerEpoch.current++
      update(s => {
        // A planned session builds the exercise the way its routine would (prescription, reps
        // source, target); freestyle reproduces what you did last time (buildSessionEntry).
        const built = buildSessionEntry(s, ex.id, cfg, routine, curEntry)
        const insertAt = insertionIndexAfterCurrentUnit(supersetUnits(s.active.entries), s.active.cur, s.active.entries.length)
        // `addedInSession`: the finish summary offers to keep it in the routine (#592).
        s.active.entries.splice(insertAt, 0, joinSessionNoProg(s.active, { id: ex.id, ...built, ...(curRid ? { rid: curRid, addedInSession: true } : {}), ...(noProg ? { noProg: true } : {}) }))
        s.active.cur = insertAt
        useUI.getState().shiftRestOwner(insertAt, 1)
      })
    }
    // The "+" on a picker row reads as "add this now" — routed through the same detail
    // sheet before, so it added nothing until you'd scrolled past it and found the real
    // button. Quick-add commits with the same default (or, freestyle, last-session) config
    // the sheet would have opened with; tapping the row still opens that sheet for anyone
    // who wants to set sets/reps first.
    if (quick) { commit(seed || pickedExerciseConfig(ex.id, undefined, S)); useUI.getState().toast(t('“{0}” added to {1}', exerciseNameText(ex), routine ? routine.name : t('Freestyle'))) }
    // The confirm names what it changes: this workout, never the routine behind it.
    else exConfigSheet(ex, null, commit, null, routine, seed, null, t('Add to this workout'), { freestyle: freestyle ? 'add' : false })
  })
  // Ending the session without saving it, from the Finish sheet only. It used to end the header ⋯
  // as a red trash too, right where the exercise ⋯ keeps Remove exercise, and after a hard session
  // the two got mixed up (#751).
  // Named for the watch first: gone from its snapshot it would look finished, and be saved to Apple Health (#776).
  // The watch's own Discard (confirmed there) runs this too.
  const discardNow = () => { markDiscarded(useStore.getState().S.active?.id); update(s => { s.active = null }); stopRest(); stopWork(); nav('/home') }
  const discardWorkout = () => confirmSheet({
    title: t('Discard workout?'), message: t('The sets you logged in this session will be lost.'), confirmText: t('Discard'), danger: true,
    onConfirm: discardNow,
  })
  // Which gym this session is at (#808): small in the header, one tap to switch, only with two gyms
  // or more. A saved workout being edited shows where it was done and does not switch. Switching
  // mid-session asks first, then moves the sets not done yet onto that gym's plates and dumbbells.
  const gyms = gymsOf(S)
  const gymNow = activeGym(S)
  const gymSwitchable = !editing && !A.backfill && gyms.length > 1
  const sessionPin = gymNoteFor(sessionGymView(S))
  const gymShown = editing ? (A.gym?.name || null) : gymSwitchable && gymNow ? gymLabel(gymNow) : null
  const askSwitchGym = g => {
    if (!g || g.id === gymNow?.id) return
    confirmSheet({
      title: t('Switch to {0}?', gymLabel(g)),
      message: t('Sets you haven’t done yet move onto the plates, dumbbells and stacks there.'),
      confirmText: t('Switch'),
      onConfirm: () => {
        update(s => { if (switchGym(s, g.id)) reRoundOpenSets(s) })
        useUI.getState().toast(t('Using {0} equipment', gymLabel(g)))
      },
    })
  }
  const MiXitMenu = () => menuSheet({
    title: t('Gym'),
    items: gyms.map(g => ({ icon: 'house', label: gymLabel(g), on: g.id === gymNow?.id, onClick: () => askSwitchGym(g) })),
  })
  // The header ⋯, in groups: the settings you change at the gym first (their own sheet, the same
  // values as Settings), then what you do to this workout most: add an exercise, write the
  // session note, switch the layout. Adding a whole routine, renaming and keeping the session out
  // of progression are once-in-a-while and fold under More (v1.4.4). Nothing in it throws the
  // session away: that is the Finish sheet's (#751).
  // Layout here stays this session's own (s.active.workoutView); the settings sheet's Layout is
  // the saved one.
  // Pause (#976, lib/workout-pause.js): the workout clock stops, and so do the rest, a hold and its
  // count-in with their alerts. Resume picks them all up where they stood.
  const togglePause = () => {
    const ui = useUI.getState()
    if (isPaused(useStore.getState().S.active)) {
      update(s => { if (s.active) resumeWorkout(s.active) })
      ui.resumeAuto()
    } else {
      update(s => { if (s.active) pauseWorkout(s.active) })
      ui.pauseAuto()
    }
  }
  const openViewMenu = () => menuSheet({
    sections: [
      { items: [
        { icon: 'gear', accent: true, chevron: true, label: t('Workout settings'),
          sub: [S.restSec > 0 ? t('{0} rest', fmtRest(S.restSec)) : t('No rest timer'), S.sound ? t('Sound') : t('Silent')].join(' · '),
          onClick: workoutSettingsSheet },
      ] },
      { items: [
        canPause(A) && { icon: paused ? 'play' : 'pause', label: paused ? t('Resume workout') : t('Pause workout'),
          sub: paused ? undefined : t('The clock and the rest wait for you'), onClick: togglePause },
        A.backfill && A.entries.length > 0 && { icon: 'checkCircle', label: t('Mark all sets done'), onClick: markAllDone },
        { icon: 'plusCircle', label: t('Add exercise'), onClick: addExercise },
        { icon: 'note', label: A.note ? t('Edit session note') : t('Add session note'), onClick: sessionNoteSheet },
        { icon: 'layout', label: t('Layout'), sub: LAYOUT_LABEL[workoutView] || LAYOUT_LABEL.cards, onClick: openLayoutMenu },
      ] },
      { more: [{ items: [
        !editing && { icon: 'clipboard', label: t('Add routine'), sub: t('Bring another routine into this session'), onClick: addRoutineToSessionSheet },
        { icon: 'pencil', label: t('Rename workout'), onClick: renameWorkoutSheet },
        !A.backfill && !editing && setsLeft > 0 && { icon: 'checkCircle', label: t('Mark all sets done'), sub: t('Logging after training? Ticks the rest in one go'), onClick: askMarkAllDone },
        gymSwitchable && { icon: 'house', label: t('Gym'), sub: gymNow ? gymLabel(gymNow) : t('Pick a gym'), onClick: MiXitMenu },
        noProgSwitchable && { icon: 'chartLineSlash', label: t('Don’t count for progression'), sub: t('Every exercise in this workout'), on: sessionNoProg(A), onClick: toggleSessionNoProg },
      ] }] },
    ],
  })
  // An exercise's own rest, from its ⋯ menu: the default, no timer, or a time of its own, as on
  // its settings sheet. Like everything edited on the exercise from inside the session it is this
  // session's; the menu's Update routine offers to keep it.
  const openExerciseRest = idx => {
    const state = useStore.getState().S
    const entry = state.active?.entries?.[idx]
    if (!entry) return
    const activeId = state.active.id
    const entryId = entry.id
    const own = ownExerciseRest(entry.target)
    const setRest = sec => update(s => {
      const e = s.active?.id === activeId ? s.active.entries?.[idx] : null
      if (!e || e.id !== entryId) return
      const { restSec: _sec, restOff: _off, ...target } = e.target || {}
      e.target = sec == null ? target : sec > 0 ? { ...target, restSec: sec } : { ...target, restOff: true }
    })
    menuSheet({
      title: t('Rest for this exercise'),
      items: [
        { icon: 'timer', label: t('Default ({0})', fmtRest(state.restSec)), on: own == null, onClick: () => setRest(null) },
        { icon: 'pause', label: t('No timer'), on: own === 0, onClick: () => setRest(0) },
        // The wheel opens on the rest that applies now (#735), 0:00 on it is no timer.
        { icon: 'clock', label: t('Pick a time'), on: own > 0, onClick: () => durationSheet({
          title: t('Rest for this exercise'), value: restWheelValue(own, state.restSec), max: REST_MAX, off: t('No timer'),
          onDone: v => setRest(v > 0 ? v : 0),
        }) },
      ],
    })
  }
  const openProgressionSettings = idx => {
    const state = useStore.getState().S
    const entry = state.active?.entries?.[idx]
    if (!entry) return
    const activeId = state.active.id
    const entryId = entry.id
    const entryCount = state.active.entries.length
    // A combined session's entries each carry a `rid`; progression settings read from that
    // entry's own routine, not a session-wide one.
    const routine = state.routines.find(r => r.id === entry.rid)
    // The sheet opens at the plan's sets and reps rather than today's prescription (see
    // plannedConfigOf), so saving it unchanged rebuilds the rows the entry already has.
    const opened = plannedConfigOf(entry)
    exConfigSheet(exOr(entryId), opened, cfg => {
      // Store updates clone the state tree. If this exact object is no longer at the captured
      // index, the list changed while the sheet was open; an id check alone cannot distinguish
      // duplicate occurrences of the same exercise, so fail closed before cloning again.
      // Every store write clones the tree (the bar-weight stepper inside this very sheet does
      // one), so object identity is useless here. Same workout, same list length and the same
      // exercise at the captured index is what "nothing shifted" means.
      const current = useStore.getState().S
      if (current.active?.id !== activeId || current.active.entries?.length !== entryCount || current.active.entries?.[idx]?.id !== entryId) return
      update(s => {
        const activeEntry = s.active?.id === activeId ? s.active.entries?.[idx] : null
        // The sheet may outlive its workout or entry. Never apply its result to whatever later
        // happens to occupy the same index.
        if (!activeEntry || activeEntry.id !== entryId) return
        const full = { ...cfg, id: activeEntry.id }
        // The weight the sheet showed is today's. Left as it was, it is not an edit of the plan's:
        // stamped as the plan, a later edit of the reps would restart from today's load as though
        // it had been typed in (nextPrescription), so the plan keeps its own.
        if ((cfg.weight || 0) === (opened.weight || 0) && activeEntry.planned?.weight != null) full.weight = activeEntry.planned.weight
        const activeRoutine = s.routines.find(r => r.id === activeEntry.rid)
        // A config without a set count keeps the rows the session already has.
        if (!(full.sets > 0)) full.sets = activeEntry.sets.filter(x => !isWarmupRow(x)).length || 1
        // The sheet edits sets, reps, weight and warm-ups as well as the rule — so the rows are
        // rebuilt from the new config exactly the way the session start builds them (same reps
        // source, same prescription, same stamped target, and in a workout logged into the past the
        // same history from before its day), and only what you already logged is
        // kept in place (done warm-ups first, then done work sets, then the fresh remainder).
        // Without a prescription only in a routine kept out of progression: an exercise kept out
        // by hand keeps its prescription, so its Undo leaves the numbers it should count at.
        // A freestyle exercise (no routine) follows only a rule picked on it: without one it is
        // rebuilt at the numbers the sheet was saved with, never at a linear step nobody picked (#910).
        const built = buildPlannedEntry(sessionHistory(s), full, activeRoutine, { noProg: (!activeRoutine && !full.prog) || builtOutOfProgression(activeEntry, activeRoutine) })
        const fresh = built.sets
        // A per-side set with one side ticked is logged work too, not a row to rebuild.
        const logged = x => x.done || x.sides?.L?.done || x.sides?.R?.done
        const doneWarm = activeEntry.sets.filter(x => logged(x) && isWarmupRow(x))
        const doneWork = activeEntry.sets.filter(x => logged(x) && !isWarmupRow(x))
        const freshWarm = fresh.filter(isWarmupRow)
        const freshWork = fresh.filter(x => !isWarmupRow(x))
        activeEntry.target = built.target
        activeEntry.plan = built.plan
        activeEntry.planned = built.planned
        if (built.carried) activeEntry.carried = true
        else delete activeEntry.carried
        activeEntry.sets = [...doneWarm, ...freshWarm.slice(doneWarm.length), ...doneWork, ...freshWork.slice(doneWork.length)]
      })
    }, null, routine, null, null, undefined, { freestyle: routine ? false : 'edit', keepOnClose: true })
  }

  // Remove a whole exercise from the session. The confirmation always asks first; in a
  // superset it asks WHICH exercise of the group to remove.
  const removeExercise = idx => { focusPointerEpoch.current++; removeActiveExercise(idx) }
  const confirmRemoveExercise = idx => {
    const e = A.entries[idx]
    if (!e) return
    const hasDone = (e.sets || []).some(s => s.done)
    confirmSheet({
      title: t('Remove {0}?', exerciseNameText(exOr(e.id))),
      message: hasDone
        ? t('The sets you logged for this exercise in this session will be lost.')
        : t('This removes the exercise from your current session.'),
      confirmText: t('Remove'), danger: true, onConfirm: () => removeExercise(idx)
    })
  }
  const removeExerciseSheet = () => {
    if (unit.length > 1) {
      useUI.getState().openSheet(close => (
        <div>
          <h3>{t('Remove exercise')}</h3>
          <div className="muted small" style={{ marginBottom: 12 }}>{t('Which exercise in this superset do you want to remove?')}</div>
          <div className="list">
            {unit.map(idx => <div key={idx} className="item" onClick={() => { close(); confirmRemoveExercise(idx) }}>
              <div className="grow"><div className={`tt ${exerciseNameClass(exOr(A.entries[idx]?.id))}`}>{exerciseNameFor(exOr(A.entries[idx]?.id))}</div></div>
              <Icon name="chevronRight" />
            </div>)}
          </div>
        </div>
      ))
    } else confirmRemoveExercise(cur)
  }
  return { addExercise, discardNow, discardWorkout, gymSwitchable, sessionPin, gymShown, MiXitMenu, togglePause, openViewMenu, openExerciseRest, openProgressionSettings, confirmRemoveExercise, removeExerciseSheet }
}

export { workoutMenuActions }
