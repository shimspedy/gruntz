import { cloudAvailable, cloudEnabled, saveCloudEnabled, cloudRequest } from '../lib/gruntz-cloud.js'
import { hasGruntzPro } from '../lib/gruntz-pro.js'
import { mergeCloud } from './cloud-merge.js'

const eligible = user => !!(user?.gruntz && user.deviceLocal && user.id && cloudAvailable())
const validRevision = rev => Number.isSafeInteger(rev) && rev >= 0
const validCopy = data => validRevision(data.rev) && (data.rev === 0 ? data.state === null :
  !!data.wid && Array.isArray(data.state?.workouts) && Array.isArray(data.state.routines))
const invalid = () => Object.assign(Error('Invalid cloud response.'), {status:502, code:'invalid_response'})
const idle = { pending:false, auth:false, offline:false, lastError:null }

// A device account keeps its existing auth, file owner, diary and local billing.
// Only this optional data channel is networked. In particular, a 401 from the
// backup service must never wipe a profile, log the user out or unpair a phone.
export function cloudSync({ set, get, runtime, readOwner, setSync, persist, metaOf, writeSync,
  markOwed, confirmed, forgetSync }) {
  let timer = null, flight = null, deleting = null
  const writes = new Set()
  const enabledFor = user => eligible(user) && cloudEnabled(user.id)
  const active = user => !!get()?.cloudSyncEnabled && enabledFor(user) && hasGruntzPro(user.id)
  const owns = uid => !!uid && uid === get().user?.id && uid === readOwner() &&
    eligible(get().user) && !runtime.handedOver
  const ready = uid => owns(uid) && active(get().user) && get().ready && !runtime.sandbox &&
    !runtime.adoptHold && !runtime.adopting && !deleting
  const cancel = () => {
    clearTimeout(timer)
    timer = null
    flight?.controller.abort()
    flight = null
  }
  const disable = uid => {
    saveCloudEnabled(uid,false)
    cancel()
    set({ cloudSyncEnabled:false })
    setSync(idle)
  }
  const deleted = uid => {
    if (get().cloudSyncEnabled) disable(uid)
    forgetSync()
    markOwed(true)
    setSync({lastSynced:0})
  }
  const schedule = (delay = 1500) => {
    if (!ready(get().user?.id)) return
    clearTimeout(timer)
    setSync({pending:true})
    timer = setTimeout(() => { timer = null; void sync() },delay)
  }

  async function exchange(job, poll) {
    const { uid, controller } = job
    const current = () => flight === job && ready(uid)
    const request = (path,opts) => cloudRequest(uid,path,{...opts,signal:controller.signal})
    const {base,owed} = metaOf()
    if (poll && base && !owed) {
      const head = await request('/api/data/rev')
      if (!current()) return
      if (head.rev === base.rev && (!base.wid || head.wid === base.wid) && !metaOf().owed) {
        confirmed(get().S)
        return
      }
    }
    // Never send a blind replacement, even on first enable or after a restore.
    // Read the existing copy first and merge against the *current* local state
    // after the await. A conflicting writer gets the same treatment.
    let remote = await request('/api/data')
    for (let attempt = 0; current() && attempt < 3; attempt++) {
      if (!validCopy(remote)) throw invalid()
      if (!remote.state && (base?.rev > 0 || attempt > 0)) {
        // Another device deleted its backup. Don't silently recreate it.
        deleted(uid)
        return
      }
      const snapshot = get().S
      const merged = mergeCloud(snapshot,remote.state)
      if (merged.local !== snapshot) {
        persist(merged.local,false,false)
        if (!current()) return
        if (get().S !== merged.local) { schedule(); return }
      }
      let result = remote
      if (merged.upload) {
        const body = JSON.stringify({state:merged.state,baseRev:remote.rev,baseWid:remote.wid,stamped:true})
        try {
          writes.add(job)
          result = await request('/api/data',{method:'PUT',body})
        } catch (e) {
          if (e.status !== 409 || attempt >= 2) throw e
          remote = e.data
          continue
        } finally { writes.delete(job) }
        if (!current()) return
        if (!result.ok || !validRevision(result.rev) || !result.rev || !result.wid) throw invalid()
      }
      writeSync(result.rev,merged.local._ts,result.wid)
      if (get().S !== merged.local) {
        markOwed(true)
        schedule()
      } else {
        markOwed(false)
        confirmed(merged.local)
      }
      return
    }
  }

  async function sync({poll = false, manual = false} = {}) {
    const uid = get().user?.id
    if (!ready(uid)) return get().sync
    // A rejected entitlement can outlive this phone's cached receipt. Pause
    // automatic attempts until a manual retry, new sign-in or billing change.
    if (!manual && get().sync.lastError?.status === 402) return get().sync
    if (flight) return flight.promise
    clearTimeout(timer)
    timer = null
    const job = flight = {uid, controller:new AbortController()}
    job.promise = exchange(job,poll).catch(e => {
      if (flight !== job || !owns(uid)) return
      if (!active(get().user)) { setSync(idle); return }
      const status = e.status || 0
      setSync({pending:true, offline:!status, auth:status === 401,
        lastError:{status, code:e.code || (status ? 'http' : 'network')}})
    }).finally(() => {
      if (flight === job) flight = null
    }).then(() => get().sync)
    return job.promise
  }

  async function setCloudSyncEnabled(on) {
    const uid = get().user?.id
    if (!owns(uid) || deleting) throw Error('Sign in to Gruntz again.')
    if (!on) { disable(uid); return get().sync }
    if (!hasGruntzPro(uid)) throw Error('Cloud sync requires Gruntz Pro.')
    saveCloudEnabled(uid,true)
    set({cloudSyncEnabled:true})
    setSync({...idle,pending:true})
    return sync()
  }

  async function remove(proof) {
    const uid = get().user?.id
    if (!owns(uid) || deleting) throw Error('Sign in to Gruntz again.')
    const job = deleting = {uid}
    try {
      // Capacitor cannot retract a native PUT that is already dispatched.
      // Drain that write before DELETE so it cannot arrive after the removal.
      disable(uid)
      const pending = [...writes].filter(x => x.uid === uid)
      if (pending.length) await Promise.all(pending.map(x => x.promise))
      if (!owns(uid)) throw Error('Sign in to Gruntz again.')
      const response = await cloudRequest(uid,'/api/data',{method:'DELETE',proof})
      if (!owns(uid) || response.ok !== true) throw Error('Cloud removal was not confirmed.')
      deleted(uid)
      return get().sync
    } finally {
      if (deleting === job) deleting = null
    }
  }
  return {
    enabledFor, active, schedule, sync, cancel,
    flush() { if (timer) void sync() },
    async removeForClosure(proof) {
      if (!proof?.access_token) throw Error('Sign in to Gruntz again.')
      if (cloudAvailable()) await remove(proof)
    },
    actions:{ cloudSyncEnabled:false, setCloudSyncEnabled, deleteCloudBackup:() => remove() }
  }
}
