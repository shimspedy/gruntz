import { useEffect, useRef, useState } from 'react'
import { useStore } from './store/useStore.js'
import { useUI } from './store/useUI.js'
import { exOr } from './lib/exercises.js'
import { activeGym, gymLabel } from './lib/gym-inventory.js'
import { autoGymHere } from './lib/gym-auto.js'
import { fmtDate, todayISO, isoOf, uid, exCount } from './lib/format.js'
import { modeOf, isPerSide, NOTE_MAX } from './lib/history.js'
import { t, tn, exerciseNameFor, exerciseNameClass } from './lib/i18n.js'
import { closeThenNav, navToWorkout } from './lib/nav.js'
import { workoutMediaOf } from './lib/media-refs.js'
import Stepper from './components/Stepper.jsx'
import DateField from './components/DateField.jsx'
import { TypedWorkout } from './components/TypedWorkoutSheet.jsx'
import { durationSheet } from './components/DurationWheel.jsx'
import { SG_NAME_MAX } from './lib/superset-meta.js'
import { cleanCircuit, defaultCircuit, RUNWALK, RUNWALK_WARM } from './lib/circuit.js'
import { modeName, MODE_HINT } from './lib/circuit-copy.js'
import { REST_MAX, fmtRest, fmtDuration } from './lib/duration.js'
import Icon from './components/Icon.jsx'
import { Button, Switch, SelectRow, Row } from './components/ui.jsx'
import { glyphOf } from './lib/glyphs.js'
import { refusalsFor } from './lib/session-targets.js'
import { setNoteOf, withSetNote, SET_NOTE_MAX } from './lib/set-notes.js'
import { MOBILE, nativePlatform } from './lib/mobile.js'
import { loadHealth } from './lib/health-sync.js'
import { repeatSessionEntries } from './lib/session-repeat.js'
import { useSheetKeyboard, tappable } from './lib/use-sheet-keyboard.js'
import { buildSessionEntries, buildSessionEntry } from './lib/session-start.js'
import { joinSessionNoProg } from './lib/session-noprog.js'
import { buildCombinedEntries, deriveSessionName } from './lib/session-merge.js'
import { leadEntries } from './lib/leftovers.js'
import { workoutsOn, backfillStart, historyAsOf, sessionHistory } from './lib/backfill.js'
import { MAX_DURATION_MIN, endsInFuture } from './lib/workout-date.js'
import { gymNoteText, withGymNote } from './lib/journal.js'
import { isOn } from './lib/modules.js'
import { checkinMode, withForm, readForm, goLighter, canGoLighter, LIGHTER_KINDS } from './lib/daily-form.js'
import { sleepHoursOn } from './lib/vitals.js'
import DailyCheckin from './components/DailyCheckin.jsx'
import { S, update, ui, toast } from './sheetDialogs.jsx'
import { bwSheet } from './sheetWeight.jsx'
import { exercisePicker } from './sheetExercisePicker.jsx'

