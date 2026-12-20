import { Fragment, useMemo, useState } from 'react'
import { useStore } from './store/useStore.js'
import { exView } from './lib/ex-unit.js'
import { isCardio, smOf, exOr, isAssisted, isCustomEx } from './lib/exercises.js'
import { isoRun } from './lib/bidi.js'
import { fmtDate, fmtNum, exerciseNameText, fmtVol, fmtWeight, uid, exCount } from './lib/format.js'
import { lastEntryFor, bestWeightFor, setLabel, modeOf } from './lib/history.js'
import { t, tn, instrFor, instrTranslated, descFor, exerciseNameFor, exerciseNameClass, getLang, useLang } from './lib/i18n.js'
import { nav } from './lib/nav.js'
import Media from './components/Media.jsx'
import { FormVideosSection } from './components/SetVideo.jsx'
import LineChart from './components/LineChart.jsx'
import Stepper from './components/Stepper.jsx'
import ExerciseAliasesEditor from './components/ExerciseAliases.jsx'
import Icon from './components/Icon.jsx'
import { useNfcSupported, nfcExerciseSheet } from './components/Nfc.jsx'
import { Button, Segmented } from './components/ui.jsx'
import { glyphOf, DEFAULT_GLYPH } from './lib/glyphs.js'
import { isGymSplit, placesOf, onlyPlace } from './lib/gym-split.js'
import { MUSCLE_NAME, muscleWeightsOf, canonicalMuscle } from './lib/muscles.js'
import { estimate1RM, best1RM, REP_CAP, formulaOf, FORMULA_NAMES } from './lib/onerm.js'
import { mergePreview } from './lib/exercise-merge.js'
import { StrengthLevelBlock } from './components/StrengthLevel.jsx'
import { exerciseHistory } from './lib/exercise-history.js'
import { relativeSeries } from './lib/relative-strength.js'
import { isBellEx, dbLoadFor, withDbLoad, currentDbLoad, canHaveStack } from './lib/dumbbells.js'
import { speedUnitOf } from './lib/speed.js'
import { savedEntryRecords, repRecordTable, liveRecordsOn } from './lib/set-records.js'
import { RecordBadge } from './components/SetRecord.jsx'
import { tappable } from './lib/use-sheet-keyboard.js'
import { isFav, toggleFav } from './lib/favourites.js'
import { S, update, ui, toast } from './sheetDialogs.jsx'
import { GymSplitRow, ExUnitRow, BarWeightEditor, DbLoadPicker, StackEditor } from './sheetEquipment.jsx'
import { customExSheet, deleteCustomEx, mergeExerciseFlow } from './sheetExercisePicker.jsx'
import { exConfigSheet } from './sheetExerciseConfig.jsx'

/* ============================ exercise detail ============================ */
// Estimated 1RM for one exercise (issue #18): what the log already implies, plus a calculator
// for a set you have not done — so the number is reachable before there is any history.
function OneRM({ ex }) {
  const st = exView(useStore(s => s.S), ex.id)
  const best = best1RM(st, ex.id)
  const [w, setW] = useState(best ? best.w : (st.exWeights[ex.id] || {}).w || 20)
  const [r, setR] = useState(best ? best.r : 5)
  const est = estimate1RM(w, r, formulaOf(st))
  return <>
    <h4 className="sec">{t('Estimated 1RM')}</h4>
    {best && <div className="small" style={{ marginBottom: 8 }}>
      {t('From your log:')} <b className="accent">{fmtNum(best.est)} {st.unit}</b>
      <span className="dim"> · {t('{0} × {1} on {2}', fmtWeight(best.w, st.unit), best.r, fmtDate(best.d, true))}</span>
    </div>}
    <div className="row cfgrow" style={{ marginBottom: 10 }}>
      <Stepper label={t('Weight ({0})', st.unit)} of={t('Estimated 1RM')} value={w} step={2.5} onChange={setW} />
      <Stepper label={t('Reps')} of={t('Estimated 1RM')} value={r} step={1} decimal={false} onChange={setR} />
    </div>
    <div className="row between" style={{ marginBottom: 4 }}>
      <span className="muted small">{t('Estimate')}</span>
      <b className="accent" style={{ fontSize: 'var(--fs-title3)' }}>{est === null ? '–' : fmtNum(est) + ' ' + st.unit}</b>
    </div>
    <div className="small dim">{est === null
      ? t('Enter a weight and 1–{0} reps. Beyond that it’s basically guesswork.', REP_CAP)
      : formulaOf(st) === 'weighted'
        ? t('A blend of seven formulas: calculated from one set, not a tested max.')
        : t('{0} formula: calculated from one set, not a tested max.', FORMULA_NAMES[formulaOf(st)])}</div>
  </>
}

