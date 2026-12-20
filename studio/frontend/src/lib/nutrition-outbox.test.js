// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setHost } from '../../../nutrition/src/lib/client/host.ts'
import { detachOutbox, enqueue, flush, outboxSnapshot, pendingOps, setOutboxUser } from '../../../nutrition/src/lib/client/outbox.ts'
import * as transport from '../../../nutrition/src/lib/client/transport.ts'

const scopeA = 'a'.repeat(64), scopeB = 'b'.repeat(64)
function open(scope) {
  setHost({ bridge: { scope } })
  setOutboxUser('worker-' + scope[0])
}
const add = id => enqueue({ id, method: 'POST', path: '/api/v1/diary/entries', body: { name: id }, at: 1 })
const accepted = () => new Response(JSON.stringify({ entry: { id: 'saved-A' } }))

beforeEach(() => {
  vi.stubGlobal('navigator', { onLine: true })
  vi.spyOn(transport, 'apiFetch').mockImplementation(async () => accepted())
  open(scopeA)
  add('A')
})
afterEach(() => {
  detachOutbox()
  setHost(null)
  localStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Nutrition offline writes', () => {
  it('releases the in-memory queue at teardown and keeps the saved write for its owner', () => {
    detachOutbox()
    expect(outboxSnapshot()).toEqual({ pending: 0, syncing: false, error: null })
    expect(JSON.parse(localStorage.getItem('on-outbox:' + scopeA + ':local'))[0].id).toBe('A')
  })

  it('keeps a late response out of the next profile’s queue and ID map', async () => {
    let finish
    transport.apiFetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const sending = flush(true)
    expect(transport.apiFetch).toHaveBeenCalledOnce()
    setOutboxUser(null)
    open(scopeB)
    add('B')
    finish(accepted())
    await sending
    expect(transport.apiFetch).toHaveBeenCalledOnce()
    expect(pendingOps().map(op => op.id)).toEqual(['B'])
    expect(localStorage.getItem('on-outbox-ids:' + scopeB + ':local')).toBe('{}')
    expect(JSON.parse(localStorage.getItem('on-outbox:' + scopeA + ':local'))[0].id).toBe('A')
    await flush(true)
    expect(transport.apiFetch).toHaveBeenLastCalledWith('/api/v1/diary/entries', expect.objectContaining({
      headers: expect.objectContaining({ 'x-outbox-user': 'worker-b', 'idempotency-key': 'B' }),
    }))
    expect(outboxSnapshot().pending).toBe(0)
  })

  it('does not send B’s queue under a delayed lock for A', async () => {
    let grant
    navigator.locks = { request: (_, __, run) => new Promise(resolve => { grant = () => resolve(run({})) }) }
    const sending = flush(true)
    open(scopeB)
    add('B')
    grant()
    await sending
    expect(transport.apiFetch).not.toHaveBeenCalled()
    expect(pendingOps().map(op => op.id)).toEqual(['B'])
  })

  it('sends queued writes even when AbortSignal.timeout is unavailable', async () => {
    vi.stubGlobal('AbortSignal', class extends AbortSignal { static timeout = undefined })
    await flush(true)
    expect(transport.apiFetch).toHaveBeenCalledOnce()
    expect(transport.apiFetch.mock.calls[0][1].signal.aborted).toBe(false)
    expect(pendingOps()).toEqual([])
  })
})
