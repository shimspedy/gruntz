import { CircuitResults } from './components/CircuitCard.jsx'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from './store/useStore.js'
import { exUnitOf, exUnitTag, viewEntry } from './lib/ex-unit.js'
import { EXIDX, isAssisted } from './lib/exercises.js'
import { workoutGymLabel } from './lib/gym-inventory.js'
import { withDayApart } from './lib/day-sessions.js'
import { workoutKcal } from './lib/active-energy.js'
import { fmtDate, fmtNum, exerciseNameText, fmtVol, fmtWeight, fmtDur, durPart, todayISO, exCount, DAYN, DAYS, weekOrder, weekStartOf, weekKey, weekDayOffset, MONTHS_LONG } from './lib/format.js'
import { effectiveRoutineIds, workoutDay, workoutVolume, sessionVolume, countsWarmups, setsDone, sessionSections, setLabel, NOTE_MAX } from './lib/history.js'
import { t, tn, exerciseNameFor, exerciseNameClass } from './lib/i18n.js'
import { nameIn } from './lib/a11y-name.js'
import { nav, closeThenNav } from './lib/nav.js'
import { Thumb } from './components/Media.jsx'
import WorkoutMediaSection, { workoutMediaCount } from './components/WorkoutMedia.jsx'
import { workoutSetVideos } from './lib/set-videos.js'
import { workoutMediaOf } from './lib/media-refs.js'
import Stepper from './components/Stepper.jsx'
import DateField from './components/DateField.jsx'
import Icon from './components/Icon.jsx'
import { Button, Segmented, Row } from './components/ui.jsx'
import { glyphOf } from './lib/glyphs.js'
import { printWorkout } from './lib/report-print.js'
import { formulaOf } from './lib/onerm.js'
import { setTrendOn, setTrendsFor, lastTimeBefore, trendGlyph, trendLabel } from './lib/set-trend.js'
import { setNoteOf } from './lib/set-notes.js'
import { setTagOf, setTagName } from './lib/set-tags.js'
import { entryDbLoad } from './lib/dumbbells.js'
import { MOBILE, shareExportBlob } from './lib/mobile.js'
import { speedUnitOf } from './lib/speed.js'
import { savedEntryRecords, liveRecordsOn } from './lib/set-records.js'
import { RecordBadge } from './components/SetRecord.jsx'
import { isWarmupRow, hasCompletedWork, isSideSet } from './lib/workout-model.js'
import { entryTimes } from './lib/exercise-time.js'
import { saveSessionAsRoutine, routineFromSession } from './lib/session-routines.js'
import { shareRoutineSheet } from './components/RoutineShare.jsx'
import { useSheetKeyboard, tappable } from './lib/use-sheet-keyboard.js'
import { workoutFit, fitFileName } from './lib/fit-export.js'
import { deriveSessionName } from './lib/session-merge.js'
import { workoutsOn } from './lib/backfill.js'
import { moveWorkout, sameWorkout, startTimeOf, durationMinOf, setWorkoutDuration, MAX_DURATION_MIN, endsInFuture } from './lib/workout-date.js'
import { editCompletedSession } from './lib/session-edit.js'
import { stampWorkout } from './lib/sync-merge.js'
import { hrLabel } from './lib/heart-rate.js'
import { workoutText } from './lib/workout-text.js'
import ShareWorkout from './components/ShareWorkout.jsx'
import { streakWeeks } from './lib/streak-explain.js'
import { recoveryDays, recoveryOn } from './lib/recovery-sessions.js'
import { recoverySheet, RecoveryRow } from './components/RecoverySheet.jsx'
import { activityDays, activitiesOn } from './lib/activities.js'
import { activitySheet, ActivityRow } from './components/ActivitySheet.jsx'
import { StreakSummary, StreakLegend, WeekMark, WeekNote } from './components/StreakCalendar.jsx'
import { copyText } from './lib/clipboard.js'
import { queueRemaining, pinState } from './lib/queue.js'
import { DAY_NOTE_TAGS, DAY_NOTE_LABEL, DAY_NOTE_ICON, dayNoteOf, dayNoteLine, canNoteDay, withDayNote } from './lib/day-notes.js'
import { isOn } from './lib/modules.js'
import { S, update, ui, toast, menuSheet, confirmSheet } from './sheetDialogs.jsx'
import { exerciseDetailSheet, exerciseHistorySheet } from './sheetExerciseDetail.jsx'
import { repeatWorkout, logPastWorkoutSheet } from './sheetSession.jsx'
import { AutoEndedNote } from './sheetFinish.jsx'

