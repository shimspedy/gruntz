import { isOn } from './modules.js'
import { MOBILE, nativePlatform } from './mobile.js'
import { appearanceSetting, onSystemAppearanceChange } from './exercise-appearance.js'
import { getLang, baseLang, onLangChange } from './i18n.js'
import { EFFORT, effortOf } from './history.js'
import { isWarmupRow, isSideSet, syncSideAggregate } from './workout-model.js'
import { todayISO } from './format.js'
import { noteHeard } from './device-link-live.js'
import { readWatchPrefs, settingsForWatch, readWatchStatus, noteRoutinesSent, onWatchPrefs, writeGarminLink } from './watch-settings.js'
import { forgottenForWatch, readForgottenPrefs, readForgottenState, onForgottenChange, gymReminderOn } from './forgotten-workout.js'
import { garminSnapshot, GARMIN_ACKED_MAX } from './garmin-snapshot.js'
import { plannedType } from './health-connect.js'
import { storedWeight } from './ex-unit.js'
import { streakInfo } from './streak.js'
import { accentValue, accentPair, customAccentVars } from './accent.js'
import { routinesFile } from './watch-routines-file.js'
import { watchCheckinOn, lastFormDay } from './daily-form.js'
import { circuitListeners, watchRestTimer, restAtFor, noteRestChange, sidOk, needsSetIds, ensureSetIds, setStamp, editedDoneRows, rowBySid, applyingWatch, notePhoneEdit, notePhoneOpen, phoneActiveAt, clipsFor, rerunSoon, RERUN_MS, clearRerun, setWatchHandlers, ackedIds, applyEvents, resetWatchEvents } from './watch-events.js'
import { SNAPSHOT_VERSION, ACKED_MAX, SEND_DEBOUNCE_MS, ROUTINES_GRACE_MS, num, effortFrom, buildReady, buildSnapshot } from './watch-snapshot.js'

/* ---------- the native plugin ---------- */

let pluginP = null
// Inside an object: a Capacitor plugin proxy answers `then`, so a promise must never resolve with
// the bare proxy (lib/rest-alert.js, the Coach hang #42).
// The iPhone's (Apple Watch) or the Android phone's (Wear OS); the web has none.
export const WATCH_PLATFORMS = ['ios', 'android']
const watchPlugin = () => pluginP || (pluginP = (async () => {
  if (!MOBILE || !WATCH_PLATFORMS.includes(await nativePlatform())) return null
  const { registerPlugin } = await import('@capacitor/core')
  return { WatchBridge: registerPlugin('WatchBridge') }
})().catch(() => null))

let getStateRef = null
// The rest timer's store (store/useUI.js), for a watch's `rest` event, which needs no screen.
let uiRef = null
let draining = null
let drainAgain = false
let rerunTm = null
// The store has its copy back (boot's finishBoot: the file mirror, the server's pull). Before that,
// S can be the empty copy a WebView whose storage was evicted starts with: a tick would find no
// workout, count as meaningless and be acknowledged away, and a "start" would begin a new session
// over it. A store without the flag (a test's) counts as ready.
const storeReady = () => getStateRef?.()?.ready !== false

/**
 * Takes what the watch sent from the native queue, applies it, and acknowledges what is done, but
 * only once the change is on disk (the store's saveNow): the queue is the event's last copy.
 */
export function drainWatchEvents () {
  // Asked while a drain runs (a set from the watch landed meanwhile): one more drain right after,
  // or that set would wait for the next event to be seen (REDDIT-146, "not always syncing").
  if (draining) { drainAgain = true; return draining }
  drainAgain = false
  draining = (async () => {
    try {
      const native = await watchPlugin()
      if (!getStateRef || !storeReady()) return []
      const all = []
      // The native link first, then the others (the Zepp watches' relay), each on its own: one
      // that cannot be reached keeps nobody else's events waiting.
      for (const p of [native, ...extraLinks]) {
        if (!p) continue
        try {
          const { events = [] } = (await p.WatchBridge.drain()) || {}
          // Anything from the watch means it is there: the Devices sheet's "last heard".
          if (p === native && events.length) noteHeard(getStateRef()?.S?.active?.id)
          const done = applyEvents(events, getStateRef)
          if (done.length) await getStateRef()?.saveNow?.()
          if (done.length) await p.WatchBridge.ack({ ids: done })
          all.push(...done)
        } catch { /* not now: the next drain tries again */ }
      }
      // The watch hears what was applied (the snapshot's `acked`), also when nothing in the workout
      // changed (an event that was meaningless by now): else it would keep sending it.
      if (all.length) for (const fn of ackListeners) { try { fn(all) } catch { /* a link's problem */ } }
      return all
    } catch { return [] } finally {
      draining = null
      if (drainAgain) { drainAgain = false; clearRerun(); Promise.resolve().then(() => drainWatchEvents()) }
      else if (rerunSoon) { clearRerun(); clearTimeout(rerunTm); rerunTm = setTimeout(() => { drainWatchEvents() }, RERUN_MS) }
    }
  })()
  return draining
}
const ackListeners = new Set()

/** The workout screen hands over its own actions while it is mounted. Returns the unbind. */
export function bindWatchActions (h) {
  const unbind = setWatchHandlers(h)
  drainWatchEvents()
  return unbind
}

/**
 * Started once by the app. Sends a snapshot whenever the workout or its rest changes (debounced,
 * and only what differs from the last one sent), drains the queue when the app comes back.
 */
