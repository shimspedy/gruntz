// @vitest-environment happy-dom
import { it, expect, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { parsePlan } from '../lib/plan-share.js'
import * as links from '../lib/routine-link.js'
import { shareRoutineSheet } from './RoutineShare.jsx'

it.each([false, true])('shares an importable Gruntz file without a routine link (include weights: %s)', async includeWeights => {
  const targets = { id: 'barbell-bench-press', sets: 3, reps: 8, pyramid: [8, 7, 6], restSec: 90 }
  const loads = { weight: 67.5, pyramidWeight: [67.5, 70, 72.5] }
  const routine = { id: 'day-a', name: 'Day A', ex: [{ ...targets, ...loads }] }
  const original = useStore.getState()
  const link = vi.spyOn(links, 'routineLink')
  const sent = []
  window.__GRUNTZ_HOST__ = { uid: 'sender', signedIn: true, pro: false }
  window.ReactNativeWebView = {
    postMessage(raw) {
      const msg = JSON.parse(raw)
      sent.push(msg)
      window.dispatchEvent(new CustomEvent('gruntz-reply', { detail: { id: msg.id, ok: true } }))
    },
  }
  const div = document.body.appendChild(document.createElement('div'))
  const root = createRoot(div)
  try {
    useStore.setState({ S: { ...original.S, unit: 'kg', routines: [routine] }, user: { name: 'Private Sender' } })
    const { id, close } = shareRoutineSheet(routine)
    root.render(useUI.getState().sheets.find(sheet => sheet.id === id).render(close))
    await vi.waitFor(() => expect(div.textContent).toContain('Export plan file'))
    expect(div.textContent).not.toContain('Share link')
    const toggle = div.querySelector('[role="switch"][aria-label="Include my weights"]')
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    if (includeWeights) {
      toggle.click()
      await vi.waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('true'))
    }
    const buttons = [...div.querySelectorAll('button')]
    buttons.find(button => button.textContent.includes('Export plan file')).click()
    await vi.waitFor(() => expect(useUI.getState().sheets.some(sheet => sheet.id === id)).toBe(false))

    expect(link).not.toHaveBeenCalled()
    expect(sent).toHaveLength(1)
    expect(sent[0].action).toBe('share')
    expect(sent[0].payload).toEqual({
      name: expect.stringMatching(/^gruntz-routine-\d{4}-\d{2}-\d{2}\.json$/),
      base64: expect.any(String),
    })
    const json = Buffer.from(sent[0].payload.base64, 'base64').toString('utf8')
    expect(json).not.toContain('/r#')
    expect(json).not.toContain('Private Sender')
    const parsed = parsePlan(json, 'kg')
    expect(parsed).toMatchObject({ dropped: 0, routines: [{ name: routine.name, ex: [targets] }] })
    const exported = JSON.parse(json).routines[0].ex[0]
    if (includeWeights) {
      expect(exported).toMatchObject(loads)
      expect(parsed.routines[0].ex[0]).toMatchObject(loads)
    } else {
      expect(exported).not.toHaveProperty('weight')
      expect(exported).not.toHaveProperty('pyramidWeight')
    }
  } finally {
    root.unmount()
    div.remove()
    useUI.getState().closeAll()
    useStore.setState(original, true)
    link.mockRestore()
    delete window.ReactNativeWebView
    delete window.__GRUNTZ_HOST__
  }
})
