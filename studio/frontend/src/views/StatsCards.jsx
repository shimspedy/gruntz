import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { EXIDX } from '../lib/exercises.js'
import { effortOf, workoutDay, workoutAt } from '../lib/history.js'
import { fmtNum, fmtDate, fmtDur, todayISO, isoOf, weekKey, weekStartOf } from '../lib/format.js'
import { exerciseTimeRows } from '../lib/exercise-time.js'
import { t, exerciseNameFor, exerciseNameClass, getLang } from '../lib/i18n.js'
import { nameIn } from '../lib/a11y-name.js'
import { exerciseHistorySheet } from '../sheets.jsx'
import LineChart from '../components/LineChart.jsx'
import Icon from '../components/Icon.jsx'
import { muscleTargetsSheet } from '../components/WeeklySets.jsx'
import { TARGET_MUSCLES, targetOf, statusOf } from '../lib/muscle-targets.js'
import { BarRow, StackBar, ChartLegend } from '../components/StatBars.jsx'
import BodyMap, { BodyMapLegend } from '../components/BodyMap.jsx'
import { loadOfWeeklyPlan, loadOfWorkouts, muscleBalanceWindow, rankOf, MUSCLES, MUSCLE_NAME, musclesOf } from '../lib/muscles.js'
import { fatigueOf, strengthOf, STRENGTH_FLOOR, LB_TO_KG, anchorsByWorkout, resolveSetRir } from '../lib/recovery.js'
import { strengthExerciseRowsForMuscle } from '../lib/strength-exercises.js'
import { fatigueStateOf, fatigueRecoveryMs, fmtRecoveryIn, recoveryEtas, fmtRecoveryShort, fmtReadyAt } from '../lib/recovery-view.js'
import { displayScale, scaleName, toScale, effortSummary, effortWeeks, effortHistogram, isHardSet, HARD_RIR, rirOf, readsRatingsOnly } from '../lib/effort.js'
import { Button, Segmented, MenuButton } from '../components/ui.jsx'
import { isWarmupRow } from '../lib/workout-model.js'
import { activityStimuli } from '../lib/activities.js'

// Set 1 to 5 on the per-set chart — system colours, so each line keeps its hue in dark mode.
const SET_COLORS = ['var(--blue)', 'var(--green)', 'var(--orange)', 'var(--purple)', 'var(--pink)']

// The date range buttons under Body weight, and since issue #511 under Exercise progress too.
// In days, 0 = everything; a function because the labels follow the current language.
const rangeOptions = () => [{ value: 30, label: '1M' }, { value: 90, label: '3M' }, { value: 365, label: '1Y' }, { value: 0, label: t('All') }]
// Where a range starts, in ms. Worked out once per pick rather than from each render's clock, so
// the memoised chart arrays below keep their identity (LineChart drops its hover on a new one).
const rangeStart = days => (days ? Date.now() - days * 86400000 : 0)
// Recent workouts on Overview: three, then History has them all.
const RECENT_ROWS = 3

// Which muscles the training in a window actually hit — and, the point of the card,
// which ones it keeps missing. Shading is relative within the window (lib/muscles.js).
function latestMuscleTraining(workouts) {
  const latest = {}
  for (const workout of workouts || []) {
    const timestamp = workoutAt(workout)
    if (!Number.isFinite(timestamp)) continue
    for (const entry of workout.entries || []) {
      if (!(entry.sets || []).some(set => set?.done === true && !isWarmupRow(set))) continue
      const exercise = EXIDX[entry.id] || entry.exercise || entry
      for (const slug of Object.keys(musclesOf(exercise))) {
        if (latest[slug] == null || timestamp > latest[slug]) latest[slug] = timestamp
      }
    }
  }
  return latest
}

export const FATIGUE_LEVELS = [
  { at: 0, level: 0 },
  { at: 0.15, level: 1 },
  { at: 0.25, level: 2 },
  { at: 0.4, level: 3 },
  { at: 0.55, level: 4, exclusive: true },
]

export const STRENGTH_LEVELS = [
  { at: STRENGTH_FLOOR, level: 0 },
  { at: 0.625, level: 1 },
  { at: 0.75, level: 2 },
  { at: 0.875, level: 3 },
  { at: 1, level: 4 },
]