// Workouts the watch started, so the phone doesn't open the watch app for them again.
const startedOnWatch = new Set()
/** How long after its start a workout that turns up still opens the watch app (not one restored on launch). */
export const OPEN_ON_WATCH_WINDOW_MS = 2 * 60 * 1000

/**
 * Whether a workout that just appeared on the phone opens the watch app (Settings → Apple Watch,
 * "Open on the watch"): a new live session started here a moment ago, not one the watch started,
 * not a backfilled past one, and not one that came back with the app's saved state.
 */
export function shouldOpenOnWatch (prev, next, { prefs = readWatchPrefs(), now = Date.now(), fromWatch = startedOnWatch } = {}) {
  if (!next || !next.id || (prev && prev.id === next.id)) return false
  if (!prefs.enabled || !prefs.autoShow || next.backfill || fromWatch.has(next.id)) return false
  const start = Number(next.start)
  return Number.isFinite(start) && start > 0 && Math.abs(now - start) <= OPEN_ON_WATCH_WINDOW_MS
}

// The application context has a size limit (about 65 KB); a snapshot over it is refused, and then
// the watch would never hear of the workout. Kept well under it, with room for the settings.
export const SNAPSHOT_MAX_BYTES = 48 * 1024
const bytesOf = v => new TextEncoder().encode(typeof v === 'string' ? v : JSON.stringify(v)).length

/**
 * The snapshot made small enough to send, dropping first what matters least: the "last time" lines
 * of the routines the watch could start, then those routines from the last one up, then today's own "last
 * time" lines and records, then the "last time" of the running workout, then what is ready
 * altogether. The running workout's sets are never cut: without them the watch has nothing to do.
 */
export function fitSnapshot (snap, max = SNAPSHOT_MAX_BYTES, size = bytesOf) {
  if (size(snap) <= max) return snap
  const out = JSON.parse(JSON.stringify(snap))
  const strip = (entries, ...keys) => { for (const e of entries || []) for (const k of keys) delete e[k] }
  const steps = [
    // the muscles first: the Muscles page is extra, it never costs the workout what it had before.
    // The other routines' go first, then today's, the running workout's last, so a lifter with many
    // routines keeps the page of the workout in hand.
    () => { for (const w of out.ready?.others || []) { strip(w.entries, 'muscles'); delete w.muscleNames } },
    () => { const w = out.ready?.today; if (w) { strip(w.entries, 'muscles'); delete w.muscleNames } },
    () => { const w = out.active; if (w) { strip(w.entries, 'muscles'); delete w.muscleNames } },
    () => { for (const r of out.ready?.others || []) strip(r.entries, 'last', 'best') },
    // each routine's bytes once, not the whole snapshot per routine: with no cap there can be many
    () => { const o = out.ready?.others || []; let over = size(out) - max; while (o.length && over > 0) over -= size(o.pop()) + (o.length ? 1 : 0) },
    () => { if (out.ready?.today) strip(out.ready.today.entries, 'last', 'best') },
    () => { if (out.active) strip(out.active.entries, 'last') },
    () => { out.ready = null },
    () => { if (out.active) strip(out.active.entries, 'best') },
  ]
  for (const step of steps) {
    step()
    if (size(out) <= max) return out
  }
  return out
}

