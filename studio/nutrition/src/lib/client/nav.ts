import { scrollY as scrollYOf } from './host'
// Where Nutrition's screens keep their address and history.
//
// On its own (the web app, the old frame) that is the browser's: window.location and
// window.history. Inside Gruntz's page (local/embed) the screens share one document with
// Training, whose router owns the real address, so they get a window of their own in memory:
// the same paths under /nutrition-app/, the same pushState/replaceState/back and popstate, so
// lib/client/pageStack.ts, the date in the diary's query and every other caller behave as before.

type Listener = (e: Event) => void
export type NavWindow = {
  history: History
  location: Location
  scrollY: number
  addEventListener: (type: string, fn: Listener, opts?: unknown) => void
  removeEventListener: (type: string, fn: Listener, opts?: unknown) => void
}

/** The app around Nutrition keeping the browser's own Back and Forward in step, by entry number. */
export type BrowserHistory = {
  push: (from: number, to: number) => void
  /** True when the browser goes back instead; `listen` then reports where it landed. */
  back: (from: number, to: number) => boolean
  listen: (fn: (entry: number) => void) => () => void
}

let embedded: (NavWindow & { subscribe: (fn: () => void) => () => void }) | null = null
let stopBrowser: (() => void) | undefined

/** The window the screens navigate in: the virtual one inside Gruntz, else the browser's. */
export const navWindow = (): NavWindow => embedded ?? (window as unknown as NavWindow)
export const navHistory = (): History => navWindow().history
export const navLocation = (): Location => navWindow().location
export const isEmbedded = () => embedded !== null
/** Every change of the virtual address (push, replace, traversal); nothing to do on the web. */
export const onNavChange = (fn: () => void): (() => void) => (embedded ? embedded.subscribe(fn) : () => {})

export function clearEmbeddedNav() {
  stopBrowser?.()
  stopBrowser = undefined
  embedded = null
}

/** Installs the in-memory window, starting at `start` (a path under /nutrition-app/). */
export function installEmbeddedNav(start: string, origin = window.location.href, browser?: BrowserHistory) {
  clearEmbeddedNav()
  type Entry = { id: number; url: URL; state: unknown }
  let ids = 0
  const at = (u: string | URL | null | undefined, base: URL) => new URL(String(u ?? base.href), base)
  let entries: Entry[] = [{ id: ids++, url: new URL(start, origin), state: null }]
  let i = 0
  const listeners = new Map<string, Set<Listener>>()
  const subs = new Set<() => void>()
  const notify = () => subs.forEach((f) => f())
  const fire = (type: string) => {
    const ev = new Event(type)
    Object.defineProperty(ev, 'state', { value: entries[i].state })
    listeners.get(type)?.forEach((f) => f(ev))
  }
  const cur = () => entries[i].url
  const go = (delta: number) => {
    const n = Math.max(0, Math.min(entries.length - 1, i + delta))
    if (n === i) return
    if (delta === -1 && browser?.back(entries[i].id, entries[n].id)) return
    i = n
    // a traversal is asynchronous in a browser: popstate after the call returns
    queueMicrotask(() => {
      fire('popstate')
      notify()
    })
  }
  stopBrowser = browser?.listen((id) => {
    const n = entries.findIndex((e) => e.id === id)
    if (n < 0 || n === i) return
    i = n
    fire('popstate')
    notify()
  })
  const history = {
    get length() { return entries.length },
    get state() { return entries[i].state },
    scrollRestoration: 'manual' as ScrollRestoration,
    pushState(state: unknown, _unused: string, url?: string | URL | null) {
      const next = { id: ids++, url: at(url, cur()), state: structuredClone(state) }
      browser?.push(entries[i].id, next.id)
      entries = [...entries.slice(0, i + 1), next]
      i = entries.length - 1
      notify()
    },
    replaceState(state: unknown, _unused: string, url?: string | URL | null) {
      entries[i] = { id: entries[i].id, url: at(url, cur()), state: structuredClone(state) }
      notify()
    },
    back() { go(-1) },
    forward() { go(1) },
    go(d = 0) { go(d) },
  }
  const location = {
    get href() { return cur().href },
    get origin() { return cur().origin },
    get protocol() { return cur().protocol },
    get host() { return cur().host },
    get hostname() { return cur().hostname },
    get port() { return cur().port },
    get pathname() { return cur().pathname },
    get search() { return cur().search },
    get hash() { return cur().hash },
    set hash(h: string) { const u = new URL(cur()); u.hash = h; history.pushState(null, '', u); fire('hashchange') },
    assign(u: string) { history.pushState(null, '', u) },
    replace(u: string) { history.replaceState(null, '', u) },
    // The screens' "reload" (after a restore, a retry) means start this screen again.
    reload() { notify() },
    toString() { return cur().href },
  }
  embedded = {
    history: history as unknown as History,
    location: location as unknown as Location,
    get scrollY() { return scrollYOf() },
    addEventListener(type, fn) {
      if (type !== 'popstate' && type !== 'hashchange') return window.addEventListener(type, fn as EventListener)
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(fn)
    },
    removeEventListener(type, fn) {
      if (type !== 'popstate' && type !== 'hashchange') return window.removeEventListener(type, fn as EventListener)
      listeners.get(type)?.delete(fn)
    },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn) },
  }
  return embedded
}
