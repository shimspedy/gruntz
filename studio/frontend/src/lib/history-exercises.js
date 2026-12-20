import { syncSupersetMeta } from './superset-meta.js'
import { isOn } from './modules.js'
import { todayISO, fmtNum } from './format.js'
import { fmtSpeed, speedUnitOf } from './speed.js'
import { cardioStartSpeed } from './cardio-kind.js'
import { fmtDist, fmtPace } from './distance.js'
import { setBandsOf, bandText } from './bands.js'
import { hasIncline, hasLevel } from './incline.js'
import { isCardio, isHold, isDistanceEx, isOneLimb, isBodyweightEq, betterWeight, exerciseOf } from './exercises.js'
import { phaseForSet, modeForSet, isWarmupRow, isFailureSet, normalizeMode, isSideSet, dropsOf, clustersOf } from './workout-model.js'
import { backoffStepOf, backoffWeights } from './backoff.js'
import { dbLoadOf, bellsIn, historyAs } from './dumbbells.js'
import { t } from './i18n-core.js'
import { isoRun, ltrRun } from './bidi.js'
import { gymSplitView } from './gym-split.js'
import { queueNext, pinState, queueLiveOn } from './queue.js'
import { isPyramid, pyramidLabel } from './pyramid.js'
import { bestWeightForEntry } from './history-sets.js'
const objectOf = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {}
// Completed-state-independent work rows whose authoritative mode matches the requested mode.
const workRowsForMode = (entry = {}, mode = 'reps') => {
  const source = objectOf(entry)
  const target = objectOf(source.target || source)
  const expectedMode = normalizeMode(mode, 'reps')
  return (Array.isArray(source.sets) ? source.sets : [])
    .filter(set => phaseForSet(set) === 'work' && modeForSet(set, target) === expectedMode)
}

// When a workout happened, as epoch ms: its own recorded start, else noon on its calendar day.
// Noon rather than midnight because `new Date('2026-09-22')` parses as UTC midnight, which any
// negative UTC offset drags back into the day before; noon survives every zone and DST shift.
// Several copies of this rule had drifted apart — some onto UTC midnight, some onto `||`, which
// throws away a legitimate start of 0 — and readers that feed the strength/recovery decay off it
// dated start-less history up to 14 h out, in a direction set by the reader's timezone. NaN when
// the workout carries neither a start nor a usable day.
export const workoutAt = w => {
  if (Number.isFinite(w?.start)) return w.start
  const day = w?.d
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)
    ? new Date(day + 'T12:00:00').getTime()
    : NaN
}

// How an exercise is logged (issue #16). This used to be derived from the body part alone,
// which meant a plank or a farmer's carry could only be timed by filing it under cardio.
// A routine entry can now say so explicitly:
//   reps   — weight × reps      sets look like { w, r }
//   time   — a work duration    sets look like { sec, w }   (w = 0 for bodyweight)
//   cardio — duration + speed   sets look like { min, speed }
// Older cardio configs have min/speed but no mode. Keep reading those as cardio even if the
// catalogue later corrects the exercise's body part (e.g. jumping jacks, issue #678).
export function modeOf(cfg) {
  const m = cfg && cfg.mode
  if (m === 'reps' || m === 'time' || m === 'cardio' || m === 'distance') return m
  if (cfg?.min != null || cfg?.speed != null) return 'cardio'
  return isCardio(cfg && cfg.id) ? 'cardio' : 'reps'
}
export const isTimed = cfg => modeOf(cfg) === 'time'

// Two flags that ride on top of a mode rather than making new ones (issues #31/#32), because
// "bodyweight" and "per side" are true of a rep set and of a timed hold alike:
//   bodyweight — the exercise carries no load of its own, so `w` means *added* weight and is
//                asked for only once you say there is some. Seeded from the equipment field.
//                Spelled out rather than `bw`, which a workout already uses for the weigh-in
//                it was logged at — two different things one letter apart is a bug waiting.
//   side       — the exercise is unilateral. You still log what you did: 16, the total across
//                both sides. The split is derived for planning ("8 per side"), never entered
//                — a number that sometimes means one side and sometimes both is the thing
//                that made this ambiguous in the first place, and one rep count that always
//                means the same thing beats two that need a legend.
// Both are absent on every plan, workout and backup written before they existed, and absent
// reads as false, so nothing needs migrating.
export const isBw = cfg => (cfg && cfg.bodyweight != null ? !!cfg.bodyweight : isBodyweightEq(cfg && cfg.id))
export const isPerSide = cfg => !!(cfg && cfg.side)
// What one side did, for display only. Half of an odd total is shown as it falls (8.5) rather
// than rounded away: it means the sides were not even, which is worth seeing.
export const sideReps = reps => (reps || 0) / 2
// Unilateral work moves in pairs, so its rep target steps by two — 16, 18, 20 — and a total
// that stayed odd would put a rep on one side and not the other.
export const repStep = cfg => (isPerSide(cfg) ? 2 : 1)
// How many planned sets a count of logged work rows stands for: the inverse of buildSets, which
// lays a per-side timed hold out as one left and one right row per set. Without it a copy of
// such a session (Repeat today, Save as routine) read 2 sets as 4 and buildSets doubled them
// again. A pair with only one side logged still counts as its set.
export const setsFromRows = (cfg, rows) => {
  const n = Math.max(0, Number(rows) || 0)
  return modeOf(cfg) === 'time' && isPerSide(cfg) ? Math.ceil(n / 2) : n
}

