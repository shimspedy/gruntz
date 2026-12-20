import { hasGruntzPro, refreshGruntzAccess, setGruntzBillingAccount } from '../lib/gruntz-pro.js'
import { api, setRemoteAuth } from '../lib/api.js'
import { t } from '../lib/i18n.js'
import { migrateExerciseAppearance } from '../lib/exercise-appearance.js'
import { registerCustom, healCustomEx } from '../lib/exercises.js'
import { OPERATOR_API } from '../lib/operator-api.js'
import { stateJson } from '../lib/state-json.js'
import { MOBILE, initReminderSync, nativeSave, onAppActive, syncReminder, writeJsonFile } from '../lib/mobile.js'
import { initHealthSync, syncHealth, readHealth } from '../lib/health-sync.js'
import { refillIfComplete } from '../lib/rotation.js'
import { liftLegacy } from '../lib/sync-legacy.js'
import { mergeStates, highestStamp, inUnitOf } from '../lib/sync-merge.js'
import { settleMedia, loadPending } from '../lib/media-owed.js'
import { keptHashes } from '../lib/media-refs.js'
import { syncFingerprint } from '../lib/sync-changes.js'
import { appBase } from '../lib/app-base.js'
import { forgetRemote } from '../lib/remote.js'
import { reloadCfAccess } from '../lib/cf-access.js'
import { initCoachSchedule } from '../lib/coach-schedule.js'
import { sanitizeAccent } from '../lib/accent.js'
import { registerExerciseAliases } from '../lib/exercise-aliases.js'
import { KEY, SYNC_KEY, WID_KEY, WID_OWNER_KEY, DIRTY_KEY, LEGACY_KEY, SYNCED_AT_KEY, SYNCED_FP_KEY, ADOPT_KEY,
  logoutOwed, MIRROR_OWNER_FILE, CHECK_MIN_MS, POLL_MS, DEF, clone, restartedState, loadState, hasData,
  workoutShape } from './store-state.js'
import { cloudSync } from './cloud-sync.js'
import { accountCopies } from './account-copies.js'

