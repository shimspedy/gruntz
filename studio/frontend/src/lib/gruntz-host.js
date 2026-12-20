// Only the native shell owns accounts, purchases and network credentials.
// A web page by itself cannot opt into those services or launch a sample account.
export function host() {
  if (typeof window === 'undefined' || window.self !== window.top ||
      typeof window.ReactNativeWebView?.postMessage !== 'function') return null
  const value = window.__GRUNTZ_HOST__
  if (!value || typeof value.uid !== 'string' || !value.uid.trim() || value.uid.length > 160 ||
      typeof value.pro !== 'boolean' || typeof value.signedIn !== 'boolean') return null
  return value
}

// An Android WebView can finish module evaluation before the injected start script.
// Never create a second training profile while waiting for native auth hydration.
export function withNativeHost(start) {
  const available = () => {
    if (!host()) return
    window.removeEventListener('gruntz-host', available)
    start()
  }
  window.addEventListener('gruntz-host', available)
  available()
}

const actions = new Set(['paywall', 'account', 'coach', 'cloud', 'back', 'share', 'finished', 'rest', 'help', 'tool', 'history'])
const timeout = { coach: 145000, cloud: 60000, share: 180000 }
let seq = 0
const error = (message, status, code, data) => Object.assign(new Error(message), { status, code, data })

export async function requestNative(action, payload = {}) {
  const user = host()
  if (!user || !actions.has(action)) throw error('Open this feature in Gruntz.', 503, 'unavailable')
  const uid = user.uid
  const id = Date.now().toString(36) + '-' + (++seq).toString(36)
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(reject, error('Gruntz did not respond in time.', 504, 'timeout')),
      timeout[action] ?? 15000)
    function finish(done, value) {
      clearTimeout(timer)
      window.removeEventListener('gruntz-reply', reply)
      window.removeEventListener('gruntz-host', changed)
      window.removeEventListener('pagehide', cancel)
      done(value)
    }
    function cancel() { finish(reject, error('Your account changed.', 401, 'unauthorized')) }
    function changed() { if (host()?.uid !== uid) cancel() }
    function reply({ detail }) {
      if (detail?.id !== id) return
      if (host()?.uid !== uid) return cancel()
      if (detail.ok === true) return finish(resolve, detail.result)
      finish(reject, error(
        typeof detail.error === 'string' ? detail.error : 'Gruntz could not complete your request.',
        detail.status ?? 503, detail.code || 'unavailable', detail.result
      ))
    }
    window.addEventListener('gruntz-reply', reply)
    window.addEventListener('gruntz-host', changed)
    window.addEventListener('pagehide', cancel)
    try { window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'gruntz', id, action, payload })) }
    catch { finish(reject, error('Could not reach Gruntz.', 503, 'unavailable')) }
  })
}