/* ============================ workout lifecycle ============================ */
// `routineIds` accepts `string | string[] | null` — `[r.id]` for one routine,
// `effectiveRoutineIds(...)` for today's planned session, `[]` / null for explicit freestyle.
// `opts.lead`: exercises a last session did not get to (lib/leftovers.js, #985), done first.
export function startFlow(routineIds, opts = {}) {
  // The daily-form check-in comes first (v1.4.5, lib/daily-form.js): only when switched on
  // (Settings → Workout), never with the Health module off, once a day.
  if (!opts.checked && checkinMode(S(), todayISO())) { dailyCheckinSheet(routineIds, opts); return }
  // The weigh-in is a setting (Settings → During a workout, issue #137): off goes straight
  // into the session with no body weight on it, same as "Start without weighing in".
  // Off in Settings → Workout, or with the Body module (Settings → Modules): straight into the session.
  if (S().weighIn === false || !isOn(S(), 'body')) { beginWorkout(routineIds, null, opts); return }
  bwSheet({ required: true, onDone: bw => beginWorkout(routineIds, bw, opts) })
}
function dailyCheckinSheet(routineIds, opts) {
  const st = S()
  const today = todayISO()
  // Which ways of going lighter this session can take, worked out on the entries it will start with.
  const preview = { entries: buildCombinedEntries(st, routineIds).entries }
  const lighter = LIGHTER_KINDS.filter(k => canGoLighter(preview, k))
  // Last night's sleep from the phone's health store, when its vitals are read (lib/vitals.js).
  const sleep = MOBILE ? Promise.all([loadHealth(), nativePlatform()])
    .then(([h, platform]) => (h?.readVitals ? { hours: sleepHoursOn(h.vitals, today), platform } : null)).catch(() => null) : null
  const go = more => startFlow(routineIds, { ...opts, checked: true, ...more })
  ui().openSheet(close => <DailyCheckin lighter={lighter} sleep={sleep}
    onDone={({ form, lighter: kind }) => {
      close()
      if (readForm(form)) update(s => { s.dayForm = withForm(s.dayForm, today, { ...form, lighter: kind }) })
      go(kind ? { lighter: kind } : {})
    }}
    onSkip={() => { close(); go({}) }} />)
}
// `opts` from the Apple Watch (lib/watch-sync.js): a session started there keeps the watch's id,
// so the sets ticked on it find it, and its start time, however late the phone hears of it.
export function beginWorkout(routineIds, bw, { id = null, start = null, lead = null, lighter = null } = {}) {
  const st = S()
  const built = buildCombinedEntries(st, routineIds)
  const { routineIds: rids, routines } = built
  // The leftovers keep their own routine's `rid`, so the history reads them back per routine;
  // the session stays today's (routineIds), so the plan and the queue count today only.
  const first = leadEntries(st, lead)
  const entries = first.length ? [...first, ...built.entries] : built.entries
  const startAt = Number.isFinite(start) && start > 0 ? start : Date.now()
  update(s => {
    s.active = {
      id: id || uid(), d: id && start ? isoOf(new Date(startAt)) : todayISO(), start: startAt,
      // A session tracks its routines as a list; per-entry `rid` carries which one each
      // exercise came from. No top-level `excludeFromProgression` — per-entry `noProg` does it.
      routineIds: rids,
      name: routines.length ? deriveSessionName(routines.map(r => r.name)) : first.length ? deriveSessionName(lead.routines.map(r => r.name)) : t('Freestyle'),
      bw: bw || null, cur: 0, entries,
      // Snapshot the layout at start so the header ⋮ can change it for this session only —
      // changing the saved default (Settings → Workout view) mid-session leaves it alone.
      workoutView: st.workoutView || 'cards',
    }
  })
  // "Go lighter" from the check-in (lib/daily-form.js): today's numbers only, said so.
  if (lighter) {
    let n = 0
    update(s => { n = goLighter(s, lighter) })
    if (n) toast(lighter === 'load' ? t('Lighter day: 10% off the weights. Progression sits this one out.') : t('Lighter day: one set fewer per exercise. Progression sits this one out.'))
  }
  useUI.getState().stopRest()
  navToWorkout()
  // Started inside a gym reminder place linked to an equipment profile: that gym's (#808).
  autoGymHere()
  // Today's rows from a coach or planner that did not fit this routine (#972): said, not applied.
  const refused = refusalsFor(st, routines, todayISO(), { modeOf, isPerSide })
  if (refused.length) toast(t('Today’s planned rows for {0} didn’t fit, so the routine’s own are up: {1}', refused[0].routine, refused[0].errors[0]))
}

// "Repeat today" (#58): a saved workout's exercises as a new freestyle session dated today, each
// seeded from what that workout logged (lib/session-repeat.js). The weigh-in asks first, the
// way starting any workout does.
export function repeatWorkout(w, close) {
  const st = S()
  if (st.active) { toast(t('Finish the current workout first.')); return }
  const { entries, skipped } = repeatSessionEntries(st, w)
  if (!entries.length) { toast(t('Nothing to repeat. Its exercises no longer exist.')); return }
  const go = bw => {
    if (S().active) { toast(t('Finish the current workout first.')); return }
    update(s => {
      s.active = {
        id: uid(), d: todayISO(), start: Date.now(), routineIds: [],
        name: w.name || t('Freestyle'), bw: bw || null, cur: 0, entries,
        workoutView: s.workoutView || 'cards',
      }
    })
    useUI.getState().stopRest()
    if (close) closeThenNav(close, '/workout'); else navToWorkout()
    autoGymHere()
    if (skipped) toast(tn('{0} exercise no longer exists and was left out.', '{0} exercises no longer exist and were left out.', skipped))
  }
  if (st.weighIn === false) { go(null); return }
  if (close) close()
  bwSheet({ required: true, onDone: go })
}

