import { useRef, useState } from 'react'
import { useStore } from './store/useStore.js'
import { exUnitOf, viewTarget } from './lib/ex-unit.js'
import { EXIDX, allExercises, isAssisted } from './lib/exercises.js'
import { exAvailable } from './lib/equipment.js'
import { fmtNum, exerciseNameText } from './lib/format.js'
import { isBw, exLine } from './lib/history.js'
import { t } from './lib/i18n.js'
import Stepper from './components/Stepper.jsx'
import { cleanBackups, cleanBackupConfigs, MAX_BACKUPS } from './lib/routine-backups.js'
import { replaceSlotExercise } from './lib/routines.js'
import Icon from './components/Icon.jsx'
import { Button, Switch, SelectRow, Row } from './components/ui.jsx'
import { backupSuggestions } from './lib/backup-suggestions.js'
import { MUSCLE_NAME } from './lib/muscles.js'
import { nextStep } from './lib/weight-step.js'
import { policyFor, defaultIncrement, POLICIES_FOR, POLICY_NAME, POLICY_DESC, MAX_TRIPLE_SETS, DENSITY_FLOOR, dupReps } from './lib/progression.js'
import { normalizeRepRange } from './lib/rep-range.js'
import { backoffWeights } from './lib/backoff.js'
import { speedUnitOf } from './lib/speed.js'
import { exercisePicker } from './sheetExercisePicker.jsx'
import { exConfigSheet } from './sheetExerciseConfig.jsx'

/* ============================ exercise config ============================ */
// Progression settings for one exercise (issue #17). Shown inside the config sheet because
// "how does this lift go up" belongs next to sets and reps, not in a separate screen. Left
// on "follow the routine" it inherits, so most people never touch it.
const progressionStepOf = (c, mode, ex, unit) =>
  c.inc >= 0 ? c.inc : (mode === 'time' ? 5 : defaultIncrement(ex.id, unit))
// Back-off sets step down by the same Step, so a plan using them needs one even with no rule.
// Bodyweight reps with nothing added (#583) have no load to step: they climb in reps, then sets
// (lib/progression.js climbsReps), so no step is asked for there.
const progressionStepIsValid = (step, policy, backoff = false, weightless = false) =>
  weightless || (policy === 'off' && !backoff) || (Number.isFinite(step) && step > 0)
const weightlessOf = (c, mode, bw) => mode === 'reps' && bw && !(Number(c.weight) > 0)
// Back-off sets (lib/backoff.js) are offered where there is a load to step down: rep work on a
// loaded exercise, not a pyramid (it owns each set), not a rest-pause (one work set), not an
// assistance machine (less load is harder there).
const backoffOffered = (c, mode, ex, bw) => mode === 'reps' && !bw && !isAssisted({ ...c, id: ex.id })
  && !(Array.isArray(c.pyramid) && c.pyramid.length) && c.intensifier?.type !== 'restpause'

// Double and triple progression both climb a rep range (`repsMin`..`reps`), so the sheet keeps it
// normalised for either.
const climbsRange = policy => policy === 'double' || policy === 'steady' || policy === 'triple'
// Triple progression's set ceiling while it is being edited: never below the starting sets.
const setsMaxOf = c => Math.max(Math.max(1, Math.round(c.sets) || 1), Math.min(MAX_TRIPLE_SETS, Math.round(c.setsMax) || 0))