// The time the fatigue and strength figures are worked out for: taken again once a minute (they
// decay with it) and whenever the data they read changes, but not on every render. It used to be
// Date.now() of each render, so every useMemo below that depends on it ran again on any tap on
// this screen (a chip, a week arrow): the whole history walked twice per tap. Hidden, the minute
// is not counted; shown again, it is taken at once.
function useNow(...data) {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const onTick = () => { if (!document.hidden) setTick(n => n + 1) }
    const iv = setInterval(onTick, 60000)
    document.addEventListener('visibilitychange', onTick)
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', onTick) }
  }, [])
  return useMemo(() => Date.now(), [tick, ...data])
}

/**
 * Return the whole weeks since a completed muscle-training timestamp.
 *
 * @param {number} now Current render-time timestamp in milliseconds.
 * @param {number} lastTrained Timestamp of the latest completed training event.
 * @returns {number} Non-negative whole weeks, including zero for ages under seven days.
 */
export function weeksSinceTraining(now, lastTrained) {
  return Math.max(0, Math.floor((now - lastTrained) / 86400000 / 7))
}

function FatigueLegend() {
  return <div className="hm-legend hm-fatigue" aria-label={t('Fatigue')}>
    <span>{t('Fatigued')}</span><div className="hm-c l4" />
    <span>{t('Recovering')}</span><div className="hm-c l2" />
    <span>{t('Ready')}</span><div className="hm-c l0" />
  </div>
}

/* The three map bands as one zone bar: a marker at the selected muscle's value with the
   percentage above it, the 0–100% endpoints below, and each band's name under its own
   zone. Zones are the legend's own ramp (grey ready, yellow recovering, red fatigued) and
   their boundaries match fatigueStateOf, so the bar and the map shade never disagree. */
function FatigueBar({ value }) {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100)
  const at = `clamp(0px, calc(${pct}% - 1.5px), calc(100% - 3px))`
  const atValue = `clamp(16px, ${pct}%, calc(100% - 16px))`
  return <>
    <div className="fbarwrap">
      <div className="fbar" role="img" aria-label={`${t('Fatigue')}: ${pct}% · ${fatigueLabel(value)}`}>
        <span className="zone ready" />
        <span className="zone recovering" />
        <span className="zone fatigued" />
      </div>
      <span className="knob" style={{ insetInlineStart: at }} />
      <span className="fval" style={{ insetInlineStart: atValue }}>{pct}%</span>
    </div>
    <div className="fends"><span>0%</span><span>100%</span></div>
    <div className="fzones">
      <span className="z ready">{t('Ready')}</span>
      <span className="z recovering">{t('Recovering')}</span>
      <span className="z fatigued">{t('Fatigued')}</span>
    </div>
  </>
}

function StrengthLegend() {
  return <div className="hm-legend hm-strength" aria-label={t('Strength')}>
    <span>1 <span className="dim">{t('full')}</span></span><div className="hm-c l4" /><div className="hm-c l3" /><div className="hm-c l2" />
    <div className="hm-c l1" /><div className="hm-c l0" /><span>{fmtNum(STRENGTH_FLOOR)} <span className="dim">{t('floor')}</span></span>
  </div>
}

function fatigueLabel(value) {
  const state = fatigueStateOf(value)
  return t(state === 'ready' ? 'Ready' : state === 'recovering' ? 'Recovering' : 'Fatigued')
}

// The user's own last registered bodyweight, in kg: the body-mass part of a bodyweight
// exercise's load for fatigue and for estimated effort, so both read the same set the same way.
function profileBodyweightKg(S) {
  const entries = S.bodyweight || []
  if (!entries.length) return null
  const last = entries.slice().sort((a, b) => String(a.d).localeCompare(String(b.d))).at(-1)
  if (!last || !(last.w > 0)) return null
  return S.unit === 'lb' ? last.w * LB_TO_KG : last.w
}

