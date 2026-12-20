// The outer tabs and Android Back work across the locally bundled Food document.
export function handleFoodNavigation(action, doc = document) {
  const frame = doc.querySelector('.mixit-nutrition-panel:not([hidden]) iframe.nutrition-frame')
  if (!frame) return false
  try {
    const child = frame.contentWindow
    const root = new URL(frame.src)
    root.pathname = root.pathname.slice(0,root.pathname.lastIndexOf('/nutrition-app/') + '/nutrition-app/'.length)
    const current = child.location
    if (current.origin !== root.origin || !current.pathname.startsWith(root.pathname)) return false
    if (action === 'back' && child.document.querySelector('.sheet[role="dialog"]')) {
      child.document.dispatchEvent(new child.KeyboardEvent('keydown', { key:'Escape', bubbles:true }))
      return true
    }
    const atDiary = [root.pathname, root.pathname + 'index.html'].includes(current.pathname)
    if (action === 'back' && child.history.state?.__onIdx > 0) {
      child.history.back()
      return true
    }
    if (!atDiary) {
      const home = [...child.document.querySelectorAll('nav a[href]')].find(a => [root.href, root.href + 'index.html'].includes(a.href))
      if (home) home.click()
      else current.replace(root.href + 'index.html')
      return true
    }
    if (action === 'root') child.scrollTo({top:0, behavior:'auto'})
    return action === 'root'
  } catch { return false }
}
