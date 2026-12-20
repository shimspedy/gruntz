// Gruntz, the app these screens run inside. In one page with Training (local/embed) Gruntz
// hands its bridge in directly; in the old frame it hung it on the <iframe> element. Standalone
// (the web app) there is no host and every caller keeps its own behaviour.

import type { BrowserHistory } from './nav'

export type MixitHost = {
  /** The account bridge (frontend/src/lib/integrated-nutrition.js makeNutritionBridge). */
  bridge: unknown
  /** The element Nutrition lives in: Pro requests and other events bubble from here. */
  element: HTMLElement
  /** Opens Gruntz's own Settings screen (one Settings for Training and Nutrition). */
  openSettings: () => void
  restart?: () => void
  /** The browser's Back and Forward, in a browser; the phone apps answer Back themselves. */
  history?: BrowserHistory
  /** Hands an export to Gruntz's share sheet (WKWebView cannot save a blob URL). */
  shareFile?: (blob: Blob, name: string) => Promise<void>
  /** Gruntz's <html>: theme, accent and text size are read from there. */
  hostRoot: HTMLElement
  /** Nutrition's own root inside Gruntz's page: what <html> was in the frame (theme, lang, dir). */
  appRoot: HTMLElement
  /** The shadow root Nutrition renders into: its styles and Training's never meet. */
  shadow: ShadowRoot
  /** Whether Nutrition is the mode on screen (its gestures stay quiet while Training is). */
  isActive: () => boolean
  /** What the frame's window was: the box Nutrition scrolls in, under Gruntz's mode switch. */
  scroller: HTMLElement
}

let host: MixitHost | null = null
export const setHost = (h: MixitHost | null) => { host = h }
export const embeddedHost = () => host
/**
 * Whether Nutrition runs inside Gruntz's page, true even before mount() (Gruntz's loader sets the
 * flag before importing these modules): import-time code must then leave Gruntz's document alone.
 */
export const inPage = (): boolean =>
  !!host || (typeof window !== 'undefined' && !!(window as unknown as { __gruntzNutritionInPage?: boolean }).__gruntzNutritionInPage)

const frame = (): (Element & { __mixitNutrition?: unknown }) | null => {
  try { return typeof window !== 'undefined' ? (window.frameElement as Element & { __mixitNutrition?: unknown } | null) : null } catch { return null }
}

/** Gruntz's account bridge, or undefined outside Gruntz. */
export function hostBridge<T>(): T | undefined {
  return (host?.bridge ?? frame()?.__mixitNutrition) as T | undefined
}

/** Where events for Gruntz (a Pro request) are dispatched: Nutrition's own element in Gruntz. */
export function hostElement(): Element | null {
  return host?.element ?? frame()
}

/** True inside Gruntz, in one page or in the old frame. */
export function inGruntz(): boolean {
  if (inPage()) return true
  try { return window.parent !== window && window.parent.location.origin === window.location.origin } catch { return false }
}

/** Nutrition's root element: its <html> on its own, the element it is mounted in inside Gruntz. */
export function appRoot(): HTMLElement {
  return host?.appRoot ?? document.documentElement
}

/** Where Nutrition's elements are looked up: its shadow root inside Gruntz, else the document. */
export function scope(): Document | ShadowRoot {
  return host?.shadow ?? document
}

/** Whether Nutrition is on screen. Always on its own; inside Gruntz only in Nutrition mode. */
export function active(): boolean {
  return host ? host.isActive() : true
}

/** The focused element as Nutrition sees it (inside a shadow root the document only sees the host). */
export function activeEl(): Element | null {
  return host ? host.shadow.activeElement : document.activeElement
}

/** Where sheets and other overlays are portalled: inside Nutrition's root so its styles reach them. */
export function portalTarget(): HTMLElement {
  return host?.appRoot ?? document.body
}

/** The element an event really started on, also for a listener outside the shadow root. */
/**
 * Whether an event began on Nutrition itself. In the frame every event did; in Gruntz's page the
 * document's listeners also hear Training's mode switch, which Nutrition's gestures must leave alone.
 */
export function fromApp(e: Event): boolean {
  return !host || (e.composedPath?.() ?? []).includes(host.element)
}

export function evTarget(e: Event): EventTarget | null {
  return (e.composedPath?.()[0] as EventTarget | undefined) ?? e.target
}

/* ---------- the viewport: the window on its own, the scroller under the mode switch in Gruntz ---------- */

export const scrollY = (): number => (host ? host.scroller.scrollTop : window.scrollY)
export function scrollToY(top: number, behavior: ScrollBehavior = 'auto') {
  if (host) host.scroller.scrollTo({ top, behavior })
  else window.scrollTo({ top, behavior })
}
export const viewHeight = (): number => (host ? host.scroller.clientHeight : window.innerHeight)
export const viewWidth = (): number => (host ? host.scroller.clientWidth : window.innerWidth)
export const scrollHeight = (): number => (host ? host.scroller.scrollHeight : document.documentElement.scrollHeight)
/** Where the viewport starts on screen: 0 on its own, below the mode switch in Gruntz. */
export const viewTop = (): number => (host ? host.scroller.getBoundingClientRect().top : 0)
export function onScroll(fn: () => void, opts?: AddEventListenerOptions): () => void {
  const target: EventTarget = host?.scroller ?? window
  target.addEventListener('scroll', fn, opts)
  return () => target.removeEventListener('scroll', fn, opts)
}
/** What a sheet pins so the page under it cannot scroll: the body on its own, the scroller in Gruntz. */
export const scrollLock = (): HTMLElement => host?.scroller ?? document.body
