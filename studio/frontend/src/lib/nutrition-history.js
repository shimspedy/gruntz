// The browser's Back and Forward through Nutrition's screens. Nutrition keeps its own addresses in
// memory (nutrition/src/lib/client/nav.ts) because the router owns the real one, so each screen it
// opens also gets a browser entry here, at the same address, as the sheets do (components/Modals.jsx).
// Browser builds only: the phone apps answer Back themselves (lib/back.js).
import { MOBILE } from './mobile.js'
import { notePath } from './nav.js'

const KEY = 'MiXitDiary'

/** One mounted diary's browser entries, or undefined in the phone apps. */
export function nutritionHistory(mobile = MOBILE) {
  if (mobile) return undefined
  // entries outlive a profile and a reload: only the diary that made one answers to it
  const session = Date.now().toString(36) + Math.random().toString(36).slice(2)
  const mark = () => { const m = history.state?.[KEY]; return m?.session === session ? m : null }
  const stamp = m => history.replaceState({ ...history.state, [KEY]: { session, ...m } }, '')
  return {
    /** Whether the browser is on an entry that already says which screen it shows. */
    marked: () => mark() !== null,
    /** Nutrition opened screen `to` from screen `from`. */
    push(from, to) {
      try { if (mark()?.entry !== from) stamp({ entry: from }) } catch { return } // Safari limits how often a page may write history
      // numbered as the router numbers a push, and the router's page otherwise; not a sheet's entry
      const state = { ...history.state, [KEY]: { session, entry: to, over: from } }
      delete state.MiXitSheet
      delete state.MiXitStory
      if (typeof state.idx === 'number') state.idx++
      try { history.pushState(state, '') } catch { return }
      notePath(location.hash.slice(1).split('?')[0] || '/', state.key)
    },
    /** Nutrition's own back button: true when the browser goes back with it (popstate follows). */
    back(from, to) {
      const m = mark()
      if (m?.entry === from && m.over === to) { history.back(); return true }
      if (m) stamp({ entry: to })
      return false
    },
    /** Calls `fn` with the screen of each entry the browser's Back or Forward lands on. */
    listen(fn) {
      const onPop = () => { const m = mark(); if (m) fn(m.entry) }
      window.addEventListener('popstate', onPop)
      return () => window.removeEventListener('popstate', onPop)
    },
  }
}
