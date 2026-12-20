// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { KEY, freshState, loadState } from '../store/store-state.js'
import { accentValue, accentPair, applyAccent, contrast, mix } from './accent.js'

const root = document.documentElement
const style = document.createElement('style')
style.textContent = readFileSync(resolve(import.meta.dirname, '../styles/foundation.css'), 'utf8')

beforeEach(() => document.head.append(style))
afterEach(() => {
  style.remove()
  localStorage.removeItem(KEY)
  root.removeAttribute('style')
  delete root.dataset.theme
  delete root.dataset.accent
})

function palette(theme, value) {
  root.dataset.theme = theme
  applyAccent(root, value, theme)
  const css = getComputedStyle(root)
  return token => css.getPropertyValue('--' + token).trim()
}

it('starts and restores unset profiles in the native Gruntz palette', () => {
  expect(accentValue(freshState())).toBe('brand')
  for (const saved of [{}, { accent: null }, { accent: 'custom', accentCustom: 'bad' }]) {
    localStorage.setItem(KEY, JSON.stringify(saved))
    expect(accentValue(loadState())).toBe('brand')
  }
  const color = palette('dark', 'brand')
  expect(color('acc')).toBe('#2d8cff')
  expect(color('acc-2')).toBe('#1f7aeb')
  expect(color('cta')).toBe('#f5f5f7')
  expect(accentPair('brand')).toEqual({ accent: color('acc'), ink: color('on-acc') })
})

it.each(['dark', 'light'])('keeps labels legible on %s surfaces, tints and pressed buttons', theme => {
  const color = palette(theme, 'brand')
  for (const token of ['bg', 'surface', 'surface-2', 'surface-raised']) {
    const base = color(token)
    expect(contrast(color('acc-ink'), base)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(color('acc-ink'), mix(base, color('acc'), 0.16))).toBeGreaterThanOrEqual(4.5)
  }
  for (const token of ['acc', 'acc-2', 'cta', 'cta-pressed']) {
    const ink = color(token.startsWith('acc') ? 'on-acc' : 'on-cta')
    expect(contrast(ink, color(token))).toBeGreaterThanOrEqual(4.5)
  }
})

it('respects saved custom colours and classic green when switching profiles', () => {
  localStorage.setItem(KEY, JSON.stringify({ accent: 'custom', accentCustom: '#FFAA55' }))
  const custom = palette('dark', accentValue(loadState()))
  expect(custom('acc')).toBe('#ffaa55')
  expect(custom('cta')).toBe(custom('acc'))
  localStorage.setItem(KEY, JSON.stringify({ accent: 'lime' }))
  const green = palette('dark', accentValue(loadState()))
  expect(green('acc')).toBe('#30d158')
  expect(green('cta')).toBe(green('acc'))
  expect(palette('dark', 'brand')('cta')).toBe('#f5f5f7')
})
