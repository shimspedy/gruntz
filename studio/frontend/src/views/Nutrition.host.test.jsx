// @vitest-environment happy-dom
// Synthetic host events only. Store-specific restore logic has separate coverage.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { DEF, useStore } from '../store/useStore.js'
import Nutrition from './Nutrition.jsx'
import { setGruntzBillingAccount } from '../lib/gruntz-pro.js'

const stub = vi.hoisted(() => ({ mounts:[] }))
vi.mock('../lib/nutrition-embed.js', () => ({
  nutritionPath:() => '/',
  mountNutrition:async opts => {
    const unmount = vi.fn()
    stub.mounts.push({ ...opts, unmount })
    return { go:vi.fn(), unmount }
  },
}))

const before = useStore.getState()
let root, container
afterEach(async () => {
  if (root) await act(async () => root.unmount())
  container?.remove()
  useStore.setState(before, true)
  stub.mounts.length = 0
  setGruntzBillingAccount(null)
  delete window.__GRUNTZ_HOST__
  delete window.ReactNativeWebView
  vi.unstubAllGlobals()
})

it('keeps the open draft during a restored entitlement, cloud refresh and subsequent expiry', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const user = {id:'synthetic-user', gruntz:true, deviceLocal:true}
  const postMessage = vi.fn()
  window.ReactNativeWebView = { postMessage }
  window.__GRUNTZ_HOST__ = { uid:user.id, signedIn:true, pro:false }
  setGruntzBillingAccount(user.id)
  const setAccess = async pro => act(async () => {
    window.__GRUNTZ_HOST__ = { ...window.__GRUNTZ_HOST__, pro }
    window.dispatchEvent(new Event('gruntz-host'))
  })
  useStore.setState({ user, S:structuredClone(DEF), ready:true, cloudSyncEnabled:true })
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  const show = () => act(async () => {
    root.render(<MemoryRouter><Nutrition active location={{pathname:'/nutrition'}} /></MemoryRouter>)
  })
  await show()
  const { host, shadow, unmount } = stub.mounts[0]
  const draft = document.createElement('textarea')
  shadow.append(draft)
  draft.value = 'unfinished meal'
  const changed = vi.fn()
  host.element.addEventListener('gruntz-diary-update', changed)
  const merge = value => act(async () => {
    useStore.setState(st => ({ S:{ ...st.S, nutritionRecords:{
      'day_notes/2026-01-01':{ value:{text:'local fixture ' + value}, _ts:value },
    } } }))
  })
  await merge(1)
  expect(changed).not.toHaveBeenCalled()
  await setAccess(true)
  expect(host.element.getAttribute('data-gruntz-pro')).toBe('true')
  await merge(2)
  expect(changed).toHaveBeenCalledOnce()
  expect(host.bridge.read().records['day_notes/2026-01-01']._ts).toBe(2)
  await setAccess(false)
  await merge(3)
  expect(changed).toHaveBeenCalledOnce()
  expect(host.element.getAttribute('data-gruntz-pro')).toBe('false')
  expect(stub.mounts).toHaveLength(1)
  expect(unmount).not.toHaveBeenCalled()
  expect(shadow.querySelector('textarea').value).toBe('unfinished meal')
  expect(postMessage).not.toHaveBeenCalled()
  await act(async () => {
    window.__GRUNTZ_HOST__ = { uid:'another-account', signedIn:true, pro:true }
    window.dispatchEvent(new Event('gruntz-host'))
  })
  expect(host.element.getAttribute('data-gruntz-pro')).toBe('false')
})