function ProgressionFields({ ex, mode, c, setC, routine, unit, perSide, bw, fallback, freestyle }) {
  // Triple progression adds sets and then load. Bodyweight work with nothing added already climbs
  // reps and then sets on its own (the rep ceiling below), and has no load to finish the cycle
  // with, so it is not offered there.
  // Undulating days and shorter rests move a load too, so the same holds for them.
  const LOADED_ONLY = ['triple', 'undulating', 'density']
  const options = (POLICIES_FOR[mode] || ['off']).filter(p => !LOADED_ONLY.includes(p) || !bw || c.weight > 0 || c.prog === p)
  if (options.length < 2) return null
  const inherited = policyFor({ id: ex.id }, routine, mode, fallback)
  // Freestyle has no routine to follow (#910). An exercise added there opens at what you did last
  // time (#50, lib/session-start.js buildSessionEntry) whatever rule it says, so the add and swap
  // sheets (`freestyle: 'add'`) offer no rule. A freestyle exercise's own settings mid-workout
  // (`'edit'`) rebuild its rows: with no rule at the numbers saved, with one picked by that rule
  // (Workout.jsx openProgressionSettings). It said "Follow the routine (Linear progression)".
  const active = freestyle === 'add' || (freestyle && !c.prog) ? 'off' : policyFor({ ...c, id: ex.id }, routine, mode, fallback)
  const inc = progressionStepOf(c, mode, ex, unit)
  const canBackoff = backoffOffered(c, mode, ex, bw)
  const backoff = canBackoff && c.backoff === true
  const weightless = weightlessOf(c, mode, bw)
  const invalid = !progressionStepIsValid(inc, active, backoff, weightless)
  // "26 → 24 → 22 kg": what the sets will open at, from the weight and step typed above.
  const preview = backoff && c.weight > 0 && inc > 0
    ? backoffWeights(c.weight, Math.max(1, Math.round(c.sets) || 1), inc).map(fmtNum).join(' → ') + ' ' + unit
    : ''
  const stride = mode === 'reps' && perSide ? 2 : 1
  const range = climbsRange(active) ? normalizeRepRange(c.reps, c.repsMin, stride) : null
  const epleyEligible = mode === 'reps' && !isBw({ ...c, id: ex.id }) && (active === 'linear' || climbsRange(active))
  // What is typed is shown as typed, 0 for an emptied field included: shown as the default 90
  // instead, the field could not be emptied to type a new percentage.
  const deloadPercent = Math.round((c.deloadFactor != null && Number.isFinite(Number(c.deloadFactor)) ? Number(c.deloadFactor) : 0.9) * 100)
  const setRule = v => setC(x => {
    const next = { ...x, prog: v || undefined }
    // Greyskull's final set is taken to failure by design, so choosing it here switches "Last set
    // to failure" on too, unless it was already decided. Only the sheet's draft: nothing is
    // written until Save, and a plan saved before stays what it was.
    if (v === 'greyskull' && next.lastToFailure == null) next.lastToFailure = true
    const picked = policyFor({ ...next, id: ex.id }, routine, mode, fallback)
    // Triple progression opens with room for two more sets, the usual 3 to 5.
    if (picked === 'triple' && !(next.setsMax > 0)) next.setsMax = Math.min(MAX_TRIPLE_SETS, Math.max(1, Math.round(next.sets) || 1) + 2)
    return climbsRange(picked)
      ? { ...next, ...normalizeRepRange(next.reps, next.repsMin, stride) }
      : next
  })
  return <>
    <h4 className="sec">{t('Progression')}</h4>
    {freestyle === 'add'
      ? <div className="small dim" style={{ marginBottom: 18 }}>{t('Freestyle repeats what you did last time, with no progression rule. Rules apply to exercises in a routine.')}</div>
      : <>
        <div className="sect-b" style={{ marginBottom: 8 }}>
          <SelectRow title={t('Rule')} sheetTitle={t('Progression')} value={c.prog || ''} onChange={setRule}
            options={[{ value: '', label: freestyle ? t('No rule (freestyle)') : t('Follow the routine ({0})', t(POLICY_NAME[inherited])) },
              ...options.map(p => ({ value: p, label: t(POLICY_NAME[p]) }))]} />
        </div>
        <div className="small dim" style={{ marginBottom: active === 'off' ? 18 : 10 }}>
          {freestyle && !c.prog ? t('Freestyle keeps the numbers you set. A rule picked here applies to this workout only.') : t(POLICY_DESC[active])}
        </div>
      </>}
    {/* Double progression on a weighted exercise fills this row with four steppers; `cfgrow-4`
        lets it wrap into two pairs on phones, where four abreast left the inputs a few px wide. */}
    {weightless && active !== 'off' && <div className="small dim" style={{ marginBottom: 12 }}>{t('Nothing to add in weight here: it goes up in reps, then sets.')}</div>}
    {(active !== 'off' || backoff) && (!weightless || climbsRange(active) || active === 'triple') && <div className={'row cfgrow' + ((active === 'double' && epleyEligible) || active === 'triple' ? ' cfgrow-4' : '')} style={{ marginBottom: 18 }}>
      {!weightless && <Stepper label={mode === 'time' ? t('Step (seconds)') : t('Step ({0})', unit)} value={inc}
        step={mode === 'time' ? 5 : 1.25} decimal={mode !== 'time'} invalid={invalid} className={invalid ? 'invalid' : ''}
        onStep={mode === 'time' ? undefined : (v, _s, dir) => nextStep(v, dir, unit)}
        onChange={v => setC(x => ({ ...x, inc: v }))} />}
      {climbsRange(active) && <>
        {/* The draft stays as typed: normalising on every keystroke turned "12" into 92 (the
            "1" was pulled above the lower bound first). Save and the engine normalise anyway. */}
        <Stepper label={t('Reps from')} value={c.repsMin ?? range.repsMin} step={stride} decimal={false}
          onChange={v => setC(x => ({ ...x, repsMin: v }))} />
        <Stepper label={t('Reps up to')} value={c.reps ?? range.reps} step={stride} decimal={false}
          onChange={v => setC(x => ({ ...x, reps: v }))} />
      </>}
      {/* Where triple progression stops adding sets; the Sets above are where it starts. */}
      {active === 'triple' && <Stepper label={t('Sets up to')} value={c.setsMax ?? setsMaxOf(c)} step={1} decimal={false}
        onChange={v => setC(x => ({ ...x, setsMax: v }))} />}
      {epleyEligible && <Stepper label={t('Deload 1RM (%)')} value={deloadPercent} step={5} min={50} max={95} decimal={false}
        onChange={v => setC(x => ({ ...x, deloadFactor: Number(v) / 100 }))} />}
      {/* Shorter rests stop at this floor; the start is the exercise's own rest (or the default). */}
      {active === 'density' && <Stepper label={t('Rest down to (s)')} value={c.restMin ?? DENSITY_FLOOR} step={15} min={15} max={600} decimal={false}
        onChange={v => setC(x => ({ ...x, restMin: v }))} />}
    </div>}
    {/* What the three undulating days ask for, from the reps above. */}
    {active === 'undulating' && mode === 'reps' && <div className="small dim" style={{ marginTop: -8, marginBottom: 18 }}>
      {t('Medium {0} reps · heavy {1} · light {2}', dupReps({ ...c, id: ex.id }, 'medium'), dupReps({ ...c, id: ex.id }, 'heavy'), dupReps({ ...c, id: ex.id }, 'light'))}
    </div>}
    {invalid && <div className="small" role="alert" style={{ color: 'var(--red)', marginTop: -10, marginBottom: 18 }}>
      {t('Enter a positive step to use this progression rule.')}
    </div>}
    {/* Off by default and only written when on, so every plan saved before it stays the shape
        it was. The step is the one above: the gear's own increment, set once per exercise. */}
    {canBackoff && <>
      <div className="sect-b" style={{ marginBottom: 8 }}>
        <Row icon="steps" iconTint="var(--acc)" title={t('Back-off sets')}
          subtitle={t('Each set one step lighter than the one before. The weight above is the first set.')}>
          <Switch checked={backoff} onChange={v => setC(x => ({ ...x, backoff: v || undefined }))} />
        </Row>
      </div>
      <div className="small dim" style={{ marginBottom: 18 }}>
        {backoff
          ? (preview ? t('Sets open at {0}. The first set goes up when every set reaches its reps, and the rest follow it.', preview) : t('The first set goes up when every set reaches its reps, and the rest follow it.'))
          : t('All sets at the same weight.')}
      </div>
    </>}
  </>
}

