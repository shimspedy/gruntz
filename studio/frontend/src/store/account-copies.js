import { saveCoachDevice } from '../lib/coach-device.js'
import { clearNutritionReminders } from '../lib/nutrition-native.js'
import { unlink as unlinkNutrition } from '../lib/sister-nutrition.js'
import { api, setRemoteAuth } from '../lib/api.js'
import { t } from '../lib/i18n.js'
import { MOBILE, nativeLoad, readJsonFile, writeJsonFile } from '../lib/mobile.js'
import { mergeStates, localExtras, resetIdsOf, entryKey } from '../lib/sync-merge.js'
import { pendingRefCount } from '../lib/media-owed.js'
import { keptHashes } from '../lib/media-refs.js'
import { mediaStore, mediaStoreInUse } from '../lib/media-store.js'
import { forgetRemote } from '../lib/remote.js'
import { sanitizeAccent } from '../lib/accent.js'
import { pushSupported, disablePush } from '../lib/push.js'
import { KEY, SYNC_KEY, DIRTY_KEY, SYNCED_AT_KEY, SYNCED_FP_KEY, STASH_KEY, STASH_FILE, MIRROR_OWNER_FILE, DEF,
  clone, freshState, hasData } from './store-state.js'

// Preserve account ownership across adoption, sign-out, device changes and file recovery.
export function accountCopies({ set, get, runtime,
  adoptOwed, releaseAdopt, meta, metaOf, writeSync, dropSync, markOwed, localChanged, owesOwn,
  deviceOnly, prepareBilling, setSync, reached, failed, confirmed, serverBase, currentSession,
  isCurrent, nativePersist, readOwner, persist, mergeInto, carryActive, adopt, claimSaved,
  syncFromSaved }) {
  // Forget where this device stood with the server — a different account, a sign-out. The copy
  // that replaces it descends from no revision and owes nothing.
  const forgetSync = () => {
    meta.set(get().S, { base: null, owed: false })
    runtime.offlineChanges = false   // a push the previous account owed is not this one's to announce
    try { for (const k of [SYNC_KEY, DIRTY_KEY, SYNCED_AT_KEY, SYNCED_FP_KEY]) localStorage.removeItem(k) } catch { /* nothing to keep */ }
    runtime.fpOf = null
  }

  // Everything a sign-out leaves behind on this device, whichever way it was triggered. The owner
  // goes before the wiped copy is written: another tab must learn that the copy is nobody's before
  // it sees the new copy, or it joins its own copy of the account into it (QA 2026-10-06).
  const clearLocalSession = () => {
    setRemoteAuth(null, null)
    const hadMedia = keptHashes(get().S).size > 0
    get().setUser(null)
    localStorage.removeItem('gym_guest')
    forgetSync()
    releaseAdopt()   // the copy it was about is gone
    localStorage.removeItem(KEY)
    localStorage.removeItem('gym_owner_name')
    localStorage.removeItem('gym_owner')
    runtime.seenOwner = null   // a guest's tab now: it joins what other signed-out tabs save (as setUser)
    runtime.handedOver = false
    // Signed out, this device is nobody's: the sign-in screen is in the instance's language.
    persist(freshState(), false)
    // The openNutrition link (lib/sister-nutrition.js) is this device's, but what it cached is what
    // the signed-out person ate: on a shared device it must not show on the next account's Home,
    // report or month story. Their token goes too; linking again is one code.
    unlinkNutrition().catch(() => {})
    clearNutritionReminders().catch(() => {})
    setSync({ offline: false, auth: false, lastError: null, pending: false, lastSynced: 0 })
    // On a phone the file is wiped with it, now rather than after the usual wait: a start in
    // between would open in local mode on the signed-out account's data, since that boot takes
    // the file whenever storage holds nothing.
    const wiped = MOBILE ? nativePersist(true) : null
    // The phone Coach's waiting proposal (lib/coach-device.js) is a plan made from the signed-out
    // account's log: the next person must not be offered it. How the Coach runs (and its key,
    // the device owner's choice) stays. After the state file, which must not wait for it.
    const coachGone = MOBILE ? Promise.resolve(wiped).then(() => saveCoachDevice({ pending: null })).catch(() => {}) : null
    // The account's photos and videos go with its copy (a shared device keeps nothing of it),
    // except the ones a stash still refers to — whatever was pending is in a stash by now
    // (signOut refuses otherwise) and comes back with it. A file picked from here on is kept.
    // After the state file, which is the one write a sign-out must not be kept waiting for. Also
    // when the copy refers to no media any more: a photo removed in the last hour, or one whose
    // exercise was deleted, is still in the store until the local clean-up's grace has passed,
    // and on a shared device it must not outlast the sign-out. The app's sync opens the store at
    // start (lib/media-sync.js), so there this always runs; only a store nothing has opened is
    // left alone, since nothing can have been put into it.
    if (hadMedia || mediaStoreInUse()) {
      const since = Date.now()
      Promise.resolve(wiped).then(() => readStashes())
        .then(all => mediaStore.retainOnly(new Set(Object.values(all).flatMap(e => [...keptHashes(e?.state)])), { keepPutAfter: since }))
        .catch(() => {})
    }
    return MOBILE ? Promise.all([wiped, coachGone, forgetRemote()]).then(([w]) => w) : wiped
  }

  /* The changes a forced sign-out or disconnect keeps, so that no change is ever lost silently.
     Keyed by server and account — '' for the server of a phone whose pairing was lost with its
     address — in localStorage and, on a phone, in a file beside the state mirror, since the
     sign-out wipes the rest. */
  const stashKey = (server, uid) => (server || '') + '|' + uid
  const readStashes = async () => {
    let all = {}
    try { all = JSON.parse(localStorage.getItem(STASH_KEY)) || {} } catch { /* none */ }
    if (MOBILE) { const f = await readJsonFile(STASH_FILE); if (f && typeof f === 'object') for(const [key,value] of Object.entries(f)){ if(!all[key] || (value?.at||0)>=(all[key]?.at||0))all[key]=value } }
    return all
  }
  // True when at least one durable copy of the stashes was written.
  const writeStashes = async all => {
    const empty = !Object.keys(all).length
    let ok = false
    try { if (empty) localStorage.removeItem(STASH_KEY); else localStorage.setItem(STASH_KEY, JSON.stringify(all)); ok = true } catch { /* full */ }
    if (MOBILE) {
      await writeJsonFile(STASH_FILE, all)
      const back = await readJsonFile(STASH_FILE)
      ok = ok || (!!back && JSON.stringify(back) === JSON.stringify(all))
    }
    set({ keptRev: get().keptRev + 1 })
    return ok || empty
  }
  // A different account signing in on a copy whose session ended without a sign-out (it expired,
  // was revoked, the server no longer knows the account) — or on a live one that still owes it or
  // runs a workout: the copy goes, as it always has — it
  // must not be pushed into the new account — but it is kept aside first, the way a forced
  // sign-out keeps what it owed, for when that account comes back. Not only what it owed: a copy
  // in step with a server that has since lost the account (rebuilt, the account deleted, the data
  // directory gone) is the last one there is, and a workout running here never reached any server.
  // A proper sign-out clears the owner first, so a shared device keeps nothing after one. Written
  // to localStorage right here, since setUser wipes the copy straight after; on a phone the file
  // follows, and pairing waits for it (`keeping`) before it goes on. Kept changes can be saved as a
  // backup file from Settings (keptState), to import into another profile.
  const keepForPrevious = (uid, wasHeld = false) => {
    syncFromSaved()
    const S = get().S
    if (!hasData(S) && !S.active && !pendingRefCount(S)) return
    // Still signed in (an account switch on a live session): its server has the copy, so only
    // what it owes and a running workout are kept, as before.
    // A copy still held for that account's sign-in question (an adoption another sign-in cut
    // short) is kept too, marked like stashOwed marks one, to be asked about again.
    const live = get().user?.id === uid
    const held = live && wasHeld && hasData(S)
    if (live && !deviceOnly() && !held && !(owesOwn() && hasData(S)) && !pendingRefCount(S) && !S.active) return
    const server = serverBase()
    const key = stashKey(server, uid)
    let all = {}
    try { all = JSON.parse(localStorage.getItem(STASH_KEY)) || {} } catch { /* none */ }
    const prev = all[key]?.state
    const state = prev ? mergeStates(S, prev) : clone(S)
    state.active = carryActive(S, state) || carryActive(prev, state) || null
    // The name comes from beside the owner when the account is no longer signed in here (its
    // session ended), so the screens say whose changes these are rather than an id.
    let name = get().user?.id === uid ? get().user.name || '' : ''
    if (!name) { try { name = localStorage.getItem('gym_owner_name') || '' } catch { /* the id then */ } }
    const entry = { server: server || null, uid, name, at: Date.now(), state, ...(held || all[key]?.adopt ? { adopt: true } : {}) }
    all[key] = entry
    // A second full copy beside the first may not fit (a profile near the size limit): the copy
    // in storage is wiped next anyway, so it makes the room.
    const v = JSON.stringify(all)
    try { localStorage.setItem(STASH_KEY, v) }
    catch {
      try { localStorage.removeItem(KEY); localStorage.setItem(STASH_KEY, v) } catch { /* still full — the file may still take it */ }
    }
    set({ keptRev: get().keptRev + 1 })
    if (MOBILE) runtime.keeping = readStashes().then(f => writeStashes({ ...f, [key]: entry })).catch(() => {})
  }
  // What a sign-out or disconnect answers when something is owed: how many changes, and how many
  // photos or videos, when there are any.
  const owedResult = (left, extra = {}) => ({ owed: true, count: left.count, ...(left.media ? { media: left.media } : {}), ...extra })
  const stashOwed = async () => {
    const user = get().user
    if (!user) return true
    const all = await readStashes()
    const server = serverBase()
    const key = stashKey(server, user.id)
    const prev = all[key]?.state
    const state = prev ? mergeStates(get().S, prev) : clone(get().S)
    // Each running workout in the kept copy's unit (carryActive), never a kg session under lb.
    state.active = carryActive(get().S, state) || carryActive(prev, state) || null
    // Kept while a sign-in's question was open: a copy that was never this account's, added back
    // like an answered "Add them" (applyStash), the account's settings and history first.
    const adopt = runtime.adoptHold || !!all[key]?.adopt
    all[key] = { server: server || null, uid: user.id, name: user.name || '', at: Date.now(), state, ...(adopt ? { adopt: true } : {}) }
    return writeStashes(all)
  }
  // A workout running here is never on the server (a push leaves `active` out), so a sign-out
  // with nothing owed used to wipe it. It is kept aside the way owed changes are, on its own:
  // the rest of the copy is the server's already, and a shared device keeps no more of the
  // account than it has to. It comes back on the next sign-in here as this account (applyStash).
  const stashActive = async () => {
    const user = get().user
    const a = get().S.active
    if (!user || !a) return true
    const all = await readStashes()
    const server = serverBase()
    const key = stashKey(server, user.id)
    const prev = all[key]?.state
    const state = prev ? clone(prev) : Object.assign(clone(DEF), { _ts: 0, unit: get().S.unit || 'kg' })
    state.active = clone(carryActive(get().S, state))
    all[key] = { server: server || null, uid: user.id, name: user.name || '', at: Date.now(), state }
    return writeStashes(all)
  }
  // A sign-out ends the rest and the hold running on this device: the countdown must not go on
  // over the sign-in screen, or ring for an account that has left. Before the logout request,
  // while the session can still call the server push off. A hold hands back what it held first.
  const stopTimers = async () => {
    try {
      const ui = (await import('./useUI.js')).useUI.getState()
      ui.abandonWork?.()
      ui.stopRest?.()
    } catch { /* no timers to stop */ }
  }
  // A signed-out browser must stop getting the account's reminders and rest alerts. Web only (the
  // phones have no service worker), skipped where notifications were never allowed, and a failure
  // never holds up the sign-out (a row whose browser side did go is pruned on the server's next send).
  const DROP_PUSH_WAIT_MS = 1500
  const dropPush = async () => {
    if (MOBILE || !pushSupported() || Notification.permission !== 'granted') return
    // At most a moment's wait (review 1.4.6): offline, the service worker and the request could
    // hold the sign-out for 8 s and the button looked dead. What has not finished by then goes on
    // by itself; the server also drops a subscription it can no longer deliver to.
    await Promise.race([disablePush().catch(() => {}), new Promise(r => setTimeout(r, DROP_PUSH_WAIT_MS))])
  }

  // Back on the server and account a forced sign-out or disconnect left: the kept changes are
  // merged in like a conflict (lib/sync-merge.js), marked owed and pushed, and the stash goes.
  // If the push does not land, the copy itself owes them from here and nothing wipes it.
  const applyStash = async () => {
    const user = get().user
    if (!user) return
    const tok = currentSession()
    const all = await readStashes()
    if (!isCurrent(tok)) return
    const exact = stashKey(serverBase(), user.id)
    const keys = Object.keys(all).filter(k => k === exact || (all[k]?.uid === user.id && !all[k]?.server))
    if (!keys.length) return
    const S = get().S
    let merged = S
    for (const k of keys) merged = all[k].adopt ? mergeStates(merged, all[k].state, { prefer: 'a' }) : mergeStates(merged, all[k].state)
    merged = Object.assign(clone(DEF), merged)
    // A kept running workout comes back in the unit of the copy it joins: the account may have
    // switched to lb (converting every weight) since it was kept in kg.
    merged.active = S.active || keys.map(k => carryActive(all[k].state, merged)).find(Boolean) || null
    persist(merged, false)
    markOwed(true)
    if(deviceOnly()) await get().flushNutrition()
    if (MOBILE) await nativePersist(true)   // the durable copy holds it before the stash goes
    await get().pushState()
    // Another account since: the stash stays as it is (that switch kept this copy aside again).
    // Read once more, so a stash written meanwhile is not written over with the older read.
    if (!isCurrent(tok)) return
    const now = await readStashes()
    if (!isCurrent(tok)) return
    for (const k of keys) delete now[k]
    await writeStashes(now)
  }

  // "Keep profile as is": what this device held before the sign-in leaves the screen, but not the
  // device. It is kept aside like a kept change (its own key, never added back on its own) and can
  // be saved as a backup file from Settings, in case the answer was the wrong one.
  const keepAside = async (S, name, keepUid) => {
    if (!hasData(S)) return
    const state = clone(S)
    const all = await readStashes()
    const uid = keepUid || 'device-' + Date.now().toString(36)
    all[stashKey(serverBase(), uid)] = { server: serverBase() || null, uid, name, at: Date.now(), state }
    await writeStashes(all)
    set({ keptRev: get().keptRev + 1 })
  }
  const keepDeviceCopy = () => keepAside(get().S, t('This device, before signing in'))

  // adoptProfile's work (see there). Every way out answers the question — releaseAdopt — before
  // the decision is written and pushed; only a server that could not be reached leaves it owed.
  // An adoption another sign-in (or a sign-out, a new pairing) overtook: it answers nothing and
  // leaves the hold, the mark and the copy to the session that follows (GHSA-656w-p99j-x8hf).
  const STALE = Object.freeze({ adopted: false, added: false, stale: true })
  const runAdopt = async (ask, { alwaysAsk = false } = {}, tok = currentSession()) => {
    const gone = () => !isCurrent(tok)
    if (runtime.pulling) await runtime.pulling
    if (gone()) return STALE
    // An adoption resumed after a restart is the sign-in's own: whether this copy already belonged
    // to the account was decided then — boot's sign-in sees the owner that sign-in wrote.
    await prepareBilling(get().user)
    if (gone()) return STALE
    if (deviceOnly()) {
      releaseAdopt()
      await applyStash()
      if(gone()) return STALE
      claimSaved()
      setSync({held:false,pending:false,auth:false,offline:false,lastError:null})
      return {adopted:false,added:false,deviceOnly:true}
    }
    const owedMark = adoptOwed()
    const sameAccount = owedMark ? !!owedMark.rejoined : runtime.rejoined
    if (owedMark?.alwaysAsk) alwaysAsk = true
    let res
    try { res = await api('/api/data') }
    catch (e) {
      if (gone()) return STALE
      failed(e)
      // Nothing decided: with a sign-in that marked it, sync stays held and the next check asks
      // again (checkRev); a bare call has nothing to hold for.
      if (!owedMark) releaseAdopt()
      throw e   // the caller's toast: sign-in needed the server anyway
    }
    if (gone()) return STALE
    let { state, rev } = res
    reached()
    let asked = false
    const askAbout = async extras => {
      if (!(extras.workouts || extras.bodyweight || extras.customEx || extras.routines || extras.setup) || typeof ask !== 'function') return false
      asked = true
      return !!(await ask(extras))
    }
    // The question can stay open for minutes: what is applied is the server's copy once it
    // closes. Unreachable by then, the copy read before it stands — its revision is older than
    // the server's, so the next pull still brings in what changed.
    const reread = async () => {
      if (!asked) return
      try { const r = await api('/api/data'); if (r && r.state) ({ state, rev } = r) } catch { /* the first read */ }
    }
    const takeServer = () => {
      const copy = sanitizeAccent(Object.assign(clone(DEF), state))
      copy.active = carryActive(get().S, copy)
      if (rev != null) adopt(copy, rev)
      else { dropSync(); persist(copy, false, false); markOwed(false) }
      confirmed(get().S)
    }
    const S0 = get().S
    if (!state) {
      const push = hasData(S0) && (!alwaysAsk || sameAccount || await askAbout(localExtras(S0, null)))
      if (gone()) return STALE
      releaseAdopt()
      if (hasData(get().S) && !push) {
        if (asked) await keepDeviceCopy()
        if (gone()) return STALE
        takeServer()
        await applyStash()
        return { adopted: true, added: false }
      }
      markOwed(false)
      if (push) { if (rev != null) writeSync(rev, 0); runtime.forceNext = true; await get().pushState() }
      else { if (rev != null) writeSync(rev, 0); confirmed(get().S) }
      if (gone()) return STALE
      await applyStash()
      return { adopted: false, added: false }
    }
    if (sameAccount) {
      // This copy already belongs to the account: a phone paired again after its token was
      // refused, a browser signed in again after its session ended. It may hold days the server
      // never saw — new workouts, but also edits to routines and settings, which the question
      // below never covered. Merged like a conflict between two devices (the union of entries,
      // the later edit of each routine, the newer copy's settings) and pushed against the
      // server's revision. Only a copy with nothing of its own since its base takes the
      // server's as it is, so an entry deleted elsewhere meanwhile stays deleted.
      releaseAdopt()
      const S = get().S
      const { base, owed } = metaOf()
      if (!hasData(S) || (!owed && base && !localChanged(S))) {
        takeServer()
        await applyStash()
        return { adopted: true, added: false, merged: false }
      }
      mergeInto(S, state, rev)
      await get().pushState()
      if (gone()) return STALE
      await applyStash()
      return { adopted: true, added: false, merged: true }
    }
    // The question is about what this copy held when the sign-in began (the marker's `pre`). What
    // was logged since — while an adoption that could not reach the server kept sync held — is
    // this account's own already: never offered as "logged while signed out", never dropped by
    // "Keep profile as is", but merged like any change of the account's.
    const pre = owedMark?.pre
    const keep = await askAbout(localExtras(pre ? splitByPre(S0, pre).before : S0, state))
    if (gone()) return STALE
    await reread()
    if (gone()) return STALE
    releaseAdopt()
    if (keep) {
      const S = get().S
      const merged = Object.assign(clone(DEF), mergeStates(state, S, { prefer: 'a' }))
      merged.active = carryActive(S, merged)
      // The account's plan wins; a day it has nothing planned for takes the device's.
      for (const f of ['week', 'dayPlan']) {
        const mine = S[f] && typeof S[f] === 'object' ? S[f] : {}
        merged[f] = { ...mine, ...(merged[f] || {}) }
      }
      persist(merged, false)
      if (rev != null) writeSync(rev, 0, state?._wid)
      else dropSync()
      await get().pushState()
      if (gone()) return STALE
      await applyStash()
      return { adopted: true, added: true }
    }
    const later = pre ? splitByPre(get().S, pre).later : null
    if (asked) await keepDeviceCopy()
    if (gone()) return STALE
    takeServer()
    if (later) {
      const S = get().S
      const merged = Object.assign(clone(DEF), mergeStates(S, later, { prefer: 'a' }))
      merged.active = S.active || null
      persist(merged, false)
      if (rev != null) writeSync(rev, 0, state?._wid)
      else dropSync()
      await get().pushState()
      if (gone()) return STALE
    }
    await applyStash()
    return { adopted: true, added: false }
  }
  // A copy's workouts, weigh-ins and custom exercises split by the names a sign-in recorded when it
  // began (`pre`, see setUser): `before` holds what was there then, `later` — null when nothing
  // is — what was logged since, with the custom exercises its workouts use, in this copy's unit.
  const ADOPT_FIELDS = ['workouts', 'bodyweight', 'customEx']
  const splitByPre = (S, pre) => {
    const before = { ...S }
    const later = { _ts: S._ts, unit: S.unit, ...(S.unitSet ? { unitSet: S.unitSet } : {}) }
    let any = false
    for (const f of ADOPT_FIELDS) {
      const had = new Set(Array.isArray(pre?.[f]) ? pre[f] : [])
      const xs = Array.isArray(S[f]) ? S[f].filter(x => x != null) : []
      before[f] = xs.filter(x => had.has(entryKey(f, x)))
      later[f] = xs.filter(x => !had.has(entryKey(f, x)))
      if (later[f].length) any = true
    }
    if (!any) return { before, later: null }
    const used = new Set(later.workouts.flatMap(w => (Array.isArray(w?.entries) ? w.entries : []).map(e => e?.id)))
    later.customEx = [...later.customEx, ...before.customEx.filter(c => used.has(c.id))]
    return { before, later }
  }
  const preOf = S => {
    const ids = resetIdsOf(S)
    return Object.fromEntries(ADOPT_FIELDS.map(f => [f, ids[f] || []]))
  }

  // The file mirror is the durable copy: WebView storage can be evicted while the files
  // directory survives. A mirror newer than what localStorage holds is a change this phone made
  // and may not have sent — it is taken, and owed. Only the paired account's own, though, and
  // only the copy the owner file says was written (saveMirror): one another account left there,
  // or one the file never finished replacing, is not this account's latest — taken, it used to
  // be pushed into whichever account was paired now. And it goes without the revision storage
  // quotes, so the pull merges it with the server's copy (its first-sync path): the file can
  // still hold a copy the server has since moved past, and a merge brings back at most what was
  // deleted meanwhile, where a push with a matching baseRev dropped the other side's work.
  const restoreFromMirror = async remote => {
    const saved = await nativeLoad()
    if (!saved || (saved._ts || 0) <= (get().S._ts || 0)) return
    const of = await readJsonFile(MIRROR_OWNER_FILE)
    const who = remote?.user?.id || null
    let owner = null
    try { owner = localStorage.getItem('gym_owner') } catch { /* evicted along with the copy */ }
    if (!who || of?.owner !== who || (owner && owner !== who) || of.ts !== (saved._ts || 0)) return
    try { if (!owner) localStorage.setItem('gym_owner', who) } catch { /* setUser writes it again */ }
    runtime.seenOwner = readOwner()
    persist(sanitizeAccent(Object.assign(clone(DEF), saved)), false, false)
    dropSync()
    markOwed(true)
  }

  return { forgetSync, clearLocalSession, stashKey, readStashes, writeStashes, keepForPrevious, owedResult,
    stashOwed, stashActive, stopTimers, dropPush, applyStash, keepAside, runAdopt, preOf,
    restoreFromMirror }
}
