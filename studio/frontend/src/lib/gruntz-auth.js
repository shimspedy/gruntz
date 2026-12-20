import { host, requestNative } from './gruntz-host.js'
import { hasGruntzPro } from './gruntz-pro.js'

export async function restoreDeviceProfile() {
  const profile = host()
  if (!profile) return null
  const name = typeof profile.name === 'string' ? profile.name.replace(/[\u0000-\u001f\u007f]/g, '').trim() : ''
  return {
    id: profile.uid,
    name: [...name].slice(0, 40).join('') || 'Gruntz athlete',
    gruntz: true, deviceLocal: true,
  }
}

export function observeDeviceSession(onExpired) {
  const uid = host()?.uid
  const event = () => { if (host()?.uid !== uid) onExpired() }
  window.addEventListener('gruntz-host', event)
  return () => window.removeEventListener('gruntz-host', event)
}

// Never pass credentials, account IDs or model selection to the diary or Coach.
// Native code authenticates and validates each request with its own session.
async function inference(uid, request) {
  function check() {
    const user = host()
    if (!uid || user?.uid !== uid || !user.signedIn || localStorage.getItem('gym_owner') !== uid)
      throw Object.assign(Error('Sign in to Gruntz to continue.'), { status: 401, code: 'unauthorized' })
    if (!hasGruntzPro(uid)) throw Object.assign(Error('Gruntz Pro required.'), { status: 402, code: 'entitlement_required' })
  }
  check()
  if (request.consent !== true && request.input?.consent !== true)
    throw Object.assign(Error('Confirm sharing first.'), { status: 403, code: 'consent' })
  const result = await requestNative('coach', request)
  check()
  return result
}

export async function callGruntzCoach(uid, { kind, payload, repair, consent }) {
  const result = await inference(uid, { kind, payload, repair, consent })
  if (typeof result?.text !== 'string' || !result.text.trim()) throw Error('Coach could not finish this request.')
  return { text: result.text }
}

export function callGruntzNutrition(uid, input) {
  return inference(uid, { feature: 'nutrition', input })
}

// Studio never signs out, deletes or exchanges a native identity by itself.
export async function manageAccount() {
  try { await requestNative('account') }
  catch {
    const { useUI } = await import('../store/useUI.js')
    useUI.getState().toast('Open your Gruntz profile to manage this account.')
  }
}
