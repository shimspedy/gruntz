import { useCircuit } from './store/useCircuit.js'
import { CircuitResults } from './components/CircuitCard.jsx'
import { useState } from 'react'
import { useStore } from './store/useStore.js'
import { exUnitOf, viewRow, shownWeight } from './lib/ex-unit.js'
import { useUI } from './store/useUI.js'
import { EXIDX, beatsWeight, isCustomEx } from './lib/exercises.js'
import { isoRun } from './lib/bidi.js'
import { fmtClock, fmtNum, exerciseNameText, fmtVol, fmtDur, setsWorkCount } from './lib/format.js'
import { fmtSec, bestWeightForEntry, workoutVolume, sessionVolume, setsDone, setsDoneActive, setUnitsTotal, setLabel, workSetsDone } from './lib/history.js'
import { beep } from './lib/sound.js'
import { t, tn, exerciseNameFor, exerciseNameClass } from './lib/i18n.js'
import { nav, closeThenNav } from './lib/nav.js'
import WorkoutMediaSection from './components/WorkoutMedia.jsx'
import { applyProgramAdvances, withoutAdvances } from './lib/circuit.js'
import Icon from './components/Icon.jsx'
import { bandText } from './lib/bands.js'
import { Button } from './components/ui.jsx'
import BodyMap from './components/BodyMap.jsx'
import { markUsed } from './lib/session-targets.js'
import { isGymSplit, brandAt } from './lib/gym-split.js'
import { exerciseMuscleSnapshot, loadOfWorkouts, rankOf } from './lib/muscles.js'
import { speedUnitOf } from './lib/speed.js'
import { recordFinishedSession } from './lib/gruntz-shell.js'
import { sessionPrs, buildCompletedWorkout, sessionEnd } from './lib/finish-workout.js'
import { reopenRecord, saveReopen, readReopen, canReopen, applyReopen } from './lib/forgotten-workout.js'
import { refillAfter, restartOnRedo } from './lib/rotation.js'
import { routineAdditions, addToRoutine } from './lib/session-routines.js'
import { finishCompare, finishCardio } from './lib/finish-compare.js'
import { backfillEnd, completeBackfill } from './lib/backfill.js'
import { rebuildPrHistory } from './lib/workout-date.js'
import { editLeftEmpty, editedRecord, editChangesNothing } from './lib/session-edit.js'
import { stampWorkout } from './lib/sync-merge.js'
import { hrLabel } from './lib/heart-rate.js'
import { isOn } from './lib/modules.js'
import { S, update, ui, toast, snd, menuSheet, confirmSheet } from './sheetDialogs.jsx'
import { shareWorkoutSheet, mediaGoesToo } from './sheetCalendar.jsx'

/* Drop-set drops and rest-pause bursts are edited inline on the set row itself (Workout.jsx) —
   no sheet, no timer. A planned exercise (see the "Intensifier" config below) arrives with them
   already computed via applyIntensifierPlan; an unplanned straight set can still grow one live
   by tapping "+ Drop"/"+ Burst", which appends with the same suggested-next-value math. */

// Shown when the last exercise's last set is checked — finish, or keep going.
function WorkoutComplete({ close }) {
  return <div style={{ textAlign: 'center', padding: '8px 0' }}>
    <div style={{ fontSize: '2.75rem', display: 'flex', justifyContent: 'center', color: 'var(--acc-ink)' }}><Icon name="checkCircle" /></div>
    <h3 style={{ margin: '8px 0' }}>{t("That's the whole workout!")}</h3>
    <div className="muted small" style={{ marginBottom: 16 }}>{t('All exercises done. Nice work! Finish up, or add another one if you’ve got more in you.')}</div>
    <Button variant="primary" icon="flag" onClick={() => { close(); finishWorkout() }}>{t('Finish workout')}</Button>
    <div style={{ height: 8 }} />
    <Button onClick={() => { close(); useUI.getState().toast(t('Keep going: tap “+ Add exercise” below')) }}>{t('Continue workout')}</Button>
  </div>
}
export const workoutCompleteSheet = () => ui().openSheet(close => <WorkoutComplete close={close} />, { kind: 'center' })