// A muscle the catalogue credits with nothing (a bench press's biceps, #359) is not one it trains,
// so it is not shown as a tag either; "By muscle" already leaves the exercise out.
const trainedBy = ex => {
  const weights = muscleWeightsOf(ex)
  return name => {
    const slug = canonicalMuscle(name)
    return slug != null && (weights[slug] || 0) !== 0
  }
}
// The detail page's tags, in order: equipment, body part, then every involved muscle,
// primaries first. A word says once what it says: the body part "Chest" and the main muscle
// "Chest" of a bench press were two tags (QA 10-06), and a helper never repeats a main muscle.
// Each involved muscle's share of the exercise's total stimulus: the weights are
// normalised so the involved muscles add up to 100 %.
export function detailTags(ex) {
  const weights = muscleWeightsOf(ex)
  const total = Object.values(weights).reduce((sum, w) => sum + ((w || 0) > 0 ? (w || 0) : 0), 0)
  const pctOf = slug => total > 0 ? Math.round(((weights[slug] || 0) / total * 100)) + '%' : '0%'
  const seen = new Set()
  const out = []
  // `key` lets a label that carries extra text (a percentage) still dedupe on the
  // underlying word, so "Chest 100 %" and "Chest 40 %" never both appear.
  const add = (label, extra, key) => {
    const k = String(key != null ? key : label || '').trim().toLocaleLowerCase()
    if (!k || seen.has(k)) return false
    seen.add(k)
    out.push({ key: out.length, label, ...extra })
    return true
  }
  // 1) equipment, 2) body part (with the muscle's percentage folded in when the two are the
  //    same word, like "Chest"/"Chest"), 3) every involved muscle, primaries first.
  add(t(ex.eq), { icon: 'kettlebell' })
  const bpSlug = canonicalMuscle(ex.bp)
  const sameWord = bpSlug != null && t(ex.bp).trim().toLocaleLowerCase() === t(MUSCLE_NAME[bpSlug] || bpSlug).trim().toLocaleLowerCase()
  const bpPct = sameWord && bpSlug && (weights[bpSlug] || 0) !== 0 ? ' ' + pctOf(bpSlug) : ''
  add(t(ex.bp) + bpPct, { acc: true }, t(ex.bp))

  // One muscle list for the tag limit: primaries then supporting muscles, at most three tags
  // in total ("Other" counts as one). Three or fewer muscles all get their own tag; more fold
  // the rest into "Other". Marginal rounding keeps the visible percentages within ±1 of 100.
  const all = []
  const pushed = new Set()
  const push = (raw, primary) => {
    const slug = canonicalMuscle(raw)
    if (!slug) return
    const label = t(MUSCLE_NAME[slug] || slug)
    const key = label.toLocaleLowerCase()
    if (pushed.has(key)) return
    if (!((weights[slug] || 0) > 0)) return
    pushed.add(key)
    all.push({ slug, label, primary })
  }
  if (ex.bp === 'cardio' && (weights['cardiovascular system'] || 0) > 0) push('cardiovascular system', true)
  for (const s of (ex.primaries?.length ? ex.primaries : (ex.tg ? [ex.tg] : []))) push(s, true)
  for (const s of (ex.secondaries?.length ? ex.secondaries : smOf(ex))) push(s, false)
  const shown = all.length > 3 ? all.slice(0, 2) : all.slice(0, 3)
  const rest = all.slice(shown.length)
  for (const m of shown) add(m.label + ' ' + pctOf(m.slug), m.primary ? { icon: 'figureStrength' } : undefined, m.label)
  if (rest.length) {
    let restWeight = 0
    for (const m of rest) restWeight += (weights[m.slug] || 0)
    const restPct = total > 0 && restWeight > 0 ? Math.round(restWeight / total * 100) : 0
    if (restPct > 0) {
      add(t('Other') + ' ' + restPct + '%', {
        other: rest.map(m => ({ slug: m.slug, label: m.label, pct: pctOf(m.slug) })),
      })
    }
  }
  return out
}

