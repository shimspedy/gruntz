// @vitest-environment happy-dom
// Android Back and a re-tap of Food, inside Nutrition now that it shares this page
// (nutrition/local/embed/navigation.ts): the same four answers the framed diary gave.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { handleNavigation } from '../../../nutrition/local/embed/navigation.ts'
import { setHost } from '../../../nutrition/src/lib/client/host.ts'
import { clearEmbeddedNav, installEmbeddedNav, navHistory, navLocation } from '../../../nutrition/src/lib/client/nav.ts'

import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { router } from '../../../nutrition/local/embed/next-navigation.ts'
import { PageStack } from '../../../nutrition/src/components/PageStack.tsx'
import { backPath, canGoBack, historyTracker } from '../../../nutrition/src/lib/client/pageStack.ts'
import { installEdgeSwipeBack, SETTLE_MS } from '../../../nutrition/src/lib/client/edgeSwipeBack.ts'

function fixture(path = '/nutrition-app/add/', { idx = 0, sheet = false } = {}) {
  const el = document.createElement('div')
  document.body.append(el)
  const shadow = el.attachShadow({ mode: 'open' })
  const appRoot = document.createElement('div')
  const scroller = document.createElement('div')
  scroller.scrollTo = vi.fn()
  Object.defineProperty(scroller, 'clientWidth', { value: 390 })
  shadow.append(appRoot)
  appRoot.innerHTML = '<nav id="tabbar"><a href="/nutrition-app/">Today</a><a href="/nutrition-app/foods/">Foods</a></nav>' +
    (sheet ? '<div class="sheet" role="dialog"></div>' : '')
  const diary = appRoot.querySelector('nav a')
  diary.addEventListener('click', e => { e.preventDefault(); navHistory().pushState({ __onIdx: idx + 1 }, '', '/nutrition-app/') })
  setHost({ bridge: {}, element: el, hostRoot: document.documentElement, openSettings: () => {}, isActive: () => true, shadow, appRoot, scroller })
  installEmbeddedNav('/nutrition-app/')
  navHistory().replaceState({ __onIdx: idx }, '', path)
  return { scroller, diary, appRoot }
}