export function saveWorkoutEdits(onExit = () => nav('/history')) {
  // A save decision left open after the editor already closed (a second prompt from a route
  // exit that raced the first save) has nothing to save or delete: it only finishes leaving.
  if (!S().active?.editingWorkoutId) { onExit(); return }
  // An edit that unticked or removed every set would save a workout with nothing in it, which
  // the history would still list and count as a training day. Deleting it is what that edit
  // means; Keep editing goes back to the sets.
  if (editLeftEmpty(S().active)) {
    confirmSheet({
      title: t('Delete workout?'),
      message: t('No sets are left in this workout, so there is nothing to save. Delete it from your history?') + mediaGoesToo(editedRecord(S())),
      confirmText: t('Delete workout'), cancelText: t('Keep editing'), danger: true,
      onConfirm: () => {
        useStore.getState().deleteHistoryEdit()
        useUI.getState().stopRest()
        useUI.getState().stopWork()
        useStore.getState().autoBackupNow()
        toast(t('Workout deleted'))
        onExit()
      },
    })
    return
  }
  try {
    useStore.getState().saveHistoryEdit()
    useUI.getState().stopRest()
    useUI.getState().stopWork()
    useStore.getState().autoBackupNow()
    toast(t('Workout updated'))
    onExit()
  } catch (error) { toast(t(error.message)) }
}

// The one save prompt that may be open: { id, onExit }. Closing the editor and a route exit
// can both ask in the same moment (the X, then the route change its tap set off); a second
// prompt stacked under the first came back after Save changes and asked all over again
// (QA 10-06). The second ask now joins the open prompt and only says where to go after it.
let savePrompt = null
const promptOpen = () => !!savePrompt && useUI.getState().sheets.some(x => x.id === savePrompt.id)

export function exitWorkoutEdit(onExit = () => nav('/history')) {
  if (!S().active?.editingWorkoutId) { onExit(); return }
  if (promptOpen()) { savePrompt.onExit = onExit; return }
  const prompt = { id: null, onExit }
  const done = () => prompt.onExit()
  const leave = () => {
    // A stale prompt's Don't save must not throw away whatever is in S.active by now.
    if (!S().active?.editingWorkoutId) { done(); return }
    useStore.getState().discardHistoryEdit()
    useUI.getState().stopRest()
    useUI.getState().stopWork()
    done()
  }
  // Nothing to save: closing just closes, as it does for a workout only looked at.
  if (editChangesNothing(S())) { leave(); return }
  prompt.id = ui().openSheet(close => <>
    <h3>{t('Save workout changes?')}</h3>
    <p className="muted">{t('Save your edits to this workout, or keep the original record.')}</p>
    <Button variant="primary" onClick={() => { close(); saveWorkoutEdits(done) }}>{t('Save changes')}</Button>
    <div style={{ height: 8 }} />
    <Button onClick={() => { close(); leave() }}>{t("Don't save")}</Button>
    <div style={{ height: 8 }} />
    <Button variant="ghost" className="dim" onClick={close}>{t('Keep editing')}</Button>
  </>, { kind: 'center' })?.id
  savePrompt = prompt
}

