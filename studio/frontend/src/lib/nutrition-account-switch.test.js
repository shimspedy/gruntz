// @vitest-environment happy-dom
// Nutrition shares Gruntz's page (nutrition/local/embed), so its database worker outlives no
// account: a sign-out or another account stops it, and an answer the old worker still sends is
// never committed into the next account's records (nutrition/local/client.ts).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { localFetch, stopLocal, warmUp } from '../../../nutrition/local/client.ts'
import { setHost } from '../../../nutrition/src/lib/client/host.ts'

const workers = []
class FakeWorker {
  constructor(url) { this.url = String(url); this.listeners = {}; this.terminated = false; this.posted = []; workers.push(this) }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn) }
  postMessage(m) { this.posted.push(m) }
  terminate() { this.terminated = true }
  emit(data) { for (const fn of this.listeners.message || []) fn({ data }) }
}
const bridge = scope => {
  let open = true
  return {
    scope, commit: vi.fn(async () => { if (!open) throw new Error('This Gruntz profile is no longer open.') }),
    ai: vi.fn(), read: vi.fn(() => null), close() { open = false },
  }
}
const host = b => ({ bridge: b, element: document.body, hostRoot: document.documentElement, openSettings() {}, isActive: () => true, shadow: null, appRoot: document.body, scroller: document.body })

afterEach(() => { stopLocal(); setHost(null); workers.length = 0; vi.unstubAllGlobals() })

describe('Nutrition across a Gruntz account change', () => {
  it('stops the first account’s database and starts the next one’s for its own profile', async () => {
    vi.stubGlobal('Worker', FakeWorker)
    const a = bridge('a'.repeat(64)), b = bridge('b'.repeat(64))
    setHost(host(a)); warmUp()
    expect(workers).toHaveLength(1)
    expect(workers[0].url).toContain('scope=' + 'a'.repeat(64))
    const waiting = localFetch('/api/v1/diary?date=2026-12-17')
    a.close(); stopLocal()
    await expect(waiting).rejects.toThrow()
    expect(workers[0].terminated).toBe(true)
    setHost(host(b)); warmUp()
    expect(workers).toHaveLength(2)
    expect(workers[1].url).toContain('scope=' + 'b'.repeat(64))
  })

  it('discards a write whose body was still being encoded when the profile changed', async () => {
    vi.stubGlobal('Worker', FakeWorker)
    const a = bridge('a'.repeat(64)), b = bridge('b'.repeat(64))
    setHost(host(a))
    const pending = localFetch('/api/v1/diary', { method:'POST', body:'{}' })
    a.close()
    stopLocal()
    setHost(host(b))
    await expect(pending).rejects.toThrow()
    expect(b.read).not.toHaveBeenCalled()
    expect(b.commit).not.toHaveBeenCalled()
  })

  it('never commits a late answer of the old worker into the next account', async () => {
    vi.stubGlobal('Worker', FakeWorker)
    const a = bridge('a'.repeat(64)), b = bridge('b'.repeat(64))
    setHost(host(a))
    const pending = localFetch('/api/v1/diary', { method: 'POST', body: '{}' })
    await new Promise(r => setTimeout(r, 0))
    const old = workers[0], id = old.posted.find(m => m.type === 'request').req.id
    a.close()
    setHost(host(b))
    // the answer arrives after the switch, before the worker is stopped
    old.emit({ type: 'response', res: { id, status: 200, headers: [], body: '{}', patch: { 'diary_entries/x': { date: '2026-12-17' } } } })
    await expect(pending).rejects.toThrow(/no longer open/)
    expect(b.commit).not.toHaveBeenCalled()
  })
})