// mm:ss for a work duration — seconds alone read badly past a minute ("90 s" vs "1:30").
/** Metres on screen: "40 m", "1.2 km" from a kilometre on. */
export function fmtMetres(m) {
  const v = Math.max(0, Number(m) || 0)
  return v >= 1000 ? `${fmtNum(Math.round(v / 10) / 100)} km` : `${fmtNum(Math.round(v))} m`
}

export function fmtSec(sec) {
  const n = Math.max(0, Math.round(Number(sec) || 0))
  return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0')
}

// How hard a set felt, if the profile logs it at all. Two scales for the same thing, kept in
// their own fields: RIR counts the reps still in the tank, RPE reads the same effort off a
// 10-point scale from the top (RPE 8 ≈ RIR 2). A set logged on one scale is never silently
// rewritten as the other — switching the setting changes what new sets ask for, nothing else.
// `min`..`max` is the range the stepper walks. RIR bottoms out at 0 (a set taken to failure);
// RPE bottoms out at 6, since the scale is only meaningful for working sets and anything
// lighter is a warm-up nobody rates.
export const EFFORT = {
  rir: { f: 'rir', hd: 'RIR', step: 0.5, min: 0, max: 10 },
  rpe: { f: 'rpe', hd: 'RPE', step: 0.5, min: 6, max: 10 }
}
// One tap of an effort stepper. Empty is not 0 — an unlogged effort must not become "went to
// failure" from one stray tap — so − on an empty cell leaves it empty, and + starts at the
// bottom of the scale and walks up from there in even steps. Stepping back off the bottom
// clears the cell again, so a mistap is undoable. null means "nothing logged"; the caller
// stores that by dropping the key rather than writing a null.
export function stepEffort(kind, cur, dir) {
  const e = EFFORT[kind]
  if (!e) return cur ?? null
  if (cur == null) return dir < 0 ? null : e.min
  const n = Math.round((cur + dir * e.step) * 100) / 100
  if (dir < 0 && n < e.min) return null
  // only the ceiling is enforced on the way up: a value typed below the floor (nothing stops
  // someone entering RPE 3) still steps in even increments instead of snapping to the floor.
  return dir > 0 ? Math.min(e.max, n) : Math.max(e.min, n)
}
// A typed effort is capped but not floored — clamping up while someone types "10" would turn
// the first keystroke into the floor and fight the input.
export const capEffort = (kind, v) =>
  (v == null || !EFFORT[kind] ? v : Math.min(EFFORT[kind].max, v))
// Which scale a profile logs. `showRir` is the boolean this replaced and is only consulted
// when the profile has no answer of its own — an explicit 'none' has to win over it, or a
// backup or another device that still carries the old flag would switch the column back on.
// Settings → Modules: with Effort off there is no column to rate in; the ratings already logged stay.
export const effortOf = S => {
  if (S && !isOn(S, 'effort')) return 'none'
  const e = S && S.effort
  return e === 'none' || EFFORT[e] ? e : (S && S.showRir ? 'rir' : 'none')
}
// Settings → Workout → Rate warm-ups too (#1374). On unless switched off: off leaves warm-up rows
// without an effort cell, so the column asks only about the sets that count.
export const warmupEffortOn = S => S?.warmupEffort !== false
// The "(RIR 2)" / "(RPE 8)" tail on a set summary, empty when nothing was logged.
const effortTail = s => {
  const k = s.rir != null ? 'rir' : s.rpe != null ? 'rpe' : null
  return k ? ` (${EFFORT[k].hd} ${fmtNum(s[k])})` : ''
}