// "60 kg × 5, 5, 4", or "60×5 · 62.5×5" when the weight changed between sets; a bodyweight lift
// without load is just its reps. A set taken to failure keeps its "F", as it does in the history,
// and a band set its colours, "12 × Red".
export function setsLine(sets, unit) {
  const ws = new Set(sets.map(s => s.w))
  const reps = s => s.r + (s.bands?.length ? ' × ' + bandText(s.bands) : '') + (s.f ? ' ' + t('F') : '')
  if (ws.size === 1) {
    const w0 = sets[0].w
    return isoRun((w0 > 0 ? fmtNum(w0) + ' ' + unit + ' × ' : '') + sets.map(reps).join(', '))
  }
  return sets.map(s => isoRun((s.w > 0 ? fmtNum(s.w) + '×' : '') + reps(s))).join(' · ')
}
// The holds of a session the same way: "0:45, 0:45, 0:45", "10 kg × 1:00, 1:00" with weight added,
// and a per-side hold side by side, "L 0:30, 0:30  ·  R 0:30, 0:25".
export function holdsLine(sets, unit) {
  const time = s => fmtSec(s.sec) + (s.f ? ' ' + t('F') : '')
  const one = list => {
    if (new Set(list.map(s => s.w)).size === 1) return (list[0].w > 0 ? fmtNum(list[0].w) + ' ' + unit + ' × ' : '') + list.map(time).join(', ')
    return list.map(s => (s.w > 0 ? fmtNum(s.w) + '×' : '') + time(s)).join(' · ')
  }
  const groups = [['', sets.filter(s => !s.side)], ['L', sets.filter(s => s.side === 'L')], ['R', sets.filter(s => s.side === 'R')]].filter(g => g[1].length)
  return groups.map(([k, list]) => isoRun((k ? t(k) + ' ' : '') + one(list))).join('  ·  ')
}
const TREND = { 1: ['arrowUp', 'var(--green)'], 0: ['minus', 'var(--text-2)'], [-1]: ['arrowDown', 'var(--orange)'] }
function LastAndNext({ st, w }) {
  const rows = finishCompare(st, w)
  if (!rows.length) return null
  const nextWord = { up: t('step up'), hold: t('same again'), down: t('lighter'), deload: t('deload'), shorter: t('shorter') }
  // One line for what was lifted and what was held: an exercise done both ways shows both.
  const line = (id, sets, holds) => [sets?.length ? setsLine(sets.map(x => viewRow(st, id, x)), exUnitOf(st, id)) : '', holds?.length ? holdsLine(holds.map(x => viewRow(st, id, x)), exUnitOf(st, id)) : ''].filter(Boolean).join('  ·  ')
  return <div style={{ textAlign: 'start', marginBottom: 14 }}>
    <h4 className="sec">{t('Last time and next time')}</h4>
    <div className="list">{rows.map(row => {
      const ex = EXIDX[row.id]
      const tr = row.trend == null ? null : TREND[row.trend]
      return <div key={row.id} className="item" style={{ display: 'block' }}>
        <div className="row between" style={{ gap: 8 }}>
          <span className={'tt ' + exerciseNameClass(ex)} style={{ fontWeight: 600 }}>{ex ? exerciseNameFor(ex) : row.id}</span>
          {tr ? <span style={{ color: tr[1], display: 'inline-flex' }} aria-label={row.trend > 0 ? t('Up on last time') : row.trend < 0 ? t('Down on last time') : t('Same as last time')}><Icon name={tr[0]} /></span>
            : <span className="tag nocap">{t('First time')}</span>}
        </div>
        <div className="small">{t('Today')}: {line(row.id, row.today, row.holds)}</div>
        {(row.last || row.lastHolds) && <div className="small dim">{t('Last time')}: {line(row.id, row.last, row.lastHolds)}</div>}
        {row.next && <div className="small accent">{t('Next time')}: {isoRun((row.next.w != null ? fmtNum(shownWeight(st, row.id, row.next.w)) + ' ' + exUnitOf(st, row.id) : '') + (row.next.w != null && row.next.r != null ? ' × ' : '') + (row.next.r != null ? row.next.r : '') + (row.next.bands ? ' × ' + bandText(row.next.bands) : ''))} · {nextWord[row.next.kind]}</div>}
        {row.nextHold && <div className="small accent">{t('Next time')}: {isoRun((row.nextHold.w != null ? fmtNum(shownWeight(st, row.id, row.nextHold.w)) + ' ' + exUnitOf(st, row.id) + ' × ' : '') + fmtSec(row.nextHold.sec))}{row.nextHold.side ? ' · ' + t('per side') : ''} · {nextWord[row.nextHold.kind]}</div>}
      </div>
    })}</div>
  </div>
}

