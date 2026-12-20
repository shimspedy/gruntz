// Loads Nutrition into Gruntz's page (nutrition/local/embed/mount.tsx) on first use, with its
// style sheets: one for its shadow root, one small one for the document (@property and
// @font-face, which a shadow root ignores; only --tw-* names and Nutrition's own fonts).

/** The Nutrition screen a Gruntz address opens: /nutrition → '/', /nutrition/settings → '/settings'. */
export function nutritionPath(pathname = '') {
  const rest = String(pathname).replace(/^\/(?:nutrition|food)(?=\/|$)/, '')
  return rest && rest !== '/' ? rest.replace(/\/$/, '') : '/'
}

let documentCss = false
let loadedModule = null
let loading = null
/** The embed module and its style sheets, loaded once. */
export function loadNutrition() {
  if (!loading) {
    // before Nutrition's modules run: their import-time code leaves this document alone (host.ts inPage)
    globalThis.__gruntzNutritionInPage = true
    loading = Promise.all([
      import('../../../nutrition/local/embed/mount.tsx'),
      import('../../../nutrition/local/embed/generated/shadow.css?raw'),
      import('../../../nutrition/local/embed/generated/document.css?raw'),
    ]).then(([mod, shadow, doc]) => { loadedModule = mod; return { mod, shadow: shadow.default, doc: doc.default } })
    loading.catch(() => { loading = null })
  }
  return loading
}

/** Draws Nutrition into a shadow root: resolves to { unmount, go }. */
export async function mountNutrition({ shadow, host, start, cancelled = () => false }) {
  const { mod, shadow: css, doc } = await loadNutrition()
  // an effect cleaned up while the code loaded (StrictMode, a quick sign-out) mounts nothing
  if (cancelled()) return null
  if (!documentCss) {
    const el = document.createElement('style')
    el.dataset.nutrition = ''
    el.textContent = doc
    document.head.append(el)
    documentCss = true
  }
  return mod.mount({ shadow, css, host, start: typeof start === 'function' ? start() : start })
}

/** Android Back and a tap on the open tab, inside Nutrition: true when Nutrition handled it. */
export function nutritionNavigation(action) {
  if (!document.querySelector('.mixit-nutrition-panel:not([hidden]) .nutrition-frame')) return false
  return loadedModule ? loadedModule.handleNavigation(action) : false
}