// One-line summary of a logged set. `cfg` carries the mode when the caller has it (a routine
// entry or a workout entry); passing an id alone keeps the old body-part behaviour.
// `speedUnit` is the profile's (lib/speed.js speedUnitOf); without one a cardio set reads km/h.
// `wUnit` ('kg' or 'lb'), when given, is written next to every weight and spaces it from the reps,
// "87.5 kg × 8", so a copied or printed set cannot be read with the weight and the reps swapped.
// Without it a set reads as the screens show it, "87.5×8".
const EXPLICIT_MODES = new Set(['reps', 'time', 'cardio', 'distance'])
// In Arabic and Persian the whole label is one isolated run (lib/bidi.js): left to right when it
// is numbers and Latin, so "25×10 (RIR 2)" never turns into "10×25", and first-strong when it has
// words of the page's script in it, with every weight×reps inside it a left-to-right run of its
// own. Native surfaces (watch, Live Activity, tiles) take it through stripBidi.
export function setLabel(id, s, cfg, speedUnit, wUnit) {
  return isoRun(setLabelText(id, s, cfg, speedUnit, wUnit))
}
function setLabelText(id, s, cfg, speedUnit, wUnit) {
  // The id is the caller's when the config does not carry one: a freestyle target is built
  // without it, and modeOf would then fall back to 'reps' and print a run as "0×0".
  const c = cfg ? { ...cfg, id: cfg.id ?? id } : { id }
  let mode = modeOf(c)
  // A set saved by an older build carries no target with it; the set's own fields still say what
  // it was — seconds for a timed set, minutes for cardio — so those are not read back as "0 reps".
  if (!cfg && !(s.r > 0)) { if (s.min > 0 || s.speed > 0) mode = 'cardio'; else if (s.sec > 0) mode = 'time'; else if (s.m > 0) mode = 'distance' }
  // A target with no mode of its own takes it from the exercise, and an exercise can change: a
  // custom one moved to Cardio after months of rep sets read them all as "0 min @ 0 km/h", next
  // to the volume those same sets still count. A set with reps and nothing cardio was a rep set.
  if (!EXPLICIT_MODES.has(cfg?.mode) && mode !== 'reps' && s.r > 0 && !(s.min > 0 || s.speed > 0 || s.sec > 0)) mode = 'reps'
  // A set logged in metres reads as one even where the target says nothing of it.
  if (!EXPLICIT_MODES.has(cfg?.mode) && Number(s.m) > 0 && !(s.r > 0) && !(s.sec > 0)) mode = 'distance'
  // A treadmill grade rides along when the set has one (lib/incline.js); a flat set reads as it did.
  // A set logged by its distance (#887, lib/distance.js) reads as the distance and the pace.
  if (mode === 'cardio' && Number(s.km) > 0) {
    const du = speedUnit === 'mph' ? 'mi' : 'km'
    return [`${s.min || 0} min`, fmtDist(s.km, du), fmtPace(s, du)].filter(Boolean).join(' · ') + (hasIncline(s) ? ' · ' + t('{0}% incline', fmtNum(Number(s.incline))) : '') + (hasLevel(s) ? ' · ' + t('Level {0}', fmtNum(Number(s.level))) : '')
  }
  if (mode === 'cardio') return `${s.min || 0} min @ ${fmtSpeed(s.speed || 0, speedUnit)}` + (hasIncline(s) ? ' · ' + t('{0}% incline', fmtNum(Number(s.incline))) : '') + (hasLevel(s) ? ' · ' + t('Level {0}', fmtNum(Number(s.level))) : '')
  // A set taken to failure carries its "F" behind the numbers, the mark lifting logs use for it;
  // the history, the text export and the set menu all read it from here.
  const fail = isFailureSet(s) ? ' ' + t('F') : ''
  const amount = w => fmtNum(w) + (wUnit ? ' ' + wUnit : '')
  if (mode === 'time') return fmtSec(s.sec) + (s.w > 0 ? ` · ${amount(s.w)}` : '') + fail
  // A carry or a sled (Reddit, #1011): the distance, then the load, "40 m · 32".
  if (mode === 'distance') return fmtMetres(s.m) + (s.w > 0 ? ` · ${amount(s.w)}` : '') + fail
  const bw = isBw(c)
  // A dumbbell weight that says what it means (lib/dumbbells.js, issue #474) says it here too:
  // "20 each × 8" is one 20 in each hand, "40 total × 8" both together. Spaced like the "+10 × 12"
  // of added weight, since the number is no longer the whole load on its own. As entered, and a
  // one-arm exercise (one bell, so both meanings are the same number), read as they always did.
  const meaning = !bw && bellsIn(c) === 2 ? dbLoadOf(c.dbLoad) : null
  const load = (w, reps) => (bw ? ltrRun((w > 0 ? `+${amount(w)} × ` : '') + reps)
    : meaning === 'each' ? `${t('{0} each', amount(w || 0))} × ${reps}`
      : meaning === 'total' ? `${t('{0} total', amount(w || 0))} × ${reps}`
        : ltrRun(wUnit ? `${amount(w || 0)} × ${reps}` : `${fmtNum(w || 0)}×${reps}`))
  // A rest-pause set's reps read as its bursts, "60×10+4+2", the way the protocol is written
  // down. The row's own `r` is the total either way; a planned set's bursts already add up to it
  // (applyIntensifierPlan), while bursts added live sit on top of the activation set, which is
  // then whatever the total leaves over. Bursts that do not fit the total are not shown.
  // A planned set has no activation set in front of its bursts, so when its total was raised by
  // hand the leftover is not one: "60×2+6+3+2+1" read as a two-rep set nobody did. Which burst
  // the extra reps belong to is not known, so such a set reads as its plain total. The target
  // says whether the exercise plans rest-pause; a row added to it and given bursts live can only
  // be told apart by that, and reads as its plain total too, which is still what was lifted.
  const planned = c.intensifier?.type === 'restpause' || c.intensifier?.type === 'cluster'
  const repsOf = side => {
    const reps = side.r || 0
    const bursts = clustersOf(side).map(b => Number(b?.r) || 0).filter(r => r > 0)
    const sum = bursts.reduce((a, b) => a + b, 0)
    // A row planned since 1.4.6 carries its activation set in `r` (`act`, #1252), so what the
    // bursts leave over is that set, however it was edited.
    if (!bursts.length || sum > reps || (planned && side.act !== true && sum !== reps)) return reps
    return (reps > sum ? [reps - sum, ...bursts] : bursts).join('+')
  }
  // One side's "weight×reps" (or bodyweight "reps" / "+belt × reps"), the same shape a whole
  // straight set reads as — reused for each side of a unilateral set below. A drop-set's drops
  // follow it ("100×8 ↘ 80×6"): the volume of the workout counts them, so the list has to show
  // them, or the total includes weight nobody can see where it came from.
  const oneSide = side => {
    const drops = dropsOf(side).filter(d => (Number(d?.r) || 0) > 0)
    return load(side.w, repsOf(side)) + drops.map(d => ' ↘ ' + load(Number(d.w) || 0, Number(d.r))).join('')
  }
  // A unilateral set logged per side (issue #60) reads "L 15×8 · R 15×7" — the asymmetry is the
  // whole point, so both sides are shown rather than a single combined total.
  if (isSideSet(s)) {
    const partial = s.sides.L.done !== s.sides.R.done
    return ['L', 'R'].map(key => {
      const side = s.sides[key]
      return `${t(key)} ${partial && !side.done ? '–' : oneSide(side) + effortTail(side)}`
    }).join(' · ') + (setBandsOf(s).length ? ' · ' + bandText(setBandsOf(s)) : '') + fail
  }
  // Bands (lib/bands.js, Reddit): "15 × Red + Yellow", or "20×15 + Red" with a weight as well.
  const bands = setBandsOf(s)
  if (bands.length && !isSideSet(s)) {
    const names = bandText(bands)
    return (Number(s.w) > 0 && !bw ? `${load(s.w, repsOf(s))} + ${names}` : `${repsOf(s)} × ${names}`) + fail + effortTail(s)
  }
  // Bodyweight reads as what you did — "12", or "+10 × 12" once there is a belt involved —
  // rather than "0×12", which says a set was performed with no weight and means nothing.
  return oneSide(s) + fail + effortTail(s)
}
// Default config for a freshly added exercise. A catalogue hold starts timed; `modeOf` itself is
// left alone, so an entry saved without a mode (a plank logged as reps) still reads as it did.
// Cardio starts at a pace that fits what it is (lib/cardio-kind.js): a walk at 5 km/h, a run at 8.
// With the profile's state `S` it is a round number in the unit that profile reads (3 mph).
export function defaultConfig(id, mode, S) {
  const m = mode || (isHold(id) ? 'time' : isDistanceEx(id) ? 'distance' : modeOf({ id }))
  if (m === 'cardio') {
    const ex = exerciseOf(id)
    return { sets: 1, min: 20, speed: cardioStartSpeed(ex?.n, ex?.eq, speedUnitOf(S)) }
  }
  // Written only when it is true, so a barbell config is byte-for-byte what it was before
  // the flag existed and a plan file gains nothing it does not need.
  const bw = isBodyweightEq(id) ? { bodyweight: true } : {}
  if (m === 'time') return { sets: 3, sec: 45, weight: 0, mode: 'time', ...bw }
  if (m === 'distance') return { sets: 3, m: 20, weight: 0, mode: 'distance', ...bw }
  return { sets: 3, reps: 10, weight: 0, mode: 'reps', ...bw }
}
// How `id` was logged last time, for the next time it is picked: `time` when its work sets were
// all timed holds (no reps, a time), `side` when they were all per side. Read from the sets, not
// the settings, so an imported history counts too. Both false with no history, or for cardio.
export function lastLoggedShape(S, id) {
  // lastEntryFor keeps the done work sets only.
  const work = (S && id && !isCardio(id) ? lastEntryFor(S, id)?.sets : null) || []
  if (!work.length) return { time: false, side: false }
  return {
    time: work.every(s => !(s.r > 0)) && work.some(s => s.sec > 0),
    side: work.every(isSideSet),
  }
}
// What an exercise picked from the library starts with: `defaultConfig`, and per side for a
// one-arm or one-leg exercise, at ten reps a side (per-side reps are both sides' total). Kept out
// of `defaultConfig` itself, which is also spread under saved targets: a lift switched off per
// side is stored without the flag, and must not get it back. With the profile's state `S`, an
// exercise also starts the way it was logged last time (`lastLoggedShape`): a timed hold, per
// side, or both, unless `mode` names the mode.
export function pickedExerciseConfig(id, mode, S) {
  const last = lastLoggedShape(S, id)
  const cfg = ownStart(defaultConfig(id, mode || (last.time ? 'time' : undefined), S), S)
  if (!(isOneLimb(id) || last.side) || !('mode' in cfg)) return cfg
  return { ...cfg, side: true, ...(cfg.mode === 'reps' ? { reps: cfg.reps * 2 } : {}) }
}