// The star beside an exercise's name: the detail sheet and the sheet a picked exercise opens in
// (adding one mid-workout, #1006), so a favourite can be made right where you meet the exercise.
function FavButton({ id }) {
  const fav = useStore(s => isFav(s.S, id))
  const flipFav = () => {
    let on = false
    update(s => { on = toggleFav(s, id) })
    toast(on ? t('Added to favourites') : t('Removed from favourites'))
  }
  return <button type="button" className={'iconbtn fav-btn' + (fav ? ' on' : '')} aria-pressed={fav}
    aria-label={fav ? t('Remove from favourites') : t('Add to favourites')} onClick={flipFav}>
    <Icon name={fav ? 'starFill' : 'star'} />
  </button>
}

function ExerciseDetail({ ex, close }) {
  useLang() // the description and steps arrive in their own chunk the first time a sheet asks
  // The best and last time in the exercise's own weight unit (#657).
  const st = exView(useStore(s => s.S), ex.id)
  const last = lastEntryFor(st, ex.id)
  const best = bestWeightFor(st, ex.id, currentDbLoad(st, ex.id))
  const nfcOK = useNfcSupported()
  // Merge into… is offered for your own exercise, or a catalogue one with something logged or
  // planned to move.
  const canMerge = !ex.missing && (isCustomEx(ex) || (() => { const p = mergePreview(st, ex.id, null); return p.workouts + p.routines > 0 })())
  const [showOther, setShowOther] = useState(false)
  return <>
    <div className="row between" style={{ gap: 8, alignItems: 'flex-start' }}>
      <h3 className={'exdetail-name ' + exerciseNameClass(ex)}>{exerciseNameFor(ex)}</h3>
      <FavButton id={ex.id} />
    </div>
    <Media ex={ex} />
    <div className="row" style={{ gap: 6, flexWrap: 'wrap', margin: '10px 0' }}>
      {detailTags(ex).map(tg => {
        if (tg.other) {
          if (!showOther) {
            return <button key={tg.key} type="button" className="tag" onClick={() => setShowOther(true)}>{tg.label}</button>
          }
          return [
            ...tg.other.map((m, i) => <span key={tg.key + '-o-' + i} className="tag dim">{m.label} {m.pct}</span>),
            <button key={tg.key + '-close'} type="button" className="tag" onClick={() => setShowOther(false)} aria-label={t('Close')}>×</button>,
          ]
        }
        return <span key={tg.key} className={'tag' + (tg.acc ? ' acc' : '')}>{tg.icon && <Icon name={tg.icon} />}{tg.label}</span>
      })}
    </div>
    <ExerciseAliasesEditor key={ex.id} ex={ex} />
    {descFor(ex) && <div className="exnote">{descFor(ex)}</div>}
    {/* One line of text that wraps as a sentence: as a flex row, the last session became a
        separate column beside "Best: 105 kg" once it wrapped (design review 1.4.5). */}
    {best > 0 && <div className="small ex-best"><Icon name="trophy" style={{ fontSize: 14, color: 'var(--gold-ink)' }} />{t('Best:')} <b className="accent" style={{ whiteSpace: 'nowrap' }}>{fmtWeight(best, st.unit)}</b>{last ? <span className="muted">{` · ${t('last')} ${fmtDate(last.d)}: ${last.sets.map(s => setLabel(ex.id, s, last.target, speedUnitOf(st))).join(', ')}`}</span> : ''}</div>}
    <Button variant="primary" icon="plus" style={{ margin: '10px 0 4px' }} onClick={() => addToRoutineSheet(ex)}>{t('Add to my plan')}</Button>
    {last && <Button icon="history" style={{ marginTop: 4 }} onClick={() => exerciseHistorySheet(ex.id)}>{t('History')}</Button>}
    <FormVideosSection exId={ex.id} />
    {/* A sticker on the machine that jumps to this exercise in a workout (components/Nfc.jsx). */}
    {nfcOK && !ex.missing && <Button icon="nfc" style={{ marginTop: 4 }} onClick={() => nfcExerciseSheet(ex)}>{t('Write NFC sticker for this exercise')}</Button>}
    {/* Edit is an ordinary button with the others; Delete waits at the very end, apart (P6). */}
    {isCustomEx(ex) && <Button icon="pencil" style={{ marginTop: 8 }} onClick={() => { close(); customExSheet(ex) }}>{t('Edit')}</Button>}
    {modeOf({ id: ex.id }) === 'reps' && <>
      <div data-tour="ex-unit"><h4 className="sec">{t('Weight unit')}</h4>
      <ExUnitRow ex={ex} /></div>
      <GymSplitRow ex={ex} />
      <h4 className="sec">{t('Plate loading')}</h4>
      <BarWeightEditor ex={ex} extra={t('You still log the total weight. This only feeds the plate line under each set.')} />
      {canHaveStack(ex) && <><h4 className="sec">{t('Weight stack')}</h4><StackEditor ex={ex} /></>}
    </>}
    {/* The exercise's own default meaning of its weight (S.dbLoad), stamped like the loading
        above. A routine can still pick its own on the exercise's settings. */}
    {isBellEx(ex) && <>
      <h4 className="sec">{t('Weight means')}</h4>
      <DbLoadPicker ex={ex} value={dbLoadFor(st, ex.id)}
        onChange={v => update(s => { s.dbLoad = withDbLoad(s.dbLoad, ex.id, v) })} />
    </>}
    {/* Beginner to Elite for the main lifts, from the best estimated 1RM against body weight
        (lib/strength-level.js). Hidden without a weigh-in. */}
    <StrengthLevelBlock exId={ex.id} />
    {/* No one-rep max on an assistance machine: the load is the help you were given, so the
        calculator would answer "your 1RM is 23 kg" about a number that gets smaller as you get
        stronger (issue #232). Cardio has none for the same kind of reason. */}
    {!isCardio(ex) && !isAssisted(ex) && <OneRM ex={ex} />}
    {instrFor(ex).length > 0 &&<><h4 className="sec">{t('How to')}{getLang() !== 'en' && !instrTranslated(ex) && <span className="dim" style={{ textTransform: 'none', letterSpacing: 0 }}> · {t('instructions in English')}</span>}</h4><ol className="steps-list">{instrFor(ex).map((s, i) => <li key={i}>{s}</li>)}</ol></>}
    {/* The end of the sheet: what makes this exercise go away. Merge into… (#656,
        lib/exercise-merge.js) moves its history and plans onto another and then deletes or hides
        it, so it sits here with Delete, above it, rather than between History and the settings
        (1.4.5 features pass). Delete stays the last row, red and on its own (P6). Both ask. */}
    {canMerge && <div className="sect-b ex-del">
      <button type="button" className="lrow tap" onClick={() => mergeExerciseFlow(ex, close)}>
        <Icon name="merge" className="ex-del-i ex-merge-i" /><span className="lrow-m"><span className="lrow-t">{t('Merge into…')}</span></span>
      </button>
    </div>}
    {isCustomEx(ex) && <div className="sect-b ex-del">
      <button type="button" className="lrow tap danger" onClick={() => deleteCustomEx(ex, close)}>
        <Icon name="trash" className="ex-del-i" /><span className="lrow-m"><span className="lrow-t">{t('Delete exercise')}</span></span>
      </button>
    </div>}
  </>
}
export const exerciseDetailSheet = ex => ui().openSheet(close => <ExerciseDetail ex={ex} close={close} />)

