// @vitest-environment happy-dom
// Nutrition runs in Gruntz's page (nutrition/local/embed), not in a frame of its own. What it
// used to set on its frame's <html> (Text size, accent, title) must stay on Nutrition's own root,
// and its gestures must not answer a touch on Training's mode switch.
import { afterEach, describe, expect, it } from 'vitest'
import { applyDisplay } from '../../../nutrition/src/lib/client/display.ts'
import { applyAccent } from '../../../nutrition/src/lib/accent.ts'
import { fromApp, inPage, setHost } from '../../../nutrition/src/lib/client/host.ts'

function mountHost() {
  const element = document.createElement('div')
  const appRoot = document.createElement('div')
  element.appendChild(appRoot)
  document.body.appendChild(element)
  setHost({ bridge: null, element, hostRoot: document.documentElement, openSettings() {}, isActive: () => true, shadow: null, appRoot, scroller: element })
  return { element, appRoot }
}

afterEach(() => {
  setHost(null)
  delete globalThis.__gruntzNutritionInPage
  document.documentElement.removeAttribute('style')
  document.documentElement.removeAttribute('data-accent')
  document.body.innerHTML = ''
})

describe('Nutrition inside Gruntz’s page', () => {
  it('scales only its own text, never Training’s root size', () => {
    const { appRoot } = mountHost()
    applyDisplay({ text: 'large', motion: 'system' })
    expect(document.documentElement.style.fontSize).toBe('')
    expect(appRoot.style.getPropertyValue('--nrem')).toBe(16 * 1.12 + 'px')
    expect(appRoot.style.getPropertyValue('--text-k')).toBe('1.12')
  })

  it('keeps Training’s accent: Nutrition’s accent goes on its own root', () => {
    document.documentElement.setAttribute('data-accent', 'brand')
    const { appRoot } = mountHost()
    applyAccent('sky')
    expect(document.documentElement.getAttribute('data-accent')).toBe('brand')
    expect(appRoot.getAttribute('data-accent')).toBe('sky')
    applyAccent('lime')
    expect(document.documentElement.getAttribute('data-accent')).toBe('brand')
  })

  it('counts as in the page before mount, once Gruntz’s loader has flagged it', () => {
    expect(inPage()).toBe(false)
    globalThis.__gruntzNutritionInPage = true
    expect(inPage()).toBe(true)
  })

  it('leaves a touch on Training’s mode switch to Training', () => {
    const { appRoot } = mountHost()
    const modeBar = document.createElement('nav')
    document.body.appendChild(modeBar)
    const seen = []
    document.addEventListener('pointerdown', e => seen.push(fromApp(e)))
    modeBar.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }))
    appRoot.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }))
    expect(seen).toEqual([false, true])
  })

  it('touches nothing of Gruntz’s while loaded but not yet mounted', () => {
    globalThis.__gruntzNutritionInPage = true
    document.documentElement.setAttribute('data-accent', 'brand')
    applyDisplay({ text: 'large', motion: 'less' })
    applyAccent('sky')
    expect(document.documentElement.getAttribute('style')).toBeNull()
    expect(document.documentElement.classList.contains('reduce-motion')).toBe(false)
    expect(document.documentElement.getAttribute('data-accent')).toBe('brand')
  })

  it('on its own, still sets its <html> as before', () => {
    applyDisplay({ text: 'large', motion: 'system' })
    expect(document.documentElement.style.fontSize).toBe('112%')
    applyAccent('sky')
    expect(document.documentElement.getAttribute('data-accent')).toBe('sky')
  })
})