const escapeAscii = json => json.replace(/[\u0080-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
/**
 * The snapshot's JSON as the iPhone sends it. WatchConnectivity keeps a string with any character
 * beyond ASCII as UTF-16, two bytes a character: the one "×" of a history line doubled the whole
 * snapshot, near or over the limit above. Escaped as \uXXXX it stays one byte a character, and the
 * watch's JSON reader gets the same text back. Left as it is when escaping costs more than UTF-16
 * (a profile mostly in Cyrillic or Chinese, six bytes a character escaped).
 */
export function asciiJson (json) {
  const esc = escapeAscii(json)
  return esc.length < 2 * json.length ? esc : json
}
// What asciiJson's string costs on the iPhone's wire, for fitSnapshot to measure instead of UTF-8.
export const iosBytes = v => { const json = JSON.stringify(v); return Math.min(escapeAscii(json).length, 2 * json.length) }

// How many deleted workouts the watch is told about at most (the newest deletions).
export const HEALTH_GONE_MAX = 60

/**
 * The Apple Health sync ids of workouts deleted in Gruntz (S.deleted, newest first), for the watch
 * to take its own copies out of Health: a workout the watch app saved is the watch's, and the phone
 * may not delete it, nor the heart rate and calories saved with it (lib/health-connect.js goneIds
 * names the same ids for the phone's own copies).
 */
export function healthGoneFor (S, max = HEALTH_GONE_MAX) {
  const del = S?.deleted && typeof S.deleted === 'object' && S.deleted.workouts && typeof S.deleted.workouts === 'object' ? S.deleted.workouts : {}
  return Object.entries(del)
    .filter(([, at]) => Number(at) > 0)
    .sort((a, b) => Number(b[1]) - Number(a[1]))
    .slice(0, max)
    .map(([id]) => 'opengym-w-' + id)
}

// Workouts discarded on the phone (#776), newest last: the snapshot names them for a while, so a
// watch running one ends its Apple Health workout without saving it. Gone from the snapshot it
// looks the same as a finished one. In localStorage, not S: a fact about this phone and its
// watch, and it has to outlive the reload of "Discard the running workout" (ErrorBoundary).
const DISCARDED_KEY = 'gym_watch_discarded'
const DISCARDED_MAX = 5
// Long enough for a watch out of range (or asleep in a bag) to hear it.
export const DISCARDED_FOR_MS = 12 * 3600e3
const readDiscarded = () => {
  try { const v = JSON.parse(localStorage.getItem(DISCARDED_KEY)); return Array.isArray(v) ? v.filter(x => x && typeof x.id === 'string' && Number(x.at) > 0) : [] } catch { return [] }
}

/** The running workout `wid` is being discarded: call before it leaves S.active. */
export function markDiscarded (wid, now = Date.now()) {
  if (!wid || typeof wid !== 'string') return
  const list = [...readDiscarded().filter(x => x.id !== wid), { id: wid, at: now }].slice(-DISCARDED_MAX)
  try { localStorage.setItem(DISCARDED_KEY, JSON.stringify(list)) } catch { /* the watch then saves it, as before */ }
}

/**
 * The ids of the workouts discarded here lately, oldest first. With `S`: never one that runs or is
 * in the history after all (a workout set aside for the tour and back, then finished).
 */
export function discardedFor (now = Date.now(), S = null) {
  const kept = id => !S || (S.active?.id !== id && !(Array.isArray(S.workouts) && S.workouts.some(w => w && w.id === id)))
  return readDiscarded().filter(x => now - Number(x.at) < DISCARDED_FOR_MS && kept(x.id)).map(x => x.id)
}

/**
 * The running workout left `prev` without being saved (`next` has neither it running nor in its
 * history): discarded, whichever way that happened. The workout screen's Discard and
 * ErrorBoundary name it themselves; this catches the rest (a discard on another device that
 * synced in), so the watch never takes it for finished. Not for the tour's practice workout
 * (the real one is only set aside), a saved workout's editor, or one logged into the past.
 */
export function leftUnsaved (prev, next, { tour = false } = {}) {
  const A = prev?.active
  if (tour || !A || !A.id || A.editingWorkoutId || A.backfill) return null
  if (next?.active?.id === A.id) return null
  if (Array.isArray(next?.workouts) && next.workouts.some(w => w && w.id === A.id)) return null
  return A.id
}

/**
 * What the watch takes from the app beyond its own settings: the app's language (the watch shows
 * its words in it, whatever the watch itself is set to), and whether a workout starts with the
 * weigh-in (Settings → During a workout) with the last body weight to start the crown from, and
 * whether it asks the daily check-in first (#1535).
 */
export function watchExtras (S, show = {}) {
  let lang = 'en'
  try { lang = baseLang(getLang()) || 'en' } catch { lang = 'en' }
  const bw = Array.isArray(S?.bodyweight) && S.bodyweight.length ? S.bodyweight[S.bodyweight.length - 1] : null
  return {
    lang,
    weighIn: S?.weighIn !== false,
    // the Overview's "Add note" button: an older phone never says so, and the watch shows no button then
    workoutNote: true,
    ...(bw && num(bw.w) ? { lastBw: num(bw.w) } : {}),
    // the effort scale the profile logs ('rpe' or 'rir'): the watch's set page offers it then
    ...(EFFORT[effortOf(S)] ? { effort: effortOf(S) } : {}),
    // Settings → Workout → Daily check-in → "Ask on the watch too" (#1535): a workout started at the
    // wrist asks first, unless `checkinDay` (the newest day answered, the phone's date) is today.
    ...(watchCheckinOn(S) ? { checkin: true, ...(lastFormDay(S) ? { checkinDay: lastFormDay(S) } : {}) } : {}),
    // Settings → Workout → "Timed holds start by themselves": the watch's holds count in after a rest too.
    ...(S?.autoHolds === true ? { autoHolds: true } : {}),
    // The age for the watch's heart-rate zones (10 to 100 like live-tiles hrZone), only with zones on.
    ...(show?.zones !== false && ageOk(S?.birthYear) ? { birthYear: Math.round(Number(S.birthYear)) } : {}),
    // The accent the app wears, as the dark theme draws it, and the ink on it: the watch wears it too.
    ...watchAccent(S),
  }
}

function ageOk (y) {
  const age = new Date().getFullYear() - Math.round(Number(y))
  return age >= 10 && age <= 100
}

/** The app's accent for the watch's black screen: a preset as is, the user's own colour made readable on black. */
export function watchAccent (S) {
  try {
    const v = accentValue(S)
    const own = customAccentVars(v, 'dark')
    const pair = accentPair(v)
    return { accent: own ? own['--acc'] : pair.accent, onAccent: own ? own['--on-acc'] : pair.ink }
  } catch { return {} }
}

/**
 * The week streak for the watch's Tile and complication (Wear OS; the Apple Watch ignores it):
 * weeks in a row, and whether this week has a workout yet (lib/streak.js).
 */
export function streakFor (S, today = todayISO()) {
  try {
    const st = streakInfo(S, today)
    return { weeks: st.current, thisWeekDone: !!st.thisWeekDone }
  } catch { return { weeks: 0, thisWeekDone: false } }
}

export async function startWatchSync ({ useStore, useUI }) {
  const p = await watchPlugin()
  if (!p) return () => {}
  // Only the iPhone's WatchConnectivity stores text as UTF-16; Android sends UTF-8 as it is.
  return runLink(p, { useStore, useUI }, { garmin: true, ascii: (await nativePlatform()) === 'ios' })
}

// Links besides the phone's own WatchBridge, with the same calls (lib/watch-relay.js). Their
// events are drained with the native queue's.
const extraLinks = new Set()

/**
 * Runs the sync below over another link than the native one: `plugin` answers WatchBridge's calls
 * (status, sendSnapshot, drain, ack, addListener). `health: false` for a watch that has no Apple
 * Health, `clips: false` for one that gets no animations. Returns the stop.
 */
export async function startLinkSync (plugin, { useStore, useUI }, opts = {}) {
  const p = { WatchBridge: plugin }
  extraLinks.add(p)
  let stop = () => {}
  try { stop = await runLink(p, { useStore, useUI }, opts) } catch { /* the link failed to start: nothing runs */ }
  return () => { extraLinks.delete(p); stop() }
}

async function runLink (p, { useStore, useUI }, { health = true, clips: withClips = true, garmin: withGarmin = false, ascii = false } = {}) {
  getStateRef = () => useStore.getState()
  uiRef = useUI
  // `sentAt`: when the last snapshot went, for the next change to go at once (sendSoon).
  let lastSent = null, lastClips = null, tm = null, sentAt = 0
  // The routines file: made once per ready list, sent once per change (lastRoutines).
  // `routinesAt`: when it went; `retriedAt`: the watch's report that last had it sent again.
  let fileOf = null, file = null, lastRoutines = null, routinesAt = 0, retriedAt = null
  // The ready sessions only change with the plan, the log or the day: built again only then.
  let readyKey = null, ready = null
  const readyFor = S => {
    const key = [S.routines, S.week, S.dayPlan, S.workouts, S.exWeights, S.unit, todayISO()]
    if (!readyKey || key.some((v, i) => v !== readyKey[i])) {
      readyKey = key
      try { ready = buildReady(S) } catch { ready = null }
    }
    return ready
  }
  // Whether a watch with the app is there: asked at start and when the app comes back, not on every
  // change. Without one nothing below runs at all: no snapshot, no clips, no bridge call per tick.
  // The phone's own link can also reach a Garmin (status `garmin`, docs/GARMIN.md): that watch gets
  // the cut-down snapshot (lib/garmin-snapshot.js) alongside, made here so Java and Swift don't.
  let linked = false, garmin = false
  // A Garmin's `acked` list is short (GARMIN_ACKED_MAX, its messages are small), and a workout
  // logged with the phone away comes back as dozens of events within a second or two. The ids
  // applied since the last snapshot wait here and are named oldest first, a list per snapshot,
  // or the first ones would only be named after the watch sent them a second time a minute later.
  let unnamed = []
  const onAcked = (ids = []) => {
    if (garmin && Array.isArray(ids)) unnamed = [...unnamed.filter(id => !ids.includes(id)), ...ids].slice(-ACKED_MAX)
    // Sent again even when nothing differs: an event that came a second time means the watch never
    // got the snapshot that named it (the link dropped it), and the same one again is what it needs.
    lastSent = null
    schedule()
  }
  const checkLink = async () => {
    const was = linked
    try { const st = await p.WatchBridge.status(); linked = !!(st && st.paired && st.installed); garmin = withGarmin && linked && !!st.garmin } catch { linked = false; garmin = false }
    if (withGarmin) writeGarminLink(garmin)
    // A watch that is new here (the app just installed on it, or reinstalled): it has nothing yet,
    // so the snapshot goes again even when it is the same as the last one sent.
    if (linked && !was) { lastSent = null; lastRoutines = null }
    return linked
  }
  await checkLink()
  // Apple Health on the watch follows the phone's own Apple Health switch (Settings → Data).
  let healthOn = false, offHealth = () => {}
  if (health) try {
    const hs = await import('./health-sync.js')
    healthOn = !!(await hs.loadHealth())?.on
    offHealth = hs.onHealthChange(h => { if (!!h?.on !== healthOn) { healthOn = !!h?.on; schedule() } })
  } catch { /* no Apple Health here: the watch measures nothing */ }
  const send = async () => {
    tm = null
    if (useStore.getState().tourSandbox) return
    // Not before the store has its copy: an empty one would tell the watch its workout is over.
    if (!linked || !storeReady()) return
    try {
      const S = useStore.getState().S
      // Settings → Modules: the Watch module off pauses the watch the same way as its own switch.
      const prefs = isOn(S, 'watch') ? readWatchPrefs() : { ...readWatchPrefs(), enabled: false }
      // Settings → Apple Watch: off, the watch is told there is nothing (no workout, nothing ready).
      const snap = prefs.enabled
        ? buildSnapshot(S, { timer: watchRestTimer(useUI.getState().timer), ready: readyFor(S), activeAt: phoneActiveAt(S.active), restAt: restAtFor(S.active?.id) })
        : { v: SNAPSHOT_VERSION, unit: S.unit === 'lb' ? 'lb' : 'kg', active: null, ready: null }
      // The phone's clock as it made this: each watch works out how far off its own clock is.
      snap.now = Date.now()
      // Every routine goes as a file; the snapshot's own (fitted) list stays for a watch that has no file yet.
      if (snap.ready !== fileOf) { fileOf = snap.ready; file = routinesFile(snap.ready) }
      if (file) snap.routinesHash = file.hash
      // What Settings → Apple Watch compares with the watch's report: today's routines and the others.
      const count = file ? (snap.ready.today?.routineIds?.length || 0) + snap.ready.others.length : 0
      noteRoutinesSent(file ? { hash: file.hash, count } : null)
      // Apple Health on the watch pauses with the Health module, as the phone's own sync does.
      const hOn = healthOn && isOn(S, 'health')
      snap.settings = { ...settingsForWatch(prefs, hOn), ...watchExtras(S, prefs.show), forgotten: forgottenForWatch(readForgottenPrefs(), gymReminderOn()) }
      // Forgotten workouts: the phone left the gym during this workout (the watch asks at once).
      if (snap.active?.id) {
        const f = readForgottenState(snap.active.id)
        if (f.leftAt) snap.active.leftGymAt = f.leftAt
      }
      if (prefs.enabled && isOn(S, 'motivation')) snap.streak = streakFor(S)
      // Discarded here: the watch drops its Apple Health workout instead of saving it (#776).
      const discarded = discardedFor(Date.now(), S)
      if (discarded.length) snap.discarded = discarded
      // The events applied here lately: the watch's outbox lets go of them, and its own copy of a
      // set it ticked gives way to the phone's from then on (an untick or edit here sticks).
      const acked = ackedIds()
      if (acked.length) snap.acked = acked
      // With Apple Health on: the deleted workouts, so the watch removes the copies it saved. The
      // discarded ones too: a copy saved before the watch heard (it was away, or ended the workout
      // itself as forgotten) is taken out once it does.
      if (hOn) {
        const gone = [...healthGoneFor(S), ...discarded.map(id => 'opengym-w-' + id).reverse()]
        if (gone.length) snap.healthGone = [...new Set(gone)]
      }
      const fit = JSON.stringify(fitSnapshot(snap, SNAPSHOT_MAX_BYTES, ascii ? iosBytes : undefined))
      const json = ascii ? asciiJson(fit) : fit
      // With the Watch module (or the watch's own switch) off this is the empty snapshot, so the
      // Garmin pauses with the others.
      const naming = garmin && unnamed.length > GARMIN_ACKED_MAX ? unnamed.slice(0, GARMIN_ACKED_MAX) : null
      const g = garmin ? JSON.stringify(garminSnapshot(naming ? { ...snap, acked: naming } : snap)) : null
      const sent = g ? json + '\n' + g : json
      // `now` changes every time: not a change worth sending by itself.
      const same = sent.replace(/"now":\d+,?/g, '')
      if (same !== lastSent) {
        sentAt = Date.now()
        const r = await p.WatchBridge.sendSnapshot(g ? { json, garmin: g } : { json })
        if (r && r.sent) lastSent = same
        // The next list of ids goes with the next snapshot (the newest ones are in every one).
        unnamed = naming ? unnamed.filter(id => !naming.includes(id)) : []
        if (unnamed.length) schedule()
      }
      // The watch reports another file than the one sent, minutes after it went: lost on the way (a
      // transfer the system gave up on) or not kept there. It goes again, once per report, so a
      // watch that cannot keep it is not sent it with every set.
      const ws = readWatchStatus()
      if (lastRoutines && typeof ws?.routinesHash === 'string' && ws.routinesHash !== lastRoutines &&
        ws.at > routinesAt + ROUTINES_GRACE_MS && ws.at !== retriedAt) { retriedAt = ws.at; lastRoutines = null }
      // Held here: a send that overlaps this one may replace `file` while this upload is on its way.
      const f = file
      if (f && f.hash !== lastRoutines) {
        // An older or F-Droid build has no such call: the snapshot's list is all it gets.
        try { const r = await p.WatchBridge.sendRoutines?.({ json: f.json, hash: f.hash }); if (r?.sent) { lastRoutines = f.hash; routinesAt = Date.now() } } catch { /* tried again with the next snapshot */ }
      }
      // The workout's animations, once per workout and exercise (the native side remembers).
      // Not with the watch's Animation switch off: nothing on the watch would draw them (Wear OS hides them too).
      const clips = prefs.enabled && withClips && prefs.show.clip !== false ? clipsFor(S) : []
      const key = S.active ? S.active.id + '|' + clips.map(c => c.exId + ':' + c.path + ':' + (c.still ?? '')).join(',') : ''
      if (clips.length && key !== lastClips) {
        await p.WatchBridge.sendClips({ wid: S.active.id, clips })
        lastClips = key
      } else if (!S.active && lastClips) {
        // The workout is over: animations still on their way to the watch are not wanted any more.
        lastClips = null
        await p.WatchBridge.dropClips?.()
      }
    } catch { /* no watch, or not now: the next change tries again */ }
  }
  // The tour's practice workout (useStore enterTourSandbox) never reaches the watch.
  // A change goes at once (in the next turn, so a tick and the rest it starts go as one) when no
  // snapshot went in the last SEND_DEBOUNCE_MS; inside that, once at its end. A tick on the phone
  // used to wait 400 ms every time, which is what "the watch lags behind" was partly made of (#882).
  const schedule = () => {
    if (!linked || useStore.getState().tourSandbox) return
    if (tm) return
    // (a clock set back since the last one counts as long ago, or nothing would go for a day)
    const since = Date.now() - sentAt
    const wait = since >= 0 && since < SEND_DEBOUNCE_MS ? SEND_DEBOUNCE_MS - since : 0
    tm = setTimeout(send, wait)
  }
  // The app is going to the background or being locked: what waits goes now, not on the next
  // open (a Finish followed at once by the lock button).
  const flush = () => { if (!tm) return; clearTimeout(tm); tm = null; send() }
  let givingIds = false
  const offAppearance = onSystemAppearanceChange(() => {
    if (appearanceSetting(useStore.getState().S) === 'system') schedule()
  })
  const offStore = useStore.subscribe((s, prev) => {
    // Boot done: what the watch sent meanwhile is applied now, and the watch hears the real state.
    if (s.ready && !prev.ready) { drainWatchEvents(); schedule() }
    if (s.S === prev.S) return
    // Not while the store boots (its first copy replaces an empty one).
    if (s.ready !== false && prev.ready !== false && !givingIds) {
      // The running workout changed here (a tick, an edit): the watch's idle clock starts again.
      // Ids given to its rows are nobody's edit.
      if (s.S?.active && s.S.active !== prev.S?.active && s.S.active.id === prev.S?.active?.id && !useStore.getState().tourSandbox) {
        notePhoneEdit(s.S.active.id)
        // A done set's numbers changed by hand here: stamped, so an older change from a watch
        // that arrives later does not undo it (setStamp).
        const edited = applyingWatch ? [] : editedDoneRows(prev.S.active, s.S.active)
        if (edited.length && typeof s.update === 'function') {
          const at = Date.now()
          givingIds = true
          try { s.update(x => { for (const [i, j] of edited) { const r = x.active?.entries?.[i]?.sets?.[j]; if (r) r.eat = Math.max(at, setStamp(r) + 1) } }, false) } catch { /* the tick's time stands */ } finally { givingIds = false }
        }
      }
      const gone = leftUnsaved(prev.S, s.S, { tour: !!(s.tourSandbox || prev.tourSandbox) })
      if (gone && !discardedFor().includes(gone)) markDiscarded(gone)
    }
    schedule()
    // The running workout ended or changed here: a start from the watch that waited for it applies now.
    if (prev.S?.active?.id && s.S?.active?.id !== prev.S.active.id) drainWatchEvents()
    // A workout started on the phone: the watch app opens with it (HealthKit's startWatchApp).
    if (linked && shouldOpenOnWatch(prev.S?.active, s.S?.active)) Promise.resolve().then(() => p.WatchBridge.openOnWatch({ type: plannedType(s.S.active.entries) || undefined })).catch(() => {})
    // Every row of the running workout gets its id before the watch hears of it (#1162), in a
    // change of its own that nobody counts as an edit. Not the tour's practice workout.
    const st = useStore.getState()
    if (!givingIds && st.ready !== false && !st.tourSandbox && needsSetIds(st.S?.active) && typeof st.update === 'function') {
      givingIds = true
      try { st.update(x => { ensureSetIds(x.active) }, false) } catch { /* the snapshot goes without ids */ } finally { givingIds = false }
    }
  })
  // The rest as the watch needs it changes when it starts, stops or is paused, not every second.
  const restOf = t => (t ? `${t.endsAt}|${!!t.paused}|${!!t.ready}` : '')
  const offUI = useUI.subscribe((s, prev) => {
    if (s.timer === prev.timer || restOf(s.timer) === restOf(prev.timer)) return
    // A change of the rest made here gets its time (a watch's event stamps its own: applyRestStep).
    const A = useStore.getState().S?.active
    if (A?.id && !useStore.getState().tourSandbox) noteRestChange(A.id, s.timer)
    schedule()
  })
  const offPrefs = onWatchPrefs(() => schedule())
  const offForgotten = onForgottenChange(() => schedule())
  ackListeners.add(onAcked)
  circuitListeners.add(schedule)
  // The watch speaks the app's language, not its own system's: told again when it changes (the
  // exercise names in the snapshot change with it too).
  let offLang = () => {}
  try { offLang = onLangChange(() => schedule()) } catch { /* a test without i18n */ }
  const sub = await p.WatchBridge.addListener('watchEvent', () => { drainWatchEvents() })
  // The link itself changed (the session finished activating after launch, a watch was paired, the
  // app was installed on it): asked again, and the snapshot sent when there is a watch now.
  // Sent again even when unchanged: a reinstalled watch app starts with nothing.
  const subLink = await Promise.resolve(p.WatchBridge.addListener('watchState', () => { checkLink().then(() => { lastSent = null; schedule() }) })).catch(() => null)
  const onVisible = () => {
    if (document.visibilityState !== 'visible') { flush(); return }
    // The app in front with a workout running counts as using it, for the watch's idle clock.
    notePhoneOpen(useStore.getState().S?.active?.id)
    drainWatchEvents()
    checkLink().then(() => schedule())
  }
  document.addEventListener('visibilitychange', onVisible)
  // Asked once more now that the listeners are there: the link may have come up (watchState) while
  // the first answer above was on its way, and that event had no one to hear it. Without this the
  // watch heard nothing until the app went to the background and came back.
  if (!linked) await checkLink()
  // A workout and a rest that came back with the app: the rows get their ids, and a rest restored
  // as it was is no new change (its stamp is on disk), one that differs is.
  {
    const st = useStore.getState()
    if (st.ready !== false && !st.tourSandbox && needsSetIds(st.S?.active) && typeof st.update === 'function') {
      givingIds = true
      try { st.update(x => { ensureSetIds(x.active) }, false) } catch { /* without ids */ } finally { givingIds = false }
    }
    if (st.S?.active?.id && !st.tourSandbox) noteRestChange(st.S.active.id, useUI.getState().timer)
  }
  schedule()
  drainWatchEvents()
  return () => { ackListeners.delete(onAcked); circuitListeners.delete(schedule); offStore(); offAppearance(); offUI(); offPrefs(); offForgotten(); offHealth(); offLang(); sub?.remove?.(); subLink?.remove?.(); document.removeEventListener('visibilitychange', onVisible); clearTimeout(tm) }
}

// Test seams.
export function _setWatchPluginForTest (plugin, getState) { pluginP = Promise.resolve(plugin ? { WatchBridge: plugin } : null); getStateRef = getState || null }
export function _resetWatchSync () { resetWatchEvents(); uiRef = null; extraLinks.clear(); ackListeners.clear(); pluginP = null; getStateRef = null; draining = null; drainAgain = false; clearTimeout(rerunTm); rerunTm = null }

/**
 * Writes `fields` (heart rate) onto one set: in the running session when it is that workout, else in
 * the saved workout of that id, which is then stamped as edited so the next sync keeps the change
 * (lib/sync-merge.js: of two copies of a workout the one edited last wins). Only these optional
 * fields are ever added; nothing is removed or renamed.
 */
export function patchSetIn (s, { wid, exId, entryIdx, setIdx, side = null, sid = null }, fields, stamp, { ifNewer = null, recount = null } = {}) {
  // One side of a per-side set: that side takes the numbers and the tick, the row's own w/r/done
  // follow from both sides (lib/workout-model.js syncSideAggregate).
  const write = (set, given) => {
    // A weight from the watch is in the exercise's own unit (#657), the one it was sent in.
    const f = given.w != null ? { ...given, w: storedWeight(s, exId, given.w, side && isSideSet(set) ? set.sides[side]?.w : set.w) } : given
    // A warm-up whose numbers the watch changed is set by hand, as on the phone (#525).
    const cur = side && isSideSet(set) ? set.sides[side] || {} : set
    if (isWarmupRow(set) && ((f.w != null && f.w !== cur.w) || (f.r != null && f.r !== cur.r))) set.edited = true
    if (side && isSideSet(set)) {
      const { w, r, done, rpe, rir, ...rest } = f
      const one = { ...set.sides[side] }
      if (w != null) one.w = w
      if (r != null) one.r = r
      if (done) one.done = true
      // a side's effort is that side's (the row's follows from both, as on the phone)
      if (rpe != null) one.rpe = rpe
      if (rir != null) one.rir = rir
      set.sides = { ...set.sides, [side]: one }
      const agg = syncSideAggregate(set)
      for (const k of Object.keys(set)) if (!(k in agg)) delete set[k]
      Object.assign(set, agg, rest)
    } else Object.assign(set, f)
  }
  const find = w => {
    if (!w || !Array.isArray(w.entries)) return null
    // By the set's own id when the watch sent one (#1162): that row wherever it is, or none.
    if (sidOk(sid)) { const hit = rowBySid(w, sid); return hit ? w.entries[hit[0]].sets[hit[1]] : null }
    const i = w.entries[entryIdx] && w.entries[entryIdx].id === exId ? entryIdx : w.entries.findIndex(e => e && e.id === exId)
    return i >= 0 ? w.entries[i].sets?.[setIdx] || null : null
  }
  if (s.active && s.active.id === wid) {
    const set = find(s.active)
    if (set) write(set, fields)
    return !!set
  }
  const w = (s.workouts || []).find(x => x && x.id === wid)
  // A set the watch logged after the phone saved the workout, of an exercise the phone had left
  // without a set done (so not in what it saved), or past its last row: it gets its place there.
  const set = find(w) || (w && Array.isArray(w.entries) && fields.done && exId != null && Number.isInteger(setIdx) && setIdx >= 0 && setIdx < 100 ? lateRow(w, exId, setIdx, sidOk(sid) ? sid : null) : null)
  if (!set) return false
  // Two changes of the same set: the later one wins (a tick from the watch older than an edit
  // made on the phone since keeps the phone's numbers; its heart rate still lands).
  let f = fields
  if (ifNewer != null && set.done && setStamp(set) > ifNewer) {
    f = {}
    if (fields.hr) f.hr = fields.hr
    if (fields.restHr) f.restHr = fields.restHr
    // the watch's effort still lands on a set that has none
    if (set.rpe == null && set.rir == null) Object.assign(f, effortFrom(fields))
    if (!Object.keys(f).length) return false
  }
  const before = JSON.stringify(set)
  write(set, f)
  // The same event again (the queue handed it over twice): nothing new, so the saved workout is
  // not stamped as edited now, which would let it win over a later edit made on another device.
  if (JSON.stringify(set) === before) return true
  if (recount) recount(w)
  if (stamp) stamp(w)
  return true
}

/**
 * The running workout gets the row a set from the watch names when it has none: the rows up to
 * `setIdx` in its exercise (each like the last one there, not done), and the exercise itself, at
 * the end, when the workout does not have it (`build(exId)` makes it as adding it by hand would;
 * null for an exercise this phone does not know). With `fields`, the set is written into the row
 * in the same change. Returns whether the row is there now.
 */
export function ensureWatchSet (s, where, build, fields = null, stamp = null, opts = {}) {
  const { exId, setIdx } = where || {}
  const A = s?.active
  if (!A || !Array.isArray(A.entries) || A.editingWorkoutId || exId == null || !Number.isInteger(setIdx) || setIdx < 0 || setIdx >= 100) return false
  // The exercise at the event's place when it is that one (the same exercise can be in twice).
  let e = A.entries[where.entryIdx]?.id === exId ? A.entries[where.entryIdx] : A.entries.find(x => x && x.id === exId)
  if (!e) {
    let made = null
    try { made = build ? build(exId) : null } catch { made = null }
    if (!made || typeof made !== 'object') return false
    e = { ...made, id: exId, sets: Array.isArray(made.sets) ? made.sets : [] }
    A.entries.push(e)
  }
  if (!Array.isArray(e.sets)) e.sets = []
  // A set named by an id this workout has no row for (#1162): a row of its own at the end of the
  // exercise, with that id, never a place another set holds now.
  if (sidOk(where.sid)) {
    if (!rowBySid(A, where.sid)) {
      if (e.sets.length >= 100) return false
      while (e.sets.length < setIdx) e.sets.push(rowLike(e.sets[e.sets.length - 1]))
      e.sets.push({ ...rowLike(e.sets[e.sets.length - 1]), sid: where.sid })
    }
  } else while (e.sets.length <= setIdx) e.sets.push(rowLike(e.sets[e.sets.length - 1]))
  // The set itself, when given: written as a set from the watch is anywhere else (patchSetIn).
  if (fields) patchSetIn(s, { ...where, wid: A.id }, fields, stamp, opts)
  return true
}

// One more row after `l`, as the workout screen's "add set" makes one: the same plan, not done,
// nothing of what was logged on `l` (its time, heart rate, effort, note).
function rowLike (l) {
  if (!l) return { w: null, r: null, done: false }
  if (l.min != null) return { min: l.min, ...(l.speed != null ? { speed: l.speed } : {}), done: false }
  if (isSideSet(l)) {
    const side = v => ({ w: v?.w ?? null, r: v?.r ?? null, done: false })
    return { w: l.w ?? null, r: l.r ?? null, done: false, sides: { L: side(l.sides.L), R: side(l.sides.R) } }
  }
  return { w: l.w ?? null, r: l.r ?? null, ...(l.sec != null ? { sec: l.sec } : {}), done: false }
}

/** The row for set `setIdx` of `exId` in saved workout `w`, made with its entry when missing. */
function lateRow (w, exId, setIdx, sid = null) {
  let e = w.entries.find(x => x && x.id === exId)
  if (!e) { e = { id: exId, sets: [], topW: null, target: null }; w.entries.push(e) }
  if (!Array.isArray(e.sets)) e.sets = []
  // A set with an id that is not there gets its own place: its position when that is past the last
  // row, else a row at the end, never a place another set holds.
  if (sid && e.sets.length > setIdx) { e.sets.push({ w: null, r: null, done: false, sid }); return e.sets[e.sets.length - 1] }
  if (sid) { while (e.sets.length < setIdx) e.sets.push({ w: null, r: null, done: false }); e.sets.push({ w: null, r: null, done: false, sid }); return e.sets[setIdx] }
  while (e.sets.length <= setIdx) e.sets.push({ w: null, r: null, done: false })
  return e.sets[setIdx]
}

/** Whether a watch is paired and has the app, for Settings → Apple Watch. */
/**
 * Settings → Garmin (views/GarminSettings.jsx): the native Garmin calls of WatchBridge
 * (garminStatus, garminPick, garminStore; docs/GARMIN.md). No phone app, or a build without them:
 * null.
 */
export async function garminCall (name, args = {}) {
  if (!['garminStatus', 'garminPick', 'garminStore'].includes(name)) return null
  const p = await watchPlugin()
  if (!p) return null
  try { return (await p.WatchBridge[name](args)) || null } catch { return null }
}

/**
 * The Wear OS link by itself, for Settings → Wear OS watch (views/WearSettings.jsx, lib/wear-view.js):
 * { supported, paired, installed, reachable, watches }. A phone app from before the plugin said it
 * that way answers with the plain fields, which are the same thing where there is no Garmin.
 */
export async function wearStatus () {
  const none = { supported: false, paired: false, installed: false, reachable: false, watches: [] }
  const p = await watchPlugin()
  if (!p) return none
  try {
    const st = await p.WatchBridge.status()
    const w = st?.wear && typeof st.wear === 'object' ? st.wear : (st?.garmin ? null : st)
    if (!w) return none
    return { supported: !!w.supported, paired: !!w.paired, installed: !!w.installed, reachable: !!w.reachable, watches: Array.isArray(w.watches) ? w.watches : [] }
  } catch { return none }
}

export async function watchStatus () {
  const p = await watchPlugin()
  if (!p) return { supported: false, paired: false, installed: false }
  try {
    const st = await p.WatchBridge.status()
    // `activated` false: the link is still starting (right after launch), paired/installed not known yet.
    // `reachable`: the watch app is there right now (open, or running its workout session).
    return { supported: true, paired: !!st?.paired, installed: !!st?.installed, activated: st?.activated !== false, reachable: !!st?.reachable, ...(st?.wear && { wear: st.wear }) }
  } catch { return { supported: true, paired: false, installed: false } }
}

/** A round trip to the watch app: { ok, ms }. Only for the Devices sheet and the workout's link check. */
export async function pingWatch () {
  const p = await watchPlugin()
  try { return (await p?.WatchBridge.ping?.()) || { ok: false } } catch { return { ok: false } }
}

/** The Zepp relay's link, when one runs: { linked, reachable }, else null. */
export async function relayStatus () {
  for (const p of extraLinks) {
    try { const st = await p.WatchBridge.status(); if (st?.paired) return { linked: true, reachable: !!st.reachable } } catch { /* not now */ }
  }
  return null
}

/** The store's state, for the Devices sheet's live signals. */
export const watchState = () => getStateRef?.() ?? null

export { uiRef, startedOnWatch, rowLike }
