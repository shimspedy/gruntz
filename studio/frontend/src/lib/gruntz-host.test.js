// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { host, requestNative } from './gruntz-host.js'
import { callGruntzCoach, callGruntzNutrition, restoreDeviceProfile } from './gruntz-auth.js'
import { hasGruntzPro, setGruntzBillingAccount, subscribeGruntzAccess } from './gruntz-pro.js'
import { cloudRequest, saveCloudEnabled } from './gruntz-cloud.js'
import { shareExport, shareExportBlob } from './mobile.js'

let sent
const current = { uid: 'gruntz-1', name: 'Ana', signedIn: true, pro: true, military: true, entry: 'home' }
function update(value) {
  window.__GRUNTZ_HOST__ = value
  window.dispatchEvent(new Event('gruntz-host'))
}
function reply(request, result, failure) {
  window.dispatchEvent(new CustomEvent('gruntz-reply', { detail: { id: request.id, ok: !failure, result, ...failure } }))
}
beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('gym_owner', current.uid)
  sent = []
  window.ReactNativeWebView = { postMessage: raw => sent.push(JSON.parse(raw)) }
  setGruntzBillingAccount(current.uid)
  update(current)
})
afterEach(() => {
  delete window.__GRUNTZ_HOST__
  delete window.ReactNativeWebView
  localStorage.clear()
  setGruntzBillingAccount(null)
})

it('requires a native profile and a bridge before loading a local copy', async () => {
  expect(await restoreDeviceProfile()).toEqual({id: current.uid, name: current.name, gruntz: true, deviceLocal: true})
  delete window.ReactNativeWebView
  expect(host()).toBeNull()
  expect(await restoreDeviceProfile()).toBeNull()
  expect(hasGruntzPro()).toBe(false)
  await expect(requestNative('paywall')).rejects.toMatchObject({code:'unavailable'})
})

it('resolves replies only for the originating action and profile', async () => {
  const first = requestNative('account')
  const second = requestNative('paywall')
  reply(sent[1], { ok:true })
  await expect(second).resolves.toEqual({ok:true})
  update({ ...current, uid: 'gruntz-2' })
  await expect(first).rejects.toMatchObject({status:401})
  expect(hasGruntzPro()).toBe(false)
  await expect(requestNative('external-url')).rejects.toMatchObject({status:503})
  expect(sent).toHaveLength(2)
})

it('allows existing guest Pro access to local content without allowing remote use', async () => {
  const notify = vi.fn()
  const unsubscribe = subscribeGruntzAccess(notify)
  update({ ...current, signedIn:false })
  expect(hasGruntzPro()).toBe(true)
  await expect(callGruntzCoach(current.uid, {consent:true})).rejects.toMatchObject({status:401})
  await expect(cloudRequest(current.uid,'/api/data')).rejects.toMatchObject({status:401})
  update({ ...current, pro:false })
  expect(notify).toHaveBeenCalledTimes(2)
  unsubscribe()
  expect(hasGruntzPro()).toBe(false)
  await expect(callGruntzNutrition(current.uid, {consent:true})).rejects.toMatchObject({status:402})
  expect(sent).toHaveLength(0)
})

it('enforces consent and passes only the approved inference request', async () => {
  await expect(callGruntzCoach(current.uid, {})).rejects.toMatchObject({code:'consent'})
  const result = callGruntzCoach(current.uid, {kind:'ask',payload:{question:'Routine?'},consent:true,token:'ignored'})
  expect(sent[0]).toMatchObject({type:'gruntz',action:'coach'})
  expect(sent[0].payload).toEqual({kind:'ask',payload:{question:'Routine?'},consent:true})
  reply(sent[0], {text:'Answer'})
  await expect(result).resolves.toEqual({text:'Answer'})
  const meal = callGruntzNutrition(current.uid, {consent:true,kind:'describe',text:'banana'})
  expect(sent[1].payload).toEqual({feature:'nutrition',input:{consent:true,kind:'describe',text:'banana'}})
  reply(sent[1], {result:{grams:100}})
  await expect(meal).resolves.toMatchObject({result:{grams:100}})
})

it('requires opt-in and verifies the account before and after sync', async () => {
  const uid = current.uid
  await expect(cloudRequest(uid,'/api/data')).rejects.toMatchObject({status:402})
  saveCloudEnabled(uid, true)
  await expect(cloudRequest(uid,'/api/other')).rejects.toMatchObject({status:403})
  const write = cloudRequest(uid,'/api/data',{method:'PUT',body:'{"baseRev":1}'})
  expect(sent[0].payload).toEqual({method:'PUT',path:'/api/data',body:{baseRev:1}})
  reply(sent[0], {rev:2}, {status:409, code:'conflict'})
  await expect(write).rejects.toMatchObject({status:409, data:{rev:2}})
  const read = cloudRequest(uid, '/api/data')
  localStorage.setItem('gym_owner', 'other')
  reply(sent[1], {rev:2})
  await expect(read).rejects.toMatchObject({status:401})
})

it('opens the native share sheet for JSON backups and rejects oversized archives', async () => {
  const task = shareExport('{"name":"Zoë"}', 'Gruntz.json')
  await vi.waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0].action).toBe('share')
  expect(Buffer.from(sent[0].payload.base64,'base64').toString()).toBe('{"name":"Zoë"}')
  reply(sent[0], true)
  await expect(task).resolves.toBe(true)
  await expect(shareExportBlob({size:25*1024*1024}, 'archive.zip')).rejects.toThrow('too large')
})

it('boots offline and restores the same athlete after the host switches profile', async () => {
  const { useStore } = await import('../store/useStore.js')
  const state = () => useStore.getState()
  await state().boot()
  expect(state().ready).toBe(true)
  expect(state().user?.id).toBe(current.uid)
  expect(state().needsMobileOnboarding).toBe(false)
  expect(state().permSteps).toBe(false)
  state().update(s => { s.routines = [{id:'a',name:'AM training',ex:[]}] })
  update({...current,uid:'local',signedIn:false,pro:false})
  await state().boot()
  expect(state().user?.id).toBe('local')
  expect(state().S.routines.some(r => r.id === 'a')).toBe(false)
  update(current)
  await state().boot()
  expect(state().user?.id).toBe(current.uid)
  expect(state().S.routines.some(r => r.id === 'a')).toBe(true)
}, 20000)
