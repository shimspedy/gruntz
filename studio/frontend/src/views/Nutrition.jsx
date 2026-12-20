import {openGruntzPro,useGruntzPro} from '../lib/gruntz-pro.js'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { MOBILE } from '../lib/mobile.js'
import { t } from '../lib/i18n.js'
import { makeNutritionBridge, nutritionProfileKey } from '../lib/integrated-nutrition.js'
import { useStore } from '../store/useStore.js'
import { mountNutrition, nutritionPath } from '../lib/nutrition-embed.js'
import { nutritionHistory } from '../lib/nutrition-history.js'

// Nutrition is part of this page: its screens draw into a shadow root under this element
// (nutrition/local/embed), so its look and Training's stay exactly as they were, but it shares
// Gruntz's page, account and store, and stays where it was while Training is on screen.
// WKWebView cannot save blob URLs: its exports go to Gruntz's native share sheet.
async function shareFile(blob, filename, live) {
  const name = String(filename || '').replace(/^.*[\\/]/, '').replace(/[\x00-\x1f\x7f]/g, '').trim()
  if (!name || name === '.' || name === '..') throw new Error('Invalid export filename')
  const { shareExportBlob } = await import('../lib/mobile.js')
  if (live()) return shareExportBlob(blob, name)
}

export default function Nutrition({ active, location: loc }) {
  const pro = useGruntzPro()
  const identity = useStore(nutritionProfileKey)
  const navigate = useNavigate()
  const navigateRef = useRef(navigate)
  useLayoutEffect(() => { navigateRef.current = navigate }, [navigate])
  const hostRef = useRef(null)
  const app = useRef(null)
  const browser = useRef(undefined)
  const activeRef = useRef(active)
  activeRef.current = active
  const openPath = nutritionPath(loc?.pathname)
  const [restore, setRestore] = useState(0)
  const [failed, setFailed] = useState(false)
  const wasActive = useRef(active)
  useEffect(() => {
    const returning = active && !wasActive.current
    wasActive.current = active
    if (returning && failed) {
      setFailed(false)
      setRestore(n => n + 1)
    }
  }, [active, failed])
  const target = useRef(openPath)
  const shortcut = loc?.state?.openFoodAt
  const opened = useRef({ openPath, shortcut })
  useLayoutEffect(() => {
    const was = opened.current
    opened.current = { openPath, shortcut }
    target.current = openPath
    // a new destination opens, the diary included; switching modes keeps the same one and its screen
    if (was.openPath === openPath && was.shortcut === shortcut) return
    // the browser's Back or Forward landed on a screen of its own (lib/nutrition-history.js): it stays
    if (!browser.current?.marked()) app.current?.go(openPath)
  }, [openPath, shortcut])

  useLayoutEffect(() => {
    const el = hostRef.current
    if (!el) return
    let live = true
    const bridge = makeNutritionBridge(identity, useStore.getState, {
      subscribe: useStore.subscribe,
      refresh: () => el.dispatchEvent(new Event('gruntz-diary-update')),
    })
    const history = browser.current = nutritionHistory()
    const shadow = el.shadowRoot || el.attachShadow({ mode: 'open' })
    mountNutrition({
      shadow,
      start: () => target.current,
      host: {
        bridge,
        history,
        element: el,
        hostRoot: document.documentElement,
        openSettings: () => { if (live) navigateRef.current('/settings') },
        restart: () => {
          if (!live) return
          target.current = '/'
          setRestore(n => n + 1)
        },
        shareFile: MOBILE ? (blob, filename) => {
          bridge.read()
          return shareFile(blob, filename, () => live)
        } : undefined,
        isActive: () => live && activeRef.current,
      },
      cancelled: () => !live,
    }).then(handle => {
      if (!live) handle?.unmount()
      else app.current = handle
    }).catch(() => {
      if (live) setFailed(true)
    })
    return () => {
      live = false
      bridge.close()
      const handle = app.current
      app.current = null
      // Finish the parent React commit before tearing down the diary root.
      if (handle) queueMicrotask(() => handle.unmount())
    }
  }, [identity, restore])

  useEffect(() => {
    const fn = e => { if (e.target?.classList?.contains('nutrition-frame')) openGruntzPro(e.detail === 'trends' ? 'Detailed nutrition trends' : 'AI meal estimates') }
    document.addEventListener('gruntz-request-pro', fn)
    return () => document.removeEventListener('gruntz-request-pro', fn)
  }, [])

  return <section className="nutrition-shell" aria-label={t('Nutrition')}>
    {failed && <div role="alert" className="nutrition-loading">{t('Could not load')}</div>}
    <div hidden={failed} ref={hostRef} className="nutrition-frame" data-gruntz-pro={String(pro)} />
  </section>
}
