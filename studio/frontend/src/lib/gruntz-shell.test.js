// @vitest-environment happy-dom
import { it, expect } from 'vitest'
import { withNativeHost, recordFinishedSession } from './gruntz-shell.js'

it('waits for the Android host, starts once, and only reports completed work', async () => {
  let starts = 0
  const events = []
  withNativeHost(() => { starts++ })
  expect(starts).toBe(0)
  window.ReactNativeWebView = { postMessage(raw) {
    const msg = JSON.parse(raw)
    events.push(msg)
    window.dispatchEvent(new CustomEvent('gruntz-reply',{detail:{id:msg.id,ok:true}}))
  } }
  window.__GRUNTZ_HOST__ = {uid:'local-device', pro:false, signedIn:false}
  window.dispatchEvent(new Event('gruntz-host'))
  window.dispatchEvent(new Event('gruntz-host'))
  expect(starts).toBe(1)
  const start = Date.now()
  const w = {id:'session-1',start,end:start+1200000,entries:[{id:'push-up',sets:[{done:false,r:12}]}]}
  await recordFinishedSession(w)
  expect(events).toHaveLength(0)
  w.entries[0].sets.push({done:true,r:8},{done:true,r:11})
  await recordFinishedSession(w)
  expect(events[0].action).toBe('finished')
  expect(events[0].payload).toEqual({id:w.id,minutes:20,entries:[{id:'push-up',sets:2,reps:19}]})
  delete window.__GRUNTZ_HOST__
  delete window.ReactNativeWebView
})