// What a newly added exercise starts with, the profile's own pick (Settings → Workout → New
// exercises start with, QOL Q10): S.newExDefaults = { sets, reps, sec }, each optional, clamped.
// Not cardio, which starts as one block of time. Without a pick it is 3 × 10 and 3 × 0:45.
export const NEW_EX_DEFAULTS = { sets: 3, reps: 10, sec: 45 }
const NEW_EX_LIMITS = { sets: [1, 10], reps: [1, 50], sec: [5, 600] }
export function newExDefaultsOf(S) {
  const own = S?.newExDefaults && typeof S.newExDefaults === 'object' ? S.newExDefaults : {}
  const out = {}
  for (const [k, [lo, hi]] of Object.entries(NEW_EX_LIMITS)) {
    const v = Math.round(Number(own[k]))
    out[k] = Number.isFinite(v) && v >= lo ? Math.min(hi, v) : NEW_EX_DEFAULTS[k]
  }
  return out
}
function ownStart(cfg, S) {
  if (!S?.newExDefaults || !('mode' in cfg) || cfg.mode === 'distance') return cfg
  const d = newExDefaultsOf(S)
  return cfg.mode === 'time' ? { ...cfg, sets: d.sets, sec: d.sec } : { ...cfg, sets: d.sets, reps: d.reps }
}
// A double-progression range is stored as its top (`reps`) and its bottom (`repsMin`), and
// reads as the range it is: "8–12". Printing the top alone made "Reps from 10, up to 15" read
// as "2 × 15" in the plan and then open at 10. `fmt` formats each bound (a per-side split).
const hasRange = cfg => cfg.repsMin > 0 && cfg.repsMin < cfg.reps
const repsOf = (cfg, fmt = v => String(v)) => (hasRange(cfg) ? `${fmt(cfg.repsMin)}–${fmt(cfg.reps)}` : fmt(cfg.reps))

