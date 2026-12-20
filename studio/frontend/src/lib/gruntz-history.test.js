// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { historyWithGruntz, isGruntzWorkout, useGruntzHistory } from './gruntz-history.js'
import { countedS } from './counted-log.js'
import { lifetimeVolume, workoutDuration } from './history.js'
import { isoOf } from './format.js'

const at = new Date(2026, 11, 1, 0, 2, 11, 234).getTime()
const d = isoOf(new Date(at))
const summary = { at, name: 'Native training', kg: 45.359237, sets: 3 }
const session = {
  id: 'gym-1', d, start: at + 100, end: at + 60000, name: 'Studio training',
  entries: [{ id: 'push-up', sets: [{ w: 15, r: 2, done: true }] }],
}

it('combines by local day and time, includes volume once, and keeps the Studio log independent', () => {
  const S = { unit: 'lb', workouts: [session] }
  const before = structuredClone(S)
  const projection = historyWithGruntz(S, [summary, summary, { ...summary, at: at + 5000 }])
  expect(projection.workouts.map(w => w.start)).toEqual([at, at + 100, at + 5000])
  const [native, saved] = projection.workouts
  expect(saved).toBe(session)
  expect(native.d).toBe(d)
  expect(isGruntzWorkout(saved)).toBe(false)
  expect(isGruntzWorkout(native)).toBe(true)
  expect(native.entries).toBeUndefined()
  expect(native.sets).toBe(3)
  expect(workoutDuration(native)).toBe(0)
  expect(lifetimeVolume(countedS(projection))).toBe(230)
  expect(lifetimeVolume(S)).toBe(30)
  expect(S).toEqual(before)
  expect(historyWithGruntz({ ...S, unit: 'kg' }, [summary]).workouts[0].vol).toBe(summary.kg)
})

it('prefers an existing Strong export imported into Studio, including an excluded copy', () => {
  const imported = { ...session, id: 'iw123', start: at - 234, name: summary.name, excludeFromProgression: true }
  const S = { unit: 'kg', workouts: [imported] }
  expect(historyWithGruntz(S, [summary])).toBe(S)
  const next = historyWithGruntz(S, [summary, { ...summary, at: at + 1000 }])
  expect(next.workouts).toHaveLength(2)
  expect(countedS(next).workouts).toHaveLength(1)
  expect(S.workouts).toEqual([imported])
})

it('ignores incomplete and invalid values without fabricating sessions', () => {
  const S = { unit: 'kg', workouts: [] }
  for (const bad of [undefined, [], [null], [{ ...summary, at: NaN }], [{ ...summary, kg: -1 }],
    [{ ...summary, name: '' }], [{ ...summary, sets: 0 }]]) expect(historyWithGruntz(S, bad)).toBe(S)
})

let root
afterEach(async () => {
  if (root) await act(async () => root.unmount())
  root = undefined
  delete globalThis.IS_REACT_ACT_ENVIRONMENT
  delete window.__GRUNTZ_HOST__
  delete window.ReactNativeWebView
  localStorage.clear()
})