// A built session (components/SessionBuilder.jsx, lib/session-builder.js) as a freestyle workout
// dated today: each exercise built the way one added to a running session is (buildSessionEntry),
// so it opens at last time's numbers, or the pick's own sets and reps for an exercise new to you.
export function startBuiltSession(cfgs, name, close) {
  const st = S()
  if (st.active) { toast(t('Finish the current workout first.')); return }
  const go = bw => {
    if (S().active) { toast(t('Finish the current workout first.')); return }
    const now = S()
    const entries = cfgs.map(c => ({ id: c.id, ...buildSessionEntry(now, c.id, c, null) }))
    update(s => {
      s.active = {
        id: uid(), d: todayISO(), start: Date.now(), routineIds: [],
        name: name || t('Freestyle'), bw: bw || null, cur: 0, entries,
        workoutView: s.workoutView || 'cards',
      }
    })
    useUI.getState().stopRest()
    if (close) closeThenNav(close, '/workout'); else navToWorkout()
    autoGymHere()
  }
  if (st.weighIn === false || !isOn(st, 'body')) { go(null); return }
  if (close) close()
  bwSheet({ required: true, onDone: go })
}

/* ============================ log a past workout ============================ */
// The same screen as a live session, pointed at another day. `backfill` on the active
// session is what tells the workout screen to drop the clock and the rest timers, and tells
// the finish path to file the workout where its date belongs instead of at the end.
// `initial` is a missed day of the plan (#284): its date, and the routines planned for it. A
// combined day is offered as the one session it plans, next to each routine on its own.
const PLANNED_DAY = '__planned-day'
function LogPastWorkout({ initial, close }) {
  const st = useStore(s => s.S)
  const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1)
  const planned = [].concat(initial?.routineIds || []).map(id => st.routines.find(r => r.id === id)).filter(Boolean)
  const [date, setDate] = useState(initial?.iso || isoOf(yesterday))
  const [time, setTime] = useState('18:00')
  const [dur, setDur] = useState(60)
  const [routineId, setRoutineId] = useState(planned.length > 1 ? PLANNED_DAY : planned[0]?.id || '')
  const today = todayISO()
  const options = [
    { value: '', label: t('Freestyle') },
    ...(planned.length > 1 ? [{ value: PLANNED_DAY, label: deriveSessionName(planned.map(r => r.name)) }] : []),
    ...st.routines.map(r => ({ value: r.id, label: r.name })),
  ]

  const go = replaceId => {
    close()
    const routineIds = routineId === PLANNED_DAY ? planned.map(r => r.id) : routineId ? [routineId] : []
    beginBackfill({ iso: date, time, durationMin: Math.max(1, dur), routineIds, replaceId })
  }
  const submit = () => {
    if (!date || date > today) { toast(t('Pick a day up to today')); return }
    if (!(dur >= 1)) { toast(t('Enter how long it took (at least 1 minute).')); return }
    if (dur > MAX_DURATION_MIN) { toast(t('That’s more than a day. Keep it to 24 hours or less.')); return }
    if (endsInFuture(date, time, dur)) { toast(t('That’s still in the future. Try an earlier start.')); return }
    const existing = workoutsOn(st, date)
    if (!existing.length) { go(null); return }
    ui().openSheet(c => <SameDayChoice iso={date} existing={existing} close={c}
      onReplace={id => { c(); go(id) }} onAdd={() => { c(); go(null) }} />, { kind: 'center' })
  }

  return <>
    <h3>{t('Log a past workout')}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>{t('Logged on the usual workout screen, without timers.')}</div>
    <Row icon="calendar" title={t('Date')}>
      <DateField compact value={date} max={today} onChange={setDate} label={t('Date')} /></Row>
    <Row icon="clock" title={t('Start time')}>
      <input type="time" className="timef" value={time} onChange={e => setTime(e.target.value)} /></Row>
    <Stepper label={t('Duration')} unit={t('min')} value={dur} step={5} min={0} decimal={false} invalid={!(dur >= 1) || dur > MAX_DURATION_MIN} onChange={v => setDur(Math.round(v))} />
    {!(dur >= 1) && <div className="small" style={{ color: 'var(--red)', marginTop: 6 }}>{t('Enter how long it took (at least 1 minute).')}</div>}
    {dur > MAX_DURATION_MIN && <div className="small" style={{ color: 'var(--red)', marginTop: 6 }}>{t('That’s more than a day. Keep it to 24 hours or less.')}</div>}
    <div style={{ height: 8 }} />
    <SelectRow icon="dumbbell" title={t('Routine')} value={routineId} options={options} onChange={setRoutineId} />
    <div style={{ height: 18 }} />
    <Button variant="primary" onClick={submit}>{t('Continue')}</Button>
    {/* The same day written out as text instead (components/TypedWorkoutSheet.jsx). */}
    <div style={{ height: 8 }} />
    <Button variant="ghost" icon="pencil" data-typed-open onClick={() => { close(); typedWorkoutSheet({ date, time, dur }) }}>{t('Type it out instead')}</Button>
  </>
}
// Three ways out when the day already has a workout. Replacing with several on that day means
// picking which one; the rest of the day is left alone. A workout with photos or videos says
// they come along.
function SameDayChoice({ iso, existing, onReplace, onAdd, close }) {
  return <div style={{ textAlign: 'center', padding: '4px 0' }}>
    <h3 style={{ marginBottom: 8 }}>{fmtDate(iso, true)}</h3>
    <div className="muted" style={{ marginBottom: 18, lineHeight: 1.5 }}>{t('There is already a workout on that day.')}</div>
    {existing.map(w => {
      // Replacing re-logs the sets; the photos and videos move to the new record (completeBackfill).
      const n = workoutMediaOf(w, Infinity).length
      return <div key={w.id} style={{ marginBottom: 8 }}>
        <button className="btn danger" onClick={() => onReplace(w.id)}>{existing.length > 1 ? t('Replace') + ' · ' + w.name : t('Replace')}</button>
        {n > 0 && <div className="small dim samed-media" style={{ marginTop: 4 }}>{tn('Its photo or video moves to the new workout.', 'Its {0} photos or videos move to the new workout.', n)}</div>}
      </div>
    })}
    <button className="btn primary" onClick={onAdd}>{t('Add as second workout')}</button>
    <div style={{ height: 8 }} />
    <Button variant="ghost" className="dim" onClick={close}>{t('Cancel')}</Button>
  </div>
}
// History's button hands this its click event; only a day from the plan counts as `initial`.
export function logPastWorkoutSheet(initial) {
  if (S().active) { toast(t('Finish the current workout first.')); return }
  const from = typeof initial?.iso === 'string' ? initial : null
  ui().openSheet(close => <LogPastWorkout initial={from} close={close} />)
}
// The same sheet's "Type it out instead": one exercise per line, filed through lib/log-workout.js.
export function typedWorkoutSheet(initial) {
  if (S().active) { toast(t('Finish the current workout first.')); return }
  const pickExercise = (onPick, opts) => { const picker = exercisePicker(ex => { picker.close(); onPick(ex) }, opts) }
  ui().openSheet(close => <TypedWorkout initial={initial} close={close} pickExercise={pickExercise} />)
}
// A backfilled session is built the way a live one is (buildCombinedEntries → buildPlannedEntry),
// so its entries carry the same stamps: the routine list, per-entry rid and the plan, no
// top-level routineId. One routine from the picker, or every routine of a missed combined day.
// Only from the history before that day (historyAsOf): a session logged later must not hand its
// progression back to the day it skipped.
function beginBackfill({ iso, time, durationMin, routineIds, replaceId }) {
  const st = S()
  const start = backfillStart(iso, time)
  const past = historyAsOf(st, { d: iso, start, replaceId })
  const { entries, routineIds: rids, routines } = buildCombinedEntries(past, routineIds || [])
  update(s => {
    s.active = {
      id: uid(), d: iso, start,
      routineIds: rids,
      name: routines.length ? deriveSessionName(routines.map(r => r.name)) : t('Freestyle'),
      bw: null, cur: 0, entries,
      backfill: { durationMin, replaceId: replaceId || null },
      // Same layout snapshot as a live session (see beginWorkout).
      workoutView: st.workoutView || 'cards',
    }
  })
  useUI.getState().stopRest()
  navToWorkout()
}