/** "2 × 10", "3 × 8–12", "2 × 0:45": what a plan asks for per set, without its load. */
export function setsRepsOf(cfg) {
  return isoRun(setsRepsText(cfg))
}
function setsRepsText(cfg) {
  const mode = modeOf(cfg)
  const n = cfg.sets || 1
  if (mode === 'cardio') return `${n} × ${cfg.min || 20} min`
  if (mode === 'time') return `${n} × ${fmtSec(cfg.sec || 45)}`
  if (mode === 'distance') return `${n} × ${cfg.openDistance && !cfg.m ? t('Open distance') : fmtMetres(cfg.m || 20)}`
  if (isPyramid(cfg)) return pyramidLabel(cfg.pyramid)
  // Triple progression's set range reads as a range too: "3–5 × 8–12".
  const sets = cfg.setsMax > n ? `${n}–${cfg.setsMax}` : n
  return `${sets} × ${repsOf(cfg)}`
}

// One-line summary of a planned exercise ("3 × 10 · 60 kg"), shared by the routine editor
// and the plan export so a mode is described the same way everywhere. `speedUnit` as setLabel.
export function exLine(cfg, unit, speedUnit) {
  return isoRun(exLineText(cfg, unit, speedUnit))
}
function exLineText(cfg, unit, speedUnit) {
  const mode = modeOf(cfg)
  const n = cfg.sets || 1
  // Added weight reads as added: "+10 kg" on a dip belt, "60 kg" on a barbell.
  // Back-off sets read as the sequence they open at: "3 × 6 · 26 → 24 → 22 kg".
  const backoff = mode === 'reps' && cfg.weight > 0 ? backoffStepOf(cfg, unit) : 0
  const load = !cfg.weight ? ''
    : backoff ? ' · ' + ltrRun((isBw(cfg) ? '+' : '') + backoffWeights(cfg.weight, n, backoff).map(fmtNum).join(' → ') + ' ' + unit)
      : ' · ' + ltrRun((isBw(cfg) ? '+' : '') + fmtNum(cfg.weight) + ' ' + unit)
  if (mode === 'cardio') return `${n} × ${cfg.min || 20} min @ ${fmtSpeed(cfg.speed || 8, speedUnit)}` + (hasIncline(cfg) ? ' · ' + t('{0}% incline', fmtNum(Number(cfg.incline))) : '') + (hasLevel(cfg) ? ' · ' + t('Level {0}', fmtNum(Number(cfg.level))) : '')
  // A timed hold has no rep count to spell a split out of ("8/side" below) — "per side" says it
  // happens twice, once each side (buildWorkSets), rather than trying to divide a duration.
  if (mode === 'time' || mode === 'distance') return `${setsRepsOf(cfg)}${load}${isPerSide(cfg) ? ' · ' + t('per side') : ''}`
  // This is the line with room for it, so the split is spelled out: "3 × 16 · 8/side".
  const split = isPerSide(cfg) ? ' · ' + t('{0}/side', repsOf(cfg, v => fmtNum(sideReps(v)))) : ''
  return `${setsRepsOf(cfg)}${load}${split}`
}

