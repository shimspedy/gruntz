import { exceedsCustomLimit } from '../lib/gruntz-routine-access.js'
import { hasGruntzPro as hasRoutinePro, openGruntzPro as showRoutinePro } from '../lib/gruntz-pro.js'
import { hasGruntzPro, setGruntzBillingAccount, openGruntzPro } from '../lib/gruntz-pro.js'
import { create } from 'zustand'
import { GRUNTZ_COACH_CONFIG, gruntzCoachUid, resetGruntzCoach } from '../lib/gruntz-coach-session.js'
import { api, setRemoteAuth } from '../lib/api.js'
import { t } from '../lib/i18n.js'
import { registerCustom } from '../lib/exercises.js'
import { syncGymInventory } from '../lib/gym-inventory.js'
import { rememberDefaultLang } from '../lib/default-lang.js'
import { MOBILE, nativeLoad, writeAutoBackup } from '../lib/mobile.js'
import { mergeStates, stampChange, highestStamp, stampRestore, stampReplace, keepReset, resetIdsOf,
  mergeResetIds, entryKey } from '../lib/sync-merge.js'
import { convertStateUnit } from '../lib/units.js'
import { pendingRefCount } from '../lib/media-owed.js'
import { keptHashes } from '../lib/media-refs.js'
import { mediaStore } from '../lib/media-store.js'
import { countChanges } from '../lib/sync-changes.js'
import { saveWorkoutEdit, deleteEditedWorkout } from '../lib/session-edit.js'
import { sanitizeAccent, NEW_ACCENT } from '../lib/accent.js'
import { KEY, logoutOwed, AUTO_BACKUP_SOON_MS, gainedWorkoutMedia, DEF, clone, draftOf, restartedState, hasData,
  restoredStateFor } from './store-state.js'
import { storeRuntime } from './store-runtime.js'

export { DEF, draftOf, freshState, restartedState, restoredStateFor, hasData } from './store-state.js'