/* ============================ day override / assign ============================ */
function DayOverride({ iso, close }) {
  const st = useStore(s => s.S)
  const hasOvr = st.dayPlan[iso] !== undefined
  // A fulfilled pin (a coach session pinned here and since done) reads as no override, as it does
  // everywhere else — the row to clear the leftover entry stays.
  const changed = hasOvr && pinState(st, st.dayPlan[iso], todayISO(), iso) !== 'done'
  // The plan the day would have without its override — the weekday's routines, and in a coach
  // week the queue's session for the day in front of them, same as the Home row shows.
  const { [iso]: _ovr, ...noOvr } = st.dayPlan
  const weeklyNames = effectiveRoutineIds({ ...st, dayPlan: noOvr }, iso).map(id => st.routines.find(r => r.id === id)?.name).filter(Boolean)
  // A weekday can hold several routines; the per-date override stays single-pick, so picking
  // one here collapses a combined day to it (docs/dev/COMBINE_ROUTINES.md §8). The check marks
  // show everything currently planned for the day.
  const effIds = effectiveRoutineIds(st, iso)
  // A planned day in the past with nothing logged was missed — or trained and never logged,
  // like a run you forgot to start the app for (#284). Logging it opens "Log a past workout" on
  // that date with the day's routines picked, where the time and the duration can still change.
  const missed = iso < todayISO() && effIds.length > 0 && !workoutsOn(st, iso).length
  const logIt = () => { close(); logPastWorkoutSheet({ iso, routineIds: effIds }) }
  // A note on a day off (#261, lib/day-notes.js): offered on today and past days with nothing
  // logged, kept in view on any day that already has one. Quiet on purpose: a row, not a button.
  const note = dayNoteOf(st, iso)
  const recs = recoveryOn(st, iso)
  const acts = activitiesOn(st, iso)
  const canNote = !!note || (canNoteDay(iso) && !workoutsOn(st, iso).length)
  // The coach week's sessions still to do come first, in slot order: picking one here pins it
  // to this day — the same per-date override, read back by queueNext (lib/queue.js). A session
  // already pinned to another day says so in place of its exercise count. Done sessions and
  // your own routines follow in the plain list.
  const remaining = queueRemaining(st)
  // Your own rotation's pass (its rotationId matches the saved rotation) is your loop, not a coach's week.
  const ownLoop = !!st.queue && !!st.rotation && st.queue.rotationId === st.rotation.id
  const coach = remaining.map(id => st.routines.find(r => r.id === id)).filter(Boolean)
  // Active pins straight from the plan (earliest day per session, today or later) — not the
  // row's 'pinned' items, which leave out the session pinned to today itself.
  const pinnedOn = Object.entries(st.dayPlan).filter(([d, id]) => d >= todayISO() && remaining.includes(id)).sort()
    .reduce((m, [d, id]) => (m[id] ? m : { ...m, [id]: d }), {})
  const set = v => {
    update(s => { if (!v) delete s.dayPlan[iso]; else s.dayPlan[iso] = v })
    close()
    toast(v === '' ? t('Back to weekly plan') : v === 'rest' ? t('{0} set to rest', fmtDate(iso)) : t('{0} planned for {1}', (st.routines.find(r => r.id === v) || {}).name, fmtDate(iso)))
  }
  const row = r => <div key={r.id} className="item" {...tappable(() => set(r.id))}>
    <span className="lrow-i"><Icon name={glyphOf(r.emoji)} /></span>
    <div className="grow"><div className="tt">{r.name}</div><div className="ss">{pinnedOn[r.id] && pinnedOn[r.id] !== iso ? fmtDate(pinnedOn[r.id], true) : exCount(r.ex.length)}</div></div>
    {effIds.includes(r.id) && <Icon name="check" className="accent" />}</div>
  return <>
    <h3>{fmtDate(iso, true)}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>{t('Weekly plan:')} {weeklyNames.length ? deriveSessionName(weeklyNames) : t('Rest')}{changed && <span style={{ color: 'var(--orange-ink)' }}> · {t('changed for this day')}</span>}<br />{t('Sick, missed a day or want a different session? Pick what to train instead.')}</div>
    {missed && <div style={{ marginBottom: 14 }}><Button variant="primary" icon="checkCircle" onClick={logIt}>{t('Log this workout')}</Button></div>}
    {canNote && <div className="day-note" style={{ marginBottom: 14 }}>
      <div className="item day-note-row" {...tappable(() => dayNoteSheet(iso))}>
        <span className="lrow-i" style={{ background: 'var(--surface-3)' }}><Icon name={note?.tag ? DAY_NOTE_ICON[note.tag] : 'note'} /></span>
        <div className="grow">{note
          ? <><div className="tt">{note.tag ? t(DAY_NOTE_LABEL[note.tag]) : t('Day note')}</div>{note.text && <div className="ss" style={{ whiteSpace: 'pre-wrap' }}>{note.text}</div>}</>
          : <div className="tt">{t('Add a note for this day')}</div>}</div>
        <Icon name={note ? 'pencil' : 'plus'} className="chev" />
      </div>
    </div>}
    {/* Activities on this day (lib/activities.js): a run, a match. Logged by hand here too. */}
    {(acts.length > 0 || iso <= todayISO()) && <div className="day-note day-recov" style={{ marginBottom: 14 }}>
      {acts.map(a => <ActivityRow key={a.id} a={a} showDate={false} />)}
      {iso <= todayISO() && <div className="item act-row" {...tappable(() => { close(); activitySheet({ day: iso }) })}>
        <span className="lrow-i act-i" aria-hidden="true"><Icon name="figureRun" /></span>
        <div className="grow"><div className="tt">{t('Log an activity')}</div><div className="ss">{t('A run, a ride, a match')}</div></div>
        <Icon name="plus" className="chev" />
      </div>}
    </div>}
    {/* Recovery sessions on this day (lib/recovery-sessions.js), and a way to log one on a past day or today. */}
    {(recs.length > 0 || iso <= todayISO()) && <div className="day-note day-recov" style={{ marginBottom: 14 }}>
      {recs.map(r => <RecoveryRow key={r.id} r={r} showDate={false} />)}
      {iso <= todayISO() && <div className="item rec-row" {...tappable(() => { close(); recoverySheet({ day: iso }) })}>
        <span className="lrow-i rec-i" aria-hidden="true"><Icon name="sparkles" /></span>
        <div className="grow"><div className="tt">{t('Log recovery')}</div><div className="ss">{t('Sauna, ice bath, massage, mobility')}</div></div>
        <Icon name="plus" className="chev" />
      </div>}
    </div>}
    {coach.length > 0 && <>
      <h4 className="sec" style={{ marginTop: 0 }}>{ownLoop ? t('Your loop') : t('Coach week')}</h4>
      <div className="list" style={{ marginBottom: 8 }}>{coach.map(row)}</div>
    </>}
    <div className="list">
      {st.routines.filter(r => !remaining.includes(r.id)).map(row)}
      <div className="item" {...tappable(() => set('rest'))}><span className="lrow-i" style={{ background: 'var(--surface-3)' }}><Icon name="moon" /></span><div className="grow"><div className="tt">{t('Rest / skip this day')}</div></div>{effIds.length === 0 && <Icon name="check" className="accent" />}</div>
      {hasOvr && <div className="item" {...tappable(() => set(''))}><span className="lrow-i" style={{ background: 'var(--surface-3)' }}><Icon name="reset" /></span><div className="grow"><div className="tt">{t('Back to weekly plan')}</div></div></div>}
    </div>
  </>
}
export const dayOverrideSheet = iso => ui().openSheet(close => <DayOverride iso={iso} close={close} />)

