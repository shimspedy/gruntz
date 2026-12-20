import { useId } from 'react'
import Icon from './Icon.jsx'
import { t } from '../lib/i18n.js'

function NutritionMark() {
  return <Icon name="apple" />
}

// Motion inspired by Nicolas Jesenberger's Gooey Toggle Switch
// https://codepen.io/nicolasjesenberger/pen/xxmbvxL
// Filter only the white shapes. The two symbols stay sharp at small sizes.
function LiquidThumb() {
  const id = 'mode-' + useId().replace(/[^a-z0-9_-]/gi, '')
  return <svg className="mixit-mode-liquid" viewBox="0 0 93.6 36" aria-hidden="true" focusable="false">
    <defs>
      <filter id={id} x="-15%" y="-40%" width="130%" height="180%" colorInterpolationFilters="sRGB">
        <feGaussianBlur stdDeviation="2.15" />
        <feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 19 -8.6" />
      </filter>
    </defs>
    <g fill="white" filter={`url(#${id})`}>
      <circle className="mode-drop train" cx="18" cy="18" r="15"/>
      <circle className="mode-drop food" cx="75.6" cy="18" r="15"/>
      <rect className="mode-bridge" x="3" y="10" width="30" height="16" rx="8" />
    </g>
  </svg>
}

export default function ModeSwitch({ nutrition, onChange }) {
  return <header className="mixit-mode-bar">
    <button type="button" role="switch" className="mixit-mode-switch" aria-label={t('Nutrition mode')}
      aria-checked={nutrition} onClick={()=>onChange(!nutrition)}
      title={nutrition ? t('Switch to Train') : t('Switch to Nutrition')}>
      <span className="mixit-mode-track" aria-hidden="true">
        <LiquidThumb />
        <span className="mixit-mode-thumb">
          <span className="train"><Icon name="dumbbell" /></span>
          <span className="food"><NutritionMark /></span>
        </span>
      </span>
    </button>
  </header>
}
