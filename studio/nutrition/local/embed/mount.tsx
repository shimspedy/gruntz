// Nutrition inside Gruntz's own page: the same screens, layouts and styles as the Next.js export
// that used to run in an <iframe>, now one more part of the app. Gruntz (frontend/src/views/
// Nutrition.jsx) calls mount() once per account with a shadow root to draw into: Nutrition's
// Tailwind styles live in there and Training's stay outside, so neither looks any different.
//
// What the export's root layout did, this does: the boot screen, Text size and Motion, the boot
// gate; then (app)'s layout (account, tab bar, page stack) or (onboard)'s around the screen.
import { Component, Suspense, useSyncExternalStore, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { BOOT_CSS, BOOT_MARKUP } from '@/lib/bootScreen'
import { DisplayBoot } from '@/components/DisplayBoot'
import { BootGate } from '@/components/BootGate'
import AppLayout from '@/app/(app)/layout'
import OnboardLayout from '@/app/(onboard)/layout'
import ScreenError from '@/app/(app)/error'
import NotFound from '../app/not-found'
import { detachSwipeRows } from '@/lib/client/swipeRow'
import { clearHistoryTracker } from '@/lib/client/pageStack'
import { clearPageStack } from '@/components/PageStack'
import { detachOutbox, listenForOutbox } from '@/lib/client/outbox'
import { clearEmbeddedNav, installEmbeddedNav, navHistory, navLocation, onNavChange } from '@/lib/client/nav'
import { embeddedHost, scope, scrollToY, setHost, type MixitHost } from '@/lib/client/host'
import { forgetFailedScreens, match, preloadScreens, screenOf } from './routes'
import { applyDisplay, readDisplay } from '@/lib/client/display'
import { stopLocal } from '../client'
import { resetApiCache } from '@/lib/client/api'
import { clearToasts } from '@/components/ui'
import { NotFoundSignal, ParamsContext, RedirectSignal, exportHref, routePath, router } from './next-navigation'

// the same rewrite as scripts/local/embed-css.mjs, for the boot screen's own sheet
const remToNrem = (v: string) => v.replace(/(^|[^\w.-])(-?\d*\.?\d+)rem\b/g, '$1calc($2 * var(--nrem, 1rem))')

/** A screen's failure: not found and redirects as Next handles them, the rest as (app)/error.tsx. */
class Boundary extends Component<{ children: ReactNode; path: string; app: boolean }, { error: Error | null; path: string }> {
  state = { error: null as Error | null, path: this.props.path }
  static getDerivedStateFromError(error: Error) { return { error } }
  static getDerivedStateFromProps(p: { path: string }, s: { path: string }) {
    // a new address starts clean, as a new route segment does in Next
    return p.path !== s.path ? { error: null, path: p.path } : null
  }
  componentDidCatch(error: Error) {
    forgetFailedScreens()
    if (error instanceof RedirectSignal) navHistory().replaceState(null, '', exportHref(error.href))
  }
  render() {
    const { error } = this.state
    if (!error) return this.props.children
    if (error instanceof RedirectSignal) return null
    if (error instanceof NotFoundSignal || !this.props.app) return <NotFound />
    return <ScreenError error={error} reset={() => this.setState({ error: null })} />
  }
}

function Screen({ path }: { path: string }) {
  const m = match(path)
  if (!m) return <NotFound />
  const Page = screenOf(m.route)
  return <ParamsContext.Provider value={m.params}><Page /></ParamsContext.Provider>
}

function Nutrition() {
  const href = useSyncExternalStore(onNavChange, () => navLocation().href)
  const path = routePath(new URL(href).pathname)
  const group = match(path)?.route.group ?? 'app'
  const screen = (
    <Boundary path={path} app={group === 'app'}>
      <Suspense fallback={null}><Screen path={path} /></Suspense>
    </Boundary>
  )
  return (
    <>
      <div dangerouslySetInnerHTML={{ __html: BOOT_MARKUP }} />
      {group === 'app' ? <AppLayout>{screen}</AppLayout> : group === 'onboard' ? <OnboardLayout>{screen}</OnboardLayout> : screen}
      <DisplayBoot />
      <BootGate />
    </>
  )
}

const FRAME_CSS =
  ':host{display:block;position:relative;width:100%;height:100%}' +
  '.nutrition-viewport{position:absolute;inset:0;transform:translateZ(0);overflow:hidden}' +
  '.nutrition-scroller{position:absolute;inset:0;overflow-x:hidden;overflow-y:auto;overscroll-behavior:none;-webkit-overflow-scrolling:touch}'

/**
 * What public/mixit-dock.js did from inside the frame: Gruntz's accent, text size and bottom
 * safe area for Training's tab bar (--mixit-dock-*), and body.nutrition-home while the diary is
 * on screen, which shows Gruntz's Training/Nutrition switch in the diary's first row.
 */
function dock(root: HTMLElement): () => void {
  const host = document.documentElement
  const body = document.body
  const report = () => {
    const atHome = routePath(navLocation().pathname) === '/'
    body.classList.toggle('nutrition-home', body.classList.contains('nutrition-open') && atHome)
  }
  const offNav = onNavChange(report)
  report()
  const watchBody = new MutationObserver(report)
  watchBody.observe(body, { attributes: true, attributeFilter: ['class'] })
  const measure = document.createElement('span')
  measure.setAttribute('aria-hidden', 'true')
  measure.style.cssText = 'position:fixed;pointer-events:none;visibility:hidden;display:block;width:var(--sab,0px);height:0;overflow:hidden'
  body.appendChild(measure)
  const tokens: Record<string, string> = { accent: '--acc', ink: '--acc-ink', on: '--on-acc', bg: '--bg-el', label: '--label', secondary: '--label-2', sep: '--sep-op', radius: '--r-xl', hair: '--hair', leading: '--lh-body' }
  const sync = () => {
    const c = getComputedStyle(host)
    const b = getComputedStyle(body)
    const set = (name: string, v: string) => { if (v) root.style.setProperty('--mixit-dock-' + name, v) }
    for (const [name, token] of Object.entries(tokens)) set(name, c.getPropertyValue(token).trim())
    const rem = parseFloat(c.fontSize) || 16
    set('family', b.fontFamily)
    set('caption', rem * 0.6875 + 'px')
    set('icon', rem * 1.5625 + 'px')
    set('plus', rem * 1.625 + 'px')
    set('safe', measure.getBoundingClientRect().width + 'px')
  }
  sync()
  const watchStyle = new MutationObserver(sync)
  watchStyle.observe(host, { attributes: true })
  watchStyle.observe(body, { attributes: true })
  const sizes = new ResizeObserver(sync)
  sizes.observe(measure)
  window.addEventListener('resize', sync)
  return () => {
    offNav()
    watchBody.disconnect()
    watchStyle.disconnect()
    sizes.disconnect()
    window.removeEventListener('resize', sync)
    measure.remove()
    body.classList.remove('nutrition-home')
  }
}

export type MountOptions = {
  shadow: ShadowRoot
  /** The style sheet of the export (globals.css through Tailwind), already adapted to a shadow root. */
  css: string
  host: Omit<MixitHost, 'shadow' | 'appRoot' | 'scroller'>
  /** Where to start: a route path ('/', '/settings', '/add?meal=lunch'). */
  start?: string
}

/** Draws Nutrition into `shadow` and starts its database. Returns what tears it down again. */
export function mount({ shadow, css, host, start = '/' }: MountOptions): { unmount: () => void; go: (path: string) => void } {
  const style = document.createElement('style')
  // The frame was a window of its own under Gruntz's mode switch. The viewport stands for it:
  // transformed, so the screens' position:fixed (tab bar, sheets, scrims) is fixed to it, not to
  // the whole screen; the scroller inside is what the window's scroll was.
  style.textContent = FRAME_CSS + remToNrem(BOOT_CSS) + css
  const viewport = document.createElement('div')
  viewport.className = 'nutrition-viewport'
  const scroller = document.createElement('div')
  scroller.className = 'nutrition-scroller'
  const appRoot = document.createElement('div')
  // mixit-embedded: what public/mixit-dock.js marked the frame's <html> with (the switch row)
  appRoot.className = 'nutrition-root mixit-embedded'
  scroller.append(appRoot)
  viewport.append(scroller)
  shadow.append(style, viewport)
  const sizes = new ResizeObserver(() => {
    if (scroller.clientHeight) appRoot.style.setProperty('--nvh', scroller.clientHeight / 100 + 'px')
  })
  sizes.observe(scroller)
  const mine: MixitHost = { ...host, shadow, appRoot, scroller }
  setHost(mine)
  installEmbeddedNav('/nutrition-app/', undefined, host.history)
  navHistory().replaceState(null, '', exportHref(start))
  void preloadScreens(match(routePath(new URL(navLocation().href).pathname))?.route)
  // Text size and Motion before the first paint, as the frame's head script did
  applyDisplay(readDisplay())
  const undock = dock(appRoot)
  const stopReplay = listenForOutbox()
  const root: Root = createRoot(appRoot)
  root.render(<Nutrition />)
  return {
    unmount() {
      if (embeddedHost() !== mine) return
      sizes.disconnect()
      stopReplay()
      undock()
      root.unmount()
      // nothing of this account outlives it in the page: its database, cached answers, toasts
      stopLocal()
      detachOutbox()
      clearHistoryTracker()
      clearPageStack()
      detachSwipeRows()
      clearEmbeddedNav()
      resetApiCache()
      clearToasts()
      viewport.remove()
      style.remove()
      if (embeddedHost() === mine) setHost(null)
    },
    // Gruntz opening a Nutrition screen from outside (its Settings row, a shortcut): a push,
    // so Back returns to where Nutrition was, opened at its top as the frame did
    go(path: string) {
      if (embeddedHost() !== mine) return
      const to = exportHref(path)
      if (to !== navLocation().pathname + navLocation().search) router.push(path)
    },
  }
}


export { handleNavigation } from './navigation'
