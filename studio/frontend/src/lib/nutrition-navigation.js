// The outer tabs and Android Back work across Nutrition (nutrition/local/embed), which shares
// this page: close its sheet, go back a screen, return to its diary, or scroll the diary up.
import { nutritionNavigation } from './nutrition-embed.js'

export function handleFoodNavigation(action) {
  try { return nutritionNavigation(action) } catch { return false }
}