// The cardio of the session, which "Last time and next time" leaves out: minutes, speed and the
// treadmill's incline as they were logged.
function CardioDone({ st, w }) {
  const rows = finishCardio(w)
  if (!rows.length) return null
  return <div style={{ textAlign: 'start', marginBottom: 14 }}>
    <h4 className="sec">{t('Cardio')}</h4>
    <div className="list">{rows.map((row, i) => {
      const ex = EXIDX[row.id]
      return <div key={i} className="item" style={{ display: 'block' }}>
        <span className={'tt ' + exerciseNameClass(ex)} style={{ fontWeight: 600 }}>{ex ? exerciseNameFor(ex) : row.id}</span>
        <div className="small">{row.sets.map(x => setLabel(row.id, x, row.target, speedUnitOf(st)) + hrLabel(x)).join('  ·  ')}</div>
      </div>
    })}</div>
  </div>
}

// Exercises added during a routine's session, offered to that routine for next time (#592). One
// tap adds them with today's setup; leaving the summary without it changes nothing.
function KeepInRoutine({ additions }) {
  const [added, setAdded] = useState({})
  if (!additions?.length) return null
  const keep = a => {
    let n = 0
    update(s => { n = addToRoutine(s.routines.find(r => r.id === a.routineId), a.ex) })
    setAdded(x => ({ ...x, [a.routineId]: true }))
    if (n) ui().toast(t('Routine updated'))
  }
  return <div style={{ textAlign: 'start', marginBottom: 14 }} data-keep-in-routine>
    <h4 className="sec">{t('New in this workout')}</h4>
    {additions.map(a => <div key={a.routineId} style={{ marginBottom: 8 }}>
      <div className="small dim" style={{ marginBottom: 6 }}>{a.ex.map(cfg => EXIDX[cfg.id] ? exerciseNameText(EXIDX[cfg.id]) : cfg.id).join(', ')}</div>
      {added[a.routineId]
        ? <div className="small accent row" style={{ gap: 6 }}><Icon name="checkCircle" /><span>{t('Added to “{0}”', a.name)}</span></div>
        : <Button icon="plusCircle" onClick={() => keep(a)}>{tn('Add it to “{1}”', 'Add them to “{1}”', a.ex.length, a.name)}</Button>}
    </div>)}
  </div>
}