/* ============================ add a routine mid-session ============================ */
// The workout header ⋮ → Add routine. Single-pick: a routine already in the session, or one
// with no exercises, is shown disabled and tagged. Picking one appends its entries (each
// stamped with its `rid`), extends `s.active.routineIds`, and re-derives the session name.
// `s.active.cur` is left where it is — the appended block is reached by scrolling / Next.
function AddRoutineToSession({ close }) {
  const st = useStore(s => s.S)
  const active = st.active
  if (!active) return null
  const inSession = new Set([].concat(active.routineIds || []))
  const add = r => {
    const entries = buildSessionEntries(sessionHistory(st), r).map(e => ({ ...e, rid: r.id }))
    update(s => {
      if (!s.active) return
      // A session kept out of progression as a whole (the header ⋮) keeps the routine's
      // exercises out too, the same as an exercise added on its own.
      s.active.entries.push(...entries.map(e => joinSessionNoProg(s.active, e)))
      s.active.routineIds = [...[].concat(s.active.routineIds || []), r.id]
      if (!s.active.customName) {
        s.active.name = deriveSessionName(s.active.routineIds.map(id => s.routines.find(x => x.id === id)?.name).filter(Boolean))
      }
    })
    close()
    toast(t('{0} added ({1})', r.name, exCount(r.ex.length)))
  }
  return <>
    <h3>{t('Add routine')}</h3>
    <div className="list">
      {st.routines.map(r => {
        const already = inSession.has(r.id)
        const empty = !(r.ex || []).length
        const disabled = already || empty
        return <div key={r.id} className={'item' + (disabled ? ' disabled' : '')} aria-disabled={disabled || undefined}
          {...tappable(disabled ? null : () => add(r))}>
          <span className="lrow-i"><Icon name={glyphOf(r.emoji)} /></span>
          <div className="grow"><div className="tt">{r.name}</div><div className="ss">{exCount(r.ex.length)}</div></div>
          {already ? <span className="tag">{t('already added')}</span> : empty ? <span className="tag">{t('no exercises')}</span> : <Icon name="chevronRight" className="chev" />}
        </div>
      })}
    </div>
  </>
}
export function addRoutineToSessionSheet() {
  if (!S().active) return
  ui().openSheet(close => <AddRoutineToSession close={close} />)
}

