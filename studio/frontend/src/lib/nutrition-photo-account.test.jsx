// @vitest-environment happy-dom
// A meal photo belongs to the account that chose it. Shrinking it takes a moment; if the account
// changes meanwhile, the photo must not go to the next account. Synthetic files and accounts only.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import PhotoPage from '../../../nutrition/src/app/(app)/photo/page.tsx'
import { setHost } from '../../../nutrition/src/lib/client/host.ts'

const stub = vi.hoisted(() => ({ api: vi.fn() }))
vi.mock('../../../nutrition/src/components/AppProvider.tsx', () => ({
  useApp: () => ({ t: key => key, fmt: { num: String, date: String }, user: { settings: { mealSlots: [{ id: 'lunch', name: 'Lunch' }] } } }),
}))
vi.mock('../../../nutrition/src/components/ui.tsx', async actual => ({
  ...await actual(), DatePill: () => null, ErrorBox: () => null, Header: () => null, NumberInput: () => null, Skeleton: () => null, toast: () => {}, errorText: () => '',
}))
vi.mock('../../../nutrition/src/lib/client/api.ts', async actual => ({
  ...await actual(), api: stub.api,
  useApi: () => ({ data: { enabled: true, available: true, provider: 'synthetic' }, loading: false, error: null, reload() {} }),
}))

let root
afterEach(async () => {
  if (root) await act(async () => root.unmount())
  root = null
  setHost(null)
  document.body.replaceChildren()
  stub.api.mockReset()
  vi.unstubAllGlobals()
})

it.each([['sends', false, 1], ['never sends', true, 0]])('%s the photo (account changed: %s)', async (_, change, calls) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  let ready
  // refusing makes the page keep the original file, which is enough here
  vi.stubGlobal('createImageBitmap', () => new Promise((_resolve, reject) => { ready = () => reject(new Error('synthetic')) }))
  stub.api.mockResolvedValue({ analysis: { id: 'synthetic', status: 'failed', error: 'synthetic' } })
  setHost({ element: document.body })
  const at = document.body.appendChild(document.createElement('div'))
  root = createRoot(at)
  await act(async () => root.render(<PhotoPage />))
  const input = at.querySelector('[data-testid="photo-input"]')
  Object.defineProperty(input, 'files', { value: [new File(['synthetic'], 'meal.jpg', { type: 'image/jpeg' })] })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
  expect(stub.api).not.toHaveBeenCalled()
  if (change) setHost({ element: document.body })
  await act(async () => { ready() })
  expect(stub.api).toHaveBeenCalledTimes(calls)
})