// The weeks a window spans, so a 30-day, 90-day or all-time window reads as sets a week and can sit
// against the same weekly target range as this week does. All time runs from the first workout.
function weeksIn(win, workouts, now) {
  if (win) return win / 7
  const first = Math.min(...(workouts || []).map(workoutAt).filter(Number.isFinite))
  return Number.isFinite(first) ? Math.max(1, (now - first) / (7 * 86400000)) : 1
}
const round1 = n => Math.round((Number(n) || 0) * 10) / 10
const MUSCLE_ROWS = 5
const SET_STATUS = { below: () => t('room for more'), in: () => t('in range'), above: () => t('above range') }

/* Muscles (stats redesign): one card where there were three lists of sets per muscle ("Muscle
   balance", "Sets per muscle this week", "Weekly muscle volume"). The map on top, then one bar per
   main muscle against its target range (lib/muscle-targets.js): Completed counts the sets you did
   (a week, or the weekly average of a longer window), Planned the sets your plan programs in a
   week. This week's plan rides along on the Completed bars as a tick, so the old "11/11 · 100%"
   is still there to read. Fatigue and Strength stay one tap away in the same card. */
function MusclesCard({ S, planFocus = false }) {
  const nav = useNavigate()
  const [view, setView] = useState('sets')
  const [mode, setMode] = useState(planFocus ? 'planned' : 'done')
  const [win, setWin] = useState(7)
  const [weekOffset, setWeekOffset] = useState(0)
  const [hard, setHard] = useState(false)
  const [sel, setSel] = useState(null)
  const [more, setMore] = useState(false)
  const [missOpen, setMissOpen] = useState(false)
  const now = useNow(S)
  const lang = getLang()
  const workouts = S.workouts
  const bodyweightKg = useMemo(() => profileBodyweightKg(S), [S.bodyweight, S.unit])
  // Runs and matches (lib/activities.js) load the muscles they use, next to the workouts.
  const fatigue = useMemo(() => fatigueOf(workouts, now, { bodyweightKg, unit: S.unit, activities: activityStimuli(S, now) }), [workouts, now, bodyweightKg, S.unit, S.activities, S.activityRecovery]) // eslint-disable-line react-hooks/exhaustive-deps
  const strength = useMemo(() => strengthOf(workouts, now, { bodyweightKg, unit: S.unit }), [workouts, now, bodyweightKg, S.unit])
  const muscleExercises = useMemo(() => (sel ? strengthExerciseRowsForMuscle(S, now, sel) : []), [S, now, sel, lang])
  const lastTrained = useMemo(() => latestMuscleTraining(workouts), [workouts])
  const strengthHint = slug => {
    if (lastTrained[slug] == null) return t('not trained')
    const weeks = weeksSinceTraining(now, lastTrained[slug])
    return t('Weeks since training: {0}', weeks)
  }
  const toggleSel = m => setSel(s => (s === m ? null : m))
  const reset = () => { setSel(null); setMore(false) }
  // The exercises for a muscle (#553): the untrained chips, and an untrained muscle picked.
  const openMuscle = m => nav('/muscles?m=' + encodeURIComponent(m), { state: { from: '/stats' } })
  const findExercises = m => <button type="button" className="mchip mfind" data-find-exercises={m}
    aria-label={t('Exercises for {0}', t(MUSCLE_NAME[m]))} onClick={() => openMuscle(m)}>{t('Exercises')}<Icon name="chevronRight" /></button>
  const selFatigue = sel ? (fatigue[sel] || 0) : 0
  const selRecovery = sel ? fatigueRecoveryMs(selFatigue, sel) : { toRecoveringMs: null, toReadyMs: null }
  const etas = useMemo(() => recoveryEtas(fatigue, now), [fatigue, now])

  const ws = weekStartOf(S)
  const currentWeek = weekKey(todayISO(), ws)
  const selectedWeekDate = new Date(currentWeek + 'T12:00:00')
  selectedWeekDate.setDate(selectedWeekDate.getDate() + weekOffset * 7)
  const selectedWeek = isoOf(selectedWeekDate)
  const weekly = win === 7
  const planned = mode === 'planned'
  const inWin = weekly
    ? workouts.filter(workout => workoutDay(workout) && weekKey(workoutDay(workout), ws) === selectedWeek)
    : muscleBalanceWindow(workouts, win, now, todayISO(), ws)
  // Counting only the sets taken near failure turns the bars from "where did the volume go" into
  // "where did the stimulus go". Offered only when the window holds ratings at all, since with
  // none the hard view would just be empty and read as "you trained nothing".
  const rated = inWin.some(w => w.entries.some(e => e.sets.some(s => s.done && isHardSet(s))))
  const on = !planned && !weekly && hard && rated
  const done = loadOfWorkouts(inWin, on ? isHardSet : null)
  const plan = loadOfWeeklyPlan(S)
  const hasPlan = Object.values(plan).some(v => v > 0)
  const weeks = weekly ? 1 : weeksIn(win, inWin, now)
  const tickOn = !planned && weekly && weekOffset === 0 && hasPlan
  const rowOf = m => ({ m, v: round1(planned ? plan[m] : (done[m] || 0) / weeks), range: targetOf(S, m), plan: tickOn ? round1(plan[m]) : null })
  // The ten main muscles (they have a target range), most sets first, and any other muscle that got
  // or is planned sets after them. Five rows until Show more; a muscle not trained and not on a row
  // is a chip under the bars, so each muscle shows up once.
  const byLoad = (a, b) => b.v - a.v || (b.plan || 0) - (a.plan || 0) || MUSCLES.indexOf(a.m) - MUSCLES.indexOf(b.m)
  const main = TARGET_MUSCLES.map(rowOf).sort(byLoad)
  const extra = MUSCLES.filter(m => !TARGET_MUSCLES.includes(m)).map(rowOf).filter(r => r.v > 0 || r.plan > 0).sort(byLoad)
  const all = [...main, ...extra]
  // One scale for every row, so a longer bar is more sets wherever it sits.
  const top = Math.max(1, ...all.map(r => Math.max(r.v, r.plan || 0, r.range ? r.range[1] : 0))) * 1.08
  const rows = sel ? [rowOf(sel)] : more ? all : all.slice(0, MUSCLE_ROWS)
  const onRows = new Set(rows.map(r => r.m))
  const missed = planned ? [] : MUSCLES.filter(m => !(done[m] > 0) && !onRows.has(m))
  const empty = planned ? !hasPlan : !inWin.length && !tickOn
  const selFind = sel && !planned && !(done[sel] > 0)

  const barRow = r => {
    const name = t(MUSCLE_NAME[r.m])
    const status = r.range ? statusOf(r.v, r.range) : null
    const label = [name + ': ' + t('{0} sets', fmtNum(r.v))]
    if (r.range) label.push(t('Target range') + ' ' + r.range[0] + '–' + r.range[1], SET_STATUS[status]())
    if (r.plan != null) label.push(t('Planned') + ' ' + t('{0} sets', fmtNum(r.plan)))
    return <BarRow key={r.m} data-muscle-volume={r.m} className={sel === r.m ? 'on' : ''}
      label={name} tone={status || 'neutral'} fill={r.v / top}
      band={r.range ? [r.range[0] / top, r.range[1] / top] : null}
      tick={r.plan > 0 ? r.plan / top : null}
      value={<><b>{fmtNum(r.v)}</b>{r.range && <span className="sbar-of"> / {r.range[0]}–{r.range[1]}</span>}</>}
      ariaLabel={label.join(', ')} />
  }
  const periodOpts = [{ value: 7, label: t('Week') }, { value: 30, label: '30d' }, { value: 90, label: '90d' }, { value: 0, label: t('All') }]

  return <div className="card muscles-card" id="weekly-volume" data-tour="stats-body" data-muscles>
    <h2>{t('Muscles')}</h2>
    <Segmented className="seg-range" of={t('Muscles')} value={view} onChange={v => { setView(v); setMore(false) }}
      options={[{ value: 'sets', label: t('Sets') }, { value: 'fatigue', label: t('Fatigue') }, { value: 'strength', label: t('Strength') }]} />
    {view === 'sets' ? <div data-weekly-volume-comparison data-mode={mode} data-week={weekly && !planned ? selectedWeek : undefined}>
      {/* One line of controls: what to count, and over which stretch. */}
      <div className="mus-ctl">
        <Segmented className="seg-inline mus-mode" value={mode} onChange={v => { setMode(v); reset() }}
          options={[{ value: 'done', label: t('Completed') }, { value: 'planned', label: t('Planned') }]} />
        {!planned && <MenuButton title={t('Period')} value={win} options={periodOpts} onChange={v => { setWin(v); setWeekOffset(0); reset() }} />}
      </div>
      {planned
        ? <div className="mus-cap small dim">{t('Planned sets per week, from your plan.')}</div>
        : weekly
          ? <div className="mus-week">
            <button className="iconbtn sm" aria-label={t('Previous week')} onClick={() => { setWeekOffset(offset => offset - 1); reset() }}><Icon name="chevronLeft" /></button>
            <span className="small">{t('Week of {0}', fmtDate(selectedWeek))}</span>
            <button className="iconbtn sm" aria-label={t('Next week')} disabled={weekOffset === 0}
              onClick={() => { setWeekOffset(offset => Math.min(0, offset + 1)); reset() }}><Icon name="chevronRight" /></button>
          </div>
          : <div className="mus-cap row between">
            <span className="small dim">{on ? t('by hard sets') : t('Average sets a week')}</span>
            {rated && <Button size="sm" icon="gauge" aria-pressed={on} className={on ? 'mus-hard on' : 'mus-hard'}
              onClick={() => { setHard(h => !h); setSel(null) }}>{on ? t('Hard') : t('All')}</Button>}
          </div>}
      <BodyMap className="tappable" load={planned ? plan : done} body={S.body} selected={sel} onMuscle={toggleSel} />
      <BodyMapLegend />
      {empty
        ? <div className="muted small">{planned ? t('No muscle volume planned.') : t('No workouts in this period yet.')}</div>
        : <>
          <div className="sbar-list">{rows.map(barRow)}</div>
          {selFind && <div className="sbar-find">{findExercises(sel)}</div>}
          {!sel && all.length > MUSCLE_ROWS && <Button className="weekly-volume-toggle" trailingIcon={more ? 'chevronUp' : 'chevronDown'} aria-expanded={more} aria-label={nameIn(t('Muscles'), t(more ? 'Show less' : 'Show more'))}
            onClick={() => setMore(v => !v)}>{t(more ? 'Show less' : 'Show more')}</Button>}
          <div className="mus-key">
            {/* The fill is the figure at the end of its row; the key names the two marks that
                are not written out: the range and the plan. */}
            <ChartLegend items={[
              { key: 'r', mark: 'band', label: t('Target range') },
              ...(tickOn ? [{ key: 'p', mark: 'tick', label: t('Planned') }] : []),
            ]} />
            <Button size="sm" variant="ghost" icon="slider" onClick={muscleTargetsSheet}>{t('Ranges')}</Button>
          </div>
        </>}
      {!sel && missed.length > 0 && inWin.length > 0 && <>
        {/* Folded to one line with its count, the chips a tap away; a chip opens the exercises
            for that muscle (#553). A muscle on a row above is not repeated here. */}
        <button type="button" className="mus-miss" aria-expanded={missOpen} onClick={() => setMissOpen(o => !o)}>
          <span>{on ? t('No hard sets in this period') : t('Not trained in this period')}</span>
          <span className="mus-miss-n">{missed.length}</span>
          <Icon name={missOpen ? 'chevronUp' : 'chevronDown'} className="chev" />
        </button>
        {missOpen && <div className="mchips">{missed.map(m => <button type="button" key={m} className="mchip miss" data-muscle={m}
          aria-label={t('Exercises for {0}', t(MUSCLE_NAME[m]))} onClick={() => openMuscle(m)}>{t(MUSCLE_NAME[m])}</button>)}</div>}
      </>}
    </div> : view === 'fatigue' ? <>
      <BodyMap className="tappable hm-fatigue" load={fatigue} thresholds={FATIGUE_LEVELS} body={S.body} selected={sel} onMuscle={toggleSel} />
      <FatigueLegend />
      <div className="muted small" style={{ marginTop: 10 }}>{t('Fatigue shows how recently each muscle was trained. High means rest.')}</div>
      {/* Recovery in hours (gm-live 1.4.5): when each tired muscle is ready again, from the same
          half-life model, assuming you rest it. Soonest first; a tap shows it on the map. */}
      {etas.length > 0 && <div className="rec-etas" data-recovery-etas>
        <div className="rec-etas-h">{t('Ready again')}</div>
        {etas.map(e => <button type="button" key={e.slug} className={'rec-eta' + (sel === e.slug ? ' on' : '')} data-eta={e.slug} aria-pressed={sel === e.slug}
          aria-label={t('{0} ready in {1} ({2})', t(MUSCLE_NAME[e.slug]), fmtRecoveryShort(e.ms), fmtReadyAt(e.at, now))} onClick={() => toggleSel(e.slug)}>
          <span className={'rec-dot ' + e.state} aria-hidden="true" />
          <span className="rec-n">{t(MUSCLE_NAME[e.slug])}</span>
          <span className="rec-t">{fmtRecoveryShort(e.ms)}</span>
          <span className="rec-at">{fmtReadyAt(e.at, now)}</span>
        </button>)}
      </div>}
      {sel && <div className="fdetail" style={{ borderTop: 'var(--hair) solid var(--sep)', marginTop: 4, paddingTop: 10 }}>
        <div className="fname"><b>{t(MUSCLE_NAME[sel])}</b></div>
        <FatigueBar value={selFatigue} />
        {selRecovery.toRecoveringMs != null && <div className="small dim" style={{ marginTop: 6 }}>{t('Recovering {0}', fmtRecoveryIn(selRecovery.toRecoveringMs))}</div>}
        {selRecovery.toReadyMs != null && <div className="small dim">{t('Ready {0}', fmtRecoveryIn(selRecovery.toReadyMs))} ({fmtReadyAt(now + selRecovery.toReadyMs, now)})</div>}
      </div>}
    </> : <>
      <BodyMap className="tappable hm-strength" load={strength} thresholds={STRENGTH_LEVELS} body={S.body} selected={sel} onMuscle={toggleSel} />
      <StrengthLegend />
      <div className="muted small" style={{ marginTop: 10 }}>{t('Strength shows retained muscle strength. Train again to reset it.')}</div>
      {sel && <>
        <h4 className="sec" style={{ marginTop: 14 }}>{t('Exercises')} · {t(MUSCLE_NAME[sel])}</h4>
        {/* A row quotes the exercise's estimated 1RM, so a tap opens the exercise history
            sheet: the curve behind that number plus the last sessions set by set. */}
        {muscleExercises.length ? <div className="sbar-list">{muscleExercises.map(row => (
          <BarRow key={row.id} className="sbar-2l" fill={Math.round(row.decay * 100) / 100}
            label={<>
              <span className="sbar-l1"><span className={EXIDX[row.id] ? exerciseNameClass(EXIDX[row.id]) : undefined}>{row.name}</span>
                <span className="sbar-tag">{row.primary === sel ? t('primary') : t('secondary')}</span></span>
              <span className="sbar-l2">{t('Est. 1RM')}: {fmtNum(row.est)} {S.unit} · {fmtDate(row.estDate, true)}</span>
            </>}
            value={<><b>{fmtNum(row.current)} {S.unit}</b><span className="sbar-of"> · {Math.round(row.decay * 100)}%</span></>}
            onClick={() => exerciseHistorySheet(row.id)} />
        ))}</div> : <div className="muted small">{t('No exercises with an estimated 1RM yet.')}</div>}
      </>}
      {!sel && <div className="muted small" style={{ marginTop: 10 }}>{t('Tap a muscle to see its exercises.')}</div>}
      {/* Detrained muscles: the bar is retained strength, the value says how long ago the muscle
          was last trained, with its sets in the last 90 days when there are any. */}
      {detrainedRows(strength, workouts, now, strengthHint)}
    </>}
  </div>
}