// Why a day went without training (#261): one quick pick, a line of text, or both. Saving an
// empty note takes it away (a stamped clear, lib/day-notes.js withDayNote), and so does Remove.
function DayNote({ iso, close }) {
  const noteRef = useRef(null)
  const onNoteFocus = useSheetKeyboard(noteRef)
  const st = useStore(s => s.S)
  const had = dayNoteOf(st, iso)
  const [tag, setTag] = useState(had?.tag || null)
  const [text, setText] = useState(had?.text || '')
  const write = v => {
    update(s => { s.dayNotes = withDayNote(s.dayNotes, iso, v) })
    close()
  }
  const save = () => {
    const clean = text.trim().slice(0, NOTE_MAX)
    if (!tag && !clean && !had) { close(); return }
    write({ tag, text: clean })
    toast(tag || clean ? t('Noted. See you next session!') : t('Note removed'))
  }
  const remove = () => { write(null); toast(t('Note removed')) }
  return <>
    <h3>{fmtDate(iso, true)}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>{t('Life happens. Leave yourself a note, and the missed-day nudge lets this one go.')}</div>
    <div className="chips" style={{ margin: '0 0 12px' }}>
      {DAY_NOTE_TAGS.map(k => <button key={k} className={'chip nocap ichip' + (tag === k ? ' on' : '')} aria-pressed={tag === k}
        onClick={() => setTag(tag === k ? null : k)}><Icon name={DAY_NOTE_ICON[k]} />{t(DAY_NOTE_LABEL[k])}</button>)}
    </div>
    <textarea ref={noteRef} className="input" rows={3} maxLength={NOTE_MAX} value={text}
      placeholder={t('Anything else? (optional)')}
      onFocus={onNoteFocus} onChange={e => setText(e.target.value)} />
    <div style={{ height: 18 }} />
    <Button variant="primary" onClick={save}>{t('Save')}</Button>
    {had && <><div style={{ height: 10 }} /><Button variant="ghost" icon="trash" onClick={remove}>{t('Remove note')}</Button></>}
  </>
}
export const dayNoteSheet = iso => ui().openSheet(close => <DayNote iso={iso} close={close} />)

// Plan → Schedule → a weekday. One sheet for the whole day: tap routines to put them on it or
// take them off (two or more make a combined day, docs/dev/COMBINE_ROUTINES.md), in the order
// tapped, which is the order the session runs them; "Rest day" clears it. The sheet stays open
// for a second pick, so "Done" closes it. The weekday never stores [] (the key goes instead).
function DayAssign({ day, close }) {
  const st = useStore(s => s.S)
  const cur = [].concat(st.week[day] || [])
  const toggle = id => update(s => {
    const ids = [].concat(s.week[day] || [])
    const next = ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]
    if (next.length) s.week[day] = next; else delete s.week[day]
  })
  const rest = () => { update(s => { delete s.week[day] }); close() }
  return <>
    <h3 style={{ marginBottom: 2 }}>{t(DAYN[day])}</h3>
    <div className="muted small" style={{ marginBottom: 10 }}>{t('Pick one routine, or more to train them together.')}</div>
    <div className="list menu-list">
      <div className="item menu-item" {...tappable(rest)}><span className="lrow-i" style={{ background: 'var(--surface-3)' }}><Icon name="moon" /></span><div className="grow"><div className="tt">{t('Rest day')}</div></div><span className={'menu-on' + (!cur.length ? ' is-on' : '')}><Icon name="check" /></span></div>
      {st.routines.map(r => {
        const on = cur.includes(r.id)
        return <div key={r.id} className="item menu-item" aria-pressed={on} {...tappable(() => toggle(r.id))}>
          <span className="lrow-i"><Icon name={glyphOf(r.emoji)} /></span>
          <div className="grow"><div className="tt">{r.name}</div><div className="ss">{exCount(r.ex.length)}</div></div>
          <span className={'menu-on' + (on ? ' is-on' : '')}><Icon name="check" /></span>
        </div>
      })}
    </div>
    {/* Two or more on one day (#908): one combined session, or each its own session with its own
        Start on Home (a run in the morning, the ankle work at night). */}
    {cur.length > 1 && <div style={{ marginTop: 14 }}>
      <div className="small muted" style={{ marginBottom: 6 }}>{t('Train them')}</div>
      <Segmented value={st.weekApart?.[day] === true ? 'apart' : 'together'}
        onChange={v => update(s => { s.weekApart = withDayApart(s.weekApart, day, v === 'apart') })}
        options={[{ value: 'together', label: t('Together') }, { value: 'apart', label: t('Separately') }]} />
      <div className="small dim" style={{ marginTop: 6 }}>
        {st.weekApart?.[day] === true ? t('Each one is its own workout, with its own Start on Home.') : t('One workout, one after the other.')}
      </div>
    </div>}
    <div style={{ height: 12 }} />
    <Button variant="primary" onClick={close}>{t('Done')}</Button>
  </>
}
export const dayAssignSheet = day => ui().openSheet(close => <DayAssign day={day} close={close} />)

/* ============================ workout detail ============================ */
// Correcting when a saved session happened: typed in from another app, or logged on the wrong
// day. Only its place in history moves — the sets, the volume and the notes are the record, and
// the session keeps the length it had. The PR badges of the exercises it trained are worked out
// again, because "this was a record" is a claim about the sessions before it.
function WorkoutDateEdit({ w, onDone, close }) {
  const [date, setDate] = useState(w.d)
  const [time, setTime] = useState(startTimeOf(w))
  const today = todayISO()
  const save = () => {
    if (!date || date > today) { toast(t('Pick a day up to today')); return }
    // Nothing to do, and nothing to push: a no-op save and a workout deleted from another
    // sheet both just close.
    if (date === w.d && time === startTimeOf(w)) { close(); return }
    if (!(S().workouts || []).some(x => sameWorkout(x, w))) { close(); return }
    // It keeps its length, so the end it would have is what has to be in the past.
    if (endsInFuture(date, time, durationMinOf(w))) { toast(t('That’s still in the future. Try an earlier start.')); return }
    update(s => {
      const next = moveWorkout(s.workouts, w, date, time)
      if (next) s.workouts = next
    })
    close()
    onDone && onDone()
    toast(t('Workout moved'))
  }
  return <>
    <h3>{t('Change date & time')}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>{t('The session keeps its length. Personal records are worked out again from the new order.')}</div>
    <Row icon="calendar" title={t('Date')}>
      <DateField compact value={date} max={today} onChange={setDate} label={t('Date')} /></Row>
    <Row icon="clock" title={t('Start time')}>
      <input type="time" className="timef" value={time} onChange={e => setTime(e.target.value)} /></Row>
    <div style={{ height: 18 }} />
    <Button variant="primary" onClick={save}>{t('Save')}</Button>
  </>
}
export const workoutDateSheet = (w, onDone) => ui().openSheet(close => <WorkoutDateEdit w={w} onDone={onDone} close={close} />)