function FinishSummary({ w, prs, e1prs = [], additions = [], close }) {
  const st = useStore(s => s.S)
  const trained = loadOfWorkouts([w])
  return <div style={{ textAlign: 'center', padding: '8px 0' }}>
    {/* Sticky, so the summary can be left from the top however far it has been scrolled. */}
    <div className="fin-x"><button type="button" className="iconbtn" aria-label={t('Close')} onClick={() => closeThenNav(close, '/home')}><Icon name="xmark" /></button></div>
    <div style={{ fontSize: '2.75rem', display: 'flex', justifyContent: 'center', color: 'var(--acc-ink)', position: 'relative' }}><Icon name="trophy" /></div>
    <h3 style={{ margin: '8px 0' }}>{t('Workout complete!')}</h3>
    <AutoEndedNote w={w} />
    <div className="tiles fin" style={{ textAlign: 'start' }}>
      <div className="tile"><div className="l">{t('Duration')}</div><div className="v v-sm">{fmtDur(w.end - w.start)}</div></div>
      <div className="tile"><div className="l">{t('Volume')}</div><div className="v v-sm">{fmtVol(sessionVolume(w, st), st.unit)}</div></div>
      <div className="tile wide"><div className="l">{t('Sets')}</div><div className="v v-sm">{setsWorkCount(setsDone(w), workSetsDone(w))}</div></div>
      <div className="tile narrow"><div className="l">{t('PRs')}</div><div className="v v-sm">{prs.length || '–'}</div></div>
    </div>
    {(prs.length > 0 || e1prs.length > 0) && <div style={{ textAlign: 'start', marginBottom: 12 }}>
      {prs.map(id => <div key={id} className="small accent row" style={{ gap: 6, alignItems: 'flex-start' }}><Icon name="trophy" style={{ fontSize: 'var(--fs-footnote)', marginTop: 2, flex: 'none' }} /><span>{t('New PR:')} <span className={exerciseNameClass(EXIDX[id])}>{EXIDX[id] ? exerciseNameFor(EXIDX[id]) : id}</span></span></div>)}
      {e1prs.map(p => <div key={p.id} className="small accent row" style={{ gap: 6, alignItems: 'flex-start' }}><Icon name="chartLine" style={{ fontSize: 'var(--fs-footnote)', marginTop: 2, flex: 'none' }} /><span>{t('Best estimated 1RM:')} <span className={exerciseNameClass(EXIDX[p.id])}>{EXIDX[p.id] ? exerciseNameFor(EXIDX[p.id]) : p.id}</span> · {fmtNum(p.est)} {st.unit}</span></div>)}
    </div>}
    <CircuitResults w={w} />
    {/* Done is one tap away right under the numbers: the body map, what's next and the photo
        corner sit below it for whoever wants them, nobody has to scroll to leave (Discord). */}
    <div className="fin-actions">
      <Button variant="primary" onClick={() => closeThenNav(close, '/home')}>{t('Nice!')}</Button>
      {/* The workout as a picture for a Story or a chat (components/ShareCard.jsx), the same
          card History's Share as image makes. */}
      {isOn(st, 'motivation') && <Button variant="tinted" icon="share" data-fin-share onClick={() => shareWorkoutSheet(S().workouts.find(x => x.id === w.id) || w)}>{t('Share')}</Button>}
    </div>
    <div style={{ height: 14 }} />
    <h4 className="sec" style={{ textAlign: 'start' }}>{t('What you just trained')}</h4>
    <BodyMap load={trained} body={st.body} hits={rankOf(trained).worked} />
    <div style={{ height: 14 }} />
    <LastAndNext st={st} w={w} />
    <CardioDone st={st} w={w} />
    <KeepInRoutine additions={additions} />
    {/* The moment for a progress photo or the clip of a set: the workout is already saved, so
        what is added here goes straight onto its record. */}
    <div style={{ textAlign: 'start' }}><WorkoutMediaSection w={w} hint /></div>
  </div>
}
export function finishWorkout() {
  if (S().active?.editingWorkoutId) { saveWorkoutEdits(); return }
  const A = S().active
  if (!A) return
  const done = setsDoneActive(A)
  const total = setUnitsTotal(A.entries)
  if (!done) { confirmSheet({ title: t('Nothing logged yet'), message: t('You haven’t checked off any sets. Finish the workout anyway?'), confirmText: t('Finish anyway'), onConfirm: doFinishWorkout }); return }
  if (done < total) { confirmSheet({ title: t('Finish early?'), message: tn('{0} set still unchecked. Finish the workout now?', '{0} sets still unchecked. Finish the workout now?', total - done), confirmText: t('Finish workout'), onConfirm: doFinishWorkout }); return }
  doFinishWorkout()
}
// The workout screen's Finish pill (v1.3.11): one sheet with both ways out, Finish and save or
// Discard. It says what finishWorkout's confirm would have said about sets still unchecked, so
// the save needs no second question. `onDiscard` is the screen's own discard, with its confirm.
// The editor of a saved workout still saves at once.
export function finishWorkoutSheet({ onDiscard } = {}) {
  if (S().active?.editingWorkoutId) { saveWorkoutEdits(); return }
  const A = S().active
  if (!A) return
  const done = setsDoneActive(A)
  const total = setUnitsTotal(A.entries)
  menuSheet({
    title: !done ? t('Nothing logged yet') : done < total ? t('Finish early?') : t('Finish workout?'),
    subtitle: !done ? t('You haven’t checked off any sets. Finish the workout anyway?')
      : done < total ? tn('{0} set still unchecked. Finish the workout now?', '{0} sets still unchecked. Finish the workout now?', total - done) : null,
    sections: [
      { items: [{ icon: 'flag', accent: true, label: t('Finish and save'), onClick: doFinishWorkout }] },
      { items: [onDiscard && { icon: 'trash', danger: true, label: t('Discard workout'), onClick: onDiscard }] },
    ],
  })
}
// Finish and save without a question: the Apple Watch's Finish (lib/watch-sync.js) runs exactly
// what the phone's Finish and save runs.
// `end` and `auto` (lib/forgotten-workout.js): a workout that ended by itself is saved ending at
// its last set plus the usual rest, marked as such, and can be reopened for 24 hours.
export const finishWorkoutNow = (opts) => doFinishWorkout(opts && typeof opts === 'object' && !opts.nativeEvent ? opts : undefined)
function doFinishWorkout({ end: endAt, auto, kcal } = {}) {
  // A circuit's clock still running (store/useCircuit.js) stops first, so its result is saved too.
  useCircuit.getState().wrapUp()
  const st = S()
  const A = st.active
  if (!A) return
  const past = !!A.backfill
  // A workout logged into the past is held against the history before it, the way an edit of a
  // saved one is (rebuildPrHistory, below): it gains a badge it leads with, and a later session
  // it outdoes loses its own. It used to report none at all while the editor's Save awarded them
  // (QA 1.3.9). The confirmed weights are left alone either way.
  // The decision itself is lib/finish-workout.js sessionPrs, shared with the live trophy.
  const { prs, e1prs } = past ? { prs: [], e1prs: [] } : sessionPrs(st, A.entries)
  const autoEnd = !past && auto && Number(endAt) > 0 ? Math.max(Number(A.start) || 0, Math.min(Date.now(), Number(endAt))) : null
  // Finish tapped on a watch at `endAt` and heard of later (no `auto`): the workout ended as if
  // Finish had been tapped here at that moment, never before its last set.
  const lastTick = Math.max(0, ...(A.entries || []).flatMap(e => e.sets || []).map(x => (x && x.done && Number.isFinite(x.at) ? x.at : 0)))
  const tappedAt = !past && !auto && Number(endAt) > 0 ? Math.max(Number(A.start) || 0, lastTick, Math.min(Date.now(), Number(endAt))) : null
  const w = buildCompletedWorkout(A, {
    end: past ? backfillEnd(A) : autoEnd || (tappedAt ? sessionEnd(A, tappedAt) : sessionEnd(A)),
    prs,
    snapshotFor: e => isCustomEx(EXIDX[e.id]) ? exerciseMuscleSnapshot(EXIDX[e.id]) : null,
    brandFor: id => (isGymSplit(st, id) ? brandAt(st, id, A.gym?.id) : ''),
  })
  w.vol = workoutVolume(w)
  // A run/walk session's step up its ladder was only noted when the run ended (store/useCircuit.js);
  // it is taken below, with the save, and the saved workout does not carry it.
  if (Array.isArray(w.circuits)) w.circuits = withoutAdvances(w.circuits)
  // Ended by itself: said on the summary and in History, and Reopen kept here for 24 hours.
  if (autoEnd) { w.autoEnded = auto === 'left' ? 'left' : 'idle'; saveReopen(reopenRecord(st, A, w, { reason: w.autoEnded })) }
  // The calories a Wear OS watch measured (lib/watch-sync.js): Health Connect gets them, not the estimate.
  if (Number(kcal) > 0) w.kcal = Math.round(Number(kcal))
  // Read before the session is gone: the summary offers these to their routines (#592).
  const additions = past ? [] : routineAdditions(A, st.routines)
  let shown = w
  update(s => {
    if (past) {
      // Its start and end are in the past; the stamp says when it was logged, which is what a
      // merge after a reset elsewhere asks of it (lib/sync-merge.js sinceReset).
      stampWorkout(w)
      const replaced = A.backfill.replaceId ? s.workouts.find(x => x.id === A.backfill.replaceId) : null
      const touched = [...new Set([...(replaced?.entries || []), ...w.entries].map(e => e?.id).filter(id => id != null))]
      s.workouts = rebuildPrHistory(completeBackfill(s.workouts, A, w), touched, w)
      shown = s.workouts.find(x => x === w || (w.id != null && x.id === w.id)) || w
      prs.push(...[...(shown.prs || [])])
    } else {
      w.entries.forEach(e => {
        const mx = bestWeightForEntry(e)
        if (mx > 0 && beatsWeight(e.id, mx, (s.exWeights[e.id] || {}).w || 0)) s.exWeights[e.id] = { w: mx, d: w.d }
      })
      s.workouts.push(w)
    }
    // The run/walk ladder moves up now that the session is saved (lib/circuit.js).
    applyProgramAdvances(s.routines, A.circuits)
    // A session target (#972) is for one workout: this one, now saved, has used it.
    if (!past) s.sessionTargets = markUsed(s.sessionTargets, A.entries, w.id)
    s.active = null
    // A rotation pass this app manages starts its next pass the moment the last session lands
    // (lib/rotation.js). A planner's queue is left alone: it completes and waits for its writer.
    // A session redone first starts the pass over from it.
    restartOnRedo(s, w)
    refillAfter(s, w)
  })
  if (!past) void recordFinishedSession(w).catch(() => useUI.getState().toast('Workout saved. Could not update Gruntz XP.'))
  useStore.getState().autoBackupNow()
  useUI.getState().stopRest()
  // A hold still counting (a plank left unchecked, then Finish early) goes with the workout, as
  // on Discard: its bar is app-wide and would chime over the summary, and its callback writes
  // into s.active, which is gone. What it held is not logged, like any set left unchecked.
  useUI.getState().stopWork()
  beep(snd(), 880, 0.15); beep(snd(), 1100, 0.15, 0.18); beep(snd(), 1320, 0.3, 0.36)
  // The workout is saved: a sheet still open about it (the watch's Finish lands while "That's the
  // whole workout!" shows) would ask to finish it again once the summary closes.
  useUI.getState().closeAll()
  ui().openSheet(close => <FinishSummary w={shown} prs={prs} e1prs={e1prs} additions={additions} close={close} />, { kind: 'center', locked: true, wide: true })
}