// Drop superset ids that no longer have an adjacent partner (after unlink/reorder/remove).
export function cleanupSg(ex) {
  ex.forEach((e, i) => {
    // A circuit may be one exercise (a one-movement EMOM, lib/circuit.js): its tag stays.
    if (e.sg && !(ex[i - 1]?.sg === e.sg || ex[i + 1]?.sg === e.sg) && !e.sgCircuit) delete e.sg
  })
  // A superset's name and rest (#292) follow its members in and out of the group.
  syncSupersetMeta(ex)
}

// Return the contiguous run around an entry that shares its superset id. A repeated id in a
// separated part of the list is deliberately not included: the display semantics are adjacent
// entries sharing one id, not every entry that happens to carry that id.
function contiguousSgGroup(items, idx) {
  const sg = items[idx]?.sg
  if (!sg) return [idx]
  let first = idx
  let last = idx
  while (first > 0 && items[first - 1]?.sg === sg) first--
  while (last + 1 < items.length && items[last + 1]?.sg === sg) last++
  return Array.from({ length: last - first + 1 }, (_, i) => first + i)
}

function freshSg(items, first, second) {
  const base = `sg-${Math.min(first, second)}-${Math.max(first, second)}`
  let sg = base
  let n = 2
  while (items.some(e => e.sg === sg)) sg = `${base}-${n++}`
  return sg
}

// Purely pair two adjacent entries. Existing contiguous groups on either side are merged, so
// pairing the end of one group with the start of another produces one display unit. A caller can
// provide a group id (useful when restoring a known id); otherwise an existing id is preferred,
// with a deterministic unused id for two previously ungrouped entries.
export function pairAdjacent(items, first, second, groupId) {
  if (!Array.isArray(items)) throw new TypeError('Superset entries must be an array')
  if (!Number.isInteger(first) || !Number.isInteger(second) || !items[first] || !items[second]) {
    throw new RangeError('Superset entry indexes are invalid')
  }
  if (Math.abs(first - second) !== 1) throw new RangeError('Superset entries must be adjacent')

  const next = items.map(e => ({ ...e }))
  const left = Math.min(first, second)
  const right = Math.max(first, second)
  const group = groupId || next[left].sg || next[right].sg || freshSg(next, left, right)
  const members = new Set([...contiguousSgGroup(next, left), ...contiguousSgGroup(next, right)])
  members.forEach(i => { next[i].sg = group })
  return next
}

// Remove one entry from its superset and clean any ids that no longer have an adjacent partner.
// This is pure so the active workout can replace its entries atomically through the store.
export function unpairSuperset(items, idx) {
  if (!Array.isArray(items)) throw new TypeError('Superset entries must be an array')
  if (!Number.isInteger(idx) || !items[idx]) throw new RangeError('Superset entry index is invalid')
  const next = items.map(e => ({ ...e }))
  delete next[idx].sg
  next.forEach((e, i) => {
    if (e.sg && !(next[i - 1]?.sg === e.sg || next[i + 1]?.sg === e.sg)) delete e.sg
  })
  return next
}

/**
 * Is this completed entry excluded from progression / session read-back?
 *
 * "Excluded" moved from a whole-workout flag to a per-entry one (ENG-11): a rehab routine
 * combined with real work excludes only its own exercises. A legacy workout carries the
 * whole-workout flag and no per-entry field, so every one of its entries reads as excluded.
 * `noProg` is frozen onto the entry from its source routine's `excludeFromProgression` at
 * build time — editing the routine flag later never rewrites a saved session.
 */
export function entryExcluded(w, entry) {
  return w?.excludeFromProgression === true || entry?.noProg === true
}

