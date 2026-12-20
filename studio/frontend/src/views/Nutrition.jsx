import {openGruntzPro,useGruntzPro} from '../lib/gruntz-pro.js'
import { useEffect } from 'react'
import { MOBILE } from '../lib/mobile.js'
import { t } from '../lib/i18n.js'
import { useNutritionFrame } from '../lib/integrated-nutrition.js'

export default function Nutrition({ active, location: loc }) {
  const pro=useGruntzPro()
  const { key, error, ...frame } = useNutritionFrame()
  useEffect(() => {
    if (!active) return
    // WKWebView cannot save blob URLs. The bundled diary hands its food exports
    // to Gruntz's native share sheet. Never use directory names from a file export.
    const share = async (blob, filename) => {
      const name = String(filename || '').replace(/^.*[\\/]/, '').replace(/[\x00-\x1f\x7f]/g, '').trim()
      if (!name || name === '.' || name === '..') throw new Error('Invalid export filename')
      const { shareExportBlob } = await import('../lib/mobile.js')
      return shareExportBlob(blob, name)
    }
    if (MOBILE) window.mixitShareNutritionFile = share
    return () => {
      if (window.mixitShareNutritionFile === share) delete window.mixitShareNutritionFile
    }
  }, [active])
  useEffect(()=>{const fn=e=>{if(e.target?.classList?.contains('nutrition-frame')) openGruntzPro(e.detail==='trends'?'Detailed nutrition trends':'AI meal estimates')};document.addEventListener('gruntz-request-pro',fn);return ()=>document.removeEventListener('gruntz-request-pro',fn)},[])
  if (frame.src && loc?.pathname.endsWith('/add')) frame.src = frame.src.replace(/index\.html$/, 'add/index.html')
  else if (frame.src && loc?.pathname.endsWith('/settings')) frame.src = frame.src.replace(/index\.html$/, 'settings/index.html')
  return <section className="nutrition-shell" aria-label={t('Nutrition')}>
    {error ? <div role="alert" className="nutrition-loading">{error}</div>
      : frame.src ? <iframe data-gruntz-pro={String(pro)} key={key + '/' + (loc?.state?.openFoodAt ?? '')} {...frame} title={'Gruntz ' + t('Nutrition')} className="nutrition-frame" allow="camera" />
        : <div role="status" className="nutrition-loading">{t('Loading…')}</div>}
  </section>
}
