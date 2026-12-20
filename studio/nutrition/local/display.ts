import { isLocale, pickLocale } from '../src/i18n/locales'
import type { Row, Snapshot } from './mixit-scope'

type Host = Pick<Snapshot, 'lang' | 'state'>

// The training app ships additional languages and regional variants. Never put
// an unsupported language key into a nutrition user or a locale-aware formatter.
export function nutritionDisplay(host: Host, saved?: Row | null) {
  const locale = isLocale(saved?.locale) ? saved.locale : pickLocale(host.lang)
  const units = saved?.unit_system
  const unitSystem = units === 'metric' || units === 'imperial'
    ? units
    : host.state.unit === 'lb' ? 'imperial' : 'metric'
  return { locale, unitSystem, energy: saved?.energy_unit === 'kj' ? 'kj' : 'kcal' }
}

// Follow the host until a different choice is made in Nutrition Settings.
export function savedDisplay(host: Host, user: Row): Row {
  const defaults = nutritionDisplay(host)
  const display: Row = { energy_unit: user.energy_unit }
  if (user.locale !== defaults.locale) display.locale = user.locale
  if (user.unit_system !== defaults.unitSystem) display.unit_system = user.unit_system
  return display
}