it('refreshes in memory, ignores stale replies and clears on profile change without sending workout data', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const requests = []
  window.ReactNativeWebView = { postMessage: raw => requests.push(JSON.parse(raw)) }
  window.__GRUNTZ_HOST__ = { uid: 'A', signedIn: true, pro: false }
  localStorage.setItem('gym_owner', 'A')
  const S = { unit: 'kg', workouts: [session] }
  const element = document.createElement('div')
  root = createRoot(element)
  function View({ uid }) {
    const projection = useGruntzHistory(S, uid)
    return projection.workouts.map(w => w.name).join(', ')
  }
  const reply = async index => act(async () => {
    window.dispatchEvent(new CustomEvent('gruntz-reply', { detail: {
      id: requests[index].id, ok: true, result: { workouts: [summary] },
    } }))
  })
  await act(async () => root.render(createElement(View, { uid: 'B' })))
  expect(requests).toHaveLength(0)
  localStorage.setItem('gym_state_owner', 'B')
  await act(async () => root.render(createElement(View, { uid: 'A' })))
  expect(requests).toHaveLength(0)
  localStorage.removeItem('gym_state_owner')
  await act(async () => window.dispatchEvent(new StorageEvent('storage', { key: 'gym_state_owner' })))
  expect(requests).toHaveLength(1)
  expect(requests[0]).toMatchObject({ type: 'gruntz', action: 'history', payload: {} })
  await act(async () => window.dispatchEvent(new Event('gruntz-refresh')))
  await reply(0)
  expect(element.textContent).toBe(session.name)
  await reply(1)
  expect(element.textContent).toBe(summary.name + ', ' + session.name)
  await act(async () => window.dispatchEvent(new Event('gruntz-refresh')))
  window.__GRUNTZ_HOST__.uid = 'B'
  await act(async () => window.dispatchEvent(new Event('gruntz-host')))
  await reply(2)
  expect(element.textContent).toBe(session.name)
  expect(requests.map(r => r.action)).toEqual(['history', 'history', 'history'])
  expect(localStorage.length).toBe(1)
  expect(S.workouts).toEqual([session])
})

it('renders native workouts on Stats and History without saving them or offering edits', async () => {
  localStorage.clear()
  window.__GRUNTZ_HOST__ = { uid: 'local-local', signedIn: false, pro: false, military: true, entry: 'home' }
  const sent = []
  window.ReactNativeWebView = { postMessage(raw) {
    const { id, action } = JSON.parse(raw)
    sent.push(action)
    const result = action === 'history' ? { workouts: [summary] } : null
    window.dispatchEvent(new CustomEvent('gruntz-reply', { detail: { id, ok: true, result } }))
  } }
  window.location.hash = '#/stats'
  const { default: App } = await import('../App.jsx')
  const { useStore } = await import('../store/useStore.js')
  const div = document.createElement('div')
  document.body.appendChild(div)
  const app = createRoot(div)
  try {
    app.render(createElement(App))
    await vi.waitFor(() => expect(div.textContent).toContain('Workout history'), { timeout: 8000 })
    expect(div.textContent).toContain('Mission progress')
    expect(sent).not.toContain('history')
    ;[...div.querySelectorAll('button')].find(b => b.textContent.includes('Workout history')).click()
    await vi.waitFor(() => expect(div.textContent).toContain(summary.name), { timeout: 8000 })
    window.__GRUNTZ_HOST__ = { ...window.__GRUNTZ_HOST__, pro: true }
    window.dispatchEvent(new Event('gruntz-host'))
    div.querySelector('[data-tour="history-back"]').click()
    await vi.waitFor(() => expect(div.querySelector('[data-tour="stats-tiles"]')).toBeTruthy(), { timeout: 8000 })
    await vi.waitFor(() => expect(div.textContent).toContain(summary.name), { timeout: 8000 })
    expect(div.textContent).toContain('Mission progress')
    expect(div.querySelector('[data-lifetime-totals]').textContent).toContain('3 sets')
    expect(div.querySelector('[data-tour="stats-tiles"] .v').textContent).toBe('1')
    div.querySelector('[data-tour="stats-history"]').click()
    await vi.waitFor(() => {
      expect(div.querySelector('h1').textContent).toBe('History')
      expect(div.textContent).toContain(summary.name)
    })
    expect([...div.querySelectorAll('button, [role=button]')].some(el => el.textContent.includes(summary.name))).toBe(false)
    expect(useStore.getState().S.workouts).toEqual([])
    expect(localStorage.getItem('gym_state_v1') || '').not.toContain(summary.name)
    expect(sent.filter(action => action === 'history').length).toBeGreaterThanOrEqual(2)
    expect(sent).not.toContain('finished')
    expect(sent).not.toContain('cloud')
    expect(sent).not.toContain('coach')
  } finally {
    app.unmount()
    div.remove()
  }
}, 30000)
