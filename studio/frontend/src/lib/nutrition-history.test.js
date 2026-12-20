// @vitest-environment happy-dom
// The browser's Back and Forward move through Nutrition's screens, and Nutrition's own back button
// spends the same browser entry. happy-dom does not traverse history, so a small one stands in.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nutritionHistory } from './nutrition-history.js'
import { clearEmbeddedNav, installEmbeddedNav, navHistory, navLocation, navWindow } from '../../../nutrition/src/lib/client/nav.ts'

let entries, at
const settle = () => new Promise(resolve => setTimeout(resolve, 0))
const move = async delta => { history.go(delta); await settle() }
const shown = () => navLocation().pathname.replace('/nutrition-app', '')
const open = path => navHistory().pushState(null, '', '/nutrition-app' + path)
/** What the router does: a fresh state, numbered from the entry it is on. */
const route = (key, replace) => {
  const idx = history.state.idx + (replace ? 0 : 1)
  history[replace ? 'replaceState' : 'pushState']({ usr: null, key, idx }, '')
}

beforeEach(() => {
  entries = [{ usr: null, key: 'home', idx: 0 }, { usr: null, key: 'nutrition', idx: 1 }]
  at = 1
  const go = delta => setTimeout(() => {
    if (!entries[at + delta]) return
    at += delta
    window.dispatchEvent(new Event('popstate'))
  }, 0)
  vi.stubGlobal('history', {
    get state() { return entries[at] },
    get length() { return entries.length },
    replaceState(s) { entries[at] = structuredClone(s) },
    pushState(s) { entries = [...entries.slice(0, at + 1), structuredClone(s)]; at++ },
    back: () => go(-1),
    go,
  })
})
afterEach(() => { clearEmbeddedNav(); vi.unstubAllGlobals() })
const install = () => {
  const browser = nutritionHistory(false)
  installEmbeddedNav('/nutrition-app/', undefined, browser)
  return browser
}

describe('browser Back and Forward in Nutrition', () => {
  it('steps back and forward through its screens, then leaves as before', async () => {
    install()
    open('/add/')
    open('/foods/')
    expect(entries.map(e => [e.key, e.idx])).toEqual([['home', 0], ['nutrition', 1], ['nutrition', 2], ['nutrition', 3]])
    await move(-1)
    expect(shown()).toBe('/add/')
    await move(1)
    expect(shown()).toBe('/foods/')
    await move(-2)
    expect(shown()).toBe('/')
    await move(-1)
    expect(history.state.key).toBe('home')
    expect(shown()).toBe('/')
  })

  it('spends one browser entry on its own back button', async () => {
    install()
    const popped = vi.fn()
    open('/add/')
    navWindow().addEventListener('popstate', popped)
    navHistory().back()
    await settle()
    expect([shown(), at]).toEqual(['/', 1])
    expect(popped).toHaveBeenCalledOnce()
  })

  it('goes back on its own when the browser’s last page is Training’s', async () => {
    install()
    open('/settings/')
    route('home-again', true)       // the mode switch, to Training
    route('training', false)
    route('nutrition-again', false) // a Training card opens Nutrition
    navHistory().back()
    await settle()
    expect([shown(), history.state.key]).toEqual(['/', 'nutrition-again'])
    await move(-1)
    expect(history.state.key).toBe('training')
  })

  it('does not copy a sheet’s mark onto a screen', () => {
    install()
    history.pushState({ ...history.state, MiXitSheet: true, idx: 2 })
    open('/add/')
    expect(history.state).toMatchObject({ key: 'nutrition', idx: 3 })
    expect(history.state.MiXitSheet).toBeUndefined()
  })

  it('ignores the entries of a closed profile', async () => {
    const first = install()
    open('/add/')
    expect(first.marked()).toBe(true)
    clearEmbeddedNav()
    const second = install()
    open('/foods/')
    await move(-1)
    expect(shown()).toBe('/')
    await move(-1)
    expect(second.marked()).toBe(false)
    expect(shown()).toBe('/')
  })

  it('leaves the phone apps’ history alone', async () => {
    expect(nutritionHistory(true)).toBeUndefined()
    installEmbeddedNav('/nutrition-app/', undefined, nutritionHistory(true))
    open('/add/')
    expect(entries).toHaveLength(2)
    navHistory().back()
    await Promise.resolve()
    expect([shown(), at]).toEqual(['/', 1])
  })
})