// Each store owns its timers, in-flight transfers and current account. The actions and
// account backup helpers below share these handles only for the lifetime of this store.
export function storeRuntime(set, get) {
  const runtime = {}
  runtime.pushTm = null
  let saveTm = null
  let toldTooLarge = false
  let toldNoRoom = false   // the save itself was refused — said once per streak, like the above
  runtime.pushing = null       // the PUT in flight, so a second push waits for it instead of racing it
  runtime.pushAgain = false    // a push asked for while one was in flight — run once more after it
  runtime.pulling = null       // the GET in flight, so two resume signals make one request
  runtime.configFetch = null   // the /api/config in flight, so two callers make one request
  runtime.pushPending = false  // a change made before boot's pull — pushed once boot is through
  runtime.forceNext = false    // the next push replaces the server copy outright (reset)
  // A backup import's replace: pushed against the revision the import's check read (importRead),
  // so a change another device synced while the confirm was open is merged in, not wiped.
  runtime.replaceRev = null
  runtime.importRead = null    // what importConflict last read: { uid, state, rev }
  runtime.lastCheck = 0
  let pollTm = null
  runtime.offlineChanges = false   // a push failed for lack of network — the next one that lands says so
  runtime.backupTm = null      // phone: the auto-backup after workout media changed, on its debounce
  runtime.adoptHold = false    // a sign-in's adoption has not decided yet: no pull, no push (ADOPT_KEY)
  runtime.adopting = null      // the adoptProfile in flight
  runtime.rejoined = false     // the account signing in is the one this copy already belongs to (setUser)
  runtime.pairedBase = MOBILE ? OPERATOR_API || null : null    // mobile build: the address of the paired server, while there is one
  runtime.fpOf = null          // the copy the stored fingerprint was last taken of (confirmed)
  runtime.keeping = null       // phone: the file write of what keepForPrevious set aside, until it lands
  let mirrorQ = Promise.resolve()   // phone: the file mirror's writes, one after the other (saveMirror)
  // The write of the saved copy this tab last read or made, and whose copy it was (joinSaved).
  let seenWid = (() => { try { return localStorage.getItem(WID_KEY) } catch { return null } })()
  // The tour's practice workout (components/Tour.jsx): while it runs the store shows a copy with a
  // sample session in it, and nothing of that copy is written anywhere: not to storage, not to the
  // phone's file, not to the server. `real` is the copy it stands in for, untouched, and comes back
  // as it was. Syncing waits meanwhile (a pull landing in the copy would be lost with it).
  runtime.sandbox = null       // { real, owesPush }
  const live = () => (runtime.sandbox ? runtime.sandbox.real : get().S)
  runtime.seenOwner = (() => { try { return localStorage.getItem('gym_owner') } catch { return null } })()
  // Another tab signed in or out under this one (the gym_owner storage event below): what this
  // tab holds is no copy of the new owner's, so it writes nothing until it has taken that owner's
  // saved copy as it is (takeSaved).
  runtime.handedOver = false
  const staleUid = 'device-tab-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  // A copy that owes the server a change and was never written with a write id was last saved by
  // an app from before this one (v1.3.9), which stamped none of its settings, plan days or notes.
  // Noted now, before this app's first save writes a write id beside it.
  try {
    if (!seenWid && runtime.seenOwner && localStorage.getItem(DIRTY_KEY) === '1' && localStorage.getItem(KEY) && !localStorage.getItem(LEGACY_KEY)) {
      let fp = null
      try { fp = JSON.parse(localStorage.getItem(SYNCED_FP_KEY)) } catch { /* no fingerprint: the copy is kept aside instead */ }
      localStorage.setItem(LEGACY_KEY, JSON.stringify({ fp, owner: runtime.seenOwner }))
    }
  } catch { /* storage refused: the first sync merges it as before */ }
  const readLegacy = () => { try { return JSON.parse(localStorage.getItem(LEGACY_KEY)) || null } catch { return null } }
  const clearLegacy = () => { try { localStorage.removeItem(LEGACY_KEY) } catch { /* the next sync tries again */ } }

  const readAdopt = () => { try { return JSON.parse(localStorage.getItem(ADOPT_KEY)) || null } catch { return null } }
  const writeAdopt = v => { try { if (v) localStorage.setItem(ADOPT_KEY, JSON.stringify(v)); else localStorage.removeItem(ADOPT_KEY) } catch { /* the hold in memory still stands */ } }
  // The adoption owed by the account signed in now, if there is one.
  const adoptOwed = () => { const m = readAdopt(); const u = get()?.user; return m && u && m.uid === u.id ? m : null }
  // Sync held or not, and the screens told (`sync.held`, status 'held').
  const setHold = on => { runtime.adoptHold = on; if (get()?.sync) setSync({ held: on }) }
  // The question is answered: sync as usual from here.
  const releaseAdopt = () => { setHold(false); writeAdopt(null) }
  const readStoredSync = () => { try { return JSON.parse(localStorage.getItem(SYNC_KEY)) || null } catch { return null } }
  const storedOwed = () => { try { return localStorage.getItem(DIRTY_KEY) === '1' } catch { return false } }

  /* Where the copy in memory stands with the server: the revision it descends from (`base`, as
     { rev, ts }) and whether it owes the server a change (`owed`). Both belong to the copy, per
     tab. The marker and the dirty flag in localStorage are shared by every tab of the browser:
     a tab left open used to quote the revision ANOTHER tab had just synced, so the server saw a
     current baseRev, took the stale copy without a 409, and the workout logged in the other tab
     was gone (#283); and a tab that owed nothing read another tab's failed push as its own,
     merged where it should have adopted, and brought back what the other tab had just deleted.
     Every copy this store puts in place records where it stands; storage is only where a copy
     loaded fresh (a new tab, a reload) learns it, which is why persist writes them beside it.
     A copy set on the store directly, not through persist, has nothing recorded yet: it takes
     what storage says the first time it is asked, and keeps that. */
  const meta = new WeakMap()
  const metaOf = (S = get().S) => {
    let m = meta.get(S)
    if (!m) { m = { base: readStoredSync(), owed: storedOwed() }; meta.set(S, m) }
    return m
  }
  // The saved copy is not the one in memory: its last write was refused (storage full). The
  // marker and the dirty flag then must not describe the copy in memory, or a restart loads the
  // older saved copy as one in step with a newer revision, calls it synced, and its next push
  // (a conditional one that matches) deletes from the server everything it received meanwhile.
  // Until a write lands again the marker is left out (a restart merges, its first-sync path) and
  // the copy stays owed.
  runtime.storeLag = false
  const saveMarker = base => {
    try {
      if (!base || runtime.storeLag) { localStorage.removeItem(SYNC_KEY); return }
      const v = JSON.stringify(base)
      // Unchanged, it is not written again: other tabs react to this key moving (see below).
      if (localStorage.getItem(SYNC_KEY) !== v) localStorage.setItem(SYNC_KEY, v)
    } catch { /* storage refused — the copy in memory still knows */ }
  }
  const saveOwed = owed => { try { if (owed || runtime.storeLag) localStorage.setItem(DIRTY_KEY, '1'); else localStorage.removeItem(DIRTY_KEY) } catch { /* as above */ } }
  // `wid`: the write id of the server's document at that revision (api/server.js PUT /api/data):
  // the same `rev` after the server went back in time names a different document.
  const writeSync = (rev, ts, wid) => {
    const base = { rev, ts: ts || 0, ...(typeof wid === 'string' ? { wid } : {}) }
    meta.set(get().S, { ...metaOf(), base })
    saveMarker(base)
  }
  const dropSync = () => { meta.set(get().S, { ...metaOf(), base: null }); saveMarker(null) }
  const markOwed = owed => { meta.set(get().S, { ...metaOf(), owed }); saveOwed(owed) }
  // Whether anything here is still on its way to the server: a push that failed, one waiting in
  // the debounce or in flight, a change made while boot was pulling, or a copy changed since the
  // revision it descends from.
  const localChanged = (S = get().S) => { const { base } = metaOf(S); return !!base && (S._ts || 0) > (base.ts || 0) }
  // A sign-in whose question is still open (adoptHold, e.g. its GET failed) holds a copy that has
  // reached no server yet: with any data in it, it is owed, so a sign-out asks and keeps it aside
  // instead of wiping the guest's history and what was logged during the hold.
  const owesOwn = () => metaOf().owed || runtime.pushPending || runtime.pushTm !== null || !!runtime.pushing || localChanged()
  const owes = () => owesOwn() || (runtime.adoptHold && hasData(get().S))

  /* The connection as the screens show it (components/SyncBanner.jsx, Settings). The flags are set
     where each outcome is known; `status` is derived from them here, once, so no screen has to
     rank them:
       'local'   no server: a phone in local mode, a guest, nobody signed in
       'auth'    the server refuses this device (a 401), or the phone has lost its pairing
       'offline' the server could not be reached at all (no network, DNS, a timeout)
       'error'   it answered with a failure: 5xx, 403, 413, a page that is not Gruntz's
       'held'    signed in, but the question about this device's own entries is still open
       'pending' reachable, and a change is still waiting to reach it
       'ok'      this device holds what the server holds
     `pending`: a change is owed and the last attempt did not land. `lastSynced`: when this device
     and the server last held the same copy. `lastError`: { status, code } of the failure behind
     'auth', 'offline' or 'error' (status 0 without an HTTP answer). `server`: the base URL this
     device syncs with, or null on a phone that has none. */
  // 'held': a sign-in's question about this device's own entries is still open (adoptProfile), and
  // nothing syncs until it is answered — said after a failed connection, which is why it is held.
  const deviceOnly = (user = get()?.user) => !!user?.gruntz &&
    (user.deviceLocal || (MOBILE && !OPERATOR_API) || !hasGruntzPro(user.id))
  const prepareBilling = async user => {
    // Device accounts always restore locally before optional sync. The account gate refreshes
    // membership independently so a slow network never delays recovery of local entries.
    if(!user?.gruntz || user.deviceLocal) return
    try { await refreshGruntzAccess(user.id) } catch { /* unavailable: preserve the device copy */ }
  }
  const statusOf = (x, user) => deviceOnly(user) && !cloud.active(user) ? 'local' : x.auth ? 'auth' : !user ? 'local' : x.offline ? 'offline' : x.lastError ? 'error' : x.held ? 'held' : x.pending ? 'pending' : 'ok'
  const sameError = (a, b) => (a && b ? a.status === b.status && a.code === b.code : a === b)
  const setSync = patch => {
    const cur = get().sync
    const next = { ...cur, ...patch }
    next.status = statusOf(next, get().user)
    if (Object.keys(next).some(k => (k === 'lastError' ? !sameError(next[k], cur[k]) : next[k] !== cur[k]))) set({ sync: next })
  }
  const isNetworkError = e => e && e.status == null   // fetch itself failed, or gave up: no response at all
  // Cloudflare Access saying no is not the server refusing this device: the pairing is fine (#1529).
  const refused = e => (e?.status === 401 && e?.code !== 'cf-access') || e?.code === 'not-paired'
  // The server answered: whatever was wrong with the connection is over.
  const reached = (extra = {}) => setSync({ offline: false, auth: false, lastError: null, ...extra })
  // What a failed request says about the connection. A refused token and a phone without a
  // pairing are the same thing to the person holding it — the device has to be paired or signed
  // in again, and nothing on it is lost meanwhile.
  const failed = (e, extra = {}) => {
    const lastError = { status: e?.status ?? 0, code: e?.code || (e?.status === 401 ? 'auth' : isNetworkError(e) ? 'network' : 'http') }
    if (refused(e)) {
      if (get().user) {
        get().setUser(null)
        if (MOBILE) { setRemoteAuth(OPERATOR_API, null); void forgetRemote() }
      }
      setSync({ auth: true, offline: false, lastError, ...extra })
    }
    else if (isNetworkError(e)) setSync({ offline: true, lastError, ...extra })
    else setSync({ offline: false, lastError, ...extra })
  }
  // This device and the server hold the same copy: a push landed, a pull adopted, or a check found
  // that nothing moved on either side. The fingerprint is what signing out counts changes against.
  const confirmed = S => {
    const at = Date.now()
    try {
      localStorage.setItem(SYNCED_AT_KEY, String(at))
      if (runtime.fpOf !== S) { localStorage.setItem(SYNCED_FP_KEY, JSON.stringify(syncFingerprint(S))); runtime.fpOf = S }
    } catch { /* storage refused — only the count is lost */ }
    reached({ pending: false, lastSynced: at })
  }
  const readFingerprint = () => { try { return JSON.parse(localStorage.getItem(SYNCED_FP_KEY)) } catch { return null } }

  // The server this device syncs with: the paired address on a phone, the page's own origin and
  // subpath (#238) in a browser. null on a phone without one — local mode, or a pairing lost
  // under an earlier version, which kept no address.
  const serverBase = () => {
    if (get()?.user?.deviceLocal) return null
    if (MOBILE) return runtime.pairedBase
    try { return location.origin && location.origin !== 'null' ? location.origin + appBase().replace(/\/$/, '') : null } catch { return null }
  }

  /* GHSA-656w-p99j-x8hf. A request to the server belongs to the account and the server it was
     made for. One started for account A and answered after this device moved on (another
     account signed in, the session ended, another tab signed out, the phone paired elsewhere)
     used to land in whatever the store held by then: A's revision written as B's, A's server
     copy merged into B's and pushed again under B's session. So every sync request takes the
     session it starts in (`syncSession`) and every step after an await checks it is still the
     current one (`isCurrent`) before it touches the copy, the marker, the status or the stashes,
     or sends anything more; a stale answer is dropped. A new session (`newSession`) also drops
     the timers and the requests in flight the next account must not wait on or inherit. What A
     still owed is not lost by this: an account switch keeps it aside for A first
     (keepForPrevious), and a copy that stays A's (a session that ended) still owes it. */
  runtime.syncSession = { uid: null, server: null }
  // The requests in flight belong to the session that is over: nobody waits on them any more.
  const openSession = () => {
    runtime.syncSession = { uid: get()?.user?.id ?? null, server: serverBase() }
    runtime.pushing = null
    runtime.pushAgain = false
    runtime.pulling = null
    runtime.adopting = null
  }
  // The session of the account and server this device syncs with now. Every way to another
  // account starts one on its own (newSession: setUser, the owner changing in another tab, a new
  // pairing); one that changed the account some other way is caught here, the first time anyone
  // asks. Only what was in flight is let go then: what was armed since is the new account's.
  const currentSession = () => {
    if (runtime.syncSession.uid !== (get()?.user?.id ?? null) || runtime.syncSession.server !== serverBase()) openSession()
    return runtime.syncSession
  }
  const isCurrent = tok => tok === currentSession()
  // Another account, or another server: what was armed for the previous one goes too.
  const newSession = () => {
    cloud.cancel()
    openSession()
    clearTimeout(runtime.pushTm)
    runtime.pushTm = null
    runtime.pushPending = false
    runtime.forceNext = false
    runtime.replaceRev = null
    runtime.importRead = null
    runtime.lastCheck = 0
  }
  // The address a phone syncs with changed: what was in flight was for the previous server.
  const setPairedBase = base => {
    if (base === runtime.pairedBase) return
    runtime.pairedBase = base
    newSession()
  }

  initReminderSync(() => get().S)
  // A phone with its own Coach key runs its automatic reviews itself, while the app is open.
  initCoachSchedule(() => get())
  // What it reads back from the health hub (heart rate, weigh-ins) goes in as any change does.
  initHealthSync(() => get().S, fn => get().update(fn))

  // Mobile build: the file mirror, and beside it whose copy it is and which one (its `_ts`) —
  // restoreFromMirror takes the file back only for that account, and only while the two agree,
  // so a mirror write that failed, or a kill between the two writes, leaves a file that is never
  // taken. One write at a time, each of the copy in the store when its turn comes: a slow write
  // can never land after a later one.
  const saveMirror = () => (mirrorQ = mirrorQ.then(async () => {
    const S = live()
    let owner = null
    try { owner = localStorage.getItem('gym_owner') } catch { /* unknown — the file is then nobody's */ }
    await nativeSave(S)
    await writeJsonFile(MIRROR_OWNER_FILE, { owner, ts: S._ts || 0 })
  }).catch(() => {}))
  // Mobile build: mirror the state into a file in the app's data directory (survives WebView
  // storage eviction) and keep the native reminder schedule in step with the weekly plan.
  // `now` skips the wait and returns the write, for a copy that replaced the last one wholesale.
  const nativePersist = (now = false) => {
    clearTimeout(saveTm)
    saveTm = null
    const write = () => { saveTm = null; syncReminder(live()); syncHealth(live()).catch(() => {}); readHealth(live).catch(() => {}); return saveMirror() }
    if (now) return write()
    saveTm = setTimeout(write, 800)
    return null
  }

  // `_ts` is when this device last changed the data — it decides which copy wins on the next
  // pull (restoredStateFor). A copy merely adopted from the server or the file mirror keeps the
  // stamp it came with: re-stamping a read would make an unchanged copy look newer than a real
  // change made on another device, and push it over that change. A change is never stamped
  // before the revision it builds on: that stamp came from the clock of whichever device wrote
  // it, and with this clock behind, the change looked older than its own base — unchanged — and
  // a pull replaced it with the server's copy.
  /* Two tabs of one browser share the saved copy, and each writes its own copy over it whole. A
     change one tab saved and had not pushed (offline, the server down, a guest who never pushes)
     was gone as soon as the other tab saved anything, or the closed tab's finished workout was:
     no trace in storage, on the server or in the count of changes owed. And a second tab's pull
     wrote its `active: null` over the workout running in the first. So every write of the saved
     copy carries a write id (WID_KEY). A tab that finds another tab's write there joins that copy
     into its own first, the way two devices merge (joinSaved), and a tab told of one by the
     browser (the storage event below) takes it into memory straight away. The running workout
     belongs to the browser, not the tab: it is the saved copy's unless this change touched it. */
  const sameCopy = (a, b) => JSON.stringify({ ...a, _ts: 0 }) === JSON.stringify({ ...b, _ts: 0 })
  const readWid = () => { try { return localStorage.getItem(WID_KEY) } catch { return null } }
  const readOwner = () => { try { return localStorage.getItem('gym_owner') } catch { return null } }
  // The owner the saved copy was written under; null for a copy saved before this was recorded.
  const readWidOwner = () => { try { return localStorage.getItem(WID_OWNER_KEY) } catch { return null } }
  // The saved copy is the one this tab may join: written under the owner this tab holds. QA
  // 2026-10-06: a sign-out (or another account signing in) wrote its wiped copy while the owner
  // key still named the previous account, a second tab joined its whole in-memory copy into it,
  // and the next guest, or the next profile created there, got the previous account's history.
  const savedIsMine = () => {
    if (readOwner() !== runtime.seenOwner) return false
    const tag = readWidOwner()
    return tag === null || tag === (runtime.seenOwner || '')
  }
  const readSaved = () => {
    try { const raw = localStorage.getItem(KEY); return raw ? Object.assign(clone(DEF), JSON.parse(raw)) : null } catch { return null }
  }
  // Another tab's copy joined into `mine`; `touched` when this change set the running workout.
  const joinTabs = (mine, theirs, touched) => {
    const merged = Object.assign(clone(DEF), mergeStates(mine, theirs))
    merged.active = touched ? carryActive(mine, merged) : carryActive(theirs, merged)
    return merged
  }
  // `S` with what another tab saved since this one last read or wrote the copy; null when there is
  // nothing to join (the same write, no saved copy, or a copy another account's sign-in replaced).
  const joinSaved = (S, prev) => {
    if (readWid() === seenWid || !savedIsMine()) return null
    const theirs = readSaved()
    if (!theirs) return null
    const touched = JSON.stringify(prev?.active ?? null) !== JSON.stringify(S?.active ?? null)
    const merged = joinTabs(S, theirs, touched)
    return sameCopy(merged, S) ? null : merged
  }

  // A tab whose owner changed under it (another tab signed in or out) does not write: its copy is
  // not the new owner's, and written, it went into that owner's copy, settings and all, and on to
  // the server (QA 2026-10-06). Once the new owner's copy is saved it takes that copy as it is.
  // What it was asked to save was made on the empty copy it holds meanwhile, never on the previous
  // owner's: that small change is kept aside, as "Keep profile as is" keeps a device's copy.
  const refuseStale = S => {
    if (!runtime.handedOver) return false
    takeSaved()
    clearTimeout(runtime.pushTm)
    runtime.pushTm = null
    if (hasData(S)) keepAside(S, t('This device, before signing in'), staleUid).catch(() => {})
    return true
  }
  const persist = (S, push = true, stamp = true) => {
    if (runtime.sandbox) { set({ S }); return }
    if (refuseStale(S)) return
    const { base, owed } = metaOf()   // the copy being replaced; the new one stands where it stood
    const joined = joinSaved(S, get()?.S)
    if (joined) S = joined
    // A join holds another tab's changes, which this copy then owes the server too.
    if (stamp || joined) S._ts = Math.max(Date.now(), (base?.ts || 0) + 1, Number(S._ts) || 0)
    // Every copy that enters the store — an edit, a pull, an adoption, a restored backup — has its
    // custom exercises marked as such (#378): one stored without the flag by an older plan import
    // goes out with it on the next push, without a stamp of its own (healCustomEx).
    migrateExerciseAppearance(S)
    S.customEx = healCustomEx(S.customEx)
    registerCustom(S.customEx)
    registerExerciseAliases(S.exAliases, S.exShownName)
    // A refused write used to take the change with it — Finish looked like it simply did
    // nothing. The copy is kept in memory either way and marked as owed to the server, so a
    // signed-in device still gets it there; and it is said out loud once, because a change that
    // is not on the device is the one thing the screen cannot show on its own.
    let saved = true
    try {
      // The marker goes first: a tab that loads the copy in between gets an older base than the
      // copy's, which costs one merge at worst — never a newer one, which would lose data.
      saveMarker(base)
      localStorage.setItem(KEY, stateJson(S))
      localStorage.setItem(WID_OWNER_KEY, runtime.seenOwner || '')
      const wid = Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
      localStorage.setItem(WID_KEY, wid)
      seenWid = wid
      runtime.seenOwner = readOwner()
      toldNoRoom = false
      if (runtime.storeLag) { runtime.storeLag = false; saveMarker(base) }   // the saved copy is this one again
    } catch (e) {
      saved = false
      runtime.storeLag = true
      try { localStorage.removeItem(SYNC_KEY) } catch { /* nothing to take back */ }
      if (!toldNoRoom) {
        toldNoRoom = true
        import('./useUI.js')
          .then(({ useUI }) => useUI.getState().toast(t('This device is out of storage: the change is not saved on it. Signed in, it still goes to the server.')))
          .catch(() => {})
      }
    }
    meta.set(S, { base, owed: owed || !saved || (!!joined && storedOwed()) })
    if (!saved) saveOwed(true)
    // The running workout moved (a set ticked, added or removed, a workout started or finished): on
    // a phone it goes to the file at once rather than after the usual wait. localStorage alone is
    // not enough there: the WebView writes it to disk on its own schedule, and an app killed within
    // that moment (or iOS ending it in the background before the page's timers run again) lost the
    // last set. A value typed into a set is not a move: it waits like any change (#1089).
    const workoutMoved = MOBILE && workoutShape(get()?.S?.active) !== workoutShape(S.active)
    set({ S })
    // A copy that replaces the last one wholesale and keeps an older stamp — adopted from the
    // server — goes to the file at once. Until it does, the file holds the copy it replaced,
    // which looks newer, and a start in between would take that one back (restoreFromMirror).
    if (MOBILE) nativePersist(!stamp || workoutMoved)
    if (push && deviceOnly()) {
      // Retain the merge marker even with sync disabled or a lapsed subscription.
      markOwed(true)
      cloud.schedule()
      return
    }
    if (push && get().user) {
      // Before boot has pulled, the copy in hand may be older than the server's: a push now
      // would carry it with a stale (or no) baseRev. It waits for finishBoot.
      if (!get().ready) { runtime.pushPending = true; return }
      clearTimeout(runtime.pushTm)
      runtime.pushTm = setTimeout(() => get().pushState(), 1500)
    }
  }
  // Boot's last step: from here on changes push, and one made during boot goes now.
  const finishBoot = (extra = {}) => {
    set({ ready: true, ...extra })
    cloud.schedule(0)
    if (runtime.pushPending && get().user) {
      clearTimeout(runtime.pushTm)
      runtime.pushTm = setTimeout(() => get().pushState(), 1500)
    }
    runtime.pushPending = false
  }

  // A signed-in device shows what the server has. Coming back — to the tab, the window, the app,
  // the network — and every half minute while open, it asks the server for its revision (one
  // small GET) and fetches the document only when the number moved; a change still owed to the
  // server is pushed on the same occasion. A phone that sat in a pocket all afternoon and a
  // desktop tab left open all week used to show, and then push, whatever they last had.
  const checkRev = async (force = false) => {
    if (deviceOnly() && !cloud.active(get().user)) return
    if (runtime.sandbox) return
    if (!get().user || !get().ready || document.visibilityState === 'hidden') return
    if (!force && Date.now() - runtime.lastCheck < CHECK_MIN_MS) return
    runtime.lastCheck = Date.now()
    // A sign-in still deciding what becomes of this copy: no check of its own. One whose adoption
    // never ran or did not get through (no server, a pairing that failed on the way to it) runs it
    // here, question and all; one already running is left to answer.
    if (runtime.adoptHold) { if (!runtime.adopting && adoptOwed()) get().resumeAdoption(); return }
    if (get().user.deviceLocal) return cloud.sync({poll:true})
    if (runtime.pulling) return runtime.pulling
    const { base } = metaOf()
    if (!base || owes()) return get().pullState()
    const tok = currentSession()
    try {
      const { rev, wid } = await api('/api/data/rev')
      if (!isCurrent(tok)) return
      if (rev !== base.rev || (base.wid && wid && wid !== base.wid)) return get().pullState()
      confirmed(get().S)   // nothing moved on either side
    } catch (e) {
      if (!isCurrent(tok)) return
      if (isNetworkError(e) || refused(e)) failed(e)
      else return get().pullState()   // a server that lacks the route (older API) — the full pull knows the old protocol
    }
  }
  const schedulePoll = () => {
    clearTimeout(pollTm)
    pollTm = setTimeout(() => { checkRev(); schedulePoll() }, POLL_MS)
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkRev() })
  window.addEventListener('focus', () => checkRev())
  window.addEventListener('pageshow', e => { if (e.persisted) checkRev() })
  window.addEventListener('online', () => checkRev(true))   // also retries a push that failed offline
  // Back in the app: a Cloudflare Access token the last start could not read (a locked iPhone that
  // started the app in the background, #1529) is read again before the check goes out.
  onAppActive(() => { reloadCfAccess().catch(() => false).then(() => checkRev()) })
  schedulePoll()

  // Both copies changed: keep both sides' entries, let the newer copy decide the rest
  // (lib/sync-merge.js), and remember the server's revision so the push that follows is
  // conditional on exactly the document that was merged. The merged copy is stamped — it is a
  // real change this device now holds — while `ts` in the base stays old, so a pull that
  // happens before the push lands still sees it as unsent.
  const mergeInto = (local, remote, rev) => {
    const ts = metaOf().base?.ts || 0
    // The first merge of an older app's owed copy: what that app changed besides its lists is
    // stamped so the merge keeps it (lib/sync-legacy.js). When that cannot be told, the copy as
    // it was is kept aside before the merge, to be saved from Settings, so nothing is lost.
    const legacy = readLegacy()
    if (legacy && legacy.owner === get().user?.id) {
      const lifted = liftLegacy(local, remote, legacy.fp, Math.max(Date.now(), highestStamp(local) + 1, highestStamp(remote) + 1))
      if (!lifted.resolved) keepAside(local, t('This device, before the update'))
      local = Object.assign(clone(DEF), lifted.state)
    }
    if (legacy) clearLegacy()
    const merged = Object.assign(clone(DEF), mergeStates(local, remote))
    merged.active = carryActive(local, merged)
    // A pass of this app's rotation that the merge left complete (each copy finished a session of
    // it, or one copy's refill lost to the other's older queue) starts its next pass here, as the
    // finish that completed it would have (lib/rotation.js).
    if (refillIfComplete(merged)) merged.edited = { ...(merged.edited || {}), queue: Math.max(Date.now(), highestStamp(merged) + 1) }
    persist(merged, false)
    if (rev == null) dropSync()
    else writeSync(rev, ts, remote?._wid)
  }
  // The workout running on this device, carried from its copy into the one replacing it — in that
  // copy's unit: a merge or a pull can bring the other device's switch to lb along, and a session
  // left in kg would then log kg numbers under an lb label. A switch that only changed the label
  // (`unitSet.convert === false`) relabels the session as it relabels the history (inUnitOf).
  const carryActive = (from, to) => {
    const a = from?.active || null
    const fu = from?.unit || 'kg', tu = to?.unit || 'kg'
    return !a || fu === tu ? a : inUnitOf({ unit: fu, active: a }, to).active
  }
  // Take the server's copy as this device's own, timestamp and all (see persist).
  const adopt = (next, rev) => { persist(next, false, false); writeSync(rev, next._ts, next._wid); markOwed(false) }

  let noGzip = false   // a gzipped push was refused this run: send plain from now on
  const doPush = async (tok, attempt = 0) => {
    const S = get().S
    const { base } = metaOf()
    // A forced push is one attempt. One that fails is retried as an ordinary push against the
    // revision this copy descends from: kept armed, it went out later without a baseRev and
    // replaced whatever another device had written in the meantime.
    const force = runtime.forceNext
    runtime.forceNext = false
    const asReplace = runtime.replaceRev
    runtime.replaceRev = null
    // `stamped`: this client stamps its own changes; the server stamps only for one that does not
    // (api/sync-stamps.js).
    // An older app's owed copy over the revision it read: the server stamps what that app changed
    // against the copy it holds, exactly as it would for that app (api/sync-stamps.js).
    const legacy = readLegacy()
    const body = { state: S, stamped: !(legacy && legacy.owner === get().user?.id) }
    if (asReplace != null) { body.baseRev = asReplace.rev; if (asReplace.wid) body.baseWid = asReplace.wid }
    else if (!force && base) { body.baseRev = base.rev; if (base.wid) body.baseWid = base.wid }
    try {
      // Gzipped only to a server that said it takes it (#1489). One that refuses the gzipped body
      // anyway (a proxy that mangles it, a config read from a server this phone has since left)
      // gets the same push plain right away, and plain for the rest of the run.
      const gzip = !noGzip && !!get().config?.gzip_body
      let r
      try { r = await api('/api/data', { method: 'PUT', body: JSON.stringify(body), gzip }) }
      catch (e) {
        // An older server reads the gzip bytes as JSON and says `invalid json`; a proxy that
        // broke them on the way gets `invalid gzip`; 415 is an encoding it does not take.
        const refusedGzip = e?.status === 415 || (e?.status === 400 && /^invalid (json|gzip)$/.test(e?.data?.error || ''))
        if (!gzip || !refusedGzip) throw e
        noGzip = true
        r = await api('/api/data', { method: 'PUT', body: JSON.stringify(body) })
      }
      // Answered for an account or a server this device has left: none of it is this copy's.
      if (!isCurrent(tok)) return
      // A server from before revisions answers without one — then there is nothing to hold the
      // next push to, and the marker must not pretend otherwise.
      if (r.rev == null) dropSync()
      else writeSync(r.rev, S._ts, r.wid)
      if (legacy) clearLegacy()
      markOwed(false)
      toldTooLarge = false
      confirmed(S)
      // Back from offline with changes that were waiting: say so once — the banner that promised
      // "syncs when you're back online" has just kept its word.
      if (runtime.offlineChanges) {
        runtime.offlineChanges = false
        import('./useUI.js').then(({ useUI }) => useUI.getState().toast(t('Back online and synced with the server.'))).catch(() => {})
      }
    } catch (e) {
      // Nor is a refusal: above all, a 409's server copy is that account's, never merged here.
      if (!isCurrent(tok)) return
      if (e.status === 409 && e.data && attempt < 2) {
        // Another device wrote since this one last read. The server sent its document along;
        // merge and push once more against that revision. A second refusal in a row leaves the
        // copy owed and the next resume pull takes it from there. A backup import whose replace
        // met another device's sync keeps that device's changes too, and says so.
        if (asReplace != null) {
          import('./useUI.js')
            .then(({ useUI }) => useUI.getState().toast(t('Another device synced while you were importing, so its changes were kept next to the backup.')))
            .catch(() => {})
        }
        mergeInto(get().S, e.data.state, e.data.rev || 0)
        return doPush(tok, attempt + 1)
      }
      // Whatever went wrong — no network, a refused token, a phone without a pairing, a server
      // error — the copy stays owed to the server and the next check retries it.
      markOwed(true)
      if (isNetworkError(e)) runtime.offlineChanges = true
      failed(e, { pending: true })
      // A 413 comes from the proxy in front of the API (nginx: client_max_body_size), which
      // caps the request body. Every later push is at least as big, so nothing reaches the
      // server until the limit is raised — said once per refusal streak; the owed copy keeps
      // the retries going. useUI imports this store, hence the lazy import.
      if (e.status === 413 && !toldTooLarge) {
        toldTooLarge = true
        import('./useUI.js')
          .then(({ useUI }) => useUI.getState().toast(t('Sync failed: the server refused the upload as too large. Your changes have not reached the server.')))
          .catch(() => {})
      }
    }
  }

  // A setting changed right before switching away/closing the tab must not get lost mid-debounce
  // (e.g. setting the reminder time then immediately backgrounding to test it). On mobile the
  // same applies to the file mirror — backgrounding is often the last thing before the OS
  // kills the app.
  const flush = () => {
    cloud.flush()
    if (MOBILE && saveTm) nativePersist(true)
    if (runtime.pushTm) {
      clearTimeout(runtime.pushTm)
      runtime.pushTm = null
      get().pushState()
    }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush() })
  window.addEventListener('pagehide', flush)   // Safari kills the home-screen app without a visibilitychange at times
  // The phone app: Capacitor's own "going to the background" too, in case the WebView's
  // visibilitychange comes late or not at all before iOS suspends the page.
  document.addEventListener('pause', flush)

  // The owner check in setUser only runs in the tab that signs in. Another tab of the same
  // browser still holding the previous profile, or a guest's copy, would keep writing it over the
  // shared copy and push it under the new session's cookie, or join it into the new owner's copy
  // the moment that one is saved (QA 2026-10-06: a guest tab left open put its workout, routine
  // and default settings into the account after "Keep profile as is"). So any tab whose owner
  // changes under it drops what it holds, signed in or not, and takes the new owner's copy as it
  // is once that is saved (takeSaved); until then it writes nothing (refuseStale). Whoever signs in
  // there passes the same check. The owner key goes first on both a sign-in and a sign-out, so
  // this runs before the new owner's copy reaches this tab.
  window.addEventListener('storage', e => {
    if (e.key !== 'gym_owner') return
    const owner = readOwner()
    if (owner === runtime.seenOwner) return
    if (runtime.sandbox) get().leaveTourSandbox()
    clearTimeout(runtime.pushTm)
    runtime.pushTm = null
    // A guest's workout running here went along with the sign-in in the other tab (it joined this
    // browser's saved copy first, setUser), and this tab shows it again once that tab is done
    // (followSignIn). Said, so a workout that leaves the screen mid-set is not taken for lost; only
    // where the workout is on screen (a tab on Stats never showed it), and it goes on right here.
    if (!runtime.seenOwner && owner && get().S.active && /^#\/workout(?:[/?]|$)/.test(location.hash || '')) {
      import('./useUI.js')
        .then(({ useUI }) => useUI.getState().toast(t('Signed in from another tab. Your workout came along, keep going here.')))
        .catch(() => {})
    }
    const S = restartedState(get().S)
    meta.set(S, { base: null, owed: false })
    seenWid = readWid()
    runtime.seenOwner = owner
    runtime.handedOver = true
    const user = get().user
    set({ ...(user && user.id !== owner ? { user: null } : {}), S })
    // The copy in memory is no longer the one the requests in flight were made for.
    newSession()
    takeSaved()
  })
  // Another tab of this browser synced — its marker moved to a revision this tab's copy does not
  // descend from. Rather than take that tab's saved copy (storage holds the copy and its marker
  // under two keys, and an event can arrive with one updated and not the other), this tab asks
  // the server, as it would on coming back to it: one small request, and a pull only if the
  // revision really moved. A hidden tab does the same when it is shown again. Its own base still
  // guards the push either way: a copy this tab has not refreshed gets a 409 and a merge.
  window.addEventListener('storage', e => {
    if (e.key !== SYNC_KEY || !e.newValue) return
    if (!get().user && !followSignIn()) return
    const user = get().user
    if (!user || localStorage.getItem('gym_owner') !== user.id) return
    let theirs = null
    try { theirs = JSON.parse(e.newValue) } catch { return }
    if (theirs?.rev == null || (theirs.rev === metaOf().base?.rev && theirs.wid === metaOf().base?.wid)) return
    checkRev(true)
  })

  // Another tab saved: its copy joins this one's at once, so this tab shows it and never writes
  // over it. When the saved copy holds everything this tab has, this tab takes it as it is, with
  // where it stands with the server (its marker and dirty flag); otherwise the join is saved and
  // pushed like any change.
  // A tab the owner changed under takes the new owner's saved copy as it is, with where it stands
  // with the server: it has no changes of its own to join, only the previous owner's copy, or a
  // guest's, which must not go into it.
  const takeSaved = () => {
    if (!runtime.handedOver) return false
    // Only a copy known to be written under the new owner: one saved before the owner was
    // recorded beside it is most likely the guest's copy the sign-in is still asking about.
    if (readOwner() !== runtime.seenOwner || readWidOwner() !== (runtime.seenOwner || '')) return false
    const theirs = readSaved()
    if (!theirs) return false
    const S = sanitizeAccent(theirs)
    seenWid = readWid()
    runtime.handedOver = false
    meta.set(S, { base: readStoredSync(), owed: storedOwed() })
    registerCustom(S.customEx)
    registerExerciseAliases(S.exAliases, S.exShownName)
    set({ S })
    followSignIn()
    return true
  }
  // A tab signed out, or a guest's, whose browser another tab signed in: once that sign-in is
  // settled (its question answered, its copy saved under the account and in step with a revision),
  // this tab is signed in too, as a tab opened now would be. The session cookie is the browser's.
  // A guest's workout carried into the account shows here again.
  const followSignIn = () => {
    if (MOBILE || get()?.user || runtime.handedOver) return false
    const owner = readOwner()
    if (!owner || owner !== runtime.seenOwner || readWidOwner() !== owner || readWid() !== seenWid) return false
    let u = null
    try { u = JSON.parse(localStorage.getItem('gym_user')) } catch { return false }
    if (!u || u.id !== owner || u.id !== localStorage.getItem('mixit_verified_profile') || logoutOwed()) return false
    const m = readAdopt()
    if (m && m.uid === owner) return false
    const base = readStoredSync()
    if (!base) return false
    meta.set(get().S, { base, owed: storedOwed() })
    setGruntzBillingAccount(u?.gruntz ? u.id : null)
    set({ user: u })
    newSession()
    setSync({ held: false })
    return true
  }
  // The answered sign-in's copy saved under its account once, whatever the answer did: an answer
  // that changed nothing here ("Add them" with nothing to add, a profile with no copy yet) wrote
  // no save, and another tab waited on one (takeSaved).
  const claimSaved = () => {
    const u = get().user
    if (u && readOwner() === u.id && readWidOwner() !== u.id) persist(get().S, false, false)
  }
  const syncFromSaved = () => {
    if (runtime.sandbox) return
    if (runtime.handedOver) { takeSaved(); return }
    const wid = readWid()
    if (wid === seenWid || !savedIsMine()) return
    const theirs = readSaved()
    if (!theirs) return
    const mine = get().S
    const merged = joinTabs(mine, theirs, false)
    seenWid = wid
    if (sameCopy(merged, mine)) return
    if (sameCopy(merged, theirs)) {
      merged._ts = Math.max(Number(theirs._ts) || 0, Number(mine._ts) || 0)
      meta.set(merged, { base: readStoredSync(), owed: storedOwed() })
      registerCustom(merged.customEx)
      registerExerciseAliases(merged.exAliases, merged.exShownName)
      set({ S: merged })
      return
    }
    persist(merged, true)
  }
  window.addEventListener('storage', e => {
    if (e.key !== WID_KEY || !e.newValue || e.newValue === seenWid) return
    syncFromSaved()
  })

  // Before a sign-out decides anything: the pull on its way has landed, and every push asked
  // for — including one queued behind the push in flight — has run. Then the photos and videos
  // still waiting get one more try (lib/media-owed.js, at most a minute): they are owed exactly
  // like a change is.
  const settle = async () => {
    syncFromSaved()   // what another tab of this browser saved and has not sent counts too
    if (deviceOnly()) { cloud.cancel(); return }
    if (runtime.pulling) await runtime.pulling
    await get().pushState()   // never throws — an owed copy stays owed when it does not land
    while (runtime.pushing) await runtime.pushing
    await settleMedia(get().S)
  }

  const { forgetSync, clearLocalSession, stashKey, readStashes, writeStashes, keepForPrevious, owedResult,
    stashOwed, stashActive, stopTimers, dropPush, applyStash, keepAside, runAdopt, preOf,
    restoreFromMirror } = accountCopies({ set, get, runtime,
    adoptOwed, releaseAdopt, meta, metaOf, writeSync, dropSync, markOwed, localChanged, owesOwn,
    deviceOnly, prepareBilling, setSync, reached, failed, confirmed, serverBase, currentSession,
    isCurrent, nativePersist, readOwner, persist, mergeInto, carryActive, adopt, claimSaved,
    syncFromSaved })

  const cloud = cloudSync({ set, get, runtime, readOwner, setSync, persist, metaOf, writeSync,
    markOwed, confirmed, forgetSync })
  const S0 = loadState()
  migrateExerciseAppearance(S0)
  S0.customEx = healCustomEx(S0.customEx)
  registerCustom(S0.customEx)
  registerExerciseAliases(S0.exAliases, S0.exShownName)
  // Which photos and videos are still waiting for the server, known before the first sign-out
  // check has to ask (lib/media-owed.js). A copy without any leaves the media store unopened.
  if (keptHashes(S0).size) loadPending()
  meta.set(S0, { base: readStoredSync(), owed: storedOwed() })
  const user0 = (() => {
    try {
      const user = JSON.parse(localStorage.getItem('gym_user'))
      return !MOBILE && !user?.deviceLocal && user?.id && user.id === localStorage.getItem('mixit_verified_profile') && user.id === localStorage.getItem('gym_owner') && !logoutOwed() ? user : null
    } catch { return null }
  })()
  setGruntzBillingAccount(user0?.gruntz ? user0.id : null)
  runtime.adoptHold = !!user0 && readAdopt()?.uid === user0.id
  runtime.syncSession = { uid: user0?.id ?? null, server: serverBase() }
  const sync0 = { offline: false, pending: storedOwed(), auth: false, lastError: null, lastSynced: (() => { try { return +localStorage.getItem(SYNCED_AT_KEY) || 0 } catch { return 0 } })(), server: serverBase(), held: runtime.adoptHold }
  sync0.status = statusOf(sync0, user0)

  return { runtime, cloud,
    readAdopt, writeAdopt, adoptOwed, setHold, releaseAdopt, metaOf, writeSync, dropSync, markOwed,
    localChanged, owes, deviceOnly, prepareBilling, setSync, refused, reached, failed, confirmed,
    readFingerprint, serverBase, currentSession, isCurrent, newSession, setPairedBase, nativePersist,
    persist, finishBoot, checkRev, mergeInto, carryActive, adopt, doPush, claimSaved, syncFromSaved,
    settle, forgetSync, clearLocalSession, stashKey, readStashes, writeStashes, keepForPrevious,
    owedResult, stashOwed, stashActive, stopTimers, dropPush, applyStash, runAdopt, preOf,
    restoreFromMirror, S0, user0, sync0 }
}