function detrainedRows(strength, workouts, now, strengthHint) {
  const { worked } = rankOf(strength)
  const detrained = worked.filter(slug => strength[slug] < 1)
  if (!detrained.length) return null
  const vol90 = loadOfWorkouts(workouts.filter(w => workoutAt(w) > now - 90 * 86400000), null)
  return <div className="sbar-list" style={{ marginTop: 8 }}>{detrained.map(slug => {
    const sets90 = round1(vol90[slug])
    return <BarRow key={slug} className={sets90 ? 'sbar-2l' : ''} fill={strength[slug]}
      label={t(MUSCLE_NAME[slug])}
      value={<>{sets90 ? <b>{t('{0} sets', fmtNum(sets90))}</b> : strengthHint(slug)}{sets90 ? <span className="sbar-l2">{strengthHint(slug)}</span> : null}</>} />
  })}</div>
}


// How hard the training was: the half of the picture a volume chart cannot show. Everything
// is computed in RIR (lib/effort.js) and converted to whichever scale this profile reads.
// Every number carries how much of the training it speaks for: rating is optional and off by
// default, so a partly rated history is the normal case, and an average without its
// denominator would quietly speak for sets that were never rated.
// The bins of the stacked bar, hardest first, as one ordered ramp of the effort colour: the
// harder the set, the more ink (dataviz: ordered categories take one hue, light to dark). Steps of
// opacity on the one ink, so the ramp needs no colour-mix fallback. Sets past the hard line are
// grey, as their bars were.
const EFFORT_RAMP = [1, 0.72, 0.5, 0.34]
function EffortCard({ S }) {
  const [win, setWin] = useState(90)
  const kind = displayScale(S)
  const hd = scaleName(kind)
  // Every set without a logged rating is estimated (the same precedence fatigue scoring uses:
  // logged effort first, Epley-inverse estimate against the 90-day anchor second), so the
  // average always speaks for the whole training, not just the rated subset. Estimates never
  // override a real rating, so a fully rated window still reads exactly its logged numbers.
  const opts = useMemo(() => ({ unit: S.unit, bodyweightKg: profileBodyweightKg(S) }), [S.unit, S.bodyweight])
  const anchors = useMemo(
    () => anchorsByWorkout(S.workouts, opts),
    [S.workouts, opts],
  )
  // The summary, the weekly curve and the histogram each walk the same sets; a set's reading
  // depends only on the anchors and options, so it is worked out once per set, not three times.
  const resolve = useMemo(() => {
    const seen = new WeakMap()
    return (s, w, e) => {
      if (seen.has(s)) return seen.get(s)
      const r = resolveSetRir(s, s, e, w, anchors.get(w), opts)
      seen.set(s, r)
      return r
    }
  }, [anchors, opts])
  // With enough real ratings in the period the card is those ratings alone; the estimate only
  // stands in for a history with too few, and says what it is (lib/effort.js readsRatingsOnly).
  const enoughRated = readsRatingsOnly(S, win)
  const read = enoughRated ? rirOf : resolve
  const sum = effortSummary(S, win, read)
  const weeks = effortWeeks(S, win, read)
  const hist = effortHistogram(S, win, read)
  const estimated = !enoughRated && sum.est > 0
  // The week's set count rides along in the tooltip, because the pair is the reading:
  // volume up with effort up is fatigue piling up, volume up with effort flat is adaptation.
  const pts = weeks.map(w => ({ t: w.t, y: toScale(kind, w.rir), note: t('{0} sets', w.sets) }))
  // Bins run hardest-first in both scales: RIR 0 and RPE 10 are the same set.
  const binLabel = b => kind === 'rpe' ? (b.tail ? '≤ 6' : String(10 - b.rir)) : (b.tail ? b.rir + '+' : String(b.rir))
  const parts = hist.map((b, i) => b.rir <= HARD_RIR
    ? { key: b.rir, label: hd + ' ' + binLabel(b), n: b.n, share: b.pct || 0, color: 'var(--gold-ink)', opacity: EFFORT_RAMP[Math.min(i, 3)] }
    : { key: b.rir, label: hd + ' ' + binLabel(b), n: b.n, share: b.pct || 0, color: 'var(--label-3)' })

  return <div className="card effort-card">
    <h2>{t('Effort')} <span className="dim">· {t('how close to failure')}{estimated ? ' · ' + t('estimated') : ''}</span></h2>
    <Segmented className="seg-range" of={t('Effort')} value={win} onChange={setWin}
      options={[{ value: 30, label: '30d' }, { value: 90, label: '90d' }, { value: 365, label: '1Y' }, { value: 0, label: t('All') }]} />
    {sum.rated === 0 && sum.est === 0 ? <div className="muted small">{t('No rated sets in this period.')}</div> : <>
      {/* One figure leads (the average); the share of hard sets is its sentence, in ink, not a
          second headline in yellow competing with it. */}
      <div className="effort-head">
        <span className="stat-v">{sum.avg == null ? '–' : fmtNum(toScale(kind, sum.avg)) + ' ' + hd}</span>
        <span className="small dim">{t('average effort')}</span>
      </div>
      <div className="small effort-sub">
        {sum.hardPct != null && <><b>{Math.round(sum.hardPct * 100)}%</b> {t('at {0} {1} or harder', hd, fmtNum(toScale(kind, HARD_RIR)))} · </>}
        <span className="dim">{estimated
          ? t('{0} rated · {1} estimated of {2} sets', sum.rated, sum.est, sum.done)
          : t('{0} of {1} finished sets rated', sum.rated, sum.done)}</span>
      </div>
      {estimated && <div className="small dim effort-est" data-effort-estimated>
        {t('Estimated from your weights, taking your best set of the last 90 days as all-out. Rate a few sets and this turns into the real thing.')}
      </div>}
      {effortOf(S) === 'none' && <div className="small effort-off">
        {t('Effort per set is off. Turn it on in Settings → Workout to keep rating.')}
      </div>}
      {pts.length > 1 && <>
        <h4 className="sec">{t('Week by week')}</h4>
        {/* Harder is up on either scale, and the axis says so in words: an RIR axis counts down
            as the sets get harder, so its 0 sits at the top. */}
        <div className="chart"><LineChart points={pts} h={140} unit={hd} color="var(--gold-ink)" invert={kind === 'rir'}
          yHint={{ hi: t('Harder') }} tickPrefix={hd + ' '} ariaLabel={t('Week by week')} /></div>
      </>}
      <h4 className="sec">{t('Where the sets land')}</h4>
      <StackBar parts={parts} ariaLabel={t('Where the sets land')}
        fmtValue={p => (p.n ? p.n + ' · ' + Math.round(p.share * 100) + '%' : '–')} />
      <div className="small dim effort-foot">
        {t('Most working sets belong close to failure, not at it. Half at the floor and half at the top still average out to a healthy-looking middle.')}
      </div>
    </>}
  </div>
}

