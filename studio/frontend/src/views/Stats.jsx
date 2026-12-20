import { useEffect, useMemo, useRef, useState } from 'react'
import { scrollToTop } from '../lib/scroll-top.js'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { countedS } from '../lib/counted-log.js'
import { isGruntzWorkout, useGruntzHistory } from '../lib/gruntz-history.js'
import { GruntzProgress } from '../components/GruntzTools.jsx'
import { HistoryWorkoutRow } from './History.jsx'
import { dayPhotosOf, serverTakesDayPhotos } from '../lib/day-photos.js'
import { EXIDX, matchExercise, betterWeight, isAssisted } from '../lib/exercises.js'
import { lastBW, setLabel, modeOf, entriesForExercise, metricEntriesForExercise, metricModeForEntry, bestWeightForEntry, completedRepsOf, workoutDay, workoutAt, lifetimeVolume } from '../lib/history.js'
import { fmtNum, fmtDate, fmtVol, todayISO, exerciseNameText } from '../lib/format.js'
import { entryTimes } from '../lib/exercise-time.js'
import { speedUnitOf, speedLabel, toSpeed } from '../lib/speed.js'
import { t, tn, exerciseNameFor, getLang } from '../lib/i18n.js'
import { Arranged, CustomizeLink } from '../components/PageLayout.jsx'
import { groupHidden, linkShown } from '../lib/page-layout.js'
import { lifetimeTotals, likenessOf } from '../lib/lifetime.js'
import { LB_KG } from '../lib/units.js'
import CardioWeekCard from '../components/CardioWeek.jsx'
import { bwSheet, goalSheet, calendarSheet, dayOverrideSheet, workoutDetailSheet, exerciseHistorySheet, bwDeltaColor, weighInsSheet } from '../sheets.jsx'
import LineChart from '../components/LineChart.jsx'
import WeightRate from '../components/WeightRate.jsx'
import Heatmap from '../components/Heatmap.jsx'
import Icon from '../components/Icon.jsx'
import { StreakCard } from '../components/Streak.jsx'
import { ChallengesStatsCard } from '../components/Challenges.jsx'
import { wrappedYears } from '../lib/wrapped.js'
import { openWrapped, openMonthStory } from '../lib/wrapped-ui.js'
import DailyFormCard from '../components/DailyFormCard.jsx'
import { offeredMonth, monthLabel } from '../lib/month-story.js'
import { streakInfo } from '../lib/streak.js'
import { reportSheet } from '../components/ReportSheet.jsx'
import { ChartLegend } from '../components/StatBars.jsx'
import { StrengthLevelsCard } from '../components/StrengthLevel.jsx'
import { loadOfWeeklyPlan } from '../lib/muscles.js'
import { e1rmSeries, best1RM, formulaOf } from '../lib/onerm.js'
import { currentDbLoad, workoutAs } from '../lib/dumbbells.js'
import { maxRepsSeries } from '../lib/pyramid.js'
import { weighInAt } from '../lib/bodyweight.js'
import { perSetSessions, perSetLines, dropOffSet } from '../lib/per-set.js'
import { relativeSeries } from '../lib/relative-strength.js'
import { hasEffort, hasEstimableEffort, displayScale, scaleName, toScale, avgRir, rirOf } from '../lib/effort.js'
import { Button, Segmented, SelectRow, Row } from '../components/ui.jsx'
import { tappable } from '../lib/use-sheet-keyboard.js'
import { exView, exUnitOf, shownWeight } from '../lib/ex-unit.js'
import { isOn } from '../lib/modules.js'
import { isoRun } from '../lib/bidi.js'
import { SET_COLORS, rangeOptions, rangeStart, RECENT_ROWS, MusclesCard, EffortCard, ExerciseTimeCard } from './StatsCards.jsx'

// The sticky index over Stats (redesign 1.4.5, P5): Overview, Body, Lifts and, when there is any,
// Effort. A tap scrolls to that part and puts it in the address (#/stats?section=lifts, so the
// part can be linked and comes back on reload); scrolling moves the highlight along. The address
// is rewritten with replaceState, not a router navigation, so the app's own scroll restore for a
// route change never fights the scroll the tap just started.
const sectionOfHash = () => (/[?&]section=([a-z]+)/.exec(typeof window === 'undefined' ? '' : window.location.hash || '') || [])[1] || ''
export function StatsIndex({ sections }) {
  const asked = sectionOfHash()
  const [cur, setCur] = useState(sections.some(x => x.value === asked) ? asked : 'overview')
  const quietUntil = useRef(0)   // the scroll a tap started is not the reader's: hold the spy
  const go = (v, smooth = true) => {
    setCur(v)
    quietUntil.current = Date.now() + 900
    const behavior = smooth ? 'smooth' : 'auto'
    // The same way up as the back-to-top button: a glide WebKit drops is finished as a jump.
    if (v === 'overview') { if (smooth) scrollToTop(); else window.scrollTo?.({ top: 0, behavior }) }
    else document.getElementById('stats-' + v)?.scrollIntoView?.({ block: 'start', behavior })
    try {
      const base = (window.location.hash || '#/stats').split('?')[0]
      window.history.replaceState(window.history.state, '', base + (v === 'overview' ? '' : '?section=' + v))
    } catch { /* a sandboxed frame: the scroll is what matters */ }
  }
  useEffect(() => {
    if (!asked || asked === 'overview' || !sections.some(x => x.value === asked)) return
    // Once now, and once more when the cards above have drawn their charts and grown: the first
    // jump alone landed a screen short. Not again if the reader has started scrolling by then.
    const frame = window.requestAnimationFrame(() => go(asked, false))
    let moved = false
    const mark = () => { moved = true }
    window.addEventListener('touchstart', mark, { passive: true, once: true })
    window.addEventListener('wheel', mark, { passive: true, once: true })
    const settle = window.setTimeout(() => { if (!moved) go(asked, false) }, 450)
    return () => { window.cancelAnimationFrame(frame); window.clearTimeout(settle); window.removeEventListener('touchstart', mark); window.removeEventListener('wheel', mark) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let raf = 0
    const spy = () => {
      raf = 0
      if (Date.now() < quietUntil.current) return
      // A sheet pins the body (Modals.jsx): scrollY is 0 and the page as tall as the screen, which
      // read as "at the very bottom" and moved the highlight to Effort behind every sheet opened
      // from Stats (Ranges, About you). The pinned page has not moved; leave the highlight.
      if (document.body.style.position === 'fixed') return
      const bar = document.querySelector('.stats-index')
      const line = (bar ? bar.getBoundingClientRect().bottom : 0) + 24
      let on = 'overview'
      for (const x of sections) {
        const el = document.getElementById('stats-' + x.value)
        if (el && el.getBoundingClientRect().top <= line) on = x.value
      }
      // the last part may be too short to reach the line: at the very bottom it is the one read
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) on = sections[sections.length - 1].value
      setCur(c => (c === on ? c : on))
    }
    const onScroll = () => { if (!raf) raf = window.requestAnimationFrame(spy) }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => { window.removeEventListener('scroll', onScroll); if (raf) window.cancelAnimationFrame(raf) }
  }, [sections.length]) // eslint-disable-line react-hooks/exhaustive-deps
  return <nav className="stats-index" aria-label={t('Stats')}>
    <Segmented className="stats-index-seg" value={cur} onChange={v => go(v)} options={sections} />
  </nav>
}

