// @vitest-environment happy-dom
// What the frame gave for free, now that Nutrition shares this page: a screen that failed to load
// can be tried again, a bad address is just not found, and keys, swipes and text size stay its own.
import { act, createElement, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { forgetFailedScreens, match, screenOf } from '../../../nutrition/local/embed/routes.tsx'
import { Sheet } from '../../../nutrition/src/components/ui.tsx'
import { applyDisplay } from '../../../nutrition/src/lib/client/display.ts'
import { setHost } from '../../../nutrition/src/lib/client/host.ts'
import { useSwipeNav } from '../../../nutrition/src/lib/client/useSwipeNav.ts'

const thrown = fn => { try { fn() } catch (e) { return e } }
let root
function mountHost() {
  const element = document.body.appendChild(document.createElement('div'))
  const shadow = element.attachShadow({ mode: 'open' })
  const appRoot = document.createElement('div')
  shadow.append(appRoot)
  setHost({ bridge: null, element, hostRoot: document.documentElement, openSettings() {}, isActive: () => true, shadow, appRoot, scroller: element })
  return appRoot
}
const render = async node => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => root.render(node))
}

afterEach(async () => {
  if (root) await act(async () => root.unmount())
  root = null
  forgetFailedScreens()
  setHost(null)
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Nutrition screens', () => {
  it('reports a screen that did not load, then loads it again on a retry', async () => {
    const Page = () => null
    const page = vi.fn().mockRejectedValueOnce(new Error('synthetic chunk failure')).mockResolvedValue({ default: Page })
    const route = { pattern: '/synthetic', group: 'app', page }
    await expect(thrown(() => screenOf(route))).rejects.toThrow('synthetic chunk failure')
    // the error stays until it has been shown, so a render repeated by React does not load in a loop
    expect(thrown(() => screenOf(route))).toBeInstanceOf(Error)
    expect(thrown(() => screenOf(route))).toBeInstanceOf(Error)
    expect(page).toHaveBeenCalledOnce()
    forgetFailedScreens()
    await thrown(() => screenOf(route))
    expect(screenOf(route)).toBe(Page)
    expect(page).toHaveBeenCalledTimes(2)
  })

  it('treats an address with broken encoding as not found', () => {
    expect(match('/recipes/100%')).toBeNull()
    expect(match('/recipes/a%20b')?.params).toEqual({ id: 'a b' })
  })
})

describe('Nutrition input in the shared page', () => {
  it('leaves keys pressed in another dialog alone, and still closes on its own Escape and Android Back', async () => {
    mountHost()
    const onClose = vi.fn()
    await render(createElement(Sheet, { open: true, onClose, title: 'Synthetic' }, 'content'))
    const other = document.body.appendChild(document.createElement('button'))
    const press = (target, key) => {
      const e = new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true })
      target.dispatchEvent(e)
      return e
    }
    press(other, 'Escape')
    expect(press(other, 'Tab').defaultPrevented).toBe(false)
    expect(onClose).not.toHaveBeenCalled()
    press(document, 'Escape')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it.each([['drops', true, 0], ['finishes', false, 1]])('%s a day swipe when the screen is closed: %s', async (_, close, calls) => {
    const onNext = vi.fn()
    function Day() {
      const ref = useRef(null)
      useSwipeNav(ref, { onPrev() {}, onNext })
      return createElement('div', { ref, id: 'synthetic-day' })
    }
    await render(createElement(Day))
    const day = document.getElementById('synthetic-day')
    Object.defineProperty(day, 'offsetWidth', { value: 300 })
    vi.useFakeTimers()
    for (const [type, clientX] of [['pointerdown', 250], ['pointermove', 50], ['pointerup', 50]]) {
      day.dispatchEvent(new PointerEvent(type, { clientX, pointerId: 1, button: 0, bubbles: true }))
    }
    expect(onNext).not.toHaveBeenCalled()
    if (close) { await act(async () => root.unmount()); root = null }
    vi.advanceTimersByTime(200)
    expect(onNext).toHaveBeenCalledTimes(calls)
  })

  it.each([
    ['the browser’s larger default text', { medium: 20, '16px': 16 }, '20px'],
    ['a zoom on the whole web view once', { medium: 24, '16px': 24 }, '16px'],
  ])('follows %s', (_, sizes, want) => {
    const appRoot = mountHost()
    vi.spyOn(window, 'getComputedStyle').mockImplementation(el => ({ fontSize: sizes[el.style.fontSize] + 'px' }))
    applyDisplay({ text: 'default', motion: 'system' })
    expect(appRoot.style.getPropertyValue('--nrem')).toBe(want)
  })
})