/**
 * Which routine a saved entry was planned by — the "slot" its numbers belong to (issue #216).
 *
 * Every entry of a session started since combined days carries its own `rid`. A session saved
 * before that has none, and there the workout's routine stands in for all of its entries. The one
 * exception is a newer session in which some entries carry a `rid` and this one does not: that is
 * an exercise added to a freestyle session, and it belongs to no routine at all.
 */
export function entryRoutineId(w, en) {
  if (en?.rid) return en.rid
  if ((w?.entries || []).some(e => e && e.rid)) return null
  return [].concat(w?.routineIds ?? [])[0] ?? w?.routineId ?? null
}

// The entry for one exercise in one saved workout. With a routine id it is that routine's own
// entry — a combined A+B day can hold the same exercise twice, and the second one is not the
// first one's history. Without, the first one, as it always was.
const entryIn = (w, exId, rid) => (w.entries || []).find(e => e && e.id === exId && (!rid || entryRoutineId(w, e) === rid))

/**
 * Whether "last time" is the exercise's last session in any workout rather than in the routine
 * it is planned in (Settings → "Last time means", #770). Per routine by default: a heavy Monday
 * and a light Thursday keep their own numbers (#216). 'any' is for the lifter who trains the same
 * lift twice a week and wants Thursday to start from Monday. Read by the rows a session opens
 * with, the "Your last session" line and the progression baseline alike, so they never disagree.
 */
export const lastAcrossRoutines = S => S?.lastFrom === 'any'

/**
 * The last counting session of an exercise: `{ d, sets, target, rid?, planned? }`, or null.
 *
 * Given a routine id, the routine's own last session of it (issue #216): the same bench press in
 * a heavy day and a light day is two lines of progress, not one that zigzags between them. A
 * routine that has never trained the exercise falls back to its last session anywhere, so a new
 * or copied routine starts from what you actually lift rather than from nothing. With "Last time
 * means → Any workout" (lastAcrossRoutines) the routine is ignored and the newest session wins.
 */
export function lastEntryFor(S, exId, rid) {
  // An exercise kept per gym (#988, lib/gym-split.js) reads only this gym's (or brand's) sessions.
  S = gymSplitView(S, exId)
  if (rid && !lastAcrossRoutines(S)) {
    const own = lastEntryIn(S, exId, rid)
    if (own) return own
  }
  return lastEntryIn(S, exId, null)
}

function lastEntryIn(S, exId, rid) {
  const workouts = S.workouts || []
  for (let i = workouts.length - 1; i >= 0; i--) {
    const w = workouts[i]
    const en = entryIn(w, exId, rid)
    if (!en) continue
    // A session that does not count — a planned deload, or a rehab block merged into a real
    // session — is not "last time" for the next regular prescription: its reps and durations
    // must not seed the rows any more than its weight seeds the progression.
    if (entryExcluded(w, en)) continue
    // Work sets only. Every caller asks the same question — "what did you actually lift last
    // time" — to seed the next session's rows, to size a freestyle config, and to print "Last
    // time" on the card. A warm-up answers none of them: seeding position 0 from a 50% ramp row
    // walks the working weight DOWN a little every session, and counting the ramp rows makes a
    // 3x5 come back as a 5-set exercise. Warm-ups are already excluded from volume, records and
    // progression; this is the same rule one level up.
    const done = en.sets.filter(s => s.done && !isWarmupRow(s))
    // `target` is what the session prescribed; finished workouts carry it so labels and the
    // progression engine can read a session back the way it was logged. Older workouts have
    // none — modeOf() falls back to the body part for them, which is what they were.
    if (done.length) {
      const slot = entryRoutineId(w, en)
      // The entry's warm-up rows ride along (done or not — a warm-up that was in the finished
      // session is one the lifter set up) so "start from your last session" can carry them
      // over. `sets` stays work-only: every existing caller reads what it always read.
      const warmups = en.sets.filter(isWarmupRow)
      return { d: w.d, sets: done, target: en.target || null, ...(slot ? { rid: slot } : {}), ...(en.planned ? { planned: en.planned } : {}), ...(warmups.length ? { warmups } : {}) }
    }
  }
  return null
}

/** How long any single note may get: a few paragraphs, so the long form cues people keep in Hevy or
 *  Strong come over whole on import (D#876) instead of being cut mid-sentence. */
export const NOTE_MAX = 2000

/**
 * The most recent session note the user pinned for this exercise, or null.
 *
 * A note written mid-session is about that session — "shoulder twinged today". Some of them are
 * about the NEXT one instead: "go a notch narrower". The pin is how the user says which, at the
 * moment of writing, when they are the only one who knows. Pinned notes surface again the next
 * time the exercise comes up; unpinned ones stay in that day's history.
 *
 * Only the newest pinned note is returned: a pin is a message to your next self, and a stack of
 * them from six sessions ago is noise, not context.
 */