// How long each exercise takes, on average a session, from when its sets were ticked
// (lib/exercise-time.js): the rest before a set and the setup count, so it is what an exercise
// costs in a workout. Only workouts with tick times count; imported history has none.
const TIME_ROWS = 6
export function ExerciseTimeCard({ S }) {
  const [win, setWin] = useState(90)
  const [all, setAll] = useState(false)
  const rows = useMemo(() => exerciseTimeRows(S.workouts, rangeStart(win)), [S.workouts, win])
  const shown = all ? rows : rows.slice(0, TIME_ROWS)
  const max = rows.length ? rows[0].avg : 0
  const nameOf = id => (EXIDX[id] ? exerciseNameFor(EXIDX[id]) : id)
  return <div className="card" data-exercise-time>
    <h2>{t('Time per exercise')} <span className="dim">· {t('Average time a session, counted from when its sets were ticked.')}</span></h2>
    <Segmented className="seg-range" of={t('Time per exercise')} value={win} onChange={v => { setWin(v); setAll(false) }} options={rangeOptions()} />
    {rows.length ? <div className="sbar-list">{shown.map(r => <BarRow key={r.id} fill={max ? r.avg / max : 0}
      label={nameOf(r.id)} labelClass={exerciseNameClass(EXIDX[r.id])}
      value={fmtDur(Math.max(r.avg, 60000))}
      onClick={() => exerciseHistorySheet(r.id)} />)}</div> : <div className="muted small">{t('No timed sets in this period.')}</div>}
    {rows.length > TIME_ROWS && <Button className="sbar-more" trailingIcon={all ? 'chevronUp' : 'chevronDown'} aria-expanded={all} aria-label={nameIn(t('Time per exercise'), t(all ? 'Show less' : 'Show more'))}
      onClick={() => setAll(v => !v)}>{t(all ? 'Show less' : 'Show more')}</Button>}
  </div>
}

export { SET_COLORS, rangeOptions, rangeStart, RECENT_ROWS, MusclesCard, EffortCard }
