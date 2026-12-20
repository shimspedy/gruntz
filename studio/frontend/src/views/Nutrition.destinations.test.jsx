// @vitest-environment happy-dom
// Where an address of the app around it takes an open diary: a new destination opens, the diary
// included, as a new frame address did; the same one keeps the screen someone was on.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { DEF, useStore } from '../store/useStore.js'
import Nutrition from './Nutrition.jsx'

const stub = vi.hoisted(() => ({ starts: [], go: vi.fn(), marked: false }))
vi.mock('../lib/nutrition-history.js', () => ({ nutritionHistory: () => ({ marked: () => stub.marked }) }))
vi.mock('../lib/nutrition-embed.js', async actual => ({
  ...await actual(),
  mountNutrition: async ({ start }) => { stub.starts.push(start()); return { go: stub.go, unmount() {} } },
}))

const before = useStore.getState()
let root, container
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  useStore.setState(before, true)
  vi.unstubAllGlobals()
})

it('opens a new destination, the diary included, and keeps the screen across mode switches', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  useStore.setState({ user: { id: 'synthetic-user', deviceLocal: true }, S: structuredClone(DEF), ready: true })
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  const show = (pathname, active = true) => act(async () => {
    root.render(<MemoryRouter><Nutrition active={active} location={{ pathname }} /></MemoryRouter>)
  })
  await show('/nutrition/settings')
  expect(stub.starts).toEqual(['/settings'])
  await show('/nutrition/settings', false)
  await show('/nutrition/settings')
  expect(stub.go).not.toHaveBeenCalled()
  await show('/nutrition')
  expect(stub.go.mock.calls).toEqual([['/']])
  await show('/nutrition/add')
  expect(stub.go.mock.calls).toEqual([['/'], ['/add']])
  // the browser's Back onto an entry that brings its own screen: that screen stays
  stub.marked = true
  await show('/nutrition')
  expect(stub.go).toHaveBeenCalledTimes(2)
  expect(stub.starts).toHaveLength(1)
})
