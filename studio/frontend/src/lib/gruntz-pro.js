import { useSyncExternalStore } from 'react'
import { host, requestNative } from './gruntz-host.js'

export const localBilling = true
let owner = null
const listeners = new Set()
function changed() { for (const fn of listeners) fn() }
export function subscribeGruntzAccess(fn) {
  if (!listeners.size) window.addEventListener('gruntz-host', changed)
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
    if (!listeners.size) window.removeEventListener('gruntz-host', changed)
  }
}

export function setGruntzBillingAccount(uid) {
  if (owner === uid) return
  owner = uid
  changed()
}
export function clearGruntzBillingAccount(uid) {
  if (uid === owner) setGruntzBillingAccount(null)
}

// RevenueCat eligibility, pass expiry and offline grace are evaluated in the app.
// Do not create an independent, potentially stale entitlement in browser storage.
export function hasGruntzPro(uid = owner) {
  const profile = host()
  return !!uid && uid === owner && uid === profile?.uid && profile.pro === true
}
export function useGruntzPro() {
  return useSyncExternalStore(subscribeGruntzAccess, () => hasGruntzPro(), () => false)
}
export async function refreshGruntzAccess() { changed() }

export async function openGruntzPro() {
  try { await requestNative('paywall') }
  catch {
    const { useUI } = await import('../store/useUI.js')
    useUI.getState().toast('Could not open Gruntz Pro. Try again.')
  }
}
