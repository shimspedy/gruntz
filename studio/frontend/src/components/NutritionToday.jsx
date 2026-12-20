import { useEffect, useState } from 'react'
import { useIntegratedNutrition } from '../lib/integrated-nutrition.js'
import { fastingNow } from '../lib/sister-nutrition.js'
import { t, dateLocale } from '../lib/i18n.js'
import { diaryTotals } from '../lib/diary-totals.js'
import { todayISO } from '../lib/format.js'
import Icon from './Icon.jsx'

function fastTime(ms) {
  return new Date(ms).toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit' })
}

export default function NutritionToday({ onOpen }) {
  const food = useIntegratedNutrition()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000)
    return () => clearInterval(timer)
  }, [])
  const day = food?.days?.find(d => d.date === todayISO())
  const fast = fastingNow({ fasting: food?.fasting, at: now }, now)
  const fasting = fast?.kind === 'fasting' ? t('Fasting until {0}', fastTime(fast.until))
    : fast?.kind === 'window' ? t('Eating window open until {0}.', fastTime(fast.until))
    : fast?.kind === 'opens' ? t('Eating window opens at {0}.', fastTime(fast.at)) : null
  if (!day && !fasting) return null
  return <button className="card nutrition-today" type="button" onClick={onOpen} data-tour="nutrition-today">
    <span className="nutrition-symbol"><Icon name="apple" /></span>
    <span className="nutrition-today-copy">
      <strong>{t('Nutrition')}</strong>
      <span>{diaryTotals(day) || t('Open your food diary')}</span>
      {fasting && <span className="nutrition-fasting" data-fast={fast.kind}><Icon name="moon" />{fasting}</span>}
    </span>
    <Icon name="chevronRight" className="nutrition-chevron" />
  </button>
}
