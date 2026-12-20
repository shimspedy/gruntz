import './lib/frame-guard.js'
import { withNativeHost } from './lib/gruntz-host.js'

// An erase job must not initialize the training store, which opens media and
// schedules mirror writes during module evaluation. Normal routes boot unchanged.
const mobile = import.meta.env.VITE_MOBILE === '1'
const start = () => import('./studio-main.jsx')
if (mobile && window.location.hash === '#erase') {
  import('./lib/gruntz-erase.js').then(module => module.waitForEraseJob())
} else if (mobile) {
  // Wait before importing any store. Otherwise an early media open could use
  // the shared fallback database before Android delivers the profile ID.
  withNativeHost(start)
} else {
  start()
}
