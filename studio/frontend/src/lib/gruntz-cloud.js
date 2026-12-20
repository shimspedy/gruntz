import { host, requestNative } from './gruntz-host.js'
import { hasGruntzPro } from './gruntz-pro.js'

const key = uid => 'gruntz.cloud.enabled.v1.' + uid
export const cloudAvailable = () => host()?.signedIn === true
export function cloudEnabled(uid) {
  try { return !!uid && host()?.uid === uid && cloudAvailable() && localStorage.getItem(key(uid)) === '1' }
  catch { return false }
}
export function saveCloudEnabled(uid, enabled) {
  if (!uid || uid !== host()?.uid || !cloudAvailable()) throw Error('Sign in to Gruntz again.')
  if (enabled) localStorage.setItem(key(uid), '1')
  else localStorage.removeItem(key(uid))
}

const fault = (status, code) => Object.assign(Error('Gruntz could not complete the cloud request.'), { status, code })

// Explicit export and removal remain available after a subscription ends.
// In-flight writes still settle before a user-confirmed deletion may run.
export async function cloudRequest(uid, path, { method = 'GET', body, signal } = {}) {
  const action = method + ' ' + path
  const manual = action === 'GET /api/billing/export' || action === 'DELETE /api/data'
  if (!manual && !['GET /api/data', 'PUT /api/data', 'GET /api/data/rev'].includes(action))
    throw fault(403, 'unavailable')
  const guard = () => {
    if (signal?.aborted) throw fault(0, 'cancelled')
    if (!uid || !cloudAvailable() || host()?.uid !== uid || localStorage.getItem('gym_owner') !== uid)
      throw fault(401, 'unauthorized')
    if (!manual && (!cloudEnabled(uid) || !hasGruntzPro(uid))) throw fault(402, 'entitlement_required')
    if (globalThis.navigator?.onLine === false) throw fault(0, 'offline')
  }
  guard()
  const request = { method, path }
  if (method === 'PUT') request.body = JSON.parse(body)
  const result = await requestNative('cloud', request)
  guard()
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw fault(502, 'invalid_response')
  return result
}