export default function Stats() {
  const nav = useNavigate()
  // Exercises kept out of progression are kept out of the statistics too (lib/counted-log.js).
  // What only says you trained that day, the Activity heatmap by time and Recent workouts, reads
  // the log as it is, like History and the calendar: a workout kept out of progression was still
  // a workout (Discord 2026-11-22: it vanished from both).
  const logS = useStore(s => s.S)
  const S = countedS(logS)
  const photoUser = useStore(s => s.user)
  // Only overview readers get the native summaries. Lift calculations, reports,
  // challenges, and workout editors use the detailed Studio log as before.
  const history = useGruntzHistory(logS, photoUser?.id)
  const overview = countedS(history)
  const logged = history.workouts || []
  const photoConfig = useStore(s => s.config)
  const [range, setRange] = useState(90)
  // Plan's "Weekly muscle volume" row lands here (/stats?focus=weekly-volume): the Muscles card
  // opens on Planned and scrolls into view. The router is a HashRouter, so the query sits in the
  // hash; the scroll waits a frame for the page's own scroll-to-top on navigation to happen first.
  const [planFocus] = useState(() => /[?&]focus=weekly-volume\b/.test(typeof window === 'undefined' ? '' : window.location.hash || ''))
  useEffect(() => {
    if (!planFocus) return
    const frame = window.requestAnimationFrame(() => document.getElementById('weekly-volume')?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }))
    return () => window.cancelAnimationFrame(frame)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const [exId, setExId] = useState(null)
  const [exMetric, setExMetric] = useState('top')
  // What the Body weight view measures the lift by: 'e1rm' (default) or the heaviest set.
  const [relBasis, setRelBasis] = useState('e1rm')
  // Exercise progress over a date range (issue #511), All by default. Only the chart follows it:
  // "Best:" and the recent sessions under it stay all-time.
  const [exRange, setExRange] = useState(0)
  const exFrom = useMemo(() => rangeStart(exRange), [exRange])
  const inExRange = p => p.t >= exFrom
  const now = Date.now()
  const kind = displayScale(S)
  const hd = scaleName(kind)
  // Settings → Modules (lib/modules.js): a module switched off takes its parts of Stats with it.
  const on = id => isOn(S, id)
  const effortOn = on('effort'), bodyOn = on('body'), motivationOn = on('motivation')

  const bwPts = S.bodyweight.filter(b => range === 0 || weighInAt(b) > now - range * 86400000)
    .map(b => ({ t: weighInAt(b), y: b.w, d: b.d }))
  const bw30 = S.bodyweight.filter(b => weighInAt(b) > now - 30 * 86400000)
  const bwDelta30 = bw30.length > 1 ? bw30[bw30.length - 1].w - bw30[0].w : null
  const workouts = S.workouts
  const monthW = overview.workouts.filter(w => workoutDay(w)?.slice(0, 7) === todayISO().slice(0, 7)).length
  const lifetime = lifetimeVolume(overview)
  const totals = useMemo(() => {
    const result = lifetimeTotals(overview)
    for (const w of overview.workouts) if (isGruntzWorkout(w)) result.sets += w.sets
    return result
  }, [overview.workouts]) // eslint-disable-line react-hooks/exhaustive-deps
  const likeness = likenessOf(S.unit === 'lb' ? lifetime * LB_KG : lifetime)
  // The streak with its best run, freezes and badges (lib/streak.js).
  const streak = streakInfo(history)

  // Dumbbell weights are read in each exercise's current meaning (lib/dumbbells.js), so the
  // chart and its best compare like with like across a switch between per bell and total.
  const meantIn = {}
  const metricDataOf = (workout, id) => {
    const entries = metricEntriesForExercise(workoutAs(workout, id, meantIn[id] ??= currentDbLoad(S, id)), id)
    const mode = entries.at(-1)?.mode || null
    const sameMode = entries.filter(item => item.mode === mode)
    const best = mode === 'reps' ? sameMode.reduce((value, item) => {
      const candidate = bestWeightForEntry(item.entry)
      if (!(candidate > 0)) return value
      return value > 0 ? betterWeight(id, value, candidate) : candidate
    }, 0) : 0
    return { mode, entries: sameMode, rows: sameMode.flatMap(item => item.rows), best }
  }
  const entryOf = id => workouts.flatMap(w => w.entries).find(e => e.id === id)
  const listOf = value => Array.isArray(value) ? value : value == null || value === '' ? [] : [value]
  const firstAvailable = (...values) => {
    for (const value of values) {
      const list = listOf(value)
      if (list.length) return list
    }
    return []
  }
  const nameOf = id => {
    if (EXIDX[id]) return exerciseNameFor(EXIDX[id])
    const entry = entryOf(id)
    return entry?.muscleSnapshot?.n || entry?.n || id
  }
  const matcherOf = id => {
    if (EXIDX[id]) return EXIDX[id]
    const entry = entryOf(id)
    const snapshot = entry?.muscleSnapshot || {}
    const primaries = firstAvailable(snapshot.primaries, entry?.primaries)
    const secondaries = firstAvailable(
      snapshot.sm, snapshot.secondaries, snapshot.muscleGroups,
      entry?.sm, entry?.secondaries, entry?.muscleGroups,
    )
    return {
      n: snapshot.n || entry?.n || id,
      bp: snapshot.bp || entry?.bp || '',
      tg: primaries[0] || snapshot.tg || entry?.tg || '',
      sm: secondaries,
      eq: snapshot.eq || entry?.eq || '',
      desc: snapshot.desc || entry?.desc || '',
    }
  }
  // Cardio is charted and ranked in the profile's speed unit; the sets keep km/h (lib/speed.js).
  const speedUnit = speedUnitOf(S)
  const currentOf = id => {
    for (let i = workouts.length - 1; i >= 0; i--) {
      const data = metricDataOf(workouts[i], id)
      if (!data.mode) continue
      const mode = data.mode
      const rows = data.rows
      const mx = mode === 'reps'
        ? data.best
        : Math.max(0, ...rows.map(s => mode === 'cardio' ? toSpeed(s.speed || 0, speedUnit) : mode === 'time' ? (s.sec || 0) : mode === 'distance' ? (s.m || 0) : (s.w || 0)))
      if (mx > 0) return mode === 'cardio' || mode === 'time' || mode === 'distance' ? { mx, unit: mode === 'cardio' ? speedLabel(speedUnit) : mode === 'distance' ? 'm' : 's' }
        // Sorted by the stored weight, labelled in the exercise's own unit (#657).
        : { mx, shown: shownWeight(S, id, mx), unit: exUnitOf(S, id) }
      // Unloaded reps work still has a current figure — its rep count. Without this the whole
      // picker label went blank and the exercise sorted to the bottom as if it had no history.
      if (mode === 'reps') {
        const reps = Math.max(0, ...rows.map(completedRepsOf))
        if (reps > 0) return { mx: reps, unit: t('reps') }
      }
    }
    return { mx: 0, unit: S.unit }
  }
  const exHist = [...new Set(workouts.flatMap(w => w.entries.map(e => e.id)))].filter(id => EXIDX[id] || nameOf(id) !== id)
  const exCurrent = Object.fromEntries(exHist.map(id => [id, currentOf(id)]))
  exHist.sort((a, b) => exCurrent[b].mx - exCurrent[a].mx || nameOf(a).localeCompare(nameOf(b)))
  const curEx = exId && exHist.includes(exId) ? exId : exHist[0] || null
  // A completed reps work row is authoritative for strength metrics, even when the parent
  // target also contains timed/cardio work. Entries without reps rows use their selected mode.
  // The chosen exercise is charted in its own weight unit when it has one (#657, lib/ex-unit.js):
  // its history read as it sees it. The tiles and totals above stay in the profile's unit.
  const XS = exView(S, curEx)
  const xw = XS.workouts
  const curMode = curEx ? (() => {
    for (let i = xw.length - 1; i >= 0; i--) {
      const data = metricDataOf(xw[i], curEx)
      if (data.mode) return data.mode
      const entries = entriesForExercise(xw[i], curEx)
      for (let j = entries.length - 1; j >= 0; j--) {
        const mode = metricModeForEntry(entries[j])
        if (mode) return mode
      }
    }
    return modeOf({ id: curEx })
  })() : 'reps'
  const curCardio = curMode === 'cardio'
  const curTimed = curMode === 'time'
  // A pull-up or a push-up carries no weight, so its "best weight" is 0 — and dropping every
  // zero point left the card reading "No data yet" for exercises with a full history behind
  // them (issue #5). When nothing in an exercise's history was ever loaded, the progress IS
  // the rep count, so plot that. Add a weighted set later and it switches back to weight on
  // its own, which is also the honest reading: that is when load became the thing improving.
  const repsOnly = curEx && curMode === 'reps' && !xw.some(w =>
    entriesForExercise(w, curEx).some(en => bestWeightForEntry(en) > 0))
  const metric = s => curCardio ? toSpeed(s.speed || 0, speedUnit) : curTimed ? (s.sec || 0) : (s.w || 0)
  const exUnit = curCardio ? speedLabel(speedUnit) : curTimed ? 's' : repsOnly ? t('reps') : XS.unit
  let exPts = [], exList = [], exBest = 0
  if (curEx) {
    xw.forEach(w => {
      const data = metricDataOf(w, curEx)
      if (data.mode === curMode) {
        const doneSets = data.rows
        const representative = data.entries.at(-1)?.entry
        const mx = curMode === 'reps'
          ? (repsOnly ? Math.max(0, ...doneSets.map(completedRepsOf)) : data.best)
          : Math.max(0, ...doneSets.map(metric))
        if (mx > 0) {
          exPts.push({ t: workoutAt(w), y: mx, d: w.d, sets: doneSets, target: representative?.target })
          // Weighted work on an assistance machine reads the other way: the smallest load is the
          // best (issue #232). Reps, duration and speed are always "more is better".
          const better = curMode === 'reps' && !repsOnly ? betterWeight(curEx, exBest || mx, mx) : Math.max(exBest, mx)
          exBest = exBest > 0 ? better : mx
        }
      }
    })
    exList = exPts.slice(-5).reverse()
  }
  // Estimated 1RM (issue #18) — only reps-mode training produces one, so cardio and timed
  // work simply have no points and the toggle stays hidden.
  // Both memoised on the same inputs, and it has to start at e1rmSeries: LineChart clears its
  // hover whenever `points` changes identity, so a chart array rebuilt on every render made the
  // tooltip vanish under your finger the moment anything else on this screen re-rendered.
  // Memoising only the .map() would not have helped — its dependency was itself rebuilt each time.
  const e1Pts = useMemo(
    () => (curEx && curMode === 'reps' ? e1rmSeries(XS, curEx) : []),
    [XS, curEx, curMode],
  )
  const e1ChartPts = useMemo(() => e1Pts.filter(p => p.t >= exFrom).map(p => ({ t: p.t, y: p.y, d: p.d })), [e1Pts, exFrom])
  const e1Best = curEx && curMode === 'reps' ? best1RM(XS, curEx) : null
  const showE1 = e1Pts.length > 0
  // Effort on this exercise, per session. It rides on the top-set curve as well as having a
  // curve of its own, because the two only mean something together: the same weight moved
  // with more left in the tank is progress a weight-only chart draws as a flat line.
  const exRir = exPts.map(p => avgRir(p.sets))
  const showEff = effortOn && exRir.filter(v => v != null).length >= 3
  const effPts = exPts.map((p, i) => (exRir[i] == null ? null : { t: p.t, y: toScale(kind, exRir[i]), d: p.d })).filter(p => p && inExRange(p))
  // Pyramid sets' Max sets: the most reps in one, per workout — the point of a Max set is seeing
  // that number climb, which the top-set weight line does not show.
  const maxPts = useMemo(
    () => (curEx && curMode === 'reps' ? maxRepsSeries(xw, curEx).map(p => ({ t: p.t, y: p.y, d: p.d, note: p.w > 0 ? fmtNum(p.w) + ' ' + XS.unit : undefined })) : []),
    [xw, curEx, curMode, XS.unit],
  )
  const showMax = maxPts.length > 0
  const maxBest = showMax ? Math.max(...maxPts.map(p => p.y)) : 0
  const maxChartPts = useMemo(() => maxPts.filter(p => p.t >= exFrom), [maxPts, exFrom])
  // Per set (issue #145): one line per set number, to see which set you drop off on — often not
  // the last. Offered once two sessions are logged and one of them has two sets or more.
  // Memoised like e1Pts: LineChart drops its hover whenever `points` changes identity.
  // Loaded work is drawn as each set's estimated 1RM, so straight sets at one weight still part
  // where reps were lost. Reps instead for unloaded work, an assistance machine (where a 1RM
  // reads backwards), or a history of sets all past the estimate's rep cap.
  const oneRmFormula = formulaOf(S)
  // The language, read here for the names the per-set series carry. The shell re-renders when the
  // language changes (App's useLang), and the memo has to follow it: the legend under the chart
  // renames itself on every render, so a name left in the old language disagrees with it.
  const lang = getLang()
  const perSet = useMemo(() => {
    if (!curEx || curMode !== 'reps') return null
    const usable = list => list.length >= 2 && list.some(s => s.sets.length >= 2)
    let metric = repsOnly || isAssisted(curEx) ? 'reps' : 'e1rm'
    let sessions = perSetSessions(xw, curEx, { metric, formula: oneRmFormula })
    if (metric === 'e1rm' && !usable(sessions)) sessions = perSetSessions(xw, curEx, { metric: metric = 'reps' })
    if (!usable(sessions)) return null
    const { lines, hidden } = perSetLines(sessions)
    const shown = new Set(lines.map(l => l.n))
    return {
      series: lines.map(l => ({ n: l.n, points: l.points, color: SET_COLORS[l.n - 1], label: t('Set {0}', l.n) })),
      anchors: sessions.map(s => ({
        t: s.t, d: s.d, y: Math.max(...s.sets.map(x => x.y)),
        note: s.sets.filter(x => shown.has(x.n)).map(x => x.n + ': ' + (repsOnly ? x.r : fmtNum(x.w) + '×' + x.r)).join(' · '),
      })),
      ns: lines.map(l => l.n),
      hidden,
      metric,
      drop: dropOffSet(sessions),
    }
  }, [xw, curEx, curMode, repsOnly, oneRmFormula, lang])
  // The same sessions cut to the range; a set number with nothing left in it drops out of the legend.
  const perSetChart = useMemo(() => {
    if (!perSet) return null
    const series = perSet.series.map(s => ({ ...s, points: s.points.filter(p => p.t >= exFrom) })).filter(s => s.points.length)
    return { anchors: perSet.anchors.filter(p => p.t >= exFrom), series, ns: series.map(s => s.n) }
  }, [perSet, exFrom])
  // Progress against body weight: the lift's effective load (body weight included for bodyweight
  // and assisted work) as a share of the body weight at the time, so it only rises when you got
  // stronger for your size. Both bases are memoised on the same inputs as e1Pts, for the same reason.
  // On a top-set basis a bare bodyweight exercise is a flat 100%, so that basis is only offered
  // when it actually varies.
  const relE1 = useMemo(() => (curEx && curMode === 'reps' ? relativeSeries(XS, curEx, { basis: 'e1rm' }) : []), [XS, curEx, curMode])
  const relTop = useMemo(() => (curEx && curMode === 'reps' ? relativeSeries(XS, curEx, { basis: 'top' }) : []), [XS, curEx, curMode])
  const canRelE1 = relE1.length >= 2 && !relE1.some(p => p.assisted)
  const canRelTop = relTop.length >= 2 && relTop.some(p => Math.abs(p.y - relTop[0].y) > 1e-9)
  const relUsed = relBasis === 'top' ? (canRelTop ? 'top' : 'e1rm') : (canRelE1 ? 'e1rm' : 'top')
  const relPts = relUsed === 'top' ? relTop : relE1
  const relChartPts = useMemo(() => relPts.filter(p => p.t >= exFrom).map(p => ({
    t: p.t, y: p.y * 100, d: p.d,
    note: (relUsed === 'e1rm' ? t('Est. 1RM') + ' ' : '') + fmtNum(p.load) + ' ' + XS.unit + ' @ ' + fmtNum(p.bw) + ' ' + XS.unit,
  })), [relPts, relUsed, exFrom, XS.unit])
  const showRel = canRelE1 || canRelTop
  const onRel = showRel && exMetric === 'bodyweight'
  const onSets = !!perSet && exMetric === 'sets'
  const onE1 = showE1 && exMetric === 'e1rm'
  const onEff = showEff && exMetric === 'effort'
  const onMax = showMax && exMetric === 'max'
  const topPts = exPts.map((p, i) => ({
    t: p.t, y: p.y, d: p.d,
    // 0 RIR (nothing left) is a full dot, 4+ a faint one; unrated sessions keep the plain line.
    m: exRir[i] == null ? null : 1 - Math.min(4, Math.max(0, exRir[i])) / 4,
    note: exRir[i] == null ? undefined : hd + ' ' + fmtNum(toScale(kind, exRir[i]))
  })).filter(inExRange)
  const chartPts = onSets ? perSetChart.anchors : onRel ? relChartPts : onMax ? maxChartPts : onEff ? effPts : onE1 ? e1ChartPts : topPts
  // A line needs two workouts. A range that holds fewer says so, instead of a lone dot or an empty box.
  const rangeTooShort = exRange !== 0 && chartPts.length < 2
  // The chart menu (stats redesign): the metrics were a segmented control of five or six options
  // that ran past the card ("Bod…") with a second one under it for the body weight basis. Now it is
  // one row that opens a sheet, and the basis is two entries of the same list.
  const relBoth = canRelE1 && canRelTop
  const exOpts = [{ value: 'top', label: t('Top set') }]
  if (perSet) exOpts.push({ value: 'sets', label: t('Per set') })
  if (showE1) exOpts.push({ value: 'e1rm', label: t('Est. 1RM') })
  if (showEff) exOpts.push({ value: 'effort', label: t('Effort') })
  if (showMax) exOpts.push({ value: 'max', label: t('Max reps') })
  if (relBoth) exOpts.push({ value: 'bw-e1rm', label: t('Bodyweight') + ' · ' + t('Est. 1RM') }, { value: 'bw-top', label: t('Bodyweight') + ' · ' + t('Top set') })
  else if (showRel) exOpts.push({ value: 'bodyweight', label: t('Bodyweight') })
  const exMetricValue = onRel ? (relBoth ? 'bw-' + relUsed : 'bodyweight') : onMax ? 'max' : onEff ? 'effort' : onE1 ? 'e1rm' : onSets ? 'sets' : 'top'
  // The chart is named for the curve the picker says it is, so the name and the choice cannot drift apart.
  const exChartName = (exOpts.find(o => o.value === exMetricValue) || exOpts[0]).label
  const pickMetric = v => {
    if (v.startsWith('bw-')) { setRelBasis(v.slice(3)); setExMetric('bodyweight') } else setExMetric(v)
  }
  // The table under the chart: one row a day, its top set, effort as a small tag beside it
  // instead of "(RIR 3)" after every set (it wrapped on every row). The whole session is a tap
  // away in the exercise's history sheet.
  const strip = s => ({ ...s, rir: undefined, rpe: undefined, sides: s.sides ? { L: { ...s.sides.L, rir: undefined, rpe: undefined }, R: { ...s.sides.R, rir: undefined, rpe: undefined } } : s.sides })
  const topSetOf = sets => {
    let best = null, bv = 0
    for (const s of sets) {
      const v = curMode === 'reps' ? (repsOnly ? completedRepsOf(s) : (s.w || 0)) : metric(s)
      if (!(v > 0)) continue
      // Heavier wins; an assistance machine's lighter load wins (betterWeight, #232); on a tie
      // the set with more reps.
      const wins = !best ? true
        : v === bv ? completedRepsOf(s) > completedRepsOf(best)
          : curMode === 'reps' && !repsOnly ? betterWeight(curEx, bv, v) === v : v > bv
      if (wins) { best = s; bv = v }
    }
    return best || sets[0] || null
  }

  const effortCard = effortOn && (hasEffort(S) || hasEstimableEffort(S))
  const timeCard = workouts.some(w => entryTimes(w).length)
  // With Effort off the time per exercise moves to the end of Lifts, so no part is a lone card.
  // Hidden in Customize: a part whose cards are all hidden goes with them (Body and Lifts keep
  // their list of pages, so they stay).
  const gone = g => groupHidden(S, 'stats', g)
  const hasEffortSect = (effortCard || (effortOn && timeCard)) && !gone('effort')
  const sections = [
    ...(gone('overview') ? [] : [{ value: 'overview', label: t('Overview') }]),
    ...(bodyOn && !gone('body') ? [{ value: 'body', label: t('Body') }] : []),
    { value: 'lifts', label: t('Lifts') },
    ...(hasEffortSect ? [{ value: 'effort', label: t('Effort') }] : []),
  ]
  const recent = [...logged].reverse().slice(0, RECENT_ROWS)
  const wrapped = motivationOn ? wrappedYears(S) : []
  // Your month (v1.4.5): last month's story once it is over, this month's so far before that.
  const storyMonth = motivationOn ? offeredMonth(S, todayISO()) : null
  const thisYear = new Date().getFullYear()
  const exLegend = onSets && !rangeTooShort && perSetChart.ns.length > 0
  // The pages behind Stats as one grouped list (stats redesign): they were four cards with a
  // paragraph and an Open button each, dressed as content. Under Body, where two of them live;
  // with the Body module off, at the end of Lifts, without the two that are Body's.
  // Each row can be switched off in Customize, and the whole list hidden there (lib/page-layout.js).
  const keep = id => linkShown(S, id)
  const linkRows = [
    keep('measurements') && bodyOn && <Row key="m" title={t('Body measurements')} accessory="chevron" tour="stats-measure" className="stats-link"
      value={(S.measurements || []).length ? fmtDate(S.measurements[S.measurements.length - 1].d, true) : null}
      onClick={() => nav('/measurements')} />,
    // Also before the first workout wherever a photo can be filed under a day: else the gallery,
    // and its camera, could not be reached to add the very first one.
    keep('photos') && bodyOn && (workouts.length > 0 || dayPhotosOf(S).length > 0 || serverTakesDayPhotos(photoUser, photoConfig)) && <Row key="p" title={t('Progress photos')} accessory="chevron" className="stats-link" onClick={() => nav('/progress-photos')} />,
    keep('balance') && workouts.length > 0 && <Row key="b" title={t('Structural balance')} subtitle={t('See which lift is holding back the rest.')} accessory="chevron" className="stats-link" onClick={() => nav('/structural-balance')} />,
    // Every note in one feed (views/Journal.jsx): workouts, sets, exercises, check-ins, days off.
    keep('journal') && <Row key="j" title={t('Journal')} subtitle={t('Every note you wrote, in one place.')} accessory="chevron" className="stats-link" onClick={() => nav('/journal')} />,
    keep('tools') && <Row key="t" title={t('Tools')} subtitle={t('1RM table, RPE load, DOTS, BMI, body fat, pace.')} accessory="chevron" className="stats-link" onClick={() => nav('/tools')} />,
    keep('month') && storyMonth && <Row key="month" title={t('Your month')} value={storyMonth === todayISO().slice(0, 7) ? t('So far') : monthLabel(storyMonth)} accessory="chevron"
      className="stats-link month-story" onClick={() => openMonthStory(storyMonth)} />,
    ...(keep('year') ? wrapped : []).map(y => <Row key={y} title={t('Your year')} value={y === thisYear ? t('So far') : String(y)} accessory="chevron"
      className="stats-link" onClick={() => openWrapped(y)} />),
  ].filter(Boolean)
  const statsLinks = linkRows.length > 0 && <div>
    <h4 className="sec">{t('More')}</h4>
    <div className="sect-b stats-links" data-stats-links>{linkRows}</div>
  </div>

  return <>
    <div className="hdr"><div><h1>{t('Stats')}</h1><div className="sub">{t('Progress & history')}</div></div>
      <div className="row" style={{ gap: 8 }}>
        <button className="iconbtn" onClick={reportSheet} aria-label={t('Performance report')} title={t('Performance report')}><Icon name="note" /></button>
        <button className="iconbtn" data-tour="stats-history" onClick={() => nav('/history')} aria-label={t('History')}><Icon name="history" /></button>
      </div></div>

    {/* The page in four parts (redesign 1.4.5, P5), each with its own heading, and a sticky index
        that jumps to them and follows the scroll. It is still one page: every card is where a
        scroll finds it. /stats?section=lifts (and body, effort) opens on that part. */}
    <StatsIndex sections={sections} />

    {!gone('overview') && <section className="stats-sect" id="stats-overview" data-stats-sect="overview" aria-label={t('Overview')}>
    {/* The headline numbers as one divided card: three across, the lifetime total under them at
        full width (a few hundred sessions make a long number). The week streak is not a tile any
        more: it is the card right below, once. */}
    {/* The cards of each part are yours to arrange (Customize at the end of the page,
        components/PageLayout.jsx); a card stays in its own part. */}
    <Arranged page="stats" S={S} items={[
      { id: 'totals', node: <div className={'kpis' + (bodyOn ? '' : ' two')} data-tour="stats-tiles">
      <div className="tile"><div className="l">{t('Workouts')}</div><div className="v">{totals.workouts}</div></div>
      <div className="tile"><div className="l">{t('This month')}</div><div className="v">{monthW}</div></div>
      {bodyOn && <div className="tile"><div className="l">{t('Weight 30d')}</div><div className="v" style={{ color: bwDelta30 === null ? 'inherit' : bwDeltaColor(bwDelta30, (lastBW(S) || {}).w || 0) }}>{bwDelta30 === null ? '–' : (bwDelta30 > 0 ? '+' : '') + fmtNum(bwDelta30) + ' ' + S.unit}</div></div>}
      {/* Everything ever lifted (Discord): imports included, warm-ups only when the profile
          counts them (#719). */}
      {/* With the rest of the all-time sums under it (Discord, 10-22), and a size to picture. */}
      {lifetime > 0 && <div className="tile wide" data-lifetime-volume><div className="l">{t('Lifted in total')}</div><div className="v">{fmtVol(Math.round(lifetime), S.unit)}</div>
        <div className="small muted lifetime-sub" data-lifetime-totals>{[tn('{0} workout', '{0} workouts', totals.workouts), tn('{0} set', '{0} sets', totals.sets), ...(totals.hours >= 1 ? [t('{0} h', fmtNum(Math.round(totals.hours)))] : [])].join(' · ')}</div>
        {likeness && <div className="small lifetime-like">{likeness}</div>}
      </div>}
    </div> },
      { id: 'gruntz', node: <GruntzProgress /> },
      { id: 'streak', node: logged.length > 0 && motivationOn && <StreakCard info={streak} onHelp={() => calendarSheet(undefined, { help: true })} /> },
      // The month's challenges and the trophy shelf (lib/challenges.js), folded to one line.
      { id: 'challenges', node: workouts.length > 0 && motivationOn && <ChallengesStatsCard S={S} /> },
      // Daily form (v1.4.5): vitals from the phone's health store and what the check-ins say.
      { id: 'dailyform', node: on('health') && <DailyFormCard S={S} /> },
      // Cardio minutes a week, with a goal if you set one (D#84).
      { id: 'cardio', node: workouts.length > 0 && <CardioWeekCard S={S} /> },
      { id: 'activity', node: <div className="card">
      <h2>{t('Activity (last 12 months)')}</h2>
      <Heatmap
        S={S.heatmapMetric === 'vol' ? overview : history}
        metric={S.heatmapMetric === 'vol' ? 'vol' : 'time'}
        onMetricChange={metric => useStore.getState().update(s => { s.heatmapMetric = metric })}
        onDay={iso => {
          const ws = logged.filter(w => workoutDay(w) === iso)
          if (ws.some(isGruntzWorkout)) nav('/history', { state: { day: iso } })
          else if (ws.length === 1) workoutDetailSheet(ws[0])
          else if (ws.length) calendarSheet(iso)
          else dayOverrideSheet(iso)
        }}
      />
    </div> },
      { id: 'recent', node: logged.length > 0 && <div>
      <div className="row between stats-list-h">
        <h4 className="sec" style={{ margin: 0 }}>{t('Recent workouts')}</h4>
        <Button size="sm" variant="ghost" trailingIcon="chevronRight" onClick={() => nav('/history')}>{t('All')} {logged.length}</Button>
      </div>
      <div className="list">{recent.map(w => <HistoryWorkoutRow key={w.id} w={w} />)}</div>
    </div> },
    ]} />

    </section>}

    {bodyOn && !gone('body') && <section className="stats-sect" id="stats-body" data-stats-sect="body" aria-labelledby="stats-h-body">
      <h2 className="stats-sect-h" id="stats-h-body">{t('Body')}</h2>
    <Arranged page="stats" S={S} items={[{ id: 'bodyweight', node: <div className="card">
      <div className="row between bw-head" style={{ marginBottom: 8 }}>
        <h2 style={{ margin: 0 }}>{t('Body weight')}</h2>
        <div className="row" style={{ gap: 8 }}>
          <Button size="sm" icon="target" style={S.targetW ? { color: 'var(--gold-ink)' } : undefined} onClick={goalSheet}>{S.targetW ? fmtNum(S.targetW) : t('Goal')}</Button>
          <Button size="sm" icon="plus" onClick={() => bwSheet()}>{t('Log')}</Button>
        </div>
      </div>
      <Segmented className="seg-range" of={t('Body weight')} value={range} onChange={setRange}
        options={rangeOptions()} />
      <div className="chart"><LineChart points={bwPts} h={160} unit={S.unit} goal={S.targetW} ariaLabel={t('Body weight')} /></div>
      {/* the weekly rate and, with one set, how it sits in its corridor (#759) */}
      {S.bodyweight.length > 0 && <WeightRate S={S} />}
      {/* every weigh-in, week by week with its average (Discord 'Weight') */}
      {S.bodyweight.length > 0 && <div className="row" style={{ justifyContent: 'flex-end', marginTop: 4 }}>
        <Button size="sm" variant="ghost" trailingIcon="chevronRight" onClick={weighInsSheet}>{t('All weigh-ins')}</Button>
      </div>}
    </div> },
      { id: 'links', node: statsLinks }]} />
    </section>}

    <section className="stats-sect" id="stats-lifts" data-stats-sect="lifts" aria-labelledby="stats-h-lifts">
      <h2 className="stats-sect-h" id="stats-h-lifts">{t('Lifts')}</h2>
    <Arranged page="stats" S={S} items={[
      { id: 'progress', node: <div className="card" data-tour="stats-records">
      <h2>{t('Exercise progress')}</h2>
      {exHist.length ? <>
        {/* What to chart, as one grouped list: the exercise, then the chart of it. */}
        <div className="sect-b ex-pick">
          <SelectRow title={t('Exercise')} sheetTitle={t('Exercise progress')} value={curEx} onChange={setExId} stackedValue
            options={exHist.map(id => ({ value: id, label: (EXIDX[id] ? exerciseNameText(EXIDX[id]) : nameOf(id)) + (exCurrent[id].mx ? ' · ' + fmtNum(exCurrent[id].shown ?? exCurrent[id].mx) + ' ' + exCurrent[id].unit : '') }))}
            search={{
              placeholder: t('Search…'),
              label: t('Search…'),
              emptyLabel: t('No match'),
              match: (option, query) => matchExercise(matcherOf(option.value), query),
            }} />
          {exOpts.length > 1 && <SelectRow title={t('Chart')} value={exMetricValue} onChange={pickMetric} options={exOpts} />}
        </div>
        <Segmented className="seg-range" of={t('Exercise progress')} value={exRange} onChange={setExRange} options={rangeOptions()} />
        <div className="chart">
          {rangeTooShort
            ? <div className="empty small">{t('Fewer than two workouts in this period. Pick a longer one.')}</div>
            : onSets
            ? <LineChart points={perSetChart.anchors} series={perSetChart.series} h={150} unit={perSet.metric === 'reps' ? t('reps') : XS.unit} ariaLabel={exChartName} />
            : onRel
            ? <LineChart points={relChartPts} h={150} unit="% BW" ariaLabel={exChartName} />
            : onMax
            ? <LineChart points={maxChartPts} h={150} unit={t('reps')} ariaLabel={exChartName} />
            : onEff
            ? <LineChart points={effPts} h={150} unit={hd} color="var(--gold-ink)" invert={kind === 'rir'} yHint={{ hi: t('Harder') }} tickPrefix={hd + ' '} ariaLabel={exChartName} />
            : <LineChart points={chartPts} h={150} unit={exUnit} ariaLabel={exChartName} />}
        </div>
        {exLegend && <ChartLegend className="ex-legend" items={perSetChart.ns.map(n => ({ key: n, mark: 'dot', color: SET_COLORS[n - 1], label: t('Set {0}', n) }))} />}
        <div className="small ex-cap">
          <span className="dim">{onSets ? (perSet.metric === 'reps' ? t('Reps in each working set, one line per set number') : t('Estimated 1RM of each working set, one line per set number')) : onRel ? (relUsed === 'top' ? t('Heaviest set as a share of body weight, per workout') : t('Estimated 1RM as a share of body weight, per workout')) : onMax ? t('Most reps in a Max set per workout') : onEff ? t('Average effort per workout') : onE1 ? t('Estimated 1RM per workout') : curCardio ? t('Top speed per workout') : curTimed ? t('Longest hold per workout') : repsOnly ? t('Most reps in a set per workout') : t('Best set weight per workout')}</span>
          {onRel ? <> · {t('Best:')}{' '}<b>{fmtNum(Math.max(0, ...relPts.map(p => p.y * 100)))} % BW</b></>
            : onMax ? <> · {t('Best:')}{' '}<b>{maxBest} {t('reps')}</b></>
            : onEff || onSets ? '' : <> · {t('Best:')}{' '}<b>{fmtNum(onE1 ? e1Best.est : exBest)} {onE1 ? XS.unit : exUnit}</b></>}
        </div>
        {onRel && !rangeTooShort && (() => {
          const inRange = relPts.filter(p => p.t >= exFrom)
          const first = inRange[0], last = inRange[inRange.length - 1]
          return <div className="small dim ex-note">
            {t('Body weight over this period: {0} → {1}. Bodyweight and assisted exercises count your body weight as part of the load.', fmtNum(first.bw) + ' ' + XS.unit, fmtNum(last.bw) + ' ' + XS.unit)}
          </div>
        })()}
        {onSets && (perSet.drop || perSet.hidden > 0) && <div className="small dim ex-note">
          {perSet.drop && t('Where you most often drop off: set {0} ({1} of {2} workouts)', perSet.drop.n, perSet.drop.count, perSet.drop.of)}
          {perSet.drop && perSet.hidden > 0 ? ' · ' : ''}
          {perSet.hidden > 0 && t('Only the first {0} sets are drawn.', perSet.ns.length)}
        </div>}
        {onE1 && <div className="small dim ex-note">
          {t('Best estimate from {0} on {1}. An estimate, not a tested max.', isoRun(fmtNum(e1Best.w) + ' ' + XS.unit + ' × ' + e1Best.r), fmtDate(e1Best.d, true))}
        </div>}
        {!onEff && !onE1 && !onMax && !onSets && !onRel && showEff && <div className="small dim ex-note">
          {t('A fuller dot means less left in the tank. The same weight at a lower {0} is progress the line alone doesn’t show.', hd)}
        </div>}
        <div className="ex-days" data-ex-days>{exList.map((p, i) => {
          const top = topSetOf(p.sets)
          const rir = top && effortOn ? rirOf(top) : null
          return <div key={i} className="ex-day" {...tappable(() => exerciseHistorySheet(curEx))}>
            <span className="ex-day-d">{fmtDate(p.d, true)}</span>
            <span className="ex-day-s">{top ? setLabel(curEx, strip(top), p.target, speedUnit) : ''}</span>
            <span className="ex-day-e">{rir != null && <span className="ex-eff" style={{ '--m': 1 - Math.min(4, Math.max(0, rir)) / 4 }}>{hd} {fmtNum(toScale(kind, rir))}</span>}</span>
          </div>
        })}</div>
      </> : <div className="muted small">{t('Finish your first workout and your progress curves will show up here.')}</div>}
    </div> },
      { id: 'muscles', node: (workouts.length > 0 || Object.keys(loadOfWeeklyPlan(S)).length > 0) && <MusclesCard S={S} planFocus={planFocus} /> },
      // Beginner to Elite for the main lifts (lib/strength-level.js); hidden without a weigh-in.
      { id: 'strength', node: workouts.length > 0 && on('strength') && <StrengthLevelsCard S={S} /> },
      { id: 'time', node: !effortOn && timeCard && <ExerciseTimeCard S={S} /> },
      { id: 'links', node: !bodyOn && statsLinks },
    ]} />
    </section>

    {hasEffortSect && <section className="stats-sect" id="stats-effort" data-stats-sect="effort" aria-labelledby="stats-h-effort">
      <h2 className="stats-sect-h" id="stats-h-effort">{t('Effort')}</h2>
    <Arranged page="stats" S={S} items={[
      { id: 'effort', node: effortCard && <EffortCard S={S} /> },
      { id: 'time', node: timeCard && <ExerciseTimeCard S={S} /> },
    ]} />
    </section>}
    <CustomizeLink page="stats" />
  </>
}

export { FATIGUE_LEVELS, STRENGTH_LEVELS, weeksSinceTraining, ExerciseTimeCard } from './StatsCards.jsx'