// Correcting how long a saved session ran — mostly the workout nobody ended until they got home
// (Discord). The start stays, the end follows it; the sets, the order of history and the badges
// do not depend on the length and are left alone.
function WorkoutDurationEdit({ w, onDone, close }) {
  const [dur, setDur] = useState(durationMinOf(w))
  // A cleared field reads as 0, and saving that made the session one minute long without a word
  // (QA 1.3.9): it is refused with the reason under the field, and the saved length stays.
  const durInvalid = !(dur >= 1)
  const durTooLong = dur > MAX_DURATION_MIN
  const save = () => {
    if (durInvalid) { toast(t('Enter how long it took (at least 1 minute).')); return }
    if (durTooLong) { toast(t('That’s more than a day. Keep it to 24 hours or less.')); return }
    let changed = false
    update(s => {
      const next = setWorkoutDuration(s.workouts, w, dur)   // at least a minute, however the field was left
      if (next) { s.workouts = next; changed = true }
    })
    close()
    if (!changed) return
    onDone && onDone()
    toast(t('Duration changed'))
  }
  return <>
    <h3>{t('Change duration')}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>{t('Forgot to finish on time? Set how long the session really took. It keeps its start time and its sets.')}</div>
    {/* min 0, not 1: the stepper would put a cleared field back to 1 as it lost focus to Save. */}
    {/* No max either: one would cut a typo down to a day on blur and save that without a word. */}
    <Stepper label={t('Duration')} unit={t('min')} value={dur} step={5} min={0} decimal={false} invalid={durInvalid || durTooLong} onChange={v => setDur(Math.round(v))} />
    {durInvalid && <div className="small" style={{ color: 'var(--red)', marginTop: 6 }}>{t('Enter how long it took (at least 1 minute).')}</div>}
    {durTooLong && <div className="small" style={{ color: 'var(--red)', marginTop: 6 }}>{t('That’s more than a day. Keep it to 24 hours or less.')}</div>}
    <div style={{ height: 18 }} />
    <Button variant="primary" onClick={save}>{t('Save')}</Button>
  </>
}
export const workoutDurationSheet = (w, onDone) => ui().openSheet(close => <WorkoutDurationEdit w={w} onDone={onDone} close={close} />)

