// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { todayISO } from '../lib/format.js'
import { arrange, setCardState, placeCard } from '../lib/page-layout.js'
import { GruntzHome, GruntzProgress, hasRoutineSchedule, missionForToday, useMission } from './GruntzTools.jsx'

let root
afterEach(async () => {
  if (root) await act(async () => root.unmount())
  root = undefined
  delete globalThis.IS_REACT_ACT_ENVIRONMENT
  delete window.__GRUNTZ_HOST__
  delete window.ReactNativeWebView
})

it('keeps military and nutrition cards independently customizable on Home and Stats', () => {
  const S = {}
  const cards = ['gruntz', 'nutrition', 'streak']
  expect(arrange(S, 'home', cards)).toEqual(cards)
  setCardState(S, 'home', 'gruntz', 'hidden')
  expect(arrange(S, 'home', cards)).toEqual(['nutrition','streak'])
  expect(arrange(S, 'stats', ['gruntz', 'totals'])).toEqual(['totals','gruntz'])
  setCardState(S, 'home', 'gruntz', 'shown')
  placeCard(S, 'home', 'nutrition', 'gruntz')
  expect(arrange(S, 'home', cards)).toEqual(['nutrition','gruntz','streak'])
  setCardState(S, 'stats', 'gruntz', 'hidden')
  expect(arrange(S, 'stats', ['gruntz','totals'])).toEqual(['totals'])
  expect(arrange(S, 'home', cards)).toContain('gruntz')
})

it('keeps recovery days free when a routine schedule replaces the onboarding week', () => {
  const S = { routines:[{id:'a'}], week:{2:['a']}, workouts:[] }
  expect(hasRoutineSchedule(S)).toBe(true)
  expect(hasRoutineSchedule({...S, week:{3:'a'}})).toBe(true)
  expect(hasRoutineSchedule({...S, week:{3:'deleted'}})).toBe(false)
  expect(hasRoutineSchedule({...S, week:{}, programme:{id:'block'}})).toBe(true)
})

it('honors an explicit rest day, active workout and today’s existing workout before a mission', () => {
  const date = todayISO()
  const mission = { date, planned:true, done:false }
  const S = { dayPlan:{}, workouts:[] }
  expect(missionForToday(S, mission)).toBe(true)
  expect(missionForToday(S, {...mission, planned:false})).toBe(false)
  expect(missionForToday(S, {...mission, planned:false, done:true})).toBe(true)
  expect(missionForToday({...S, dayPlan:{[date]:null}}, mission)).toBe(false)
  expect(missionForToday({...S, active:{id:'live'}}, mission)).toBe(false)
  expect(missionForToday({...S, workouts:[{d:date}]}, mission)).toBe(false)
})

it('refreshes the rank, unread count and current mission without retaining an outdated schedule', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const target = document.createElement('div')
  root = createRoot(target)
  window.ReactNativeWebView = { postMessage: () => {} }
  const mission = { name:'Raider', date:todayISO() }
  window.__GRUNTZ_HOST__ = { uid:'qa', signedIn:true, pro:true, military:true, rank:'Cadet', level:4, unread:123, mission }
  function Page() {
    const current = useMission()
    return <><GruntzHome /><GruntzProgress /><span>{current?.name}</span></>
  }
  await act(async () => root.render(<Page />))
  expect(target.textContent).toContain('Groups (99+)')
  expect(target.textContent).toContain('Raider')
  expect(target.textContent).toContain('Military tests')
  expect(target.textContent).toContain('Run or ruck')
  await act(async () => {
    window.__GRUNTZ_HOST__ = {...window.__GRUNTZ_HOST__, rank:'Recruit', military:false, unread:0,
      mission:{...mission, date:'2000-01-01'}}
    window.dispatchEvent(new Event('gruntz-host'))
  })
  expect(target.textContent).toContain('Recruit')
  expect(target.textContent).toContain('Records')
  expect(target.textContent).not.toMatch(/Raider|Cadet|99\+/)
  expect(target.textContent).toContain('Military tests')
  expect(target.textContent).toContain('Run or ruck')
})
