// `next/navigation` for Nutrition's screens inside Gruntz's page (local/embed). The same hooks
// the screens already call, over the in-memory window of src/lib/client/nav.ts, so every path
// keeps the shape the Next.js export gave it: /nutrition-app/<route>/?<query>.
import { createContext, useContext, useMemo, useSyncExternalStore } from 'react'
import { embeddedHost, scrollToY } from '@/lib/client/host'
import { navHistory, navLocation, onNavChange } from '@/lib/client/nav'

export const BASE = '/nutrition-app'

/** A path of the export without its base, index.html or trailing slash: '/', '/add', '/settings/look'. */
export const routePath = (p: string) =>
  p.replace(/^\/nutrition-app(?=\/|$)/, '').replace(/\/index\.html$/, '/').replace(/(.)\/$/, '$1') || '/'

const external = (href: string) => /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')

/** Where a screen's href points, as an address of the export (basePath and trailing slash, like Next). */
export function exportHref(href: string): string {
  if (external(href)) return href
  const cur = new URL(navLocation().href)
  const u = new URL(href, 'http://v' + routePath(cur.pathname))
  const path = u.pathname === '/' ? '/' : u.pathname.replace(/\/$/, '') + '/'
  return BASE + path + u.search + u.hash
}

const subscribe = (fn: () => void) => onNavChange(fn)
const useHref = () => useSyncExternalStore(subscribe, () => navLocation().href, () => navLocation().href)

export function usePathname(): string {
  const href = useHref()
  return routePath(new URL(href).pathname)
}

export type ReadonlyURLSearchParams = URLSearchParams
export function useSearchParams(): ReadonlyURLSearchParams {
  const href = useHref()
  return useMemo(() => new URLSearchParams(new URL(href).search), [href])
}

/** The route's placeholders ({ id }, { code }, { page }), set by the route table. */
export const ParamsContext = createContext<Record<string, string>>({})
export function useParams<T extends Record<string, string> = Record<string, string>>(): T {
  return useContext(ParamsContext) as T
}

type NavOpts = { scroll?: boolean }
// Next brings a newly pushed page to the top; a query change on the same page keeps its place.
const toTop = (before: string, opts?: NavOpts) => {
  if (opts?.scroll === false) return
  const owner = embeddedHost()
  const path = navLocation().pathname
  if (!owner || routePath(path) === before) return
  requestAnimationFrame(() => {
    if (owner === embeddedHost() && navLocation().pathname === path) scrollToY(0)
  })
}

export const router = {
  push(href: string, opts?: NavOpts) {
    if (external(href)) { window.open(href, '_blank', 'noopener'); return }
    const before = routePath(navLocation().pathname)
    navHistory().pushState(null, '', exportHref(href))
    toTop(before, opts)
  },
  replace(href: string, opts?: NavOpts) {
    if (external(href)) { window.open(href, '_blank', 'noopener'); return }
    const before = routePath(navLocation().pathname)
    navHistory().replaceState(navHistory().state, '', exportHref(href))
    toTop(before, opts)
  },
  back() { navHistory().back() },
  forward() { navHistory().forward() },
  refresh() { navLocation().reload() },
  prefetch() {},
}
export function useRouter() {
  return router
}

/** Thrown by notFound(): the route table shows the not-found screen in the page's place. */
export class NotFoundSignal extends Error {
  constructor() { super('NEXT_NOT_FOUND') }
}
export function notFound(): never {
  throw new NotFoundSignal()
}

/** Thrown by redirect(): the route table replaces the address and renders the target instead. */
export class RedirectSignal extends Error {
  constructor(public href: string) { super('NEXT_REDIRECT') }
}
export function redirect(href: string): never {
  throw new RedirectSignal(href)
}
export const permanentRedirect = redirect
