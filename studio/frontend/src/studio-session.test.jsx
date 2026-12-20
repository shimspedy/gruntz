// @vitest-environment happy-dom
import { it, expect, vi } from 'vitest'
import { createRoot } from 'react-dom/client'

it('uses the native Gruntz settings and paywall without a second login', async () => {
  localStorage.clear()
  window.__GRUNTZ_HOST__ = {
    uid: 'guest-1', name: 'New member', signedIn: false, pro: false, military: false, entry: 'home',
  }
  const sent = []
  window.ReactNativeWebView = {
    postMessage(raw) {
      const msg = JSON.parse(raw)
      sent.push(msg.action)
      window.dispatchEvent(new CustomEvent('gruntz-reply', { detail: { id: msg.id, ok: true } }))
    },
  }
  window.location.hash = '#/settings/account'
  const { default: App } = await import('./App.jsx')
  const div = document.createElement('div')
  document.body.appendChild(div)
  const root = createRoot(div)
  try {
    root.render(<App/>)
    await vi.waitFor(() => expect(div.textContent).toContain('Gruntz Pro'), { timeout: 8000 })
    expect(div.querySelector('input[type=password]')).toBeNull()
    expect(div.textContent).not.toMatch(/Sign out|Reset password|Delete my account/)
    const buttons = [...div.querySelectorAll('button, [role=button]')]
    buttons.find(b => b.textContent.includes('Gruntz Pro')).click()
    buttons.find(b => b.textContent.includes('Sign in')).click()
    expect(sent).toEqual(['paywall','account'])
    window.__GRUNTZ_HOST__ = {...window.__GRUNTZ_HOST__, pro: true}
    window.dispatchEvent(new Event('gruntz-host'))
    await vi.waitFor(() => expect(div.textContent).toContain('Active'))
  } finally {
    root.unmount()
    div.remove()
    delete window.ReactNativeWebView
    delete window.__GRUNTZ_HOST__
  }
}, 30000)