function WorkoutDetail({ w, close, again }) {
  const noteRef = useRef(null)
  const onNoteFocus = useSheetKeyboard(noteRef)
  const st = useStore(s => s.S)
  const update = useStore(s => s.update)
  // The session note is editable here rather than only at the finish sheet: what you want to
  // record about a session is often clearer once you have looked at what you actually did.
  const [note, setNote] = useState(w.note || '')
  // A note written here is an edit of the saved workout, stamped for the sync to keep it over an
  // older copy of the same workout (stampWorkout) — and only when it changed, since a stamp
  // outranks what another device wrote since.
  const saveNote = () => update(s => {
    const rec = s.workouts.find(x => sameWorkout(x, w))
    if (!rec) return
    const text = note.trim().slice(0, NOTE_MAX)
    if (text === (rec.note || '')) return
    if (text) rec.note = text; else delete rec.note
    stampWorkout(rec)
  })
  // onBlur alone loses the note: Escape, the Android back gesture and swipe-to-dismiss all
  // close the sheet without ever moving focus out of the textarea. Flush on unmount too. The
  // ref is what makes that work — a cleanup closes over the note from its own render, which
  // is the empty string this started with.
  const latest = useRef(note)
  latest.current = note
  const initial = useRef(w.note || '')
  useEffect(() => () => {
    const text = latest.current.trim().slice(0, NOTE_MAX)
    if (text === initial.current) return
    update(s => {
      const rec = s.workouts.find(x => sameWorkout(x, w))
      if (!rec || text === (rec.note || '')) return   // deleted from this very sheet, or already saved
      if (text) rec.note = text; else delete rec.note
      stampWorkout(rec)
    })
  }, [])
  const nameOf = e => (EXIDX[e.id] ? exerciseNameFor(EXIDX[e.id]) : (e.n || e.id))
  // How long each exercise took, from its ticks (lib/exercise-time.js); none for imported history.
  const times = entryTimes(w)
  // Tapping an exercise opens its history (Discord 'Improvement ideas'): from one session to the
  // curve it sits on, which is the question a past workout raises most often.
  // Each set as logged, with its arrow against the same set last time (#907, lib/set-trend.js):
  // last time as the log stood before this workout, so an old one is never held against a later.
  const trendsOn = setTrendOn(st)
  // A per-side hold is one row per side: it says which, as a per-side lift does ("L 15×8 · R 15×7").
  const sideOfHold = s => ((s.side === 'L' || s.side === 'R') && Number(s.sec) > 0 && !(Number(s.r) > 0) && !isSideSet(s) ? s.side : '')
  const detailSets = e => {
    const ve = viewEntry(st, e)
    const last = trendsOn ? lastTimeBefore(st, w, e) : null
    const trends = last ? setTrendsFor(ve, viewEntry(st, { ...last, id: e.id }), { formula: formulaOf(st) }) : []
    // The same trophies the sets earned live (lib/set-records.js), against the workouts before this one.
    const recs = liveRecordsOn(st) ? savedEntryRecords(st, w, e, { as: entryDbLoad(e), formula: formulaOf(st) }) : []
    const unit = exUnitOf(st, e.id)
    const shown = ve.sets.map((s, j) => [s, j]).filter(([s]) => hasCompletedWork(s))
    if (!shown.length) return t('no sets')
    return shown.map(([s, j], k) => <Fragment key={j}>
      {k > 0 && '  ·  '}
      <span className="wd-set">{(sideOfHold(s) ? t(sideOfHold(s)) + ' ' : '') + setLabel(e.id, s, e.target, speedUnitOf(st)) + hrLabel(s)}{trends[j] && <span className={'settrend inline ' + (trends[j].dir > 0 ? 'up' : trends[j].dir < 0 ? 'down' : 'same')} role="img" aria-label={trendLabel(trends[j], unit)} title={trendLabel(trends[j], unit)}>{trendGlyph(trends[j])}</span>}{recs[j]?.length > 0 && <RecordBadge kinds={recs[j]} assisted={isAssisted(e.id)} />}{setNoteOf(s) && <Icon name="note" className="setnote-mark" role="img" aria-hidden="false" aria-label={t('Note: {0}', setNoteOf(s))} />}{setTagOf(s) && <span className="settag" role="img" style={{ '--tag': setTagOf(s).color }} aria-label={t('Colour tag: {0}', setTagName(setTagOf(s).id))}>{setTagOf(s).shape}</span>}</span>
    </Fragment>)
  }
  // Every set's note of an entry, numbered the way the workout numbers its rows (warm-ups apart).
  const setNotesOf = e => (e.sets || []).map((s, i) => ({ i, s })).filter(x => setNoteOf(x.s) && hasCompletedWork(x.s)).map(({ i, s }) => {
    const warm = isWarmupRow(s)
    const n = e.sets.slice(0, i + 1).filter(x => isWarmupRow(x) === warm).length
    return { i, label: warm ? t('Warm-up') + ' ' + n : t('Set {0}', s.side ? Math.ceil(n / 2) : n), note: setNoteOf(s) }
  })
  const entryRow = (e, i) => {
    const ex = EXIDX[e.id]
    // The row is not a button (card dismiss pass): the text opens the history, stretched over the row
    // (.tap-main), and the picture is its own button above it for the exercise's details.
    return <div key={i} className="row wd-ex tap-host" style={{ alignItems: 'flex-start' }}>
      {ex && <button type="button" className="wd-thumb" aria-label={nameIn(exerciseNameText(ex), t('Details'))} aria-haspopup="dialog" onClick={() => exerciseDetailSheet(ex)}><Thumb ex={ex} /></button>}
      <button type="button" className="grow item-open tap-main" aria-haspopup="dialog" onClick={() => exerciseHistorySheet(e.id)}><span className={`tt ${exerciseNameClass(ex)}`} style={{ fontWeight: 600 }}>{nameOf(e)} {w.prs && w.prs.includes(e.id) && <span className="pr"><Icon name="trophy" />PR</span>}</span>
        {/* An exercise in a unit of its own (#657) reads in it, and says which. */}
        <span className="ss">{detailSets(e)}{exUnitTag(st, e.id)}</span>
        {times[i] > 0 && <span className="small dim" style={{ marginTop: 3 }}>
          <Icon name="timer" style={{ fontSize: 'var(--fs-caption)', marginInlineEnd: 4, verticalAlign: '-1px' }} />{fmtDur(Math.max(times[i], 60000))}
        </span>}
        {e.note && <span className="small dim" style={{ marginTop: 3 }}>
          {e.notePin && <Icon name="pin" style={{ fontSize: 'var(--fs-caption)', marginInlineEnd: 4, verticalAlign: '-1px', color: 'var(--gold-ink)' }} />}{e.note}
        </span>}
        {/* Each set's own note (lib/set-notes.js), under the sets: "Set 2: grip slipped". */}
        {setNotesOf(e).map(n => <span key={n.i} className="small dim setnote-hist"><Icon name="note" />{n.label}: {n.note}</span>)}</button>
      <Icon name="chevronRight" className="chev" style={{ alignSelf: 'center' }} />
    </div>
  }
  // Exercises done as a superset stay together under a "Superset" label and one bar, the way the
  // routine editor shows them (Discord: "supersets aren't shown at all"). Adjacent entries with
  // the same tag, as in the workout itself; a workout finished before the tag was kept has none.
  const entryRows = units => units.map(unit => {
    if (unit.length < 2) return entryRow(w.entries[unit[0]], unit[0])
    return <div key={'ss' + unit[0]} className="wd-ss">
      <div className="ss-label"><Icon name="link" />{t('Superset')}</div>
      {unit.map(i => entryRow(w.entries[i], i))}
    </div>
  })
  // Copied with the note as it stands in the box, which may not be saved yet.
  const copyAsText = async () => {
    const rec = { ...(st.workouts.find(x => sameWorkout(x, w)) || w), note: note.trim() }
    toast(await copyText(workoutText(rec, { unit: st.unit, nameOf, speedUnit: speedUnitOf(st), warmups: countsWarmups(st), state: st })) ? t('Copied') : t('Could not copy'))
  }
  // A Garmin .fit activity (#447) of the saved record, for Garmin Connect's Import Data.
  const exportFit = () => {
    const rec = st.workouts.find(x => sameWorkout(x, w)) || w
    let bytes
    try { bytes = workoutFit(rec, { unit: st.unit, version: __APP_VERSION__ }) }
    catch (e) { toast(t('Could not create the file')); return }
    saveFitFile(new Blob([bytes], { type: 'application/vnd.ant.fit' }), fitFileName(rec))
  }
  const saveAsPdf = () => {
    saveNote()
    const rec = { ...(st.workouts.find(x => sameWorkout(x, w)) || w), note: note.trim() }
    printWorkout(st, rec, { owner: useStore.getState().user?.name || '' })
  }
  const shareAsImage = () => shareWorkoutSheet(st.workouts.find(x => sameWorkout(x, w)) || w)
  // A combined session's entries carry a `rid`; group them into per-routine sections in merge
  // order, with each section's supersets paired inside it (sessionSections, which "Copy as text"
  // reads the workout through too). A legacy single-routine workout (one routineIds, or no rid
  // anywhere) renders flat.
  // The note lives in a textarea that only writes on blur, and moving the workout re-keys a
  // legacy record — so whatever leaves this sheet flushes it first and stops the unmount hook
  // writing it a second time.
  const flushNote = () => {
    saveNote()
    initial.current = latest.current.trim().slice(0, NOTE_MAX)
  }
  const saveAsRoutine = () => confirmSheet({
    title: t('Save as routine?'),
    message: t('Create an independent routine from these exercise targets. Your workout history is kept.'),
    confirmText: t('Save'),
    onConfirm: () => {
      let id
      try { update(s => { id = saveSessionAsRoutine(s, w, w.name) }) }
      catch (e) { toast(t(e.message)); return }
      close()
      nav('/plan/r/' + id)
    }
  })
  // "Do the workout I just did": the session as a routine (the one Save as routine makes, never
  // saved here) behind a link (components/RoutineShare.jsx).
  const shareWithFriend = () => {
    let routine
    try { routine = routineFromSession(w, w.name, st.routines) } catch { toast(t('Nothing to share in this one.')); return }
    shareRoutineSheet(routine)
  }
  // Matched the way the edits above are, not by id: a workout from before ids has none, and
  // filtering on `x.id !== undefined` took every other one of them with it.
  const deleteWorkout = () => confirmSheet({ title: t('Delete workout?'), message: t('This removes it from your history for good.') + mediaGoesToo(S().workouts.find(x => sameWorkout(x, w))), confirmText: t('Delete'), danger: true, onConfirm: () => { update(s => { s.workouts = s.workouts.filter(x => !sameWorkout(x, w)) }); close(); toast(t('Workout deleted')) } })
  // The once-in-a-while things, in one menu over this sheet: when it happened, keeping it as a
  // routine, getting it out of the app (on paper: the browser's print dialog or the phone's
  // print sheet; .fit for Garmin Connect), and Delete on its own at the end.
  const openOptions = () => {
    flushNote()
    menuSheet({
      title: w.name,
      sections: [
        { items: [
          { icon: 'calendar', label: t('Change date & time'), onClick: () => workoutDateSheet(w, close) },
          { icon: 'stopwatch', label: t('Change duration'), onClick: () => workoutDurationSheet(w, close) },
          { icon: 'plus', label: t('Save as routine'), onClick: saveAsRoutine },
        ] },
        { title: t('Share'), items: [
          { icon: 'person', label: t('Share with a friend'), sub: t('As a routine they can do too'), onClick: shareWithFriend },
          // The share card is part of Motivation (Settings → Modules).
          isOn(st, 'motivation') && { icon: 'share', label: t('Share as image'), onClick: shareAsImage },
          { icon: 'copy', label: t('Copy as text'), onClick: copyAsText },
          { icon: 'note', label: t('Save as PDF'), onClick: saveAsPdf },
          { icon: 'download', label: t('Export as .fit file'), onClick: exportFit },
        ] },
        { items: [
          { icon: 'trash', label: t('Delete workout'), danger: true, onClick: deleteWorkout },
        ] },
      ],
    })
  }
  const groups = sessionSections(w.entries)
  const grouped = groups.length > 1 || (groups[0] && groups[0].rid && (w.routineIds || []).length > 1)
  const kcal = workoutKcal(st, w)
  return <>
    <h3>{w.name}</h3>
    {/* The estimated active energy (lib/active-energy.js, #1368): the number Apple Health and Health
        Connect get, marked as an estimate with ≈ since no watch measured it. The body weight it used
        follows in brackets unless it is the workout's own, which the line already shows. */}
    <div className="muted small" style={{ marginBottom: 12 }}>{[fmtDate(w.d, true), ...(workoutGymLabel(st, w) ? [workoutGymLabel(st, w)] : []), ...durPart(w.end - w.start), fmtVol(sessionVolume(w, st), st.unit), ...(w.bw ? [fmtWeight(w.bw, st.unit)] : []), ...(kcal ? [kcal.fromWorkout ? t('≈ {0} kcal', fmtNum(kcal.kcal)) : t('≈ {0} kcal ({1})', fmtNum(kcal.kcal), fmtWeight(kcal.weight, st.unit))] : [])].join(' · ')}</div>
    {/* Ended by itself (lib/forgotten-workout.js): said so, with Reopen for 24 hours. */}
    <AutoEndedNote w={w} close={close} />
    {/* Circuits, AMRAPs, EMOMs and intervals: the score and the round times (lib/circuit.js). */}
    <CircuitResults w={w} />
    {grouped ? groups.map(g => {
      const r = g.rid ? st.routines.find(x => x.id === g.rid) : null
      const items = g.items.map(i => w.entries[i])
      const setN = items.reduce((n, e) => n + e.sets.filter(s => s.done && !isWarmupRow(s)).length, 0)
      const vol = workoutVolume({ entries: items }, { warmups: countsWarmups(st) })
      return <div key={g.rid || '__none'}>
        <div className="row between" style={{ margin: '2px 0 8px', paddingBottom: 6, borderBottom: '1px solid var(--sep)' }}>
          <div className="row" style={{ gap: 7, fontWeight: 600 }}>
            {r && <Icon name={glyphOf(r.emoji)} />}{r ? r.name : t('Freestyle')}
          </div>
          <div className="small dim">{t('{0} sets', setN)} · {fmtVol(vol, st.unit)}</div>
        </div>
        {entryRows(g.units)}
      </div>
    }) : entryRows(groups[0]?.units || [])}
    {/* Progress photos and form-check videos: added and removed right here, on the saved record. */}
    <WorkoutMediaSection w={w} />
    <div className="small muted" style={{ margin: '4px 0 6px' }}>{t('Session note')}</div>
    <textarea ref={noteRef} className="input" rows={2} maxLength={NOTE_MAX} value={note} data-tour="wd-note"
      placeholder={t('How the session went as a whole.')}
      onFocus={onNoteFocus} onChange={e => setNote(e.target.value)} onBlur={saveNote} />
    <div style={{ height: 14 }} />
    {st.active && <p className="small muted">{t('Finish the current workout first.')}</p>}
    {/* Opened from Home's today row once today is done (Discord): the routine again, as a second
        session, the way a tap on that row used to start it straight away. */}
    {again && !st.active && <><Button icon="play" onClick={() => { flushNote(); close(); again() }}>{t('Start another session')}</Button>
      <div style={{ height: 8 }} /></>}
    {/* The editor starts from the record as it is, so a note typed here goes in first — the same
        flush the date row does, and the unmount hook then has nothing left to write over it. */}
    <Button icon="pencil" data-tour="wd-edit" disabled={!!st.active} onClick={() => {
      flushNote()
      try { update(state => { editCompletedSession(state, w) }); closeThenNav(close, '/workout') }
      catch (error) { toast(t(error.message)) }
    }}>{t('Edit workout')}</Button>
    <div style={{ height: 8 }} />
    {/* The same exercises again, today, as a new session (#58): the rows read what was logged
        in this workout. The record itself stays as it is. */}
    <Button icon="reset" disabled={!!st.active} onClick={() => {
      flushNote()
      repeatWorkout(w, close)
    }}>{t('Repeat today')}</Button>
    <div style={{ height: 10 }} />
    {/* Everything else a past workout can do, once in a while each, behind one row (v1.4.4): it
        used to be eight more buttons down the sheet. */}
    <div className="list menu-list">
      <div className="item menu-item menu-more" data-tour="wd-options" aria-haspopup="dialog" {...tappable(openOptions)}>
        <span className="lrow-i"><Icon name="more" /></span>
        <div className="grow"><div className="tt">{t('Workout options')}</div>
          <div className="ss">{t('Date, duration, share, export, delete')}</div></div>
        <Icon name="chevronRight" className="menu-chev" />
      </div>
    </div>
  </>
}
// The workout as a picture (#453, redone in 1.4.5): "Share" on the finish summary and "Share as
// image" in a past workout's options open components/ShareWorkout.jsx: four templates, your own
// photo, a switch per element, story, 4:5 or square.
export const shareWorkoutSheet = w => ui().openSheet(close => <ShareWorkout w={w} close={close} />)
// The .fit file goes out the way a backup does: the share sheet in the phone app (Files, Drive,
// Garmin Connect itself), a download in the browser.
async function saveFitFile(blob, name) {
  if (MOBILE) { try { await shareExportBlob(blob, name) } catch (e) { /* share sheet dismissed */ } return }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); URL.revokeObjectURL(a.href)
  toast(t('Saved. Garmin Connect can take it from here.'))
}
// The sentence a workout's Delete adds when its photos and videos go with it — every file the
// record lists, shown or not. Empty when it has none.
function mediaGoesToo(rec) {
  // Its sets' form videos too (lib/set-videos.js): they go with their sets.
  const n = workoutMediaOf(rec, Infinity).length + workoutSetVideos(rec).length
  return n ? ' ' + tn('Its photo or video is deleted with it.', 'Its {0} photos or videos are deleted with it.', n) : ''
}
// `again`, from Home's today row: a Start another session button that runs it after closing.
export const workoutDetailSheet = (w, { again } = {}) => ui().openSheet(close => <WorkoutDetail w={w} close={close} again={again} />)

