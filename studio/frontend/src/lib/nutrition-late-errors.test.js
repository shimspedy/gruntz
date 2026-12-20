// @vitest-environment happy-dom
// A save or export still running when a profile closes has no screen left to report to: its
// failure must not reach the message list that the next profile's screens share.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, resetApiCache } from '../../../nutrition/src/lib/client/api.ts'
import { setHost } from '../../../nutrition/src/lib/client/host.ts'
import { saveFromApi } from '../../../nutrition/src/lib/client/saveFile.ts'
import * as transport from '../../../nutrition/src/lib/client/transport.ts'

const aborted = () => new DOMException('Aborted', 'AbortError')
const settle = () => new Promise(resolve => setTimeout(resolve, 0))
/** Holds the next request open until the test finishes it. */
function hold() {
  const request = {}
  vi.spyOn(transport, 'apiFetch').mockImplementation(() => new Promise((resolve, reject) => Object.assign(request, { resolve, reject })))
  return request
}

afterEach(() => { resetApiCache(); setHost(null); vi.restoreAllMocks() })

describe('Nutrition errors that arrive after a profile closes', () => {
  it.each([
    ['a stopped database', r => r.reject(aborted())],
    ['a late refusal', r => r.resolve(new Response('{"error":{"code":"internal"}}', { status: 500 }))],
  ])('drops %s instead of reporting it', async (_, finish) => {
    const request = hold(), told = vi.fn()
    void api('/api/v1/day-notes', { method: 'PUT', body: { text: 'synthetic' } }).then(told, told)
    resetApiCache()
    finish(request)
    await settle()
    expect(told).not.toHaveBeenCalled()
  })

  it('still reports a failed save to the profile that made it', async () => {
    const request = hold()
    const saving = api('/api/v1/day-notes', { method: 'PUT', body: { text: 'synthetic' } })
    request.reject(aborted())
    await expect(saving).rejects.toMatchObject({ status: 0, code: 'offline' })
  })

  it('ends an export quietly once its profile closed, and still reports one that failed while open', async () => {
    const share = vi.fn(), request = hold()
    setHost({ shareFile: share })
    const closed = saveFromApi('/api/local/backup', 'backup.tar.gz')
    setHost({ shareFile: share })
    request.reject(aborted())
    await expect(closed).resolves.toBeUndefined()
    const open = saveFromApi('/api/local/backup', 'backup.tar.gz')
    request.reject(aborted())
    await expect(open).rejects.toThrow('Aborted')
    expect(share).not.toHaveBeenCalled()
  })

  it('drops a share sheet that fails after its profile closed, and reports one that fails while open', async () => {
    let refuse
    const share = vi.fn(() => new Promise((_, reject) => { refuse = reject }))
    vi.spyOn(transport, 'apiFetch').mockImplementation(async () => new Response('synthetic'))
    setHost({ shareFile: share })
    const closed = saveFromApi('/api/local/backup', 'backup.tar.gz')
    await vi.waitFor(() => expect(share).toHaveBeenCalledOnce())
    setHost({ shareFile: share })
    refuse(new Error('synthetic share failure'))
    await expect(closed).resolves.toBeUndefined()
    const open = saveFromApi('/api/local/backup', 'backup.tar.gz')
    await vi.waitFor(() => expect(share).toHaveBeenCalledTimes(2))
    refuse(new Error('synthetic share failure'))
    await expect(open).rejects.toThrow('synthetic share failure')
  })
})
