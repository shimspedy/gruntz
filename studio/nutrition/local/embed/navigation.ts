// Gruntz's Android Back and a re-tap of the open mode, inside Nutrition (local/embed/mount.tsx).
import { embeddedHost, scope, scrollToY } from '@/lib/client/host'
import { navHistory, navLocation } from '@/lib/client/nav'
import { exportHref, routePath } from './next-navigation'

/**
 * Gruntz's Back (Android) and a tap on the open mode's tab, as they worked across the frame
 * (frontend/src/lib/nutrition-navigation.js before the merge): close an open sheet, else go back
 * a screen, else return to the diary; at the diary a 'root' scrolls to the top and a 'back' is
 * Gruntz's to handle (false).
 */
export function handleNavigation(action: 'back' | 'root'): boolean {
  if (!embeddedHost()) return false
  if (action === 'back' && scope().querySelector('.sheet[role="dialog"]')) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    return true
  }
  const atDiary = routePath(navLocation().pathname) === '/'
  const state = navHistory().state as { __onIdx?: number } | null
  if (action === 'back' && (state?.__onIdx ?? 0) > 0) {
    navHistory().back()
    return true
  }
  if (!atDiary) {
    const home = [...scope().querySelectorAll<HTMLAnchorElement>('nav a[href]')].find((a) => routePath(new URL(a.href, location.href).pathname) === '/')
    if (home) home.click()
    else navHistory().replaceState(null, '', exportHref('/'))
    return true
  }
  if (action === 'root') scrollToY(0)
  return action === 'root'
}