/* ============================ exercise history ============================ */
// What you did on this exercise before, reachable mid-workout (issue #43): the curve first,
// then the last sessions set by set, so the question "what did I do last month" is answered
// without leaving the workout for Stats. Derived once per log change — the sheet re-renders on
// every store tick while a session runs, and LineChart drops its hover whenever `points`
// changes identity, so a series rebuilt per render would lose the tooltip under your finger.
function ExerciseHistory({ exId }) {
  // The exercise's sets, chart, best and 1RM in its own weight unit (#657); the volume line of a
  // session is this exercise's own, so it follows the same unit.
  const full = exView(useStore(s => s.S), exId)
  // An exercise kept per gym (#988) can show one gym or brand at a time, or all of them.
  const places = useMemo(() => (isGymSplit(full, exId) ? placesOf(full, exId) : []), [full.workouts, full.exGym, exId])
  const [place, setPlace] = useState('')
  const placeOn = places.some(p => p.key === place) ? place : ''
  const st = useMemo(() => onlyPlace(full, exId, placeOn), [full, exId, placeOn])
  const ex = exOr(exId)
  const h = useMemo(() => exerciseHistory(st, exId), [st.workouts, exId, st.volumeWarmups])
  const [curve, setCurve] = useState('top')
  // Against body weight, as in Stats: the estimated 1RM (body weight included for bodyweight and
  // assisted work) as a % of the body weight then. Only for rep work, and only once two sessions
  // have a body weight to compare with.
  const formula = formulaOf(st)
  // The 1RM estimate refuses sets above ~12 reps (lib/onerm.js REP_CAP), so a calf raise or a leg
  // press done for 15-20 has none; its curve then follows the heaviest set instead (as Stats does),
  // when that one varies. An assistance machine has no 1RM either, and is always the heaviest set.
  const { pts: rel, top: relTop } = useMemo(() => {
    if (h.metric !== 'weight' && h.metric !== 'reps') return { pts: [], top: false }
    const toPct = p => ({ t: p.t, d: p.d, y: p.y * 100, assisted: p.assisted })
    const est = relativeSeries(st, exId, { basis: 'e1rm', formula })
    if (est.length >= 2) return { pts: est.map(toPct), top: est.some(p => p.assisted) }
    const top = relativeSeries(st, exId, { basis: 'top', formula })
    const varies = top.length >= 2 && top.some(p => Math.abs(p.y - top[0].y) > 1e-9)
    return varies ? { pts: top.map(toPct), top: true } : { pts: [], top: false }
  }, [st.workouts, st.bodyweight, st.dbLoad, exId, h.metric, formula])
  const canRel = rel.length >= 2
  const onRel = curve === 'bodyweight' && canRel
  const onE1 = !onRel && curve === 'e1rm' && h.e1rmPoints.length > 0
  const unit = h.metric === 'weight' ? st.unit : h.metric === 'reps' ? t('reps') : h.metric === 'sec' ? 's' : h.metric === 'm' ? 'm' : t('min')
  const e1Best = useMemo(() => Math.max(0, ...h.e1rmPoints.map(p => p.y)), [h])
  const relBest = useMemo(() => Math.max(0, ...rel.map(p => p.y)), [rel])
  const curveOpts = []
  if (h.e1rmPoints.length > 0 && h.metric === 'weight') curveOpts.push({ value: 'top', label: t('Top set') }, { value: 'e1rm', label: t('Est. 1RM') })
  if (canRel) {
    if (!curveOpts.length) curveOpts.push({ value: 'top', label: h.metric === 'reps' ? t('Max reps') : t('Top set') })
    curveOpts.push({ value: 'bodyweight', label: t('Bodyweight') })
  }
  if (!h.total) return <>
    <h3 className={exerciseNameClass(ex)}>{exerciseNameFor(ex)}</h3>
    <div className="empty"><div className="ico"><Icon name="history" /></div>{t('No sessions logged yet')}</div>
  </>
  // Records per rep count (gm-live 1.4.5, lib/set-records.js): the heaviest for 1 to 12 reps with
  // its date, and greyed beside it what the best estimated 1RM says is possible for that many.
  const repTable = h.metric === 'weight' ? repRecordTable(st, exId, { as: currentDbLoad(st, exId), formula }) : []
  // The trophies each set of a session earned, against the sessions before it.
  const recsOf = s => {
    if (!liveRecordsOn(st)) return []
    const wk = st.workouts.find(x => x.id != null && x.id === s.id)
    return wk && s.mode === 'reps' ? savedEntryRecords(st, wk, { id: exId, sets: s.sets }, { as: currentDbLoad(st, exId), formula }) : []
  }
  const tail = s => [
    s.volume > 0 && t('Volume') + ' ' + fmtVol(s.volume, st.unit),
    s.e1rm != null && t('Est. 1RM') + ' ' + fmtNum(s.e1rm) + ' ' + st.unit,
  ].filter(Boolean).join(' · ')
  return <>
    <h3 className={exerciseNameClass(ex)} style={{ marginBottom: 2 }}>{exerciseNameFor(ex)}</h3>
    <div className="muted small" style={{ marginBottom: 10 }}>{t('Exercise history')} · {tn('{0} session', '{0} sessions', h.total)}</div>
    {/* Only reps work with a load produces an estimate, so the toggle is absent for the rest. */}
    {places.length > 1 && <div className="chips" style={{ marginBottom: 8 }}>
      <button type="button" className={'chip nocap' + (!placeOn ? ' on' : '')} aria-pressed={!placeOn} onClick={() => setPlace('')}>{t('All gyms')}</button>
      {places.map(p => <button key={p.key} type="button" className={'chip nocap' + (placeOn === p.key ? ' on' : '')} aria-pressed={placeOn === p.key} onClick={() => setPlace(p.key)}>
        <Icon name="mapPin" />{p.label || t('My gym')}</button>)}
    </div>}
    {curveOpts.length > 1 && <Segmented className="seg-range" value={onRel ? 'bodyweight' : onE1 ? 'e1rm' : 'top'} onChange={setCurve} options={curveOpts} />}
    <div className="chart" style={{ marginTop: 8 }}>
      <LineChart points={onRel ? rel : onE1 ? h.e1rmPoints : h.points} h={140} unit={onRel ? '% BW' : onE1 ? st.unit : unit} color="var(--blue)" ariaLabel={exerciseNameFor(ex)} />
    </div>
    <div className="small row" style={{ margin: '6px 0 4px', gap: 5 }}>
      <Icon name="trophy" style={{ fontSize: 14, color: 'var(--gold-ink)' }} />
      {t('Best:')} <b className="accent">{onRel ? fmtNum(relBest) + ' % BW' : fmtNum(onE1 ? e1Best : h.best) + ' ' + (onE1 ? st.unit : unit)}</b>
    </div>
    {onRel && <div className="small dim">{relTop ? t('Heaviest set as a share of body weight, per workout') : t('Estimated 1RM as a share of body weight, per workout')}</div>}
    {repTable.length > 0 && <RepRecords rows={repTable} unit={st.unit} assisted={isAssisted(exId)} />}
    <FormVideosSection exId={exId} />
    <h4 className="sec">{h.sessions.length < h.total ? t('Last {0} sessions', h.sessions.length) : t('Sessions')}</h4>
    <div className="list">
      {h.sessions.map(s => {
        const recs = recsOf(s)
        // The session badge summarizes the same records as its set trophies. Keep the
        // metric-based marker for modes without set records and when they are turned off.
        const pr = liveRecordsOn(st) && s.mode === 'reps' ? recs.some(kinds => kinds.length > 0) : s.pr
        return <div key={s.id} className="item" style={{ alignItems: 'flex-start' }}>
          <div className="grow">
            <div className="tt">{fmtDate(s.d, true)} {pr && <span className="pr"><Icon name="trophy" />PR</span>}</div>
            <div className="ss">{s.sets.map((x, j) => <Fragment key={j}>{j > 0 && '  ·  '}{setLabel(exId, x, s.target, speedUnitOf(st))}{recs[j]?.length > 0 && <RecordBadge kinds={recs[j]} assisted={isAssisted(exId)} />}</Fragment>)}</div>
            {tail(s) && <div className="small dim" style={{ marginTop: 3 }}>{tail(s)}</div>}
          </div>
          {s.value != null && s.value > 0 && <b className="accent nocap" style={{ whiteSpace: 'nowrap' }}>{fmtNum(s.value)} {unit}</b>}
        </div>
      })}
    </div>
  </>
}
// The rep-record table of the history sheet. Rows with nothing logged and nothing estimated stay
// out; "possible" is shown only where it is more than what you have done.
function RepRecords({ rows, unit, assisted }) {
  const shown = rows.filter(r => r.best || r.possible)
  if (!shown.length) return null
  return <>
    <h4 className="sec">{t('Rep records')}</h4>
    <table className="reptable">
      <thead><tr><th scope="col">{t('Reps')}</th><th scope="col">{t('Best')}</th><th scope="col">{!assisted && t('Possible')}</th></tr></thead>
      <tbody>{shown.map(r => <tr key={r.r}>
        <th scope="row">{r.r}</th>
        <td>{r.best ? <><b>{fmtNum(r.best.w)} {unit}</b> <span className="dim">{fmtDate(r.best.d, true)}</span></> : <span className="dim">–</span>}</td>
        <td className="dim">{!assisted && r.possible && (!r.best || r.possible > r.best.w) ? isoRun(`${r.r} × ${fmtNum(r.possible)} ${unit}`) : ''}</td>
      </tr>)}</tbody>
    </table>
    {!assisted && shown.some(r => r.possible) && <div className="small dim" style={{ marginTop: 4 }}>{t('Possible: what your best estimated 1RM says you could do for that many reps.')}</div>}
  </>
}
export const exerciseHistorySheet = exId => ui().openSheet(close => <ExerciseHistory exId={exId} close={close} />)