afterEach(() => {
  vi.useRealTimers()
  setHost(null)
  clearEmbeddedNav()
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Food tab navigation inside the combined app', () => {
  it('cancels an unsettled back swipe when a profile closes', () => {
    vi.useFakeTimers()
    const { appRoot } = fixture()
    appRoot.innerHTML = '<main class="app-stack"><div class="page"><button data-back="/">Back</button></div></main>'
    const button = appRoot.querySelector('button')
    const click = vi.spyOn(button, 'click')
    const hooks = { backPath: () => '/', preview: () => null, drop: vi.fn(), land: vi.fn() }
    const stop = installEdgeSwipeBack(window, hooks, { enabled: true })
    for (const [type, clientX] of [['pointerdown', 1], ['pointermove', 600], ['pointerup', 600]]) {
      button.dispatchEvent(new PointerEvent(type, { clientX, pointerType: 'touch', bubbles: true, composed: true }))
    }
    stop()
    vi.advanceTimersByTime(SETTLE_MS)
    expect(hooks.land).not.toHaveBeenCalled()
    expect(click).not.toHaveBeenCalled()
  })

  it('keeps a same-profile swipe preview but drops it on unmount', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Android')
    const render = (root, label) => act(() => root.render(createElement(PageStack, null,
      createElement('button', { 'data-back': '/' }, label))))
    const preview = app => {
      const button = app.querySelector('.app-stack button')
      button.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', clientX: 1, bubbles: true, composed: true }))
      return app.querySelector('.page-layers .under')?.textContent
    }
    const a = fixture('/nutrition-app/').appRoot
    const first = createRoot(a)
    try {
      render(first, 'Diary A')
      act(() => navHistory().replaceState(null, '', '/nutrition-app/add/'))
      render(first, 'Add A')
      expect(preview(a)).toBe('Diary A')
    } finally { act(() => first.unmount()) }
    const b = fixture('/nutrition-app/add/').appRoot
    const second = createRoot(b)
    try {
      render(second, 'Add B')
      expect(preview(b)).toBeUndefined()
    } finally { act(() => second.unmount()) }
  })

  it('tracks Back and scroll positions separately for each mounted profile', async () => {
    fixture('/nutrition-app/foods/')
    const first = historyTracker()
    first.setScroll(0, 230)
    navHistory().pushState(null, '', '/nutrition-app/foods/detail/')
    expect(backPath('/')).toBe('/foods')

    fixture('/nutrition-app/')
    const second = historyTracker()
    expect(canGoBack()).toBe(false)
    expect(second.scrollAt(0)).toBeUndefined()
    navHistory().pushState(null, '', '/nutrition-app/add/')
    expect(historyTracker()).toBe(second)
    expect(navHistory().state.__onIdx).toBe(1)
    expect(backPath(null)).toBe('/')
    expect(handleNavigation('back')).toBe(true)
    await Promise.resolve()
    expect(navLocation().pathname).toBe('/nutrition-app/')
    expect(canGoBack()).toBe(false)
  })

  it('scrolls only Nutrition on path changes and preserves query-only and scroll:false moves', () => {
    const { scroller } = fixture('/nutrition-app/')
    const outer = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    vi.stubGlobal('requestAnimationFrame', fn => { fn(); return 1 })
    router.push('/add')
    router.replace('/foods')
    router.replace('/foods?q=peas')
    router.push('/settings', { scroll: false })
    expect(scroller.scrollTo).toHaveBeenCalledTimes(2)
    expect(scroller.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' })
    expect(outer).not.toHaveBeenCalled()
  })

  it('never scrolls Training or a replacement profile from a delayed frame', () => {
    const outer = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    let frame
    vi.stubGlobal('requestAnimationFrame', fn => { frame = fn; return 1 })
    fixture('/nutrition-app/')
    router.push('/add')
    const { scroller } = fixture('/nutrition-app/')
    frame()
    expect(outer).not.toHaveBeenCalled()
    expect(scroller.scrollTo).not.toHaveBeenCalled()
  })

  it('on Android closes an open diary sheet before navigating', () => {
    fixture('/nutrition-app/add/', { idx: 1, sheet: true })
    const keys = []
    document.addEventListener('keydown', e => keys.push(e.key), { once: true })
    const back = vi.spyOn(navHistory(), 'back')
    expect(handleNavigation('back')).toBe(true)
    expect(keys).toEqual(['Escape'])
    expect(back).not.toHaveBeenCalled()
  })
  it('walks Nutrition history on a detail screen', () => {
    fixture('/nutrition-app/foods/detail/', { idx: 2 })
    const back = vi.spyOn(navHistory(), 'back')
    expect(handleNavigation('back')).toBe(true)
    expect(back).toHaveBeenCalledOnce()
  })
  it('returns a directly opened Add screen to the diary', () => {
    const { diary } = fixture()
    const click = vi.spyOn(diary, 'click')
    expect(handleNavigation('back')).toBe(true)
    expect(click).toHaveBeenCalledOnce()
    expect(navLocation().pathname).toBe('/nutrition-app/')
  })
  it('leaves native Back at the diary root to the shell, and re-tapping Food scrolls it', () => {
    const { scroller } = fixture('/nutrition-app/')
    expect(handleNavigation('back')).toBe(false)
    expect(handleNavigation('root')).toBe(true)
    expect(scroller.scrollTo).toHaveBeenCalledOnce()
  })
  it('keeps the host URL intact on local app schemes', () => {
    const before = window.location.href
    for (const base of ['gruntzstudio://localhost/index.html#/home', 'https://appassets.androidplatform.net/index.html#/home']) {
      installEmbeddedNav('/nutrition-app/', base)
      navHistory().pushState(null, '', '/nutrition-app/add/?meal=lunch')
      expect(navLocation().search).toBe('?meal=lunch')
      expect(window.location.href).toBe(before)
    }
  })
  it('does nothing while Nutrition is not in this page', () => {
    expect(handleNavigation('back')).toBe(false)
  })
})
