import { t } from './i18n-core.js'
import { fmtNum } from './format.js'

export function diaryTotals(day) {
  if (!day) return ''
  return [
    day.kcal != null && t('{0} kcal', fmtNum(Math.round(day.kcal))),
    day.protein != null && t('{0} g protein', fmtNum(day.protein)),
  ].filter(Boolean).join(' · ')
}

