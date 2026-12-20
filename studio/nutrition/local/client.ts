// The page's side of the on-phone server: a fetch that asks the worker instead of the network.
// Only /api/ paths of this app go there; everything else is a normal fetch.
import type { FromWorker, LocalRequest, ToWorker } from './protocol'

import {parentBridge} from './mixit-scope'
let profileVersion = 0
let worker: Worker | null = null
let nextId = 1
const waiting = new Map<number, { resolve: (r: Response) => void; reject: (e: unknown) => void }>()
const bootListeners = new Set<(step: string) => void>()
let bootStep = 'opening'
let bootError: string | null = null

function start(): Worker {
  if (worker) return worker
  // The worker serves the account it was started for, and answers only through that account's
  // bridge: inside Gruntz's page that bridge is closed when the account changes (stopLocal), so a
  // late answer can never be committed into the next account's records.
  const bridge = parentBridge()
  const w = new Worker('/nutrition-app/local/w/worker.js?scope='+bridge.scope, { type: 'module', name: 'Gruntz Nutrition' })
  w.addEventListener('message', async (ev: MessageEvent<FromWorker>) => {
    if (worker !== w) return
    const m = ev.data
    if (m.type === 'managed-ai') {
      // This bridge is bound to the frame's current signed-in account, never to a user ID from the worker.
      try {
        const reply = await bridge.ai(m.input)
        if (worker === w) w.postMessage({type:'managed-ai-reply',id:m.id,reply} satisfies ToWorker)
      } catch {
        if (worker === w) w.postMessage({type:'managed-ai-reply',id:m.id,reply:{status:503,body:{}}} satisfies ToWorker)
      }
    } else if (m.type === 'boot') {
      bootStep = m.step
      bootListeners.forEach((fn) => fn(bootStep))
    } else if (m.type === 'boot-error') {
      bootError = m.message
      bootListeners.forEach((fn) => fn('error'))
    } else if (m.type === 'response') {
      const p = waiting.get(m.res.id)
      if (!p) return
      // when the first answer came, in ms since the page began (read by the tests)
      const g = window as unknown as { __onFirstAnswer?: number }
      g.__onFirstAnswer ??= Math.round(performance.now())
      waiting.delete(m.res.id)
      // a body is not allowed on these statuses
      const empty = m.res.status === 204 || m.res.status === 205 || m.res.status === 304
      try { if(m.res.patch) await bridge.commit(m.res.patch) } catch(e) {p.reject(e); return}
      if (worker !== w) { p.reject(new DOMException("Aborted", "AbortError")); return }
      if(m.res.status >= 500) profileVersion=0
      p.resolve(new Response(empty ? null : m.res.body, { status: m.res.status, headers: m.res.headers }))
    }
  })
  w.addEventListener('error', (ev) => {
    if (worker !== w) return
    bootError = ev.message || 'The app could not start its database'
    bootListeners.forEach((fn) => fn('error'))
    for (const p of waiting.values()) p.reject(new TypeError('local server failed'))
    waiting.clear()
  })
  worker = w
  return w
}

/**
 * Ends this account's database (Gruntz: sign-out or another account, nutrition/local/embed):
 * the worker stops, requests still waiting fail, and the next account starts its own.
 */
export function stopLocal() {
  worker?.terminate()
  bootListeners.clear()
  worker = null
  for (const p of waiting.values()) p.reject(new DOMException('Aborted', 'AbortError'))
  waiting.clear()
  profileVersion = 0
  bootStep = 'opening'
  bootError = null
}

/** Start the database before the first screen asks for anything. */
export function warmUp() {
  start()
}

export function bootState(): { step: string; error: string | null } {
  return { step: bootError ? 'error' : bootStep, error: bootError }
}

export function onBoot(fn: (step: string) => void): () => void {
  bootListeners.add(fn)
  return () => bootListeners.delete(fn)
}

export function isLocalApi(input: RequestInfo | URL): boolean {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  try {
    // WebKit may report an opaque origin for a local app scheme.
    const base = new URL(window.location.href)
    const u = new URL(raw, base)
    return u.protocol === base.protocol && u.host === base.host && u.pathname.startsWith('/api/')
  } catch {
    return false
  }
}

export async function localFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (!isLocalApi(input)) return fetch(input, init)
  // a Request does the encoding for us: JSON, or a form with a photo and its boundary header
  const owner = parentBridge()
  const req = new Request(typeof input === 'string' ? new URL(input, window.location.href) : input, init)
  const signal = init?.signal ?? req.signal
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  const url = new URL(req.url)
  const body = ['GET', 'HEAD'].includes(req.method) ? null : await req.arrayBuffer()
  const id = nextId++
  if (signal?.aborted || owner !== parentBridge()) throw new DOMException('Aborted', 'AbortError')
  const snapshot = owner.read(profileVersion)
  if(snapshot) profileVersion = snapshot.version
  const msg: LocalRequest = { snapshot, id, method: req.method, url: url.pathname + url.search, headers: [...req.headers.entries()], body: body && body.byteLength ? body : null }
  const w = start()
  return new Promise<Response>((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    signal?.addEventListener(
      'abort',
      () => {
        if (!waiting.delete(id)) return
        w.postMessage({ type: 'abort', id } satisfies ToWorker)
        reject(new DOMException('Aborted', 'AbortError'))
      },
      { once: true },
    )
    w.postMessage({ type: 'request', req: msg } satisfies ToWorker, msg.body ? [msg.body] : [])
  })
}

// for the browser tests (e2e/.tmp): ask the on-phone server directly
if (typeof window !== 'undefined') (window as unknown as { __onLocalFetch?: typeof localFetch }).__onLocalFetch = localFetch