export const useStore = create((set, get) => {
  const { runtime, cloud,
    readAdopt, writeAdopt, adoptOwed, setHold, releaseAdopt, metaOf, writeSync, dropSync, markOwed,
    localChanged, owes, deviceOnly, setSync, refused, reached, failed, confirmed,
    readFingerprint, serverBase, currentSession, isCurrent, newSession, nativePersist,
    persist, finishBoot, checkRev, mergeInto, carryActive, adopt, doPush, claimSaved, syncFromSaved,
    forgetSync, stashKey, readStashes, writeStashes, keepForPrevious,
    runAdopt, preOf,
    restoreFromMirror, S0, user0, sync0 } = storeRuntime(set, get)

  return {
    S: S0,
    user: user0,
    ready: false,
    // The connection as the screens show it — see statusOf above for every field.
    sync: sync0,
    ...cloud.actions,
    /* Instance capabilities from GET /api/config. `config.coach` is present only when the owner
       has both enabled the Coach and connected a provider — every Coach entry point in the app
       hangs off it via coachAvailable(), so an unconfigured instance renders exactly what it
       always did, and a configured one is the only place any of it appears. */
    config: null,
    needsMobileOnboarding: false,   // mobile build only — set true by boot() on a genuine first launch
    // Mobile build only: the first-start permission steps (views/PermissionSteps.jsx) are due.
    // Set when that first launch's choice is made; never persisted, the steps keep their own
    // once-per-device record (lib/onboarding-perms.js).
    permSteps: false,
    finishPermSteps() { set({ permSteps: false }) },
    // The tour's practice workout (see `sandbox` above). `mut` prepares the stand-in copy; what
    // the screens then change in it lasts until leaveTourSandbox, and not a moment longer.
    tourSandbox: false,
    enterTourSandbox(mut) {
      if (runtime.sandbox) return
      // A change still waiting in the debounce goes once the tour hands the real copy back.
      runtime.sandbox = { real: get().S, owesPush: !!runtime.pushTm }
      clearTimeout(runtime.pushTm)
      runtime.pushTm = null
      const S = clone(runtime.sandbox.real)
      mut?.(S)
      set({ S, tourSandbox: true })
    },
    leaveTourSandbox() {
      if (!runtime.sandbox) return
      const { real, owesPush } = runtime.sandbox
      runtime.sandbox = null
      set({ S: real, tourSandbox: false })
      registerCustom(real.customEx)
      // What waited meanwhile: another tab's save, the server's news, a push owed from before.
      syncFromSaved()
      if (owesPush && get().user && get().ready) { clearTimeout(runtime.pushTm); runtime.pushTm = setTimeout(() => get().pushState(), 1500) }
      checkRev(true)
    },
    // A one-time device-link code this page was opened with (?link=, #95), until it is redeemed.
    // Never persisted: the code is good for minutes and belongs to this one visit.
    linkCode: null,
    // Mobile build only: how the Coach runs on this phone — { mode: 'off'|'server'|'byok',
    // provider, model, baseUrl } from lib/coach-device.js. Never the key, never a proposal.
    coachLocal: { mode: 'server' },

    // Mutate a draft of S via producer fn, then persist + schedule sync. Every routine the change
    // touched carries the time of it, for a conflict to keep the version edited last.
    // The copy as it is now, on disk: the file mirror on a phone (written at once, not after the
    // usual wait), localStorage everywhere (persist writes it on every change). What hands a change
    // over from somewhere that keeps its own copy until told (the watch's and the Live Activity's
    // queues) waits for this before it lets go of it.
    saveNow() {
      return MOBILE ? nativePersist(true) : Promise.resolve()
    },
    update(mut, push = true) {
      const prev = get().S
      // Under test, every change proves it left the previous state as it was: the draft shares
      // whatever the producer did not touch, so a write into one of those would change history.
      const prevJson = import.meta.env?.MODE === 'test' ? JSON.stringify(prev) : null
      const draft = draftOf(prev)
      mut(draft.S)
      const S = draft.done()
      const accountId = get().user?.id
      if (accountId && !hasRoutinePro(accountId) && exceedsCustomLimit(prev.routines, S.routines)) {
        showRoutinePro('Free includes three custom routines. Gruntz Pro lets you save more.')
        return false
      }
      // The stamps below write the change's records into these two maps in place (stampDeletions,
      // stampEdits); a draft that never touched them still shares them with the previous state.
      for (const k of ['deleted', 'edited']) if (S[k] && typeof S[k] === 'object' && S[k] === prev[k]) S[k] = clone(S[k])
      // Equipment per gym (#808): the active gym's plates, dumbbells, bars and stacks are kept in
      // step with its profile, whichever side this change (or a sync before it) touched.
      syncGymInventory(S, prev)
      // What the change removed, and which routines, workouts, settings and plan days it touched,
      // each with one time that comes after every stamp the copy already carries: a conflict then
      // keeps a removal and the edit made last, even from a device whose clock runs behind
      // (lib/sync-merge.js stampChange).
      S._ts = stampChange(prev, S, Date.now())
      if (prevJson !== null && JSON.stringify(prev) !== prevJson) throw new Error('update(): the previous state was changed in place')
      persist(S, push)
      // A photo or video added to a workout is a change worth the day's backup too: the one
      // finishing wrote went before the finish screen's pictures (autoBackupNow). Not a removal,
      // nor a workout deleted: the day's copy then still holds what was taken off, as a backup should.
      if (MOBILE && S.autoBackup && gainedWorkoutMedia(prev, S)) {
        clearTimeout(runtime.backupTm)
        runtime.backupTm = setTimeout(() => { runtime.backupTm = null; get().autoBackupNow() }, AUTO_BACKUP_SOON_MS)
      }
    },
    // An edit of a saved workout (lib/session-edit.js) is saved or dropped like any other change:
    // the store's own sync takes it to the server, and a conflict on the way is settled by
    // mergeStates like one between two devices. A save that cannot happen throws before anything
    // is written, and the editor stays open with the edits.
    saveHistoryEdit() {
      let saved = null
      get().update(S => { saved = saveWorkoutEdit(S) })
      return saved
    },
    discardHistoryEdit() { get().update(S => { S.active = null }) },
    // An edit that took out every set deletes the workout rather than saving it empty.
    deleteHistoryEdit() {
      let removed = false
      get().update(S => { removed = deleteEditedWorkout(S) })
      return removed
    },
    // Settings → unit. `convert` walks every stored weight into the new unit (lib/units.js); off,
    // only the label changes. Either way the choice is stamped (`unitSet`), so a merge with a
    // copy still in the old unit brings that copy over rather than mixing the two (lib/sync-merge.js),
    // and a conversion goes to the server at once, as an ordinary conditional push: another device
    // still logging in the old unit meets it on its very next push, and a copy it pushed first is
    // converted before it is merged in.
    setUnit(to, { convert = true } = {}) {
      const S0 = get().S
      if ((S0.unit || 'kg') === to) return null
      const S = clone(convert ? convertStateUnit(S0, to) : { ...S0, unit: to })
      S.unitSet = { at: Math.max(Date.now(), highestStamp(S0) + 1), convert }
      persist(S, true)
      return convert && get().ready ? get().pushState() : null
    },
    // Settings → Reset everything: a new profile (restartedState), stamped with when (`resetAt`).
    // Pushed as a replace, and the stamp is what makes it hold: a device that has not seen the
    // reset and still pushes a change of its own gets the 409, and its merge keeps only what that
    // device made after the reset instead of bringing the whole profile back (lib/sync-merge.js).
    //
    // With it goes `resetIds`, the names of every entry the reset wiped: this copy's, the earlier
    // resets' (a copy older than those too is still judged right), and the server's once it
    // answers — it may hold entries this device never pulled. A device that has not seen the
    // reset loses exactly those, and keeps whatever else it holds, whatever its dates say.
    // Resolves once the server's names are in (or could not be had).
    resetEverything() {
      resetGruntzCoach()
      const cur = get().S
      const S = restartedState(cur)
      S.resetAt = Math.max(Date.now(), highestStamp(cur) + 1)
      S.resetIds = mergeResetIds(cur.resetIds, resetIdsOf(cur))
      get().replaceState(S, !!get().user)
      if (!get().user || deviceOnly()) return Promise.resolve()
      const tok = currentSession()
      return api('/api/data').then(res => {
        if (!isCurrent(tok)) return
        const now = get().S
        if (!res?.state || now.resetAt !== S.resetAt) return
        const ids = mergeResetIds(now.resetIds, mergeResetIds(res.state.resetIds, resetIdsOf(res.state)))
        if (JSON.stringify(ids) === JSON.stringify(now.resetIds)) return
        persist(Object.assign(clone(now), { resetIds: ids }), true)
      }).catch(() => {})
    },
    // Before a backup replaces this copy (Settings → Import): the workouts the server holds that the
    // backup does not — logged since it was made, or on another device meanwhile. The import is a
    // deliberate replace and deletes them from the profile; the confirm says so and offers to merge
    // them in instead (importBackup). null when there are none, when nobody is signed in, or when
    // the server cannot be asked — the replace then goes as it always has.
    async importConflict(backup) {
      // No account (a phone in local mode, a guest): this copy is the only one there is, so the
      // workouts it holds that the backup lacks are asked about the same way, never just replaced.
      if (!get().user || deviceOnly()) {
        const key = w => entryKey('workouts', w)
        const inBackup = new Set((Array.isArray(backup?.workouts) ? backup.workouts : []).filter(Boolean).map(key))
        const here = (get().S.workouts || []).filter(w => w && !inBackup.has(key(w))).length
        return here ? { workouts: here, state: get().S, rev: null, device: true } : null
      }
      let res
      const tok = currentSession()
      try { res = await api('/api/data') } catch { return null }
      if (!isCurrent(tok)) return null
      const state = res?.state
      runtime.importRead = { uid: get().user?.id, state: state || null, rev: res?.rev ?? null }
      if (!state) return null
      const key = w => entryKey('workouts', w)
      const inBackup = new Set((Array.isArray(backup?.workouts) ? backup.workouts : []).filter(Boolean).map(key))
      const server = (Array.isArray(state.workouts) ? state.workouts : []).filter(Boolean)
      const onServer = new Set(server.map(key))
      const workouts = server.filter(w => !inBackup.has(key(w))).length
      // This device's own workouts the server has not received yet go the same way, and count too.
      const mine = owes() ? (get().S.workouts || []).filter(w => w && !inBackup.has(key(w)) && !onServer.has(key(w))).length : 0
      return workouts + mine ? { workouts: workouts + mine, state, rev: res.rev, local: mine > 0 || owes() } : null
    },
    // A backup in place of this copy. With `mergeWith` — importConflict's answer — the server's copy
    // is merged in instead of replaced (with this device's changes not yet on it, when there are
    // any): the backup's settings and plan, every entry of all of them (mergeStates with the backup
    // preferred, in the backup's unit), pushed against that revision like any other change, so a
    // workout logged meanwhile elsewhere, or here, is not lost either.
    //
    // Either way the backup is a deliberate add-back (lib/sync-merge.js stampRestore): what it holds
    // stays, though this device or the server recorded it as deleted since, and its settings and
    // plan are the latest choice, on every device. The replace goes against the revision the check
    // read (or this copy's own): a change another device synced meanwhile is merged in, not wiped.
    importBackup(backup, { mergeWith } = {}) {
      const cur = get().S
      const uid = get().user?.id
      const read = mergeWith?.state ? mergeWith : runtime.importRead && runtime.importRead.uid === uid ? runtime.importRead : null
      runtime.importRead = null
      const server = read?.state || null
      const now = Math.max(Date.now(), highestStamp(cur) + 1, highestStamp(server) + 1, highestStamp(backup) + 1)
      const next = sanitizeAccent(Object.assign(clone(DEF), backup))
      // A workout running here lives on this device only: no backup and no server copy holds it,
      // so the import keeps it (in the backup's unit). Only with none running does a backup taken
      // mid-workout bring its own session back. Both the replace and "Merge them in" dropped it.
      const running = carryActive(cur, next) || next.active || null
      // No account: "Merge them in" joins this copy's own entries into the backup's.
      if (mergeWith?.device && !uid) {
        const merged = keepReset(cur, Object.assign(clone(DEF), mergeStates(next, cur, { prefer: 'a' })))
        stampRestore(merged, [cur, next], now)
        merged._ts = now
        merged.active = carryActive({ unit: next.unit, active: running }, merged)
        persist(merged, false)
        return
      }
      if (!mergeWith?.state || !uid) {
        stampRestore(next, [cur, server], now)
        // …and like a reset of what it replaces: an unsent change of another device from before it
        // no longer brings the replaced workouts back (lib/sync-merge.js stampReplace).
        stampReplace(next, [cur, server].filter(Boolean), now)
        next._ts = now
        next.active = running
        const at = read?.rev != null ? { rev: read.rev, wid: read.state?._wid } : metaOf().base
        get().replaceState(next, !!uid, { baseRev: at?.rev ?? null, baseWid: at?.wid })
        return
      }
      const others = mergeWith.local ? mergeStates(cur, mergeWith.state) : mergeWith.state
      // The merge keeps the backup's reset stamp (prefer); a later one this copy or the server's
      // holds stays, as it does on a replace.
      const merged = keepReset(others, keepReset(cur, Object.assign(clone(DEF), mergeStates(next, others, { prefer: 'a' }))))
      stampRestore(merged, [cur, mergeWith.state, next], now)
      merged._ts = now
      merged.active = carryActive({ unit: next.unit, active: running }, merged)
      persist(merged, true)
      if (mergeWith.rev != null) writeSync(mergeWith.rev, 0, mergeWith.state?._wid)
    },
    // A replace that is meant to reach the server (backup import, reset) is a deliberate
    // overwrite, not a change to merge: the push it arms goes without a baseRev — or, given one
    // (an import), against that revision, so a 409 merges what another device wrote since. It
    // never takes the reset stamp back (keepReset).
    replaceState(S, push = false, { baseRev = null, baseWid } = {}) {
      if (push) { if (baseRev != null) runtime.replaceRev = { rev: baseRev, wid: baseWid }; else runtime.forceNext = true }
      persist(keepReset(get().S, clone(S)), push)
    },

    // Fires after the moments where losing local data would actually hurt — a workout just
    // logged, a routine just edited — not on every keystroke. No-op off mobile or with the
    // setting off; the private file mirror (nativePersist, above) already covers every change.
    autoBackupNow() {
      const S = get().S
      if (MOBILE && S.autoBackup) writeAutoBackup(S)
    },

    // Legacy guest flags never grant entry to a Gruntz account.
    isGuest: () => false,
    setGuest() { localStorage.removeItem('gym_guest') },

    // Public config from /api/config (invite_only, allow_guest). null until the first successful
    // fetch — the login screen and boot both read it, so it is fetched once and cached here
    // rather than by each screen that happens to need it.
    config: null,
    async loadConfig() {
      if (get().config) return get().config
      return get().refreshConfig()
    },
    // Always asks. The cached copy is right for one boot, but an admin can switch the Coach on
    // while a paired phone sits on the setup screen — that screen wants today's answer.
    // Two callers that ask at once get one request: signing in re-asks (setUser) and the pairing
    // flow awaits a refresh of its own immediately after, and there is one answer to have.
    async refreshConfig() {
      if (get().user?.deviceLocal) return null
      if (runtime.configFetch) return runtime.configFetch
      runtime.configFetch = (async () => {
        try { const c = await api('/api/config'); rememberDefaultLang(c); set({ config: c }); return c }
        catch { return null }
        finally { runtime.configFetch = null }
      })()
      return runtime.configFetch
    },

    // `adopt` (a sign-in, a pairing — { alwaysAsk } for a device link): adoptProfile follows and
    // decides what becomes of this copy; until it has, nothing is pulled or pushed (ADOPT_KEY).
    setUser(u, { adopt } = {}) {
      const was = get().user?.id ?? null
      const wasHeld = runtime.adoptHold   // the hold of the account signed in so far, before this one's goes on
      if (u) {
        // The local copy belongs to whoever last signed in here. When a session expires or is
        // revoked elsewhere, boot() only drops the user and the data stays; a different profile
        // signing in next must not inherit it (pullState would push it into that account, and
        // carry the in-progress workout along) — what it still owed its own account is kept aside
        // for that account first (keepForPrevious). A proper sign-out clears the owner, so a guest's
        // data still moves into a freshly created profile. The same account coming back — a
        // phone paired again, a browser signed in again — is remembered for adoptProfile.
        const owner = localStorage.getItem('gym_owner')
        runtime.rejoined = owner === u.id
        const other = !!owner && owner !== u.id
        // The hold goes on before anything else can run: a poll, a resume, a debounced push.
        if (adopt) {
          runtime.adoptHold = true
          clearTimeout(runtime.pushTm)
          runtime.pushTm = null
        } else {
          // Boot signing the account back in: an adoption it still owes holds sync until it is
          // answered (resumeAdoption); one another account left behind is void.
          const m = readAdopt()
          if (m && m.uid !== u.id) writeAdopt(null)
          runtime.adoptHold = !!m && m.uid === u.id
        }
        // What another tab of this browser saved under the copy's owner so far is this copy's
        // too: the question below is about it, and from here on this tab joins only the
        // account's saves (seenOwner below).
        syncFromSaved()
        if (other) {
          keepForPrevious(owner, wasHeld)
          forgetSync()
          localStorage.removeItem(KEY)
          // The new owner before the new copy, as on a sign-out: another tab still holding the
          // previous account's copy must not join it into this one (QA 2026-10-06).
          localStorage.setItem('gym_owner_name', u.name || '')
          localStorage.setItem('gym_owner', u.id)
          runtime.seenOwner = u.id
          persist(restartedState(get().S), false)
          setSync({ pending: false, lastSynced: 0, lastError: null })
        }
        // The mark, with the names of what this copy holds now (`pre`) — what the question is
        // about; whatever is logged later belongs to the account (runAdopt).
        if (adopt) writeAdopt({ uid: u.id, rejoined: runtime.rejoined, alwaysAsk: !!adopt.alwaysAsk, pre: preOf(get().S) })
        localStorage.setItem('gym_owner_name', u.name || '')
        localStorage.setItem('gym_owner', u.id)
        // This tab now joins the account's saves like any tab opened on it: one opened after the
        // sign-in saves under the new owner, and a tab still comparing against the old one took
        // no part until it had saved itself, then wrote its copy over theirs (joinSaved).
        runtime.seenOwner = u.id
        runtime.handedOver = false
        localStorage.setItem('mixit_verified_profile', u.id); localStorage.setItem('gym_user', JSON.stringify(u)); localStorage.removeItem('gym_guest')
        logoutOwed(false)   // this sign-in's cookie replaced the one a failed sign-out left behind
        // A profile created here (no question: this copy becomes it) is saved once under its owner
        // now. Another tab of this browser takes only a copy saved under the new owner, and went
        // blank until this one happened to save something (takeSaved).
        if (!adopt && !other && owner !== u.id) persist(get().S, false, false)
        // The file follows at once, as the new account's: until then it holds the previous one's.
        if (other && MOBILE) nativePersist(true)
        // The server answers /api/config with a `coach` key only to a session — the block, or
        // null on an instance that has no Coach. So a copy with no key at all is one fetched
        // before this sign-in (boot's, or the login screen asking for invite_only), and every
        // Coach entry point would stay hidden until the next reload. Ask again, unawaited:
        // nothing on this path waits for the answer. A copy that has the key was made for a
        // session and is already the right answer, Coach or no Coach.
        if (!u.deviceLocal && get().config && !('coach' in get().config)) get().refreshConfig()
      } else { runtime.rejoined = false; runtime.adoptHold = false; localStorage.removeItem('gym_user'); localStorage.removeItem('mixit_verified_profile') }
      setGruntzBillingAccount(u?.gruntz ? u.id : null)
      const deviceUid = gruntzCoachUid(u)
      if (deviceUid !== gruntzCoachUid(get().user)) resetGruntzCoach()
      const config = deviceUid ? GRUNTZ_COACH_CONFIG : get().config === GRUNTZ_COACH_CONFIG ? null : get().config
      set({ user: u, config, cloudSyncEnabled:cloud.enabledFor(u) })
      // Another account, or none: what is in flight was for the previous one (GHSA-656w-p99j-x8hf).
      if ((u?.id ?? null) !== was) newSession()
      setSync({ held: runtime.adoptHold, server: serverBase() })
      cloud.schedule(0)
    },

    // One PUT at a time: a push asked for while one is in flight runs after it (once, however
    // many asked), and the promise returned covers that follow-up too, so a caller that awaits
    // before signing out knows the last change is on the server.
    async pushState() {
      if (get().user?.deviceLocal) return cloud.sync()
      if (!get().user || deviceOnly()) return
      if (runtime.sandbox) { runtime.sandbox.owesPush = true; return }
      clearTimeout(runtime.pushTm)
      runtime.pushTm = null
      if (runtime.adoptHold) return   // the sign-in has not decided what this copy is yet (adoptProfile)
      const tok = currentSession()   // before `pushing`: one for an account left behind is not waited on
      if (runtime.pushing) { runtime.pushAgain = true; return runtime.pushing.then(() => runtime.pushing) }
      runtime.pushing = doPush(tok).finally(() => {
        // A session started since has let go of this push already (newSession), and its own
        // push in flight, if any, is not this one's to clear or to follow up.
        if (tok !== runtime.syncSession) return
        runtime.pushing = null
        if (runtime.pushAgain) { runtime.pushAgain = false; get().pushState() }
      })
      return runtime.pushing
    },
    // Ask the server for its copy and settle the difference. Coalesced, and a push still waiting
    // in the debounce goes first — the server's answer is then the one that already includes it,
    // and the push itself is what catches a conflict.
    async pullState() {
      if (get().user?.deviceLocal) return cloud.sync()
      if (deviceOnly()) return
      if (runtime.adoptHold) return   // as pushState: adoptProfile reads the server itself
      if (runtime.sandbox) return
      const tok = currentSession()
      if (runtime.pulling) return runtime.pulling
      runtime.pulling = (async () => {
        try {
          if (runtime.pushTm) { clearTimeout(runtime.pushTm); runtime.pushTm = null; await get().pushState() }
          else if (runtime.pushing) await runtime.pushing
          if (!isCurrent(tok)) return
          const res = await api('/api/data')
          // Read for an account or a server this device has left: dropped, whatever it holds.
          if (!isCurrent(tok)) return
          runtime.lastCheck = Date.now()
          reached()
          const { state, rev } = res
          const S = get().S
          const { base, owed } = metaOf()
          // Owed to the server: a push that failed, or a change made while boot was still pulling.
          const dirty = owed || runtime.pushPending
          // A server from before revisions: the old rule, newer `_ts` wins outright.
          if (rev == null) {
            dropSync()
            const restored = restoredStateFor(S, state, dirty)
            if (restored) { persist(restored, false, false); confirmed(get().S) }
            else if (hasData(S)) await get().pushState()
            return
          }
          // No base yet — first pull on this device, or a client that just learned about
          // revisions. The newer copy wins as before, except that a copy still owed to the
          // server (dirty) is merged instead of pushed over whatever is there.
          if (!base) {
            if (dirty && state) { mergeInto(S, state, rev); runtime.pushPending = false; await get().pushState(); return }
            const restored = restoredStateFor(S, state, false)
            if (restored) { adopt(restored, rev); confirmed(get().S) }
            else if (hasData(S)) { writeSync(rev, 0, state?._wid); await get().pushState() }
            else { writeSync(rev, state?._ts || 0, state?._wid); confirmed(get().S) }
            return
          }
          // The document the server holds now, and whether it descends from the one this copy last
          // synced: one it does not (the server's data went back in time — a restored backup, a
          // write lost to a power cut — or an answer that left before this device's own push
          // landed) is never taken as it is. It is merged, and pushed: what this device had
          // confirmed would otherwise vanish here too, and the same revision number can name a
          // different document, which a push would have overwritten without a 409.
          const wid = state?._wid
          const serverMoved = rev !== base.rev || (!!base.wid && !!wid && wid !== base.wid)
          const descends = !base.wid || !wid || wid === base.wid || (Array.isArray(state?._wids) && state._wids.includes(base.wid))
          const changed = dirty || localChanged(S)
          if (!serverMoved) { if (changed) await get().pushState(); else confirmed(S); return }
          if (!state) { writeSync(rev, 0); if (hasData(S)) await get().pushState(); return }
          if (!descends) { mergeInto(S, state, rev); runtime.pushPending = false; await get().pushState(); return }
          if (!changed) { const next = sanitizeAccent(Object.assign(clone(DEF), state)); next.active = carryActive(S, next); adopt(next, rev); confirmed(get().S); return }
          mergeInto(S, state, rev)
          runtime.pushPending = false
          await get().pushState()
        } catch (e) { if (isCurrent(tok)) failed(e) /* keep local; the poll retries */ }
        finally { if (tok === runtime.syncSession) runtime.pulling = null }
      })()
      return runtime.pulling
    },

    // "Sync now": what is waiting goes, the server's copy is checked, and the answer is the
    // `sync` every screen reads — status 'ok' when the two agree.
    async syncNow() {
      if (get().user?.deviceLocal) return cloud.sync({manual:true})
      if (deviceOnly()) { void openGruntzPro('Back up this device and sync your training and meals with Pro.'); return get().sync }
      if (!get().user) { setSync({}); return get().sync }
      // Held for a sign-in's question: "Sync now" is asking it (again), and the sync follows.
      if (runtime.adoptHold) { await get().resumeAdoption(); if (runtime.adoptHold) return get().sync }
      if (runtime.pulling) await runtime.pulling
      await get().pullState()
      return get().sync
    },

    // What this device holds that the server has not seen: `owed` when anything would be lost by
    // wiping the copy now, `count` how many workouts, weigh-ins, routines and custom exercises
    // differ from the last copy the two agreed on (plus one for settings and the plan) — null
    // when the device has no record of that copy (it last agreed with the server under an older
    // version), and then only `owed` is known.
    //
    // `media` counts the custom exercises whose photo or video the server has not confirmed
    // (lib/media-owed.js); present only when there are any, and they are owed on their own.
    unsyncedChanges() {
      if (!get().user || deviceOnly()) return { owed: false, count: 0 }
      const media = pendingRefCount(get().S)
      const withMedia = media ? { media } : {}
      if (!owes()) return { owed: media > 0, count: 0, ...withMedia }
      const count = countChanges(get().S, readFingerprint())
      return { owed: count !== 0 || media > 0, count, ...withMedia }
    },

    // The changes a forced sign-out or disconnect kept on this device, waiting for their server
    // and account: [{ server, uid, name, at }] — server null for a phone whose pairing was lost
    // with its address. The copies themselves stay inside the store. `keptRev` moves whenever
    // they change, for a screen listing them to ask again.
    keptRev: 0,
    async keptChanges() {
      const all = await readStashes()
      return Object.values(all).filter(row=>get().user && (!get().user.gruntz || (row.ownerId||row.uid)===get().user.id)).map(({ server, uid, name, at }) => ({ server: server || null, uid, name, at }))
    },
    // The copy kept for one account (keptChanges' server and uid), to save as a backup file.
    async keptState(server, uid) {
      if (!get().user || get().user.gruntz && get().user.id!==uid) return null
      const all = await readStashes()
      return all[stashKey(server, uid)]?.state || null
    },
    // The copy kept for one account thrown away, from Settings (#1269): for a server that is not
    // coming back, where "added back when it connects" never happens. Its photos and videos go
    // with the next clean-up (stashedMediaHashes no longer lists them). False if nothing went.
    async dropKept(server, uid) {
      if (!get().user || get().user.gruntz && get().user.id!==uid) return false
      const all = await readStashes()
      const key = stashKey(server, uid)
      if (!all[key]) return false
      delete all[key]
      return writeStashes(all)
    },
    // Every photo and video file the stashes refer to: they are kept on this device for as long
    // as the stash is (lib/media-sync.js localMediaGc, Reset everything).
    async stashedMediaHashes() {
      const all = await readStashes()
      return new Set(Object.values(all).flatMap(e => [...keptHashes(e?.state)]))
    },

    // Sign-in (and pairing a phone) takes the server's profile as this device's copy — the
    // profile is the truth for a signed-in user, whatever the timestamps say. The only thing
    // the device may add are the entries it logged while signed out: `ask(extras)` (a dialog,
    // supplied by the caller) decides whether those workouts, weigh-ins and custom exercises
    // are added to the profile or dropped. A profile with no state yet simply takes the
    // device's data, as creating a profile always did. The same account signing in again is
    // different: see below.
    //
    // `alwaysAsk` is for a profile this device joins with a code from another device (#95,
    // DeviceLinkRedeemSheet). Nothing proves that profile is this person's own — whoever sends
    // the code chooses it — so what a guest logged here is not moved into it unasked, not even
    // into one with no state yet, where it would otherwise go without a word. Declined, this
    // device takes that empty profile as it is, the way it takes a profile that has state.
    //
    // Nothing syncs from the sign-in until the answer is in (setUser's `adopt`, ADOPT_KEY): a poll or
    // a resume pull in the meantime took the device's copy for a newer one of the account's and
    // pushed it over the profile. And the answer is applied to the server's copy as it is once the
    // question closes, not as it was when it opened — another device may have written meanwhile.
    // Calls made while one is running get that one.
    adoptProfile(ask, opts = {}) {
      const tok = currentSession()   // first: a session another account left drops its adoption
      if (runtime.adopting) return runtime.adopting
      setHold(true)
      // Whatever throws on the way (the server, the question itself): a sign-in that marked it
      // stays held, and the next check or "Sync now" runs it again; a bare call has nothing to
      // hold for and lets go.
      runtime.adopting = runAdopt(ask, opts, tok)
        .then(r => { if (isCurrent(tok)) claimSaved(); return r })
        .catch(e => { if (isCurrent(tok) && !adoptOwed()) releaseAdopt(); throw e })
        .finally(() => {
          if (tok !== runtime.syncSession) return
          runtime.adopting = null
          cloud.schedule(0)
        })
      return runtime.adopting
    },
    // The adoption a sign-in still owes — the app was closed with its question open, or the server
    // could not be reached for it: asked again, with the sign-in's own question.
    async resumeAdoption(ask) {
      const m = adoptOwed()
      if (!m) { if (runtime.adoptHold && !runtime.adopting) releaseAdopt(); return null }
      if (runtime.adopting) return runtime.adopting
      try {
        if (typeof ask !== 'function') ask = (await import('../sheets.jsx')).askAddDeviceData
        const r = await get().adoptProfile(ask, { alwaysAsk: !!m.alwaysAsk })
        if (r?.stale) return null
        // A phone whose pairing ended here: what connectToServer does after its own adoption.
        if (MOBILE) { await nativePersist(true); if (get().needsMobileOnboarding) set({ needsMobileOnboarding: false, permSteps: true }) }
        return r
      } catch { return null }
    },

    // The native shell owns the profile. Never clear its local records when opening Settings.
    async signOut() { return (await import('../lib/gruntz-auth.js')).manageAccount() },
    async signOutAll() { return get().signOut() },

    // Old shortcuts and stored deep links cannot start a local session or change the service.
    async chooseLocalMode() { throw new Error('Sign in to use Gruntz.') },
    async connectToServer() { throw new Error('Sign in to your Gruntz account.') },
    async connectWithProvider() { throw new Error('Sign in to your Gruntz account.') },
    async disconnectServer(options) { return get().signOut(options) },

    // The diary calls this before acknowledging a durable save. A mobile file mirror is
    // written immediately, so closing the app just after a meal works like finishing a set.
    async flushNutrition() {
      if (MOBILE) await nativePersist(true)
      if (runtime.storeLag) {
        if (MOBILE) {
          const local = await nativeLoad()
          if (local && JSON.stringify(local.nutritionRecords) === JSON.stringify(get().S.nutritionRecords)) return
        }
        throw new Error('This device could not save your food diary. Free some storage and try again.')
      }
    },

    // Demo build only: drop the seeded example profile back in (Settings → "Reset demo data").
    // Dynamic import so the generator never ships in a self-hosted bundle.
    async resetDemo() {
      const { buildDemoState } = await import('../lib/demoSeed.js')
      markOwed(false)
      persist(Object.assign(clone(DEF), { accent: NEW_ACCENT }, buildDemoState()), false)
      // The demo's photos and videos were only ever in this browser, and the reset takes them too.
      await mediaStore.clearAll().catch(() => {})
    },

    billingChanged(uid, wasPro) {
      if (!get().user?.gruntz || get().user.id!==uid) return
      const nowPro=hasGruntzPro(uid)
      if(wasPro && !nowPro) { newSession();setSync({pending:false,lastError:null,offline:false,auth:false});return }
      setSync({})
      if (!wasPro && nowPro && get().ready && !runtime.adoptHold) void get().pullState()
    },
    // The native app resolves the current signed-in or local-only athlete.
    // Keep each athlete's existing copy, including a paused workout, on this device.
    async boot() {
      setRemoteAuth(null, null)
      try {
        localStorage.removeItem('gym_guest')
        const { restoreDeviceProfile } = await import('../lib/gruntz-auth.js')
        const user = await restoreDeviceProfile()
        if (!user) return get().setUser(null)
        await restoreFromMirror({ user })
        get().setUser(user, { adopt: true })
        await runtime.keeping
        await get().adoptProfile()
      } catch {
        get().setUser(null)
      } finally {
        finishBoot()
      }
    }
  }
})