/**
 * Reopen (lib/forgotten-workout.js): a workout that ended by itself goes back to running, as it
 * was, within 24 hours and on the device that ended it. False when that is no longer possible.
 */
export function reopenWorkout(wid) {
  const rec = readReopen()
  if (!rec || rec.wid !== wid || S().active) {
    if (S().active) toast(t('Finish the workout you’re on first, then reopen this one.'))
    return false
  }
  let ok = false
  update(s => { ok = applyReopen(s, rec) })
  if (!ok) return false
  saveReopen(null)
  useUI.getState().closeAll()
  nav('/workout')
  toast(t('Back in the workout. Pick up where you left off.'))
  return true
}

// "Ended by itself" on the summary and in History, with Reopen while it can be.
function AutoEndedNote({ w, close }) {
  const [rec] = useState(() => readReopen())
  if (!w?.autoEnded) return null
  const when = fmtClock(w.end)
  return <div className="auto-ended" data-auto-ended>
    <Icon name="clock" className="auto-ended-i" />
    <div className="auto-ended-m">
      <div className="auto-ended-t">{w.autoEnded === 'left' ? t('Ended by itself when you left the gym') : t('Ended by itself after a quiet spell')}</div>
      <div className="auto-ended-s">{t('Saved as ending at {0}, after your last set and its rest.', when)}</div>
    </div>
    {canReopen(w, rec) && <Button size="sm" variant="tinted" onClick={() => { close?.(); reopenWorkout(w.id) }}>{t('Reopen workout')}</Button>}
  </div>
}

export { AutoEndedNote }
