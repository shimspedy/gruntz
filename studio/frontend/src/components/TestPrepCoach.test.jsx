// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { CONSENT_VERSION } from '../lib/coach.js'
import { allowAi, consentTarget, _resetAiConsent, withdrawAi } from '../lib/coach-consent.js'
import { requestGruntzCoach } from '../lib/gruntz-coach.js'
import { gruntzCoachSession, gruntzCoachDisclosure, resetGruntzCoach } from '../lib/gruntz-coach-session.js'
import { setGruntzBillingAccount } from '../lib/gruntz-pro.js'
import { testPrepDraft } from './TestPrep.jsx'

vi.mock('../lib/mobile.js', async original => ({
  ...await original(), MOBILE: true, readJsonFile: async () => null, writeJsonFile: async () => {},
}))

afterEach(() => {
  resetGruntzCoach()
  _resetAiConsent()
  setGruntzBillingAccount(null)
  localStorage.clear()
  delete window.__GRUNTZ_HOST__
  delete window.ReactNativeWebView
})

it('uses the normal account-scoped Coach pipeline only after explicit consent', async () => {
  const user = {id:'native-private-id', name:'private-person', gruntz:true,deviceLocal:true}
  const sent = []
  window.__GRUNTZ_HOST__ = {uid:user.id, signedIn:true, pro:true, military:true, name:user.name}
  window.ReactNativeWebView = { postMessage(raw) {
    const message = JSON.parse(raw)
    sent.push(message)
    const result = {text:JSON.stringify({answer:'Your suggested week.'})}
    window.dispatchEvent(new CustomEvent('gruntz-reply', {detail:{id:message.id,ok:true,result}}))
  }}
  localStorage.setItem('gym_owner',user.id)
  setGruntzBillingAccount(user.id)
  const S = {
    routines:[], workouts:[], week:{}, unit:'kg',
    coach:{consent:{version:CONSENT_VERSION,agreedAt:'2026-12-15'},profile:{goal:'endurance',daysPerWeek:3}},
  }
  const session = gruntzCoachSession(user)
  const target = consentTarget(gruntzCoachDisclosure(session),'server')
  const question = testPrepDraft('navy_prt','run',4,true)
  const send = async ensureAiConsent => {
    await requestGruntzCoach(session, 'ask', question, {
      ensureAiConsent, getState:()=>({S,user}), vitalsForCoach:async()=>null, routinesForCoach:async()=>[],
    })
    await vi.waitFor(()=>expect(session.job).toBeNull())
  }
  // Even if the prompt resolves, only an actual opt-in permits the AI call.
  await send(async()=>{})
  expect(sent).toEqual([])
  await send(()=>allowAi(target))
  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({action:'coach',payload:{kind:'ask',consent:true,payload:{question}}})
  expect(JSON.stringify(sent)).not.toContain(user.id)
  expect(JSON.stringify(sent)).not.toContain(user.name)
  expect(session.pending).toMatchObject({kind:'ask',answer:'Your suggested week.'})
  await withdrawAi(target.key)
  await send(async()=>{})
  expect(sent).toHaveLength(1)
})
