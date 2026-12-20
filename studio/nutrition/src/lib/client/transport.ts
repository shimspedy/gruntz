// How the app's own requests travel: over the network to its server, or, in the on-phone build,
// to the server inside the app (local/client.ts).
import { embeddedHost } from './host'
import { IS_LOCAL } from './local'

export const apiFetch: typeof fetch = IS_LOCAL ? async (input, init) => {
  const owner = embeddedHost()
  const client = await import('@local/client')
  if (owner !== embeddedHost()) throw new DOMException('Aborted', 'AbortError')
  return client.localFetch(input, init)
} : (input, init) => fetch(input, init)

/**
 * AbortSignal.any([AbortSignal.timeout(ms), signal]) for WebKit 15.5, Gruntz's iOS floor, which
 * has neither: aborts after `ms` with a TimeoutError, or when `signal` aborts, with its reason.
 */
export function timeoutSignal(ms: number, signal?: AbortSignal | null): AbortSignal {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(new DOMException('The operation timed out.', 'TimeoutError')), ms)
  const follow = () => { clearTimeout(timer); ctl.abort(signal?.reason) }
  if (signal?.aborted) follow()
  else signal?.addEventListener('abort', follow, { once: true })
  ctl.signal.addEventListener('abort', () => { clearTimeout(timer); signal?.removeEventListener('abort', follow) }, { once: true })
  return ctl.signal
}
