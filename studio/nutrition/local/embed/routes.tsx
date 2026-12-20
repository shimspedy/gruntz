// The screens of the Next.js export, by address, for Nutrition inside Gruntz's page. Each entry
// names its layout group like src/app does: (app) has the tab bar and page stack, (onboard) the
// welcome wizard, (public) only the root. Every screen loads on demand, as its export chunk did.
import type { ComponentType } from 'react'

type Load = () => Promise<{ default: ComponentType<any> }>
export type Group = 'app' | 'onboard' | 'public'
export type Route = { pattern: string; group: Group; page: Load }

const p = (load: Load) => load

// Screens already loaded, by pattern. A screen not here yet suspends once while its chunk loads;
// preloadScreens() fills this in the background so switching to Nutrition never waits on one.
const loaded = new Map<string, ComponentType<any>>()
const loading = new Map<string, Promise<unknown>>()
// Screens whose chunk did not load: thrown to the error screen, until it is shown and forgets them.
const failed = new Map<string, unknown>()
function load(route: Route) {
  const { pattern } = route
  if (!loading.has(pattern)) {
    loading.set(pattern, route.page().then((m) => void loaded.set(pattern, m.default), (error) => {
      loading.delete(pattern)
      failed.set(pattern, error)
      throw error
    }))
  }
  return loading.get(pattern)!
}
/** The component of a route, suspending (Next showed the previous screen meanwhile) the first time. */
export function screenOf(route: Route): ComponentType<any> {
  const c = loaded.get(route.pattern)
  if (c) return c
  if (failed.has(route.pattern)) throw failed.get(route.pattern)
  throw load(route)
}
/** Once the error screen is up: a retry, or coming back later, loads the screen again. */
export const forgetFailedScreens = () => failed.clear()
/** Loads every screen in the background, the start screen first. */
export async function preloadScreens(first?: Route) {
  // one that fails here is not the open screen's failure: opening it tries again
  const quiet = (r: Route) => load(r).catch(() => void failed.delete(r.pattern))
  if (first) await quiet(first)
  for (const r of ROUTES) await quiet(r)
}

export const ROUTES: Route[] = [
  { pattern: '/', group: 'app', page: p(() => import('@/app/(app)/page')) },
  { pattern: '/add', group: 'app', page: p(() => import('@/app/(app)/add/page')) },
  { pattern: '/admin', group: 'app', page: p(() => import('@/app/(app)/admin/page')) },
  { pattern: '/calendar', group: 'app', page: p(() => import('@/app/(app)/calendar/page')) },
  { pattern: '/checkin', group: 'app', page: p(() => import('@/app/(app)/checkin/page')) },
  { pattern: '/contribute', group: 'app', page: p(() => import('@/app/(app)/contribute/page')) },
  { pattern: '/foods', group: 'app', page: p(() => import('@/app/(app)/foods/page')) },
  { pattern: '/how', group: 'app', page: p(() => import('@/app/(app)/how/page')) },
  { pattern: '/nutrients', group: 'app', page: p(() => import('@/app/(app)/nutrients/page')) },
  { pattern: '/nutrients/:code', group: 'app', page: p(() => import('@/app/(app)/nutrients/[code]/page')) },
  { pattern: '/photo', group: 'app', page: p(() => import('@/app/(app)/photo/page')) },
  { pattern: '/recipes/:id', group: 'app', page: p(() => import('@/app/(app)/recipes/[id]/page')) },
  { pattern: '/scan', group: 'app', page: p(() => import('@/app/(app)/scan/page')) },
  { pattern: '/settings', group: 'app', page: p(() => import('@/app/(app)/settings/page')) },
  { pattern: '/settings/:page', group: 'app', page: p(() => import('@/app/(app)/settings/[page]/page')) },
  { pattern: '/shopping', group: 'app', page: p(() => import('@/app/(app)/shopping/page')) },
  { pattern: '/stats', group: 'app', page: p(() => import('@/app/(app)/stats/page')) },
  { pattern: '/supplements', group: 'app', page: p(() => import('@/app/(app)/supplements/page')) },
  { pattern: '/supplements/new', group: 'app', page: p(() => import('@/app/(app)/supplements/new/page')) },
  { pattern: '/welcome', group: 'onboard', page: p(() => import('@/app/(onboard)/welcome/page')) },
  { pattern: '/about', group: 'public', page: p(() => import('@/app/(public)/about/page')) },
  { pattern: '/privacy', group: 'public', page: p(() => import('@/app/(public)/privacy/page')) },
]

/** A placeholder's value, or null when the address is not valid encoding ('100%'). */
const decode = (part: string): string | null => {
  try { return decodeURIComponent(part) } catch { return null }
}

/** The route for a path ('/recipes/abc'), with its placeholders, or null for an unknown address. */
export function match(path: string): { route: Route; params: Record<string, string> } | null {
  const parts = path.split('/').filter(Boolean)
  for (const route of ROUTES) {
    const want = route.pattern.split('/').filter(Boolean)
    if (want.length !== parts.length) continue
    const params: Record<string, string> = {}
    const fits = want.every((w, i) => {
      if (!w.startsWith(':')) return w === parts[i]
      const value = decode(parts[i])
      if (value === null) return false
      params[w.slice(1)] = value
      return true
    })
    if (fits) return { route, params }
  }
  return null
}