/* ============================ exercise notes ============================
   Two notes, one sheet, because from the user's side it is one question — "what do I want to
   remember about this exercise?" — with two different lifetimes:

     · today's note belongs to this session and is stored on the workout entry. It is history:
       what happened, how it felt. The PIN is the user saying "this one is for next time", which
       only they can know at the moment of writing — see pinnedNoteFor.
     · the standing note belongs to the exercise itself and lives in S.exNotes. Seat height, pin
       position, a form cue. True every session, so it is shown every session and never expires.

   A routine's own `note` (a plan's instruction for this exercise) is edited in the config sheet
   and is deliberately not here: it belongs to the plan, not to the day or to the movement. */
function ExerciseNote({ entryIdx, close }) {
  const noteRef = useRef(null)
  const onNoteFocus = useSheetKeyboard(noteRef)
  const st = useStore(s => s.S)
  const update = useStore(s => s.update)
  const A = st.active
  const editing = !!A?.editingWorkoutId
  const entry = A ? A.entries[entryIdx] : null
  const ex = entry ? exOr(entry.id) : null
  const [note, setNote] = useState(entry?.note || '')
  const [pin, setPin] = useState(!!entry?.notePin)
  const [standing, setStanding] = useState(entry ? (st.exNotes?.[entry.id] || '') : '')
  // Only true at one gym ("seat 4" on that brand of machine): pinned at the active gym (lib/journal.js).
  const gym = !editing ? activeGym(st) : null
  const [atGym, setAtGym] = useState(gym && entry ? gymNoteText(st, gym.id, entry.id) : '')
  useEffect(() => { if (!entry) close() }, [!entry])
  if (!entry) return null

  const save = () => {
    const today = note.trim().slice(0, NOTE_MAX)
    const always = standing.trim().slice(0, NOTE_MAX)
    update(s => {
      const e = s.active?.entries?.[entryIdx]
      if (e) {
        if (today) { e.note = today; if (pin) e.notePin = true; else delete e.notePin }
        else { delete e.note; delete e.notePin }
      }
      if (!editing) {
        s.exNotes = s.exNotes || {}
        if (always) s.exNotes[entry.id] = always
        else delete s.exNotes[entry.id]
      }
      if (gym && atGym.trim() !== gymNoteText(st, gym.id, entry.id)) s.gymNotes = withGymNote(s.gymNotes, gym.id, entry.id, atGym)
    })
    close()
  }

  return <>
    <h3 className={exerciseNameClass(ex)}>{exerciseNameFor(ex)}</h3>
    <div className="small muted" style={{ marginBottom: 6 }}>{t('This session')}</div>
    <textarea ref={noteRef} className="input" rows={3} maxLength={NOTE_MAX} value={note}
      placeholder={t('How it went, what to change. Saved with today’s workout.')}
      onFocus={onNoteFocus} onChange={e => setNote(e.target.value)} />
    <div style={{ height: 10 }} />
    <div className="sect-b">
      <Row icon="pin" iconTint="var(--yellow)" title={t('Show this next time')}
        subtitle={t('Brings it up again the next time you train this exercise.')}>
        <Switch checked={pin} onChange={setPin} disabled={!note.trim()} />
      </Row>
    </div>
    {!editing && <>
      <div style={{ height: 18 }} />
      <div className="small muted" style={{ marginBottom: 6 }}>{t('Always for this exercise')}</div>
      <textarea className="input" rows={2} maxLength={NOTE_MAX} value={standing}
        placeholder={t('Seat height, pin position, a form cue. Shown every session.')}
        onChange={e => setStanding(e.target.value)} />
    </>}
    {gym && <>
      <div style={{ height: 18 }} />
      <div className="small muted" style={{ marginBottom: 6 }}><Icon name="mapPin" style={{ marginInlineEnd: 4, verticalAlign: '-2px' }} />{t('Only at {0}', gymLabel(gym))}</div>
      <textarea className="input" rows={2} maxLength={NOTE_MAX} value={atGym}
        placeholder={t('The machine here, the rack you like. Shown when you train at this gym.')}
        onChange={e => setAtGym(e.target.value)} />
    </>}
    <div style={{ height: 18 }} />
    <Button variant="primary" onClick={save}>{t('Save')}</Button>
  </>
}
export const exerciseNoteSheet = entryIdx => ui().openSheet(close => <ExerciseNote entryIdx={entryIdx} close={close} />)

