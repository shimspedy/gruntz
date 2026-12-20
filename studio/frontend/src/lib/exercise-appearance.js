// These four retired profile themes originally selected dark mode. Other retired
// themes used light mode. The translation keeps older profiles and backups readable.
const oldDarkThemes = new Set(['13-midnight-ice', '14-ember', '15-ultraviolet', '16-firefly'])

export function appearanceSetting(state) {
  const theme = state?.theme
  if (theme === 'dark' || theme === 'light' || theme === 'system') return theme
  return oldDarkThemes.has(theme) ? 'dark' : 'light'
}

export function migrateExerciseAppearance(state) {
  if (typeof state.theme === 'string') state.theme = appearanceSetting(state)
  delete state.exerciseHighlight
}

export const DARK_COLOR_SCHEME = '(prefers-color-scheme: dark)'
export const systemUsesDark = () => !!globalThis.matchMedia?.(DARK_COLOR_SCHEME)?.matches

export function onSystemAppearanceChange(callback, win = globalThis) {
  const query = win?.matchMedia?.(DARK_COLOR_SCHEME)
  query?.addEventListener?.('change', callback)
  return () => query?.removeEventListener?.('change', callback)
}

export function resolveAppearance(preference, systemDark) {
  return preference === 'system' ? (systemDark ? 'dark' : 'light') : preference
}

export function exerciseMediaThemeFromState(state, systemDark) {
  const preference = appearanceSetting(state)
  const mode = resolveAppearance(preference, systemDark ?? (preference === 'system' && systemUsesDark()))
  return mode === 'dark' ? 'dark' : null
}