/* ============================ calendar ============================ */
function Calendar({ start, close, help = false }) {
  const st = useStore(s => s.S)
  // The streak's week by week (components/StreakCalendar.jsx), with Motivation on and a workout
  // to count: a mark at the end of each row, the frozen weeks washed, one tapped week explained.
  const streakOn = isOn(st, 'motivation') && st.workouts.length > 0
  const weeks = useMemo(() => (streakOn ? streakWeeks(st) : null), [streakOn, st.workouts, st.weekStart, st.streakRule, st.recoverySessions, st.recoveryStreak, st.activities, st.activityStreak]) // eslint-disable-line react-hooks/exhaustive-deps
  // Days with a sauna, an ice bath, a massage (lib/recovery-sessions.js): a teal dot of their own.
  const recDays = useMemo(() => recoveryDays(st), [st.recoverySessions]) // eslint-disable-line react-hooks/exhaustive-deps
  // Days with a run or a match (lib/activities.js): a blue dot of their own.
  const actDays = useMemo(() => activityDays(st), [st.activities]) // eslint-disable-line react-hooks/exhaustive-deps
  const [selWk, setSelWkRaw] = useState(null)
  // A tapped missed planned day (its line in WeekNote); a week and a day are never both picked.
  const [selDay, setSelDay] = useState(null)
  const setSelWk = wk => { setSelDay(null); setSelWkRaw(wk) }
  const today = todayISO()
  // A day as 'YYYY-MM-DD' is read at local noon: new Date('2026-09-01') is UTC midnight, which is
  // still August west of UTC, so a tap on the 1st in Stats opened the month before (found by the
  // weekly run in America/Los_Angeles, .github/workflows/audit.yml).
  const [cur, setCur] = useState(() => { const d = start ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(start) ? start + 'T12:00:00' : start) : new Date(); d.setDate(1); return d })
  const y = cur.getFullYear(), mo = cur.getMonth()
  const byDay = {}
  st.workouts.forEach(w => {
    const day = workoutDay(w)
    if (day) (byDay[day] = byDay[day] || []).push(w)
  })
  // Which column the 1st sits in, and therefore how many blanks come before it.
  const ws = weekStartOf(st)
  const startOffset = weekDayOffset(new Date(y, mo, 1).getDay(), ws)
  const daysIn = new Date(y, mo + 1, 0).getDate()
  const monthWs = st.workouts.filter(w => workoutDay(w)?.startsWith(y + '-' + String(mo + 1).padStart(2, '0')))
  const monthVol = monthWs.reduce((a, w) => a + sessionVolume(w, st), 0)
  const monthMs = monthWs.reduce((a, w) => a + Math.max(0, (w.end || w.start) - w.start), 0)
  const cells = []
  for (let i = 0; i < startOffset; i++) cells.push(<div key={'e' + i} />)
  for (let d = 1; d <= daysIn; d++) {
    const iso = y + '-' + String(mo + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0')
    // A fulfilled pin (a coach session pinned here and since done) reads as no override, as it does everywhere else.
    const ws = byDay[iso], planned = effectiveRoutineIds(st, iso).length > 0, ovr = st.dayPlan[iso] !== undefined && pinState(st, st.dayPlan[iso], todayISO(), iso) !== 'done'
    // A day off with a note on it (#261) shows the note's dot instead of the plan's, and its
    // note as the tooltip; tapping it opens the day sheet, where the note is.
    const note = !ws && dayNoteOf(st, iso)
    // A planned day gone by without a workout is missed, not still planned (Discord 11-04: it
    // looked like a day still to come). Only the week counts for the streak; the day says so.
    const missed = !ws && !note && planned && iso < today
    // A trained day that was moved keeps a hint of the orange (index.css .cal-d i.moved).
    const moved = !!ws && ovr && st.dayPlan[iso] !== 'rest'
    const rec = !ws && recDays.has(iso)
    const act = !ws && actDays.has(iso)
    const dotCls = ws ? (moved ? 'done moved' : 'done') : note ? 'noted' : act ? 'sport' : rec ? 'recov' : missed ? 'miss' : ovr && planned ? 'ovr' : planned ? 'plan' : ''
    const wkOf = weeks ? weekKey(iso, weekStartOf(st)) : null
    const frozenDay = !!wkOf && weeks.log.get(wkOf)?.s === 'frozen'
    const excusedDay = !!wkOf && weeks.log.get(wkOf)?.s === 'excused'
    cells.push(<button key={d} className={'cal-d' + (ws ? ' has' : '') + (note ? ' noted' : '') + (missed ? ' missed' : '') + (selDay === iso ? ' sel-day' : '') + (frozenDay ? ' wk-frozen' : '') + (excusedDay ? ' wk-excused' : '') + (iso === today ? ' today' : '')}
      title={note ? dayNoteLine(note, t) : undefined} aria-pressed={missed && weeks ? selDay === iso : undefined}
      aria-label={missed ? fmtDate(iso, true) + ': ' + t('Missed plan') : undefined} onClick={() => {
      // With the streak shown, a missed planned day first says what it meant; its line has the way in.
      if (missed && weeks) { setSelWkRaw(null); setSelDay(selDay === iso ? null : iso); return }
      if (!ws) { close(); dayOverrideSheet(iso); return }
      if (ws.length === 1) { close(); workoutDetailSheet(ws[0]); return }
      close(); ui().openSheet(c2 => <><h3>{fmtDate(iso, true)}</h3><div className="list">{ws.map(w => <WorkoutRow key={w.id} w={w} onClick={() => { c2(); workoutDetailSheet(w) }} />)}</div></>)
    }}><span>{d}</span><i className={dotCls} /></button>)
    // The week's mark closes its row (the last row too, short as it may be: it sits in column 8).
    if (weeks && ((startOffset + d) % 7 === 0 || d === daysIn)) {
      cells.push(<WeekMark key={'w' + wkOf} wk={wkOf} entry={weeks.log.get(wkOf)} selected={selWk === wkOf} onSelect={setSelWk} />)
    }
  }
  return <>
    {weeks && <StreakSummary info={weeks.info} help={help} />}
    <div className="row between" style={{ marginBottom: 2 }}>
      <button className="iconbtn" onClick={() => setCur(new Date(y, mo - 1, 1))} aria-label={t('Previous month')}><Icon name="chevronLeft" /></button>
      <h3 style={{ margin: 0 }}>{t(MONTHS_LONG[mo])} {y}</h3>
      <button className="iconbtn" onClick={() => setCur(new Date(y, mo + 1, 1))} aria-label={t('Next month')}><Icon name="chevronRight" /></button>
    </div>
    <div className="small muted" style={{ textAlign: 'center' }}>{monthWs.length ? `${tn('{0} workout', '{0} workouts', monthWs.length)} · ${fmtDur(monthMs)} · ${fmtVol(monthVol, st.unit)}` : t('No workouts this month')}</div>
    <div className={'cal-grid' + (weeks ? ' with-wk' : '')}>{weekOrder(ws).map(d => <div key={d} className="cal-h">{t(DAYS[d])}</div>)}{weeks && <div className="cal-h" aria-hidden="true" />}{cells}</div>
    <div className="cal-legend">
      <span><i style={{ background: 'var(--acc)' }} />{t('Trained')}</span>
      <span><i style={{ background: 'var(--label-3)' }} />{t('Planned')}</span>
      <span><i style={{ background: 'var(--orange)' }} />{t('Rescheduled')}</span>
      <span><i className="miss" />{t('Missed plan')}</span>
      {Object.keys(st.dayNotes || {}).some(k => k.startsWith(y + '-' + String(mo + 1).padStart(2, '0')) && dayNoteOf(st, k)) &&
        <span><i style={{ background: 'var(--indigo)' }} />{t('Day note')}</span>}
      {[...recDays].some(k => k.startsWith(y + '-' + String(mo + 1).padStart(2, '0'))) &&
        <span><i style={{ background: 'var(--teal)' }} />{t('Recovery')}</span>}
      {[...actDays].some(k => k.startsWith(y + '-' + String(mo + 1).padStart(2, '0'))) &&
        <span><i style={{ background: 'var(--blue)' }} />{t('Sport')}</span>}
    </div>
    {weeks && <><StreakLegend /><WeekNote wk={selWk} day={selDay}
      entry={selDay ? weeks.log.get(weekKey(selDay, weekStartOf(st))) : selWk ? weeks.log.get(selWk) : null}
      onOpenDay={iso => { close(); dayOverrideSheet(iso) }} /></>}
    <div className="small dim" style={{ textAlign: 'center', marginTop: 10 }}>{t('Tap a trained day for details · tap any other day to plan a session')}</div>
  </>
}
// `help` opens the streak's how-to even after "Got it" (Stats → the streak card's link).
export const calendarSheet = (start, { help = false } = {}) => ui().openSheet(close => <Calendar start={start} close={close} help={help} />)