export function pinnedNoteFor(S, exId) {
  const workouts = S?.workouts || []
  // Editing a logged workout: its own pinned note is already in the editor, as that entry's
  // note, so it is not shown a second time as the note from last time. The key is the one
  // session-edit.js gives the editor (id, or day|start for a workout logged before ids).
  const editing = S?.active?.editingWorkoutId
  for (let i = workouts.length - 1; i >= 0; i--) {
    const w = workouts[i]
    if (editing != null && (w.id != null ? w.id : `${w.d}|${w.start}`) === editing) continue
    const en = (w.entries || []).find(e => e.id === exId)
    const note = (en?.note || '').trim()
    if (note && en.notePin) return { note, d: workouts[i].d }
  }
  return null
}

/** The standing note for an exercise — the one that is true every session. */
export const exNoteFor = (S, exId) => ((S?.exNotes || {})[exId] || '').trim() || null

// A freestyle exercise starts with the last target the user actually trained, rather than the
// generic config sheet defaults used when there is no history. The set rows themselves are still
// built by buildSets(), which copies each completed set by position; only the target shape and
// number of rows need to be seeded here so the config sheet and the rows agree.
export function freestyleConfig(S, cfg) {
  const last = lastEntryFor(S, cfg.id)
  if (!last) return { ...cfg }
  // What a dumbbell weight meant last time is that session's stamp, not a choice to copy: a
  // freestyle add follows the exercise's own setting as it is now (lib/dumbbells.js).
  const { dbLoad: _meant, ...lastTarget } = last.target || {}
  return {
    ...cfg,
    ...lastTarget,
    id: cfg.id,
    sets: Math.max(1, last.sets.length)
  }
}
export function bestWeightFor(S, exId, as) {
  // `as`: the meaning of a dumbbell weight to compare in (lib/dumbbells.js) — the session's own
  // when a set is judged as a record — so a past "40 total" is the 20 each it was. Without one,
  // every weight counts as logged, as it always did.
  const H = as ? historyAs(S, exId, as) : S
  // 0 means "nothing logged with a load yet" and must not win a min() for an assisted machine.
  let best = 0
  H.workouts.forEach(w => w.entries.forEach(e => {
    if (e.id !== exId) return
    const entryBest = bestWeightForEntry(e)
    if (entryBest > 0) best = best > 0 ? betterWeight(exId, best, entryBest) : entryBest
  }))
  return best
}
/**
 * The routines planned for a date, in merge order. Plural is the primary form now that a
 * weekday can hold several routines (`S.week[wd]` is `string[]`); the singular helpers below
 * are thin wrappers. `[]` — a stray empty array, or a key that is absent — all mean rest, so
 * "is this a rest day?" is `effectiveRoutineIds(S, iso).length === 0`.
 *
 * `S.dayPlan[iso]` stays scalar (a routine id, the `'rest'` sentinel, or undefined): the
 * per-date override and Start-time are single-pick. All array-tolerance is on `S.week`.
 *
 * A coach week (`S.queue`, lib/queue.js) has no weekdays: its sessions are done in order, and
 * the first undone one is today's session — so it goes in front of whatever the weekday
 * holds. The planner's own weekday pointers (a week applied before the queue existed) are
 * hidden behind it; routines you planned yourself ride along as a combined day. `today` is a
 * parameter so tests and the reminder builder can pin the clock; the override still wins.
 *
 * An override naming a queue session is a PIN (queue.js): the session is that day's, with the
 * weekday's own routines riding along as on any queue day, and the floating rule skips it on
 * other days. Once the session is done the pin is fulfilled and the day reads as if unpinned;
 * from today on, only when it was done in the pinned day's own week (pinState).
 */
export function effectiveRoutineIds(S, iso, today = todayISO()) {
  const ov = S.dayPlan[iso]
  if (ov === 'rest') return []
  const pin = pinState(S, ov, today, iso)
  if (!pin && ov && S.routines.some(r => r.id === ov)) return [ov]
  const wd = new Date(iso + 'T12:00:00').getDay()
  const weekday = [].concat(S.week[wd] || []).filter(id => S.routines.some(r => r.id === id))
  const q = pin === 'open' ? ov : queueNext(S, iso, today)
  // The planner's weekday pointers stay hidden on the queue's day even when it has no session for
  // it (every remaining one pinned to another day): those sessions have their days.
  const own = q || queueLiveOn(S, iso, today) ? weekday.filter(id => !S.queue.ids.includes(id)) : weekday
  return q ? [q, ...own] : own
}
export function effectiveRoutines(S, iso) {
  return effectiveRoutineIds(S, iso).map(id => S.routines.find(r => r.id === id)).filter(Boolean)
}
export const effectiveRoutineId = (S, iso) => effectiveRoutineIds(S, iso)[0] ?? null
export const effectiveRoutine = (S, iso) => effectiveRoutines(S, iso)[0] ?? null

export { workRowsForMode, contiguousSgGroup }