// The drop-set and rest-pause fields take what is typed and are held to their minimums once left
// (Stepper `min`). A sheet saved from a field still being typed in is held to them here: an
// emptied weight drop would otherwise plan drops at the same weight.
const intensifierToSave = x => (x.type === 'dropset'
  ? (({ on, ...rest }) => ({ ...rest, count: Math.max(1, Math.round(x.count) || 0), pct: Math.max(5, Number(x.pct) || 0), ...(on === 'last' ? { on: 'last' } : {}) }))(x)
  : x.type === 'restpause'
    ? { ...x, totalReps: Math.max(1, Math.round(x.totalReps) || 0), restSec: Math.max(5, Number(x.restSec) || 0) }
    : x.type === 'cluster'
      ? { ...x, size: Math.max(1, Math.round(x.size) || 0), restSec: Math.max(5, Number(x.restSec) || 0) }
      : x)

// The slot's planned substitutes: listed, each removable, and added from the library (the same
// picker a swap uses, opened on the same muscle). A tap on one sets its own plan (#978): sets,
// reps, weight, rest and progression, as for any exercise; until then it takes the slot's.
function BackupsSheet({ ex, slot, routine, subs: initial, configs: initialConfigs, onChange, close }) {
  const live = useStore(s => s.S)
  const [subs, setSubs] = useState(() => cleanBackups(initial, ex.id, id => !!EXIDX[id]))
  const [configs, setConfigs] = useState(() => cleanBackupConfigs(initialConfigs, subs))
  // The newest list, for a plan saved from the sheet stacked over this one.
  const latest = useRef({ subs, configs })
  const set = (nextSubs, nextConfigs = latest.current.configs) => {
    const kept = cleanBackupConfigs(nextConfigs, nextSubs)
    latest.current = { subs: nextSubs, configs: kept }
    setSubs(nextSubs); setConfigs(kept); onChange(nextSubs, kept)
  }
  const add = () => {
    const picker = exercisePicker((pick) => {
      picker.close()
      set(cleanBackups([...latest.current.subs, pick.id], ex.id, id => !!EXIDX[id]))
    }, { title: t('Add a backup'), like: ex.id })
  }
  const suggestions = subs.length < MAX_BACKUPS
    ? backupSuggestions(allExercises(live), ex, { taken: subs, available: e => exAvailable(live, e), n: Math.min(3, MAX_BACKUPS - subs.length) })
    : []
  const configure = b => {
    const own = latest.current.configs[b.id]
    // Opened on what it would do today: its own plan, else the slot's carried over as a swap would.
    const start = own ? { ...own } : replaceSlotExercise({ ...(slot || {}), id: ex.id }, b.id, useStore.getState().S, routine?.id)
    exConfigSheet(b, start, cfg => set(latest.current.subs, { ...latest.current.configs, [b.id]: cfg }), null, routine)
  }
  return <>
    <h3>{t('Backups for {0}', exerciseNameText(ex))}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>{t('Machine taken? Pick what you’d do instead, and a swap mid-workout offers these first.')}</div>
    {subs.length > 0 && <div className="sect-b" style={{ marginBottom: 12 }}>
      {subs.map(id => EXIDX[id]).filter(Boolean).map(b => <div key={b.id} className="lrow backup-row">
        <button type="button" className="backup-open" onClick={() => configure(b)}>
          <span className="lrow-m">
            <span className="lrow-t">{exerciseNameText(b)}</span>
            <span className="lrow-s">{configs[b.id]
              ? exLine(viewTarget(live, b.id, { ...configs[b.id], id: b.id }), exUnitOf(live, b.id), speedUnitOf(live))
              : t('Same plan as this exercise. Tap to give it its own.')}</span>
          </span>
          <Icon name="chevronRight" className="lrow-c" />
        </button>
        <button type="button" className="iconbtn" aria-label={t('Remove “{0}”', exerciseNameText(b))} onClick={() => set(latest.current.subs.filter(x => x !== b.id))}><Icon name="xmark" /></button>
      </div>)}
    </div>}
    {/* A few to add in one tap (#1003): no Coach needed, from what this gym has. */}
    {suggestions.length > 0 && <>
      <h4 className="sec">{t('Suggested')}</h4>
      <div className="sect-b" style={{ marginBottom: 12 }}>
        {suggestions.map(b => <div key={b.id} className="lrow backup-row backup-suggest">
          <span className="lrow-m">
            <span className="lrow-t">{exerciseNameText(b)}</span>
            <span className="lrow-s">{[b.eq ? t(b.eq) : '', b.tg ? t(MUSCLE_NAME[b.tg] || b.tg) : ''].filter(Boolean).join(' · ')}</span>
          </span>
          <button type="button" className="iconbtn" aria-label={t('Add “{0}” as a backup', exerciseNameText(b))}
            onClick={() => set(cleanBackups([...latest.current.subs, b.id], ex.id, id => !!EXIDX[id]))}><Icon name="plus" /></button>
        </div>)}
      </div>
    </>}
    {subs.length < MAX_BACKUPS
      ? <Button icon="plus" onClick={add}>{t('Add a backup')}</Button>
      : <div className="small dim">{t('That’s plenty of backups.')}</div>}
    <div style={{ height: 8 }} />
    <Button variant="ghost" className="dim" onClick={close}>{t('Done')}</Button>
  </>
}

export { progressionStepOf, progressionStepIsValid, weightlessOf, backoffOffered, climbsRange, setsMaxOf, ProgressionFields, intensifierToSave, BackupsSheet }
