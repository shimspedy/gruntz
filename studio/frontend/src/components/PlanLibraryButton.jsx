import { t } from '../lib/i18n.js'
import { Button } from './ui.jsx'

export const openRoutines = () => import('./OfflineRoutines.jsx').then(m => m.openRoutineLibrary())

export default function PlanLibraryButton({ variant = 'tinted', onLeave, ...props }) {
  const browse = () => {
    onLeave?.()
    return openRoutines()
  }
  return <Button type="button" icon="clipboard" variant={variant} aria-haspopup="dialog" onClick={browse} {...props}>
    {t('Browse {0} plans', __BUNDLED_PLAN_COUNT__)}
  </Button>
}