// A note on one set (lib/set-notes.js): the set menu's Note, or a tap on the note under the row.
// Saved on the row, so it goes with the workout when it is finished, and with the set when the
// set is removed.
function SetNote({ entryIdx, setIdx, title, close }) {
  const noteRef = useRef(null)
  const onNoteFocus = useSheetKeyboard(noteRef)
  const row = useStore(s => s.S.active?.entries?.[entryIdx]?.sets?.[setIdx])
  const update = useStore(s => s.update)
  const [had] = useState(() => setNoteOf(row))
  const [note, setNote] = useState(had)

  useEffect(() => { if (!row) close() }, [!row])
  if (!row) return null

  const save = text => {
    update(s => {
      const rows = s.active?.entries?.[entryIdx]?.sets
      if (rows?.[setIdx]) rows[setIdx] = withSetNote(rows[setIdx], text)
    }, true)
    close()
  }

  return <>
    <h3>{title || t('Set note')}</h3>
    <textarea ref={noteRef} className="input" rows={2} maxLength={SET_NOTE_MAX} value={note}
      placeholder={t('Grip slipped, a little twinge, felt easy…')} aria-label={t('Set note')}
      onFocus={onNoteFocus} onChange={event => setNote(event.target.value)} />
    <div style={{ height: 18 }} />
    <Button variant="primary" onClick={() => save(note)}>{t('Save')}</Button>
    {had && <><div style={{ height: 8 }} /><Button variant="ghost" className="dim" icon="trash" onClick={() => save('')}>{t('Remove note')}</Button></>}
  </>
}

