import { useSyncExternalStore } from 'react'
import { useStore } from '../store/useStore.js'
import { appearanceSetting, onSystemAppearanceChange, exerciseMediaThemeFromState, resolveAppearance, systemUsesDark } from './exercise-appearance.js'

export { exerciseMediaThemeFromState }

const noop = () => {}
const noSubscription = () => noop
const lightOnServer = () => false
export function useAppearance(preference) {
  const systemDark = useSyncExternalStore(preference === 'system' ? onSystemAppearanceChange : noSubscription,
    preference === 'system' ? systemUsesDark : lightOnServer, lightOnServer)
  return resolveAppearance(preference, systemDark)
}

export function useExerciseMediaTheme() {
  const theme = useStore(store => store.S?.theme)
  return useAppearance(appearanceSetting({ theme })) === 'dark' ? 'dark' : null
}

export function getExerciseMediaTheme() {
  return exerciseMediaThemeFromState(useStore.getState().S)
}