/* ============================ add to routine ============================ */
// One routine or several (#1466, thanks @devcoons, whose #1134 had the idea of copying an
// exercise between routines): tap the routines to tick them, then one settings sheet, and the
// same sets, reps and weight go into each. New routine still starts one straight away.
function AddToRoutine({ ex, close }) {
  const st = useStore(s => s.S)
  const [picked, setPicked] = useState([])
  const toggle = id => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]))
  const addNew = () => {
    close()
    exConfigSheet(ex, null, cfg => {
      const r = { id: uid(), name: t('New routine'), emoji: DEFAULT_GLYPH, ex: [{ id: ex.id, ...cfg }] }
      update(s => { s.routines.push(r) })
      toast(t('“{0}” added to {1}', exerciseNameText(ex), r.name))
      nav('/plan/r/' + r.id)
    }, null, null)
  }
  const next = () => {
    // In the order of the plan, not the order they were ticked.
    const ids = st.routines.map(r => r.id).filter(id => picked.includes(id))
    if (!ids.length) return
    close()
    exConfigSheet(ex, null, cfg => {
      update(s => { for (const r of s.routines) if (ids.includes(r.id)) r.ex.push({ id: ex.id, ...structuredClone(cfg) }) })   // a copy each: an edit to one slot later must not reach the others
      const names = S().routines.filter(r => ids.includes(r.id)).map(r => r.name)
      if (names.length) toast(t('“{0}” added to {1}', exerciseNameText(ex), names.join(', ')))
    }, null, ids.length === 1 ? st.routines.find(x => x.id === ids[0]) : null)
  }
  return <>
    <h3 className={exerciseNameClass(ex)}>{t('Add “{0}”', exerciseNameFor(ex))}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>{t('Pick one routine or more. Sets, reps and weight come next.')}</div>
    <div className="list">
      {st.routines.map(r => {
        const on = picked.includes(r.id)
        return <div key={r.id} className="item" {...tappable(() => toggle(r.id))} role="checkbox" aria-checked={on}>
          <span className="lrow-i"><Icon name={glyphOf(r.emoji)} /></span>
          <div className="grow"><div className="tt">{r.name}</div><div className="ss">{exCount(r.ex.length)}</div></div>
          {r.ex.some(e => e.id === ex.id) && <span className="tag">{t('already in')}</span>}
          <Icon name={on ? 'checkCircle' : 'plus'} className="chev" style={on ? { color: 'var(--acc)' } : undefined} />
        </div>
      })}
      <div className="item" {...tappable(addNew)}><span className="lrow-i" style={{ background: 'var(--surface-3)' }}><Icon name="plusCircle" /></span>
        <div className="grow"><div className="tt">{t('New routine')}</div><div className="ss">{t('Create one and start with this exercise')}</div></div><Icon name="plus" className="chev" /></div>
    </div>
    {st.routines.length > 0 && <Button variant="primary" style={{ marginTop: 12 }} disabled={!picked.length} onClick={next}>{t('Next')}</Button>}
  </>
}
export const addToRoutineSheet = ex => ui().openSheet(close => <AddToRoutine ex={ex} close={close} />)

export { FavButton }
