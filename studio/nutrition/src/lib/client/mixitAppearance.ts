import { appRoot, embeddedHost } from './host'
// Nutrition is a same-origin view of Gruntz. The outer app owns appearance.
export function followHostAppearance(): (() => void) | undefined {
  if (typeof window === 'undefined') return
  const inPage = embeddedHost()
  if (!inPage && window.parent === window) return
  let host: HTMLElement
  try { host = inPage ? inPage.hostRoot : window.parent.document.documentElement } catch { return }
  const sync = () => {
    const root = appRoot()
    root.dataset.theme = host.dataset.theme === 'light' ? 'light' : 'dark'
    const colors = (inPage ? window : window.parent).getComputedStyle(host)
    for (const name of [
      '--acc', '--acc-ink', '--on-acc', '--acc-2', '--cta', '--on-cta', '--cta-pressed',
      '--bg', '--bg-el', '--surface', '--label-2', '--label-dim',
    ]) {
      const value = colors.getPropertyValue(name).trim()
      if (value) root.style.setProperty(name, value)
    }
  }
  sync()
  const observer = new MutationObserver(sync)
  observer.observe(host, {attributes: true, attributeFilter: ['data-theme','data-accent','style','class']})
  // Changing system contrast updates the host stylesheet without mutating its root.
  const contrast = (inPage ? window : window.parent).matchMedia?.('(prefers-contrast: more)')
  contrast?.addEventListener?.('change', sync)
  return () => {
    observer.disconnect()
    contrast?.removeEventListener?.('change', sync)
  }
}