/* shared small workout row (used in lists) */
export function WorkoutRow({ w, onClick, tour }) {
  const st = useStore(s => s.S)
  const glyph = glyphOf((st.routines.find(r => r.id === w.routineId) || {}).emoji)
  const mediaN = workoutMediaCount(w)
  // The gym it was done at, with two gyms or more (#1097): the same house as the workout's gym chip.
  const gym = workoutGymLabel(st, w)
  return <div className="item" data-tour={tour} {...tappable(onClick)}>
    <span className="lrow-i" style={{ width: 34, height: 34, borderRadius: 8, fontSize: 19 }}><Icon name={glyph} /></span>
    <div className="grow"><div className="tt">{w.name}</div>
      <div className="ss">{[fmtDate(w.d, true), ...durPart(w.end - w.start), tn('{0} set', '{0} sets', setsDone(w)), fmtVol(sessionVolume(w, st), st.unit)].join(' · ')}</div>
      {gym && <div className="ss wrow-gym"><Icon name="house" />{gym}</div>}</div>
    {mediaN > 0 && <span className="wrow-media" title={tn('{0} photo or video', '{0} photos or videos', mediaN)} aria-label={tn('{0} photo or video', '{0} photos or videos', mediaN)}><Icon name="image" />{mediaN}</span>}
    {w.prs && w.prs.length > 0 && <span className="pr"><Icon name="trophy" />{w.prs.length} PR</span>}
    <Icon name="chevronRight" className="chev" />
  </div>
}

/* a day off with a note (#261), as History lists it between the workouts */
export function DayNoteRow({ iso, note }) {
  return <div className="item day-note-row" {...tappable(() => dayNoteSheet(iso))}>
    <span className="lrow-i" style={{ width: 34, height: 34, borderRadius: 8, fontSize: 19, background: 'var(--surface-3)' }}><Icon name={note.tag ? DAY_NOTE_ICON[note.tag] : 'note'} /></span>
    <div className="grow"><div className="tt">{note.tag ? t(DAY_NOTE_LABEL[note.tag]) : t('Day note')}</div>
      <div className="ss">{[fmtDate(iso, true), note.text].filter(Boolean).join(' · ')}</div></div>
    <Icon name="chevronRight" className="chev" />
  </div>
}

export { mediaGoesToo }