export const setNoteSheet = (entryIdx, setIdx, title) =>
  ui().openSheet(close => <SetNote entryIdx={entryIdx} setIdx={setIdx} title={title} close={close} />)

/* The session note: how the whole workout went, as opposed to how one exercise went. It lives
   on the active session, so buildCompletedWorkout carries it onto the finished workout and it
   shows up again in history — where it stays editable. Written here rather than only after the
   fact because "notes you can write during a workout" is the point; a note you can only add
   once the session is filed is a different, smaller feature. */
function SessionNote({ close }) {
  const noteRef = useRef(null)
  const onNoteFocus = useSheetKeyboard(noteRef)
  const st = useStore(s => s.S)
  const update = useStore(s => s.update)
  const A = st.active
  const [note, setNote] = useState(A?.note || '')
  useEffect(() => { if (!A) close() }, [!A])
  if (!A) return null

  const save = () => {
    const text = note.trim().slice(0, NOTE_MAX)
    update(s => { if (!s.active) return; if (text) s.active.note = text; else delete s.active.note })
    close()
  }

  return <>
    <h3>{t('Session note')}</h3>
    <textarea ref={noteRef} className="input" rows={4} maxLength={NOTE_MAX} value={note}
      placeholder={t('How the session went as a whole.')}
      onFocus={onNoteFocus} onChange={e => setNote(e.target.value)} />
    <div style={{ height: 18 }} />
    <Button variant="primary" onClick={save}>{t('Save')}</Button>
  </>
}
export const sessionNoteSheet = () => ui().openSheet(close => <SessionNote close={close} />)

function RenameWorkout({ close }) {
  const inputRef = useRef(null)
  const onFocus = useSheetKeyboard(inputRef)
  const st = useStore(s => s.S)
  const update = useStore(s => s.update)
  const A = st.active
  const [name, setName] = useState(A?.name || '')
  useEffect(() => { if (!A) close() }, [!A])
  if (!A) return null

  const trimmed = name.trim().slice(0, 60)
  const canSave = trimmed.length > 0

  const save = () => {
    if (!canSave) return
    update(s => {
      if (!s.active) return
      s.active.name = trimmed
      s.active.customName = true
    })
    close()
  }

  return <>
    <h3>{t('Rename workout')}</h3>
    <input ref={inputRef} className="input" type="text" autoFocus maxLength={60} value={name}
      placeholder={t('Workout title')}
      onFocus={onFocus} onChange={e => setName(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter' && canSave) save() }} />
    <div style={{ height: 18 }} />
    <Button variant="primary" disabled={!canSave} onClick={save}>{t('Save')}</Button>
  </>
}
export const renameWorkoutSheet = () => ui().openSheet(close => <RenameWorkout close={close} />)

// A superset's own name and rest between rounds (#292), from the routine editor.
// A group's settings: its name, and how it is done (lib/circuit.js). A superset at your own pace,
// or on the clock: a circuit, an AMRAP, an EMOM, intervals or the run/walk program. Each type shows
// only what it needs, so an EMOM asks for two numbers and nothing else.
const CIRCUIT_TYPES = ['superset', 'circuit', 'amrap', 'emom', 'intervals', 'runwalk']
const typeOf = c => (!c ? 'superset' : c.program === 'runwalk' ? 'runwalk' : c.mode)
function SupersetSettings({ meta, onSave, close, single = false }) {
  const inputRef = useRef(null)
  const onFocus = useSheetKeyboard(inputRef)
  const [name, setName] = useState(meta.name || '')
  const [rest, setRest] = useState(meta.rest || 0)
  const [circuit, setCircuitCfg] = useState(cleanCircuit(meta.circuit))
  const type = typeOf(circuit)
  const patch = p => setCircuitCfg(c => cleanCircuit({ ...c, ...p }))
  const save = () => { onSave({ name: name.trim().slice(0, SG_NAME_MAX), rest, circuit }); close() }
  const pick = v => setCircuitCfg(v === 'superset' ? null : defaultCircuit(v))
  const typeName = v => (v === 'superset' ? t('Superset') : modeName(v === 'runwalk' ? { program: 'runwalk' } : { mode: v }))
  const timeRow = (icon, title, field, { min = 0, max = REST_MAX, off = null } = {}) => <Row icon={icon} iconTint="var(--orange)" title={title}
    value={fmtDuration(circuit[field], off ? { off } : {})} accessory="chevron"
    onClick={() => durationSheet({ title, value: circuit[field], min, max, off, onDone: v => patch({ [field]: v }) })} />
  const countRow = (icon, title, field, min, max) => <Row icon={icon} title={title}>
    <Stepper value={circuit[field]} min={min} max={max} decimal={false} ariaLabel={title} onChange={v => patch({ [field]: v })} />
  </Row>
  const roundRest = <Row icon="timer" iconTint="var(--orange)" title={t('Rest after each round')}
    value={rest > 0 ? fmtRest(rest) : type === 'superset' ? t('Longest exercise rest') : t('Off')} accessory="chevron"
    onClick={() => durationSheet({ title: t('Rest after each round'), value: rest, max: REST_MAX, off: type === 'superset' ? t('Longest exercise rest') : t('Off'),
      footer: type === 'superset' ? t('Without one, the superset rests as long as its longest exercise rest.') : null, onDone: setRest })} />
  return <>
    <h3>{type === 'superset' ? t('Superset') : typeName(type)}</h3>
    <input ref={inputRef} className="input" type="text" maxLength={SG_NAME_MAX} value={name}
      placeholder={t('Name, e.g. Arm finisher')} onFocus={onFocus} onChange={e => setName(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter') save() }} />
    <div style={{ height: 12 }} />
    <div className="list">
      <SelectRow icon="stopwatch" title={t('How it runs')} sheetTitle={t('How it runs')} value={type} onChange={pick}
        options={CIRCUIT_TYPES.filter(v => !(single && v === 'superset')).map(v => ({ value: v, label: typeName(v), subtitle: t(MODE_HINT[v]) }))} />
    </div>
    {circuit && <div className="small dim" style={{ margin: '6px 2px 0' }}>{t(MODE_HINT[type])}</div>}
    <div style={{ height: 12 }} />
    <div className="list">
      {type === 'superset' && roundRest}
      {type === 'circuit' && <>{countRow('repeat', t('Rounds'), 'rounds', 1, 50)}{timeRow('timer', t('Rest between stations'), 'gap', { max: 300, off: t('Off') })}{roundRest}</>}
      {type === 'amrap' && timeRow('stopwatch', t('Time cap'), 'cap', { min: 60, max: 3600 })}
      {type === 'emom' && <>{timeRow('stopwatch', t('A new interval every'), 'every', { min: 10, max: 600 })}{countRow('repeat', t('Intervals'), 'count', 1, 99)}</>}
      {type === 'intervals' && <>{timeRow('bolt', t('Work'), 'work', { min: 5, max: 3600 })}{timeRow('timer', t('Rest'), 'rest', { max: 600, off: t('Off') })}{countRow('repeat', t('Rounds'), 'rounds', 1, 50)}{roundRest}</>}
      {type === 'runwalk' && <>{countRow('figureRun', t('Level'), 'level', 1, RUNWALK.length)}
        <Row icon="info" title={t('Run {0}, walk {1}, {2} times', fmtDuration(circuit.work), fmtDuration(circuit.rest), circuit.rounds)} subtitle={t('After a {0} warm-up walk.', fmtDuration(RUNWALK_WARM))} /></>}
    </div>
    {circuit && <div className="small dim" style={{ margin: '6px 2px 0' }}>{t('Each exercise is a station. Its own reps and weight are what one round asks for.')}</div>}
    <div style={{ height: 18 }} />
    <Button variant="primary" onClick={save}>{t('Save')}</Button>
  </>
}
export const supersetSheet = (meta, onSave, opts = {}) => ui().openSheet(close => <SupersetSettings meta={meta} onSave={onSave} close={close} single={!!opts.single} />)
